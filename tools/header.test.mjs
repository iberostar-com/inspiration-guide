/* eslint-env node */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createContext, SourceTextModule } from 'node:vm';
import test from 'node:test';
// eslint-disable-next-line import/no-extraneous-dependencies
import { JSDOM } from 'jsdom';

const source = await readFile(new URL('../blocks/header/header.js', import.meta.url), 'utf8');

async function decorateHeader(t, logos, inHeader = true) {
  const headerAttr = inHeader ? 'data-block-name="header"' : '';
  const dom = new JSDOM(`<!doctype html><body><div id="header" ${headerAttr} data-aue-resource="page"></div></body>`, {
    url: 'https://example.com/',
  });
  t.after(() => dom.window.close());
  const { window } = dom;
  const { document } = window;
  window.matchMedia = () => ({ matches: false, addEventListener() {} });
  const fragment = document.createElement('main');
  fragment.innerHTML = `<div class="header-brand" data-aue-resource="brand">${logos}</div>`;
  const context = createContext({ window, document, fragment });
  const module = new SourceTextModule(source, { context });
  await module.link((specifier) => new SourceTextModule(
    specifier.endsWith('fragments.js')
      ? 'export const resolveFragmentPath = () => "/nav";'
      : 'export const loadFragment = async () => fragment;',
    { context },
  ));
  await module.evaluate();
  const block = document.querySelector('#header');
  await module.namespace.default(block);
  return { block, fragment };
}

test('header logos load eagerly without changing authored images', async (t) => {
  const { block, fragment } = await decorateHeader(t, `
    <span class="header-brand-logo--mobile"><picture><img loading="lazy" src="/mobile.png" data-aue-prop="logo"></picture></span>
    <span class="header-brand-logo--desktop"><img loading="lazy" src="/desktop.png" data-aue-prop="logoDesktop"></span>
    <img loading="lazy" src="/unrelated.png">
  `);
  const images = [...block.querySelectorAll('.nav-logo img')];
  assert.equal(images.length, 2);
  assert.deepEqual(images.map((image) => image.getAttribute('loading')), ['eager', 'eager']);
  assert.deepEqual(images.map((image) => image.getAttribute('src')), ['/mobile.png', '/desktop.png']);
  assert.ok(images.every((image) => !image.hasAttribute('data-aue-prop')));
  assert.ok([...fragment.querySelectorAll('img')].every((image) => image.getAttribute('loading') === 'lazy'));
  assert.equal(fragment.querySelector('[data-aue-prop="logo"]').getAttribute('src'), '/mobile.png');
});

test('a single authored logo is eager in header', async (t) => {
  const { block } = await decorateHeader(t, '<img loading="lazy" src="/logo.png">', true);
  const images = [...block.querySelectorAll('img')];
  assert.ok(images.length > 0, 'Header should have images');
  const eagerImages = images.filter((image) => image.getAttribute('loading') === 'eager');
  assert.ok(eagerImages.length > 0, `Found ${images.length} images, ${eagerImages.length} eager: ${images.map((i) => i.getAttribute('loading')).join(', ')}`);
});
