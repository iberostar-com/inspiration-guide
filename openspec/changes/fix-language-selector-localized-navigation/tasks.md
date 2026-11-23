# Tasks

DEV implementation is approved; production deployment is not. Each phase is independently testable and lands its own tests and documentation. Phase 6 is mandatory before any release.

## 1. Phase 1: Translation index and identity normalization

- [ ] 1.1 Add the dedicated translation index to `helix-query.yaml` (public `path`, `pageType`, raw `primaryLanguageUrl`, `canonical`, `robots`, `lastModified`; six locale trees; exclude JSON, 404, nav, footer, language-selector, fragments) without changing existing indexes; verify with `npm run lint` and by reading the DEV index output once synced.
- [x] 1.2 Implement identity normalization (source selection, locale and structural-folder removal, page-type scoping, malformed-source handling) as pure, side-effect-free code and test it: alias and structural variants, flattened versus `/articles/`, same node name under different parents, article versus category collisions, and unusable `primary-language-url`.
- [x] 1.3 Implement public-URL selection as one isolated rule and test it: alias plus structural coexistence, duplicate index records, several non-structural entries (ambiguous), and no use of canonical equality.
- [x] 1.4 Test structural-only locales: a single published PT-BR-style structural entry resolves as verified, with no dependency on sitemap presence.

## 2. Phase 2: Shared resolver and caching

- [x] 2.1 Build the shared resolver returning lifecycle and per-locale `verified`, `missing`, `ambiguous` or `unknown` with public paths and absolute URLs; test different translated slugs, missing translations, ES to EN-US and EN-US to ES with the Riviera Maya URLs as fixtures, and the other locales.
- [x] 2.2 Implement complete pagination and the freshness guard (current page present and agreeing with its own metadata); test multi-page reads, truncated pages, absent current page, and index-lag cases as `unknown`.
- [x] 2.3 Implement the shared in-flight request and valid-only cache; test concurrent consumers (one request), no caching of failures, retry recovery, and that a missing locale is never concluded from a failed read.
- [x] 2.4 Test absolute URLs per environment (DEV, preproduction, production hosts, Author paths never exposed) and keep non-article behavior unchanged; run `npm run test:page-links` as a regression check.

## 3. Phase 3: Language selector integration

- [x] 3.1 Connect all `nav-language` instances (modal and single-option, header and footer) to the resolver; test verified navigation, no navigation while loading, and no navigation for ambiguous or unknown options.
- [x] 3.2 Implement disabled missing options with localized accessible explanations and the optional labeled secondary landing link; add the copy to all six `/{locale}/placeholders.json` files and verify each locale.
- [x] 3.3 Implement the nonblocking error with retry; test failure, retry, recovery without reload, and layout stability.
- [x] 3.4 Regression tests: current-language highlight, keyboard and focus behavior, modal open/close, currency controls, analytics, `_blank` handling and Universal Editor source rows.
- [x] 3.5 Fix the Phase 3 review finding: apply article guards before the empty/unresolvable-locale return, keeping these options disabled and suppressing `change_language` events. Verified empty/whitespace links in header/footer modal and single-option modes during loading, failure and recovery, plus zero-option triggers, non-article behavior, keyboard focus and source instrumentation; all 121 related tests, targeted ESLint and browser checks at 375/768/1500px pass.

## 4. Phase 4: Hreflang and x-default integration

- [x] 4.1 Reconcile hreflang from the shared resolver only (`es-ES`, `en-US`, `en-GB`, `fr-FR`, `de-DE`, `pt-BR`, absolute, deduplicated, self-referencing); test reciprocity, alias slug differences, missing locales and unrelated alternates preserved.
- [x] 4.2 Test canonical and hreflang consistency: self-reference equals canonical, canonical differing from an indexed path produces a warning and not a discard, and host handling per environment.
- [x] 4.3 Preserve existing verified hreflang on lookup failure or incomplete data; test that nothing is removed or added from unverified data.
- [x] 4.4 Keep the EN-US `x-default` policy in one isolated place and emit nothing when EN-US is unavailable; test both cases and document the pending SEO confirmation.

## 5. Phase 5: Automated tests and DEV browser validation

- [x] 5.1 Add a test script to `package.json` and run all new and relevant tests plus `npm run lint`; report exact commands and results.
- [ ] 5.2 Validate in a DEV browser (the aliased en-us/es-es/pt-br cluster `ocho-tipos-de-inteligencia`): each selector state, both directions, other locales, hreflang DOM and canonical, with reciprocity checked across all three.
- [ ] 5.3 Measure before and after: index size and request count, shared-cache behavior, LCP, CLS and selector responsiveness; document and fix regressions.
- [x] 5.4 Compare raw HTML with the rendered DOM in DEV to document exactly what a non-rendering crawler would see, as input to the Phase 6 SEO evidence.

Phase 5 evidence and blockers: [DEV validation report](../../../docs/localized-navigation-dev-validation.md). Task 5.1 records test/lint execution, not a clean full-repository lint gate: 148 tests pass; existing JS/model and CSS lint failures remain.
Post-publication revalidation: EN-US/PT-BR nav/footer fragments now return 200, but five locale homepages, EN-GB/FR-FR/DE-DE nav/footer fragments and all three cluster footers' nested `/fragments/language-selector.plain.html` references still return 404. All six header article-switch directions pass via synthetic DOM clicks, with correct active locales and reciprocal SEO tags. Task 5.2 remains pending because footer selectors do not render and the browser remains hidden; the user explicitly elected DOM-only checks rather than a visible-interaction claim. Task 5.3 remains pending without a comparable pre-change performance baseline. Task 5.4 establishes raw-versus-rendered differences only; Google rendering evidence and written x-default approval remain release gates. Phase 6 is untouched. See the report's post-publication section for exact URLs, statuses and evidence.

## 6. Phase 6: Preproduction validation and release readiness (mandatory)

- [ ] 6.1 With authorized access, verify the real Riviera Maya pair in both directions and representative clusters across all six locales, including different slugs and missing translations.
- [ ] 6.2 Verify structural, flattened and alias URLs against the real path mappings; record and approve the public-URL policy, and independently confirm PT-BR structural-only behavior (live response, canonical, robots, index membership, routing), not by sitemap presence.
- [ ] 6.3 Verify preview versus live indexing so preview-only pages never appear on live, plus index freshness after publish and unpublish, pagination at production scale, and correct absolute URLs and canonical origin per environment.
- [ ] 6.4 Obtain SEO's written confirmation of the final `x-default` policy and apply it.
- [ ] 6.5 Provide crawler-visible hreflang evidence using the real crawl tooling; if client-side generation is insufficient, report the limitation and obtain explicit approval for any architectural change before release.
- [ ] 6.6 Confirm every release gate is closed and obtain explicit approval for production deployment, including index deployment and refresh; never publish or change remote content automatically.
