import { createResponsiveImage } from '../../scripts/iberostar/media.js';
import {
  articleMatchesCategory,
  getAuthorArticleByReference,
  getArticles,
  getPageCategoryPath,
} from '../../scripts/inspiration-data.js';
import { createArticleCard } from '../../scripts/iberostar/article-card.js';
import {
  getTypedPageSuffix, sameArticlePath, toPageHref, toPublicPagePath,
} from '../../scripts/iberostar/page-links.js';
import { getTranslation } from '../../scripts/iberostar/i18n.js';
import { moveInstrumentation } from '../../scripts/scripts.js';

const HEADING_TAGS = new Set(['h2', 'h3', 'h4', 'h5', 'h6']);
const LOCALE_PATTERN = /^\/[a-z]{2}-[a-z]{2}(?:\/|$)/i;
const SORT_VALUES = ['recent', 'oldest'];

async function getUiLabels() {
  const [
    readArticle,
    viewMoreArticles,
    sortOrder,
    sortMostRecent,
    sortOldest,
    selectArticle,
    loadMore,
  ] = await Promise.all([
    getTranslation('readArticle', 'Leer artículo'),
    getTranslation('viewMoreArticles', 'Ver más artículos'),
    getTranslation('sortOrder', 'Orden:'),
    getTranslation('sortMostRecent', 'Los más recientes'),
    getTranslation('sortOldest', 'Los más antiguos'),
    getTranslation('selectArticle', 'Selecciona un artículo'),
    getTranslation('loadMore', 'Load more'),
  ]);

  return {
    loadMore,
    readArticle,
    selectArticle,
    sortOptions: [
      { value: SORT_VALUES[0], label: sortMostRecent },
      { value: SORT_VALUES[1], label: sortOldest },
    ],
    sortOrder,
    viewMoreArticles,
  };
}

function getCurrentLocale() {
  const segments = window.location.pathname.split('/').filter(Boolean);
  const locale = segments.find((segment) => /^[a-z]{2}-[a-z]{2}$/i.test(segment));
  return locale?.toLowerCase() || '';
}

function getArticleLocale(article) {
  const rawPath = article?.path || article?.url || article?.href || '';
  const normalized = `${rawPath || ''}`.trim();
  if (!normalized) return '';

  try {
    const pathname = new URL(toPublicPagePath(normalized), window.location.origin).pathname || '';
    const match = pathname.match(LOCALE_PATTERN)?.[0] || '';
    return match.replaceAll('/', '').toLowerCase();
  } catch {
    return '';
  }
}

function filterArticlesByCurrentLocale(articles) {
  const currentLocale = getCurrentLocale();
  if (!currentLocale) return articles;

  return articles.filter((article) => {
    const articleLocale = getArticleLocale(article);
    return articleLocale === currentLocale;
  });
}

// ---------- source rows ----------

function getRows(block) {
  return [...block.children].filter((row) => !row.classList.contains('editorial-highlight-grid')
    && !row.classList.contains('editorial-highlight-grid-rendered'));
}

// A home article is a child component (reference to an article page).
function isArticleRow(row) {
  return !!(row.matches?.('[data-aue-model="editorial-highlight-article"]')
    || row.querySelector?.('[data-aue-model="editorial-highlight-article"]')
    || row.querySelector?.('a[href]'));
}

function getArticleRows(block) {
  return getRows(block).filter(isArticleRow);
}

function getConfigRows(block) {
  return getRows(block).filter((row) => !isArticleRow(row));
}

function textByProp(block, prop) {
  return block.querySelector(`[data-aue-prop="${prop}"]`)?.textContent?.trim() || '';
}

function sanitizeHeading(value, fallback) {
  const tag = `${value || fallback}`.trim().toLowerCase();
  return HEADING_TAGS.has(tag) ? tag : fallback;
}

// Select fields render their value without data-aue-prop, so the variant is read
// by matching the known option values across the block config rows.
function readVariant(block) {
  const byProp = textByProp(block, 'variant').toLowerCase();
  if (byProp) return byProp;
  const known = new Set(['home', 'default', 'tag', 'category']);
  const found = getConfigRows(block)
    .map((row) => row.textContent?.trim().toLowerCase())
    .find((text) => known.has(text));
  return found || block.getAttribute('data-variant') || 'default';
}

function readSource(block) {
  const byProp = textByProp(block, 'source').toLowerCase();
  if (byProp) return byProp;
  const known = new Set(['manual', 'auto-tag', 'auto-category']);
  const found = getConfigRows(block)
    .map((row) => row.textContent?.trim().toLowerCase())
    .find((text) => known.has(text));
  return found || block.getAttribute('data-source') || 'manual';
}

