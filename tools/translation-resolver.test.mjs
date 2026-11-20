/* eslint-env node */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createContext, SourceTextModule } from 'node:vm';
import test from 'node:test';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const FIXTURE = JSON.parse(await readFile(resolve(ROOT, 'tools/fixtures/translations-index.dev.json'), 'utf8'));
const DEV_ORIGIN = 'https://aem-grsdev.iberostar.com';

// Real DEV translation cluster `ocho-tipos-de-inteligencia`.
const ES = '/es-es/inspiration-guide/ocho-tipos-de-inteligencia';
const EN = '/en-us/inspiration-guide/article-alias/eight-types-of-intelligence';
const PT = '/pt-br/inspiration-guide/articles/ocho-tipos-de-inteligencia';
// Real DEV node published twice in es-es: alias URL and structural URL.
const ALGARVE_ALIAS = '/es-es/inspiration-guide/ruta-gastronomica-por-algarve';
const ALGARVE_STRUCTURAL = '/es-es/inspiration-guide/articles/ruta-gastronomica-por-algarve-poc';

async function loadModules() {
  const context = createContext({
    URL, console, AbortController, setTimeout, clearTimeout,
  });
  const modules = new Map();
  async function loadModule(path) {
    if (modules.has(path)) return modules.get(path);
    const module = new SourceTextModule(await readFile(path, 'utf8'), { context, identifier: path });
    modules.set(path, module);
    await module.link((specifier, parent) => (
      loadModule(resolve(dirname(parent.identifier), specifier))
    ));
    return module;
  }
  const load = async (entry) => {
    const module = await loadModule(resolve(ROOT, entry));
    if (module.status !== 'evaluated') await module.evaluate();
    return module.namespace;
  };
  return {
    identity: await load('scripts/iberostar/translation-identity.js'),
    resolver: await load('scripts/iberostar/translation-resolver.js'),
  };
}

const { identity, resolver } = await loadModules();

// Values created inside the vm context have another realm's prototypes.
const plain = (value) => JSON.parse(JSON.stringify(value));

const row = (path, {
  pageType = 'article', primaryLanguageUrl = '', canonical = `${DEV_ORIGIN}${path}`, robots = '',
} = {}) => ({
  path, pageType, primaryLanguageUrl, canonical, robots, lastModified: 1,
});

const candidate = (entry) => ({ entry, identity: identity.deriveIdentity(entry) });

function pageFor(rows, path) {
  const found = rows.find((item) => item.path === path);
  return {
    pathname: path,
    pageType: found?.pageType ?? 'article',
    primaryLanguageUrl: found?.primaryLanguageUrl ?? '',
    canonicalHref: found?.canonical ?? `${DEV_ORIGIN}${path}`,
    origin: DEV_ORIGIN,
  };
}

/**
 * Fake Helix index endpoint. Records every request and supports paging, failures and delays.
 */
function createIndexFetch(rows, options = {}) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push(url);
    const call = calls.length;
    if (options.delay) await new Promise((done) => { setTimeout(done, options.delay); });
    if (options.hang) {
      await new Promise((done, fail) => {
        init.signal.addEventListener('abort', () => fail(new Error('aborted')));
      });
    }
    const failure = options.failures?.[call];
    if (failure === 'network') throw new TypeError('Failed to fetch');
    if (failure === 'http') return { ok: false, status: 503, json: async () => ({}) };
    if (failure === 'json') return { ok: true, json: async () => { throw new SyntaxError('bad'); } };

    const params = new URL(url, 'https://x.invalid').searchParams;
    const limit = Number(params.get('limit'));
    const offset = Number(params.get('offset'));
    let data = rows.slice(offset, offset + limit);
    let total = rows.length;
    if (options.truncateAt !== undefined && offset >= options.truncateAt) data = [];
    if (options.changeTotalAfter !== undefined && call > options.changeTotalAfter) total += 1;
    if (failure === 'no-total') total = undefined;
    return {
      ok: true,
      status: 200,
      json: async () => ({
        total, offset, limit, data,
      }),
    };
  };
  return { fetchImpl, calls };
}

const newResolver = (rows, options = {}, fetchOptions = {}) => {
  const fake = createIndexFetch(rows, fetchOptions);
  return {
    ...fake,
    resolver: resolver.createTranslationResolver({ fetchImpl: fake.fetchImpl, ...options }),
  };
};

const states = (result) => plain(Object.fromEntries(
  Object.entries(result.locales).map(([locale, value]) => [locale, value.state]),
));

