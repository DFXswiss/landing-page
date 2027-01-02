import { describe, expect, test } from 'vitest';

// Importing the classic script runs it against the jsdom window and exposes the
// helpers on window.DfxI18nCore without any side effects.
import '../js/lib/i18n-core.js';

const {
  resolveLang,
  rewriteAppLink,
  rewriteContentLink,
  langFromPath,
  langToStore,
  needsHiding,
  faqUrl,
} = window.DfxI18nCore;

const SUPPORTED = ['de', 'en', 'fr', 'it'];

function resolve(overrides) {
  return resolveLang({
    pathLang: null,
    urlLang: null,
    storedLang: null,
    navigatorLang: '',
    supported: SUPPORTED,
    defaultLang: 'de',
    ...overrides,
  });
}

describe('resolveLang', () => {
  test('prefers the language of the path over everything else', () => {
    expect(
      resolve({ pathLang: 'de', urlLang: 'fr', storedLang: 'it', navigatorLang: 'en-US' }),
    ).toBe('de');
  });

  test('ignores an unsupported path language and falls through to ?lang=', () => {
    expect(resolve({ pathLang: 'pt', urlLang: 'fr' })).toBe('fr');
  });

  test('prefers a supported ?lang= over the stored choice and the browser language', () => {
    expect(resolve({ urlLang: 'fr', storedLang: 'it', navigatorLang: 'en-US' })).toBe('fr');
  });

  test('ignores an unsupported ?lang= and falls through to the stored choice', () => {
    expect(resolve({ urlLang: 'pt', storedLang: 'it', navigatorLang: 'en-US' })).toBe('it');
  });

  test('uses the stored choice when there is no ?lang=', () => {
    expect(resolve({ storedLang: 'en', navigatorLang: 'fr-FR' })).toBe('en');
  });

  test('ignores an unsupported stored choice and falls through to the browser language', () => {
    expect(resolve({ storedLang: 'pt', navigatorLang: 'fr-FR' })).toBe('fr');
  });

  test('derives the two-letter browser language when nothing else matches', () => {
    expect(resolve({ navigatorLang: 'it-CH' })).toBe('it');
  });

  test('returns the explicit default for an unsupported browser language', () => {
    expect(resolve({ navigatorLang: 'pt-BR' })).toBe('de');
  });

  test('falls back to the explicit default when the browser language is empty', () => {
    expect(resolve({ navigatorLang: '' })).toBe('de');
  });
});

describe('rewriteAppLink', () => {
  test('sets the lang query param, preserving existing params', () => {
    expect(rewriteAppLink('https://app.dfx.swiss/?foo=1', 'fr')).toBe(
      'https://app.dfx.swiss/?foo=1&lang=fr',
    );
  });

  test('replaces an existing lang param', () => {
    expect(rewriteAppLink('https://app.dfx.swiss/?lang=de', 'it')).toBe(
      'https://app.dfx.swiss/?lang=it',
    );
  });

  test('returns null for a non-parsable href', () => {
    expect(rewriteAppLink('not a url', 'de')).toBeNull();
  });
});

describe('rewriteContentLink', () => {
  test.each([
    ['/legal/de/tnc', '/legal/fr/tnc'],
    ['/legal/en/tnc', '/legal/fr/tnc'],
    ['/legal/en/tnc#fees', '/legal/fr/tnc#fees'],
    ['/help/en/faq?ref=1', '/help/fr/faq?ref=1'],
    ['/help/en/', '/help/fr/'],
    ['/help/en', '/help/fr'],
    ['https://dfx.swiss/legal/en/privacy', 'https://dfx.swiss/legal/fr/privacy'],
  ])('swaps the language segment of %s', (href, expected) => {
    expect(rewriteContentLink(href, 'fr')).toBe(expected);
  });

  test.each([
    'help.html',
    '/help.html',
    '/legal/imprint',
    '/images/legal/en/seal.png',
    'https://app.dfx.swiss/help/en/faq',
    'https://example.com/legal/en/tnc',
  ])('leaves %s unchanged', (href) => {
    expect(rewriteContentLink(href, 'fr')).toBe(href);
  });
});

describe('langFromPath', () => {
  test.each([
    ['/legal/it/tnc', 'it'],
    ['/legal/de/tnc.html', 'de'],
    ['/help/fr/', 'fr'],
    ['/help/en', 'en'],
  ])('reads the language of %s', (pathname, expected) => {
    expect(langFromPath(pathname, SUPPORTED)).toBe(expected);
  });

  test.each(['/', '/help.html', '/help/', '/en/legal/tnc', '/legal/english/tnc'])(
    'returns null for %s, which carries no language segment',
    (pathname) => {
      expect(langFromPath(pathname, SUPPORTED)).toBeNull();
    },
  );

  test('returns null for an unsupported language', () => {
    expect(langFromPath('/legal/pt/tnc', SUPPORTED)).toBeNull();
  });
});

describe('langToStore', () => {
  test('stores the active language on a page without a path language', () => {
    expect(langToStore(null, 'fr')).toBe('fr');
  });

  test('stores nothing when the path decides the language', () => {
    expect(langToStore('en', 'en')).toBeNull();
  });
});

describe('needsHiding', () => {
  test('hides a page that still has to be translated', () => {
    expect(needsHiding(null, 'en', 'de')).toBe(true);
  });

  test('shows a page at once in the language it is authored in', () => {
    expect(needsHiding(null, 'de', 'de')).toBe(false);
  });

  test.each(['de', 'en'])('shows a page with the path language %s at once', (lang) => {
    expect(needsHiding(lang, lang, 'de')).toBe(false);
  });
});

describe('faqUrl', () => {
  test.each([
    ['', '', '/help/fr/faq'],
    ['?lang=fr', '#iban-kosten', '/help/fr/faq#iban-kosten'],
    ['?utm_source=a%20b&lang=pt', '', '/help/fr/faq?utm_source=a+b'],
    ['?ref=1&lang=fr&x=2', '#laender', '/help/fr/faq?ref=1&x=2#laender'],
  ])('leads "%s" with the fragment "%s" to %s', (search, hash, expected) => {
    expect(faqUrl('fr', search, hash)).toBe(expected);
  });
});
