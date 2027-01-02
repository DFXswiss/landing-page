/**
 * Pure, side-effect-free language helpers shared by js/i18n.js and
 * js/faq-redirect.js.
 *
 * Loaded as a classic script *before* either of them so window.DfxI18nCore exists
 * when they run. Kept free of DOM/network access so it can be unit-tested in
 * isolation with 100% coverage (see test/i18n-core.test.mjs); the DOM and fetch
 * glue stays in js/i18n.js and is covered by the Playwright functional suite.
 */
(function (global) {
  'use strict';

  // Resolve the active language from the candidates the page can offer, in
  // priority order: language of the page's own path (see langFromPath; absent on
  // pages that exist once for all languages) → explicit ?lang= → stored choice →
  // browser language → the explicit default. A candidate only wins if it is in
  // `supported`.
  // `navigatorLang` is the raw navigator.language string (always present in a
  // browser); an empty string simply means "no preference" and falls through.
  function resolveLang(options) {
    var supported = options.supported;
    var browserLang = options.navigatorLang.slice(0, 2);

    if (options.pathLang && supported.indexOf(options.pathLang) !== -1) {
      return options.pathLang;
    }
    if (options.urlLang && supported.indexOf(options.urlLang) !== -1) {
      return options.urlLang;
    }
    if (options.storedLang && supported.indexOf(options.storedLang) !== -1) {
      return options.storedLang;
    }
    if (supported.indexOf(browserLang) !== -1) {
      return browserLang;
    }
    return options.defaultLang;
  }

  // Rewrite an app.dfx.swiss link so it carries the active language. Returns the
  // rewritten href, or null when the href is not a parsable URL (caller leaves
  // the original href untouched).
  function rewriteAppLink(href, lang) {
    try {
      var url = new URL(href);
      url.searchParams.set('lang', lang);
      return url.toString();
    } catch (e) {
      return null;
    }
  }

  // Rewrite the language segment of a link to a per-language content page
  // (/legal/en/tnc → /legal/<lang>/tnc, /help/en/#top → /help/<lang>/#top),
  // root-relative or absolute on https://dfx.swiss. Returns any other href
  // unchanged.
  function rewriteContentLink(href, lang) {
    return href.replace(
      /^((?:https:\/\/dfx\.swiss)?\/(?:legal|help)\/)[a-z]{2}(?=[/?#]|$)/,
      '$1' + lang,
    );
  }

  // Derive the language of a per-language content page from its pathname
  // (/legal/<lang>/…, /help/<lang>/…). Returns null for every other page and for
  // a language that is not in `supported`.
  function langFromPath(pathname, supported) {
    var match = pathname.match(/^\/(?:legal|help)\/([a-z]{2})(?:\/|$)/);
    if (match && supported.indexOf(match[1]) !== -1) {
      return match[1];
    }
    return null;
  }

  // The language to store for the next page view, or null when nothing may be
  // stored: a path language (see langFromPath) holds for that page view only,
  // because redirects such as /imprint lead visitors of every language to the
  // English page.
  function langToStore(pathLang, lang) {
    return pathLang === null ? lang : null;
  }

  // Whether the page has to stay hidden until its translation is applied. A page
  // with a path language (see langFromPath) is served in that language already;
  // every other page is served in `authoredLang`.
  function needsHiding(pathLang, lang, authoredLang) {
    return pathLang === null && lang !== authoredLang;
  }

  // The address of the FAQ page for a visitor of the former /faq.html: the
  // language moves from ?lang= into the path, other parameters and the fragment
  // stay. `search` and `hash` are those of window.location.
  function faqUrl(lang, search, hash) {
    var params = new URLSearchParams(search);
    params.delete('lang');
    var query = params.toString();
    return '/help/' + lang + '/faq' + (query === '' ? '' : '?' + query) + hash;
  }

  global.DfxI18nCore = {
    resolveLang: resolveLang,
    rewriteAppLink: rewriteAppLink,
    rewriteContentLink: rewriteContentLink,
    langFromPath: langFromPath,
    langToStore: langToStore,
    needsHiding: needsHiding,
    faqUrl: faqUrl,
  };
})(window);