// ---------------------------------------------------------------------------------------------
// Phase 1: identity normalization
// ---------------------------------------------------------------------------------------------

test('Real DEV cluster: aliased, flattened and structural pages share one identity', () => {
  const keys = [ES, EN, PT].map((path) => {
    const entry = FIXTURE.data.find((item) => item.path === path);
    return plain(identity.deriveIdentity(entry));
  });
  keys.forEach((value) => assert.equal(value.key, 'article:ocho-tipos-de-inteligencia'));
  assert.deepEqual(keys.map((value) => value.source), ['path', 'primary-language-url', 'path']);
  assert.deepEqual(keys.map((value) => value.locale), ['es-es', 'en-us', 'pt-br']);
  assert.deepEqual(keys.map((value) => value.structural), [false, false, true]);
});

test('Aliased identity comes from primary-language-url, not from the alias path', () => {
  const value = identity.deriveIdentity(row('/en-us/inspiration-guide/some-public-alias', {
    primaryLanguageUrl: '/en-us/inspiration-guide/articles/node-name',
  }));
  assert.equal(value.key, 'article:node-name');
  assert.equal(value.source, 'primary-language-url');
});

test('Absolute primary-language-url, query, hash, .html, trailing slash and case are normalized', () => {
  ['https://example.com/EN-US/Inspiration-Guide/Articles/Node-Name.html?x=1#y',
    '/en-us/inspiration-guide/articles/node-name/',
    '/en-us/inspiration-guide/node-name'].forEach((primaryLanguageUrl) => {
    const value = identity.deriveIdentity(row('/en-us/inspiration-guide/alias', { primaryLanguageUrl }));
    assert.equal(value.key, 'article:node-name', primaryLanguageUrl);
  });
});

test('Flattened and structural variants of one node normalize to one identity', () => {
  const flattened = identity.deriveIdentity(row('/es-es/inspiration-guide/node'));
  const structural = identity.deriveIdentity(row('/es-es/inspiration-guide/articles/node'));
  assert.equal(flattened.key, structural.key);
  assert.equal(flattened.structural, false);
  assert.equal(structural.structural, true);
});

test('Hierarchy and page type prevent identity collisions', () => {
  const key = (path, pageType) => identity.deriveIdentity(row(path, { pageType })).key;
  assert.notEqual(key('/es-es/inspiration-guide/a/node', 'article'), key('/es-es/inspiration-guide/b/node', 'article'));
  assert.notEqual(key('/es-es/inspiration-guide/destinos', 'article'), key('/es-es/inspiration-guide/destinos', 'category'));
  assert.equal(key('/es-es/inspiration-guide/category/destinos/islas', 'category'), 'category:destinos/islas');
});

test('A lone structural-folder name is a slug, not a stripped prefix', () => {
  assert.equal(identity.deriveIdentity(row('/es-es/inspiration-guide/articles')).key, 'article:articles');
  assert.equal(identity.deriveIdentity(row('/es-es/inspiration-guide/articles/articles')).key, 'article:articles');
  assert.equal(identity.deriveIdentity(row('/es-es/inspiration-guide/tag/tag/x')).key, 'article:tag/x');
});

test('Unusable identity sources never fall back to the alias path', () => {
  const reason = (entry) => plain(identity.deriveIdentity(entry)).reason;
  assert.equal(reason(row('/es-es/inspiration-guide/x', { pageType: '' })), 'missing-page-type');
  assert.equal(reason(row('/content/inspiration-guide/es-es/inspiration-guide/articles/x')), 'invalid-path');
  assert.equal(reason(row('/xx-xx/inspiration-guide/x')), 'invalid-path');
  assert.equal(reason(row('/es-es/inspiration-guide/')), 'empty-identity');
  assert.equal(reason(row('/en-us/inspiration-guide/alias', { primaryLanguageUrl: '/content/x/y' })), 'invalid-primary-language-url');
  assert.equal(reason(row('/en-us/inspiration-guide/alias', { primaryLanguageUrl: '/es-es/inspiration-guide/articles/n' })), 'locale-mismatch');
});

test('primary-language-url values are only read, never modified', () => {
  const entry = Object.freeze(row('/en-us/inspiration-guide/alias', {
    primaryLanguageUrl: '/en-us/inspiration-guide/articles/Node-Name',
  }));
  identity.deriveIdentity(entry);
  assert.equal(entry.primaryLanguageUrl, '/en-us/inspiration-guide/articles/Node-Name');
});

