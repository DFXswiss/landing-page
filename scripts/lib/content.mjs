/**
 * Pure functions behind scripts/build-content.mjs and
 * scripts/check-content-parity.mjs: page list, URLs, Markdown rendering, link
 * mapping and visible-text extraction. No file system access.
 */
import MarkdownIt from 'markdown-it';
import container from 'markdown-it-container';

export const ORIGIN = 'https://dfx.swiss';
export const LANGS = ['de', 'en', 'fr', 'it'];
export const DEFAULT_LANG = 'en';
export const PAGES = [
  { name: 'index', section: 'help' },
  { name: 'faq', section: 'help' },
  { name: 'wallet-exit', section: 'help' },
  { name: 'passkey-wallet', section: 'help' },
  { name: 'disclaimer', section: 'legal' },
  { name: 'tnc', section: 'legal' },
  { name: 'privacy', section: 'legal' },
  { name: 'imprint', section: 'legal' },
];

const DOCS_ORIGIN = 'https://docs.dfx.swiss';

function pageByName(name) {
  const page = PAGES.find((candidate) => candidate.name === name);
  if (!page) throw new Error(`unknown content page "${name}"`);
  return page;
}

export function sourcePath(name, lang) {
  return `content/${lang}/${pageByName(name).name}.md`;
}

export function outputPath(name, lang) {
  return `${pageByName(name).section}/${lang}/${name}.html`;
}

/** URL path as Cloudflare Pages serves the output file. */
export function urlPath(name, lang) {
  const base = `/${pageByName(name).section}/${lang}/`;
  return name === 'index' ? base : `${base}${name}`;
}

// --- links ------------------------------------------------------------------

/** https://docs.dfx.swiss/<lang>/<page>.html[#anchor] -> new URL, same language. */
export function mapDocsUrl(url) {
  const match = url.match(
    /^https:\/\/docs\.dfx\.swiss\/(de|en|fr|it)\/(?:([a-z-]+)\.html)?(#.*)?$/,
  );
  if (!match) throw new Error(`no new URL known for "${url}"`);
  const [, lang, page, hash] = match;
  return urlPath(page === undefined ? 'index' : page, lang) + (hash === undefined ? '' : hash);
}

/** Replaces every Markdown link to docs.dfx.swiss; returns the text and the list. */
export function mapDocsLinks(markdown) {
  const replaced = [];
  const text = markdown.replace(/\]\((https:\/\/docs\.dfx\.swiss\/[^)\s]*)\)/g, (_, from) => {
    const to = mapDocsUrl(from);
    replaced.push({ from, to });
    return `](${to})`;
  });
  return { text, replaced };
}

