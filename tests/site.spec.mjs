import { expect, test } from '@playwright/test';
import { LANGS, PAGES as CONTENT_PAGES, urlPath } from '../scripts/lib/content.mjs';
import { PAGES } from './pages.mjs';
import { blockExternalNoise } from './helpers.mjs';

const CONTENT_URLS = CONTENT_PAGES.flatMap(({ name }) => LANGS.map((lang) => urlPath(name, lang)));

test.describe('static site smoke checks', () => {
  for (const path of [...PAGES, ...CONTENT_URLS]) {
    test(`${path} loads, renders and has no uncaught script errors`, async ({ page }) => {
      const pageErrors = [];
      page.on('pageerror', (error) => pageErrors.push(error.message));

      await blockExternalNoise(page);

      const response = await page.goto(path);
      expect(response?.ok()).toBeTruthy();

      await expect(page.locator('body')).toBeVisible();

      const title = await page.title();
      expect(title.trim().length).toBeGreaterThan(0);

      const overflow = await page.evaluate(() => {
        const documentWidth = document.documentElement.scrollWidth;
        const viewportWidth = document.documentElement.clientWidth;
        return documentWidth - viewportWidth;
      });
      expect(overflow).toBeLessThanOrEqual(2);

      expect(pageErrors).toEqual([]);
    });
  }
});

test.describe('redirects of the former legal addresses', () => {
  for (const [from, to] of [
    ['/imprint', '/legal/en/imprint'],
    ['/privacy-policy', '/legal/en/privacy'],
    ['/terms-and-conditions', '/legal/en/tnc'],
  ]) {
    test(`${from} leads to ${to}`, async ({ request }) => {
      const redirect = await request.get(from, { maxRedirects: 0 });
      expect(redirect.status()).toBe(301);
      expect(redirect.headers().location).toBe(to);

      const page = await request.get(from);
      expect(page.status()).toBe(200);
      expect(new URL(page.url()).pathname).toBe(to);
      expect(await page.text()).toContain('id="dfx-content"');
    });
  }
});

// Where the page leads to with JavaScript is covered in behavior.spec.mjs.
test.describe('redirect page of the former FAQ', () => {
  for (const path of ['/faq', '/faq.html?lang=fr']) {
    test(`${path} leads to the FAQ without JavaScript and is not indexed`, async ({ request }) => {
      const response = await request.get(path, { maxRedirects: 0 });
      expect(response.status()).toBe(200);
      const html = await response.text();
      expect(html).toContain(
        '<noscript><meta http-equiv="refresh" content="0; url=/help/de/faq"></noscript>',
      );
      for (const lang of LANGS) expect(html).toContain(`<a href="/help/${lang}/faq"`);
      expect(html).toContain('<meta name="robots" content="noindex, follow">');
      expect(html).toContain('<link href="https://dfx.swiss/help/de/faq" rel="canonical">');
    });
  }
});