test('Every real DEV article row has a derivable identity and none collide ambiguously', () => {
  const articles = FIXTURE.data.filter((item) => item.pageType === 'article');
  assert.ok(articles.length > 90);

  const groups = new Map();
  articles.forEach((entry) => {
    const derived = identity.deriveIdentity(entry);
    assert.equal(derived.ok, true, entry.path);
    const id = `${derived.locale}|${derived.key}`;
    groups.set(id, [...(groups.get(id) || []), { entry, identity: derived }]);
  });

  groups.forEach((members, id) => {
    const selection = plain(identity.selectPublicEntry(members));
    assert.equal(selection.state, 'verified', `${id}: ${selection.reason}`);
  });
});

// ---------------------------------------------------------------------------------------------
// Phase 1: public-URL selection
// ---------------------------------------------------------------------------------------------

test('Real es-es nodes published as alias and structural URL select the alias (public) URL', () => {
  const alias = FIXTURE.data.find((item) => item.path === ALGARVE_ALIAS);
  const structural = FIXTURE.data.find((item) => item.path === ALGARVE_STRUCTURAL);
  // Both are self-canonical, so canonical equality cannot tell them apart.
  assert.equal(alias.canonical, `${DEV_ORIGIN}${alias.path}`);
  assert.equal(structural.canonical, `${DEV_ORIGIN}${structural.path}`);

  const selection = identity.selectPublicEntry([candidate(structural), candidate(alias)]);
  assert.equal(selection.state, 'verified');
  assert.equal(selection.selected.entry.path, ALGARVE_ALIAS);
});

test('Public URL selection ignores canonical: misleading canonicals do not change the result', () => {
  const alias = row(ALGARVE_ALIAS, {
    primaryLanguageUrl: '/es-es/inspiration-guide/ruta-gastronomica-por-algarve-poc',
    canonical: `${DEV_ORIGIN}${ALGARVE_STRUCTURAL}`,
  });
  const structural = row(ALGARVE_STRUCTURAL, { canonical: `${DEV_ORIGIN}${ALGARVE_ALIAS}` });
  const selection = identity.selectPublicEntry([candidate(structural), candidate(alias)]);
  assert.equal(selection.selected.entry.path, ALGARVE_ALIAS);
});

test('A single structural-only entry is verified (structural-only locale)', () => {
  const ptEntry = FIXTURE.data.find((item) => item.path === PT);
  const selection = identity.selectPublicEntry([candidate(ptEntry)]);
  assert.equal(selection.state, 'verified');
  assert.equal(selection.selected.identity.structural, true);
});

test('Duplicate index records collapse; conflicting records are ambiguous', () => {
  const same = row('/es-es/inspiration-guide/node');
  const collapsed = identity.selectPublicEntry([candidate(same), candidate({ ...same })]);
  assert.equal(collapsed.state, 'verified');

  const conflicting = identity.selectPublicEntry([
    candidate(same),
    candidate(row('/es-es/inspiration-guide/node', { canonical: 'https://other.example/node' })),
  ]);
  assert.equal(plain(conflicting).reason, 'conflicting-records');
  assert.equal(conflicting.state, 'ambiguous');
});

test('Several public or several structural candidates are ambiguous', () => {
  const manyPublic = identity.selectPublicEntry([
    candidate(row('/es-es/inspiration-guide/node-a', { primaryLanguageUrl: '/es-es/inspiration-guide/node' })),
    candidate(row('/es-es/inspiration-guide/node-b', { primaryLanguageUrl: '/es-es/inspiration-guide/node' })),
  ]);
  assert.equal(plain(manyPublic).reason, 'multiple-public-candidates');

  const manyStructural = identity.selectPublicEntry([
    candidate(row('/es-es/inspiration-guide/articles/node')),
    candidate(row('/es-es/inspiration-guide/category/node')),
  ]);
  assert.equal(plain(manyStructural).reason, 'multiple-structural-candidates');
});

test('noindex entries are not eligible', () => {
  const noindexOnly = identity.selectPublicEntry([candidate(row('/es-es/inspiration-guide/n', { robots: 'noindex' }))]);
  assert.equal(noindexOnly.state, 'missing');
  assert.equal(plain(noindexOnly).reason, 'noindex-only');

  const withIndexable = identity.selectPublicEntry([
    candidate(row('/es-es/inspiration-guide/n', { robots: 'noindex, nofollow' })),
    candidate(row('/es-es/inspiration-guide/articles/n')),
  ]);
  assert.equal(withIndexable.selected.entry.path, '/es-es/inspiration-guide/articles/n');
});

