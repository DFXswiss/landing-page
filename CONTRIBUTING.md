# Contributing

The DFX landing page is a static HTML site (a Webflow export plus hand-written
CSS/JS). There is **no build step** for the site itself — the dev dependencies
exist only for formatting, the quality gates below and the generator of the
[legal texts, FAQ and guides](#legal-texts-faq-and-guides), whose output is
committed.

## Setup

- **Node 24** (`engines.node >=24.0.0 <25`)
- **Docker** — only for the visual regression gate

```bash
npm install
npm run serve   # preview at http://127.0.0.1:4173 (Cloudflare-Pages-like routing)
```

The `origin` remote must point at `DFXswiss/landing-page`, not a personal fork —
pushes go straight to upstream, there is no fork workflow.

## What you may edit

- HTML content (copy, sections, structure) in the root `*.html`
- Legal texts, FAQ and guides in `content/<lang>/*.md` (see below)
- Your own CSS in `css/dfx-dark-theme.css` or new stylesheets
- Your own JS in `js/` (the pure, reusable logic belongs in `js/lib/`)
- i18n in `i18n/{de,en,fr,it}.json` — **keep all four languages in sync**, never
  just one (`npm run check:site` fails on missing translations or key drift)
- SEO/meta tags, schema/JSON-LD, `robots.txt`, `sitemap.xml`, `llms.txt`
- Store images under `images/` locally; do not hot-link external CDN URLs

## Legal texts, FAQ and guides

The pages under `/legal/<lang>/` and `/help/<lang>/` are generated from Markdown,
and the generated HTML is committed because the site is deployed without a build:

1. Edit `content/<lang>/<page>.md` — **never** `legal/**/*.html` or
   `help/**/*.html`. Title and description of a page live in `content/meta.json`.
2. Run `npm run build:content`.
3. Commit the Markdown **and** the generated HTML.

Also run it after changing a `nav.*` or `footer.*` text in `i18n/` or the page
template `scripts/templates/content-page.html`. `npm run check:content` — part of
`npm run check:site` and with it of CI — fails when a page and its source drift
apart.

- Page list, URLs and Markdown features: `scripts/lib/content.mjs`. Notes are
  written as `::: warning Title` … `:::` (also `tip`, `danger`). Styles:
  `css/dfx-content.css`.
- Links between these pages are absolute paths without `.html`, for example
  `/legal/de/tnc#gebuhren`. Images belong in `images/docs/`.
- A heading's text determines its anchor. These anchors were public on
  docs.dfx.swiss and are linked from elsewhere, so every one of them has to stay.
  When you reword such a heading, put `<a id="old-anchor"></a>` in front of it.
- `faq.html` is no content page any more: it only leads old addresses to
  `/help/<lang>/faq` in the language of `?lang=`, the stored choice or the browser
  (`js/faq-redirect.js`), which a rule in `_redirects` cannot do. Put no rule for
  `/faq` there.
- The anchors of the former `faq.html` (`/faq.html?lang=fr#iban-kosten`) have to stay
  too, in all four languages. `content/faq-legacy-anchors.json` names for each of them the anchor of its heading
  per language. When you reword a heading listed there, enter its new anchor; the
  generator fails while one has no heading.
- The structured data (`FAQPage`) of the FAQ comes from `content/<lang>/faq.md` too:
  each heading with text before the next heading is a question, that text its answer.
  The page title and headings that only group questions are left out.
- `npm run check:parity` compares the pages with docs.dfx.swiss as it was when its
  content moved here (`scripts/fixtures/`). It proves the move and is no gate: an
  intended change of a text makes it fail, unless it is listed with its reason in
  `INTENDED_FAQ_CHANGES` (`scripts/check-content-parity.mjs`).

## What not to touch

- The Webflow runtime: existing `data-wf-*` attributes, `css/webflow.css`,
  `js/webflow.js` (cleanup is tracked separately as issue #108 — only there)
- `.github/workflows/*`, DNS, Cloudflare, server config, tokens, GitHub secrets

## Code style

- **No silent fallbacks**: no `?? default`, no `|| default`, no empty `catch`,
  no default parameters that paper over a missing value — fail loudly or ask.
- **Comments only for non-obvious constraints/workarounds**; prefer
  self-explanatory code.
- **One task per change** — no speculative features or drive-by refactors.

## Quality gates

Every pull request must pass the gates below; CI runs them as **required status
checks**, so a PR that breaks any one of them cannot be merged.

| Gate              | Command                 | What it enforces                                                                                                                                                |
| ----------------- | ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Formatting        | `npm run format:check`  | Prettier formatting of the maintained code (the Webflow export and vendored assets are ignored)                                                                 |
| HTML validity     | `npm run validate:html` | Valid markup on every page                                                                                                                                      |
| Generated pages   | `npm run check:content` | `legal/` and `help/` match their sources in `content/`, none missing or left over, and every anchor of docs.dfx.swiss and of the former `faq.html` still exists |
| Site completeness | `npm run check:site`    | `check:content`, then on root pages, `legal/` and `help/` what is listed [below](#what-checksite-enforces)                                                      |
| Unit coverage     | `npm run test:coverage` | 100% line/branch/function/statement coverage of the extracted browser logic (`js/lib/**`)                                                                       |
| Visual regression | `npm run e2e:docker`    | Every view in the visual matrix (page × viewport × language × interactive state) matches its committed baseline, then `check:visual`                            |

`npm run check` runs the first five locally in one go. The visual gate runs in a
pinned container (see below).

### What `check:site` enforces

- i18n key parity across de/en/fr/it, every `data-i18n` key translated, valid
  JSON and JSON-LD.
- Every internal link leads to a file or a redirect, resolved like Cloudflare Pages
  (`/legal/de/tnc`, `/help/de/`), and its `#anchor` exists on the target page. Links
  that were already dead in the source text are listed with their reason in
  `DEAD_LINKS` (`scripts/check-site.mjs`).
- `sitemap.xml` lists exactly the public pages and the AI text files; the entries of
  generated pages carry all language alternates.
- Each public page has a valid `lang` and names its own URL as canonical and
  `og:url`. On a generated page, `lang` and the hreflang alternates fit its path and
  no image comes from another host.
- The `FAQPage` data of each FAQ page holds exactly the questions of the page, each
  with an answer.
- A redirect page (`REDIRECT_PAGES` in the script: `faq.html`) is not indexed, not in
  the sitemap, and names its target as canonical and for visitors without JavaScript.
- No file names docs.dfx.swiss, apart from `RETIRED_HOST_ALLOWED` in the script.

An exception that is no longer needed fails the check too: remove it.

### CI

- **Quality** (`.github/workflows/quality.yml`) — formatting, HTML validity, site
  completeness (with the generated pages) and unit coverage.
- **Screenshots** (`.github/workflows/visual.yml`) — the visual gate, in the
  pinned Playwright container.

Both run on every pull request and on pushes to `develop`/`main`.

## Browser JS and unit coverage

The shipped browser scripts in `js/` are classic, DOM-coupled IIFEs. Rather than
chase 100% coverage through the DOM, the **pure** logic is extracted into
`js/lib/` (side-effect free, exposed on a `window.*` global) and unit-tested to
100% with Vitest + jsdom. Everything else — i18n application, the language
switcher, the AI popup, scroll-reveal, click tracking — is covered end-to-end by
the Playwright functional suite (`tests/behavior.spec.mjs`).

If you add a file under `js/lib/`, it must reach 100% coverage or the Quality
gate fails (the threshold reports every matched file, tested or not).

## Visual regression & baselines

Screenshots are only reproducible when they render against the exact browsers the
baselines were generated with. Therefore:

- Baselines are generated and compared **inside the pinned container**
  (`mcr.microsoft.com/playwright:v<version>-noble`).
- `@playwright/test` is pinned to an **exact** version equal to that image tag. A
  guard step in `visual.yml` reads the tag back from the workflow and fails the
  build if the two drift apart.
- **Never** generate baselines on macOS/Windows — they would not match the Linux
  CI render.

```bash
npm run e2e:docker          # run the suite + compare against baselines + check:visual
npm run e2e:docker:update   # regenerate baselines after an intentional UI change
```

When you intentionally change the look of a page, run `e2e:docker:update` and
commit the updated PNGs under `tests/__screenshots__/`.

The visual matrix lives in `tests/pages.mjs` (`VIEWS`). It covers each public page
across **three viewports** — `desktop-chromium`, `tablet-chromium` (834px, which
exercises the `@media (max-width: 1024px)` layer and the burger nav) and
`mobile-safari` — plus one extra **language** render per page (rotating en/fr/it,
to catch localized layout/overflow) and three interactive **states** (open FAQ
accordion, open burger nav, AI popup). The generated pages share one template, so
the matrix shows each of the eight once and each kind of page (index, FAQ, guide,
legal text) in two languages (`CONTENT_VIEWS`); the smoke spec loads all 32 URLs.
After changing a text in `content/`, regenerate the baselines of the views that show
it. Each view has a unique `slug` used for both
the baseline filename and the test title. `check:visual` enforces that every
view × applicable viewport has exactly one committed baseline and nothing is
orphaned, and that the report ran them all (project-skipped views — e.g. the
burger nav on desktop — are allowed).

Full-page shots mask `<canvas>` and `<video>` (non-deterministic pixels) and
byte-compare the rest. The two overlay states (AI popup, open burger nav) exist
only on the home page, over the autoplaying hero `<video>` — so they are captured
as **element** screenshots of the overlay itself (no video in frame, no mask),
not a masked full-page shot that would assert nothing.

### Bumping Playwright

Bump the `@playwright/test` pin in `package.json` **and** the `image:` tag in
`.github/workflows/visual.yml` together (same version), then regenerate the
baselines in the container. The guard step enforces that they stay in lockstep.

## Before every push

- Run **`npm run check`** — it must be green (these are required CI checks).
- For intentional layout/design changes, regenerate the baselines in the
  container (`npm run e2e:docker:update`) and commit the updated PNGs.
- Sanity-check the page locally (`npm run serve`): main + sub-pages load,
  DE/EN/FR/IT switching works, mobile view, no console errors.

## Branch & deploy flow

Content edits flow through the `joshua` branch (an editor workspace):

- Push to `joshua` → preview deploy to `joshua.dfx.swiss`, and an auto PR
  `joshua → develop` is opened/updated. **Never push directly to `develop` or
  `main`.**
- `develop` → `dev.dfx.swiss`, and an auto release PR `develop → main` is opened.
- `main` → production (`dfx.swiss`).

Open PRs as **drafts**; the maintainer reviews and merges. Keep `joshua` in sync
with `develop` (`git merge origin/develop`) before larger changes.
