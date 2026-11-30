/* eslint-env node */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createContext, runInContext, SourceTextModule } from 'node:vm';
import test from 'node:test';
// eslint-disable-next-line import/no-extraneous-dependencies
import { JSDOM } from 'jsdom';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const AUTHOR = 'https://author-p179213-e1886364.adobeaemcloud.com';
const LOCALES = ['es-es', 'de-de', 'pt-br', 'en-us', 'en-gb', 'fr-fr'];
const TYPES = { article: 'articles', category: 'category', tag: 'tag' };
const SLUG = 'los-mejores-atardeceres-alrededor-del-mundo';

async function load(entry, href, {
  document = {}, fetch, stubs = {}, DOMParser,
} = {}) {
  const context = createContext({
    URL,
    URLSearchParams,
    console,
    window: { location: new URL(href) },
    document: { querySelector: () => null, ...document },
    fetch,
    DOMParser,
  });
  const modules = new Map();
  async function loadModule(path) {
    if (modules.has(path)) return modules.get(path);
    const source = stubs[path] ?? await readFile(path, 'utf8');
    const module = new SourceTextModule(source, { context, identifier: path });
    modules.set(path, module);
    await module.link((specifier, parent) => (
      loadModule(resolve(dirname(parent.identifier), specifier))
    ));
    return module;
  }
  const module = await loadModule(resolve(ROOT, entry));
  await module.evaluate();
  return module.namespace;
}

function loadLinks(href, options) {
  return load('scripts/iberostar/page-links.js', href, options);
}

test('Head metadata never copies the SEO Page Title into content-title', async () => {
  const head = await readFile(resolve(ROOT, 'head.html'), 'utf8');
  const script = head.match(/<script nonce="aem">([\s\S]*?)<\/script>/)[1];
  const dom = new JSDOM('<head><title>SEO Page Title</title><meta property="og:title" content="SEO Page Title"></head>', {
    runScripts: 'outside-only',
  });
  runInContext(script, dom.getInternalVMContext());
  assert.equal(dom.window.document.querySelector('meta[name="content-title"]'), null);
  assert.equal(dom.window.document.title, 'SEO Page Title');
  const title = dom.window.document.createElement('meta');
  title.name = 'jcr:title';
  title.content = 'Estados Unidos';
  dom.window.document.head.append(title);
  runInContext(script, dom.getInternalVMContext());
  assert.equal(dom.window.document.querySelector('meta[name="content-title"]').content, 'Estados Unidos');
  assert.equal(dom.window.document.querySelector('meta[property="og:title"]').content, 'SEO Page Title');
});

test('Category content title never falls back to SEO and prioritizes AEM Title over hero copy', async () => {
  const titles = await load('scripts/iberostar/content-title.js', 'https://www.iberostar.com/es-es/inspiration-guide/');
  const dom = new JSDOM(`<head><title>SEO title</title>
    <meta property="og:title" content="SEO title"></head><body><main>
    <div class="category-hero"><div><div>Destinos</div></div>
    <div><div>Estados Unidos</div></div></div></main></body>`);
  assert.equal(titles.default(dom.window.document), 'Estados Unidos');
  const meta = dom.window.document.createElement('meta');
  meta.name = 'content-title';
  meta.content = 'AEM Title';
  dom.window.document.head.append(meta);
  assert.equal(titles.default(dom.window.document), 'AEM Title');
  dom.window.document.querySelector('main').remove();
  meta.remove();
  assert.equal(titles.default(dom.window.document), '');
});

test('Category hero preserves authored titles and never falls back to SEO for empty titles', async () => {
  const cases = [
    { title: 'Authored title', meta: '<meta name="content-title" content="AEM Title">', expected: 'Authored title' },
    { positional: true, title: 'Positional title', expected: 'Positional title' },
    { meta: '<meta name="content-title" content="AEM Title">', expected: 'AEM Title' },
    { meta: '<meta name="jcr:title" content="AEM Title">', expected: 'AEM Title' },
    { meta: '<meta name="article-category" content="inspiration-guide:categorias/destinos/estados-unidos">', expected: 'Estados Unidos' },
    { meta: '<meta name="page-type" content="category">', expected: 'Estados Unidos' },
    { href: `${AUTHOR}/content/inspiration-guide/es-es/inspiration-guide/category/destinos/estados-unidos.html`, expected: 'Estados Unidos' },
    { meta: '<meta name="article-category-path" content="inspiration-guide:categorias/destinos/estados-unidos,inspiration-guide:categorias/destinos/mexico">', expected: 'Estados Unidos' },
  ];
  await Promise.all(cases.map(async ({
    title = '', meta = '', expected, positional = false, href,
  }) => {
    const dom = new JSDOM(`<head><title>SEO title | Inspiration Guide</title>
      <meta property="og:title" content="SEO title | Inspiration Guide">${meta}</head>
      <body><main><div class="category-hero">
      <div><div>Destinos</div></div>
      <div><div${positional ? '' : ' data-aue-prop="title"'}>${title}</div></div>
      <div><div>Description</div></div><div><div>h2</div></div></div></main></body>`);
    const block = dom.window.document.querySelector('.category-hero');
    const source = block.children[1];
    const hero = await load('blocks/category-hero/category-hero.js', href || 'https://www.iberostar.com/es-es/inspiration-guide/destinos/estados-unidos', {
      document: {
        head: dom.window.document.head,
        querySelector: dom.window.document.querySelector.bind(dom.window.document),
        createElement: dom.window.document.createElement.bind(dom.window.document),
      },
      stubs: {
        [resolve(ROOT, 'scripts/iberostar/taxonomy.js')]: 'export async function taxonomyTitle() { return ""; }',
        [resolve(ROOT, 'scripts/iberostar/i18n.js')]: 'export async function getTranslation(key, fallback) { return fallback; }',
        [resolve(ROOT, 'scripts/iberostar/placeholders.js')]: 'export function getPlaceholder(key, fallback) { return fallback; }',
      },
    });
    await hero.default(block);
    assert.equal(block.querySelector('h1').textContent, expected);
    assert.equal(block.children[1], source);
    assert.equal(dom.window.document.title, 'SEO title | Inspiration Guide');
    await hero.default(block);
    assert.equal(block.querySelectorAll('h1').length, 1);
    assert.equal(block.querySelector('h1').textContent, expected);
  }));
});