// ---------------------------------------------------------------------------------------------
// Phase 2: resolver, real DEV cluster
// ---------------------------------------------------------------------------------------------

test('Real DEV cluster resolves to the real public URLs from any of its pages', async () => {
  await Promise.all([ES, EN, PT].map(async (path) => {
    const { resolver: instance } = newResolver(FIXTURE.data);
    const result = plain(await instance.resolve(pageFor(FIXTURE.data, path)));

    assert.equal(result.status, 'ready');
    assert.equal(result.identity, 'article:ocho-tipos-de-inteligencia');
    assert.deepEqual(Object.fromEntries(Object.entries(result.locales)
      .map(([locale, value]) => [locale, value.path ?? value.state])), {
      'de-de': 'missing',
      'en-gb': 'missing',
      'en-us': EN,
      'es-es': ES,
      'fr-fr': 'missing',
      'pt-br': PT,
    });
  }));
});

test('Different translated slugs resolve both ways without reconstructing slugs', async () => {
  const { resolver: instance } = newResolver(FIXTURE.data);
  const fromEs = await instance.resolve(pageFor(FIXTURE.data, ES));
  const fromEn = await instance.resolve(pageFor(FIXTURE.data, EN));
  assert.equal(fromEs.locales['en-us'].path, EN);
  assert.equal(fromEn.locales['es-es'].path, ES);
  assert.notEqual(EN.split('/').pop(), ES.split('/').pop());
});

// Synthetic: the Riviera Maya pair from the requirements is not reachable from DEV.
test('Synthetic Riviera Maya pair resolves ES to EN-US and EN-US to ES with different slugs', async () => {
  const riviera = '/inspiration-guide/articles/10-razones-para-volver-a-la-riviera-maya';
  const rows = [
    row('/es-es/inspiration-guide/10-nuevas-razones-para-volver-a-la-riviera-maya', {
      primaryLanguageUrl: `/es-es${riviera}`,
    }),
    row('/en-us/inspiration-guide/10-new-reasons-to-go-back-to-the-mayan-riviera', {
      primaryLanguageUrl: `/en-us${riviera}`,
    }),
  ];
  const [es, en] = rows.map((item) => item.path);
  const { resolver: instance } = newResolver(rows);

  const fromEs = await instance.resolve(pageFor(rows, es));
  const fromEn = await instance.resolve(pageFor(rows, en));
  assert.equal(fromEs.locales['en-us'].path, en);
  assert.equal(fromEn.locales['es-es'].path, es);
  assert.equal(fromEs.identity, 'article:10-razones-para-volver-a-la-riviera-maya');
  assert.equal(fromEs.locales['fr-fr'].state, 'missing');
});

test('Missing locales are missing only after a complete successful read', async () => {
  const { resolver: instance } = newResolver(FIXTURE.data);
  const result = await instance.resolve(pageFor(FIXTURE.data, ES));
  assert.equal(result.locales['fr-fr'].state, 'missing');
  assert.equal(plain(result.locales['fr-fr']).reason, 'no-entry');
});

test('The current page may be the structural or the alias variant of a twin node', async () => {
  await Promise.all([ALGARVE_ALIAS, ALGARVE_STRUCTURAL].map(async (path) => {
    const { resolver: instance } = newResolver(FIXTURE.data);
    const result = await instance.resolve(pageFor(FIXTURE.data, path));
    assert.equal(result.status, 'ready', path);
    assert.equal(result.locales['es-es'].state, 'verified', path);
    assert.equal(result.locales['es-es'].path, ALGARVE_ALIAS, path);
    assert.equal(result.locales['es-es'].structural, false, path);
  }));
});

test('Every real DEV article page resolves its own locale without false rejection', async () => {
  const { resolver: instance } = newResolver(FIXTURE.data);
  const articles = FIXTURE.data.filter((item) => item.pageType === 'article');
  const results = await Promise.all(articles.map(async (entry) => ({
    entry,
    result: await instance.resolve(pageFor(FIXTURE.data, entry.path)),
  })));
  results.forEach(({ entry, result }) => {
    assert.equal(result.status, 'ready', entry.path);
    assert.equal(result.locales[result.currentLocale].state, 'verified', entry.path);
  });
});

