/**
 * Translation identity for Inspiration Guide pages.
 *
 * Translated pages share the same JCR node identity and differ only by their public
 * `sling:alias` URL. AEM publishes that identity as the structural path: in
 * `primary-language-url` for aliased pages, or in the page's own `path` when no alias
 * exists. Everything here is pure (no DOM, no network) so it can be tested in isolation.
 * The raw `primary-language-url` value is only ever read, never rewritten.
 */

export const LOCALES = ['de-de', 'en-gb', 'en-us', 'es-es', 'fr-fr', 'pt-br'];

/**
 * The only structural folder that the public URL flattening removes for a page type
 * (see docs/inspiration-guide-site-structure.md). Any other folder is real hierarchy and
 * is never stripped: `/category/node` and `/node` are different resources for an article.
 */
export const TYPE_FOLDERS = { article: 'articles', category: 'category', tag: 'tag' };

const GUIDE_SEGMENT = 'inspiration-guide';
const PARSE_BASE = 'https://translation-identity.invalid';

// Whitespace, control characters and backslashes can smuggle a different origin or path
// through URL parsers, so values containing them are never accepted.
const hasUnsafeCharacters = (value) => [...value].some((character) => {
  const code = character.charCodeAt(0);
  return code <= 0x1f || code === 0x7f || character === '\\' || /\s/.test(character);
});

/**
 * A site-relative path: starts with a single slash and has no scheme, host, whitespace,
 * control characters or backslashes, so it can never leave the current origin.
 * @param {*} value Candidate path
 * @returns {boolean}
 */
export function isSiteRelativePath(value) {
  return typeof value === 'string'
    && value.startsWith('/')
    && !value.startsWith('//')
    && !hasUnsafeCharacters(value);
}

/**
 * Parses a public Inspiration Guide path or URL.
 * Relative values must be site-relative paths. Absolute values are only accepted for http(s)
 * origins listed in `trustedOrigins`. Author paths (`/content/...`) and unsupported locales
 * return null.
 * @param {string} value Path or absolute URL
 * @param {object} [options] Parse options
 * @param {string[]} [options.trustedOrigins] Origins whose absolute URLs are accepted
 * @returns {{locale: string, segments: string[]}|null} Locale and segments below the guide root
 */
export function parseGuidePath(value, { trustedOrigins = [] } = {}) {
  const raw = typeof value === 'string' ? value.trim() : '';
  if (!raw || hasUnsafeCharacters(raw)) return null;

  let pathname;
  try {
    if (raw.startsWith('/')) {
      if (!isSiteRelativePath(raw)) return null;
      pathname = new URL(raw, PARSE_BASE).pathname;
    } else {
      const url = new URL(raw);
      if (!['http:', 'https:'].includes(url.protocol) || !trustedOrigins.includes(url.origin)) {
        return null;
      }
      pathname = url.pathname;
    }
    pathname = decodeURI(pathname);
  } catch {
    return null;
  }

  const [locale, guide, ...segments] = pathname
    .toLowerCase()
    .replace(/\.html$/, '')
    .split('/')
    .filter(Boolean);

  if (!LOCALES.includes(locale) || guide !== GUIDE_SEGMENT) return null;
  return { locale, segments };
}

/**
 * Normalized form of a public path, used only to compare paths.
 * @param {string} value Path or absolute URL
 * @param {object} [options] See `parseGuidePath`
 * @returns {string} `/{locale}/inspiration-guide/...` or an empty string when not a guide path
 */
export function normalizePublicPath(value, options) {
  const parsed = parseGuidePath(value, options);
  if (!parsed) return '';
  return ['', parsed.locale, GUIDE_SEGMENT, ...parsed.segments].join('/');
}

/**
 * Whether a path sits under the structural folder that belongs to its page type, and so is
 * the structural variant of a flattened public URL. More segments must follow the folder:
 * a lone `articles` is a slug or a folder page, never a stripped prefix.
 * @param {string[]} segments Segments below the guide root
 * @param {string} pageType Normalized page type
 * @returns {boolean}
 */
export function usesTypeFolder(segments, pageType) {
  const folder = TYPE_FOLDERS[pageType];
  return Boolean(folder) && segments.length > 1 && segments[0] === folder;
}

