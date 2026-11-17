import { isDynamicMediaOpenApiUrl } from './dynamic-media.js';

const IMAGE_EXTENSION = /\.(avif|gif|jpe?g|png|svg|tiff?|webp)$/i;
const NON_IMAGE_PATH = /\/(play|manifest)(\/|$)/i;

function isDynamicMediaImageLink(anchor) {
  const href = anchor.getAttribute('href')?.trim() || '';
  if (!isDynamicMediaOpenApiUrl(href)) return false;

  const { pathname } = new URL(href);
  if (NON_IMAGE_PATH.test(pathname)) return false;
  const lastSegment = pathname.split('/').pop() || '';
  return !lastSegment.includes('.') || IMAGE_EXTENSION.test(lastSegment);
}

// Asset fields render as a bare link whose text is the URL itself.
function isAssetFieldLink(anchor) {
  const text = anchor.textContent.trim();
  const href = anchor.getAttribute('href').trim();
  const parent = anchor.parentElement;
  return (!text || text === href)
    && parent?.children.length === 1
    && parent.textContent.trim() === text;
}

function toPicture(anchor) {
  const picture = document.createElement('picture');
  const img = document.createElement('img');
  img.src = anchor.getAttribute('href').trim();
  img.alt = anchor.getAttribute('title')?.trim() || '';
  img.loading = 'lazy';
  [...anchor.attributes]
    .filter(({ name }) => name.startsWith('data-aue-') || name.startsWith('data-richtext-'))
    .forEach(({ name, value }) => img.setAttribute(name, value));
  picture.append(img);
  return picture;
}

/**
 * Turns Dynamic Media (OpenAPI) asset links authored through the custom asset
 * picker into <picture><img> so any block handles them like DAM images.
 * Must run before decorateButtons, which would turn lone links into buttons.
 * @param {Element} root
 */
export default function decorateDynamicMediaLinks(root) {
  root.querySelectorAll('a[href]').forEach((anchor) => {
    if (isDynamicMediaImageLink(anchor) && isAssetFieldLink(anchor)) {
      anchor.replaceWith(toPicture(anchor));
    }
  });
}