// ---------------------------------------------------------------------------------------------
// Phase 2: freshness guard
// ---------------------------------------------------------------------------------------------

test('A current page missing from the index makes every locale unknown, never missing', async () => {
  const rows = FIXTURE.data.filter((item) => item.path !== ES);
  const { resolver: instance } = newResolver(rows);
  const result = await instance.resolve(pageFor(FIXTURE.data, ES));
  assert.equal(result.status, 'ready');
  assert.ok(Object.values(states(result)).every((state) => state === 'unknown'));
  assert.equal(plain(result.locales['en-us']).reason, 'current-page-not-indexed');
});

test('A stale index entry that disagrees with the page identity is unknown', async () => {
  const { resolver: instance } = newResolver(FIXTURE.data);
  const page = pageFor(FIXTURE.data, EN);
  page.primaryLanguageUrl = '/en-us/inspiration-guide/articles/another-node';
  const result = await instance.resolve(page);
  assert.ok(Object.values(states(result)).every((state) => state === 'unknown'));
  assert.equal(plain(result.locales['es-es']).reason, 'current-page-index-mismatch');
});

// ---------------------------------------------------------------------------------------------
// Phase 2: pagination, incomplete results and failures
// ---------------------------------------------------------------------------------------------

test('Pagination reads every page and matches an unpaged read', async () => {
  const unpaged = newResolver(FIXTURE.data);
  const paged = newResolver(FIXTURE.data, { pageSize: 7 });
  const expected = states(await unpaged.resolver.resolve(pageFor(FIXTURE.data, ES)));
  const actual = states(await paged.resolver.resolve(pageFor(FIXTURE.data, ES)));

  assert.deepEqual(actual, expected);
  assert.equal(paged.calls.length, Math.ceil(FIXTURE.data.length / 7));
  assert.deepEqual(paged.calls.slice(0, 3), [
    '/translations-index.json?limit=7&offset=0',
    '/translations-index.json?limit=7&offset=7',
    '/translations-index.json?limit=7&offset=14',
  ]);
});

test('Rows found only on a late page are used (no premature missing)', async () => {
  const rows = [
    ...Array.from({ length: 20 }, (_, index) => row(`/es-es/inspiration-guide/filler-${index}`)),
    row(ES),
    row(EN, { primaryLanguageUrl: '/en-us/inspiration-guide/articles/ocho-tipos-de-inteligencia' }),
  ];
  const { resolver: instance } = newResolver(rows, { pageSize: 5 });
  const result = await instance.resolve(pageFor(rows, ES));
  assert.equal(result.locales['en-us'].state, 'verified');
});

test('An incomplete read fails with unknown locales, never missing', async () => {
  const { resolver: instance } = newResolver(FIXTURE.data, { pageSize: 7 }, { truncateAt: 14 });
  const result = await instance.resolve(pageFor(FIXTURE.data, ES));
  assert.equal(result.status, 'failed');
  assert.equal(result.error.code, 'incomplete');
  assert.ok(Object.values(states(result)).every((state) => state === 'unknown'));
});

test('An index that changes while it is read fails instead of mixing snapshots', async () => {
  const { resolver: instance } = newResolver(
    FIXTURE.data,
    { pageSize: 7 },
    { changeTotalAfter: 1 },
  );
  const result = await instance.resolve(pageFor(FIXTURE.data, ES));
  assert.equal(result.status, 'failed');
  assert.equal(result.error.code, 'unstable');
});

test('Network, HTTP, JSON and payload failures all produce unknown, not missing', async () => {
  const cases = [['network', 'network'], ['http', 'http'], ['json', 'invalid-payload'], ['no-total', 'invalid-payload']];
  await Promise.all(cases.map(async ([failure, code]) => {
    const { resolver: instance } = newResolver(FIXTURE.data, {}, { failures: { 1: failure } });
    const result = await instance.resolve(pageFor(FIXTURE.data, ES));
    assert.equal(result.status, 'failed', failure);
    assert.equal(result.error.code, code, failure);
    assert.ok(Object.values(states(result)).every((state) => state === 'unknown'), failure);
  }));
});

test('A request that never answers is aborted by the timeout and reported as a failure', async () => {
  const { resolver: instance } = newResolver(FIXTURE.data, { timeoutMs: 20 }, { hang: true });
  const result = await instance.resolve(pageFor(FIXTURE.data, ES));
  assert.equal(result.status, 'failed');
  assert.equal(result.error.code, 'network');
});

