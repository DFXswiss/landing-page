#!/usr/bin/env node
/**
 * Renders content/<lang>/<page>.md into legal/<lang>/<page>.html and
 * help/<lang>/<page>.html. The output is committed, because the site is deployed
 * without a build step.
 *
 *   node scripts/build-content.mjs           write the pages
 *   node scripts/build-content.mjs --check   fail when a committed page differs
 *                                            from its source, or a source or a
 *                                            page is missing or left over
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LANGS, PAGES, outputPath, renderPage, sourcePath } from './lib/content.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (file) => readFileSync(join(root, file), 'utf8');
const listFiles = (dir) =>
  existsSync(join(root, dir))
    ? readdirSync(join(root, dir), { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => join(entry.parentPath, entry.name).slice(root.length).replaceAll('\\', '/'))
    : [];

const check = process.argv.includes('--check');
const template = read('scripts/templates/content-page.html');
const meta = JSON.parse(read('content/meta.json'));
// Ids of the former FAQ at /faq.html, which leads to the FAQ page now.
const faqLegacyAnchors = JSON.parse(read('content/faq-legacy-anchors.json'));
const errors = [];
const sources = new Set(['content/meta.json', 'content/faq-legacy-anchors.json']);
const outputs = new Set();
let written = 0;

for (const lang of LANGS) {
  const dictionary = JSON.parse(read(`i18n/${lang}.json`));
  for (const { name } of PAGES) {
    const source = sourcePath(name, lang);
    const output = outputPath(name, lang);
    sources.add(source);
    outputs.add(output);
    if (!existsSync(join(root, source))) {
      errors.push(`${source}: missing`);
      continue;
    }
    const html = renderPage({
      name,
      lang,
      markdown: read(source),
      legacyAnchors: name === 'faq' ? faqLegacyAnchors : [],
      meta,
      dictionary,
      template,
    });
    if (!check) {
      mkdirSync(join(root, dirname(output)), { recursive: true });
      writeFileSync(join(root, output), html);
      written += 1;
    } else if (!existsSync(join(root, output))) {
      errors.push(`${output}: missing — run "npm run build:content"`);
    } else if (read(output) !== html) {
      errors.push(`${output}: differs from ${source} — run "npm run build:content"`);
    }
  }
}

for (const file of listFiles('content')) {
  if (!sources.has(file)) errors.push(`${file}: no page is generated from this file`);
}
for (const file of [...listFiles('help'), ...listFiles('legal')]) {
  if (!outputs.has(file)) errors.push(`${file}: has no source in content/`);
}

if (errors.length > 0) {
  for (const message of errors) console.error(`error    ${message}`);
  console.error(`\nbuild-content: ${errors.length} error(s).`);
  process.exit(1);
}
console.log(
  check
    ? `build-content: OK — ${outputs.size} pages match their sources.`
    : `build-content: ${written} pages written.`,
);
