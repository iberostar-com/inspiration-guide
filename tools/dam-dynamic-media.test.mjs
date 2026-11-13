/* eslint-env node */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createContext, SourceTextModule } from 'node:vm';
import test from 'node:test';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const AUTHOR = 'https://author-p179213-e1898042.adobeaemcloud.com';
const LIVE = 'https://main--inspiration-guide--iberostar-com.aem.live';
const DELIVERY = 'https://delivery-p179213-e1898042.adobeaemcloud.com';
const UUID = '0a1b2c3d-4e5f-6789-abcd-ef0123456789';
const PATHS = [
  '/content/dam/iberostar/inspiration-guide/playa.jpg',
  '/content/dam/iberostar/inspiration-guide/Atardeceres del Mundo/ñandú-01.PNG',
  '/content/dam/a.webp',
];

async function load(href, { fetch } = {}) {
  const context = createContext({
    URL,
    URLSearchParams,
    TextEncoder,
    console,
    window: { location: new URL(href) },
    document: { querySelector: () => null },
    fetch,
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
  const module = await loadModule(resolve(ROOT, 'scripts/iberostar/dam-dynamic-media.js'));
  await module.evaluate();
  return module.namespace;
}

function jsonResponse(body, ok = true) {
  return Promise.resolve({ ok, json: () => Promise.resolve(body) });
}

test('Normalizes DAM references and ignores non raster assets', async () => {
  const dm = await load(LIVE);
  assert.equal(
    dm.getDamAssetPath('https://publish-p1-e2.adobeaemcloud.com/content/dam/x/Foto%20A.jpg/jcr:content/renditions/original?w=1'),
    '/content/dam/x/Foto A.jpg',
  );
  assert.equal(dm.getDamAssetPath('/content/dam/x/logo.svg'), '');
  assert.equal(dm.getDamAssetPath('/content/inspiration-guide/page.jpg'), '');
});

test('Builds delivery URLs like the migration scripts', async () => {
  const dm = await load(LIVE);
  assert.equal(
    dm.buildDeliveryUrl(DELIVERY, UUID, PATHS[1], 'avif'),
    `${DELIVERY}/adobe/assets/urn:aaid:aem:${UUID}/as/%C3%B1and%C3%BA-01.avif`,
  );
});

test('Author resolves live through jcr:uuid and dam:status', async () => {
  const calls = [];
  const dm = await load(`${AUTHOR}/content/inspiration-guide/es-es.html`, {
    fetch: (url) => {
      calls.push(url);
      if (url.endsWith('/jcr:content/metadata.json')) return jsonResponse({ 'dam:status': 'approved' });
      return jsonResponse({ 'jcr:uuid': UUID });
    },
  });
  const url = await dm.resolveDynamicMediaUrl(PATHS[0]);
  assert.equal(url, `${DELIVERY}/adobe/assets/urn:aaid:aem:${UUID}/as/playa.avif`);
  assert.equal(calls[0], `${PATHS[0]}.json`);
  assert.equal(dm.getResolvedDynamicMediaUrl(PATHS[0]), url);
});

test('Author keeps the DAM image when the asset is not approved', async () => {
  const dm = await load(`${AUTHOR}/content/inspiration-guide/es-es.html`, {
    fetch: (url) => jsonResponse(url.endsWith('metadata.json') ? { 'dam:status': 'rejected' } : { 'jcr:uuid': UUID }),
  });
  assert.equal(await dm.resolveDynamicMediaUrl(PATHS[0]), '');
});

test('Preview/live never call publish and keep the DAM image', async () => {
  const dm = await load(`${LIVE}/es-es/inspiration-guide/`, {
    fetch: () => assert.fail('should not fetch'),
  });
  assert.equal(dm.getDamResolverConfig().enabled, false);
  assert.equal(await dm.resolveDynamicMediaUrl(PATHS[0]), '');
});