test('Tag name hero prioritizes authored and content titles over taxonomy labels, never SEO', async () => {
  const cases = [
    { title: 'Authored title', meta: '<meta name="content-title" content="AEM Title">', expected: 'Authored title' },
    { positional: true, title: 'Positional title', expected: 'Positional title' },
    { meta: '<meta name="content-title" content="AEM Title">', expected: 'AEM Title' },
    { meta: '<meta name="jcr:title" content="AEM Title">', expected: 'AEM Title' },
    { meta: '<meta name="article-tags" content="inspiration-guide:tags/playa-de-palma">', expected: 'Playa de Palma' },
    { meta: '<meta name="page-type" content="tag">', expected: 'Playa de Palma' },
    { href: `${AUTHOR}/content/inspiration-guide/es-es/inspiration-guide/tag/playa-de-palma.html`, expected: 'Playa de Palma' },
    {
      href: 'https://www.iberostar.com/es-es/inspiration-guide/category/destinos/estados-unidos',
      expected: 'Estados Unidos',
    },
  ];
  await Promise.all(cases.map(async ({
    title = '', meta = '', expected, positional = false, href,
  }) => {
    const dom = new JSDOM(`<head><title>SEO title | Inspiration Guide</title>
      <meta property="og:title" content="SEO title | Inspiration Guide">${meta}</head>
      <body><main><div class="hero-tag-name">
      <div><div${positional ? '' : ' data-aue-prop="title"'}>${title}</div></div>
      <div><div data-aue-prop="titleHeading">h3</div></div></div></main></body>`);
    const block = dom.window.document.querySelector('.hero-tag-name');
    const source = block.children[0];
    const hero = await load('blocks/hero-tag-name/hero-tag-name.js', href || 'https://www.iberostar.com/es-es/inspiration-guide/playa-de-palma', {
      document: {
        querySelector: dom.window.document.querySelector.bind(dom.window.document),
        createElement: dom.window.document.createElement.bind(dom.window.document),
      },
    });
    hero.default(block);
    assert.equal(block.querySelector('h3').textContent, expected);
    assert.equal(block.children[0], source);
    assert.equal(dom.window.document.title, 'SEO title | Inspiration Guide');
  }));
});

test('Taxonomy resolves all localized category names from old index rows, caching HTML fetches', async () => {
  await Promise.all(LOCALES.map(async (locale) => {
    const path = `/${locale}/inspiration-guide/destinos/estados-unidos`;
    const name = `Category name ${locale}`;
    const requests = [];
    const dom = new JSDOM();
    const taxonomy = await load('scripts/iberostar/taxonomy.js', `https://www.iberostar.com/${locale}/inspiration-guide/story`, {
      DOMParser: dom.window.DOMParser,
      fetch: async (url) => {
        requests.push(url);
        if (url === '/query-index.json') {
          return {
            ok: true,
            json: async () => ({
              data: [
                { path, pageType: 'category', title: 'SEO title | Inspiration Guide' },
                { path: '/xx-xx/inspiration-guide/destinos/estados-unidos', pageType: 'category', title: 'Wrong locale' },
              ],
            }),
          };
        }
        assert.equal(url, path);
        return {
          ok: true,
          text: async () => `<main><div class="category-hero">
          <div><div>Destinos</div></div><div><div>${name}</div></div>
          </div></main>`,
        };
      },
    });
    const labels = await Promise.all([
      taxonomy.taxonomyTitle(path),
      taxonomy.tagDisplayTitle('inspiration-guide:categorías/destinos/estados-unidos'),
      taxonomy.taxonomyTitle('/category/destinos/estados-unidos'),
    ]);
    labels.forEach((label) => assert.equal(label, name));
    assert.deepEqual(requests, ['/query-index.json', path]);
  }));
});

test('New taxonomy columns avoid HTML fetches and keep SEO metadata independent', async () => {
  const taxonomy = await load('scripts/iberostar/taxonomy.js', 'https://www.iberostar.com/es-es/inspiration-guide/story', {
    fetch: async (url) => {
      assert.equal(url, '/query-index.json');
      return {
        ok: true,
        json: async () => ({
          data: [
            {
              path: '/es-es/inspiration-guide/destinos/estados-unidos',
              pageType: 'category',
              title: 'SEO title',
              contentTitle: 'Estados Unidos',
              categoryTitle: 'Different hero copy',
            },
            {
              path: '/es-es/inspiration-guide/destinos/mexico',
              pageType: 'category',
              title: 'Mexico SEO',
              categoryTitle: 'Mexico',
            },
            { path: '/es-es/inspiration-guide/travel', pageType: 'tag', title: 'Travel' },
          ],
        }),
      };
    },
  });
  assert.equal(await taxonomy.taxonomyTitle('inspiration-guide:categorías/destinos/estados-unidos'), 'Estados Unidos');
  assert.equal(await taxonomy.taxonomyTitle('inspiration-guide:categorías/destinos/mexico'), 'Mexico');
  assert.equal(await taxonomy.tagDisplayTitle('inspiration-guide:tags/travel'), 'Travel');
});

test('Unavailable category pages retain slug labels, never SEO titles', async () => {
  const taxonomy = await load('scripts/iberostar/taxonomy.js', 'https://www.iberostar.com/es-es/inspiration-guide/story', {
    fetch: async (url) => (url === '/query-index.json'
      ? {
        ok: true,
        json: async () => ({
          data: [{
            path: '/es-es/inspiration-guide/destinos/estados-unidos',
            pageType: 'category',
            title: 'SEO title',
          }],
        }),
      }
      : { ok: false, status: 404 }),
  });
  assert.equal(await taxonomy.taxonomyTitle('inspiration-guide:categorías/destinos/estados-unidos'), '');
  assert.equal(await taxonomy.tagDisplayTitle('inspiration-guide:categorías/destinos/estados-unidos'), 'Estados Unidos');
});

test('Breadcrumbs use authored raw category title before SEO, preserving explicit overrides', async () => {
  const entry = 'blocks/breadcrumbs/breadcrumbs.js';
  const source = await readFile(resolve(ROOT, entry), 'utf8');
  const dom = new JSDOM(`<head><meta name="page-type" content="category">
    <meta property="og:title" content="SEO title"></head><body><main>
    <div class="category-hero"><div><div>Destinos</div></div>
    <div><div>Estados Unidos</div></div></div></main></body>`);
  const breadcrumbs = await load(entry, 'https://www.iberostar.com/es-es/inspiration-guide/destinos/estados-unidos', {
    document: {
      head: dom.window.document.head,
      querySelector: dom.window.document.querySelector.bind(dom.window.document),
      querySelectorAll: dom.window.document.querySelectorAll.bind(dom.window.document),
    },
    DOMParser: dom.window.DOMParser,
    fetch: async () => ({
      ok: true,
      text: async () => dom.serialize(),
    }),
    stubs: {
      [resolve(ROOT, entry)]: `${source}\nexport { getTitleFallback, fetchPageBreadcrumbData };`,
      [resolve(ROOT, 'scripts/iberostar/i18n.js')]: 'export async function getTranslation(key, fallback) { return fallback; }',
    },
  });
  assert.equal(breadcrumbs.getTitleFallback(), 'Estados Unidos');
  const parent = await breadcrumbs.fetchPageBreadcrumbData('/es-es/inspiration-guide/destinos');
  assert.equal(parent.title, 'Estados Unidos');
  const override = dom.window.document.createElement('meta');
  override.name = 'breadcrumb-title';
  override.content = 'Explicit breadcrumb';
  dom.window.document.head.append(override);
  assert.equal(breadcrumbs.getTitleFallback(), 'Explicit breadcrumb');
});

test('Confirmed article failure resolves to the real Author resource', async () => {
  const links = await loadLinks(`${AUTHOR}/content/inspiration-guide/es-es/inspiration-guide.html`);
  assert.equal(
    links.toPageHref(`/es-es/inspiration-guide/${SLUG}`, { pageType: 'article' }),
    `/content/inspiration-guide/es-es/inspiration-guide/articles/${SLUG}.html`,
  );
});