/** Inverse of mapDocsLinks: restores the Markdown as DFXswiss/docs has it. */
export function restoreDocsLinks(markdown) {
  return markdown.replace(
    /\]\(\/(help|legal)\/(de|en|fr|it)\/([a-z-]*)(#[^)\s]*)?\)/g,
    (link, section, lang, name, hash) => {
      const page = name === '' ? 'index' : name;
      if (pageByName(page).section !== section) throw new Error(`no such page: ${link}`);
      const file = name === '' ? '' : `${name}.html`;
      return `](${DOCS_ORIGIN}/${lang}/${file}${hash === undefined ? '' : hash})`;
    },
  );
}

// --- headings ---------------------------------------------------------------

/** Same algorithm as @vuepress/shared-utils 1.9.9, so docs.dfx.swiss anchors stay valid. */
export function slugify(text) {
  return text
    .normalize('NFKD')
    .replace(/[\u0300-\u036F]/g, '')
    .replace(/[\u0000-\u001f]/g, '')
    .replace(/[\s~`!@#$%^&*()\-_+=[\]{}|\\;:"'“”‘’–—<>,.?/]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/^(\d)/, '_$1')
    .toLowerCase();
}

/** Repeated headings get -2, -3, … like markdown-it-anchor 5 does. */
export function uniqueSlug(slug, used) {
  let candidate = slug;
  let suffix = 2;
  while (used.has(candidate)) candidate = `${slug}-${suffix++}`;
  used.add(candidate);
  return candidate;
}

/**
 * Groups the legacy ids of a page by the heading that carries them in one
 * language: Map of heading id -> legacy ids. `legacyAnchors` is a list, not an
 * object, because JSON.parse drops a repeated key without a word.
 */
export function aliasesByHeading(legacyAnchors, lang, headingIds) {
  const aliases = new Map();
  const seen = new Set();
  for (const { id, [lang]: target } of legacyAnchors) {
    if (seen.has(id)) throw new Error(`legacy anchor "${id}" is listed twice`);
    seen.add(id);
    if (headingIds.has(id)) {
      throw new Error(`legacy anchor "${id}" is already the id of a heading (${lang})`);
    }
    if (!headingIds.has(target)) {
      throw new Error(`legacy anchor "${id}": no heading "${target}" (${lang})`);
    }
    if (!aliases.has(target)) aliases.set(target, []);
    aliases.get(target).push(id);
  }
  return aliases;
}

// --- Markdown ---------------------------------------------------------------

/** Text of a heading from its inline token, as its id is made from it. */
function headingText(inline) {
  return inline.children
    .filter((child) => child.type === 'text' || child.type === 'code_inline')
    .map((child) => child.content)
    .join('');
}

function headingPlugin(md, { lang, legacyAnchors }) {
  let aliases;
  md.core.ruler.push('dfx_heading_ids', (state) => {
    const used = new Set();
    let hasPageHeading = false;
    state.tokens.forEach((token, index) => {
      if (token.type !== 'heading_open') return;
      token.attrSet('id', uniqueSlug(slugify(headingText(state.tokens[index + 1])), used));
      // A page has one level-1 heading; the FAQ source has a second one.
      if (token.tag === 'h1' && hasPageHeading) {
        token.tag = 'h2';
        state.tokens[index + 2].tag = 'h2';
      }
      if (token.tag === 'h1') hasPageHeading = true;
    });
    aliases = aliasesByHeading(legacyAnchors, lang, used);
  });
  // The permalink carries no text of its own: its "#" comes from the stylesheet.
  md.renderer.rules.heading_open = (tokens, index, options, env, self) => {
    const headingId = tokens[index].attrGet('id');
    const id = md.utils.escapeHtml(headingId);
    const legacyIds = aliases.has(headingId) ? aliases.get(headingId) : [];
    return (
      self.renderToken(tokens, index, options) +
      legacyIds
        .map(
          (alias) => `<span class="dfx-content__alias" id="${md.utils.escapeHtml(alias)}"></span>`,
        )
        .join('') +
      `<a class="dfx-content__permalink" href="#${id}" aria-hidden="true" tabindex="-1"></a>`
    );
  };
}

function linkPlugin(md) {
  md.renderer.rules.link_open = (tokens, index, options, env, self) => {
    const token = tokens[index];
    // The terms link to "app.dfx.swiss/support" without a scheme; as a relative
    // URL that would point below the page itself.
    if (token.attrGet('href').startsWith('app.dfx.swiss/')) {
      token.attrSet('href', `https://${token.attrGet('href')}`);
    }
    if (/^https?:/.test(token.attrGet('href'))) {
      token.attrSet('target', '_blank');
      token.attrSet('rel', 'noopener noreferrer');
    }
    return self.renderToken(tokens, index, options);
  };
}

function tablePlugin(md) {
  md.renderer.rules.table_open = () => '<div class="dfx-content__table" tabindex="0">\n<table>\n';
  md.renderer.rules.table_close = () => '</table>\n</div>\n';
  md.renderer.rules.th_open = (tokens, index, options, env, self) => {
    tokens[index].attrSet('scope', 'col');
    return self.renderToken(tokens, index, options);
  };
}

function containerPlugin(md) {
  for (const type of ['tip', 'warning', 'danger']) {
    md.use(container, type, {
      render(tokens, index) {
        if (tokens[index].nesting === -1) return '</div>\n';
        const title = tokens[index].info.trim().slice(type.length).trim();
        if (title === '') throw new Error(`"::: ${type}" needs a title`);
        return (
          `<div class="dfx-content__note dfx-content__note--${type}">` +
          `<p class="dfx-content__note-title">${md.utils.escapeHtml(title)}</p>\n`
        );
      },
    });
  }
}

export function createRenderer({ lang, legacyAnchors }) {
  return new MarkdownIt({ html: true })
    .use(headingPlugin, { lang, legacyAnchors })
    .use(linkPlugin)
    .use(tablePlugin)
    .use(containerPlugin);
}

// --- FAQ structured data ----------------------------------------------------

/** Plain text of an inline token: link texts without their targets, no images. */
function inlineText(inline) {
  return inline.children
    .map((child) => {
      if (child.type === 'text' || child.type === 'code_inline') return child.content;
      if (child.type === 'softbreak') return ' ';
      if (child.type === 'hardbreak') return '\n';
      if (child.type === 'html_inline') return /^<br[\s/>]/i.test(child.content) ? '\n' : '';
      return '';
    })
    .join('')
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter((line) => line !== '')
    .join('\n');
}

/**
 * Questions and answers of a FAQ page from its Markdown tokens. The rule: every
 * heading but the page title is a question if text follows before the next heading;
 * that text, one line per paragraph or list item, is the answer. A heading followed
 * by another one at once only groups questions and is left out.
 */
export function extractQuestions(tokens) {
  const questions = [];
  let current = null;
  let marker = '';
  const addLine = (text) => {
    if (current === null || text === '') return;
    current.lines.push(marker + text);
    marker = '';
  };
  tokens.forEach((token, index) => {
    if (token.type === 'heading_open') {
      marker = '';
      current = { name: headingText(tokens[index + 1]).trim(), lines: [] };
      if (token.tag !== 'h1') questions.push(current);
    } else if (token.type === 'list_item_open') {
      // markdown-it puts the number of an ordered item into `info`.
      marker = token.info === '' ? '- ' : `${token.info}. `;
    } else if (token.type === 'inline') {
      if (tokens[index - 1].type !== 'heading_open') addLine(inlineText(token));
    } else if (token.type === 'html_block') {
      if (token.content.replace(/<[^>]*>/g, '').trim() !== '') {
        throw new Error(`FAQ answer "${current?.name}": text in an HTML block is not supported`);
      }
    } else if (token.content !== '' || token.type.startsWith('container_')) {
      throw new Error(`FAQ answer "${current?.name}": "${token.type}" is not supported`);
    }
  });
  return questions
    .filter(({ lines }) => lines.length > 0)
    .map(({ name, lines }) => ({ name, answer: lines.join('\n') }));
}

/**
 * The names the same rule yields on a generated page, read from its HTML: what
 * check-site.mjs holds the structured data against.
 */
export function questionHeadings(content) {
  const names = [];
  let current = null;
  for (const element of content.children) {
    if (/^H[1-6]$/.test(element.tagName)) {
      current = element.tagName === 'H1' ? null : element.textContent.trim();
    } else if (current !== null && element.textContent.trim() !== '') {
      names.push(current);
      current = null;
    }
  }
  return names;
}

function faqStructuredData({ lang, url, questions }) {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    url,
    inLanguage: lang,
    mainEntity: questions.map(({ name, answer }) => ({
      '@type': 'Question',
      name,
      acceptedAnswer: { '@type': 'Answer', text: answer },
    })),
  };
}

