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
const LOCALES = ['de-de', 'en-gb', 'en-us', 'es-es', 'fr-fr', 'pt-br'];
const ORIGIN = 'https://develop--inspiration-guide-dev--iberostar-com.aem.page';
const ES = '/es-es/inspiration-guide/ocho-tipos-de-inteligencia';
const EN = '/en-us/inspiration-guide/article-alias/eight-types-of-intelligence';
const FIXTURE = JSON.parse(await readFile(resolve(ROOT, 'tools/fixtures/translations-index.dev.json'), 'utf8'));
const COPIES = Object.fromEntries(await Promise.all(LOCALES.map(async (locale) => [
  locale, JSON.parse(await readFile(resolve(ROOT, locale, 'placeholders.json'), 'utf8')),
])));
const copy = (locale, key) => COPIES[locale].data.find((row) => row.Key === key)?.Text;
const flush = async () => {
  await new Promise((done) => { setImmediate(done); });
  await new Promise((done) => { setImmediate(done); });
};

function deferred() {
  let fulfill;
  const promise = new Promise((done) => { fulfill = done; });
  return { promise, fulfill };
}

async function setup(t, {
  pathname = ES, pageType = 'article', rows = FIXTURE.data, currency = true,
  indexResponse, alternates = [],
} = {}) {
  const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', {
    url: `${ORIGIN}${pathname}`,
  });
  t.after(() => dom.window.close());
  const { window } = dom;
  const { document } = window;
  const meta = document.createElement('meta');
  meta.name = 'page-type';
  meta.content = pageType;
  document.head.append(meta);
  const entry = rows.find((row) => row.path === pathname);
  if (entry?.primaryLanguageUrl) {
    const primary = document.createElement('meta');
    primary.name = 'primary-language-url';
    primary.content = entry.primaryLanguageUrl;
    document.head.append(primary);
  }
  const canonical = document.createElement('link');
  canonical.rel = 'canonical';
  canonical.href = entry?.canonical || `${ORIGIN}${pathname}`;
  document.head.append(canonical);
  const calls = [];
  const warnings = [];
  const analytics = [];
  window.utag = { link: (data) => analytics.push(data) };
  const context = createContext({
    window,
    document,
    URL,
    URLSearchParams,
    AbortController,
    setTimeout,
    clearTimeout,
    Element: window.Element,
    CustomEvent: window.CustomEvent,
    console: { ...console, warn: (...args) => warnings.push(args) },
    fetch: async (url) => {
      if (url.includes('placeholders.json')) {
        const locale = new URL(url, ORIGIN).pathname.split('/')[1];
        return { ok: true, json: async () => COPIES[locale] };
      }
      if (url === '/rates.json') {
        const rates = { currencies: { USD: { exchange: { EUR: 1.1 } } } };
        return { ok: true, json: async () => rates };
      }
      assert.match(url, /^\/translations-index.json\?limit=500&offset=0$/);
      calls.push(url);
      if (indexResponse) return indexResponse(calls.length);
      return {
        ok: true, json: async () => ({ total: rows.length, offset: 0, data: rows }),
      };
    },
  });
  const stubs = {
    'scripts/iberostar/environment-config.js': `
      export default () => ({ currency: {
        enabled: ${currency}, exchangeRatesEndpoint: '/rates.json'
      } });`,
    'scripts/iberostar/hreflang.js': `
      export const localeAlternates = async () => new Map(${JSON.stringify(alternates)});`,
    'scripts/iberostar/taxonomy.js': 'export const taxonomyKey = (value) => value;',
    'scripts/iberostar/client-country.js': `
      export const getCookieValue = () => '';
      export const getClientCountrySync = () => 'es';`,
    'scripts/iberostar/page-links.js': 'export const getTypedPageSuffix = () => "";',
  };
  const modules = new Map();
  async function load(path) {
    if (modules.has(path)) return modules.get(path);
    const relative = path.slice(ROOT.length);
    let source = stubs[relative] ?? await readFile(path, 'utf8');
    if (relative === 'scripts/iberostar/analytics.js') {
      // Exercise the real capture-phase handler without booting external tracking services.
      source += '\nexport { onDocumentClick as testDocumentClick };';
    }
    const module = new SourceTextModule(source, { context, identifier: path });
    modules.set(path, module);
    await module.link((specifier, parent) => load(resolve(dirname(parent.identifier), specifier)));
    return module;
  }
  const module = await load(resolve(ROOT, 'blocks/nav-language/nav-language.js'));
  await module.evaluate();
  const tracking = await load(resolve(ROOT, 'scripts/iberostar/analytics.js'));
  await tracking.evaluate();
  document.addEventListener('click', tracking.namespace.testDocumentClick, { capture: true });

  async function mountOne({
    locales = LOCALES, values = locales, location = 'header', target = '_self',
  } = {}) {
    const region = document.createElement(location);
    const block = document.createElement('div');
    block.className = 'nav-language';
    block.setAttribute('data-aue-resource', 'urn:aemconnection:/content/selector');
    block.innerHTML = locales.map((locale, index) => `
      <div data-aue-model="nav-language-option" data-aue-resource="urn:aemconnection:/content/option-${index}">
        <div data-aue-prop="label">${locale}</div>
        <div data-aue-prop="link"><a href="${values[index]}">${values[index]}</a></div>
        <div data-aue-prop="target">${target}</div>
      </div>`).join('');
    const sourceRows = [...block.children];
    const sourceMarkup = sourceRows.map((row) => row.innerHTML);
    region.append(block);
    document.body.append(region);
    const previous = [...document.querySelectorAll('[role="dialog"]')];
    await module.namespace.default(block);
    const dialog = [...document.querySelectorAll('[role="dialog"]')]
      .find((element) => !previous.includes(element));
    const root = dialog || block.querySelector('.nav-language-rendered');
    return {
      block,
      root,
      sourceRows,
      sourceMarkup,
      trigger: block.querySelector('.nav-language-trigger'),
      links: [...root.querySelectorAll('.nav-language-option-button, .nav-language-trigger-link')],
      status: root.querySelector('[role="status"]'),
      retry: root.querySelector('.nav-language-translation-retry'),
    };
  }
  const click = (element, type = 'click') => {
    const event = new window.MouseEvent(type, { bubbles: true, cancelable: true });
    const allowed = element.dispatchEvent(event);
    // jsdom cannot navigate; keep native default eligibility as the assertion.
    return allowed;
  };
  const key = (element, value, shiftKey = false) => element.dispatchEvent(new window.KeyboardEvent('keydown', {
    key: value, shiftKey, bubbles: true, cancelable: true,
  }));
  let mountQueue = Promise.resolve();
  const mount = (options) => {
    mountQueue = mountQueue.then(() => mountOne(options));
    return mountQueue;
  };
  return {
    window, document, mount, calls, click, key, analytics, warnings,
  };
}

