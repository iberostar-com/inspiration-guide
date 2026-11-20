# Design

## Context

See the proposal for motivation.

**Current implementation.** `scripts/iberostar/hreflang.js` reads `/query-index.json`, substitutes each locale into the current relative path, and keeps matches present in the index. It tags `en-GB` and language-only elsewhere, hardcodes `en-us` as `x-default`, skips everything if any hreflang exists, and treats failures as "no translations". `nav-language` replaces an option's `href` only after a match; the single-option branch returns early, and a clickable landing URL exists while resolution is pending.

**Confirmed content facts.** Translations share the JCR node name and differ by `sling:alias`. `article-internal-name` is unpopulated and unused.

**Feasibility findings (read-only, DEV `.page` and `.live`).**
- AEM publishes `<meta name="primary-language-url">` on every aliased page, holding the page's structural path (for example `/en-us/inspiration-guide/articles/ocho-tipos-de-inteligencia`). Seen on 21 of 120 indexed pages (en-gb, en-us, es-es), including pages aliased only through a parent folder. Non-aliased pages carry none and their public path is the node-name path.
- No current index selects it or the canonical link.
- All 120 indexed pages are self-canonical (canonical equals the indexed path). Canonical equality therefore cannot choose between duplicate entries.
- One node can be indexed and served under two public URLs: for the four es-es aliased pages, the alias URL and the structural `…/articles/<node>` URL are both indexed and self-canonical. The per-market `seoIndex*` definitions exclude `/articles/**`, `/category/**`, `/tag/**`, so the sitemap treats the alias as public.
- Structural folders are flattened inconsistently (es-es flattened; the en-us `primary-language-url` keeps `/articles/`; pt-br is served only at `/articles/…`). The generated sitemaps contain no PT-BR URLs, but the pages return HTTP 200 and are self-canonical.
- A real cluster, `ocho-tipos-de-inteligencia`, exists across es-es (flattened), pt-br (structural) and en-us (alias).
- Generated sitemaps contain only self-referencing alternates and no `x-default`, and the documented `primary-language-url` sitemap mechanism has different semantics, so the sitemap is not a source.
- Not verifiable here: the Riviera Maya pair and `aem-grspre.iberostar.com` (HTTP 401), stage and production, the admin API (401), and the EDS path-mapping configuration, which is not in the repository.

## Goals / Non-Goals

**Goals:**
- One identity-based resolver for navigation and hreflang, returning real public URLs.
- Deterministic identity and public-URL rules, verified by automated tests.
- Resilience (shared in-flight request, valid-only cache, recovery) and crawler-visible hreflang.
- DEV delivery that does not depend on preproduction access, and a mandatory preproduction gate before release.

**Non-Goals:**
- New author-managed identifiers; changing the meaning, source or values of `primary-language-url`; sitemap-based alternates.
- Slug matching, locale-prefix substitution, or using canonical equality to pick a URL.
- Changing the `x-default` policy, content models, content, or deploying to production within this change.

## Decisions

### D1. Identity derivation and normalization

1. Source value: `primaryLanguageUrl` when present, otherwise the structural `path`. The raw `primary-language-url` meta is read only; its value and meaning are never rewritten.
2. Normalize in client code: take the pathname, drop the locale segment and `/inspiration-guide/`, remove query, hash, `.html`, trailing slash, and lowercase (EDS public paths are lowercase, so JCR names differing only by case cannot be told apart in the public URL space). Then drop **only the structural folder that belongs to the page type** (`articles` for articles, `category` for categories, `tag` for tags), and only when more segments follow. Any other folder is real hierarchy and is kept: `/category/node` and `/node` are different resources for an article. Absolute values are accepted only from origins of the current environment.
3. Key = `pageType:remaining-hierarchy`, for example `article:ocho-tipos-de-inteligencia`. The remaining hierarchy is always kept, so equal node names under different parents do not collide. Entries with a missing page type, or a type other than `article`, never join an article identity. Locale is taken from the first path segment of the entry's `path`, not from the identity source.
4. Public alias paths are never used to build the identity of aliased pages. A `primary-language-url` that is malformed, belongs to another locale, or is unusable makes that entry ambiguous instead of falling back to the alias path.