// --- template ---------------------------------------------------------------

export function escapeHtml(text) {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Placeholders: {{name}} inserts a value as is, {{t:key}} a dictionary entry as
 * text and {{html:key}} a dictionary entry as markup. An unknown one throws.
 */
export function fillTemplate(template, values, dictionary) {
  return template.replace(/\{\{(?:(t|html):)?([\w.]+)\}\}/g, (placeholder, kind, key) => {
    const source = kind === undefined ? values : dictionary;
    if (!Object.hasOwn(source, key)) throw new Error(`template: no value for ${placeholder}`);
    return kind === 't' ? escapeHtml(source[key]) : source[key];
  });
}

export function renderPage({ name, lang, markdown, legacyAnchors, meta, dictionary, template }) {
  const path = urlPath(name, lang);
  const renderer = createRenderer({ lang, legacyAnchors });
  const env = {};
  const tokens = renderer.parse(markdown, env);
  const body = renderer.renderer.render(tokens, renderer.options, env);
  const url = ORIGIN + path;
  const alternates = [
    ...LANGS.map((code) => [code, urlPath(name, code)]),
    ['x-default', urlPath(name, DEFAULT_LANG)],
  ];
  const breadcrumb = [
    { name: 'Home', path: '/' },
    { name: meta[lang].index.title, path: urlPath('index', lang) },
    ...(name === 'index' ? [] : [{ name: meta[lang][name].title, path }]),
  ];
  const structuredData = [
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: breadcrumb.map((item, index) => ({
        '@type': 'ListItem',
        position: index + 1,
        name: item.name,
        item: ORIGIN + item.path,
      })),
    },
    ...(name === 'faq'
      ? [faqStructuredData({ lang, url, questions: extractQuestions(tokens) })]
      : []),
  ];
  const values = {
    lang,
    title: escapeHtml(meta[lang][name].title),
    description: escapeHtml(meta[lang][name].description),
    url,
    locale: { de: 'de_CH', en: 'en_US', fr: 'fr_FR', it: 'it_IT' }[lang],
    alternates: alternates
      .map(
        ([code, target]) => `<link rel="alternate" hreflang="${code}" href="${ORIGIN}${target}">`,
      )
      .join('\n  '),
    structuredData: structuredData
      .map(
        (data) =>
          '<script type="application/ld+json">\n' +
          `${JSON.stringify(data, null, 2).replace(/</g, '\\u003c')}\n  </script>`,
      )
      .join('\n  '),
    // Anchors of numbered headings start with "_" on docs.dfx.swiss and must stay.
    body:
      (/<h[1-6] id="_/.test(body)
        ? '<!-- [html-validate-disable-block valid-id -- anchors taken over from the former docs site] -->\n'
        : '') + body.trimEnd(),
    // Not every source starts with a level-1 heading; the page still needs one.
    pageHeading: /<h1[ >]/.test(body)
      ? ''
      : `<h1 class="dfx-content__hidden-heading">${escapeHtml(meta[lang][name].title)}</h1>\n          `,
    ...Object.fromEntries(LANGS.map((code) => [`path_${code}`, urlPath(name, code)])),
    ...Object.fromEntries(
      LANGS.map((code) => [`current_${code}`, code === lang ? ' aria-current="true"' : '']),
    ),
  };
  return (
    `<!DOCTYPE html>\n<!-- Generated by scripts/build-content.mjs from ${sourcePath(name, lang)} — do not edit. -->\n` +
    fillTemplate(template, values, dictionary)
  );
}

// --- comparison -------------------------------------------------------------

const BLOCK_TAGS =
  'address,article,blockquote,br,div,h1,h2,h3,h4,h5,h6,hr,li,ol,p,pre,table,tbody,td,th,thead,tr,ul'
    .split(',')
    .join('|');

/**
 * Visible text of an element as lines: block boundaries become line breaks,
 * white space inside a line collapses, empty lines disappear.
 */
export function visibleText(element) {
  const html = element.innerHTML.replace(
    new RegExp(`<(/?)(${BLOCK_TAGS})(?=[\\s>/])`, 'gi'),
    '\u0001<$1$2',
  );
  const copy = element.cloneNode(false);
  copy.innerHTML = html;
  return copy.textContent
    .replace(/[\s\u00a0]+/g, ' ')
    .split('\u0001')
    .map((line) => line.trim())
    .filter((line) => line !== '')
    .join('\n');
}