test('Modal and single-option selectors in header/footer block loading and share verified navigation', async (t) => {
  const pending = deferred();
  const env = await setup(t, { indexResponse: () => pending.promise });
  const selectors = await Promise.all(['header', 'footer'].flatMap((location) => [
    env.mount({ location }), env.mount({ location, locales: ['en-us'], target: '_blank' }),
  ]));
  assert.equal(env.calls.length, 1);
  selectors.forEach(({ links, status }) => {
    assert.equal(status.textContent, copy('es-es', 'translationLoading'));
    links.forEach((link) => {
      assert.equal(link.hasAttribute('href'), false);
      assert.equal(link.getAttribute('aria-busy'), 'true');
      assert.equal(link.getAttribute('aria-disabled'), 'true');
      assert.equal(env.click(link), false);
      assert.equal(env.click(link, 'auxclick'), false);
      assert.equal(env.key(link, 'Enter'), false);
    });
  });
  assert.equal(env.analytics.length, 0);
  pending.fulfill({
    ok: true,
    json: async () => ({ total: FIXTURE.data.length, offset: 0, data: FIXTURE.data }),
  });
  await flush();
  selectors.forEach(({ links }) => {
    const english = links.find((link) => link.textContent.includes('en-us'));
    assert.equal(english.getAttribute('href'), EN);
    assert.equal(english.hasAttribute('aria-disabled'), false);
    assert.equal(english.getAttribute('aria-busy'), 'false');
  });
  assert.equal(selectors[1].links[0].target, '_blank');
  assert.equal(selectors[1].links[0].rel, 'noopener');
  assert.equal(selectors[0].links[3].getAttribute('aria-current'), 'true');
  assert.equal(selectors[0].links[3].classList.contains('is-active'), true);
  assert.equal(selectors[0].trigger.textContent.includes('es-es'), true);
});

