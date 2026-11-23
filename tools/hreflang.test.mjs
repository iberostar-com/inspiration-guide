/* eslint-env node */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createContext, SourceTextModule } from 'node:vm';
import test from 'node:test';
// eslint-disable-next-line import/no-extraneous-dependencies
import { JSDOM } from 'jsdom';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const FIXTURE = JSON.parse(await readFile(resolve(ROOT, 'tools/fixtures/translations-index.dev.json'), 'utf8'));
const ORIGIN = 'https://aem-grsdev.iberostar.com';
const ES = '/es-es/inspiration-guide/ocho-tipos-de-inteligencia';
const EN = '/en-us/inspiration-guide/article-alias/eight-types-of-intelligence';
const PT = '/pt-br/inspiration-guide/articles/ocho-tipos-de-inteligencia';
const CLUSTER = [ES, EN, PT].map((path) => FIXTURE.data.find((entry) => entry.path === path));
const TAGS = ['es-ES', 'en-US', 'pt-BR'];
const expected = (origin = ORIGIN) => ({
  ...Object.fromEntries(CLUSTER.map((entry, index) => [TAGS[index], origin + entry.path])),
  'x-default': origin + EN,
});
const response = (rows) => ({
  ok: true, json: async () => ({ total: rows.length, offset: 0, data: rows }),
});

async function setup(t, {
  rows = CLUSTER, path = ES, origin = ORIGIN, pageType = 'article', fetchIndex,
} = {}) {
  const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', {
    url: `https://preview.example${path}`,
  });
  t.after(() => dom.window.close());
  const { window } = dom;
  const { document } = window;
  const warnings = [];
  const calls = [];
  const meta = (name, value) => {
    let node = document.querySelector(`meta[name="${name}"]`);
    if (!node) {
      node = document.createElement('meta');
      node.name = name;
      document.head.append(node);
    }
    node.content = value;
  };
  const setPage = (pathname, type = pageType) => {
    dom.reconfigure({ url: `https://preview.example${pathname}` });
    const entry = rows.find((row) => row.path === pathname);
    meta('page-type', type);
    meta('primary-language-url', entry?.primaryLanguageUrl || '');
    meta('robots', entry?.robots || '');
    let canonical = document.querySelector('link[rel="canonical"]');
    if (!canonical) {
      canonical = document.createElement('link');
      canonical.rel = 'canonical';
      document.head.append(canonical);
    }
    canonical.href = entry?.canonical || origin + pathname;
  };
  setPage(path);
  const context = createContext({
    window,
    document,
    URL,
    AbortController,
    setTimeout,
    clearTimeout,
    console: { ...console, warn: (...args) => warnings.push(args) },
    fetch: async (url) => {
      calls.push(url);
      if (fetchIndex) return fetchIndex(url, calls.length);
      return response(rows);
    },
  });
  const modules = new Map();
  async function load(pathname) {
    if (modules.has(pathname)) return modules.get(pathname);
    const module = new SourceTextModule(await readFile(pathname, 'utf8'), {
      context, identifier: pathname,
    });
    modules.set(pathname, module);
    await module.link((specifier, parent) => load(resolve(dirname(parent.identifier), specifier)));
    return module;
  }
  const module = await load(resolve(ROOT, 'scripts/iberostar/hreflang.js'));
  await module.evaluate();
  const resolver = modules.get(resolve(ROOT, 'scripts/iberostar/translation-resolver.js')).namespace;
  const alternates = () => [...document.head.querySelectorAll('link[rel="alternate"][hreflang]')];
  const urls = () => Object.fromEntries(alternates().map((node) => [node.hreflang, node.href]));
  const seed = () => {
    document.head.insertAdjacentHTML('beforeend', `
      <link rel="alternate" hreflang="es-ES" href="${ORIGIN}${ES}">
      <link rel="alternate" hreflang="es" href="${ORIGIN}/es-es/inspiration-guide">
      <link rel="alternate" hreflang="es-ES" href="${ORIGIN}${ES}">
      <link rel="alternate" hreflang="it-IT" href="https://untrusted.example/article">
      <link rel="alternate" hreflang="x-default" href="${ORIGIN}/en-us/inspiration-guide">
      <link rel="alternate" type="application/rss+xml" href="/feed.xml">`);
  };
  return {
    document,
    calls,
    warnings,
    meta,
    setPage,
    urls,
    seed,
    alternates,
    decorate: module.namespace.default,
    resolvePage: () => resolver.resolveArticleTranslations(
      resolver.readCurrentPage(document, window.location),
    ),
  };
}

