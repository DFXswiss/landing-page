import { describe, expect, it } from 'vitest';
import {
  aliasesByHeading,
  createRenderer,
  extractQuestions,
  fillTemplate,
  mapDocsLinks,
  mapDocsUrl,
  outputPath,
  questionHeadings,
  renderPage,
  restoreDocsLinks,
  slugify,
  sourcePath,
  uniqueSlug,
  urlPath,
  visibleText,
} from '../scripts/lib/content.mjs';
import { resolvePagesPath } from '../scripts/lib/pages-routing.mjs';

function element(html) {
  const div = document.createElement('div');
  div.innerHTML = html;
  return div;
}

describe('page paths', () => {
  it('puts legal pages and help pages into their sections', () => {
    expect(sourcePath('tnc', 'de')).toBe('content/de/tnc.md');
    expect(outputPath('tnc', 'de')).toBe('legal/de/tnc.html');
    expect(outputPath('index', 'fr')).toBe('help/fr/index.html');
    expect(urlPath('tnc', 'de')).toBe('/legal/de/tnc');
    expect(urlPath('index', 'fr')).toBe('/help/fr/');
  });

  it('rejects an unknown page', () => {
    expect(() => urlPath('terms', 'de')).toThrow('unknown content page');
  });
});

describe('docs.dfx.swiss links', () => {
  it('keeps the language and the anchor of the link', () => {
    expect(mapDocsUrl('https://docs.dfx.swiss/de/tnc.html#gebuhren')).toBe(
      '/legal/de/tnc#gebuhren',
    );
    expect(mapDocsUrl('https://docs.dfx.swiss/en/faq.html')).toBe('/help/en/faq');
    expect(mapDocsUrl('https://docs.dfx.swiss/it/')).toBe('/help/it/');
  });

  it('fails for a URL without a new page', () => {
    expect(() => mapDocsUrl('https://docs.dfx.swiss/')).toThrow('no new URL known');
    expect(() => mapDocsUrl('https://docs.dfx.swiss/de/other.html')).toThrow('unknown content');
  });

  it('replaces links only, and restores them byte for byte', () => {
    const source =
      'See docs.dfx.swiss/de/tnc, [T](https://docs.dfx.swiss/de/tnc.html#a)  \r\n' +
      '[I](https://docs.dfx.swiss/de/) [X](https://example.com/legal/de/tnc)';
    const { text, replaced } = mapDocsLinks(source);
    expect(text).toBe(
      'See docs.dfx.swiss/de/tnc, [T](/legal/de/tnc#a)  \r\n' +
        '[I](/help/de/) [X](https://example.com/legal/de/tnc)',
    );
    expect(replaced).toHaveLength(2);
    expect(restoreDocsLinks(text)).toBe(source);
  });
});

describe('heading ids', () => {
  it('matches the ids VuePress 1 produces', () => {
    expect(slugify('Prozentuale Gebühren')).toBe('prozentuale-gebuhren');
    expect(slugify('1. Information (imprint)')).toBe('_1-information-imprint');
    expect(slugify('Nell’uso quotidiano')).toBe('nell-uso-quotidiano');
    expect(slugify('What happens if …')).toBe('what-happens-if');
    expect(slugify('KYC & AML: "Wann?"')).toBe('kyc-aml-wann');
  });

  it('numbers repeated ids from 2', () => {
    const used = new Set();
    expect(['a', 'a', 'a'].map((slug) => uniqueSlug(slug, used))).toEqual(['a', 'a-2', 'a-3']);
  });
});

describe('legacy anchors', () => {
  const headings = new Set(['a', 'b']);

  it('groups the legacy ids by the heading of the language', () => {
    const anchors = [
      { id: 'x', de: 'a', en: 'b' },
      { id: 'y', de: 'a', en: 'a' },
    ];
    expect([...aliasesByHeading(anchors, 'de', headings)]).toEqual([['a', ['x', 'y']]]);
    expect([...aliasesByHeading(anchors, 'en', headings)]).toEqual([
      ['b', ['x']],
      ['a', ['y']],
    ]);
  });

  it('fails without a target heading in the language', () => {
    expect(() => aliasesByHeading([{ id: 'x', de: 'c' }], 'de', headings)).toThrow(
      'legacy anchor "x": no heading "c" (de)',
    );
    expect(() => aliasesByHeading([{ id: 'x', de: 'a' }], 'en', headings)).toThrow(
      'legacy anchor "x": no heading "undefined" (en)',
    );
  });

  it('fails when a legacy id is the id of a heading, its own target included', () => {
    for (const de of ['a', 'b']) {
      expect(() => aliasesByHeading([{ id: 'b', de }], 'de', headings)).toThrow(
        'already the id of a heading',
      );
    }
  });

  it('fails when a legacy id is listed twice', () => {
    const anchors = [
      { id: 'x', de: 'a' },
      { id: 'x', de: 'b' },
    ];
    expect(() => aliasesByHeading(anchors, 'de', headings)).toThrow('listed twice');
  });

  it('puts empty elements into the heading and leaves its id and text alone', () => {
    const legacyAnchors = [
      { id: 'x', de: 'b' },
      { id: 'y', de: 'b' },
    ];
    const content = element(createRenderer({ lang: 'de', legacyAnchors }).render('# A\n\n## B'));
    expect(content.querySelectorAll('h1 > span')).toHaveLength(0);
    const heading = content.querySelector('h2');
    expect(heading.id).toBe('b');
    expect([...heading.querySelectorAll('span')].map((alias) => alias.id)).toEqual(['x', 'y']);
    expect(heading.textContent).toBe('B');
    expect(visibleText(content)).toBe('A\nB');
  });
});