// ---------------------------------------------------------------------------------------------
// Phase 2: shared in-flight request, cache, recovery
// ---------------------------------------------------------------------------------------------

test('Concurrent consumers share one in-flight index request', async () => {
  const { resolver: instance, calls } = newResolver(FIXTURE.data, {}, { delay: 15 });
  const results = await Promise.all([ES, EN, PT, ES].map((path) => (
    instance.resolve(pageFor(FIXTURE.data, path))
  )));
  assert.equal(calls.length, 1);
  assert.ok(results.every((result) => result.status === 'ready'));
  assert.deepEqual(states(results[0]), states(results[1]));
});

test('A complete valid result is cached for later consumers', async () => {
  const { resolver: instance, calls } = newResolver(FIXTURE.data);
  await instance.resolve(pageFor(FIXTURE.data, ES));
  await instance.resolve(pageFor(FIXTURE.data, EN));
  assert.equal(calls.length, 1);
});

test('A temporary failure is not cached and the next call recovers', async () => {
  const { resolver: instance, calls } = newResolver(FIXTURE.data, {}, { failures: { 1: 'network' } });
  const failed = await instance.resolve(pageFor(FIXTURE.data, ES));
  assert.equal(failed.status, 'failed');
  assert.equal(failed.locales['en-us'].state, 'unknown');

  const recovered = await instance.resolve(pageFor(FIXTURE.data, ES));
  assert.equal(recovered.status, 'ready');
  assert.equal(recovered.locales['en-us'].state, 'verified');
  assert.equal(calls.length, 2);
});

test('Concurrent consumers share a failure, then a retry starts a new request', async () => {
  const { resolver: instance, calls } = newResolver(FIXTURE.data, {}, { failures: { 1: 'http' }, delay: 10 });
  const results = await Promise.all([ES, EN].map((path) => (
    instance.resolve(pageFor(FIXTURE.data, path))
  )));
  assert.ok(results.every((result) => result.status === 'failed'));
  assert.equal(calls.length, 1);

  const retry = await instance.resolve(pageFor(FIXTURE.data, ES), { force: true });
  assert.equal(retry.status, 'ready');
  assert.equal(calls.length, 2);
});

test('force discards a valid cache and clearCache does the same', async () => {
  const { resolver: instance, calls } = newResolver(FIXTURE.data);
  await instance.resolve(pageFor(FIXTURE.data, ES));
  await instance.resolve(pageFor(FIXTURE.data, ES), { force: true });
  assert.equal(calls.length, 2);
  instance.clearCache();
  await instance.resolve(pageFor(FIXTURE.data, ES));
  assert.equal(calls.length, 3);
});

test('A failure after a successful read does not poison the cached good result', async () => {
  const { resolver: instance, calls } = newResolver(FIXTURE.data, {}, { failures: { 2: 'network' } });
  await instance.resolve(pageFor(FIXTURE.data, ES));
  const failedRetry = await instance.resolve(pageFor(FIXTURE.data, ES), { force: true });
  assert.equal(failedRetry.status, 'failed');
  const next = await instance.resolve(pageFor(FIXTURE.data, ES));
  assert.equal(next.status, 'ready');
  assert.equal(calls.length, 3);
});

test('A large index resolves quickly from a single shared read', async () => {
  const rows = [
    ...Array.from({ length: 10000 }, (_, index) => row(`/es-es/inspiration-guide/node-${index}`)),
    ...FIXTURE.data,
  ];
  const { resolver: instance, calls } = newResolver(rows, { pageSize: 5000 });
  const started = Date.now();
  await Promise.all(Array.from({ length: 5 }, () => instance.resolve(pageFor(rows, ES))));
  assert.ok(Date.now() - started < 2000);
  assert.equal(calls.length, Math.ceil(rows.length / 5000));
});

// ---------------------------------------------------------------------------------------------
// Phase 2: synthetic edge cases
// ---------------------------------------------------------------------------------------------

test('Duplicate identical index records still verify; conflicting records are ambiguous', async () => {
  const base = [row(ES), row(EN, { primaryLanguageUrl: '/en-us/inspiration-guide/articles/ocho-tipos-de-inteligencia' })];

  const duplicated = newResolver([...base, { ...base[1] }]);
  const ok = await duplicated.resolver.resolve(pageFor(base, ES));
  assert.equal(ok.locales['en-us'].state, 'verified');

  const conflicting = newResolver([...base, { ...base[1], canonical: 'https://other.example/x' }]);
  const bad = await conflicting.resolver.resolve(pageFor(base, ES));
  assert.equal(bad.locales['en-us'].state, 'ambiguous');
  assert.equal(plain(bad.locales['en-us']).reason, 'conflicting-records');
});

