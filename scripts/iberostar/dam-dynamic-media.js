/*
 * Resolves authored /content/dam image references to their Dynamic Media with
 * OpenAPI delivery URL (urn:aaid:aem:{jcr:uuid}) on AEM author (Universal
 * Editor), with the same rules as the migration scripts:
 * {damPath}.json -> jcr:uuid and {damPath}/jcr:content/metadata.json ->
 * dam:status must be "approved". Publish does not expose those JSON
 * selectors, so on preview/live DAM images keep being served from publish.
 */
import getEnvironmentConfig from './environment-config.js';

const DAM_PATH_PREFIX = '/content/dam/';
const JCR_CONTENT_REGEXP = /\/(?:jcr:content|_jcr_content)(?:\/.*)?$/;
const RESOLVABLE_IMAGE_REGEXP = /\.(?:jpe?g|png|webp|gif|avif|tiff?|bmp|heic)$/i;
const AUTHOR_HOST_REGEXP = /^author-(p\d+-e\d+\.adobeaemcloud\.com)$/i;
const DELIVERY_HOST_REGEXP = /^delivery-p\d+-e\d+\.adobeaemcloud\.com$/i;

const resolvedUrls = new Map();
const pendingResolutions = new Map();

export function isAuthorRuntime(hostname = window.location.hostname) {
  return AUTHOR_HOST_REGEXP.test(hostname);
}

export function getDamResolverConfig(hostname = window.location.hostname) {
  const config = getEnvironmentConfig(hostname).dynamicMedia || {};

  return {
    enabled: config.resolveDamAssets !== false && isAuthorRuntime(hostname),
    outputFormat: `${config.outputFormat || 'avif'}`.replace(/^\./, ''),
  };
}

/**
 * Normalizes any image value (relative path, absolute URL, rendition URL) to
 * the decoded /content/dam asset path, or '' if it is not a resolvable image.
 */
export function getDamAssetPath(src = '') {
  const value = `${src || ''}`.trim();
  if (!value || value.toLowerCase() === 'undefined') return '';

  let pathname = value;
  try {
    pathname = new URL(value, window.location.href).pathname;
  } catch (error) {
    [pathname] = value.split(/[?#]/);
  }

  try {
    pathname = decodeURIComponent(pathname);
  } catch (error) {
    // keep the raw pathname
  }

  pathname = pathname.replace(JCR_CONTENT_REGEXP, '');
  if (!pathname.startsWith(DAM_PATH_PREFIX)) return '';
  return RESOLVABLE_IMAGE_REGEXP.test(pathname) ? pathname : '';
}

function isAllowedDeliveryUrl(url = '') {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:'
      && DELIVERY_HOST_REGEXP.test(parsed.hostname)
      && parsed.pathname.startsWith('/adobe/assets/urn:aaid:aem:');
  } catch (error) {
    return false;
  }
}

function encodeDamPath(damPath) {
  return damPath.split('/').map((segment) => encodeURIComponent(segment)).join('/');
}

function normalizeMetadataValue(value) {
  if (Array.isArray(value)) return normalizeMetadataValue(value.find((item) => `${item ?? ''}`.trim()));
  return `${value ?? ''}`.trim();
}

export function buildDeliveryUrl(deliveryHost, uuid, damPath, outputFormat = 'avif') {
  const repoName = damPath.split('/').pop() || '';
  const seoName = repoName.includes('.') ? repoName.slice(0, repoName.lastIndexOf('.')) : repoName;
  return `${deliveryHost}/adobe/assets/urn:aaid:aem:${uuid}/as/${encodeURIComponent(seoName)}.${outputFormat}`;
}

async function fetchJson(url, init) {
  const response = await fetch(url, init);
  if (!response.ok) return null;
  return response.json();
}

async function resolveFromAuthor(damPath, config) {
  // The jcr:uuid belongs to this author's repository, so the delivery host
  // must be its own (author-pX-eY -> delivery-pX-eY), as in the migration scripts.
  const deliveryHost = `https://delivery-${window.location.hostname.match(AUTHOR_HOST_REGEXP)[1]}`;
  const base = encodeDamPath(damPath);
  const init = { credentials: 'same-origin', headers: { Accept: 'application/json' } };

  const asset = await fetchJson(`${base}.json`, init);
  const uuid = normalizeMetadataValue(asset?.['jcr:uuid']);
  if (!uuid) return '';

  // Dynamic Media OpenAPI only delivers approved assets.
  const metadata = await fetchJson(`${base}/jcr:content/metadata.json`, init);
  const status = normalizeMetadataValue(metadata?.['dam:status']);
  if (status && status.toLowerCase() !== 'approved') return '';

  return buildDeliveryUrl(deliveryHost, uuid, damPath, config.outputFormat);
}

/** Synchronous lookup of an already resolved asset ('' when unknown). */
export function getResolvedDynamicMediaUrl(src) {
  return resolvedUrls.get(getDamAssetPath(src)) || '';
}

/**
 * Resolves a /content/dam image to its Dynamic Media delivery URL.
 * Resolves to '' when the asset has no Dynamic Media equivalent.
 */
export function resolveDynamicMediaUrl(src) {
  const damPath = getDamAssetPath(src);
  const config = getDamResolverConfig();
  if (!damPath || !config.enabled) return Promise.resolve('');
  if (resolvedUrls.has(damPath)) return Promise.resolve(resolvedUrls.get(damPath));

  if (!pendingResolutions.has(damPath)) {
    const resolution = resolveFromAuthor(damPath, config)
      .catch(() => '')
      .then((url) => {
        const value = isAllowedDeliveryUrl(url) ? url : '';
        resolvedUrls.set(damPath, value);
        pendingResolutions.delete(damPath);
        return value;
      });
    pendingResolutions.set(damPath, resolution);
  }
  return pendingResolutions.get(damPath);
}
