(function() {
  var SUPPORTED = ['de','en','fr','it'];
  var pathLang = window.DfxI18nCore.langFromPath(window.location.pathname, SUPPORTED);

  function getLang() {
    var params = new URLSearchParams(window.location.search);
    var storedLang = null;
    try { storedLang = localStorage.getItem('dfx-lang'); } catch(e) { storedLang = null; }
    return window.DfxI18nCore.resolveLang({
      pathLang: pathLang,
      urlLang: params.get('lang'),
      storedLang: storedLang,
      navigatorLang: navigator.language,
      supported: SUPPORTED,
      defaultLang: 'de'
    });
  }

  // The browser can refuse storage (blocked or full); the page works without it.
  function storeLang(value) {
    try {
      localStorage.setItem('dfx-lang', value);
    } catch (error) {
      console.warn('i18n: failed to store the language "' + value + '".', error);
    }
  }

  var lang = getLang();
  var langToStore = window.DfxI18nCore.langToStore(pathLang, lang);
  if (langToStore !== null) {
    storeLang(langToStore);
  }
  document.documentElement.lang = lang;

  // Hide content until translations are applied (prevents FOUC for non-German users)
  if (window.DfxI18nCore.needsHiding(pathLang, lang, 'de')) {
    document.documentElement.style.visibility = 'hidden';
  }

  // Determine base path for i18n files (works from root or subdirectory)
  var scripts = document.getElementsByTagName('script');
  var basePath = '';
  for (var i = 0; i < scripts.length; i++) {
    var src = scripts[i].getAttribute('src');
    if (src && src.indexOf('i18n.js') !== -1) {
      basePath = src.replace(/js\/i18n\.js.*$/, '');
      break;
    }
  }

  // Update app.dfx.swiss links to include current language
  function updateAppLinks() {
    var links = document.querySelectorAll('a[href*="app.dfx.swiss"]');
    links.forEach(function(link) {
      var next = window.DfxI18nCore.rewriteAppLink(link.getAttribute('href'), lang);
      if (next !== null) {
        link.setAttribute('href', next);
      }
    });
  }

  // Point links to the per-language pages (/legal/<lang>/…, /help/<lang>/…) at the
  // current language. On such a page itself every link is served with the language
  // its text intends (a legal text may name another one), so nothing is rewritten.
  function updateContentLinks() {
    if (pathLang !== null) return;
    var links = document.querySelectorAll('a[href*="/legal/"], a[href*="/help/"]');
    links.forEach(function(link) {
      link.setAttribute('href', window.DfxI18nCore.rewriteContentLink(link.getAttribute('href'), lang));
    });
  }

  function applyTranslations(translations) {
    // Replace textContent for data-i18n elements
    document.querySelectorAll('[data-i18n]').forEach(function(el) {
      var key = el.getAttribute('data-i18n');
      if (translations[key] !== undefined) {
        el.textContent = translations[key];
      }
    });

    // Replace innerHTML for data-i18n-html elements
    document.querySelectorAll('[data-i18n-html]').forEach(function(el) {
      var key = el.getAttribute('data-i18n-html');
      if (translations[key] !== undefined) {
        el.innerHTML = translations[key];
      }
    });

    // Meta tags: the i18n dictionaries carry a single global meta.title /
    // meta.description that describes the HOMEPAGE only. Applying it on a subpage
    // would clobber that page's own unique <title>/description/OG/Twitter tags
    // (giving every subpage the homepage's metadata for non-German visitors), so
    // the meta translation is scoped to the homepage. Subpages keep their authored
    // meta as-is.
    var metaPath = window.location.pathname.replace(/\/index\.html$/, '/');
    var isHomePage = metaPath === '/' || metaPath === '';
    if (isHomePage) {
      // Update document title
      if (translations['meta.title']) {
        document.title = translations['meta.title'];
      }

      // Update meta description
      var metaDesc = document.querySelector('meta[name="description"]');
      if (metaDesc && translations['meta.description']) {
        metaDesc.setAttribute('content', translations['meta.description']);
      }

      // Update og:title
      var ogTitle = document.querySelector('meta[property="og:title"]');
      if (ogTitle && translations['meta.title']) {
        ogTitle.setAttribute('content', translations['meta.title']);
      }

      // Update og:description
      var ogDesc = document.querySelector('meta[property="og:description"]');
      if (ogDesc && translations['meta.description']) {
        ogDesc.setAttribute('content', translations['meta.description']);
      }

      // Update twitter:title
      var twTitle = document.querySelector('meta[property="twitter:title"]');
      if (twTitle && translations['meta.title']) {
        twTitle.setAttribute('content', translations['meta.title']);
      }

      // Update twitter:description
      var twDesc = document.querySelector('meta[property="twitter:description"]');
      if (twDesc && translations['meta.description']) {
        twDesc.setAttribute('content', translations['meta.description']);
      }
    }

    // Update links
    updateAppLinks();
    updateContentLinks();

    // Show content after translations are applied
    document.documentElement.style.visibility = '';
  }

  // Start fetch early, but apply only after DOM is ready
  var translationPromise = fetch(basePath + 'i18n/' + lang + '.json')
    .then(function(r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    });

  function onReady(fn) {
    if (document.readyState !== 'loading') {
      fn();
    } else {
      document.addEventListener('DOMContentLoaded', fn);
    }
  }

  translationPromise
    .then(function(translations) {
      onReady(function() { applyTranslations(translations); });
    })
    .catch(function(err) {
      console.warn('i18n: failed to load translations, falling back to German.', err);
      onReady(function() { document.documentElement.style.visibility = ''; });
    });

  // Language switcher and active state
  document.addEventListener('DOMContentLoaded', function() {
    // A data-lang-link is a plain link to the same page in another language; its
    // path decides the language there. Only the click makes it the stored choice.
    document.querySelectorAll('a[data-lang-link]').forEach(function(link) {
      link.addEventListener('click', function() {
        storeLang(this.getAttribute('data-lang-link'));
      });
    });

    document.querySelectorAll('.switcher_link:not([data-lang-link])').forEach(function(link) {
      link.addEventListener('click', function(e) {
        e.preventDefault();
        var newLang = this.getAttribute('lang');
        if (SUPPORTED.indexOf(newLang) === -1) return;
        try { localStorage.setItem('dfx-lang', newLang); } catch(e) {}
        var url = new URL(window.location);
        url.searchParams.set('lang', newLang);
        window.location.href = url.toString();
      });
    });

    // Highlight active language in switcher
    document.querySelectorAll('.switcher_link').forEach(function(link) {
      if (link.getAttribute('lang') === lang) {
        link.classList.add('is-active');
      }
    });
  });
})();
