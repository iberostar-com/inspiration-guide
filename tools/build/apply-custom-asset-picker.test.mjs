/* eslint-env node */
import assert from 'node:assert/strict';
import test from 'node:test';
// eslint-disable-next-line import/extensions
import { applyCustomAssetPicker, CUSTOM_ASSET_COMPONENT } from './apply-custom-asset-picker.mjs';

const CONFIG_URL = 'https://example.aem.page/tools/assets-selector/test.config.json';

test('converts image reference fields, including nested ones, and keeps field order', () => {
  const models = [{
    id: 'card',
    fields: [
      {
        component: 'reference', valueType: 'string', name: 'image', label: 'Image', multi: false,
      },
      { component: 'text', name: 'imageAlt' },
      { component: 'container', name: 'group', fields: [{ component: 'reference', name: 'logo' }] },
    ],
  }];

  const count = applyCustomAssetPicker(models, { configUrl: CONFIG_URL });

  assert.equal(count, 2);
  assert.deepEqual(models[0].fields[0], {
    component: CUSTOM_ASSET_COMPONENT,
    configUrl: CONFIG_URL,
    valueType: 'string',
    name: 'image',
    label: 'Image',
  });
  assert.equal(models[0].fields[1].component, 'text');
  assert.equal(models[0].fields[2].fields[0].component, CUSTOM_ASSET_COMPONENT);
});

test('keeps video references on the OOTB selector and is idempotent', () => {
  const models = [{
    id: 'video',
    fields: [
      { component: 'reference', name: 'videoDam' },
      { component: 'reference', name: 'poster' },
    ],
  }];

  assert.equal(applyCustomAssetPicker(models, { configUrl: CONFIG_URL }), 1);
  assert.equal(applyCustomAssetPicker(models, { configUrl: CONFIG_URL }), 0);
  assert.equal(models[0].fields[0].component, 'reference');
  assert.equal(models[0].fields[1].component, CUSTOM_ASSET_COMPONENT);
});