const asText = (value) => (typeof value === 'string' ? value.trim() : '');

function failure(reason) {
  return { ok: false, reason };
}

/**
 * Derives the stable translation identity of an index entry.
 * The identity source is the raw `primaryLanguageUrl` when present, otherwise the structural
 * `path`. The locale prefix and the page type's own structural folder are removed; the
 * remaining hierarchy and the page type are kept so different JCR resources can never share
 * an identity.
 * @param {{path: string, pageType: string, primaryLanguageUrl?: string}} entry Index entry
 * @param {object} [options] Identity options
 * @param {string[]} [options.trustedOrigins] Origins accepted for an absolute primary-language-url
 * @returns {{ok: true, key: string, pageType: string, locale: string, source: string,
 *   structural: boolean}|{ok: false, reason: string}} Identity or the reason none exists
 */
export function deriveIdentity(entry, options = {}) {
  const pageType = asText(entry?.pageType).toLowerCase();
  if (!pageType) return failure('missing-page-type');

  const own = parseGuidePath(entry?.path);
  if (!own) return failure('invalid-path');

  const primaryLanguageUrl = asText(entry?.primaryLanguageUrl);
  let source = own;
  let sourceName = 'path';

  if (primaryLanguageUrl) {
    const parsed = parseGuidePath(primaryLanguageUrl, options);
    if (!parsed) return failure('invalid-primary-language-url');
    if (parsed.locale !== own.locale) return failure('locale-mismatch');
    source = parsed;
    sourceName = 'primary-language-url';
  }

  const segments = usesTypeFolder(source.segments, pageType)
    ? source.segments.slice(1)
    : source.segments;
  if (!segments.length) return failure('empty-identity');

  return {
    ok: true,
    key: `${pageType}:${segments.join('/')}`,
    pageType,
    locale: own.locale,
    source: sourceName,
    structural: usesTypeFolder(own.segments, pageType),
  };
}

/**
 * Whether the page asks search engines not to index it. This affects SEO output only:
 * a published noindex page is still a valid navigation target.
 * @param {{robots?: string}} entry Index entry
 * @returns {boolean}
 */
export function isNoindex(entry) {
  return /\b(noindex|none)\b/i.test(asText(entry?.robots));
}

/**
 * Every field that changes how a record is resolved or rendered. Two records of one public
 * path must agree on all of them, otherwise they conflict.
 */
function recordSignature(entry, identity) {
  return JSON.stringify([
    identity.ok ? identity.key : `!${identity.reason}`,
    asText(entry?.pageType).toLowerCase(),
    asText(entry?.primaryLanguageUrl),
    asText(entry?.canonical),
    asText(entry?.robots).toLowerCase(),
  ]);
}

/**
 * Derives identities and checks public-path consistency across the complete index.
 * A public path claimed by records that disagree (different identity, page type, canonical,
 * robots or primary-language-url) is conflicted, whatever the row order.
 * @param {object[]} rows Validated index rows
 * @param {object} [options] See `deriveIdentity`
 * @returns {{decorated: Array<{entry: object, identity: object, pathKey: string,
 *   locale: string}>, conflictedPaths: Set<string>}}
 */
export function analyzeRecords(rows, options = {}) {
  const signatures = new Map();

  const decorated = rows.map((entry) => {
    const identity = deriveIdentity(entry, options);
    const pathKey = normalizePublicPath(entry.path);
    if (pathKey) {
      const known = signatures.get(pathKey) || new Set();
      known.add(recordSignature(entry, identity));
      signatures.set(pathKey, known);
    }
    return {
      entry,
      identity,
      pathKey,
      locale: pathKey.split('/')[1] || '',
    };
  });

  const conflictedPaths = new Set(
    [...signatures].filter(([, known]) => known.size > 1).map(([pathKey]) => pathKey),
  );
  return { decorated, conflictedPaths };
}

const byPath = (left, right) => (left.pathKey < right.pathKey ? -1 : 1);

