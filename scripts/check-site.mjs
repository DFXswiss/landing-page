#!/usr/bin/env node
/**
 * Static-site completeness gate for the DFX landing page.
 *
 * Fails closed (exit 1) on any structural defect a contributor could ship
 * without noticing on a no-build static site:
 *   - invalid JSON (i18n dictionaries, ai-index.json) or JSON-LD
 *   - i18n dictionaries that drift out of key parity across de/en/fr/it
 *   - a `data-i18n` key used in HTML that is missing from any language
 *   - an internal link / asset reference for which Cloudflare Pages has neither a
 *     file nor a redirect, or whose #fragment does not exist on the target page
 *   - a sitemap that lists anything but the public pages and the AI text files
 *   - a public page whose canonical/og:url is not its own URL, or with a
 *     missing/invalid <html lang>
 *   - a generated page (legal/, help/) whose <html lang> or hreflang alternates do
 *     not fit its path, or that loads an image from another host
 *   - a FAQ page whose FAQPage structured data does not hold exactly its questions
 *   - a redirect page (REDIRECT_PAGES) that is indexable or leads elsewhere
 *   - a file that still names the retired docs.dfx.swiss
 *
 * "npm run check:site" runs "npm run check:content" first, so that the committed
 * generated pages are known to match their sources in content/.
 *
 * Unused i18n keys are reported as warnings (they do not fail the build).
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import { JSDOM } from 'jsdom';
import {
  DEFAULT_LANG,
  LANGS,
  PAGES,
  outputPath,
  questionHeadings,
  urlPath,
} from './lib/content.mjs';
import { resolvePagesPath } from './lib/pages-routing.mjs';
import { findMatchingRule, loadRedirectRules } from './lib/redirects.mjs';

const root = process.cwd();
const errors = [];
const warnings = [];
const fail = (msg) => errors.push(msg);
const warn = (msg) => warnings.push(msg);
const read = (file) => readFileSync(join(root, file), 'utf8');

// Links that were already dead in the text taken over from the former docs site.
// That text is kept as it is, so they stay until somebody corrects the source:
// [page, link, reason].
const FAQ_PAGE = /^help\/(de|en|fr|it)\/faq\.html$/;
const OLD_UPLOADS = 'https://dfx.swiss/wp-content/uploads/2022/11/';
const DEAD_LINKS = [
  [
    /^help\/de\/faq\.html$/,
    '/legal/de/tnc#prozentuale-gebuhren',
    'the German terms have no heading "Prozentuale Gebühren"; the page opens at its top',
  ],
  ...[
    '221124_DFX_Seedphrase_Template_EN.pdf',
    'Bitcoin-Wallet-Beta-Kaufen.mp4',
    'Bitcoin-Wallet-Beta-Verkaufen1.mp4',
  ].map((name) => [FAQ_PAGE, OLD_UPLOADS + name, 'upload of the former WordPress site, gone']),
];

// Files that may name the retired docs.dfx.swiss.
const RETIRED_HOST = 'docs.dfx.swiss';
const RETIRED_HOST_ALLOWED = [
  [/^content\/(de|en|fr|it)\/tnc\.md$/, 'the terms name the address in their own wording'],
  [/^legal\/(de|en|fr|it)\/tnc\.html$/, 'generated from the terms above'],
  [/^scripts\/fixtures\/docs-text\/(de|en|fr|it)\/tnc\.txt$/, 'reference text of the terms'],
  [/^scripts\/lib\/content\.mjs$/, 'maps links of the former docs site to the new pages'],
  [/^test\/content\.test\.mjs$/, 'tests that mapping'],
  [/^scripts\/check-content-parity\.mjs$/, 'compares the pages with the former docs site'],
  [/^scripts\/check-site\.mjs$/, 'this check'],
  [/^CONTRIBUTING\.md$/, 'explains the public anchors and the comparison'],
];
const NOT_IN_REPOSITORY = new Set([
  '.git',
  '.wrangler',
  'node_modules',
  'coverage',
  'playwright-report',
  'test-results',
]);

// Listed in the sitemap beside the pages.
const SITEMAP_TEXT_FILES = ['/llms.txt', '/llms-full.txt', '/agents.txt', '/ai-index.json'];

// Pages excluded from the public-page invariants (sitemap, canonical) but still
// JSON-LD/link checked:
//   - analytics.html: internal, non-indexed dashboard
//   - dfx-services.html: deprecated legacy ramp page, 301-redirected to / (the
//     homepage is now the "DFX Ramp" landing); kept for history, not indexed.
const INTERNAL_PAGES = new Set(['analytics.html', 'dfx-services.html']);

// Deployed pages without content of their own, by the path they lead to without
// JavaScript. They are no public pages: the sitemap must not list them and their
// canonical is the target. Section 7a checks what holds for them instead.
//   - faq.html: the former FAQ. Published addresses carry ?lang=, which a rule in
//     _redirects cannot read, so a script picks the language.
const REDIRECT_PAGES = new Map([['faq.html', urlPath('faq', 'de')]]);

// The former faq.html described 24 questions in its structured data.
const MIN_FAQ_QUESTIONS = 24;

function listFiles(dir) {
  const files = [];
  for (const entry of readdirSync(join(root, dir), { withFileTypes: true })) {
    if (NOT_IN_REPOSITORY.has(entry.name)) continue;
    const path = dir === '' ? entry.name : `${dir}/${entry.name}`;
    if (entry.isDirectory()) files.push(...listFiles(path));
    else if (entry.isFile()) files.push(path);
  }
  return files;
}

const generatedPages = new Map(
  PAGES.flatMap(({ name }) => LANGS.map((lang) => [outputPath(name, lang), { name, lang }])),
);
const htmlFiles = [
  ...readdirSync(root).filter((file) => extname(file) === '.html'),
  ...['legal', 'help'].flatMap(listFiles).filter((file) => extname(file) === '.html'),
].sort();
const publicPages = htmlFiles.filter(
  (file) => !INTERNAL_PAGES.has(file) && !REDIRECT_PAGES.has(file),
);

// The public URL path of a page. The older pages are linked and indexed with
// ".html", the generated ones as Cloudflare Pages serves them.
function pagePath(file) {
  const generated = generatedPages.get(file);
  if (generated) return urlPath(generated.name, generated.lang);
  return file === 'index.html' ? '/' : `/${file}`;
}

// --- origin -----------------------------------------------------------------
// Derive the canonical origin from index.html instead of hard-coding it, so the
// gate follows the site if the domain ever moves.
function extractCanonical(html) {
  const link = html.match(/<link\b[^>]*\brel=["']canonical["'][^>]*>/i);
  if (!link) return null;
  const href = link[0].match(/\bhref=["']([^"']+)["']/i);
  return href ? href[1] : null;
}
function extractOgUrl(html) {
  const meta = html.match(/<meta\b[^>]*\bproperty=["']og:url["'][^>]*>/i);
  if (!meta) return null;
  const content = meta[0].match(/\bcontent=["']([^"']+)["']/i);
  return content ? content[1] : null;
}

const indexCanonical = extractCanonical(read('index.html')) || extractOgUrl(read('index.html'));
if (!indexCanonical) {
  fail('index.html: no canonical or og:url to derive the site origin from');
}
const ORIGIN = indexCanonical ? new URL(indexCanonical).origin : null;

// --- path resolution (same rules as scripts/dev-server.mjs / Cloudflare Pages) -
const isSiteFile = (path) => existsSync(join(root, path)) && statSync(join(root, path)).isFile();

// The file served for a URL path, after Pages' own redirects (/help/de -> /help/de/),
// or null. `pathname` comes from a parsed URL, so it holds no "..".
function servedFile(pathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  const target = resolvePagesPath(decoded, isSiteFile);
  if (target === null) return null;
  return target.redirect === undefined ? target.file : servedFile(encodeURI(target.redirect));
}

// --- 1. JSON validity + load dictionaries -----------------------------------
const dicts = {};
for (const lang of LANGS) {
  const file = `i18n/${lang}.json`;
  try {
    dicts[lang] = JSON.parse(read(file));
  } catch (error) {
    fail(`${file}: invalid JSON — ${error.message}`);
  }
}
try {
  JSON.parse(read('ai-index.json'));
} catch (error) {
  fail(`ai-index.json: invalid JSON — ${error.message}`);
}

// --- 2. JSON-LD validity -----------------------------------------------------
const structuredData = new Map(htmlFiles.map((file) => [file, []]));
for (const file of htmlFiles) {
  const html = read(file);
  const blocks = html.matchAll(
    /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi,
  );
  for (const block of blocks) {
    try {
      structuredData.get(file).push(JSON.parse(block[1].trim()));
    } catch (error) {
      fail(`${file}: invalid JSON-LD — ${error.message}`);
    }
  }
}

// --- 2b. FAQPage of the generated FAQ pages -----------------------------------
// The generator reads the questions from the Markdown; here they are counted on the
// finished page, so neither can lose one unnoticed.
const isFilled = (value) => typeof value === 'string' && value.trim() !== '';
for (const lang of LANGS) {
  const file = outputPath('faq', lang);
  const faqs = structuredData.get(file).filter((data) => data['@type'] === 'FAQPage');
  if (faqs.length !== 1) {
    fail(`${file}: ${faqs.length} FAQPage blocks instead of one`);
    continue;
  }
  const questions = faqs[0].mainEntity;
  questions.forEach((question, index) => {
    if (question['@type'] !== 'Question' || !isFilled(question.name)) {
      fail(`${file}: FAQPage: entry ${index + 1} is not a Question with a name`);
    }
    const answer = question.acceptedAnswer;
    if (answer === undefined || answer['@type'] !== 'Answer' || !isFilled(answer.text)) {
      fail(`${file}: FAQPage: question ${index + 1} ("${question.name}") has no answer`);
    }
  });
  const content = new JSDOM(read(file)).window.document.querySelector('#dfx-content');
  const expected = questionHeadings(content);
  if (questions.length !== expected.length) {
    fail(`${file}: FAQPage has ${questions.length} questions, the page ${expected.length}`);
  }
  expected.forEach((name, index) => {
    if (questions[index] !== undefined && questions[index].name !== name) {
      fail(`${file}: FAQPage: question ${index + 1} is not "${name}"`);
    }
  });
  if (questions.length < MIN_FAQ_QUESTIONS) {
    fail(
      `${file}: FAQPage has ${questions.length} questions, at least ${MIN_FAQ_QUESTIONS} needed`,
    );
  }
}

// --- 3. i18n key parity ------------------------------------------------------
if (LANGS.every((lang) => dicts[lang])) {
  const reference = new Set(Object.keys(dicts.de));
  for (const lang of LANGS) {
    if (lang === 'de') continue;
    const keys = new Set(Object.keys(dicts[lang]));
    for (const key of reference) {
      if (!keys.has(key)) fail(`i18n: key "${key}" present in de but missing in ${lang}`);
    }
    for (const key of keys) {
      if (!reference.has(key)) fail(`i18n: key "${key}" present in ${lang} but missing in de`);
    }
  }
}

// --- 4. every used data-i18n key exists in every language --------------------
const usedKeys = new Set();
for (const file of htmlFiles) {
  for (const match of read(file).matchAll(/data-i18n(?:-html)?=["']([^"']+)["']/g)) {
    usedKeys.add(match[1]);
  }
}
for (const key of usedKeys) {
  for (const lang of LANGS) {
    if (dicts[lang] && !(key in dicts[lang])) {
      fail(`i18n: data-i18n key "${key}" is missing from ${lang}.json`);
    }
  }
}

// --- 5. internal links / asset references resolve ----------------------------
// A same-origin path is valid if it maps to a file OR matches a _redirects rule
// (Cloudflare Pages serves those as 301s, not 404s). A #fragment has to exist on
// the page that is finally served.
const anchorsByFile = new Map();
function hasAnchor(file, id) {
  if (!anchorsByFile.has(file)) {
    const ids = [...read(file).matchAll(/\s(?:id|name)=["']([^"']+)["']/g)];
    anchorsByFile.set(file, new Set(ids.map((match) => match[1])));
  }
  return anchorsByFile.get(file).has(id);
}

const usedDeadLinks = new Set();
function failLink(file, raw, message) {
  const exception = DEAD_LINKS.find(([page, link]) => page.test(file) && link === raw);
  if (exception === undefined) fail(`${file}: ${message} — "${raw}"`);
  else usedDeadLinks.add(exception);
}

function checkReference(file, value) {
  const raw = value.trim();
  if (!raw || raw === '#') return;
  if (/^(mailto:|tel:|javascript:|data:)/i.test(raw)) return;

  let url;
  try {
    url = new URL(raw.replaceAll('&amp;', '&'), ORIGIN + pagePath(file));
  } catch {
    fail(`${file}: unparsable URL "${raw}"`);
    return;
  }
  if (url.hostname === RETIRED_HOST) fail(`${file}: links to ${RETIRED_HOST} — "${raw}"`);
  if (url.origin !== ORIGIN) return; // external

  const target = servedFile(url.pathname);
  if (target === null) {
    if (findMatchingRule(root, url.pathname) === undefined) {
      failLink(file, raw, 'internal link does not resolve');
    }
  } else if (url.hash !== '' && extname(target) === '.html') {
    if (!hasAnchor(target, decodeURIComponent(url.hash.slice(1)))) {
      failLink(file, raw, `anchor does not exist on ${target}`);
    }
  }
}
for (const file of htmlFiles) {
  for (const match of read(file).matchAll(/\b(?:href|src)=["']([^"']+)["']/gi)) {
    checkReference(file, match[1]);
  }
}
for (const exception of DEAD_LINKS) {
  if (!usedDeadLinks.has(exception)) {
    fail(`check-site: DEAD_LINKS lists "${exception[1]}", but there is no such dead link`);
  }
}

for (const { source, target } of loadRedirectRules(root)) {
  if (target.startsWith('/') && servedFile(target) === null) {
    fail(`_redirects: target of ${source} does not resolve — "${target}"`);
  }
}

// --- 5b. i18n.js and faq-redirect.js depend on js/lib/i18n-core.js loading first
// Both call window.DfxI18nCore synchronously; if a page loads one of them without
// the core (or before it), the script throws before it can hide/translate/redirect.
// Guard the coupling so a new page can't ship the bug unnoticed.
for (const file of htmlFiles) {
  const html = read(file);
  for (const script of ['js/i18n.js', 'js/faq-redirect.js']) {
    const scriptIndex = html.indexOf(script);
    if (scriptIndex === -1) continue;
    const coreIndex = html.indexOf('js/lib/i18n-core.js');
    if (coreIndex === -1) {
      fail(`${file}: loads ${script} but never loads its dependency js/lib/i18n-core.js`);
    } else if (coreIndex > scriptIndex) {
      fail(`${file}: js/lib/i18n-core.js must be loaded before ${script}`);
    }
  }
}

// --- 6. sitemap consistency --------------------------------------------------
// The alternates of a generated page as sorted "hreflang href" lines. Every page of
// a group is held against the same list, so a complete list is also reciprocal.
function expectedAlternates({ name }) {
  return [...LANGS.map((lang) => [lang, lang]), ['x-default', DEFAULT_LANG]]
    .map(([hreflang, lang]) => `${hreflang} ${ORIGIN}${urlPath(name, lang)}`)
    .sort();
}
function readAlternates(markup, tag) {
  return [...markup.matchAll(new RegExp(`<${tag}\\b[^>]*>`, 'g'))]
    .map(([element]) => ({
      hreflang: element.match(/\bhreflang="([^"]*)"/),
      href: element.match(/\bhref="([^"]*)"/),
    }))
    .filter(({ hreflang }) => hreflang !== null)
    .map(({ hreflang, href }) => `${hreflang[1]} ${href === null ? '(no href)' : href[1]}`)
    .sort();
}
function checkAlternates(label, actual, expected) {
  for (const line of expected) {
    if (!actual.includes(line)) fail(`${label}: missing alternate "${line}"`);
  }
  actual.forEach((line, index) => {
    if (!expected.includes(line)) fail(`${label}: wrong alternate "${line}"`);
    else if (actual.indexOf(line) !== index) fail(`${label}: alternate "${line}" listed twice`);
  });
}

const sitemapEntries = [...read('sitemap.xml').matchAll(/<url>([\s\S]*?)<\/url>/g)].map(
  ([, entry]) => {
    const loc = entry.match(/<loc>([^<]+)<\/loc>/);
    return { loc: loc === null ? '(no <loc>)' : loc[1].trim(), entry };
  },
);
const pageByUrl = new Map(publicPages.map((page) => [ORIGIN + pagePath(page), page]));
const listed = new Set();
for (const { loc, entry } of sitemapEntries) {
  if (listed.has(loc)) fail(`sitemap.xml: "${loc}" is listed twice`);
  listed.add(loc);
  const page = pageByUrl.get(loc);
  if (page === undefined) {
    if (!SITEMAP_TEXT_FILES.some((path) => ORIGIN + path === loc)) {
      fail(`sitemap.xml: <loc> "${loc}" is not the URL of a public page`);
    }
  } else if (generatedPages.has(page)) {
    checkAlternates(
      `sitemap.xml: ${loc}`,
      readAlternates(entry, 'xhtml:link'),
      expectedAlternates(generatedPages.get(page)),
    );
  } else {
    // An older page exists once; its languages differ in ?lang= only.
    for (const alternate of readAlternates(entry, 'xhtml:link')) {
      const [hreflang, href] = alternate.split(' ');
      if (href !== loc && href !== `${loc}?lang=${hreflang}`) {
        fail(`sitemap.xml: ${loc}: wrong alternate "${alternate}"`);
      }
    }
  }
}
for (const url of [...pageByUrl.keys(), ...SITEMAP_TEXT_FILES.map((path) => ORIGIN + path)]) {
  if (!listed.has(url)) fail(`sitemap.xml: "${url}" is not listed`);
}
for (const path of SITEMAP_TEXT_FILES) {
  if (servedFile(path) === null) fail(`sitemap.xml: "${path}" does not resolve to a file`);
}

// --- 7. per-page canonical / og:url / lang / alternates / images -------------
for (const page of publicPages) {
  const html = read(page);
  const generated = generatedPages.get(page);

  const langMatch = html.match(/<html\b[^>]*\blang=["']([^"']+)["']/i);
  if (!langMatch) {
    fail(`${page}: <html> has no lang attribute`);
  } else if (!LANGS.includes(langMatch[1])) {
    fail(`${page}: <html lang="${langMatch[1]}"> is not one of ${LANGS.join(', ')}`);
  } else if (generated && langMatch[1] !== generated.lang) {
    fail(`${page}: <html lang="${langMatch[1]}"> does not fit the path`);
  }

  const url = ORIGIN + pagePath(page);
  for (const [label, value] of [
    ['canonical', extractCanonical(html)],
    ['og:url', extractOgUrl(html)],
  ]) {
    if (value === null) fail(`${page}: no ${label}`);
    else if (value !== url) fail(`${page}: ${label} is "${value}" instead of "${url}"`);
  }

  if (generated) {
    checkAlternates(page, readAlternates(html, 'link'), expectedAlternates(generated));
    for (const [image] of html.matchAll(/<img\b[^>]*>/gi)) {
      if (!/\ssrc="\/(?!\/)/.test(image)) fail(`${page}: image not stored in images/ — ${image}`);
    }
  }
}

// --- 7a. redirect pages -------------------------------------------------------
for (const [page, target] of REDIRECT_PAGES) {
  if (!htmlFiles.includes(page)) {
    fail(`check-site: REDIRECT_PAGES lists ${page}, but there is no such page`);
    continue;
  }
  const html = read(page);
  const canonical = extractCanonical(html);
  if (canonical !== ORIGIN + target) {
    fail(`${page}: canonical is "${canonical}" instead of "${ORIGIN}${target}"`);
  }
  for (const [label, markup] of [
    ['lang', '<html lang="de">'],
    ['noindex', '<meta name="robots" content="noindex, follow">'],
    [
      'redirect without JavaScript',
      `<noscript><meta http-equiv="refresh" content="0; url=${target}"></noscript>`,
    ],
    ['link to the target', `<a href="${target}">`],
  ]) {
    if (!html.includes(markup)) fail(`${page}: no ${label} — expected ${markup}`);
  }
  for (const pathname of [`/${page}`, `/${page.replace(/\.html$/, '')}`]) {
    if (findMatchingRule(root, pathname) !== undefined) {
      fail(`_redirects: a rule catches ${pathname}, so ${page} is never served`);
    }
  }
}

// --- 7b. nothing names the retired docs site any more ------------------------
const usedAllowances = new Set();
for (const file of listFiles('')) {
  if (!readFileSync(join(root, file)).includes(RETIRED_HOST)) continue;
  const allowance = RETIRED_HOST_ALLOWED.find(([pattern]) => pattern.test(file));
  if (allowance === undefined) fail(`${file}: names the retired ${RETIRED_HOST}`);
  else usedAllowances.add(allowance);
}
for (const allowance of RETIRED_HOST_ALLOWED) {
  if (!usedAllowances.has(allowance)) {
    fail(`check-site: RETIRED_HOST_ALLOWED lists ${allowance[0]}, but no such file names it`);
  }
}

// --- 8. unused i18n keys (warning only) -------------------------------------
// Keys consumed by js/i18n.js directly rather than through a data-i18n element.
const JS_CONSUMED_KEYS = new Set([
  'meta.title',
  'meta.description',
  'map.view',
  'map.view_map',
  'map.view_table',
  'map.filter_name',
  'map.filter_blockchain',
  'map.filter_asset',
  'map.filter_activity',
  'map.filter_all',
  'map.empty',
  'map.load_error',
  'map.col_name',
  'map.col_location',
  'map.col_country',
  'map.col_shop',
  'map.col_provider',
  'map.col_activity',
  'map.csv',
  'map.activity_daily',
  'map.activity_weekly',
  'map.activity_monthly',
  'map.activity_idle',
  'map.activity_none',
  'map.activity_help_label',
  'map.activity_daily_help',
  'map.activity_weekly_help',
  'map.activity_monthly_help',
  'map.activity_idle_help',
  'map.activity_none_help',
  'map.activity_hierarchy',
]);
if (dicts.de) {
  for (const key of Object.keys(dicts.de)) {
    if (!usedKeys.has(key) && !JS_CONSUMED_KEYS.has(key)) {
      warn(`unused i18n key (defined but never referenced): "${key}"`);
    }
  }
}

// --- report ------------------------------------------------------------------
for (const message of warnings) console.warn(`warning  ${message}`);
if (errors.length > 0) {
  for (const message of errors) console.error(`error    ${message}`);
  console.error(`\ncheck-site: ${errors.length} error(s) across ${htmlFiles.length} HTML files.`);
  process.exit(1);
}
console.log(
  `check-site: OK — ${htmlFiles.length} HTML files, ${LANGS.length} languages, ` +
    `${usedKeys.size} i18n keys in use, ${sitemapEntries.length} sitemap entries` +
    (warnings.length ? `, ${warnings.length} warning(s)` : '') +
    '.',
);
