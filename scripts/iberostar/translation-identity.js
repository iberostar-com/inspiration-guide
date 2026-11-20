/**
 * Translation identity for Inspiration Guide pages.
 *
 * Translated pages share the same JCR node identity and differ only by their public
 * `sling:alias` URL. AEM publishes that identity as the structural path: in
 * `primary-language-url` for aliased pages, or in the page's own `path` when no
 * alias exists. Everything here is pure (no DOM, no network) so it can be tested in isolation.
 * The raw `primary-language-url` value is only ever read, never rewritten.
 */

export const LOCALES = ['de-de', 'en-gb', 'en-us', 'es-es', 'fr-fr', 'pt-br'];
export const STRUCTURAL_FOLDERS = ['articles', 'category', 'tag'];

const GUIDE_SEGMENT = 'inspiration-guide';
const PARSE_BASE = 'https://translation-identity.invalid';

/**
 * Parses a public Inspiration Guide path or URL.
 * Author paths (`/content/...`) and unsupported locales return null.
 * @param {string} value Path or absolute URL
 * @returns {{locale: string, segments: string[]}|null} Locale and segments below the guide root
 */
export function parseGuidePath(value) {
  const raw = `${value ?? ''}`.trim();
  if (!raw) return null;

  let pathname;
  try {
    pathname = decodeURI(new URL(raw, PARSE_BASE).pathname);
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
 * @returns {string} `/{locale}/inspiration-guide/...` or an empty string when not a guide path
 */
export function normalizePublicPath(value) {
  const parsed = parseGuidePath(value);
  if (!parsed) return '';
  return ['', parsed.locale, GUIDE_SEGMENT, ...parsed.segments].join('/');
}

/**
 * A page is under a structural folder when its first segment below the guide root is one of
 * the known structural folders and more segments follow (a lone `articles` is a slug or a
 * folder page, never a stripped prefix).
 * @param {string[]} segments Segments below the guide root
 * @returns {boolean}
 */
export function usesStructuralFolder(segments) {
  return segments.length > 1 && STRUCTURAL_FOLDERS.includes(segments[0]);
}

function failure(reason) {
  return { ok: false, reason };
}

/**
 * Derives the stable translation identity of an index entry.
 * The identity source is the raw `primaryLanguageUrl` when present, otherwise the structural
 * `path`. The locale prefix and one leading structural folder are removed; the remaining
 * hierarchy and the page type are kept so different pages can never share an identity.
 * @param {{path: string, pageType: string, primaryLanguageUrl?: string}} entry Index entry
 * @returns {{ok: true, key: string, pageType: string, locale: string, source: string,
 *   structural: boolean}|{ok: false, reason: string}} Identity or the reason none exists
 */
export function deriveIdentity(entry) {
  const pageType = `${entry?.pageType ?? ''}`.trim().toLowerCase();
  if (!pageType) return failure('missing-page-type');

  const own = parseGuidePath(entry?.path);
  if (!own) return failure('invalid-path');

  const primaryLanguageUrl = `${entry?.primaryLanguageUrl ?? ''}`.trim();
  let source = own;
  let sourceName = 'path';

  if (primaryLanguageUrl) {
    const parsed = parseGuidePath(primaryLanguageUrl);
    if (!parsed) return failure('invalid-primary-language-url');
    if (parsed.locale !== own.locale) return failure('locale-mismatch');
    source = parsed;
    sourceName = 'primary-language-url';
  }

  const segments = usesStructuralFolder(source.segments)
    ? source.segments.slice(1)
    : source.segments;
  if (!segments.length) return failure('empty-identity');

  return {
    ok: true,
    key: `${pageType}:${segments.join('/')}`,
    pageType,
    locale: own.locale,
    source: sourceName,
    structural: usesStructuralFolder(own.segments),
  };
}

function isNoindex(entry) {
  return /noindex/i.test(`${entry?.robots ?? ''}`);
}

function recordSignature({ entry, identity }) {
  return JSON.stringify([identity.key, `${entry.canonical ?? ''}`.trim()]);
}

/**
 * Collapses identical records of one path and flags conflicting ones.
 * @param {Array<{entry: object, identity: object}>} candidates Candidates of one identity
 * @returns {{unique: Array<{entry: object, identity: object}>, conflict: boolean}}
 */
function dedupeByPath(candidates) {
  const byPath = new Map();
  let conflict = false;

  candidates.forEach((candidate) => {
    const path = normalizePublicPath(candidate.entry.path);
    const existing = byPath.get(path);
    if (!existing) {
      byPath.set(path, candidate);
    } else if (recordSignature(existing) !== recordSignature(candidate)) {
      conflict = true;
    }
  });

  return { unique: [...byPath.values()], conflict };
}

/**
 * Applies the public-URL policy to the entries of one identity in one locale.
 *
 * - Identical duplicate records collapse into one; conflicting records are ambiguous.
 * - `noindex` entries are not eligible.
 * - A single eligible entry is the public URL, even under a structural folder
 *   (structural-only locales such as PT-BR).
 * - When several coexist, the single entry outside the structural folders is the public URL.
 * - Anything else is ambiguous.
 *
 * Canonical equality is deliberately never used: every observed page is self-canonical.
 * @param {Array<{entry: object, identity: object}>} candidates Entries sharing one identity
 * @returns {{state: string, reason?: string, selected?: object, candidates?: string[]}}
 */
export function selectPublicEntry(candidates) {
  const { unique, conflict } = dedupeByPath(candidates);
  const paths = unique.map(({ entry }) => entry.path);

  if (conflict) return { state: 'ambiguous', reason: 'conflicting-records', candidates: paths };
  if (!unique.length) return { state: 'missing', reason: 'no-entry' };

  const eligible = unique.filter(({ entry }) => !isNoindex(entry));
  if (!eligible.length) return { state: 'missing', reason: 'noindex-only' };
  if (eligible.length === 1) return { state: 'verified', selected: eligible[0] };

  const outsideStructural = eligible.filter(({ identity }) => !identity.structural);
  if (outsideStructural.length === 1) return { state: 'verified', selected: outsideStructural[0] };

  return {
    state: 'ambiguous',
    reason: outsideStructural.length ? 'multiple-public-candidates' : 'multiple-structural-candidates',
    candidates: eligible.map(({ entry }) => entry.path),
  };
}

function parseAbsoluteUrl(value) {
  try {
    const url = new URL(`${value ?? ''}`.trim());
    return ['http:', 'https:'].includes(url.protocol) ? url : null;
  } catch {
    return null;
  }
}

/**
 * Absolute URL of an indexed entry for the given environment origin.
 * The entry's canonical is used when it shares that origin; otherwise the origin plus the
 * indexed public path. A canonical that differs from the path is reported, not rejected.
 * @param {{path: string, canonical?: string}} entry Index entry
 * @param {string} origin Canonical origin of the current environment
 * @returns {{url: string, warning: string}} URL (empty when the origin is unusable) and warning
 */
export function toAbsoluteUrl(entry, origin) {
  const base = parseAbsoluteUrl(origin);
  if (!base) return { url: '', warning: 'invalid-origin' };

  const canonical = parseAbsoluteUrl(entry?.canonical);
  if (canonical && canonical.origin === base.origin) {
    const differs = normalizePublicPath(canonical.pathname) !== normalizePublicPath(entry.path);
    return { url: canonical.href, warning: differs ? 'canonical-differs-from-path' : '' };
  }

  return {
    url: new URL(entry.path, base.origin).href,
    warning: canonical ? 'canonical-origin-mismatch' : 'canonical-missing',
  };
}