function readPageSize(block) {
  const value = textByProp(block, 'pageSize')
    || block.getAttribute('data-page-size')
    || getConfigRows(block)[5]?.textContent?.trim()
    || '';
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 4;
}

// ---------- default variant (auto/manual list with "load more") ----------

// The current tag/category comes from the page metadata (Article Primary Category /
// Article Tags), emitted as meta tags. URL segments are only a fallback.
function getPageMeta(name) {
  return document.querySelector(`meta[name="${name}"]`)?.content?.trim() || '';
}

function normalizeSlug(value) {
  const raw = `${value || ''}`.trim().toLowerCase();
  if (!raw) return '';
  const afterNamespace = raw.includes(':') ? raw.split(':').pop() : raw;
  return afterNamespace.split('/').pop().trim();
}

function getContextTag() {
  return normalizeSlug(getTypedPageSuffix('tag'));
}

// An authored category override (aem-tag id such as `inspiration-guide:categorías/destinos`)
// renders as a config row without instrumentation, so it is detected by its tag-id shape.
function getConfiguredCategory(block) {
  const byProp = textByProp(block, 'filterCategory');
  if (byProp) return byProp;
  return getConfigRows(block)
    .map((row) => row.textContent?.trim() || '')
    .find((text) => /^[a-z0-9_-]+:\S+$/i.test(text)) || '';
}

// Full hierarchy path so parent categories also match their subcategories.
function getCurrentCategory(block) {
  return getConfiguredCategory(block) || getPageCategoryPath();
}

function getCurrentTags() {
  const fromMeta = getPageMeta('article-tags')
    .split(/[|,;]/)
    .map(normalizeSlug)
    .filter(Boolean);
  if (fromMeta.length) return fromMeta;
  const fromUrl = getContextTag();
  return fromUrl ? [fromUrl] : [];
}

function articleHasTag(article, tag) {
  const target = tag.trim().toLowerCase();
  if (!target) return false;

  return (article.tags || []).some((value) => {
    const normalized = `${value || ''}`.trim().toLowerCase();
    if (!normalized) return false;
    if (normalized === target) return true;
    return normalized.split('/').pop().trim() === target
      || normalized.split(':').pop().trim() === target;
  });
}

function articleTimestamp(article) {
  const ts = Number.parseInt(article.publicationTimestamp, 10);
  if (Number.isFinite(ts) && ts) return ts;
  const parsed = Date.parse(article.publicationDate || article.publishDate || '');
  return Number.isFinite(parsed) ? parsed : 0;
}

function sortArticles(articles, order) {
  return [...articles].sort((a, b) => (order === 'oldest'
    ? articleTimestamp(a) - articleTimestamp(b)
    : articleTimestamp(b) - articleTimestamp(a)));
}

async function autoItems(block, source) {
  const all = filterArticlesByCurrentLocale(await getArticles());
  if (source === 'auto-tag') {
    const tags = getCurrentTags();
    return sortArticles(all.filter((article) => (
      !tags.length || tags.some((tag) => articleHasTag(article, tag))
    )), 'newest')
      .map((article) => ({ ...article, href: article.href || `/article/${article.id}` }));
  }
  if (source === 'auto-category') {
    const category = getCurrentCategory(block);
    return sortArticles(all.filter((article) => articleMatchesCategory(article, category)), 'newest')
      .map((article) => ({ ...article, href: article.href || `/article/${article.id}` }));
  }
  return [];
}

function createCard(item) {
  const li = document.createElement('li');
  li.className = 'editorial-highlight-card';

  if (item.sourceRow) moveInstrumentation(item.sourceRow, li);
  if (item.unresolved) {
    const placeholder = document.createElement('p');
    placeholder.className = 'editorial-highlight-grid-placeholder';
    placeholder.textContent = item.title;
    li.append(placeholder);
    return li;
  }

  const article = document.createElement('article');

  if (item.image) {
    const media = document.createElement('div');
    media.className = 'editorial-highlight-media';
    media.append(createResponsiveImage(item.image, item.imageAlt || item.title, { preset: 'article-card' }));
    article.append(media);
  }

  const body = document.createElement('div');
  body.className = 'editorial-highlight-body';

  const h3 = document.createElement('h3');
  const link = document.createElement('a');
  link.href = toPageHref(item.href, { pageType: 'article', resourcePath: item.resourcePath }) || '#';
  link.textContent = item.title;
  h3.append(link);
  body.append(h3);

  if (item.summary) {
    const p = document.createElement('p');
    p.textContent = item.summary;
    body.append(p);
  }

  article.append(body);
  li.append(article);
  return li;
}