test('Alias and structural twins in another locale resolve to the alias URL', async () => {
  const rows = [
    row(ES),
    row('/fr-fr/inspiration-guide/articles/ocho-tipos-de-inteligencia'),
    row('/fr-fr/inspiration-guide/huit-types-intelligence', {
      primaryLanguageUrl: '/fr-fr/inspiration-guide/articles/ocho-tipos-de-inteligencia',
    }),
  ];
  const { resolver: instance } = newResolver(rows);
  const result = await instance.resolve(pageFor(rows, ES));
  assert.equal(result.locales['fr-fr'].path, '/fr-fr/inspiration-guide/huit-types-intelligence');
});

test('Unusable article entries stop a locale from being declared missing', async () => {
  const rows = [
    row(ES),
    row('/de-de/inspiration-guide/alias', { primaryLanguageUrl: '/content/unparseable' }),
  ];
  const { resolver: instance } = newResolver(rows);
  const result = await instance.resolve(pageFor(rows, ES));
  assert.equal(result.locales['de-de'].state, 'ambiguous');
  assert.equal(plain(result.locales['de-de']).reason, 'unusable-entries-present');
  assert.equal(result.locales['fr-fr'].state, 'missing');
});

test('Entries without a page type and non-article types never join an article identity', async () => {
  const rows = [
    row(ES),
    row('/en-us/inspiration-guide/ocho-tipos-de-inteligencia', { pageType: '' }),
    row('/fr-fr/inspiration-guide/ocho-tipos-de-inteligencia', { pageType: 'category' }),
  ];
  const { resolver: instance } = newResolver(rows);
  const result = await instance.resolve(pageFor(rows, ES));
  assert.equal(result.locales['en-us'].state, 'missing');
  assert.equal(result.locales['fr-fr'].state, 'missing');
});

test('noindex-only translations are missing and indexable ones stay verified', async () => {
  const rows = [row(ES), row('/en-us/inspiration-guide/ocho-tipos-de-inteligencia', { robots: 'noindex' })];
  const { resolver: instance } = newResolver(rows);
  const result = await instance.resolve(pageFor(rows, ES));
  assert.equal(result.locales['en-us'].state, 'missing');
  assert.equal(plain(result.locales['en-us']).reason, 'noindex-only');
});

test('Structural-only locale (PT-BR) resolves as verified with its structural URL', async () => {
  const { resolver: instance } = newResolver(FIXTURE.data);
  const result = await instance.resolve(pageFor(FIXTURE.data, ES));
  assert.equal(result.locales['pt-br'].state, 'verified');
  assert.equal(result.locales['pt-br'].structural, true);
  assert.equal(result.locales['pt-br'].path, PT);
});

test('Non-article pages and Author paths are unsupported and trigger no request', async () => {
  const { resolver: instance, calls } = newResolver(FIXTURE.data);
  const category = await instance.resolve({
    pathname: '/es-es/inspiration-guide/destinos', pageType: 'category', origin: DEV_ORIGIN,
  });
  const author = await instance.resolve({
    pathname: '/content/inspiration-guide/es-es/inspiration-guide/articles/x.html',
    pageType: 'article',
    origin: 'https://author-p1-e1.adobeaemcloud.com',
  });
  assert.equal(category.status, 'unsupported');
  assert.equal(author.status, 'unsupported');
  assert.equal(calls.length, 0);
});

test('Author paths in the index are ignored and never exposed as public URLs', async () => {
  const rows = [
    ...FIXTURE.data,
    row('/content/inspiration-guide/en-us/inspiration-guide/articles/ocho-tipos-de-inteligencia.html'),
  ];
  const { resolver: instance } = newResolver(rows);
  const result = await instance.resolve(pageFor(rows, ES));
  assert.equal(result.locales['en-us'].path, EN);
  assert.ok(!JSON.stringify(plain(result)).includes('/content/'));
});

// ---------------------------------------------------------------------------------------------
// Phase 2: absolute URLs per environment, canonical handling
// ---------------------------------------------------------------------------------------------

function rowsForHost(origin) {
  return FIXTURE.data.map((item) => ({
    ...item,
    canonical: item.canonical.replace(DEV_ORIGIN, origin),
  }));
}