test('Manual article grid resolves category references and replaces the card pretitle', async () => {
  const dom = new JSDOM(`<main><div class="editorial-article-grid">
    <div><div data-aue-prop="mode">manual</div></div>
    <div><div data-aue-prop="manualArticle1"><a href="/es-es/inspiration-guide/story">Story</a></div></div>
    </div></main>`);
  const article = {
    path: '/es-es/inspiration-guide/story',
    title: 'Story',
    image: '/image.jpg',
    category: 'SEO category title',
    categoryUrl: '/es-es/inspiration-guide/destinos/estados-unidos',
    visible: true,
  };
  const grid = await load('blocks/editorial-article-grid/editorial-article-grid.js', 'https://www.iberostar.com/es-es/inspiration-guide/', {
    document: {
      head: dom.window.document.head,
      querySelector: dom.window.document.querySelector.bind(dom.window.document),
      createElement: dom.window.document.createElement.bind(dom.window.document),
      createTextNode: dom.window.document.createTextNode.bind(dom.window.document),
    },
    stubs: {
      [resolve(ROOT, 'scripts/inspiration-data.js')]: `export async function getArticles() { return [${JSON.stringify(article)}]; } export function normalizeArticlePath(a) { return typeof a === 'string' ? a : a.path; }`,
      [resolve(ROOT, 'scripts/iberostar/media.js')]: 'export function createResponsiveImage() { return document.createElement("img"); }',
      [resolve(ROOT, 'scripts/iberostar/taxonomy.js')]: `export async function taxonomyTitle(ref) { return ref === '${article.categoryUrl}' ? 'Estados Unidos' : ''; }`,
      [resolve(ROOT, 'scripts/iberostar/i18n.js')]: 'export async function getTranslation(key, fallback) { return fallback; }',
      [resolve(ROOT, 'scripts/scripts.js')]: 'export function moveInstrumentation() {}',
    },
  });
  const block = dom.window.document.querySelector('.editorial-article-grid');
  await grid.default(block);
  assert.equal(block.querySelector('.editorial-article-grid-card-pretitle').textContent, 'Estados Unidos');
  assert.equal(block.querySelector('.editorial-article-grid-card-title').textContent, 'Story');
  assert.ok(block.querySelector('[data-aue-prop="manualArticle1"]'));
});

test('Explicit destination types resolve all six locales, including nested categories', async () => {
  await Promise.all(LOCALES.map(async (locale) => {
    const links = await loadLinks(`${AUTHOR}/${locale}/inspiration-guide/`);
    Object.entries(TYPES).forEach(([pageType, segment]) => {
      const suffix = pageType === 'category' ? 'destinos/playas' : 'shared-slug';
      const path = `/${locale}/inspiration-guide/${suffix}`;
      assert.equal(
        links.toPageHref(`${path}?wcmmode=disabled#title`, { pageType }),
        `/content/inspiration-guide/${locale}/inspiration-guide/${segment}/${suffix}.html?wcmmode=disabled#title`,
      );
    });
  }));
});

test('Real resource metadata takes precedence over content type and slug', async () => {
  const links = await loadLinks(`${AUTHOR}/es-es/inspiration-guide/`);
  assert.equal(links.toPageHref('/es-es/inspiration-guide/public-slug?x=1#title', {
    pageType: 'article',
    resourcePath: 'urn:aemconnection:/content/inspiration-guide/es-es/inspiration-guide/articles/NombreOriginal/jcr:content/root/section',
  }), '/content/inspiration-guide/es-es/inspiration-guide/articles/NombreOriginal.html?x=1#title');
});

test('Explicit Author references and already-structural paths remain idempotent', async () => {
  const links = await loadLinks(`${AUTHOR}/content/inspiration-guide/es-es/inspiration-guide.html`);
  Object.entries(TYPES).forEach(([pageType, segment]) => {
    const path = `/content/inspiration-guide/es-es/inspiration-guide/${segment}/slug.html?x=1#title`;
    assert.equal(links.toPageHref(path, { pageType }), path);
    assert.equal(links.toPageHref(links.toPageHref(path, { pageType })), path);
    assert.equal(
      links.toPageHref(`/es-es/inspiration-guide/${segment}/slug`, { pageType }),
      `/content/inspiration-guide/es-es/inspiration-guide/${segment}/slug.html`,
    );
  });
});

test('Preview, live, localhost and public domains never gain Author routing', async () => {
  await Promise.all([
    'https://main--inspiration-guide--iberostar-com.aem.page',
    'https://main--inspiration-guide--iberostar-com.aem.live',
    'https://www.iberostar.com',
    'http://localhost:3000',
  ].map(async (origin) => {
    const links = await loadLinks(`${origin}/es-es/inspiration-guide/`);
    Object.keys(TYPES).forEach((pageType) => {
      const path = `/es-es/inspiration-guide/${SLUG}?x=1#title`;
      assert.equal(links.toPageHref(path, {
        pageType,
        resourcePath: '/content/inspiration-guide/es-es/inspiration-guide/articles/internal',
      }), path);
    });
  }));
});

test('Unknown flattened destinations are never classified from their slug', async () => {
  const links = await loadLinks(`${AUTHOR}/es-es/inspiration-guide/`);
  ['hoteles', 'category', 'tag', SLUG].forEach((slug) => {
    const path = `/es-es/inspiration-guide/${slug}`;
    assert.equal(links.toPageHref(path), path);
  });
});

test('External, edit, DAM, fragment and non-HTTP links are unchanged', async () => {
  const links = await loadLinks(`${AUTHOR}/es-es/inspiration-guide/`);
  [
    'https://external.example/es-es/inspiration-guide/slug',
    'https://experience.adobe.com/#/aem/editor/canvas/slug',
    '/content/dam/inspiration-guide/image.jpg',
    '#title',
    'mailto:editor@example.com',
    'tel:123',
  ].forEach((href) => assert.equal(links.toPageHref(href, { pageType: 'article' }), href));
});

test('Tag chips resolve a public parent or a real authored parent without duplicate segments', async () => {
  const links = await loadLinks(`${AUTHOR}/es-es/inspiration-guide/`);
  const target = '/content/inspiration-guide/es-es/inspiration-guide/tag/travel.html';
  [
    '/es-es/inspiration-guide',
    `${AUTHOR}/es-es/inspiration-guide`,
    '/content/inspiration-guide/es-es/inspiration-guide/tag.html',
  ].forEach((parent) => assert.equal(links.appendPageSegment(parent, 'travel', { pageType: 'tag' }), target));
  const published = await loadLinks('https://www.iberostar.com/es-es/inspiration-guide/');
  assert.equal(
    published.appendPageSegment('/es-es/inspiration-guide', 'travel', { pageType: 'tag' }),
    '/es-es/inspiration-guide/travel',
  );
});

test('Home and guide roots use Author content paths without adding a content-type folder', async () => {
  const links = await loadLinks(`${AUTHOR}/es-es/inspiration-guide/`);
  ['/es-es', '/es-es/inspiration-guide/'].forEach((path) => {
    assert.equal(links.toPageHref(path), `/content/inspiration-guide${path.replace(/\/$/, '')}.html`);
  });
});

