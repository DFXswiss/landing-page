#!/usr/bin/env node
/**
 * Compares the generated pages with docs.dfx.swiss, the site they replace. The
 * reference in scripts/fixtures/ comes from DFXswiss/docs at a pinned commit
 * (see scripts/update-docs-fixtures.mjs), never from this repository.
 *
 *   --anchors   Every heading id of docs.dfx.swiss exists on the new page, and
 *               every id of the former faq.html on each FAQ page. Part of
 *               "npm run check:content": old deep links must keep working.
 *   (default)   The anchors and the proof of the move: each Markdown source
 *               equals the one of DFXswiss/docs byte for byte once the replaced
 *               links are restored, and each page shows the text docs.dfx.swiss
 *               showed. An intended later change of a text ends this proof, so it
 *               is no gate.
 *
 * The FAQ is a merge of two sources: it may hold more than the docs FAQ, so its
 * text is compared line by line for what is missing. Where its wording differs on
 * purpose, INTENDED_FAQ_CHANGES says so.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import {
  LANGS,
  PAGES,
  mapDocsLinks,
  outputPath,
  restoreDocsLinks,
  sourcePath,
  visibleText,
} from './lib/content.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (file) => readFileSync(join(root, file), 'utf8');
const anchorsOnly = process.argv.includes('--anchors');

const anchors = JSON.parse(read('scripts/fixtures/docs-anchors.json'));
const legacyFaq = JSON.parse(read('scripts/fixtures/faq-legacy-ids.json'));
const sources = JSON.parse(read('scripts/fixtures/docs-sources.json'));
const errors = [];

// [language, text of the docs FAQ, text of the page, reason]. Each entry has to fit
// exactly one line of the docs FAQ; every other line is compared as it is.
const FATF_LIST = 'https://www.fatf-gafi.org/en/countries/black-and-grey-lists.html';
const INTENDED_FAQ_CHANGES = [
  [
    'fr',
    'https://www.fatf-gafi.org/fr/pays/listes-noire-et-grise.html',
    FATF_LIST,
    'the address answers 404; the page links the list that exists',
  ],
  [
    'it',
    'https://www.fatf-gafi.org/it/paesi/liste-nera-e-grigia.html',
    FATF_LIST,
    'the address answers 404; the page links the list that exists',
  ],
];

function applyIntendedChanges(lines, lang) {
  const result = [...lines];
  for (const [language, docsText, pageText] of INTENDED_FAQ_CHANGES) {
    if (language !== lang) continue;
    const matches = [...result.keys()].filter((index) => result[index].includes(docsText));
    if (matches.length !== 1) {
      errors.push(
        `INTENDED_FAQ_CHANGES: "${docsText}" is in ${matches.length} lines of the ${lang} docs FAQ`,
      );
      continue;
    }
    result[matches[0]] = result[matches[0]].replace(docsText, pageText);
  }
  return result;
}

function gitBlobSha(text) {
  const bytes = Buffer.from(text, 'utf8');
  return createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
}

for (const lang of LANGS) {
  for (const { name } of PAGES) {
    const key = `${lang}/${name}`;
    const file = outputPath(name, lang);
    const { document } = new JSDOM(read(file)).window;
    const content = document.querySelector('#dfx-content');

    const missing = anchors.pages[key].filter((id) => document.getElementById(id) === null);
    for (const id of missing) errors.push(`${file}: anchor #${id} of docs.dfx.swiss is missing`);
    const result = [
      `${anchors.pages[key].length - missing.length}/${anchors.pages[key].length} anchors`,
    ];
    if (name === 'faq') {
      const lost = legacyFaq.ids.filter((id) => document.getElementById(id) === null);
      for (const id of lost) {
        errors.push(`${file}: anchor #${id} of the former ${legacyFaq.file} is missing`);
      }
      result.push(
        `${legacyFaq.ids.length - lost.length}/${legacyFaq.ids.length} ${legacyFaq.file} anchors`,
      );
    }

    if (!anchorsOnly) {
      const expected = read(`scripts/fixtures/docs-text/${key}.txt`).trimEnd().split('\n');
      const actual = visibleText(content).split('\n');
      if (name === 'faq') {
        const present = new Set(actual);
        const absent = applyIntendedChanges(expected, lang).filter((line) => !present.has(line));
        for (const line of absent)
          errors.push(`${file}: line of the docs FAQ is missing: "${line}"`);
        result.push(`${expected.length - absent.length}/${expected.length} docs lines`);
      } else {
        const markdown = read(sourcePath(name, lang));
        const restored = restoreDocsLinks(markdown);
        if (gitBlobSha(restored) === sources.pages[key].blob) {
          result.push(
            `source identical (${mapDocsLinks(restored).replaced.length} links replaced)`,
          );
        } else {
          errors.push(
            `${sourcePath(name, lang)}: differs from ${sources.pages[key].path} of the docs`,
          );
        }
        const line = expected.findIndex((text, index) => text !== actual[index]);
        if (line === -1 && expected.length === actual.length) {
          result.push(`${expected.length} text lines identical`);
        } else {
          const at = line === -1 ? expected.length : line;
          errors.push(
            `${file}: text differs at line ${at + 1}: docs "${expected[at]}", page "${actual[at]}"`,
          );
        }
      }
    }
    console.log(`${key.padEnd(18)} ${result.join(', ')}`);
  }
}

if (errors.length > 0) {
  for (const message of errors) console.error(`error    ${message}`);
  console.error(`\ncheck-content-parity: ${errors.length} error(s).`);
  process.exit(1);
}
console.log(`check-content-parity: OK — compared with DFXswiss/docs@${anchors.commit}.`);