function renderPage(list, items, pageSize, currentPage) {
  const start = currentPage * pageSize;
  const chunk = items.slice(start, start + pageSize);
  chunk.forEach((item) => list.append(createCard(item)));
  return start + chunk.length < items.length;
}

// ---------- home variant (manual list of article references) ----------

// aem.live normalizes the published slug (lowercase, accents stripped, repeated
// dashes collapsed) while the authored aem-content reference keeps the original
// node name, so both sides must be canonicalized before comparing.
function normalizePath(value) {
  const publicPath = toPublicPagePath(`${value || ''}`.trim());
  return publicPath
    .replace(/\.html$/, '')
    .replace(/\/+$/, '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/-+/g, '-');
}

function findArticle(articles, refPath) {
  const target = normalizePath(refPath);
  if (!target) return null;
  const directMatch = articles.find((article) => {
    const candidate = normalizePath(article.path || article.url || article.href);
    return candidate && (candidate === target
      || candidate.endsWith(target) || target.endsWith(candidate));
  });
  if (directMatch) return directMatch;

  return articles.find((article) => (
    sameArticlePath(article.path || article.url || article.href, refPath)
  )) || null;
}

function getRefPath(row) {
  const link = row.querySelector('a[href]');
  if (link) return link.getAttribute('href') || '';
  return row.textContent?.trim() || '';
}

async function manualItems(block, labels) {
  const rows = getArticleRows(block);
  const all = rows.some((row) => row.children.length < 4) ? await getArticles() : [];
  const isEditor = !!block.closest('[data-aue-resource]');

  return (await Promise.all(rows.map(async (row, index) => {
    const cells = [...row.children];
    if (cells.length < 4) {
      const refPath = getRefPath(row);
      const article = findArticle(all, refPath)
        || (isEditor ? await getAuthorArticleByReference(refPath) : null);
      if (article) {
        return {
          ...article,
          resourcePath: article.resourcePath || (refPath.startsWith('/content/') ? refPath : ''),
          sourceRow: row,
        };
      }
      if (!isEditor) {
        // eslint-disable-next-line no-console
        console.warn('[editorial-highlight-grid] Article reference not found', refPath);
        return null;
      }
      return { title: labels.selectArticle, sourceRow: row, unresolved: true };
    }

    return {
      id: `m-${index + 1}`,
      image: cells[0]?.querySelector('img')?.src || '',
      title: cells[1]?.textContent?.trim() || `Manual article ${index + 1}`,
      summary: cells[2]?.textContent?.trim() || '',
      href: cells[3]?.textContent?.trim() || '#',
      sourceRow: row,
    };
  }))).filter(Boolean);
}

async function decorateDefault(block) {
  const source = readSource(block);
  const pageSize = readPageSize(block);
  const labels = await getUiLabels();
  const ctaLabel = textByProp(block, 'ctaLabel')
    || block.getAttribute('data-cta-label')
    || getConfigRows(block)[6]?.textContent?.trim()
    || labels.loadMore;

  const items = source === 'manual'
    ? await manualItems(block, labels)
    : await autoItems(block, source);

  const wrapper = document.createElement('div');
  wrapper.className = 'editorial-highlight-grid';

  const list = document.createElement('ul');
  list.className = 'editorial-highlight-list';

  let currentPage = 0;
  let hasMore = renderPage(list, items, pageSize, currentPage);

  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'editorial-highlight-load-more';
  button.textContent = ctaLabel;
  button.hidden = !hasMore;

  button.addEventListener('click', () => {
    currentPage += 1;
    hasMore = renderPage(list, items, pageSize, currentPage);
    button.hidden = !hasMore;
  });

  wrapper.append(list, button);
  getRows(block).forEach((row) => { row.hidden = true; });
  block.append(wrapper);
}

// Maps an indexed article to the shape expected by the shared ArticleCard helper.
function toCardData(article, labels) {
  return {
    title: article.title,
    description: article.description || article.summary || '',
    image: article.image,
    imageAlt: article.imageAlt || article.title,
    category: article.category,
    categoryUrl: article.categoryUrl,
    publicationDate: article.publicationDate || article.publishDate || '',
    readTime: article.readTime || '',
    url: toPageHref(article.url || article.path || '', { pageType: 'article', resourcePath: article.resourcePath }) || '',
    ctaText: labels.readArticle,
  };
}

function enhanceCard(card) {
  const readTime = card.querySelector('.article-card-read-time');
  if (readTime && !readTime.querySelector('i')) {
    const icon = document.createElement('i');
    icon.className = 'ibh-icon-schedule';
    readTime.prepend(icon);
  }

  const cta = card.querySelector('.article-card-cta');
  if (cta && !cta.querySelector('i')) {
    const label = document.createElement('span');
    label.className = 'article-card-cta-label';
    label.textContent = cta.textContent;
    const arrow = document.createElement('i');
    arrow.className = 'ibh-icon-arrow-forward';
    cta.textContent = '';
    cta.append(label, arrow);
  }
}

async function renderManualGrid(block, all, labels) {
  const configRows = getConfigRows(block);
  const title = textByProp(block, 'title') || configRows[1]?.textContent?.trim() || '';
  const levels = configRows
    .map((row) => row.textContent?.trim().toLowerCase())
    .filter((text) => HEADING_TAGS.has(text));
  const titleHeading = sanitizeHeading(levels[0], 'h2');
  const cardHeading = sanitizeHeading(levels[1], 'h3');

  const isEditor = !!block.closest('[data-aue-resource]');
  const pageSize = readPageSize(block);

  block.classList.add('editorial-highlight-grid-home');

  const rendered = document.createElement('div');
  rendered.className = 'editorial-highlight-grid-rendered';

  if (title) {
    const heading = document.createElement(titleHeading);
    heading.className = 'editorial-highlight-grid-title';
    heading.textContent = title;
    rendered.append(heading);
  }

  const list = document.createElement('ul');
  list.className = 'editorial-highlight-grid-list';

  const items = (await Promise.all(getArticleRows(block).map(async (row) => {
    const refPath = getRefPath(row);
    const article = findArticle(all, refPath)
      || (isEditor ? await getAuthorArticleByReference(refPath) : null);
    // Skip unresolved items on published pages, but keep an editable placeholder
    // in Universal Editor so a just-added item can still be configured.
    if (!article && !isEditor) return null;

    const li = document.createElement('li');
    li.className = 'editorial-highlight-grid-item';
    moveInstrumentation(row, li);

    if (article) {
      const cardArticle = {
        ...article,
        resourcePath: article.resourcePath || (refPath.startsWith('/content/') ? refPath : ''),
      };
      const card = createArticleCard(toCardData(cardArticle, labels), { headingTag: cardHeading });
      enhanceCard(card);
      li.append(card);
    } else {
      const placeholder = document.createElement('p');
      placeholder.className = 'editorial-highlight-grid-placeholder';
      placeholder.textContent = labels.selectArticle;
      li.append(placeholder);
    }

    return li;
  }))).filter(Boolean);
  list.append(...items);
  rendered.append(list);

  if (!isEditor && items.length > pageSize) {
    const moreButton = document.createElement('button');
    moreButton.type = 'button';
    moreButton.className = 'editorial-highlight-grid-more';
    moreButton.textContent = labels.viewMoreArticles;

    const state = { shown: pageSize };
    const applyVisibility = () => {
      items.forEach((li, index) => { li.hidden = index >= state.shown; });
      moreButton.hidden = state.shown >= items.length;
    };

    moreButton.addEventListener('click', () => {
      state.shown += pageSize;
      applyVisibility();
    });

    applyVisibility();
    rendered.append(moreButton);
  }

  getRows(block).forEach((row) => { row.hidden = true; });
  block.append(rendered);
}

async function decorateHome(block) {
  const all = await getArticles();
  await renderManualGrid(block, all, await getUiLabels());
}

// ---------- tag variant (feed of articles for the current tag page) ----------

function sortButtonLabel(prefix, label) {
  return `${prefix} ${label.charAt(0).toLowerCase()}${label.slice(1)}`;
}

function buildFeed(block, matched, pageSize, labels) {
  const { sortOptions } = labels;

  block.classList.add('editorial-highlight-grid-home', 'editorial-highlight-grid-listing');

  const configRows = getConfigRows(block);
  const title = textByProp(block, 'title') || configRows[1]?.textContent?.trim() || '';
  const levels = configRows
    .map((row) => row.textContent?.trim().toLowerCase())
    .filter((text) => HEADING_TAGS.has(text));
  const titleHeading = sanitizeHeading(levels[0], 'h2');
  const cardHeading = sanitizeHeading(levels[1], 'h3');

  const rendered = document.createElement('div');
  rendered.className = 'editorial-highlight-grid-rendered';

  const feed = document.createElement('div');
  feed.className = 'editorial-highlight-grid-feed';

  if (title) {
    const heading = document.createElement(titleHeading);
    heading.className = 'editorial-highlight-grid-title';
    heading.textContent = title;
    feed.append(heading);
  }

  const toolbar = document.createElement('div');
  toolbar.className = 'editorial-highlight-grid-toolbar';

  const sort = document.createElement('div');
  sort.className = 'editorial-highlight-grid-sort';

  const sortButton = document.createElement('button');
  sortButton.type = 'button';
  sortButton.className = 'editorial-highlight-grid-sort-button';
  sortButton.setAttribute('aria-expanded', 'false');

  const sortLabel = document.createElement('span');
  sortLabel.className = 'editorial-highlight-grid-sort-label';
  sortLabel.textContent = sortButtonLabel(labels.sortOrder, sortOptions[0].label);

  const sortIcon = document.createElement('i');
  sortIcon.className = 'editorial-highlight-grid-sort-icon ibh-icon-keyboard-arrow-down';
  sortIcon.setAttribute('aria-hidden', 'true');
  sortButton.append(sortLabel, sortIcon);

  const sortMenu = document.createElement('ul');
  sortMenu.className = 'editorial-highlight-grid-sort-menu';

  const list = document.createElement('ul');
  list.className = 'editorial-highlight-grid-list';

  const moreButton = document.createElement('button');
  moreButton.type = 'button';
  moreButton.className = 'editorial-highlight-grid-more';
  moreButton.textContent = labels.viewMoreArticles;

  const state = { order: sortOptions[0].value, shown: pageSize };

  const renderCards = () => {
    const items = sortArticles(matched, state.order).slice(0, state.shown).map((article) => {
      const li = document.createElement('li');
      li.className = 'editorial-highlight-grid-item';
      const card = createArticleCard(toCardData(article, labels), { headingTag: cardHeading });
      enhanceCard(card);
      li.append(card);
      return li;
    });
    list.replaceChildren(...items);
    moreButton.hidden = state.shown >= matched.length;
  };

  const optionButtons = sortOptions.map((option, index) => {
    const li = document.createElement('li');
    const optionButton = document.createElement('button');
    optionButton.type = 'button';
    optionButton.className = 'editorial-highlight-grid-sort-option';
    if (index === 0) optionButton.classList.add('is-selected');
    optionButton.textContent = option.label;
    li.append(optionButton);
    sortMenu.append(li);
    return optionButton;
  });

  optionButtons.forEach((optionButton, index) => {
    optionButton.addEventListener('click', () => {
      // changing the order restarts the feed on the first page
      if (state.order !== sortOptions[index].value) state.shown = pageSize;
      state.order = sortOptions[index].value;
      sortLabel.textContent = sortButtonLabel(labels.sortOrder, sortOptions[index].label);
      sortButton.setAttribute('aria-expanded', 'false');
      optionButtons.forEach((button) => button.classList.remove('is-selected'));
      optionButton.classList.add('is-selected');
      renderCards();
    });
  });

  sortButton.addEventListener('click', () => {
    const expanded = sortButton.getAttribute('aria-expanded') === 'true';
    sortButton.setAttribute('aria-expanded', expanded ? 'false' : 'true');
  });

  document.addEventListener('click', (event) => {
    if (!sort.contains(event.target)) sortButton.setAttribute('aria-expanded', 'false');
  });

  moreButton.addEventListener('click', () => {
    state.shown += pageSize;
    renderCards();
  });

  sort.append(sortButton, sortMenu);
  toolbar.append(sort);
  feed.append(toolbar, list);
  rendered.append(feed, moreButton);

  renderCards();
  getRows(block).forEach((row) => { row.hidden = true; });
  block.append(rendered);
}

async function decorateTag(block) {
  const all = filterArticlesByCurrentLocale(await getArticles());
  const labels = await getUiLabels();

  if (getArticleRows(block).length) {
    renderManualGrid(block, all, labels);
    return;
  }

  const tags = getCurrentTags();
  const matched = tags.length
    ? all.filter((article) => tags.some((tag) => articleHasTag(article, tag)))
    : all;
  buildFeed(block, matched, readPageSize(block), labels);
}

async function decorateCategory(block) {
  const all = filterArticlesByCurrentLocale(await getArticles());
  const labels = await getUiLabels();

  if (getArticleRows(block).length) {
    renderManualGrid(block, all, labels);
    return;
  }

  const category = getCurrentCategory(block);
  const matched = category
    ? all.filter((article) => articleMatchesCategory(article, category))
    : all;
  buildFeed(block, matched, readPageSize(block), labels);
}

export default async function decorate(block) {
  const variant = readVariant(block);
  if (variant === 'home') {
    await decorateHome(block);
    return;
  }
  if (variant === 'tag') {
    await decorateTag(block);
    return;
  }
  if (variant === 'category') {
    await decorateCategory(block);
    return;
  }
  await decorateDefault(block);
}
