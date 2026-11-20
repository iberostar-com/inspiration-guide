/**
 * Shared translation resolver for Inspiration Guide articles.
 *
 * Reads the dedicated translation index (`/translations-index.json`), groups pages by their
 * JCR translation identity and returns, per locale, one of four states:
 * `verified`, `missing`, `ambiguous` or `unknown`.
 * Public URLs always come from the index, never from rewriting slugs or locale prefixes.
 *
 * Index data is only accepted when it is provably complete and well formed. One in-flight
 * read is shared by every consumer (including forced refreshes) and only complete valid reads
 * are cached; a transient failure is never cached and never turns into `missing`.
 */
import {
  LOCALES,
  analyzeRecords,
  deriveIdentity,
  isSiteRelativePath,
  normalizePublicPath,
  parseGuidePath,
  selectPublicEntry,
  toSeoUrl,
} from './translation-identity.js';

export const TRANSLATION_INDEX_URL = '/translations-index.json';
export const TRANSLATION_PAGE_SIZE = 500;
export const TRANSLATION_REQUEST_TIMEOUT_MS = 10000;
export const TRANSLATION_LOOKUP_BUDGET_MS = 15000;

const MAX_PAGES = 100;
const OVERLAP_WINDOW = 25;
const OPTIONAL_TEXT_FIELDS = ['pageType', 'primaryLanguageUrl', 'canonical', 'robots'];

export class TranslationIndexError extends Error {
  constructor(code, message, cause) {
    super(message);
    this.name = 'TranslationIndexError';
    this.code = code;
    this.cause = cause;
  }
}

const text = (value) => (typeof value === 'string' ? value.trim() : '');

function originOf(value) {
  try {
    const url = new URL(text(value));
    return ['http:', 'https:'].includes(url.protocol) ? url.origin : '';
  } catch {
    return '';
  }
}

