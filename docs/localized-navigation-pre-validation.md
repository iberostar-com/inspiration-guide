# Localized navigation: Phase 6 release readiness

Validation date: 2026-11-23, approximately 13:31-13:35 UTC. Local revision:
`3fb60aa`, branch `feat-183263-translation`. Scope: Phase 6 of
`fix-language-selector-localized-navigation`; read-only remote checks and local
validation. No deployment, publishing, remote content, authentication, robots,
index definition, sitemap or application-code changes were made.

The existing [DEV and Stage validation report](localized-navigation-dev-validation.md)
already had uncommitted Stage evidence when this work began. Those edits were
preserved without modification. Earlier evidence is not silently promoted to
production acceptance.

## Task disposition

The source of truth remains the change's
[tasks](../openspec/changes/fix-language-selector-localized-navigation/tasks.md),
[design](../openspec/changes/fix-language-selector-localized-navigation/design.md)
and [specification](../openspec/changes/fix-language-selector-localized-navigation/specs/article-language-alternates/spec.md).

| Task | Verified now | Still required; checkbox remains open |
| --- | --- | --- |
| 6.1 | Real Riviera Maya ES/EN-US round trips through header and footer on the Stage EDS origin; six-locale raw-page/resolver checks; a real missing-locale record. Existing Stage report covers a second six-locale editorial cluster. | End-to-end custom PRE domain validation with authorized access, including selector/missing-translation acceptance. Synthetic clicks and local resolver execution do not certify visible interactions. |
| 6.2 | Real flattened/alias metadata and HTTP responses; full Stage index contains no PT-BR `/articles/` records. | Actual mapping configuration, owner approval of the public-URL rule, independently verified intended PT-BR structural-only public URL, canonical, robots, index membership and custom-domain routing. |
| 6.3 | Complete preview/live snapshots, stable pagination at current Stage catalog size, PRE canonical origin and cache reuse. | Known preview-only isolation evidence, publish/unpublish freshness and refresh verification, production-scale/origin acceptance and custom CDN index routing. No lifecycle mutation was attempted. |
| 6.4 | Current isolated EN-US article policy remains unchanged; unit regressions pass. | Written SEO decision and application/verification of that approved decision. No written approval is established by the available artifacts. |
| 6.5 | Raw/rendered limitation confirmed; documented native sitemap feasibility and an approval-only alternative below. | Real crawl-tool evidence and SEO acceptance, or explicit architecture approval followed by implementation and crawler validation. |
| 6.6 | Release blockers and handoffs recorded. | Closure of every gate and explicit production deployment/index-refresh approval. |

**No Phase 6 task is fully complete. Overall progress remains 18/27.**
Task 5.2 is still open: Stage evidence does not close the DEV-specific footer,
foreground interaction and other acceptance gaps recorded in the DEV report.
Task 5.3 is still open: there is no matched before/after LCP, CLS and selector
responsiveness baseline. Neither task was reclassified or checked off.

## PRE HTTP and infrastructure evidence

Requests used the supplied hosts, without credentials or redirect following.
No CDN configuration was read or changed.

| Request | Stage `.aem.live` origin | Stage `.aem.page` preview | Custom PRE domain |
| --- | --- | --- | --- |
| `/translations-index.json?limit=500&offset=0` | 200, JSON | 200, JSON | 401, Basic realm `Secured` |
| ES Riviera Maya article below | 200, HTML | 200, HTML | 401, Basic |
| EN-US Riviera Maya article below | 200, HTML | 200, HTML | 401, Basic |
| `/robots.txt` | 200 | 200 | 401, Basic |

Origin: `https://stage--inspiration-guide-stage--iberostar-com.aem.live`.
Preview: `https://stage--inspiration-guide-stage--iberostar-com.aem.page`.
Custom domain: `https://aem-grspre.iberostar.com`.

The tested responses carry `X-Robots-Tag: noindex, nofollow`; the live EDS
origin's robots body says `User-agent: *` / `Disallow: /`. Protections remain
unchanged. A 200 from EDS proves the source index exists, **not** that the custom
CDN routes it correctly. The custom-domain 401 does not reveal the authenticated
upstream response. Deployment and validation of the prepared `originSelector`
correction therefore remain an infrastructure dependency, not an established
application defect or an established fix. An authorized infrastructure owner
must verify authenticated status, JSON shape and upstream routing without
sharing credentials in reports.

## Article, selector and index evidence

### Real Riviera Maya cluster

All paths below are under `/{locale}/inspiration-guide/` on the Stage origin.
Each raw page returned HTTP 200, zero hreflang links and a self-canonical URL on
the custom PRE origin.

| Locale | Public slug |
| --- | --- |
| ES-ES | `10-nuevas-razones-para-volver-a-la-riviera-maya` |
| EN-US | `10-new-reasons-to-go-back-to-the-mayan-riviera` |
| EN-GB | `10-new-reasons-to-go-back-to-the-mayan-riviera` |
| FR-FR | `10-nouvelles-raisons-de-revenir-sur-la-riviera-maya` |
| DE-DE | `10-grunde-fur-einen-urlaub-an-der-riviera-maya` |
| PT-BR | `10-novas-razoes-para-voltar-a-riviera-maya` |

