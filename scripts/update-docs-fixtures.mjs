#!/usr/bin/env node
/**
 * Writes the reference scripts/check-content-parity.mjs compares against, from a
 * checkout of DFXswiss/docs in which "npm ci && npm run build" has run:
 *
 *   node scripts/update-docs-fixtures.mjs <docs checkout> <commit SHA of it>
 *
 *   docs-sources.json   Git blob SHA of every Markdown source of that commit
 *   docs-anchors.json   every heading id of the pages VuePress built
 *   docs-text/          visible text of the pages VuePress built
 *
 * Nothing here uses the renderer of this repository, so the comparison is not
 * circular. The blob SHAs can be checked against the commit on GitHub.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { LANGS, PAGES, visibleText } from './lib/content.mjs';

const [docs, commit] = process.argv.slice(2);
if (docs === undefined || !/^[0-9a-f]{40}$/.test(commit)) {
  console.error('usage: update-docs-fixtures.mjs <docs checkout> <commit SHA>');
  process.exit(1);
}

const fixtures = fileURLToPath(new URL('fixtures/', import.meta.url));
const blobSha = (bytes) =>
  createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');

const sources = {};
const anchors = {};
for (const lang of LANGS) {
  mkdirSync(join(fixtures, 'docs-text', lang), { recursive: true });
  for (const { name } of PAGES) {
    const source = `src/${lang}/${name === 'index' ? 'README' : name}.md`;
    sources[`${lang}/${name}`] = { path: source, blob: blobSha(readFileSync(join(docs, source))) };

    const built = join(docs, 'src/.vuepress/dist', lang, `${name}.html`);
    const { document } = new JSDOM(readFileSync(built, 'utf8')).window;
    const content = document.querySelector('.theme-default-content');
    // What the theme adds: the "#" permalinks and the icon behind external links.
    for (const permalink of content.querySelectorAll('.header-anchor')) permalink.remove();
    for (const icon of content.querySelectorAll('.icon.outbound')) icon.parentElement.remove();
    anchors[`${lang}/${name}`] = [...content.querySelectorAll('h1,h2,h3,h4,h5,h6')].map(
      (heading) => heading.id,
    );
    writeFileSync(join(fixtures, 'docs-text', lang, `${name}.txt`), `${visibleText(content)}\n`);
  }
}
const write = (file, data) =>
  writeFileSync(
    join(fixtures, file),
    `${JSON.stringify({ repository: 'DFXswiss/docs', commit, pages: data }, null, 2)}\n`,
  );
write('docs-sources.json', sources);
write('docs-anchors.json', anchors);
console.log(`docs fixtures: ${Object.keys(sources).length} pages of commit ${commit}.`);