describe('rendering', () => {
  const createPlainRenderer = () => createRenderer({ lang: 'en', legacyAnchors: [] });
  const render = (markdown) => element(createPlainRenderer().render(markdown));

  it('gives every heading an id and a permalink without text', () => {
    const heading = render('## A `b` *c*').querySelector('h2');
    expect(heading.id).toBe('a-b-c');
    expect(heading.textContent).toBe('A b c');
    expect(heading.querySelector('a').getAttribute('href')).toBe('#a-b-c');
  });

  it('renders one level-1 heading and any further one as level 2', () => {
    const content = render('# A\n\n## B\n\n# C');
    expect([...content.children].map((heading) => `${heading.tagName} ${heading.id}`)).toEqual([
      'H1 a',
      'H2 b',
      'H2 c',
    ]);
  });

  it('opens external links in a new tab and internal ones in place', () => {
    const [external, internal] = render('[a](https://example.com) [b](/help/de/)').querySelectorAll(
      'a',
    );
    expect(external.getAttribute('target')).toBe('_blank');
    expect(external.getAttribute('rel')).toBe('noopener noreferrer');
    expect(internal.hasAttribute('target')).toBe(false);
  });

  it('completes an app link without a scheme', () => {
    const link = render('[Support](app.dfx.swiss/support)').querySelector('a');
    expect(link.getAttribute('href')).toBe('https://app.dfx.swiss/support');
  });

  it('renders titled containers and rejects one without a title', () => {
    const note = render('::: warning Title\nText\n:::').querySelector(
      '.dfx-content__note--warning',
    );
    expect(visibleText(note)).toBe('Title\nText');
    expect(() => createPlainRenderer().render('::: danger\nText\n:::')).toThrow('needs a title');
  });

  it('keeps raw HTML and leaves bare URLs unlinked', () => {
    const content = render('<img src="/images/docs/a.png" alt="a">\n\nhttps://example.com');
    expect(content.querySelector('img')).not.toBeNull();
    expect(content.querySelector('a')).toBeNull();
  });
});

describe('fillTemplate', () => {
  it('escapes dictionary text, inserts markup and values as they are', () => {
    const dictionary = { 'a.b': 'x & y', 'a.c': 'x<br>y' };
    expect(fillTemplate('{{t:a.b}}|{{html:a.c}}|{{v}}', { v: '<p>' }, dictionary)).toBe(
      'x &amp; y|x<br>y|<p>',
    );
  });

  it('fails for a missing value', () => {
    expect(() => fillTemplate('{{t:a}}', {}, {})).toThrow('no value for {{t:a}}');
  });
});

describe('renderPage', () => {
  const texts = { title: 'Title & more', description: 'Description' };
  const meta = { en: { index: texts, privacy: texts } };
  const render = (markdown, template) =>
    renderPage({
      name: 'privacy',
      lang: 'en',
      markdown,
      legacyAnchors: [],
      meta,
      dictionary: {},
      template,
    });

  it('fills in the language, the URLs and the marked language link', () => {
    const html = render(
      '# T',
      '{{lang}} {{title}} {{url}} {{path_de}}{{current_de}}{{current_en}}',
    );
    expect(html).toContain(
      'en Title &amp; more https://dfx.swiss/legal/en/privacy /legal/de/privacy aria-current="true"',
    );
    const alternates = render('# T', '{{alternates}}').match(/hreflang="[^"]+" href="[^"]+"/g);
    expect(alternates).toHaveLength(5);
    expect(alternates[4]).toBe('hreflang="x-default" href="https://dfx.swiss/legal/en/privacy"');
  });

  it('adds a hidden page heading only when the source has none', () => {
    expect(render('# T', '{{pageHeading}}')).not.toContain('<h1');
    expect(render('#T', '{{pageHeading}}')).toContain('Title &amp; more</h1>');
  });

  it('lifts the id rule of html-validate only for ids with a leading underscore', () => {
    expect(render('# T\n\n## 1. A', '{{body}}')).toContain('html-validate-disable-block valid-id');
    expect(render('# T\n\n## A', '{{body}}')).not.toContain('html-validate');
  });
});