*Alternatives:* slug or prefix substitution (current behavior; fails on aliases); `article-internal-name` (unpopulated); `content-page-ref` (opaque, undocumented); an author-managed identifier (rejected, only reconsidered if the JCR identity proves unreliable); the sitemap (self-only alternates).

### D2. Dedicated translation index (`helix-query.yaml`)

Add one lightweight index, for example target `/translations-index.json`, including the six `/{locale}/inspiration-guide/**` trees and excluding `.json`, `404`, `nav`, `footer`, `language-selector` and fragments. Properties, all raw:

- `path` (public path), `pageType` (`meta[name=page-type]`), `primaryLanguageUrl` (`meta[name=primary-language-url]`, unmodified), `canonical` (`link[rel=canonical]` `href`), `robots`, and `lastModified`.

The client requests it with an explicit `limit` (default 500) and follows `offset`/`total` until complete, so large catalogs are never truncated. A read is accepted only when it is provably complete and consistent: `total` is a non-negative integer and stable, each page echoes the requested `offset`, no page exceeds its limit, no page repeats or overlaps an earlier one, the response validator (`ETag` or `Last-Modified`), when present, does not change between pages, and the whole read finishes within a time budget (default 15 s, 10 s per request). Every row is validated before anything is accepted or cached: it must be an object with a site-relative `path` (no scheme, host, `//`, whitespace, control characters or backslashes) and text-only optional fields. A single invalid row rejects the whole dataset with a structured `invalid-record` error, because dropping it could turn a real translation into a false `missing`. The existing `pages` and `articles-index` definitions stay unchanged. The index is built per environment, so absolute hosts are never hardcoded.

### D3. Public URL selection

For one `(locale, key)`: identical duplicate records collapse into one, and one entry resolves directly. Records that claim the same public path but disagree on any behavior-relevant field (identity, page type, `primary-language-url`, canonical, robots) conflict, and this is checked across the **complete index**, so a path claimed by two identities makes both ambiguous, independent of row order. When structural and alias entries coexist, the single entry outside the structural folder is the public URL (consistent with the existing `seoIndex*` exclusions), but only when it is aliased: its `primary-language-url` is the evidence that AEM itself relates it to the structural twin. Without that evidence the variants are **not merged** and the locale is ambiguous. This is the proposed policy and must be verified and recorded before release (see Release Gates); it lives in one isolated, tested rule. Any other multi-entry case is **ambiguous**. Canonical equality is never used for the choice, and `noindex` takes no part in it. A canonical that differs from the indexed path is not itself an error: it is reported as a consistency warning, and hreflang uses the entry's canonical host rules in D6.

**Structural-only locales (for example PT-BR).** A single published, indexed entry resolves as verified even when it sits under a structural folder. Whether such URLs are intended public URLs is confirmed independently of the sitemap: live-host response, self-canonical and robots on `.live`, index membership, and production routing and mapping evidence. Until confirmed, they are a release gate for PT-BR, not an assumed defect. Sitemap absence alone is never proof of invalidity.

### D4. Shared resolver, states and caching

One module exposes the resolution for the current article page and is used by every `nav-language` instance and by hreflang. Lifecycle is `loading`, `ready` or `failed`. Each of the six locales resolves to exactly one of:

- `verified`: exactly one public entry, valid and safe. It returns the site-relative public `path` for navigation and a separate `seoUrl` for hreflang. A published `noindex` page is still `verified`: it stays a valid navigation target and carries `seoEligible: false` (`seoReason: noindex`), which only affects SEO output (D6). Navigation availability and SEO eligibility are never conflated.
- `missing`: the index was read completely and successfully and holds no entry for the identity.
- `ambiguous`: duplicates, conflicting or unusable data.
- `unknown`: failed request, incomplete pagination, or stale/unproven index.

Freshness guard: the current page must exist in the index and its entry must agree with the page's own `primary-language-url` meta; otherwise nothing is concluded, and every other locale is `unknown` rather than `missing`.