test('Empty-link article options stay guarded in header/footer modals and single-option mode across lookup states', async (t) => {
  const pending = deferred();
  const recovery = deferred();
  t.after(() => {
    pending.fulfill({ ok: false, status: 503 });
    recovery.fulfill({ ok: false, status: 503 });
  });
  const env = await setup(t, {
    indexResponse: (call) => (call === 1 ? pending.promise : recovery.promise),
  });
  const selectors = await Promise.all(['header', 'footer'].flatMap((location) => [
    env.mount({ location, locales: ['Unresolved', 'en-us'], values: ['', 'en-us'] }),
    env.mount({ location, locales: ['Unresolved'], values: ['   '] }),
  ]));
  const assertGuarded = () => {
    selectors.forEach((selector) => {
      const link = selector.links[0];
      assert.equal(link.getAttribute('href'), null);
      assert.equal(link.getAttribute('aria-disabled'), 'true');
      assert.equal(link.getAttribute('aria-busy'), 'false');
      assert.equal(link.getAttribute('role'), 'link');
      assert.equal(link.getAttribute('tabindex'), '0');
      link.focus();
      assert.equal(env.document.activeElement, link);
      const label = selector.trigger.textContent;
      assert.equal(env.click(link), false);
      assert.equal(env.click(link, 'auxclick'), false);
      assert.equal(env.key(link, 'Enter'), false);
      assert.equal(env.key(link, ' '), false);
      assert.equal(selector.trigger.textContent, label);
      assert.equal(selector.sourceRows[0].parentElement, selector.block);
      assert.equal(selector.sourceRows[0].innerHTML, selector.sourceMarkup[0]);
    });
    assert.equal(env.analytics.filter((event) => event.tealium_event === 'change_language').length, 0);
    assert.equal(env.window.location.hash, '');
  };
  assert.equal(selectors[0].status.textContent, copy('es-es', 'translationLoading'));
  assertGuarded();
  pending.fulfill({ ok: false, status: 503 });
  await flush();
  assert.equal(selectors[0].status.textContent, copy('es-es', 'translationFailed'));
  assertGuarded();
  selectors[0].retry.click();
  recovery.fulfill({
    ok: true, json: async () => ({ total: FIXTURE.data.length, offset: 0, data: FIXTURE.data }),
  });
  await flush();
  assert.equal(selectors[0].links[1].getAttribute('href'), EN);
  assertGuarded();
});

test('Empty-link article options do not emit capture-phase language analytics', async (t) => {
  const env = await setup(t);
  const selector = await env.mount({ locales: ['Unresolved', 'en-us'], values: ['', 'en-us'] });
  env.click(selector.links[0]);
  assert.equal(env.analytics.filter((event) => event.tealium_event === 'change_language').length, 0);
  await flush();
});

test('Zero-option article triggers are disabled while non-article empty links retain existing behavior', async (t) => {
  const article = await setup(t);
  const empty = await article.mount({ locales: [] });
  assert.equal(empty.links[0].hasAttribute('href'), false);
  assert.equal(empty.links[0].getAttribute('aria-disabled'), 'true');
  assert.equal(article.click(empty.links[0]), false);
  assert.equal(article.calls.length, 0);

  const category = await setup(t, { pageType: 'category' });
  const selectors = await Promise.all([
    category.mount({ locales: ['Unresolved'], values: [''] }),
    category.mount({ locales: ['Unresolved', 'en-us'], values: ['', 'en-us'] }),
  ]);
  selectors.forEach(({ links }) => {
    assert.equal(links[0].getAttribute('href'), '#');
    assert.equal(links[0].hasAttribute('aria-disabled'), false);
    assert.equal(category.click(links[0]), true);
  });
  assert.equal(category.calls.length, 0);
});

test('Ambiguous and stale/unknown translations never navigate or emit language analytics', async (t) => {
  const current = { path: ES, pageType: 'article', primaryLanguageUrl: '' };
  const duplicate = (path) => ({
    path, pageType: 'article', primaryLanguageUrl: '/en-us/inspiration-guide/articles/ocho-tipos-de-inteligencia',
  });
  const env = await setup(t, {
    rows: [
      current, duplicate('/en-us/inspiration-guide/alias-one'), duplicate('/en-us/inspiration-guide/alias-two'),
    ],
  });
  const selector = await env.mount();
  await flush();
  const english = selector.links[2];
  assert.equal(english.dataset.translationState, 'ambiguous');
  assert.equal(env.click(english), false);
  assert.equal(selector.status.textContent, copy('es-es', 'translationUnavailable'));
  assert.equal(selector.retry.style.visibility, '');
  assert.equal(env.analytics.length, 0);

  const stale = await setup(t, { rows: [] });
  const single = await stale.mount({ locales: ['en-us'] });
  await flush();
  assert.equal(single.links[0].dataset.translationState, 'unknown');
  assert.equal(stale.click(single.links[0]), false);
  assert.equal(single.status.textContent, copy('es-es', 'translationUnavailable'));
});