test('DEV aliases: reciprocal, self-canonical cluster; repeated calls deduplicate and preserve RSS', async (t) => {
  const h = await setup(t, { rows: FIXTURE.data });
  h.seed();
  const canonical = h.document.querySelector('link[rel="canonical"]');
  const rss = h.document.querySelector('link[type="application/rss+xml"]');
  await Promise.all([h.decorate(), h.decorate(), h.resolvePage()]);
  assert.deepEqual(h.urls(), expected());
  assert.equal(h.alternates().length, 4);
  assert.equal(h.calls.length, 1, 'SEO and navigation share the same in-flight index read');
  assert.match(h.calls[0], /^\/translations-index.json\?limit=500&offset=0$/);
  assert.equal(h.document.querySelector('link[type="application/rss+xml"]'), rss);
  assert.equal(h.document.querySelector('link[rel="canonical"]'), canonical);
  await h.decorate();
  assert.equal(h.alternates().length, 4);
  assert.equal(h.calls.length, 1);
  await [ES, EN, PT].reduce(async (previous, path, index) => {
    await previous;
    h.setPage(path);
    await h.decorate();
    assert.deepEqual(h.urls(), expected());
    assert.equal(h.urls()[TAGS[index]], canonical.href);
  }, Promise.resolve());
});

test('All six supported regional tags are emitted, without language-only duplicates', async (t) => {
  const extra = ['de-de', 'en-gb', 'fr-fr'].map((locale) => ({
    ...CLUSTER[0],
    path: `/${locale}/inspiration-guide/ocho-tipos-de-inteligencia`,
    canonical: `${ORIGIN}/${locale}/inspiration-guide/ocho-tipos-de-inteligencia`,
  }));
  const h = await setup(t, { rows: [...CLUSTER, ...extra] });
  await h.decorate();
  assert.deepEqual(Object.keys(h.urls()).sort(), [
    'de-DE', 'en-GB', 'en-US', 'es-ES', 'fr-FR', 'pt-BR', 'x-default',
  ]);
});

test('Current DEV PT-BR alias wins over its coexisting structural entry in every locale', async (t) => {
  const alias = '/pt-br/inspiration-guide/oito-tipos-de-inteligencia';
  const rows = [...CLUSTER, {
    ...CLUSTER[2],
    path: alias,
    primaryLanguageUrl: '/pt-br/inspiration-guide/ocho-tipos-de-inteligencia',
    canonical: ORIGIN + alias,
  }];
  const h = await setup(t, { rows });
  await [ES, EN, alias].reduce(async (previous, path) => {
    await previous;
    h.setPage(path);
    await h.decorate();
    assert.deepEqual(h.urls(), { ...expected(), 'pt-BR': ORIGIN + alias });
  }, Promise.resolve());
  assert.equal(h.calls.length, 1);
});

test('Canonical different from indexed path is retained for SEO, warned, and not used for navigation', async (t) => {
  const canonical = `${ORIGIN}/es-es/inspiration-guide/alias-canonico`;
  const h = await setup(t, {
    rows: CLUSTER.map((entry) => (entry.path === ES ? { ...entry, canonical } : entry)),
  });
  await h.decorate();
  assert.equal(h.urls()['es-ES'], canonical);
  assert.equal(h.document.querySelector('link[rel="canonical"]').href, canonical);
  assert.ok(h.warnings.some((args) => args[1]?.warning === 'canonical-differs-from-path'));
  assert.equal((await h.resolvePage()).locales['es-es'].path, ES);
});