async function fetchJson(fetchImpl, url, { timeoutMs, deadline }) {
  const remaining = deadline - Date.now();
  if (remaining <= 0) {
    throw new TranslationIndexError('budget-exceeded', 'Lookup time budget exhausted');
  }

  // When the budget is the tighter limit, an abort means the budget ran out.
  const budgetBound = remaining <= timeoutMs;
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  let timedOut = false;
  const timer = controller
    ? setTimeout(() => { timedOut = true; controller.abort(); }, Math.min(timeoutMs, remaining))
    : null;

  try {
    const response = await fetchImpl(url, {
      headers: { Accept: 'application/json' },
      credentials: 'same-origin',
      signal: controller?.signal,
    });
    if (!response.ok) throw new TranslationIndexError('http', `HTTP ${response.status} for ${url}`);

    let payload;
    try {
      payload = await response.json();
    } catch (error) {
      throw new TranslationIndexError('invalid-payload', `Invalid JSON from ${url}`, error);
    }

    const { headers } = response;
    const validator = typeof headers?.get === 'function'
      ? (headers.get('etag') || headers.get('last-modified') || '')
      : '';
    return { payload, validator };
  } catch (error) {
    if (error instanceof TranslationIndexError) throw error;
    if (timedOut && budgetBound) {
      throw new TranslationIndexError('budget-exceeded', 'Lookup time budget exhausted', error);
    }
    throw new TranslationIndexError('network', `Request failed for ${url}: ${error?.message}`, error);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function pageUrl(indexUrl, limit, offset) {
  return `${indexUrl}${indexUrl.includes('?') ? '&' : '?'}limit=${limit}&offset=${offset}`;
}

function recordProblem(row) {
  if (!row || typeof row !== 'object' || Array.isArray(row)) return 'not an object';
  if (!isSiteRelativePath(row.path)) return 'path is not a site-relative path';
  const field = OPTIONAL_TEXT_FIELDS.find((name) => (
    row[name] !== undefined && row[name] !== null && typeof row[name] !== 'string'
  ));
  return field ? `${field} is not text` : '';
}

function inconsistent(message) {
  return new TranslationIndexError('inconsistent-page', message);
}

function overlapsPrevious(previous, current) {
  const limit = Math.min(OVERLAP_WINDOW, previous.length, current.length);
  return Array.from({ length: limit }, (_, index) => index + 1).some((size) => (
    previous.slice(-size).join('\n') === current.slice(0, size).join('\n')
  ));
}

/**
 * Reads every page of the index and returns the rows only when the read is provably complete
 * and consistent: matching offsets, bounded page sizes, one stable total and validator,
 * no repeated or overlapping pages, and well-formed rows.
 */
async function readAllRows(fetchImpl, {
  indexUrl, pageSize, timeoutMs, totalTimeoutMs,
}) {
  const deadline = Date.now() + totalTimeoutMs;
  const rows = [];
  const fingerprints = new Set();
  let total = null;
  let validator = null;
  let previous = [];

  const readPage = async (pagesRead) => {
    if (pagesRead >= MAX_PAGES) {
      throw new TranslationIndexError('incomplete', `Index exceeds ${MAX_PAGES} pages`);
    }

    const offset = rows.length;
    const response = await fetchJson(fetchImpl, pageUrl(indexUrl, pageSize, offset), {
      timeoutMs, deadline,
    });
    const { payload } = response;

    if (!payload || typeof payload !== 'object' || !Array.isArray(payload.data)
      || !Number.isInteger(payload.total) || payload.total < 0) {
      throw new TranslationIndexError('invalid-payload', 'Index response has no valid data or total');
    }
    if (total !== null && payload.total !== total) {
      throw new TranslationIndexError('unstable', 'Index changed while it was being read');
    }
    if (validator !== null && response.validator !== validator) {
      throw new TranslationIndexError('unstable', 'Index version changed while it was being read');
    }
    if (payload.offset !== offset) {
      throw inconsistent(`Page for offset ${offset} reports offset ${payload.offset}`);
    }

    const { data } = payload;
    const maxRows = Number.isInteger(payload.limit) && payload.limit > 0
      ? Math.min(payload.limit, pageSize) : pageSize;
    if (data.length > maxRows) {
      throw inconsistent(`Page for offset ${offset} has ${data.length} rows, limit is ${maxRows}`);
    }

    const problemIndex = data.findIndex((row) => recordProblem(row));
    if (problemIndex >= 0) {
      throw new TranslationIndexError(
        'invalid-record',
        `Row ${offset + problemIndex} is invalid: ${recordProblem(data[problemIndex])}`,
      );
    }

    const serialized = data.map((row) => JSON.stringify(row));
    const fingerprint = serialized.join('\n');
    if (data.length && fingerprints.has(fingerprint)) {
      throw inconsistent(`Page for offset ${offset} repeats an earlier page`);
    }
    if (overlapsPrevious(previous, serialized)) {
      throw inconsistent(`Page for offset ${offset} overlaps the previous page`);
    }

    total = payload.total;
    validator = response.validator;
    fingerprints.add(fingerprint);
    previous = serialized;
    rows.push(...data);

    if (rows.length > total) {
      throw new TranslationIndexError('unstable', 'Index returned more rows than its total');
    }
    if (rows.length === total) return rows;
    if (!data.length) {
      throw new TranslationIndexError('incomplete', `Index ended at ${rows.length} of ${total} rows`);
    }
    return readPage(pagesRead + 1);
  };

  return readPage(0);
}

function unknownLocales(reason) {
  return Object.fromEntries(LOCALES.map((locale) => [locale, { state: 'unknown', reason }]));
}

function describeCurrentPage(page) {
  const source = page && typeof page === 'object' ? page : {};
  const pageType = text(source.pageType).toLowerCase();
  if (pageType !== 'article') return { supported: false, reason: 'not-article' };

  const parsed = parseGuidePath(source.pathname);
  if (!parsed) return { supported: false, reason: 'not-public-guide-path' };

  const canonicalOrigin = originOf(source.canonicalHref);
  const trustedOrigins = [...new Set([canonicalOrigin, originOf(source.origin)].filter(Boolean))];

  return {
    supported: true,
    pathname: source.pathname,
    locale: parsed.locale,
    origin: canonicalOrigin || originOf(source.origin),
    trustedOrigins,
    identity: deriveIdentity({
      path: source.pathname,
      pageType,
      primaryLanguageUrl: source.primaryLanguageUrl,
    }, { trustedOrigins }),
  };
}

function locateStates(current, rows) {
  const { decorated, conflictedPaths } = analyzeRecords(rows, {
    trustedOrigins: current.trustedOrigins,
  });

  // Freshness guard: the index must know the current page, hold consistent records for it
  // and agree with its own identity. Alias and structural variants are compared by identity
  // key, never by raw URL.
  const currentPath = normalizePublicPath(current.pathname);
  const own = decorated.filter(({ pathKey }) => pathKey === currentPath);
  if (!own.length) return { locales: unknownLocales('current-page-not-indexed') };
  if (conflictedPaths.has(currentPath)) {
    return { locales: unknownLocales('current-page-conflicting-records') };
  }
  if (!own.some(({ identity }) => identity.ok && identity.key === current.identity.key)) {
    return { locales: unknownLocales('current-page-index-mismatch') };
  }

  const { key } = current.identity;
  const warnings = [];

  const locales = Object.fromEntries(LOCALES.map((locale) => {
    const inLocale = decorated.filter((item) => item.locale === locale);
    const candidates = inLocale.filter(({ identity }) => identity.ok && identity.key === key);

    if (candidates.length) {
      const selection = selectPublicEntry(candidates, { conflictedPaths });
      if (selection.state !== 'verified') {
        return [locale, {
          state: selection.state,
          reason: selection.reason,
          candidates: selection.candidates,
        }];
      }

      const { entry, identity } = selection.selected;
      const { seoUrl, warning } = toSeoUrl(entry, current.origin);
      if (warning) warnings.push({ locale, path: entry.path, warning });
      return [locale, {
        state: 'verified',
        path: entry.path,
        seoUrl,
        canonical: text(entry.canonical),
        structural: identity.structural,
        warning,
        seoEligible: selection.seoEligible,
        seoReason: selection.seoReason,
      }];
    }

    // Article entries that cannot be attributed to any identity may be the translation,
    // so the locale can neither be verified nor declared missing.
    const unusable = inLocale.filter(({ entry, identity }) => !identity.ok
      && identity.reason !== 'missing-page-type'
      && text(entry.pageType).toLowerCase() === 'article');
    if (unusable.length) {
      return [locale, {
        state: 'ambiguous',
        reason: 'unusable-entries-present',
        candidates: unusable.map(({ entry }) => entry.path).sort(),
      }];
    }

    return [locale, { state: 'missing', reason: 'no-entry' }];
  }));

  return { locales, warnings };
}

/**
 * Creates a resolver with its own single-flight request and cache.
 * @param {object} [options] Resolver options
 * @param {Function} [options.fetchImpl] Fetch implementation (defaults to the global fetch)
 * @param {string} [options.indexUrl] Translation index URL
 * @param {number} [options.pageSize] Rows requested per page
 * @param {number} [options.timeoutMs] Timeout of one request
 * @param {number} [options.totalTimeoutMs] Time budget of one complete index read
 * @returns {{resolve: Function, clearCache: Function}} Resolver
 */
export function createTranslationResolver({
  fetchImpl = (...args) => fetch(...args),
  indexUrl = TRANSLATION_INDEX_URL,
  pageSize = TRANSLATION_PAGE_SIZE,
  timeoutMs = TRANSLATION_REQUEST_TIMEOUT_MS,
  totalTimeoutMs = TRANSLATION_LOOKUP_BUDGET_MS,
} = {}) {
  // Settled data (the last complete valid read) and the active request are kept apart:
  // a refresh never discards good data until a newer complete read replaces it, and
  // every consumer, forced or not, joins the one active request.
  let settled = null;
  let inFlight = null;
  let generation = 0;

  const loadRows = (force) => {
    if (inFlight) return inFlight;
    if (settled && !force) return Promise.resolve(settled);

    const startedIn = generation;
    const request = readAllRows(fetchImpl, {
      indexUrl, pageSize, timeoutMs, totalTimeoutMs,
    }).then((rows) => {
      if (startedIn === generation) settled = rows;
      return rows;
    }).finally(() => {
      if (inFlight === request) inFlight = null;
    });
    inFlight = request;
    return request;
  };

  const failed = (base, code, message) => ({
    ...base,
    status: 'failed',
    locales: unknownLocales('lookup-failed'),
    warnings: [],
    error: { code, message },
  });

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
     * @param {boolean} [options.force] Refresh the index, joining any request already in flight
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
        return failed(base, error.code || 'unknown', error.message);
      }

      try {
        const { locales, warnings = [] } = locateStates(current, rows);
        return {
          ...base, status: 'ready', locales, warnings,
        };
      } catch (error) {
        return failed(base, 'resolution-error', error.message);
      }
    },

    clearCache() {
      generation += 1;
      settled = null;
      inFlight = null;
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