test('All six locales provide missing explanations, distinct labeled slashless landing links, and retry copy', async (t) => {
  await Promise.all(LOCALES.map(async (locale) => {
    const pathname = `/${locale}/inspiration-guide/node`;
    const env = await setup(t, { pathname, rows: [{ path: pathname, pageType: 'article' }] });
    const selector = await env.mount();
    await flush();
    assert.equal(selector.retry.textContent, copy(locale, 'translationRetry'));
    ['translationLoading', 'translationMissing', 'translationUnavailable', 'translationFailed', 'translationRetry', 'translationHome'].forEach((key) => {
      assert.ok(copy(locale, key), `${locale}: ${key}`);
    });
    selector.links.forEach((link, index) => {
      if (LOCALES[index] === locale) return;
      assert.equal(link.dataset.translationState, 'missing');
      assert.equal(link.getAttribute('aria-disabled'), 'true');
      assert.equal(env.click(link), false);
      const description = env.document.getElementById(link.getAttribute('aria-describedby'));
      assert.equal(description.textContent, copy(locale, 'translationMissing'));
      assert.equal(description.parentElement.hidden, false);
      const landing = description.nextElementSibling;
      assert.equal(landing.getAttribute('href'), `/${LOCALES[index]}/inspiration-guide`);
      assert.equal(landing.textContent, copy(locale, 'translationHome').replace('{language}', LOCALES[index]));
      assert.notEqual(landing, link);
    });
  }));
});

test('Failure, retry and recovery update every instance without reload and retain reserved status content', async (t) => {
  const recovery = deferred();
  const env = await setup(t, {
    indexResponse: (call) => (call === 1 ? { ok: false, status: 503 } : recovery.promise),
  });
  const header = await env.mount();
  await flush();
  const footer = await env.mount({ location: 'footer', locales: ['en-us'] });
  await flush();
  // A later consumer retries a failed read, rather than caching the failure.
  assert.equal(env.calls.length, 2);
  recovery.fulfill({ ok: false, status: 503 });
  await flush();
  [header, footer].forEach((selector) => {
    assert.equal(selector.status.textContent, copy('es-es', 'translationFailed'));
    assert.equal(selector.retry.style.visibility, '');
    assert.ok(selector.links.every((link) => link.dataset.translationState === 'unknown'));
  });
  assert.equal(env.warnings.length, 2);
});

test('Translation details occupy layout space only for missing options across states and selector modes', async (t) => {
  const pending = deferred();
  const refresh = deferred();
  t.after(() => {
    pending.fulfill({ ok: false, status: 503 });
    refresh.fulfill({ ok: false, status: 503 });
  });
  const rows = [
    FIXTURE.data.find((row) => row.path === ES),
    ...['one', 'two'].map((alias) => ({
      path: `/de-de/inspiration-guide/alias-${alias}`,
      pageType: 'article',
      primaryLanguageUrl: '/de-de/inspiration-guide/articles/ocho-tipos-de-inteligencia',
    })),
  ];
  const env = await setup(t, {
    rows,
    indexResponse: (call) => {
      if (call === 1) return pending.promise;
      if (call === 2) return refresh.promise;
      return {
        ok: true,
        json: async () => ({ total: FIXTURE.data.length, offset: 0, data: FIXTURE.data }),
      };
    },
  });
  const style = env.document.createElement('style');
  style.textContent = await readFile(resolve(ROOT, 'blocks/nav-language/nav-language.css'), 'utf8');
  env.document.head.append(style);
  const selectors = await Promise.all(['header', 'footer'].flatMap((location) => [
    env.mount({ location }),
    env.mount({ location, locales: ['en-us'] }),
  ]));
  const assertDetails = () => {
    selectors.forEach(({ links }) => links.forEach((link) => {
      const missing = link.dataset.translationState === 'missing';
      const details = link.nextElementSibling;
      assert.equal(details.hidden, !missing);
      assert.equal(env.window.getComputedStyle(details).display, missing ? 'grid' : 'none');
      assert.equal(details.style.visibility, '');
    }));
  };
  assertDetails();
  pending.fulfill({ ok: true, json: async () => ({ total: rows.length, offset: 0, data: rows }) });
  await flush();
  assert.equal(selectors[0].links[0].dataset.translationState, 'ambiguous');
  assert.equal(selectors[1].links[0].dataset.translationState, 'missing');
  assertDetails();

  selectors[0].retry.click();
  assert.equal(selectors[1].links[0].dataset.translationState, 'loading');
  assertDetails();
  refresh.fulfill({ ok: false, status: 503 });
  await flush();
  assert.equal(selectors[1].links[0].dataset.translationState, 'unknown');
  assertDetails();

  selectors[0].retry.click();
  await flush();
  assert.equal(selectors[1].links[0].dataset.translationState, 'verified');
  assertDetails();
});

