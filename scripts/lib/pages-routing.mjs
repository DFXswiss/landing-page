/**
 * Which file Cloudflare Pages serves for a URL path:
 *   /help/de/faq  -> help/de/faq.html
 *   /help/de/     -> help/de/index.html
 *   /help/de      -> redirect to /help/de/
 *   /help         -> help.html (a page wins over a directory of the same name)
 *   /help/        -> redirect to /help, as long as there is no help/index.html
 *
 * `isFile` tells whether a path relative to the site root is a file. Returns
 * { file }, { redirect } or null (404). Pages also redirects /x.html to /x; that
 * is left out, because the older pages link to each other with ".html".
 */
export function resolvePagesPath(pathname, isFile) {
  const path = pathname.replace(/^\/+/, '');
  if (path === '' || path.endsWith('/')) {
    if (isFile(`${path}index.html`)) return { file: `${path}index.html` };
    const page = path.replace(/\/+$/, '');
    return page !== '' && isFile(`${page}.html`) ? { redirect: `/${page}` } : null;
  }
  if (isFile(path)) return { file: path };
  if (isFile(`${path}.html`)) return { file: `${path}.html` };
  return isFile(`${path}/index.html`) ? { redirect: `/${path}/` } : null;
}
