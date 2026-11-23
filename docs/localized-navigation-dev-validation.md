# Localized navigation: Phase 5 DEV validation

Validation date: 2026-11-23. Scope: Phase 5 of
`fix-language-selector-localized-navigation` only. No deployment, publishing,
remote content changes, resolver redesign or SEO architecture changes.

The original findings below are historical. See
[Post-publication revalidation](#post-publication-revalidation) for the latest
DEV results and remaining blockers.

Supplementary [Stage validation](#stage-validation) records the separately
requested Stage checks; it does not replace environment-specific DEV evidence.

## Automated validation

Run all translation identity/resolver, selector, hreflang and page-link
regressions together:

```sh
npm run test:localized-navigation
```

Result: **148 passed, 0 failed, 0 skipped**. The VS Code test adapter reported
"No tests found"; the repository's Node runner above executed the tests.
The suite covers six locales, alias/structural identity, missing, ambiguous,
unknown and noindex translations, pagination, freshness, shared requests,
valid-only caching, failed refreshes, retry, header/footer modal and single-option
selectors, keyboard/focus, currency, capture-phase analytics, `_blank`,
Universal Editor instrumentation and slashless locale homepages.

Other exact commands and results:

| Command | Result |
| --- | --- |
| `npm run lint` | Failed: 12 existing JS/model errors; CSS stage not reached. |
| `npm run lint:css` | Failed: 321 existing CSS errors. |
| `npx --no-install eslint package.json tools/translation-resolver.test.mjs tools/nav-language.test.mjs tools/hreflang.test.mjs tools/page-links.test.mjs scripts/iberostar/translation-resolver.js scripts/iberostar/translation-identity.js scripts/iberostar/hreflang.js blocks/nav-language/nav-language.js` | Passed. |
| `npx --no-install stylelint blocks/nav-language/nav-language.css` | Passed. |
| `openspec validate fix-language-selector-localized-navigation --strict` | Passed. |

Full JS lint failures are one missing final newline in
`blocks/editorial-article-content/editorial-article-content.js`, nine generated
model errors in `component-models.json`, and two duplicate `currency` keys in
`scripts/iberostar/environment-config.js`. These files were unchanged by this
validation. No unrelated lint repairs were attempted.

## Environment and current data

- Existing DEV: `https://develop--inspiration-guide-dev--iberostar-com.aem.page`.
- Local code with DEV content: `http://localhost:3005`, started using
  `npx --no-install @adobe/aem-cli up --no-open --no-stop-other --port 3005 --url https://develop--inspiration-guide-dev--iberostar-com.aem.page`.
- Working branch: `develop`, initial revision `4dbb1b3`.
- Read-only comparisons found identical deployed/local selector and hreflang
  modules (SHA-256 respectively
  `0871d35959b5692358deffb35cf43c4b82e1bc5197448b80090b48bc51dbd91e`
  and `a11c1325b691d9815f542933930c213b5162f4c6c2e5a91371ce03bc55235302`).
- The real `/translations-index.json?limit=500&offset=0` returned HTTP 200,
  121 records, 34,288 decoded bytes and 3,141 gzip bytes in the direct curl
  measurement. This is a current remote response, not the older 120-row fixture.
- Current public cluster: ES
  `/es-es/inspiration-guide/ocho-tipos-de-inteligencia`, EN-US
  `/en-us/inspiration-guide/article-alias/eight-types-of-intelligence`, PT-BR
  `/pt-br/inspiration-guide/oito-tipos-de-inteligencia`.
  The PT-BR alias and structural entry coexist; the alias has
  `primaryLanguageUrl=/pt-br/inspiration-guide/ocho-tipos-de-inteligencia`.
  The structural-only PT-BR fixture remains a separate automated regression,
  not evidence that the structural URL is the current public selection.
- DEV's authored footer contains PT-PT, IT-IT and RU-RU, not PT-BR/the supported
  six-locale set. Those article options are unknown and disabled; no locale
  substitution is made. Full supported footer navigation needs an explicitly
  approved content correction and subsequent validation.

## Real DEV browser and raw-response comparison

The existing remote deployment was inspected directly, not just through localhost:

| Article | Raw hreflang count | Rendered hreflang set | Canonical |
| --- | --- | --- | --- |
| ES public URL above | 0 | `en-US`, `es-ES`, `pt-BR`, `x-default` | DEV canonical origin + ES public path |
| EN-US alias above | 0 | Same four URLs | DEV canonical origin + EN-US alias |
| PT-BR alias above | 0 | Same four URLs | DEV canonical origin + PT-BR alias |

All three rendered sets match exactly. Every self-reference equals the unchanged
raw/rendered canonical, on `https://aem-grsdev.iberostar.com`. The EN-US
`x-default` is the article alias, not a homepage. Missing EN-GB, FR-FR and DE-DE
do not appear in hreflang. This completes the raw/rendered comparison (5.4),
but does **not** close crawler discovery.

On ES, the header exposes verified ES/EN-US/PT-BR article options, with missing
EN-GB/FR-FR/DE-DE disabled. However, the actual EN-US and PT-BR articles render
empty headers/footers: both locale `nav.plain.html` and `footer.plain.html`
requests return HTTP 404, as do the root fallback fragments. The ES locale
fragments return HTTP 200. Thus actual selector-driven return trips and footer
validation across the whole cluster cannot be completed. Automated tests are
not substituted for these DEV acceptance checks: **5.2 remains pending**.

Slashless `/{locale}/inspiration-guide` responses: ES HTTP 200; EN-US, EN-GB,
FR-FR, DE-DE and PT-BR HTTP 404, with no redirects. The six-locale link-shape
regressions pass, but successful remote homepage navigation is blocked by
missing content. Do not silently restore trailing slashes or change content
to conceal this prerequisite.

Prerequisite for finishing 5.2: an owner must explicitly approve and arrange the
missing locale navigation/footer/homepage content and supported footer options,
then repeat actual selector navigation in both directions. No additional code
deployment is required for the currently deployed resolver/hreflang checks; if a
baseline or changed code must be deployed for further checks, obtain explicit
DEV deployment approval first.

### Local browser fault injection (not remote acceptance evidence)

Using the real DEV response and existing local page, a temporary in-memory fetch
override exercised the following; the original fetch implementation was restored
and the real index reloaded afterwards. No remote response or content was changed.

| Case | Observed browser result |
| --- | --- |
| HTTP 503 | All 13 header/footer options unknown, two localized polite failure announcements, current URL unchanged and existing four-link head preserved. |
| Held retry | All 13 options loading, `aria-disabled=true`, no href; cancelable click events were prevented. |
| Successful retry | Real verified/missing/unknown options restored without reload; authored unsupported footer locales stayed unknown. |
| EN-US `noindex` | Header/footer EN-US article links remained verified and navigable; EN-US hreflang and `x-default` were both absent. |
| Second EN-US alias with the same identity | EN-US ambiguous in both selectors, no href and clicks prevented; only ES/PT hreflang remained. |
| Current page absent from the index | Unknown states, no EN-US navigation, existing head preserved. |
| Restored real index | Original four-link set and public alias destinations returned. |

Selectors, a concurrent forced resolver consumer and hreflang shared one index
request per injected refresh. An initial malformed ambiguity fixture exceeded its
declared limit and was correctly rejected as unknown; the ambiguity check above
used a corrected, internally consistent 500-limit response.

The shared integrated browser reports `document.visibilityState="hidden"` even
after `bringToFront()`. Pointer actionability checks timed out; DOM-dispatched
header/footer open/Escape checks at 375/768/1500 px changed `aria-expanded` and
closed the dialogs. These synthetic interactions are not proof of visible
keyboard/pointer UX or responsiveness. At narrow widths the hidden desktop
header trigger could not regain focus, so no responsive-focus pass is claimed.
The existing automated tests cover keyboard, focus, currency, analytics and
instrumentation; a visible DEV browser is still needed for the full acceptance
check. No real assistive-technology audit or remote analytics ingestion
verification was performed.

## Performance limitations

On the current local page, one automatic translation-index resource was observed.
Two concurrent resolver reads plus hreflang reinitialization left that count at
**1 -> 1** and kept four deduplicated tags. One observed request took 16.2 ms
(3,154 encoded bytes); this is a single local-proxy sample, not a latency budget,
baseline comparison or stable remote transfer-size claim. Cache reuse here is
within one document, not across page navigations.

The synthetic 10,120-row regression made 21 requests and transferred 2.47 MB
uncompressed (244 bytes/row), completing in approximately 670 ms with mocked
latency. This is not a real DEV catalog or Core Web Vitals measurement.

A PerformanceObserver attempt in the hidden integrated page recorded no LCP and
zero accumulated layout shift; those values are **invalid for acceptance**, not
a fast-LCP or zero-CLS result. A foreground browser run is required.

A matched pre-change baseline has not been captured. Index bytes, request/cache
behavior and current browser timings alone cannot satisfy the required
before/after LCP, CLS and selector responsiveness comparison. Task 5.3 must
remain pending until comparable baseline/current runs can be performed with the
same content, viewport, network/CPU settings and cache conditions. Separate
initial load, translation completion, modal opening and failure/retry intervals;
report repeated runs and selector-attributable layout shifts, not just whole-page
CLS (third-party consent, chat and currency requests also affect this DEV page).

## Crawler visibility: release remains blocked

Raw DEV ES article HTML returned HTTP 200 and a self-canonical URL on
`https://aem-grsdev.iberostar.com`, but **zero hreflang links**. The browser
subsequently produced ES-ES, EN-US, PT-BR and EN-US `x-default` alternates.
These are JavaScript lazy-phase additions. A non-rendering crawler cannot
discover this reciprocal set in the response head; a browser DOM test is not
Google crawler-rendering or hreflang-consumption evidence.

Read-only environment checks:

| Target | Observation | Implication |
| --- | --- | --- |
| DEV `.aem.page` article | `X-Robots-Tag: noindex, nofollow` | Not a valid indexing acceptance environment. |
| DEV `.aem.page/robots.txt` | `User-agent: *` / `Disallow: /` | Google is blocked from crawling/rendering the page and its resources. |
| Canonical DEV article on `aem-grsdev.iberostar.com` | HTTP 401, Basic authentication, `X-Robots-Tag: noindex, nofollow` | Google cannot fetch the article anonymously. |
| `http://localhost:3005` | Local-only address | Not reachable by Google's inspection crawler. |

**Search Console URL Inspection is not feasible for obtaining successful
rendered-article evidence on these targets in their current configuration.**
No verified-property access was established in this session. Even with property
access, robots blocking or HTTP 401 prevents a successful article rendering.
An inspection can diagnose the block; it does not prove crawler visibility.
Do not remove DEV protections just to make this test pass.

### How to obtain actual Google rendering evidence

This is a handoff procedure, not execution of Phase 6:

1. Obtain explicit owner approval for a suitable externally reachable validation
   deployment and SEO approval for its crawling/indexing policy. Do not deploy,
   publish, expose credentials, change robots or request indexing automatically.
2. Confirm anonymous HTTP 200 for each real public article and all required
   JS/index resources, with robots rules allowing the intended inspection.
   Record response headers, raw head, exact deployed revision and index version.
3. Have an authorized owner use the matching verified Search Console property.
   Inspect each exact public URL; select **Test live URL**, then
   **View tested page > HTML** and **More info**. Save the Google-rendered HTML,
   test time, tested URL, crawler details and blocked/failed resource list.
   Screenshots alone cannot prove head metadata exists.
4. Extract `canonical` and every `rel=alternate[hreflang]` from that
   Google-rendered HTML. Compare the complete, deduplicated reciprocal cluster,
   self-reference and EN-US `x-default` across all three URLs. Keep browser and
   Google evidence separately labeled.
5. Once normal crawling is authorized, inspect the **indexed** result and
   **View crawled page** where available; record crawl time and Google-selected
   canonical. Live inspection does not prove indexing, Google's canonical
   selection or that Google accepted the hreflang relationship. Corroborate
   through the site's SEO crawl/indexing tooling and obtain SEO acceptance.
6. If Google cannot reliably see the complete tags, report the limitation and
   obtain explicit architectural approval before implementing an alternative.
   Phase 6 crawler discovery and release gates stay unchecked.

The URL Inspection API exposes index status, not a substitute for exporting
Google-rendered HTML from the live inspection UI. A Googlebot user-agent sent
with curl, local Chromium, Lighthouse, or a crawler configured to render JS is
not actual Google rendering evidence. Do not submit protected DEV content to
third-party testing services.

Official references:

- [Google JavaScript SEO basics](https://developers.google.com/search/docs/crawling-indexing/javascript/javascript-seo-basics):
  blocked pages/resources are not rendered; `noindex` can prevent rendering.
- [Search Console URL Inspection](https://support.google.com/webmasters/answer/9012289?hl=en):
  property scope, live versus indexed evidence, rendered HTML and canonical
  limitations.

## Post-publication revalidation

Follow-up: 2026-11-23, approximately 09:29-09:35 UTC, after the reported AEM
publication. Only this report and the task-status explanation were updated.
No application code, deployment or remote content was changed. The user elected
to continue DOM checks while leaving visible-interaction validation pending.

### HTTP results

Statuses below link to the exact tested URLs. Requests did not follow redirects;
none returned a redirect, an added-slash requirement or a redirect to ES.
The five homepage failures were also rechecked with `Cache-Control: no-cache`
and remained 404.

| Locale | Slashless homepage | nav.plain.html | footer.plain.html |
| --- | --- | --- | --- |
| ES-ES | [200](https://develop--inspiration-guide-dev--iberostar-com.aem.page/es-es/inspiration-guide) | [200](https://develop--inspiration-guide-dev--iberostar-com.aem.page/es-es/inspiration-guide/nav.plain.html) | [200](https://develop--inspiration-guide-dev--iberostar-com.aem.page/es-es/inspiration-guide/footer.plain.html) |
| EN-US | [404](https://develop--inspiration-guide-dev--iberostar-com.aem.page/en-us/inspiration-guide) | [200](https://develop--inspiration-guide-dev--iberostar-com.aem.page/en-us/inspiration-guide/nav.plain.html) | [200](https://develop--inspiration-guide-dev--iberostar-com.aem.page/en-us/inspiration-guide/footer.plain.html) |
| EN-GB | [404](https://develop--inspiration-guide-dev--iberostar-com.aem.page/en-gb/inspiration-guide) | [404](https://develop--inspiration-guide-dev--iberostar-com.aem.page/en-gb/inspiration-guide/nav.plain.html) | [404](https://develop--inspiration-guide-dev--iberostar-com.aem.page/en-gb/inspiration-guide/footer.plain.html) |
| FR-FR | [404](https://develop--inspiration-guide-dev--iberostar-com.aem.page/fr-fr/inspiration-guide) | [404](https://develop--inspiration-guide-dev--iberostar-com.aem.page/fr-fr/inspiration-guide/nav.plain.html) | [404](https://develop--inspiration-guide-dev--iberostar-com.aem.page/fr-fr/inspiration-guide/footer.plain.html) |
| DE-DE | [404](https://develop--inspiration-guide-dev--iberostar-com.aem.page/de-de/inspiration-guide) | [404](https://develop--inspiration-guide-dev--iberostar-com.aem.page/de-de/inspiration-guide/nav.plain.html) | [404](https://develop--inspiration-guide-dev--iberostar-com.aem.page/de-de/inspiration-guide/footer.plain.html) |
| PT-BR | [404](https://develop--inspiration-guide-dev--iberostar-com.aem.page/pt-br/inspiration-guide) | [200](https://develop--inspiration-guide-dev--iberostar-com.aem.page/pt-br/inspiration-guide/nav.plain.html) | [200](https://develop--inspiration-guide-dev--iberostar-com.aem.page/pt-br/inspiration-guide/footer.plain.html) |

EN-US/PT-BR nav/footer publication is confirmed, superseding their earlier
404 findings. Each cluster article requests its own locale's nav, footer and
`/{locale}/inspiration-guide/language-selector.plain.html` (all 200); no ES
fragment fallback was observed on EN-US/PT-BR.

However, all three footers reference a different, still-missing nested fragment:

- [ES footer language selector: 404](https://develop--inspiration-guide-dev--iberostar-com.aem.page/es-es/inspiration-guide/fragments/language-selector.plain.html).
- [EN-US footer language selector: 404](https://develop--inspiration-guide-dev--iberostar-com.aem.page/en-us/inspiration-guide/fragments/language-selector.plain.html).
- [PT-BR footer language selector: 404](https://develop--inspiration-guide-dev--iberostar-com.aem.page/pt-br/inspiration-guide/fragments/language-selector.plain.html).

Consequently, no footer language selector renders on any cluster article.
PT-PT/IT-IT/RU-RU options are not exposed in the currently rendered selectors;
their disabled-footer behavior cannot be revalidated without that fragment.
No content was republished or application code changed to mask these failures.

The translation index remains HTTP 200: `total=121`, `offset=0`, `limit=121`,
121 rows returned for the requested 500-row page, with the same four
alias/structural cluster records. The resolver accepts the complete response
and verifies the three current public articles.

### Navigation and interactions

**Real remote page loads, initiated by synthetic DOM clicks; not a visible
end-to-end pass:** header switches ES -> EN-US -> PT-BR -> ES -> PT-BR -> EN-US
-> ES all reached the exact article paths listed in the initial report, with
HTTP 200. This covers all six directed pairs. Each source highlighted its own
language. EN-GB/FR-FR/DE-DE stayed disabled, without article hrefs, with localized
missing explanations and separate slashless homepage links.

After delayed analytics initialization, a further synthetic ES -> EN-US switch
reached HTTP 200 and emitted exactly one observed `change_language`
(`page_language=en-us`, `event_structure=header`); disabled selections emitted
none. Observation used a temporary in-page `utag.link` recorder, restored
immediately afterwards; no downstream analytics delivery is claimed. The first
six rapid switches preceded this confirmed analytics observation and are not
claimed as six analytics passes.

Temporary in-page fetch overrides also rechecked loading, HTTP 503, recovery,
ambiguous EN-US and stale/unknown data against the published header. Each
refresh shared one request between selector, resolver and hreflang. Unverified
clicks were prevented with zero observed language events; failures announced
localized retry text and preserved the head. Recovery restored verified article
links without navigation/reload. Fetch and analytics instrumentation were
restored, finishing with the real dataset.

The browser still reports `visibilityState=hidden` after `bringToFront()`.
Synthetic modal open/Escape restored desktop-trigger focus, but this does not
verify visible keyboard, focus trapping or pointer UX. The current header has
no currency tab, so currency interactions cannot be certified unaffected.
Footer, visible interaction and currency acceptance checks remain outstanding.

### SEO and task status

All three canonical URLs equal their raw-HTML canonicals and their rendered
self-references on `https://aem-grsdev.iberostar.com`. Across the six page
transitions, rendered sets were identical: exactly one each of `en-US`,
`es-ES`, `pt-BR`, `x-default`; EN-US and PT-BR use their public aliases, and
`x-default` points to the EN-US article. No duplicate or homepage alternate
was found. Raw responses still contained zero hreflang tags.

**5.2 remains unchecked:** missing nested footer fragments/homepages and the
hidden browser prevent complete acceptance. **5.3 remains unchecked:** no valid
before/after performance comparison was performed. Overall progress remains
**18/27**; no new task was checked off. Phase 6, crawler-discovery evidence and
written SEO confirmation of `x-default` remain mandatory and untouched.
DOM results do not establish Google crawler discovery.

No application code changed, so the 148-test suite and lint were not rerun.
Documentation checks: `git diff --check` and
`openspec validate fix-language-selector-localized-navigation --strict` both
passed.

## Stage validation

Date: 2026-11-23. Read-only validation requested against
`https://stage--inspiration-guide-stage--iberostar-com.aem.live`.
No code, deployment, remote content, index configuration or release gates were
changed. This is supplementary evidence, not completion of the DEV-specific
task 5.2 or the mandatory Phase 6 acceptance criteria.

### Published content and translation cluster

All six locales returned **HTTP 200 without redirects** for each of:

- `/{locale}/inspiration-guide` (no trailing slash).
- `/{locale}/inspiration-guide/nav.plain.html`.
- `/{locale}/inspiration-guide/footer.plain.html`.
- `/{locale}/inspiration-guide/language-selector.plain.html`.

The tested locales were ES-ES, EN-US, EN-GB, FR-FR, DE-DE and PT-BR.
Unlike DEV's earlier footer references, Stage nav and footer both reference the
available `/{locale}/inspiration-guide/language-selector` fragment. Both
selectors render. Browser requests stayed within the current locale and all
requested fragments returned 200; no ES fallback was observed.

The real index returned **3,101 rows across seven 500-row-page requests** at
offsets 0, 500, 1000, 1500, 2000, 2500 and 3000. The deployed resolver accepted
the complete dataset with no consistency warnings and verified all six
translations of `article:turismo-sostenible-principales-tendencias-sostenibilidad-hotelera`:

| Locale | Verified public article |
| --- | --- |
| ES-ES | [turismo-sostenible-principales-tendencias-sostenibilidad-hotelera](https://stage--inspiration-guide-stage--iberostar-com.aem.live/es-es/inspiration-guide/turismo-sostenible-principales-tendencias-sostenibilidad-hotelera) |
| EN-US | [sustainable-tourism-current-trends-hotel-sustainability](https://stage--inspiration-guide-stage--iberostar-com.aem.live/en-us/inspiration-guide/sustainable-tourism-current-trends-hotel-sustainability) |
| PT-BR | [turismo-sustentavel-principais-tendencias-em](https://stage--inspiration-guide-stage--iberostar-com.aem.live/pt-br/inspiration-guide/turismo-sustentavel-principais-tendencias-em) |
| EN-GB | [sustainable-tourism-current-trends-hotel-sustainability](https://stage--inspiration-guide-stage--iberostar-com.aem.live/en-gb/inspiration-guide/sustainable-tourism-current-trends-hotel-sustainability) |
| FR-FR | [tourisme-durable-les-grandes-tendances-de-la-durabilite](https://stage--inspiration-guide-stage--iberostar-com.aem.live/fr-fr/inspiration-guide/tourisme-durable-les-grandes-tendances-de-la-durabilite) |
| DE-DE | [wichtigste-trends-im-bereich-nachhaltigkeit-von-hotels](https://stage--inspiration-guide-stage--iberostar-com.aem.live/de-de/inspiration-guide/wichtigste-trends-im-bereich-nachhaltigkeit-von-hotels) |

### Header/footer navigation and interactions

**24 real article navigations initiated by synthetic DOM clicks passed**:
12 through each selector. For both header and footer, testing covered all six
directed ES/EN-US/PT-BR pairs, plus ES -> EN-GB/FR-FR/DE-DE and each reverse.
This is not a claim that every possible pair among six locales was exercised.
Every navigation returned HTTP 200 at its expected public article URL.
Each open selector contained six verified options and highlighted exactly its
source article's language. Both selectors use the published translated aliases,
not homepage substitutes. Unsupported PT-PT/IT-IT/RU-RU options are not authored
in these Stage selectors.

Separate post-initialization analytics observations confirmed one
`change_language` event for an ES -> EN-US navigation through each selector:
`page_language=en-us`, with `event_structure=header` or `footer` respectively.
Both navigations reached HTTP 200. A temporary in-page `utag.link` recorder
was restored immediately; downstream analytics delivery was not tested.

Desktop DOM-dispatched Tab/Shift+Tab wrapped focus in both modals; Escape closed
them and restored trigger focus. **The integrated browser remained hidden
after `bringToFront()`**, so these are synthetic interaction checks, not visible
keyboard/pointer, responsive-layout or assistive-technology acceptance.
Neither current selector exposes currency tabs/buttons, so unaffected currency
interaction cannot be certified.

### Temporary fault injection and cache behavior

The actual 3,101-row response was used for temporary in-page fetch overrides,
without changing any remote data. Both selectors and hreflang shared each
refresh; the original fetch and analytics functions were restored, finishing
with the real dataset and the original ES article.

| Scenario | Observed outcome in both selectors |
| --- | --- |
| Loading | All 12 options had no href, were disabled and prevented clicks; no language events. |
| HTTP 503 at offset 500 | Two requests, unknown rather than missing, two localized retry announcements, existing seven-link head preserved. |
| Retry/recovery | One seven-request read shared by both selectors and hreflang; verified links restored without reload. |
| EN-US removed from the complete fixture | EN-US missing/disabled, clicks prevented, EN-US hreflang and `x-default` absent. |
| EN-US `noindex` | EN-US verified/navigable but not SEO-eligible; no EN-US hreflang or `x-default`. |
| Additional EN-US alias with the same identity | EN-US ambiguous/disabled, clicks prevented, localized unavailable messages, no EN-US hreflang or `x-default`. |
| Current ES record absent | Unknown states, no unverified navigation, existing head preserved. |
| Original data restored | Both selectors and all seven alternate tags returned to normal. |

All blocked-option analytics observations were empty. Secondary homepage links
were slashless, including during missing-state testing.

One initial page read transferred an observed **87,567 encoded body bytes**
across seven HTTP requests. Two additional concurrent resolver consumers plus
hreflang reinitialization kept the real request count at **7 -> 7**. Seven
requests here mean one shared paginated index read, not seven duplicate reads.
These are current-run observations, not a before/after performance comparison;
task 5.3 stays pending and no LCP/CLS acceptance is claimed.

### SEO and remaining limits

All 24 navigations passed the same checks: unchanged raw/rendered canonical,
self-reference equal to canonical, and exactly seven reciprocal, deduplicated
links (`de-DE`, `en-GB`, `en-US`, `es-ES`, `fr-FR`, `pt-BR`, `x-default`).
URLs use `https://aem-grspre.iberostar.com` and the verified public aliases.
`x-default` is the EN-US article, never a homepage.

Every raw article response still contained **zero hreflang links**. The Stage
`.aem.live` host sends `X-Robots-Tag: noindex, nofollow`; its robots.txt has
`User-agent: *` / `Disallow: /`. The
[canonical ES URL](https://aem-grspre.iberostar.com/es-es/inspiration-guide/turismo-sostenible-principales-tendencias-sostenibilidad-hotelera)
returns **HTTP 401**. Consequently, these browser results are not Google
crawler-rendering evidence, and successful Search Console rendering cannot be
established on the currently protected targets. Written SEO approval of
`x-default` and crawler-discovery release gates remain open.

No task checkbox changed; overall OpenSpec progress remains **18/27**.
No application code changed, so unit tests and full lint were not rerun.