test('Repeated decoration preserves resolved href, UE attributes, target and SEO links', async () => {
  const links = await loadLinks(`${AUTHOR}/es-es/inspiration-guide/`);
  const href = links.toPageHref('/es-es/inspiration-guide/slug', { pageType: 'article' });
  const attributes = new Map([
    ['href', href],
    ['data-aue-resource', 'urn:aemconnection:/content/inspiration-guide/es-es/inspiration-guide/jcr:content/root/card'],
    ['target', '_blank'],
  ]);
  const anchor = {
    getAttribute: (name) => attributes.get(name),
    setAttribute: (name, value) => attributes.set(name, value),
  };
  const root = {
    querySelectorAll: (selector) => {
      assert.equal(selector, 'a[href]');
      return [anchor];
    },
  };
  links.decoratePageLinks(root);
  links.decoratePageLinks(root);
  assert.equal(attributes.get('href'), href);
  assert.equal(attributes.get('target'), '_blank');
  assert.ok(attributes.get('data-aue-resource').endsWith('/root/card'));
});

test('Shared article cards resolve article and category hrefs in Author, not Publish', async () => {
  await Promise.all([AUTHOR, 'https://www.iberostar.com'].map(async (origin) => {
    const cards = await load('scripts/iberostar/article-card.js', `${origin}/es-es/inspiration-guide/`, {
      stubs: {
        [resolve(ROOT, 'scripts/iberostar/media.js')]: 'export function createResponsiveImage() {}',
      },
    });
    const card = cards.normalizeArticleData({
      url: '/es-es/inspiration-guide/story',
      categoryUrl: '/es-es/inspiration-guide/destinos/playas',
    });
    const prefix = origin === AUTHOR ? '/content/inspiration-guide' : '';
    assert.equal(card.url, `${origin}${prefix}/es-es/inspiration-guide/${origin === AUTHOR ? 'articles/story.html' : 'story'}`);
    assert.equal(card.categoryUrl, `${origin}${prefix}/es-es/inspiration-guide/${origin === AUTHOR ? 'category/destinos/playas.html' : 'destinos/playas'}`);
  }));
});

test('Rendered breadcrumbs and metadata fetches use real categories only in Author', async () => {
  await Promise.all([AUTHOR, 'https://www.iberostar.com'].map(async (origin) => {
    const requests = [];
    const metadata = {
      'page-type': 'article',
      'article-category-path': '/es-es/inspiration-guide/destinos/playas',
    };
    const element = (tagName) => ({
      tagName,
      children: [],
      append(...nodes) { this.children.push(...nodes); },
      setAttribute() {},
      querySelector: () => null,
    });
    const block = element('div');
    const breadcrumbs = await load('blocks/breadcrumbs/breadcrumbs.js', `${origin}/es-es/inspiration-guide/story`, {
      document: { title: 'Story', createElement: element },
      fetch: async (path) => {
        requests.push(path);
        return { ok: false };
      },
      stubs: {
        [resolve(ROOT, 'scripts/aem.js')]: `export const getMetadata = (name) => (${JSON.stringify(metadata)})[name] || '';`,
        [resolve(ROOT, 'scripts/iberostar/i18n.js')]: 'export const getTranslation = async (key, fallback) => fallback;',
      },
    });
    await breadcrumbs.default(block);
    const expectedRoot = origin === AUTHOR
      ? '/content/inspiration-guide/es-es/inspiration-guide/category'
      : '/es-es/inspiration-guide';
    const extension = origin === AUTHOR ? '.html' : '';
    assert.deepEqual(requests, [
      `${expectedRoot}/destinos${extension}`,
      `${expectedRoot}/destinos/playas${extension}`,
    ]);
    const nav = block.children[0];
    assert.equal(nav.children[0].href, `${expectedRoot}/destinos/playas${extension}`);
    const list = nav.children[1];
    assert.equal(list.children[2].children[0].href, `${expectedRoot}/destinos${extension}`);
  }));
});

test('Localized indexes prefer mapped records over stale article routes without merging titles', async () => {
  const data = await load('scripts/inspiration-data.js', 'https://www.iberostar.com/pt-br/inspiration-guide/', {
    fetch: async () => ({
      ok: true,
      json: async () => ({
        data: [
          { path: '/pt-br/inspiration-guide/articles/story', title: 'Same title', pageType: '' },
          { path: '/pt-br/inspiration-guide/story', title: 'Same title', pageType: 'article' },
          { path: '/pt-br/inspiration-guide/different', title: 'Same title', pageType: 'article' },
        ],
      }),
    }),
  });
  const articles = await data.getArticles();
  assert.equal(articles.length, 2);
  assert.equal(articles[0].url, '/pt-br/inspiration-guide/story');
  assert.equal(articles[1].url, '/pt-br/inspiration-guide/different');
});

test('Article JSON keeps the real resource path alongside its public URL', async () => {
  const resourcePath = '/content/inspiration-guide/es-es/inspiration-guide/articles/NombreOriginal';
  const data = await load('scripts/inspiration-data.js', `${AUTHOR}/es-es/inspiration-guide/?aem-data-url=/articles.json`, {
    fetch: async () => ({
      ok: true,
      json: async () => ({
        items: [{ title: 'Story', slug: 'story', resourcePath }],
      }),
    }),
  });

  const [article] = await data.getArticles();
  assert.equal(article.url, '/es-es/inspiration-guide/story');
  assert.equal(article.resourcePath, resourcePath);
  const links = await loadLinks(`${AUTHOR}/es-es/inspiration-guide/`);
  assert.equal(
    links.toPageHref(article.url, { pageType: 'article', resourcePath: article.resourcePath }),
    `${resourcePath}.html`,
  );
});

test('Author loads localized article indexes with tags before trying generic page enrichment', async () => {
  await Promise.all(LOCALES.map(async (locale) => {
    const requests = [];
    const base = `/${locale}/inspiration-guide`;
    const data = await load('scripts/inspiration-data.js', `${AUTHOR}/content/inspiration-guide${base}/articles/current.html`, {
      fetch: async (url) => {
        requests.push(url);
        assert.equal(url, `${base}/articles-index.json`);
        return {
          ok: true,
          json: async () => ({
            data: [
              {
                path: `${base}/current`, title: 'Current', pageType: 'article', tags: 'inspiration-guide:tags/surf',
              },
              {
                path: `${base}/related`, title: 'Related', pageType: 'article', tags: 'inspiration-guide:tags/surf',
              },
              { path: `${base}/category`, title: 'Category', pageType: 'category' },
            ],
          }),
        };
      },
    });
    const articles = await data.getArticles();
    assert.equal(articles.length, 2);
    assert.equal(articles[1].path, `${base}/related`);
    assert.ok(articles[1].tags.includes('inspiration-guide:tags/surf'));
    assert.deepEqual(requests, [`${base}/articles-index.json`]);
  }));
});