On the existing shared browser page, four actual navigations initiated by DOM
clicks passed: ES -> EN-US -> ES via header, then the same round trip via footer.
Every destination returned 200 at its verified public alias. Each source modal
highlighted its current article language. Every resulting rendered set was
identical: six regional alternates plus EN-US article `x-default`; canonical
equaled self-reference. No homepage substitute was used.

The browser initially reported hidden and later visible, but these actions were
synthetic, not pointer/keyboard acceptance. An initial animation-frame-based
wait timed out; timed polling allowed the round trips above. A subsequent
additional browser batch was interrupted by navigation and is not counted as
evidence. No foreground responsive, assistive-technology, currency or downstream
analytics acceptance is claimed. Existing currency-service CORS failures were
observed and not repaired.

Separately, the current local resolver was executed against all six real raw
pages and the unmodified Stage index. All six returned `ready`, the same six
verified SEO-eligible translations, self-reference equal to the raw canonical
and no consistency warnings. This is resolver evidence, not six rendered-DOM
or six selector-navigation checks.

The real `/en-us/inspiration-guide/template` returned 200. Its index cluster
resolved ES-ES as missing and the other five locales as verified. This is
limited real missing-record evidence from a template page, not an editorial
missing-translation UX sign-off. The index contains two incomplete article
identities (`template` and `template-migracion`); both lack ES-ES.
No real noindex editorial translation was certified in this run; automated
noindex/navigation regressions remain the evidence for that behavior.

### Mapping limitations

EN-US Riviera Maya publishes raw
`primary-language-url=/en-us/inspiration-guide/10-nuevas-razones-para-volver-a-la-riviera-maya`.
That flattened structural path and its `/articles/` variant both returned 404
on Stage; the English public alias returned 200. The identity metadata is not
a promise that its own URL is publicly routable.

Both `/pt-br/inspiration-guide/articles/ocho-tipos-de-inteligencia` and
`/pt-br/inspiration-guide/ocho-tipos-de-inteligencia` returned 404 on Stage.
There are zero PT-BR `/articles/` records in the complete Stage translation
index. This does not invalidate structural-only URLs elsewhere and does not
approve a replacement policy. The DEV structural-only fixture and absence from
a sitemap cannot close task 6.2.

### Pagination, environments and cache

Preview and live each returned 3,101 rows at offsets
`0, 500, 1000, 1500, 2000, 2500, 3000`; final page length 101.
`Last-Modified` was stable across pages within each host: preview
`2026-11-23T09:51:48Z`, live `2026-11-23T09:51:49Z`.
Sorting serialized records after omitting `lastModified` produced the same
SHA-256 on both hosts:
`ea0e5fec65fddb5b2fcf32da58b3a5917caec77d9a96844c912e39e2b5fe287b`.
There were no behavior-field differences in this snapshot. This is not a
test that a known preview-only page stays absent from live.

The local resolver needed seven real index requests, reused that cache for all
six article contexts and the template, then remained at **7 -> 7** for two
concurrent consumers. The existing browser document also showed seven paginated
index requests. No cross-document cache or before/after performance claim is
made. Publish/unpublish freshness requires separately approved owner execution
and recorded timestamps/index observations; it cannot be inferred from equal
snapshots or from mocked tests.

## Crawler blocker and native sitemap feasibility

The implementation calls `decorateHreflang()` during `loadLazy`; the complete
set exists only after JavaScript resolves the translation index. All six real
raw Riviera Maya pages contained **zero** hreflang links. The current protected
targets cannot supply the required successful Google discovery evidence.
This does not prove Google can never render lazy-phase tags; it means the
current architecture and available evidence **do not satisfy release acceptance**.
Browser DOM, Lighthouse, a Googlebot user-agent or simulated rendering cannot
close task 6.5.

The native sitemap assessment uses Adobe's documented interface, repository
configuration and read-only generated XML, not an experimental native-engine
deployment:

- [Adobe sitemap documentation](https://www.aem.live/developer/sitemap)
  documents common-suffix relationships using `alternate`, and arbitrary-slug
  relationships using an indexed **`primary-language-url` referring to the
  primary-language page**. It also documents `default`, `origin` and exclusion
  of noindex pages when robots is indexed.
- Our `primaryLanguageUrl` is instead the unchanged **same-locale JCR structural
  path**, and the translation index uses that camel-case column name. Merely
  renaming the column would not repair the semantic mismatch. It must not be
  rewritten into a cross-locale URL or given a new meaning.
- Existing native sitemap sources are the six `seoIndex*` indexes, not the
  translation index. They exclude structural folders and do not expose the
  identity/canonical fields needed by our resolver. Pointing all languages at
  the translation index would also bypass article/public-entry selection and
  introduce duplicates and non-article rows.
- The ES and EN-US native Riviera Maya sitemap entries currently contain only
  their own regional alternate, not the reciprocal pair. Sampled market
  sitemaps returned 200 with ES 512, EN-US 515 and PT-BR 516 URL entries.
  Suffix matching cannot infer the Spanish, English and Portuguese alias
  relationship. Sitemap presence or absence is not public-URL policy evidence.
- Native noindex exclusion is documented, but does not by itself establish our
  alias selection, per-entry canonical policy or reciprocal noindex-filtered
  clusters. Native `default` is not approval of the provisional EN-US policy.

**Conclusion:** no supported configuration-only identity join is established
for this index and arbitrary aliases. Native sitemaps are not a verified
drop-in solution preserving all requirements. Adobe confirmation of a supported
explicit relationship mechanism could change that assessment; until then an
adapter/generator or server-delivered head would be an architectural change.

### Minimal proposal for explicit approval only

First allow the SEO owner to pursue actual crawler-rendered evidence using the
existing architecture on an explicitly authorized crawlable target, following
the procedure in the DEV report. Do not remove PRE protections for this test.
If client-side discovery cannot be demonstrated reliably, the recommended
alternative is **server-generated article XML with explicit cluster links**:

1. Consume a complete, stable live translation-index snapshot. Reuse the
   existing pure identity, public-entry and SEO-URL policies; keep raw
   `primary-language-url`, selector code and navigation index unchanged.
2. Select one verified public entry per locale/identity; emit no unresolved,
   missing, ambiguous or noindex entry. Apply canonical-origin validation.
   For every eligible member emit the identical absolute alternate set,
   including self; gate EN-US `x-default` on the written SEO decision.
   Noindex articles remain navigable through the unchanged full index.
3. Generate a dedicated article sitemap with those explicit XML relationships,
   rather than reconstructing aliases through suffix templates. Register it
   through an approved sitemap-index change; preserve non-article sitemap
   handling and check overlapping annotations for consistency. Delivery owner,
   hosting, splitting/size limits and refresh trigger require agreement.
4. Generate from coherent snapshots and publish output atomically only after
   validation. Fail explicitly on incomplete input; alert on stale output.
   Define publish/unpublish invalidation and verify removal/freshness before
   release; never silently serve a partial new cluster.
5. Before acceptance, test arbitrary aliases, structural-only selection,
   canonical conflicts, missing/noindex/ambiguous locales, reciprocal output,
   environment isolation and approved x-default behavior. Verify raw public XML
   and actual crawl-tool discovery/SEO acceptance.

[Google recognizes sitemap, HTML and HTTP-header annotations as equivalent
methods](https://developers.google.com/search/docs/specialty/international/localized-versions).
XML can therefore avoid a JavaScript rendering dependency, but a proposal or
valid XML is not evidence that Google discovered or accepted it. This proposal
is **not implemented or approved** and does not change the existing design.
If approved, update the OpenSpec architecture/tasks before implementation.

## Validation commands and results

| Command/check | Result |
| --- | --- |
| `npm run test:localized-navigation` | Passed: 148 tests, 0 failed, 0 skipped. |
| VS Code test adapter, four relevant test files | No tests found; not counted as a pass. The Node runner above executed them. |
| `npx --no-install eslint package.json tools/translation-resolver.test.mjs tools/nav-language.test.mjs tools/hreflang.test.mjs tools/page-links.test.mjs scripts/iberostar/translation-resolver.js scripts/iberostar/translation-identity.js scripts/iberostar/hreflang.js blocks/nav-language/nav-language.js` | Passed; informational baseline-browser-mapping age warning only. |
| `npx --no-install stylelint blocks/nav-language/nav-language.css` | Passed. |
| `openspec validate fix-language-selector-localized-navigation --strict` | Passed. |
| `git diff --check` | Passed. |
| `openspec instructions apply --change fix-language-selector-localized-navigation --json` | Confirmed 18/27 complete; all six Phase 6 tasks remain unchecked. |

Read-only HTTP probes used curl without credentials; raw metadata/XML inspection
used Node fetch and the installed jsdom. The real-index resolver check used
`node --experimental-vm-modules --input-type=module` to load the unchanged local
modules, with fetch restricted to the supplied Stage origin. Browser checks used
the existing shared page. No repository tooling/dependencies were added.
Full historical lint was not rerun or repaired; its existing failures are
recorded in the DEV report. Only this documentation was added.

## Release decision and owner handoff

**NO-GO for production.** No task checkbox was changed.

- Infrastructure/content owners: provide authorized custom PRE validation and
  confirm the index route, actual mappings, public-URL policy, PT-BR intended
  structural-only target and outstanding DEV content prerequisites.
- Publishing/index owner: supply known preview-only and publish/unpublish
  evidence, index refresh procedure and deployment approval.
- QA/performance owner: complete foreground interaction/responsive,
  accessibility/currency acceptance and matched baseline/current measurements.
- SEO owner: provide written x-default approval and real crawl-tool acceptance,
  or explicitly approve a revised delivery design before any implementation.
- Release owner: confirm every open acceptance criterion and approve production
  deployment explicitly. No deployment, publishing or protection change is
  authorized by this report.