['https://aem-grspre.iberostar.com', 'https://www.iberostar.com', 'https://qa.example'].forEach((origin) => {
  test(`Environment ${origin}: foreign DEV canonical cannot leak into hreflang`, async (t) => {
    const rows = CLUSTER.map((entry) => (
      entry.path === ES ? { ...entry, canonical: origin + entry.path } : entry
    ));
    const h = await setup(t, { rows, origin });
    await h.decorate();
    assert.deepEqual(h.urls(), expected(origin));
    assert.ok(Object.values(h.urls()).every((url) => new URL(url).origin === origin));
    assert.ok(h.warnings.some((args) => args[1]?.warning === 'canonical-origin-mismatch'));
  });
});

['missing', 'ambiguous', 'noindex'].forEach((state) => {
  test(`EN-US ${state}: no alternate or invented x-default`, async (t) => {
    let rows = CLUSTER;
    if (state === 'missing') rows = rows.filter((entry) => entry.path !== EN);
    if (state === 'ambiguous') {
      rows = [...rows, {
        ...CLUSTER[1],
        path: '/en-us/inspiration-guide/another-alias',
        canonical: `${ORIGIN}/en-us/inspiration-guide/another-alias`,
      }];
    }
    if (state === 'noindex') {
      rows = rows.map((entry) => (entry.path === EN ? { ...entry, robots: 'noindex, follow' } : entry));
    }
    const h = await setup(t, { rows });
    h.seed();
    await h.decorate();
    assert.deepEqual(h.urls(), { 'es-ES': ORIGIN + ES, 'pt-BR': ORIGIN + PT });
    const result = await h.resolvePage();
    if (state === 'noindex') {
      assert.equal(result.locales['en-us'].state, 'verified');
      assert.equal(result.locales['en-us'].path, EN, 'Published noindex article stays navigable');
      assert.equal(result.locales['en-us'].seoEligible, false);
      h.setPage(EN);
      await h.decorate();
      assert.deepEqual(h.urls(), { 'es-ES': ORIGIN + ES, 'pt-BR': ORIGIN + PT });
    } else assert.equal(result.locales['en-us'].state, state);
  });
});

['network', 'incomplete', 'stale', 'identity-mismatch'].forEach((failure) => {
  test(`${failure}: existing head is untouched, retry recovers without speculative tags`, async (t) => {
    const h = await setup(t, {
      fetchIndex: (url, count) => {
        if (count > 1) return response(CLUSTER);
        if (failure === 'network') throw new TypeError('Failed to fetch');
        if (failure === 'stale') return response(CLUSTER.filter((entry) => entry.path !== ES));
        if (failure === 'identity-mismatch') {
          return response(CLUSTER.map((entry) => (entry.path === ES ? {
            ...entry, primaryLanguageUrl: '/es-es/inspiration-guide/articles/other-node',
          } : entry)));
        }
        return { ok: true, json: async () => ({ total: 4, offset: 99, data: CLUSTER }) };
      },
    });
    h.seed();
    const before = h.document.head.innerHTML;
    await h.decorate();
    assert.equal(h.document.head.innerHTML, before);
    assert.ok(h.warnings.length);
    await h.decorate({ force: true });
    assert.deepEqual(h.urls(), expected());
    assert.equal(h.calls.length, 2);
  });
});

test('Failed refresh preserves the verified set; a later refresh replaces it', async (t) => {
  const h = await setup(t, {
    fetchIndex: (url, count) => {
      if (count === 2) return { ok: false, status: 503 };
      return response(count > 2 ? CLUSTER.filter((entry) => entry.path !== EN) : CLUSTER);
    },
  });
  await h.decorate();
  const before = h.document.head.innerHTML;
  await h.decorate({ force: true });
  assert.equal(h.document.head.innerHTML, before);
  await h.decorate({ force: true });
  assert.deepEqual(h.urls(), { 'es-ES': ORIGIN + ES, 'pt-BR': ORIGIN + PT });
  assert.equal(h.calls.length, 3);
});