test('Author generic-index fallback fetches real article resources when localized indexes fail', async () => {
  const requests = [];
  const base = '/pt-br/inspiration-guide';
  const data = await load('scripts/inspiration-data.js', `${AUTHOR}/content/inspiration-guide${base}/articles/current.html`, {
    DOMParser: class {
      constructor() {
        this.parseFromString = () => ({
          querySelector: (selector) => {
            if (selector === 'h1') return { textContent: 'Related' };
            if (selector === 'meta[name="article-tags"]') {
              return { content: 'inspiration-guide:tags/surf' };
            }
            return null;
          },
        });
      }
    },
    fetch: async (url) => {
      requests.push(url);
      if (url === '/query-index.json') {
        return {
          ok: true,
          json: async () => ({
            data: [
              { path: `${base}/related`, title: 'Related', pageType: 'article' },
              { path: '/es-es/inspiration-guide/other', title: 'Other', pageType: 'article' },
            ],
          }),
        };
      }
      if (url === `/content/inspiration-guide${base}/articles/related.html`) {
        return { ok: true, text: async () => '<h1>Related</h1>' };
      }
      assert.ok(url.endsWith('/articles-index.json'));
      return { ok: false, status: 404 };
    },
  });
  const articles = await data.getArticles();
  assert.equal(articles.length, 1);
  assert.ok(articles[0].tags.includes('inspiration-guide:tags/surf'));
  assert.deepEqual(requests, [
    `${base}/articles-index.json`,
    '/inspiration-guide/articles-index.json',
    '/query-index.json',
    `/content/inspiration-guide${base}/articles/related.html`,
  ]);
});

test('Author resolves a selected article missing from the index directly from its page', async () => {
  const ref = '/content/inspiration-guide/es-es/inspiration-guide/articles/NombreOriginal.html';
  const requests = [];
  const data = await load('scripts/inspiration-data.js', `${AUTHOR}/content/inspiration-guide/es-es/inspiration-guide.html`, {
    DOMParser: function Parser() {
      this.parseFromString = () => ({
        querySelector: (selector) => ({
          'meta[name="page-type"]': { content: 'article' },
          'meta[property="og:title"]': { content: 'Selected article' },
          'meta[name="article-image"]': { content: '/content/dam/image.jpg' },
          'meta[name="article-tags"]': { content: 'inspiration-guide:tags/mallorca' },
        }[selector] || null),
      });
    },
    fetch: async (url) => {
      requests.push(url);
      return { ok: true, text: async () => '<html></html>' };
    },
    stubs: { [resolve(ROOT, 'scripts/iberostar/taxonomy.js')]: 'export async function taxonomyTitle() { return ""; }' },
  });
  const article = await data.getAuthorArticleByReference(ref);
  assert.equal(article.title, 'Selected article');
  assert.equal(article.image, '/content/dam/image.jpg');
  assert.equal(article.resourcePath, ref);
  assert.ok(article.tags.includes('inspiration-guide:tags/mallorca'));
  assert.deepEqual(requests, [ref]);
});

test('Direct article lookup rejects missing pages, non-articles and external links', async () => {
  let status = 200;
  let type = 'category';
  let calls = 0;
  const options = {
    DOMParser: function Parser() {
      this.parseFromString = () => ({
        querySelector: (selector) => {
          if (selector === 'meta[name="page-type"]') return { content: type };
          if (selector === 'title') return { textContent: 'Page' };
          return null;
        },
      });
    },
    fetch: async () => {
      calls += 1;
      return { ok: status === 200, status, text: async () => '<html></html>' };
    },
    stubs: { [resolve(ROOT, 'scripts/iberostar/taxonomy.js')]: 'export async function taxonomyTitle() { return ""; }' },
  };
  const ref = '/content/inspiration-guide/es-es/inspiration-guide/articles/missing.html';
  const data = await load('scripts/inspiration-data.js', `${AUTHOR}/content/inspiration-guide/es-es/inspiration-guide.html`, options);
  assert.equal(await data.getAuthorArticleByReference(ref), null);
  status = 404;
  type = 'article';
  assert.equal(await data.getAuthorArticleByReference(ref), null);
  assert.equal(await data.getAuthorArticleByReference('https://external.example/es-es/inspiration-guide/article'), null);
  assert.equal(calls, 2);
  const published = await load('scripts/inspiration-data.js', 'https://www.iberostar.com/es-es/inspiration-guide', options);
  assert.equal(await published.getAuthorArticleByReference(ref), null);
  assert.equal(calls, 2);
});

test('Highlight grid matches Author references to mapped article index paths', async () => {
  const entry = 'blocks/editorial-highlight-grid/editorial-highlight-grid.js';
  const source = await readFile(resolve(ROOT, entry), 'utf8');
  await Promise.all(LOCALES.map(async (locale) => {
    const grid = await load(entry, `${AUTHOR}/content/inspiration-guide/${locale}/inspiration-guide.html`, {
      stubs: {
        [resolve(ROOT, entry)]: `${source}\nexport { findArticle };`,
        [resolve(ROOT, 'scripts/iberostar/media.js')]: 'export function createResponsiveImage() {}',
        [resolve(ROOT, 'scripts/inspiration-data.js')]: 'export function articleMatchesCategory() {} export function getArticles() {} export function getPageCategoryPath() {} export function getAuthorArticleByReference() {}',
        [resolve(ROOT, 'scripts/iberostar/article-card.js')]: 'export function createArticleCard() {}',
        [resolve(ROOT, 'scripts/iberostar/i18n.js')]: 'export function getTranslation() {}',
        [resolve(ROOT, 'scripts/scripts.js')]: 'export function moveInstrumentation() {}',
      },
    });
    const base = `/${locale}/inspiration-guide`;
    const mapped = { path: `${base}/story`, title: 'Mapped article' };
    const structural = { path: `${base}/articles/story`, title: 'Structural article' };
    const authored = `/content/inspiration-guide${base}/articles/story.html`;

    assert.equal(grid.findArticle([mapped], authored), mapped);
    assert.equal(grid.findArticle([structural], `${base}/story`), structural);
    assert.equal(grid.findArticle([mapped, structural], authored), structural);
    assert.equal(grid.findArticle([mapped], `${base}/story`), mapped);
    assert.equal(grid.findArticle([mapped], '/content/inspiration-guide/en-us/inspiration-guide/articles/other.html'), null);
    assert.equal(grid.findArticle([mapped], ''), null);
    if (locale !== 'en-us') {
      assert.equal(grid.findArticle([mapped], '/en-us/inspiration-guide/articles/story'), null);
    }
  }));
});

test('Article identity preserves locale and prioritizes structural and mapped equivalence', async () => {
  const links = await loadLinks(`${AUTHOR}/content/inspiration-guide/es-es/inspiration-guide.html`);
  const ref = '/content/inspiration-guide/es-es/inspiration-guide/articles/Artículo--ejemplo.html';
  assert.equal(links.sameArticlePath(ref, '/es-es/inspiration-guide/articulo-ejemplo'), true);
  assert.equal(links.sameArticlePath(ref, '/en-us/inspiration-guide/articulo-ejemplo'), false);
  assert.equal(links.sameArticlePath(ref, '/es-es/inspiration-guide/category/articulo-ejemplo'), false);
  assert.equal(links.sameArticlePath(ref, 'https://other.example/es-es/inspiration-guide/articulo-ejemplo'), false);
  assert.equal(links.sameArticlePath('', ''), false);
});