test('User retry recovers in place, shares one refresh and restores focus without layout structure changes', async (t) => {
  const pending = deferred();
  const recovery = deferred();
  const env = await setup(t, {
    indexResponse: (call) => (call === 1 ? pending.promise : recovery.promise),
  });
  const header = await env.mount();
  const footer = await env.mount({ location: 'footer', locales: ['en-us'] });
  pending.fulfill({ ok: false, status: 503 });
  await flush();
  const reservations = [...header.root.querySelectorAll('.nav-language-status-reservation')]
    .map((element) => element.textContent);
  assert.equal(reservations.length, 3);
  header.trigger.click();
  header.retry.focus();
  assert.equal(env.document.activeElement, header.retry);
  header.retry.click();
  footer.retry.click();
  assert.equal(env.calls.length, 2);
  assert.equal(header.links[2].getAttribute('aria-busy'), 'true');
  assert.equal(footer.links[0].getAttribute('aria-busy'), 'true');
  recovery.fulfill({
    ok: true, json: async () => ({ total: FIXTURE.data.length, offset: 0, data: FIXTURE.data }),
  });
  await flush();
  assert.equal(header.links[2].getAttribute('href'), EN);
  assert.equal(footer.links[0].getAttribute('href'), EN);
  assert.equal(header.status.textContent, '');
  assert.equal(header.retry.style.visibility, 'hidden');
  assert.equal(env.document.activeElement, header.links.find((link) => link.hasAttribute('href')));
  assert.deepEqual([...header.root.querySelectorAll('.nav-language-status-reservation')]
    .map((element) => element.textContent), reservations);
  assert.equal(env.window.location.pathname, ES);
});

test('Modal, focus trap, active locale, currency persistence, analytics and UE rows stay intact', async (t) => {
  const env = await setup(t);
  const header = await env.mount({ target: '_blank' });
  const footer = await env.mount({ location: 'footer' });
  await flush();
  header.sourceRows.forEach((row, index) => {
    assert.equal(row.parentElement, header.block);
    assert.equal(row.innerHTML, header.sourceMarkup[index]);
    assert.equal(row.getAttribute('aria-hidden'), 'true');
    assert.ok(row.hasAttribute('data-aue-resource'));
  });
  assert.ok(header.block.hasAttribute('data-aue-resource'));
  header.trigger.click();
  assert.equal(header.trigger.getAttribute('aria-expanded'), 'true');
  const close = header.root.querySelector('.nav-language-modal-close');
  const first = env.document.activeElement;
  assert.equal(first.getAttribute('role'), 'tab');
  let outerEscape = false;
  env.window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') outerEscape = true;
  });
  const focusable = [...header.root.querySelectorAll('a[href], a[tabindex], button:not([disabled])')]
    .filter((element) => !element.closest('[hidden]') && !element.closest('[style*="visibility: hidden"]'));
  const last = focusable.at(-1);
  last.focus();
  assert.equal(env.key(last, 'Tab'), false);
  assert.equal(env.document.activeElement, first);
  assert.equal(env.key(first, 'Tab', true), false);
  assert.equal(env.document.activeElement, last);
  env.key(last, 'Escape');
  assert.equal(outerEscape, false);
  assert.equal(header.trigger.getAttribute('aria-expanded'), 'false');
  assert.equal(env.document.activeElement, header.trigger);
  header.trigger.click();
  close.click();
  assert.equal(env.document.activeElement, header.trigger);
  header.trigger.click();
  header.root.parentElement.click();
  assert.equal(header.trigger.getAttribute('aria-expanded'), 'false');

  footer.trigger.click();
  const english = footer.links[2];
  english.addEventListener('click', (event) => event.preventDefault(), { once: true });
  english.click();
  const languageEvent = env.analytics.find((data) => data.tealium_event === 'change_language');
  assert.equal(languageEvent.page_language, 'en-us');
  assert.equal(languageEvent.event_structure, 'footer');
  assert.equal(languageEvent.event_lbl, 'en us');
  assert.equal(english.target, '');
  assert.equal(header.links[2].target, '_blank');
  assert.equal(header.links[2].rel, 'noopener');

  footer.root.querySelector('[data-tab="currency"]').click();
  const usd = footer.root.querySelector('[data-currency="USD"]');
  usd.click();
  assert.equal(env.document.body.dataset.selectedCurrency, 'USD');
  assert.equal(env.window.localStorage.getItem('iberostarSelectedCurrency'), 'USD');
  assert.equal(usd.getAttribute('aria-pressed'), 'true');
  assert.ok(header.trigger.textContent.includes('USD'));
  assert.ok(footer.trigger.textContent.includes('USD'));
  assert.ok(env.analytics.some((data) => data.tealium_event === 'change_currency'));
  assert.equal(footer.trigger.getAttribute('aria-expanded'), 'true');
});

