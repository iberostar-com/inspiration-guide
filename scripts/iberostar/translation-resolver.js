/**
 * Shared translation resolver for Inspiration Guide articles.
 *
 * Reads the dedicated translation index (`/translations-index.json`), groups pages by their
 * JCR translation identity and returns, per locale, one of four states:
 * `verified`, `missing`, `ambiguous` or `unknown`.
 * Public URLs always come from the index, never from rewriting slugs or locale prefixes.
 *
 * One in-flight index read is shared by every consumer and only complete, valid reads are
 * cached; a transient failure is never cached and never turns into `missing`.
 */
import {
  LOCALES,
  deriveIdentity,
  normalizePublicPath,
  parseGuidePath,
  selectPublicEntry,
  toAbsoluteUrl,
} from './translation-identity.js';

export const TRANSLATION_INDEX_URL = '/translations-index.json';

const DEFAULT_PAGE_SIZE = 500;
const DEFAULT_TIMEOUT_MS = 10000;
const MAX_PAGES = 100;

export class TranslationIndexError extends Error {
  constructor(code, message, cause) {
    super(message);
    this.name = 'TranslationIndexError';
    this.code = code;
    this.cause = cause;
  }
}

async function fetchJson(fetchImpl, url, timeoutMs) {
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

  try {
    const response = await fetchImpl(url, {
      headers: { Accept: 'application/json' },
      credentials: 'same-origin',
      signal: controller?.signal,
    });
    if (!response.ok) throw new TranslationIndexError('http', `HTTP ${response.status} for ${url}`);
    try {
      return await response.json();
    } catch (error) {
      throw new TranslationIndexError('invalid-payload', `Invalid JSON from ${url}`, error);
    }
  } catch (error) {
    if (error instanceof TranslationIndexError) throw error;
    throw new TranslationIndexError('network', `Request failed for ${url}: ${error?.message}`, error);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function pageUrl(indexUrl, limit, offset) {
  return `${indexUrl}${indexUrl.includes('?') ? '&' : '?'}limit=${limit}&offset=${offset}`;
}

/**
 * Reads every page of the index. A read that cannot be proven complete throws.
 */
async function readAllRows(fetchImpl, { indexUrl, pageSize, timeoutMs }) {
  const rows = [];
  let total = null;

  const readPage = async (pagesRead) => {
    if (pagesRead >= MAX_PAGES) {
      throw new TranslationIndexError('incomplete', `Index exceeds ${MAX_PAGES} pages`);
    }

    const payload = await fetchJson(fetchImpl, pageUrl(indexUrl, pageSize, rows.length), timeoutMs);
    const pageTotal = Number(payload?.total);
    if (!Array.isArray(payload?.data) || !Number.isFinite(pageTotal)) {
      throw new TranslationIndexError('invalid-payload', 'Index response has no data or total');
    }
    if (total !== null && pageTotal !== total) {
      throw new TranslationIndexError('unstable', 'Index changed while it was being read');
    }

    total = pageTotal;
    rows.push(...payload.data);

    if (rows.length > total) {
      throw new TranslationIndexError('unstable', 'Index returned more rows than its total');
    }
    if (rows.length === total) return rows;
    if (!payload.data.length) {
      throw new TranslationIndexError('incomplete', `Index ended at ${rows.length} of ${total} rows`);
    }
    return readPage(pagesRead + 1);
  };

  return readPage(0);
}

const pageTypeOf = (entry) => `${entry?.pageType ?? ''}`.trim().toLowerCase();

function unknownLocales(reason) {
  return Object.fromEntries(LOCALES.map((locale) => [locale, { state: 'unknown', reason }]));
}

function describeCurrentPage(page = {}) {
  const pageType = `${page.pageType ?? ''}`.trim().toLowerCase();
  if (pageType !== 'article') return { supported: false, reason: 'not-article' };

  const parsed = parseGuidePath(page.pathname);
  if (!parsed) return { supported: false, reason: 'not-public-guide-path' };

  let origin = '';
  try {
    origin = new URL(page.canonicalHref || page.origin).origin;
  } catch {
    origin = '';
  }

  const identity = deriveIdentity({
    path: page.pathname,
    pageType,
    primaryLanguageUrl: page.primaryLanguageUrl,
  });

  return {
    supported: true,
    pathname: page.pathname,
    locale: parsed.locale,
    origin,
    identity,
  };
}

function locateStates(current, rows) {
  const decorated = rows.map((entry) => ({ entry, identity: deriveIdentity(entry) }));

  // Freshness guard: the index must know the current page and agree with its own identity.
  // Alias and structural variants are compared by identity key, never by raw URL.
  const currentPath = normalizePublicPath(current.pathname);
  const own = decorated.filter(({ entry }) => normalizePublicPath(entry.path) === currentPath);
  if (!own.length) return { locales: unknownLocales('current-page-not-indexed') };
  if (!own.some(({ identity }) => identity.ok && identity.key === current.identity.key)) {
    return { locales: unknownLocales('current-page-index-mismatch') };
  }

  const { key } = current.identity;
  const warnings = [];

  const locales = Object.fromEntries(LOCALES.map((locale) => {
    const inLocale = decorated.filter(({ entry }) => parseGuidePath(entry.path)?.locale === locale);
    const candidates = inLocale.filter(({ identity }) => identity.ok && identity.key === key);

    if (candidates.length) {
      const selection = selectPublicEntry(candidates);
      if (selection.state !== 'verified') {
        return [locale, {
          state: selection.state,
          reason: selection.reason,
          candidates: selection.candidates,
        }];
      }

      const { entry, identity } = selection.selected;
      const { url, warning } = toAbsoluteUrl(entry, current.origin);
      if (warning) warnings.push({ locale, path: entry.path, warning });
      return [locale, {
        state: 'verified',
        path: entry.path,
        url,
        canonical: entry.canonical || '',
        structural: identity.structural,
        warning,
      }];
    }

    // Article entries that cannot be attributed to any identity may be the translation,
    // so the locale can neither be verified nor declared missing.
    const unusable = inLocale.filter(({ entry, identity }) => !identity.ok
      && identity.reason !== 'missing-page-type'
      && pageTypeOf(entry) === 'article');
    if (unusable.length) {
      return [locale, {
        state: 'ambiguous',
        reason: 'unusable-entries-present',
        candidates: unusable.map(({ entry }) => entry.path),
      }];
    }

    return [locale, { state: 'missing', reason: 'no-entry' }];
  }));

  return { locales, warnings };
}

/**
 * Creates a resolver with its own shared in-flight request and cache.
 * @param {object} [options] Resolver options
 * @param {Function} [options.fetchImpl] Fetch implementation (defaults to the global fetch)
 * @param {string} [options.indexUrl] Translation index URL
 * @param {number} [options.pageSize] Rows requested per page
 * @param {number} [options.timeoutMs] Per-request timeout
 * @returns {{resolve: Function, clearCache: Function}} Resolver
 */
export function createTranslationResolver({
  fetchImpl = (...args) => fetch(...args),
  indexUrl = TRANSLATION_INDEX_URL,
  pageSize = DEFAULT_PAGE_SIZE,
  timeoutMs = DEFAULT_TIMEOUT_MS,
} = {}) {
  let rowsPromise = null;

  const loadRows = (force) => {
    if (force) rowsPromise = null;
    if (!rowsPromise) {
      const promise = readAllRows(fetchImpl, { indexUrl, pageSize, timeoutMs }).catch((error) => {
        // Never keep a failed read: the next consumer, or a retry, starts a new request.
        if (rowsPromise === promise) rowsPromise = null;
        throw error;
      });
      rowsPromise = promise;
    }
    return rowsPromise;
  };

  return {
    /**
     * Resolves the translations of the current article page.
     * @param {object} page Current page description
     * @param {string} page.pathname Current public pathname
     * @param {string} page.pageType Value of the `page-type` metadata
     * @param {string} [page.primaryLanguageUrl] Value of the `primary-language-url` metadata
     * @param {string} [page.canonicalHref] Value of the canonical link
     * @param {string} [page.origin] Fallback origin when there is no canonical link
     * @param {object} [options] Resolve options
     * @param {boolean} [options.force] Discard the cache and read the index again (retry)
     * @returns {Promise<object>} `{status, identity, currentLocale, locales, warnings, error}`
     *   where `status` is `ready`, `failed` or `unsupported`
     */
    async resolve(page, { force = false } = {}) {
      const current = describeCurrentPage(page);
      if (!current.supported) return { status: 'unsupported', reason: current.reason };

      const base = {
        identity: current.identity.ok ? current.identity.key : '',
        currentLocale: current.locale,
      };
      if (!current.identity.ok) {
        return {
          ...base,
          status: 'ready',
          locales: unknownLocales(`current-page-${current.identity.reason}`),
          warnings: [],
        };
      }

      let rows;
      try {
        rows = await loadRows(force);
      } catch (error) {
        return {
          ...base,
          status: 'failed',
          locales: unknownLocales('lookup-failed'),
          warnings: [],
          error: { code: error.code || 'unknown', message: error.message },
        };
      }

      const { locales, warnings = [] } = locateStates(current, rows);
      return {
        ...base, status: 'ready', locales, warnings,
      };
    },

    clearCache() {
      rowsPromise = null;
    },
  };
}

/**
 * Describes the current article from the document and location.
 * Metadata is only read, never modified.
 * @param {Document} doc Document
 * @param {Location} location Location
 * @returns {{pathname: string, pageType: string, primaryLanguageUrl: string,
 *   canonicalHref: string, origin: string}}
 */
export function readCurrentPage(doc, location) {
  const meta = (name) => doc.querySelector(`meta[name="${name}"]`)?.getAttribute('content')?.trim() || '';
  return {
    pathname: location.pathname,
    pageType: meta('page-type'),
    primaryLanguageUrl: meta('primary-language-url'),
    canonicalHref: doc.querySelector('link[rel="canonical"]')?.getAttribute('href')?.trim() || '',
    origin: location.origin,
  };
}

const sharedResolver = createTranslationResolver();

/**
 * Resolves the translations of the current article with the page-wide shared resolver.
 * @param {object} page Current page description (see `readCurrentPage`)
 * @param {object} [options] Resolve options
 * @returns {Promise<object>} Resolution
 */
export function resolveArticleTranslations(page, options) {
  return sharedResolver.resolve(page, options);
}