test('Highlight automatic sources match namespaced tags and hierarchical categories in Author', async () => {
  const entry = 'blocks/editorial-highlight-grid/editorial-highlight-grid.js';
  const source = await readFile(resolve(ROOT, entry), 'utf8');
  const dataPath = resolve(ROOT, 'scripts/inspiration-data.js');
  const grid = await load(entry, `${AUTHOR}/content/inspiration-guide/es-es/inspiration-guide.html`, {
    document: {
      querySelector: (selector) => (selector === 'meta[name="article-tags"]'
        ? { content: 'inspiration-guide:tags/mallorca' } : null),
      createElement: () => ({ append() {} }),
    },
    stubs: {
      [resolve(ROOT, entry)]: `${source}\nexport { autoItems, manualItems, readPageSize, renderPage };`,
      [resolve(ROOT, 'scripts/iberostar/media.js')]: 'export function createResponsiveImage() {}',
      [resolve(ROOT, 'scripts/iberostar/article-card.js')]: 'export function createArticleCard() {}',
      [resolve(ROOT, 'scripts/iberostar/i18n.js')]: 'export function getTranslation() {}',
      [resolve(ROOT, 'scripts/scripts.js')]: 'export function moveInstrumentation() {}',
      [dataPath]: `
        export async function getArticles() { return [
          { path: '/es-es/inspiration-guide/new', href: '/es-es/inspiration-guide/new', id: 'new', tags: ['inspiration-guide:tags/mallorca'], categoryPath: 'destinos/islas-baleares', publicationTimestamp: 2 },
          { path: '/content/inspiration-guide/es-es/inspiration-guide/articles/old.html', id: 'old', tags: ['inspiration-guide:tags/mallorca'], categoryPath: 'destinos', publicationTimestamp: 1 },
          { path: '/en-us/inspiration-guide/other', id: 'other', tags: ['inspiration-guide:tags/mallorca'], categoryPath: 'destinos', publicationTimestamp: 3 },
          { path: '/es-es/inspiration-guide/unrelated', id: 'unrelated', tags: ['inspiration-guide:tags/culture'], categoryPath: 'gastronomia', publicationTimestamp: 4 }
        ]; }
        export function articleMatchesCategory(article, category) { return article.categoryPath === category || article.categoryPath.startsWith(category + '/'); }
        export function getPageCategoryPath() { return 'destinos'; }
        export async function getAuthorArticleByReference(ref) {
          return ref.endsWith('/unindexed.html')
            ? { id: 'unindexed', title: 'Unindexed', path: ref }
            : null;
        }
      `,
    },
  });
  const block = { children: [], querySelector: () => null, getAttribute: () => '' };
  const byTag = await grid.autoItems(block, 'auto-tag');
  const byCategory = await grid.autoItems(block, 'auto-category');
  assert.deepEqual(Array.from(byTag, (article) => article.id), ['new', 'old']);
  assert.deepEqual(Array.from(byCategory, (article) => article.id), ['new', 'old']);

  const rows = ['default', 'title', 'h2', 'h3', 'auto-tag', '2'].map((text) => ({
    textContent: text,
    classList: { contains: () => false },
    querySelector: () => null,
  }));
  assert.equal(grid.readPageSize({ ...block, children: rows }), 2);
  const rendered = [];
  const list = { append: (item) => rendered.push(item) };
  const items = [{ title: 'First' }, { title: 'Second' }, { title: 'Third' }];
  assert.equal(grid.renderPage(list, items, 2, 0), true);
  assert.equal(rendered.length, 2);
  assert.equal(grid.renderPage(list, items, 2, 1), false);
  assert.equal(rendered.length, 3);

  const referenceRow = {
    children: [{}],
    classList: { contains: () => false },
    matches: () => true,
    querySelector: () => ({ getAttribute: () => '/content/inspiration-guide/es-es/inspiration-guide/articles/new.html' }),
  };
  const manual = await grid.manualItems({
    ...block,
    children: [referenceRow],
    closest: () => ({}),
  }, { selectArticle: 'Select an article' });
  assert.equal(manual[0].id, 'new');
  assert.equal(manual[0].sourceRow, referenceRow);
  referenceRow.querySelector = () => ({
    getAttribute: () => '/content/inspiration-guide/es-es/inspiration-guide/articles/unindexed.html',
  });
  const unindexed = await grid.manualItems({
    ...block,
    children: [referenceRow],
    closest: () => ({}),
  }, { selectArticle: 'Select an article' });
  assert.equal(unindexed[0].id, 'unindexed');
  assert.equal(unindexed[0].sourceRow, referenceRow);
  referenceRow.querySelector = () => ({ getAttribute: () => '/es-es/inspiration-guide/missing' });
  const unresolved = await grid.manualItems({
    ...block,
    children: [referenceRow],
    closest: () => ({}),
  }, { selectArticle: 'Select an article' });
  assert.equal(unresolved[0].unresolved, true);
});

test('Editorial article grid and blog split list match authored and mapped paths', async () => {
  const authorPage = `${AUTHOR}/content/inspiration-guide/es-es/inspiration-guide/articles/current.html`;
  const articleEntry = 'blocks/editorial-article-grid/editorial-article-grid.js';
  const blogEntry = 'blocks/blog-split-list/blog-split-list.js';
  const articleSource = await readFile(resolve(ROOT, articleEntry), 'utf8');
  const blogSource = await readFile(resolve(ROOT, blogEntry), 'utf8');
  const commonStubs = {
    [resolve(ROOT, 'scripts/iberostar/media.js')]: 'export function createResponsiveImage() {}',
    [resolve(ROOT, 'scripts/iberostar/tag-label.js')]: 'export function tagTitle(value) { return value; }',
    [resolve(ROOT, 'scripts/iberostar/taxonomy.js')]: 'export function taxonomyTitle() {}',
    [resolve(ROOT, 'scripts/iberostar/i18n.js')]: 'export function getTranslation() {}',
    [resolve(ROOT, 'scripts/scripts.js')]: 'export function moveInstrumentation() {}',
  };
  const articleGrid = await load(articleEntry, authorPage, {
    stubs: {
      ...commonStubs,
      [resolve(ROOT, articleEntry)]: `${articleSource}\nexport { findArticleByRef, getAutoArticles, samePath };`,
      [resolve(ROOT, 'scripts/inspiration-data.js')]: `
        export function normalizeArticlePath(path) { return String(path || '').replace(/\\.html$/i, ''); }
        export async function getArticles() { return [
          { path: '/es-es/inspiration-guide/current', href: '/es-es/inspiration-guide/current', title: 'Current', tags: ['inspiration-guide:tags/mallorca'], categoryPath: 'inspiration-guide:categorias/destinos/islas-baleares', publicationTimestamp: 3 },
          { path: '/es-es/inspiration-guide/related', href: '/es-es/inspiration-guide/related', title: 'Related', tags: ['inspiration-guide:tags/mallorca'], categoryPath: 'inspiration-guide:categorias/destinos/islas-baleares', publicationTimestamp: 2 },
          { path: '/es-es/inspiration-guide/unrelated', href: '/es-es/inspiration-guide/unrelated', title: 'Unrelated', tags: ['inspiration-guide:tags/other'], categoryPath: 'inspiration-guide:categorias/gastronomia', publicationTimestamp: 1 }
        ]; }
      `,
    },
  });
  const blog = await load(blogEntry, authorPage, {
    stubs: { ...commonStubs, [resolve(ROOT, blogEntry)]: `${blogSource}\nexport { samePath };` },
  });
  const reference = '/content/inspiration-guide/es-es/inspiration-guide/articles/current.html';
  const indexed = { path: '/es-es/inspiration-guide/current' };
  assert.equal(articleGrid.findArticleByRef([indexed], reference), indexed);
  assert.equal(articleGrid.samePath(indexed.path, reference), true);
  assert.equal(blog.samePath(indexed.path, reference), true);
  assert.equal(blog.samePath('/en-us/inspiration-guide/current', reference), false);
  const byTag = await articleGrid.getAutoArticles('auto-tag');
  const byCategory = await articleGrid.getAutoArticles('auto-category');
  assert.deepEqual(Array.from(byTag, (article) => article.title), ['Related']);
  assert.deepEqual(Array.from(byCategory, (article) => article.title), ['Related']);
  assert.equal(byTag[0].href, '/content/inspiration-guide/es-es/inspiration-guide/articles/related.html');
});