test('Non-article locale navigation normalizes all six homepages only, retaining authored URLs and targets', async (t) => {
  const env = await setup(t, { pageType: 'category', alternates: [] });
  const forms = [
    (locale) => locale,
    (locale) => `/${locale}/inspiration-guide/`,
    (locale) => `/${locale}/inspiration-guide`,
    (locale) => `${ORIGIN}/${locale}/inspiration-guide/?ref=lang#top`,
    (locale) => `//example.com/${locale}/inspiration-guide/`,
  ];
  await Promise.all(forms.map(async (form) => {
    const selector = await env.mount({ values: LOCALES.map(form), target: '_blank' });
    selector.links.forEach((link, index) => {
      const input = form(LOCALES[index]);
      const expected = input === LOCALES[index]
        ? `/${input}/inspiration-guide` : input.replace(/\/(?=[?#]|$)/, '');
      assert.equal(link.getAttribute('href'), expected);
      assert.equal(link.target, '_blank');
      assert.equal(link.rel, 'noopener');
    });
  }));
  const unchanged = [
    '/es-es/inspiration-guide/articles/node/',
    '/es-es/inspiration-guide/category/beaches/?sort=asc#list',
    '/es-es/inspiration-guide/tag/beaches/',
    '/content/es-es/inspiration-guide/',
    'https://example.com/nested/es-es/inspiration-guide/',
    '/es-es/not-guide/',
  ];
  const preserved = await env.mount({ values: unchanged });
  preserved.links.forEach((link, index) => assert.equal(link.getAttribute('href'), unchanged[index]));
  await flush();
  assert.equal(env.calls.length, 0);
});

test('Non-article published alternates and single-option homepages also stay slashless in all locales', async (t) => {
  const env = await setup(t, {
    pageType: 'home',
    alternates: LOCALES.map((locale) => [locale, `/${locale}/inspiration-guide/`]),
  });
  const modal = await env.mount();
  await flush();
  modal.links.forEach((link, index) => {
    assert.equal(link.getAttribute('href'), `/${LOCALES[index]}/inspiration-guide`);
  });
  await Promise.all(LOCALES.map(async (locale) => {
    const single = await env.mount({ locales: [locale] });
    assert.equal(single.links[0].getAttribute('href'), `/${locale}/inspiration-guide`);
  }));
  assert.equal(env.calls.length, 0);
});

test('Language-only modal and single-option missing state remain usable without currency controls', async (t) => {
  const env = await setup(t, { currency: false });
  const modal = await env.mount();
  const single = await env.mount({ locales: ['de-de'], target: '_blank' });
  await flush();
  modal.trigger.click();
  assert.equal(modal.root.querySelector('[role="tablist"]'), null);
  assert.equal(env.document.activeElement, modal.root.querySelector('.nav-language-modal-close'));
  assert.equal(single.links[0].getAttribute('aria-disabled'), 'true');
  const landing = single.root.querySelector('.nav-language-translation-home');
  assert.equal(landing.getAttribute('href'), '/de-de/inspiration-guide');
  assert.equal(landing.target, '_blank');
  assert.equal(landing.rel, 'noopener');
});