test('Unknown data on an empty head adds nothing', async (t) => {
  const h = await setup(t, {
    fetchIndex: () => response(CLUSTER.filter((entry) => entry.path !== ES)),
  });
  await h.decorate();
  assert.equal(h.alternates().length, 0);
});

test('Nonblocking initialization: obsolete lookup cannot update a changed page', async (t) => {
  let fulfill;
  const pending = new Promise((done) => { fulfill = done; });
  const h = await setup(t, { fetchIndex: () => pending });
  const first = h.decorate();
  const second = h.decorate();
  assert.equal(h.alternates().length, 0, 'No speculative links while loading');
  assert.equal(h.calls.length, 1);
  h.meta('primary-language-url', '/es-es/inspiration-guide/articles/changed');
  fulfill(response(CLUSTER));
  await Promise.all([first, second]);
  assert.equal(h.alternates().length, 0, 'Captured metadata no longer describes the page');
  h.setPage(ES);
  await h.decorate();
  assert.deepEqual(h.urls(), expected());
});

test('Latest initialization wins across article navigation during an in-flight lookup', async (t) => {
  let fulfill;
  const pending = new Promise((done) => { fulfill = done; });
  const h = await setup(t, { fetchIndex: () => pending });
  const first = h.decorate();
  h.setPage(EN);
  const second = h.decorate();
  fulfill(response(CLUSTER));
  await Promise.all([first, second]);
  assert.equal(h.calls.length, 1);
  assert.deepEqual(h.urls(), expected());
});

test('A stale current canonical is not overwritten or allowed to contradict self-reference', async (t) => {
  const h = await setup(t);
  h.seed();
  h.document.querySelector('link[rel="canonical"]').href = `${ORIGIN}/es-es/inspiration-guide/new-alias`;
  const before = h.document.head.innerHTML;
  await h.decorate();
  assert.equal(h.document.head.innerHTML, before);
  assert.ok(h.warnings.some((args) => args[0].includes('Current canonical disagrees')));
});

[
  `${ORIGIN}/en-us/inspiration-guide`,
  `${ORIGIN}/es-es/inspiration-guide/wrong-locale`,
  `${ORIGIN}/en-us/inspiration-guide/article#fragment`,
  `https://user@aem-grsdev.iberostar.com${EN}`,
].forEach((canonical) => {
  test(`Contradictory article SEO URL is excluded: ${canonical}`, async (t) => {
    const h = await setup(t, {
      rows: CLUSTER.map((entry) => (entry.path === EN ? { ...entry, canonical } : entry)),
    });
    await h.decorate();
    assert.equal(h.urls()['en-US'], undefined);
    assert.equal(h.urls()['x-default'], undefined);
    assert.ok(h.warnings.some((args) => args[0].includes('Invalid article SEO URL')));
    assert.equal((await h.resolvePage()).locales['en-us'].state, 'verified');
  });
});

['home', 'category', 'tag'].forEach((pageType) => {
  test(`Non-article ${pageType}: legacy tags and x-default policy remain unchanged`, async (t) => {
    const path = '/es-es/inspiration-guide';
    const rows = [{ path }, { path: '/en-us/inspiration-guide' }];
    const h = await setup(t, {
      path,
      pageType,
      rows,
      fetchIndex: (url) => {
        assert.equal(url, '/query-index.json');
        return { ok: true, json: async () => ({ data: rows }) };
      },
    });
    await h.decorate();
    assert.deepEqual(h.urls(), {
      en: `${ORIGIN}/en-us/inspiration-guide`,
      es: ORIGIN + path,
      'x-default': `${ORIGIN}/en-us/inspiration-guide`,
    });
    await h.decorate();
    assert.equal(h.calls.length, 1);
  });
});

test('Non-article authored hreflang is preserved without an index request', async (t) => {
  const h = await setup(t, { pageType: 'home' });
  h.seed();
  const before = h.document.head.innerHTML;
  await h.decorate();
  assert.equal(h.document.head.innerHTML, before);
  assert.equal(h.calls.length, 0);
});