test('Blog manual rows resolve category names for featured and latest articles without loading the article index', async () => {
  const categoryPath = '/es-es/inspiration-guide/destinos/estados-unidos';
  await Promise.all([true, false].map(async (indexedTitle) => {
    const articleRow = (index, category, categoryUrl) => `<div data-aue-model="blog-split-list-article">
      <div data-aue-prop="article_placement">${index === 1 ? 'featured' : 'latest'}</div>
      <div data-aue-prop="article_title">Article ${index}</div>
      <div data-aue-prop="article_category">${category}</div>
      <div data-aue-prop="article_categoryUrl">${categoryUrl ? `<a href="${categoryUrl}">${categoryUrl}</a>` : ''}</div>
      <div data-aue-prop="article_url"><a href="/es-es/inspiration-guide/story-${index}">Article</a></div>
      </div>`;
    const dom = new JSDOM(`<head><title>Unchanged SEO title</title></head><main>
      <div class="blog-split-list">
      ${articleRow(1, 'Estados Unidos, SEO title | Inspiration Guide', categoryPath)}
      ${articleRow(2, 'Estados Unidos, SEO title | Inspiration Guide', categoryPath)}
      ${articleRow(3, 'Custom authored category', '')}
      </div></main>`);
    const block = dom.window.document.querySelector('.blog-split-list');
    const sources = [...block.children];
    const requests = [];
    const blog = await load('blocks/blog-split-list/blog-split-list.js', 'https://www.iberostar.com/es-es/inspiration-guide/', {
      document: {
        head: dom.window.document.head,
        querySelector: dom.window.document.querySelector.bind(dom.window.document),
        createElement: dom.window.document.createElement.bind(dom.window.document),
        createTextNode: dom.window.document.createTextNode.bind(dom.window.document),
      },
      DOMParser: dom.window.DOMParser,
      fetch: async (url) => {
        requests.push(url);
        if (url === '/query-index.json') {
          return {
            ok: true,
            json: async () => ({
              data: [{
                path: categoryPath,
                pageType: 'category',
                title: 'Estados Unidos, SEO title | Inspiration Guide',
                contentTitle: indexedTitle ? 'Estados Unidos' : '',
              }],
            }),
          };
        }
        assert.equal(url, categoryPath);
        return {
          ok: true,
          text: async () => '<head><meta name="content-title" content="Estados Unidos"><meta property="og:title" content="SEO title"></head>',
        };
      },
      stubs: {
        [resolve(ROOT, 'scripts/iberostar/i18n.js')]: 'export async function getTranslation(key, fallback) { return fallback; }',
        [resolve(ROOT, 'scripts/iberostar/placeholders.js')]: 'export function getPlaceholder(key, fallback) { return fallback; }',
      },
    });
    await blog.default(block);
    assert.deepEqual(
      [...block.querySelectorAll('.blog-split-category')].map((category) => category.textContent),
      ['Estados Unidos', 'Estados Unidos', 'Custom authored category'],
    );
    assert.equal(block.querySelector('.blog-split-list-featured-column h2').textContent, 'Article 1');
    sources.forEach((source, index) => assert.equal(block.children[index], source));
    assert.equal(dom.window.document.title, 'Unchanged SEO title');
    await blog.default(block);
    assert.equal(block.querySelectorAll('.blog-split-list-rendered').length, 1);
    assert.equal(block.querySelectorAll('.blog-split-category')[0].textContent, 'Estados Unidos');
    assert.deepEqual(requests, indexedTitle ? ['/query-index.json'] : ['/query-index.json', categoryPath]);
  }));
});

test('Blog featured and list images load eagerly while author images remain lazy', async (t) => {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', {
    url: 'https://www.iberostar.com/es-es/inspiration-guide/',
  });
  t.after(() => dom.window.close());
  const { document } = dom.window;
  const entry = 'blocks/blog-split-list/blog-split-list.js';
  const source = await readFile(resolve(ROOT, entry), 'utf8');
  const blog = await load(entry, dom.window.location.href, {
    document: {
      querySelector: document.querySelector.bind(document),
      createElement: document.createElement.bind(document),
      createTextNode: document.createTextNode.bind(document),
    },
    stubs: { [resolve(ROOT, entry)]: `${source}\nexport { createFeatured, createListItem };` },
  });
  const item = {
    title: 'Article',
    href: '/es-es/inspiration-guide/article',
    image: '/article.jpg',
    authorImage: '/author.jpg',
    authorName: 'Author',
  };
  const featured = blog.createFeatured(item, 'Read', '');
  const listItem = blog.createListItem(item, 'Read');
  assert.equal(featured.querySelector('.blog-split-media img').getAttribute('loading'), 'eager');
  assert.equal(listItem.querySelector('.blog-split-item-media img').getAttribute('loading'), 'eager');
  assert.equal(featured.querySelector('.blog-split-author img').getAttribute('loading'), 'lazy');
});

test('Content references map article, category and tag paths for all configured locales', async () => {
  await Promise.all(LOCALES.map(async (locale) => {
    const links = await loadLinks(`https://www.iberostar.com/${locale}/inspiration-guide/`);
    Object.entries(TYPES).forEach(([type, segment]) => {
      const suffix = type === 'category' ? 'destinos/islas-baleares' : 'shared-slug';
      const source = `/content/inspiration-guide/${locale}/inspiration-guide/${segment}/${suffix}.html?x=1#title`;
      assert.equal(links.toPageHref(source), `/${locale}/inspiration-guide/${suffix}?x=1#title`);
    });
    assert.equal(
      links.appendPageSegment(`/content/inspiration-guide/${locale}/inspiration-guide/tag.html`, 'mallorca', { pageType: 'tag' }),
      `/${locale}/inspiration-guide/mallorca`,
    );
    assert.equal(
      links.toPageHref(`/content/inspiration-guide/${locale}/inspiration-guide/other/slug.html`),
      `/${locale}/inspiration-guide/other/slug`,
    );
  }));
});