function dedupeByPath(candidates) {
  const unique = new Map();
  let conflict = false;

  candidates.forEach(({ entry, identity }) => {
    const pathKey = normalizePublicPath(entry.path);
    const signature = recordSignature(entry, identity);
    const existing = unique.get(pathKey);
    if (!existing) {
      unique.set(pathKey, {
        entry, identity, pathKey, signature,
      });
    } else if (existing.signature !== signature) {
      conflict = true;
    }
  });

  return { unique: [...unique.values()].sort(byPath), conflict };
}

function verified({ entry, identity }) {
  const noindex = isNoindex(entry);
  return {
    state: 'verified',
    selected: { entry, identity },
    seoEligible: !noindex,
    seoReason: noindex ? 'noindex' : '',
  };
}

/**
 * Applies the public-URL policy to the entries of one identity in one locale.
 *
 * - Identical duplicate records collapse; records of one path that disagree conflict.
 * - A single entry is the public URL, even under a structural folder (structural-only
 *   locales such as PT-BR).
 * - When several coexist, the single entry outside the structural folder is the public URL,
 *   but only when it is aliased: its `primary-language-url` is the evidence that AEM itself
 *   relates it to the structural twin. Without that evidence the variants are not merged.
 * - Anything else is ambiguous.
 *
 * `noindex` does not take part: it affects `seoEligible`, never navigation availability.
 * Canonical equality is deliberately never used: every observed page is self-canonical.
 * @param {Array<{entry: object, identity: object}>} candidates Entries sharing one identity
 * @param {object} [options] Selection options
 * @param {Set<string>} [options.conflictedPaths] Index-wide conflicted paths
 * @returns {{state: string, reason?: string, selected?: object, candidates?: string[],
 *   seoEligible?: boolean, seoReason?: string}}
 */
export function selectPublicEntry(candidates, { conflictedPaths = new Set() } = {}) {
  const { unique, conflict } = dedupeByPath(candidates);
  const paths = unique.map(({ entry }) => entry.path);

  if (conflict || unique.some(({ pathKey }) => conflictedPaths.has(pathKey))) {
    return { state: 'ambiguous', reason: 'conflicting-records', candidates: paths };
  }
  if (!unique.length) return { state: 'missing', reason: 'no-entry' };
  if (unique.length === 1) return verified(unique[0]);

  const outsideStructural = unique.filter(({ identity }) => !identity.structural);
  if (outsideStructural.length > 1) {
    return { state: 'ambiguous', reason: 'multiple-public-candidates', candidates: paths };
  }
  if (!outsideStructural.length) {
    return { state: 'ambiguous', reason: 'multiple-structural-candidates', candidates: paths };
  }
  if (outsideStructural[0].identity.source !== 'primary-language-url') {
    return { state: 'ambiguous', reason: 'unproven-variant-relationship', candidates: paths };
  }
  return verified(outsideStructural[0]);
}

function parseHttpUrl(value) {
  try {
    const url = new URL(asText(value));
    return ['http:', 'https:'].includes(url.protocol) ? url : null;
  } catch {
    return null;
  }
}

/**
 * SEO destination of an indexed entry for the given environment origin. It is kept separate
 * from the navigation path. The canonical is used only when it is an http(s) URL on that
 * origin pointing at a public guide path; otherwise the origin plus the indexed path is used
 * and the reason is reported. A canonical that differs from the path is reported, not rejected.
 * @param {{path: string, canonical?: string}} entry Index entry with a validated path
 * @param {string} origin Trusted canonical origin of the current environment
 * @returns {{seoUrl: string, warning: string}} URL (empty when the origin is unusable) and warning
 */
export function toSeoUrl(entry, origin) {
  const base = parseHttpUrl(origin);
  if (!base) return { seoUrl: '', warning: 'invalid-origin' };

  const fallback = (warning) => ({ seoUrl: new URL(entry.path, base.origin).href, warning });
  if (!asText(entry?.canonical)) return fallback('canonical-missing');

  const canonical = parseHttpUrl(entry.canonical);
  if (!canonical || !parseGuidePath(canonical.pathname)) return fallback('canonical-invalid');
  if (canonical.origin !== base.origin) return fallback('canonical-origin-mismatch');

  const differs = normalizePublicPath(canonical.pathname) !== normalizePublicPath(entry.path);
  return { seoUrl: canonical.href, warning: differs ? 'canonical-differs-from-path' : '' };
}
