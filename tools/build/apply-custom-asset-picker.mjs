/* eslint-env node */
/*
 * Post-processes the merged component-models.json so that every `reference`
 * field uses the "AEM Asset Picker Universal Editor" extension
 * (custom-asset-namespace:custom-asset) with a single shared configUrl.
 * Block partials keep using `reference`; only the generated file changes.
 *
 * Override the config URL with ASSET_PICKER_CONFIG_URL.
 */
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

export const CUSTOM_ASSET_COMPONENT = 'custom-asset-namespace:custom-asset';
// Resolved by the extension against the author being edited: each environment keeps its own
// copy in its DAM (tools/assets-selector/asset-picker.<env>.json) with only its delivery repo.
export const DEFAULT_CONFIG_URL = '/content/dam/iberostar-com/shared-data/jsons/asset-picker.config.json';
// The picker config only allows images, so video references keep the OOTB selector.
export const DEFAULT_EXCLUDE = /video/i;

function convertField(field, options) {
  let count = 0;
  if (Array.isArray(field.fields)) {
    field.fields.forEach((child) => { count += convertField(child, options); });
  }
  if (field.component !== 'reference' || options.exclude.test(field.name || '')) return count;

  const { multi, ...rest } = field;
  const converted = {};
  Object.entries(rest).forEach(([key, value]) => {
    converted[key] = value;
    if (key === 'component') {
      converted.component = CUSTOM_ASSET_COMPONENT;
      converted.configUrl = options.configUrl;
    }
  });
  Object.keys(field).forEach((key) => delete field[key]);
  Object.assign(field, converted);
  return count + 1;
}

export function applyCustomAssetPicker(models, {
  configUrl = DEFAULT_CONFIG_URL,
  exclude = DEFAULT_EXCLUDE,
} = {}) {
  let count = 0;
  models.forEach((model) => {
    (model.fields || []).forEach((field) => {
      count += convertField(field, { configUrl, exclude });
    });
  });
  return count;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const file = fileURLToPath(new URL('../../component-models.json', import.meta.url));
  const models = JSON.parse(await readFile(file, 'utf8'));
  const count = applyCustomAssetPicker(models, {
    configUrl: process.env.ASSET_PICKER_CONFIG_URL || DEFAULT_CONFIG_URL,
  });
  await writeFile(file, `${JSON.stringify(models, null, 2)}\n`);
  // eslint-disable-next-line no-console
  console.log(`custom asset picker applied to ${count} reference field(s)`);
}