Concurrent consumers, forced refreshes included, join one active request: settled data (the last complete valid read) and the in-flight request are kept apart. Only complete valid reads become settled data (in memory for the page lifetime), and they are replaced only by a newer complete read, so a failed refresh never discards good data. Failures are never cached, never become `missing`, and the next consumer or a user retry starts a new request. Clearing the cache also detaches any request already in flight, so its result is not stored. Only article pages use this resolver; other page types are unchanged.

### D5. Language selector

Markup, modal, tabs, currency controls, active-locale highlight, focus handling, analytics and instrumented source rows are preserved. Per option: verified navigates; loading is non-navigable with a busy indication (single- and multi-option alike); missing is visible, disabled, `aria-disabled`, with a localized accessible explanation; ambiguous or unknown never navigates; a failed lookup keeps the page and shows a polite nonblocking message with a retry control; an optional, separate, explicitly labeled link to the locale's Inspiration Guide landing page is never presented as the translated article. The status area reserves space to avoid layout shift. New copy is added to all six `placeholders.json` files. No author-facing fields change.

### D6. Hreflang and x-default

On a complete successful resolution, reconcile the head to the verified set: one absolute alternate per verified, SEO-eligible (not `noindex`) locale including the current page, `es-ES`, `en-US`, `en-GB`, `fr-FR`, `de-DE`, `pt-BR`, no duplicates, and none for missing, ambiguous or unknown locales. The self-reference equals the page's canonical link. Each URL uses the entry's canonical when it shares the page canonical's host; otherwise the page canonical's origin plus the entry's public path, with a warning. The canonical link and unrelated alternates are left untouched. On failure or incomplete data, existing verified hreflang is preserved and nothing is added from unverified data.

`x-default` keeps the current policy (verified EN-US article) in one isolated constant. When EN-US is unavailable, no landing page is substituted and nothing is emitted until SEO confirms the final policy.

### D7. Crawler-visible hreflang (required acceptance criterion)

Current tags are inserted client-side in the lazy phase, so raw EDS HTML does not contain them. DEV implementation may deliver them client-side, but release requires evidence that the real crawl pipeline sees complete hreflang (raw response versus rendered DOM, and the site's own indexing or search tooling). If client-side generation is insufficient, the limitation is reported and any server- or index-delivered head, or other architectural change, requires explicit approval before it is built. A release must not claim SEO coverage without that evidence.

### D8. Performance

Resolution starts after the lazy phase and does not block eager or LCP work. The lean index minimizes payload and one request is shared by all consumers. At the default page size of 500, an index of about 10,000 pages needs about 21 sequential requests; the tests measure roughly 244 bytes per row uncompressed (about 2.5 MB for 10,000 rows) before CDN compression, which Phase 5 and preproduction must confirm against the real catalog size. Before and after measurement covers index size and request count, LCP, CLS and selector responsiveness.

## Risks / Trade-offs

- [Public-URL policy for coexisting structural/alias entries is a proposal] → One isolated rule with tests; verify and record the policy before release; otherwise ambiguous.
- [PT-BR structural-only status unclear in production] → Independent verification gate; treat as verified only for published, indexed entries.
- [`primary-language-url` coverage inferred from 21 samples; none for fr-fr or de-de] → Test across all locales in DEV; verify real clusters in preproduction.
- [Mapping and flattening differ between environments and are not in the repository] → Normalize the optional structural folder, use only indexed public paths, and test each environment.
- [Preview versus live indexing unverified] → Resolver reads the index of its own host only; verify with authorized access that preview-only pages never appear on live.
- [Index lag or partial reads] → Freshness guard, `unknown` instead of `missing`, retry.
- [`x-default` policy unconfirmed when EN-US is missing] → Emit nothing until SEO confirms.
- [Client-rendered hreflang may not be crawlable] → Required evidence and approval path (D7).

## Migration Plan

1. DEV: implement behind the normal branch workflow, with tests and DEV browser validation. No production deployment.
2. Preproduction: validate the real article pair (Riviera Maya) and clusters, aliases, structural and flattened URLs, PT-BR, preview versus live, index freshness, canonical and hreflang consistency, and crawler visibility.
3. Release only after every gate is closed and production deployment is explicitly approved. Index changes are deployed with the code and need an index refresh and verification.
4. Rollback: revert code and the index definition through the normal process; authored selector links and any pre-existing hreflang continue to work as today.
