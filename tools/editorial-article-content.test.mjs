/* eslint-env node */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createContext, SourceTextModule } from 'node:vm';
import test from 'node:test';
// eslint-disable-next-line import/no-extraneous-dependencies
import { JSDOM } from 'jsdom';

async function setup(markup) {
  const dom = new JSDOM(`<main><div class="editorial-article-content">${markup}</div></main>`);
  const { document } = dom.window;
  const source = await readFile(new URL('../blocks/editorial-article-content/editorial-article-content.js', import.meta.url), 'utf8');
  const module = new SourceTextModule(source, { context: createContext({ document }) });
  await module.link(() => {});
  await module.evaluate();
  return {
    block: document.querySelector('.editorial-article-content'),
    decorate: module.namespace.default,
  };
}

test('Public rich text remains a single visible copy with original nodes and IDs', async () => {
  const { block, decorate } = await setup('<div><div><h2 id="heading">Heading</h2><p>Article text</p><ul><li>Item</li></ul></div></div>');
  const originalNodes = [...block.querySelectorAll('*')];
  decorate(block);
  assert.equal(block.querySelectorAll('#heading').length, 1);
  assert.equal(block.querySelectorAll('p').length, 1);
  assert.equal(block.textContent, 'HeadingArticle textItem');
  originalNodes.forEach((node) => assert.ok(block.contains(node)));
  assert.equal(block.querySelector('[aria-hidden], [hidden], .editorial-article-content-source'), null);
});

test('Universal Editor rich text keeps its original editable nodes and attributes', async () => {
  const { block, decorate } = await setup('<div data-aue-resource="urn:aemconnection:/article"><div><div data-aue-prop="text" data-aue-type="richtext"><p data-aue-label="Text">Editable text</p></div></div></div>');
  const editable = block.querySelector('[data-aue-prop="text"]');
  const paragraph = editable.firstElementChild;
  decorate(block);
  assert.equal(block.querySelectorAll('[data-aue-prop="text"]').length, 1);
  assert.equal(block.querySelector('[data-aue-prop="text"]'), editable);
  assert.equal(editable.firstElementChild, paragraph);
  assert.equal(editable.dataset.aueType, 'richtext');
  assert.equal(paragraph.dataset.aueLabel, 'Text');
  assert.equal(editable.closest('[aria-hidden]'), null);
});

test('Repeated decoration preserves content and wraps each table only once', async () => {
  const { block, decorate } = await setup('<div><div><h2>Table heading</h2><table data-aue-label="Table"><tbody><tr><td>Cell</td></tr></tbody></table></div></div>');
  const table = block.querySelector('table');
  decorate(block);
  const decorated = block.innerHTML;
  decorate(block);
  assert.equal(block.innerHTML, decorated);
  assert.equal(block.querySelectorAll('table').length, 1);
  assert.equal(block.querySelectorAll('.editorial-article-content-table-scroll').length, 1);
  assert.equal(table.parentElement.className, 'editorial-article-content-table-scroll');
  assert.equal(table.dataset.aueLabel, 'Table');
  assert.equal(block.querySelector('h2').parentElement, table.parentElement.parentElement);
});

test('Plain text, multiple rows and empty content do not produce duplicate nodes', async () => {
  const { block, decorate } = await setup('<div><div>Plain text</div></div><div><div><p>Second row</p></div></div><div><div></div></div>');
  decorate(block);
  decorate(block);
  assert.equal(block.querySelectorAll('p').length, 2);
  assert.equal(block.textContent, 'Plain textSecond row');
  const empty = await setup('');
  empty.decorate(empty.block);
  assert.equal(empty.block.children.length, 0);
});