describe('extractQuestions', () => {
  const createFaqRenderer = () => createRenderer({ lang: 'en', legacyAnchors: [] });
  const extract = (markdown) => extractQuestions(createFaqRenderer().parse(markdown, {}));

  it('takes each heading with the text up to the next heading, whatever its level', () => {
    expect(extract('## A?\nOne.\n\nTwo.\n\n### B `b`? \nThree.')).toEqual([
      { name: 'A?', answer: 'One.\nTwo.' },
      { name: 'B b?', answer: 'Three.' },
    ]);
  });

  it('leaves out the page title and headings that only group questions', () => {
    const markdown =
      '# FAQ\n\nIntroduction.\n\n## Group\n\n### A?\nYes.\n\n# Second group\n\n## B?\nNo.';
    expect(extract(markdown).map(({ name }) => name)).toEqual(['A?', 'B?']);
  });

  it('leaves out a heading followed by nothing but an image or an anchor', () => {
    const markdown =
      '## A\n\n<img src="/images/docs/a.png" alt="a">\n\n<a id="old"></a>\n\n## B?\nYes.\n\n## C';
    expect(extract(markdown)).toEqual([{ name: 'B?', answer: 'Yes.' }]);
  });

  it('turns links, emphasis, line breaks and lists into plain text', () => {
    const markdown =
      '## A?\n**See** [the terms](/legal/en/tnc)\nor ask.<br>Steps:\n' +
      '1. First\n2. Second\n\nAlso:\n\n- <b>x</b> < y & z';
    expect(extract(markdown)).toEqual([
      {
        name: 'A?',
        answer: 'See the terms or ask.\nSteps:\n1. First\n2. Second\nAlso:\n- x < y & z',
      },
    ]);
  });

  it('fails for content it cannot turn into text instead of dropping it', () => {
    for (const block of ['<div>Text</div>', '```\ncode\n```', '::: tip Title\nText\n:::']) {
      expect(() => extract(`## A?\n\n${block}`)).toThrow('FAQ answer "A?"');
    }
  });

  it('agrees with the rule applied to the generated page', () => {
    const markdown =
      '# FAQ\n\nIntroduction.\n\n## Group\n\n### A?\nYes.\n\n- a\n\n## B\n\n<a id="old"></a>\n\n## C & D?\n1. x';
    const page = element(createFaqRenderer().render(markdown));
    expect(questionHeadings(page)).toEqual(['A?', 'C & D?']);
    expect(extract(markdown).map(({ name }) => name)).toEqual(questionHeadings(page));
  });
});

describe('structured data', () => {
  const texts = { title: 'FAQ', description: 'Description' };
  const blocks = (name, markdown) =>
    [
      ...renderPage({
        name,
        lang: 'fr',
        markdown,
        legacyAnchors: [],
        meta: { fr: { index: texts, [name]: texts } },
        dictionary: {},
        template: '{{structuredData}}',
      }).matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g),
    ].map(([, json]) => json);

  it('gives the FAQ page its questions in the language of the page', () => {
    const [breadcrumb, faq, ...rest] = blocks('faq', '# FAQ\n\n## A?\nUse `</script>`.');
    expect(rest).toEqual([]);
    expect(JSON.parse(breadcrumb)['@type']).toBe('BreadcrumbList');
    expect(JSON.parse(faq)).toEqual({
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      url: 'https://dfx.swiss/help/fr/faq',
      inLanguage: 'fr',
      mainEntity: [
        {
          '@type': 'Question',
          name: 'A?',
          acceptedAnswer: { '@type': 'Answer', text: 'Use </script>.' },
        },
      ],
    });
  });

  it('gives every other page its breadcrumbs only', () => {
    expect(blocks('tnc', '# T\n\n## A?\nYes.')).toHaveLength(1);
  });
});

describe('visibleText', () => {
  it('breaks lines at blocks and collapses white space', () => {
    expect(visibleText(element('<h1>A</h1><p>b\n <em>c</em>.<br>d</p><ul><li>e</li></ul>'))).toBe(
      'A\nb c.\nd\ne',
    );
  });
});

describe('resolvePagesPath', () => {
  const files = new Set(['index.html', 'help.html', 'help/de/index.html', 'help/de/faq.html']);
  const resolvePath = (path) => resolvePagesPath(path, (file) => files.has(file));

  it('serves pages like Cloudflare Pages', () => {
    expect(resolvePath('/')).toEqual({ file: 'index.html' });
    expect(resolvePath('/help.html')).toEqual({ file: 'help.html' });
    expect(resolvePath('/help')).toEqual({ file: 'help.html' });
    expect(resolvePath('/help/')).toEqual({ redirect: '/help' });
    expect(resolvePath('/help/de')).toEqual({ redirect: '/help/de/' });
    expect(resolvePath('/help/de/')).toEqual({ file: 'help/de/index.html' });
    expect(resolvePath('/help/de/faq')).toEqual({ file: 'help/de/faq.html' });
    expect(resolvePath('/help/de/none')).toBeNull();
    expect(resolvePath('/none/')).toBeNull();
  });
});
