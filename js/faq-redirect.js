// Leads /faq and /faq.html to /help/<lang>/faq in the language the former FAQ page
// would have shown. Needs js/lib/i18n-core.js to be loaded first.
(function () {
  'use strict';

  // The browser can refuse storage (blocked); the redirect works without it.
  function readStoredLang() {
    try {
      return localStorage.getItem('dfx-lang');
    } catch (error) {
      console.warn('faq-redirect: failed to read the stored language.', error);
      return null;
    }
  }

  function storeLang(value) {
    try {
      localStorage.setItem('dfx-lang', value);
    } catch (error) {
      console.warn('faq-redirect: failed to store the language "' + value + '".', error);
    }
  }

  var urlLang = new URLSearchParams(window.location.search).get('lang');
  var lang = window.DfxI18nCore.resolveLang({
    pathLang: null,
    urlLang: urlLang,
    storedLang: readStoredLang(),
    navigatorLang: navigator.language,
    supported: ['de', 'en', 'fr', 'it'],
    defaultLang: 'de',
  });

  // Only ?lang= is a choice; the browser language and the default are not.
  if (lang === urlLang) {
    storeLang(lang);
  }

  window.location.replace(
    window.DfxI18nCore.faqUrl(lang, window.location.search, window.location.hash),
  );
})();