test('Absolute URLs follow the environment origin (DEV, preproduction, production)', async () => {
  await Promise.all([
    DEV_ORIGIN, 'https://aem-grspre.iberostar.com', 'https://www.iberostar.com',
  ].map(async (origin) => {
    const rows = rowsForHost(origin);
    const { resolver: instance } = newResolver(rows);
    const result = await instance.resolve(pageFor(rows, ES));
    assert.equal(result.locales['en-us'].url, `${origin}${EN}`, origin);
    assert.equal(result.locales['es-es'].url, `${origin}${ES}`, origin);
    assert.equal(result.locales['pt-br'].url, `${origin}${PT}`, origin);
    assert.equal(result.locales['en-us'].warning, '', origin);
  }));
});

test('A canonical on another host falls back to the page origin plus the indexed path', async () => {
  const rows = rowsForHost('https://other-env.example');
  const { resolver: instance } = newResolver(rows);
  const page = { ...pageFor(rows, ES), canonicalHref: `${DEV_ORIGIN}${ES}` };
  const result = await instance.resolve(page);
  assert.equal(result.locales['en-us'].url, `${DEV_ORIGIN}${EN}`);
  assert.equal(result.locales['en-us'].warning, 'canonical-origin-mismatch');
  assert.ok(result.warnings.some((item) => item.warning === 'canonical-origin-mismatch'));
});

test('A canonical that differs from its path is reported but the entry is kept', async () => {
  const rows = FIXTURE.data.map((item) => (item.path === EN
    ? { ...item, canonical: `${DEV_ORIGIN}/en-us/inspiration-guide/other` }
    : item));
  const { resolver: instance } = newResolver(rows);
  const result = await instance.resolve(pageFor(rows, ES));
  assert.equal(result.locales['en-us'].state, 'verified');
  assert.equal(result.locales['en-us'].path, EN);
  assert.equal(result.locales['en-us'].url, `${DEV_ORIGIN}/en-us/inspiration-guide/other`);
  assert.equal(result.locales['en-us'].warning, 'canonical-differs-from-path');
});

test('Missing canonicals and unusable origins are reported, not guessed', async () => {
  const noCanonical = FIXTURE.data.map((item) => ({ ...item, canonical: '' }));
  const first = newResolver(noCanonical);
  const result = await first.resolver.resolve(pageFor(noCanonical, ES));
  assert.equal(result.locales['en-us'].url, `${DEV_ORIGIN}${EN}`);
  assert.equal(result.locales['en-us'].warning, 'canonical-missing');

  const second = newResolver(FIXTURE.data);
  const noOrigin = await second.resolver.resolve({
    ...pageFor(FIXTURE.data, ES), canonicalHref: '', origin: '',
  });
  assert.equal(noOrigin.locales['en-us'].url, '');
  assert.equal(noOrigin.locales['en-us'].warning, 'invalid-origin');
  assert.equal(noOrigin.locales['en-us'].path, EN);
});

test('toAbsoluteUrl uses the canonical only on the page origin', () => {
  const entry = { path: EN, canonical: `${DEV_ORIGIN}${EN}` };
  assert.deepEqual(plain(identity.toAbsoluteUrl(entry, 'https://www.iberostar.com')), {
    url: `https://www.iberostar.com${EN}`, warning: 'canonical-origin-mismatch',
  });
  assert.deepEqual(plain(identity.toAbsoluteUrl(entry, DEV_ORIGIN)), {
    url: `${DEV_ORIGIN}${EN}`, warning: '',
  });
});

test('readCurrentPage reads page metadata without modifying it', () => {
  const metas = { 'page-type': 'article', 'primary-language-url': ' /en-us/inspiration-guide/articles/x ' };
  const doc = {
    querySelector: (selector) => {
      const name = selector.match(/meta\[name="([^"]+)"\]/)?.[1];
      if (name) return metas[name] ? { getAttribute: () => metas[name] } : null;
      return { getAttribute: () => `${DEV_ORIGIN}${EN}` };
    },
  };
  const page = plain(resolver.readCurrentPage(doc, { pathname: EN, origin: DEV_ORIGIN }));
  assert.deepEqual(page, {
    pathname: EN,
    pageType: 'article',
    primaryLanguageUrl: '/en-us/inspiration-guide/articles/x',
    canonicalHref: `${DEV_ORIGIN}${EN}`,
    origin: DEV_ORIGIN,
  });
});