test('Mapped taxonomy context requires a matching page type and preserves nested paths', async () => {
  await Promise.all(LOCALES.map(async (locale) => {
    const path = `/${locale}/inspiration-guide/destinos/islas-baleares`;
    const categoryDoc = {
      querySelector: (selector) => (selector === 'meta[name="page-type"]' ? { content: 'category' } : null),
    };
    const links = await loadLinks(`https://www.iberostar.com${path}`, { document: categoryDoc });
    const data = await load('scripts/inspiration-data.js', `https://www.iberostar.com${path}`, { document: categoryDoc });
    assert.equal(links.getTypedPageSuffix('category'), 'destinos/islas-baleares');
    assert.equal(data.getPageCategoryPath(), 'destinos/islas-baleares');
    assert.equal(links.getTypedPageSuffix('tag'), '');
    const untyped = await loadLinks(`https://www.iberostar.com${path}`);
    assert.equal(untyped.getTypedPageSuffix('category'), '');
    const author = await loadLinks(`${AUTHOR}/content/inspiration-guide/${locale}/inspiration-guide/tag/mallorca.html`);
    assert.equal(author.getTypedPageSuffix('tag'), 'mallorca');
  }));
});

test('Blog automatic tag filters mapped tag pages using metadata or typed URL', async () => {
  const entry = 'blocks/blog-split-list/blog-split-list.js';
  const source = await readFile(resolve(ROOT, entry), 'utf8');
  const articles = [
    { title: 'Mallorca', tags: ['inspiration-guide:tags/mallorca'] },
    { title: 'Other', tags: ['inspiration-guide:tags/other'] },
  ];
  await Promise.all(['inspiration-guide:tags/mallorca', ''].map(async (tag) => {
    const blog = await load(entry, 'https://www.iberostar.com/es-es/inspiration-guide/mallorca', {
      document: {
        querySelector: (selector) => ({
          'meta[name="page-type"]': { content: 'tag' },
          'meta[name="article-tags"]': { content: tag },
        }[selector] || null),
      },
      stubs: { [resolve(ROOT, entry)]: `${source}\nexport { filterArticles };` },
    });
    const block = {
      children: [], querySelector: () => null, querySelectorAll: () => [], getAttribute: () => null,
    };
    assert.deepEqual(Array.from(blog.filterArticles(articles, block, 'auto-tag'), (item) => item.title), ['Mallorca']);
  }));
});

test('Blog automatic sources do not feature an unrelated article when no match exists', async () => {
  const entry = 'blocks/blog-split-list/blog-split-list.js';
  const source = await readFile(resolve(ROOT, entry), 'utf8');
  const blog = await load(entry, 'https://www.iberostar.com/es-es/inspiration-guide/mallorca', {
    document: {
      querySelector: (selector) => (selector === 'meta[name="page-type"]' ? { content: 'tag' } : null),
    },
    stubs: {
      [resolve(ROOT, entry)]: `${source}\nexport { getAutoItems };`,
      [resolve(ROOT, 'scripts/inspiration-data.js')]: `
        export async function getArticles() { return [
          { path: '/es-es/inspiration-guide/other', href: '/es-es/inspiration-guide/other',
            id: 'other', title: 'Other', tags: ['inspiration-guide:tags/other'] }
        ]; }
        export function getPageCategoryPath() { return ''; }
        export function articleMatchesCategory() { return false; }
        export async function withCategoryTitles(items) { return items; }
      `,
    },
  });
  const block = {
    children: [], querySelector: () => null, querySelectorAll: () => [], getAttribute: () => null,
  };
  assert.equal((await blog.getAutoItems(block, 'auto-tag', 4)).length, 0);
});

test('Analytics groups mapped taxonomies using metadata or typed nested paths', async () => {
  const entry = 'scripts/iberostar/analytics.js';
  const source = await readFile(resolve(ROOT, entry), 'utf8');
  const cases = [
    {
      path: 'mallorca',
      type: 'tag',
      meta: 'inspiration-guide:tags/mallorca',
      pageType: 'mallorca',
      category: 'other',
    },
    {
      path: 'destinos/islas-baleares',
      type: 'category',
      meta: 'inspiration-guide:categorías/destinos/islas-baleares',
      pageType: 'destinations',
      category: 'islas-baleares',
    },
  ];
  await Promise.all(cases.flatMap((item) => [true, false].map(async (withMeta) => {
    const document = {
      title: 'Page',
      querySelector: (selector) => {
        if (selector === 'meta[name="page-type"]') return { content: item.type };
        if (withMeta && selector === `meta[name="article-${item.type === 'tag' ? 'tags' : 'category'}"]`) {
          return { content: item.meta };
        }
        return null;
      },
    };
    const analytics = await load(entry, `https://www.iberostar.com/es-es/inspiration-guide/${item.path}`, {
      document,
      stubs: { [resolve(ROOT, entry)]: `${source}\nexport { getContentGroup };` },
    });
    const group = analytics.getContentGroup();
    assert.equal(group.pageType, item.pageType);
    assert.equal(group.pageCategory, item.category);
  })));
});

test('Article grid does not mistake a mapped taxonomy landing for an article with the same slug', async () => {
  const entry = 'blocks/editorial-article-grid/editorial-article-grid.js';
  const source = await readFile(resolve(ROOT, entry), 'utf8');
  const grid = await load(entry, 'https://www.iberostar.com/es-es/inspiration-guide/mallorca', {
    document: {
      querySelector: (selector) => (selector === 'meta[name="page-type"]' ? { content: 'tag' } : null),
    },
    stubs: {
      [resolve(ROOT, entry)]: `${source}\nexport { getAutoArticles };`,
      [resolve(ROOT, 'scripts/iberostar/media.js')]: 'export function createResponsiveImage() {}',
      [resolve(ROOT, 'scripts/iberostar/tag-label.js')]: 'export function tagTitle(value) { return value; }',
      [resolve(ROOT, 'scripts/iberostar/taxonomy.js')]: 'export function taxonomyTitle() {}',
      [resolve(ROOT, 'scripts/iberostar/i18n.js')]: 'export function getTranslation() {}',
      [resolve(ROOT, 'scripts/scripts.js')]: 'export function moveInstrumentation() {}',
      [resolve(ROOT, 'scripts/inspiration-data.js')]: `
        export function normalizeArticlePath(path) { return path; }
        export async function getArticles() { return [
          { path: '/es-es/inspiration-guide/mallorca', title: 'Same slug', tags: ['inspiration-guide:tags/mallorca'] },
          { path: '/es-es/inspiration-guide/other', title: 'Other', tags: ['inspiration-guide:tags/other'] }
        ]; }
      `,
    },
  });
  const articles = await grid.getAutoArticles('auto-tag');
  assert.deepEqual(Array.from(articles, (item) => item.title), ['Same slug']);
});
