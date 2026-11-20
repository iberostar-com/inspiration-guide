# Proposal

## Why

Translated articles are separate published pages whose public URLs use different `sling:alias` values, so the equivalent page cannot be derived from the current path. The current resolver (`scripts/iberostar/hreflang.js`) swaps the locale prefix and matches only identical slugs. Unmatched selector options keep their authored landing-page links, which is why switching from `es-es` to `en-us` lands on `/en-us/inspiration-guide/`, and the same resolver leaves hreflang incomplete.

## What Changes

- Resolve translations through the existing JCR structural identity. AEM already publishes it: aliased pages carry it in `primary-language-url` (read-only, unchanged), and non-aliased pages expose it in their structural `path`. No author-managed identifier is introduced and `article-internal-name` is not used.
- Normalize the identity carefully: remove the locale prefix and known structural folders (`articles`, `category`, `tag`) while keeping the remaining hierarchy and the page type, so identities cannot collide.
- Add a dedicated, lightweight translation index in `helix-query.yaml`. It stores raw values (including the unmodified `primary-language-url`), and all normalization happens in testable client code.
- Select the public URL when a structural and an alias URL coexist by an explicit, verified public-URL policy with automated tests. Canonical-path equality is not used for this, because every observed page is self-canonical. Unresolved cases are ambiguous. Structural-only locales (for example PT-BR) are confirmed independently; absence from the sitemap is not treated as proof a URL is invalid.
- A single shared resolver, with shared in-flight requests and a valid-only cache, serves both the language selector and article hreflang. Each locale resolves to one of four states: verified, missing, ambiguous or unknown.
- Selector: verified translations navigate; confirmed missing ones stay visible and disabled with an accessible localized explanation; loading never navigates; temporary failures keep the page and offer a nonblocking retry; ambiguous or incomplete data never navigates; an optional, explicitly labeled secondary link to the locale's landing page is allowed and is never presented as the translated article.
- Hreflang: complete, reciprocal, deduplicated, absolute alternates for verified locales only; existing verified hreflang is preserved on lookup failure. The EN-US `x-default` policy is preserved pending SEO confirmation, and an unavailable EN-US article is never replaced with a landing page.
- Crawler-visible hreflang is a required acceptance criterion. If client-side generation is insufficient, the limitation is reported and any additional architectural change needs explicit approval.
- Delivery is staged: development in DEV is approved; production deployment is not. Preproduction validation is mandatory before release.

## Capabilities

### New Capabilities

- `article-language-alternates`: JCR-identity-based article translation resolution, resilient language navigation, and crawler-visible alternate-language metadata.

### Modified Capabilities

None.

## Impact

- Authoring: no new author step. Authors keep managing aliases per locale; the AEM publishing path keeps producing `primary-language-url`.
- Affected pages and blocks: article pages in es-es, en-us, en-gb, fr-fr, de-de and pt-br; `nav-language` in header and footer; shared hreflang generation.
- Affected files (planned, not yet changed): `helix-query.yaml` (new translation index), `scripts/iberostar/hreflang.js` and a shared resolver module, `blocks/nav-language/nav-language.js` and `.css`, the six `/{locale}/placeholders.json` files, new automated tests, and `package.json` for a test script. Content models and `helix-sitemap.yaml` are not changed.
- Release is gated on preproduction access, the public-URL policy and PT-BR confirmation, preview/live indexing behavior, SEO sign-off on `x-default`, and crawler-visibility evidence. No remote content or index change is deployed by this plan.
