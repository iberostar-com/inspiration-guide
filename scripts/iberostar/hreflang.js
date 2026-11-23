import { LOCALES, parseGuidePath } from './translation-identity.js';
import { readCurrentPage, resolveArticleTranslations } from './translation-resolver.js';

// Provisional policy: SEO must confirm EN-US before release.
const X_DEFAULT_LOCALE = 'en-us';
const INDEX_URL = '/query-index.json';

let alternatesPromise = null;
let initialization = 0;

function hreflangTag(locale) {
  const [language, market] = locale.split('-');
  return language === 'en' && market === 'gb' ? 'en-GB' : language;
}

function currentLocale() {
  const [segment = ''] = window.location.pathname.split('/').filter(Boolean);
  const locale = segment.toLowerCase();
  return LOCALES.includes(locale) ? locale : '';
}

function alternateOrigin() {
  const href = document.querySelector('link[rel="canonical"]')?.getAttribute('href') || '';
  try {
    return new URL(href, window.location.origin).origin;
  } catch (error) {
    return window.location.origin;
  }
}

function normalizePath(value) {
  const path = `${value || ''}`.trim();
  return path.length > 1 ? path.replace(/\/+$/, '') : path;
}

async function publishedPaths() {
  try {
    const response = await fetch(INDEX_URL, { headers: { Accept: 'application/json' } });
    if (!response.ok) return null;
    const payload = await response.json();
    return new Set((payload?.data || []).map((row) => normalizePath(row.path)));
  } catch (error) {
    return null;
  }
}

async function resolveAlternates() {
  const locale = currentLocale();
  if (!locale) return new Map();

  const path = normalizePath(window.location.pathname);
  const relative = path.slice(`/${locale}`.length);
  const paths = await publishedPaths();
  if (!paths || !paths.has(path)) return new Map();

  const alternates = new Map();
  LOCALES.forEach((target) => {
    const targetPath = `/${target}${relative}`;
    if (paths.has(targetPath)) alternates.set(target, targetPath);
  });
  return alternates;
}

export function localeAlternates() {
  if (!alternatesPromise) alternatesPromise = resolveAlternates();
  return alternatesPromise;
}

async function decorateLegacyHreflang() {
  if (document.head.querySelector('link[hreflang]')) return;

  const alternates = await localeAlternates();
  if (!alternates.size) return;

  const origin = alternateOrigin();
  const seen = new Set();
  const links = [];
  let xDefault = null;

  alternates.forEach((targetPath, locale) => {
    const tag = hreflangTag(locale);
    if (seen.has(tag)) return;
    seen.add(tag);

    const url = `${origin}${targetPath}`;
    links.push({ tag, url });
    if (locale === X_DEFAULT_LOCALE) xDefault = { tag: 'x-default', url };
  });

  if (!links.length) return;
  if (xDefault) links.push(xDefault);

  const fragment = document.createDocumentFragment();
  links.forEach(({ tag, url }) => {
    const link = document.createElement('link');
    link.setAttribute('rel', 'alternate');
    link.setAttribute('hreflang', tag);
    link.setAttribute('href', url);
    fragment.append(link);
  });
  document.head.append(fragment);
}

function articleTag(locale) {
  const [language, market] = locale.split('-');
  return `${language}-${market.toUpperCase()}`;
}

function warn(message, detail) {
  // eslint-disable-next-line no-console
  console.warn(`[hreflang] ${message}`, detail);
}

function eligibleSeoUrl(translation, locale, origin) {
  if (translation.state !== 'verified' || !translation.seoEligible) return '';

  const parsed = parseGuidePath(translation.seoUrl, { trustedOrigins: [origin] });
  if (!parsed || parsed.locale !== locale || !parsed.segments.length) {
    warn('Invalid article SEO URL', { locale, seoUrl: translation.seoUrl });
    return '';
  }
  const url = new URL(translation.seoUrl);
  if (url.username || url.password || url.search || url.hash) {
    warn('Invalid article SEO URL', { locale, seoUrl: translation.seoUrl });
    return '';
  }
  return translation.seoUrl;
}

/**
 * Reconciles article alternates only after a complete shared resolution. A failed or
 * superseded lookup never changes the head; calling again retries through the shared cache.
 */
export default async function decorateHreflang({ force = false } = {}) {
  initialization += 1;
  const request = initialization;
  const page = readCurrentPage(document, window.location);
  if (page.pageType.toLowerCase() !== 'article') {
    await decorateLegacyHreflang();
    return;
  }

  const result = await resolveArticleTranslations(page, { force });
  if (request !== initialization
    || JSON.stringify(page) !== JSON.stringify(readCurrentPage(document, window.location))) return;

  if (result.status !== 'ready'
    || LOCALES.some((locale) => result.locales[locale].state === 'unknown')) {
    warn('Article translation lookup incomplete; preserving head', result.error || result);
    return;
  }
  result.warnings.forEach((warning) => warn('Translation consistency', warning));

  const origin = alternateOrigin();
  const links = new Map();
  LOCALES.forEach((locale) => {
    const url = eligibleSeoUrl(result.locales[locale], locale, origin);
    if (url) links.set(articleTag(locale), url);
  });

  const self = links.get(articleTag(result.currentLocale));
  if (self && page.canonicalHref && self !== page.canonicalHref) {
    // Overriding one member locally would break reciprocity with the indexed cluster.
    warn('Current canonical disagrees with translation index; preserving head');
    return;
  }
  const xDefault = links.get(articleTag(X_DEFAULT_LOCALE));
  if (xDefault) links.set('x-default', xDefault);

  const fragment = document.createDocumentFragment();
  links.forEach((url, tag) => {
    const link = document.createElement('link');
    link.rel = 'alternate';
    link.hreflang = tag;
    link.href = url;
    fragment.append(link);
  });
  document.head.querySelectorAll('link[rel~="alternate"][hreflang]').forEach((link) => link.remove());
  document.head.append(fragment);
}
