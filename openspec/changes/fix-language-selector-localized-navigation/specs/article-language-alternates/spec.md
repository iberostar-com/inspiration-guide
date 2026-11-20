# Spec Delta

## Purpose

Let readers and search engines reach the verified equivalent of an article in every supported language, using the article's existing JCR identity and its real published URL in each locale.

## ADDED Requirements

### Requirement: Translation identity
The system SHALL identify translations by the structural JCR identity: the unmodified `primary-language-url` value for aliased pages, or the structural `path` for non-aliased pages, scoped by page type. It SHALL NOT use slugs, locale-prefix substitution of public paths, or `article-internal-name`.

#### Scenario: Aliased page
- **GIVEN** a page publishes `primary-language-url` with its structural path
- **WHEN** its identity is derived
- **THEN** the identity comes from that value and not from its alias path.

#### Scenario: Non-aliased page
- **GIVEN** a page has no `primary-language-url`
- **WHEN** its identity is derived
- **THEN** the identity comes from its own structural path.

#### Scenario: Source value untouched
- **WHEN** identities are resolved
- **THEN** no `primary-language-url` value or meaning is modified.

### Requirement: Identity normalization
The system SHALL remove the locale prefix and only the structural folder that belongs to the page type, keep all other hierarchy and the page type, and SHALL NOT let different JCR resources share an identity.

#### Scenario: Structural variants match
- **GIVEN** one article is flattened and another keeps `/articles/` for the same node
- **WHEN** identities are derived
- **THEN** both normalize to the same identity.

#### Scenario: No cross-type or cross-parent collision
- **GIVEN** an article and a category share a node name, or equal names sit under different parents
- **WHEN** identities are derived
- **THEN** they have different identities.

#### Scenario: Other structural folders are hierarchy
- **GIVEN** articles at `/articles/node`, `/category/node` and `/tag/node`
- **WHEN** identities are derived
- **THEN** only `/articles/node` and `/node` match, and a translation is never matched across the other folders.

#### Scenario: Unusable identity source
- **WHEN** an identity source is malformed, untrusted, or belongs to another locale
- **THEN** that entry is ambiguous and is not matched through its alias path.

### Requirement: Translation index
A dedicated, lightweight translation index SHALL expose each page's public path, page type, raw `primary-language-url`, canonical URL, robots value and last-modified time for all supported locales, and consumers SHALL accept it only when it is provably complete and well formed.

#### Scenario: Complete read
- **GIVEN** the index spans several pages of results
- **WHEN** it is read
- **THEN** all pages are followed before any locale is declared missing.

#### Scenario: Incomplete or inconsistent read
- **WHEN** a page fails, is missing, repeats, overlaps, reports a wrong offset or oversize page, or the total or version changes mid-read
- **THEN** the read is rejected and unfound locales are unknown, not missing.

#### Scenario: Malformed rows
- **WHEN** any row is not an object, has no site-relative path, or has a non-text field
- **THEN** the whole dataset is rejected with a structured error and is not cached.

#### Scenario: Time budget
- **WHEN** the read exceeds the overall lookup time budget
- **THEN** it stops and locales are unknown.

### Requirement: Trusted URLs
The system SHALL accept only site-relative public guide paths as navigation targets, SHALL accept absolute URLs only from the current environment's origins, and SHALL keep navigation paths separate from canonical SEO URLs.

#### Scenario: External or unsafe path
- **WHEN** an index path is external, protocol-relative, uses a script scheme or a backslash
- **THEN** the dataset is rejected and nothing is verified from it.

#### Scenario: Untrusted canonical
- **WHEN** a canonical has another origin, another scheme or a non-guide path
- **THEN** the navigation path is unaffected and the SEO URL uses the environment origin and indexed path with a warning.

### Requirement: Public URL selection
When one identity has several entries in a locale, the system SHALL apply the verified public-URL policy, SHALL NOT use canonical-path equality to choose, SHALL merge structural and alias variants only with demonstrated evidence, and SHALL treat unresolved cases as ambiguous.

#### Scenario: Structural and alias URLs coexist
- **GIVEN** an aliased entry whose `primary-language-url` relates it to a structural entry
- **WHEN** the public URL is chosen
- **THEN** the aliased public entry is selected, independent of canonical equality.

#### Scenario: Unproven variants
- **GIVEN** a flattened and a structural entry with no aliasing evidence
- **WHEN** the public URL is chosen
- **THEN** that locale is ambiguous.

#### Scenario: Conflicting duplicates
- **WHEN** records of one public path differ in identity, page type, canonical, robots or `primary-language-url`, or the path is claimed by two identities
- **THEN** every affected locale is ambiguous, whatever the row order.

#### Scenario: Unresolved duplicates
- **WHEN** the policy cannot select exactly one entry
- **THEN** that locale is ambiguous.

### Requirement: Structural-only locales
A single published, indexed entry in a locale SHALL be a verified translation even if it uses a structural URL, and its public status SHALL be confirmed independently of the sitemap, whose absence alone SHALL NOT invalidate it.

#### Scenario: Structural-only entry
- **GIVEN** a locale publishes an article only at its structural URL
- **WHEN** translations are resolved
- **THEN** that URL is returned as the verified translation.

### Requirement: Navigation and SEO eligibility
A published translation SHALL be navigable whether or not it is `noindex`; `noindex` SHALL only make it ineligible for SEO output such as alternate links, and SHALL NOT make it missing.

#### Scenario: noindex translation
- **GIVEN** a published translation whose robots value is `noindex`
- **WHEN** translations are resolved
- **THEN** the locale is verified for navigation and flagged not SEO-eligible.

### Requirement: Resolver states
The shared resolver SHALL report each locale as exactly one of verified, missing, ambiguous or unknown, and SHALL declare missing only after a complete, fresh, successful read.

#### Scenario: Different translated slugs
- **GIVEN** translations share an identity but have different aliases
- **WHEN** resolved
- **THEN** each locale is verified with its own public URL.

#### Scenario: Missing
- **WHEN** a complete fresh read has no entry for the identity in a locale
- **THEN** that locale is missing.

#### Scenario: Stale index
- **WHEN** the current page is absent from the index or disagrees with its own metadata
- **THEN** other locales are unknown.

### Requirement: Shared resolution and caching
Language selectors and hreflang SHALL use the same resolution and one shared in-flight request, including simultaneous forced refreshes, and SHALL cache only valid complete results; transient failures SHALL NOT be cached as missing.

#### Scenario: Concurrent consumers
- **WHEN** header and footer selectors and hreflang resolve together
- **THEN** one request is made and all consumers receive identical states.

#### Scenario: Simultaneous forced refreshes
- **WHEN** several consumers force a refresh at the same time
- **THEN** they share one request, and a failed refresh keeps the previous valid data.

#### Scenario: Failure not cached
- **GIVEN** a failed resolution
- **WHEN** it is requested again
- **THEN** a new request is made.

### Requirement: Selector navigation
The language selector SHALL navigate to the verified translated article, such as Spanish to `/en-us/inspiration-guide/10-new-reasons-to-go-back-to-the-mayan-riviera` and the reverse to `/es-es/inspiration-guide/10-nuevas-razones-para-volver-a-la-riviera-maya`, and SHALL NOT navigate while loading or to unverified URLs.

#### Scenario: Verified translation
- **GIVEN** the Spanish and English US articles share an identity
- **WHEN** a reader selects the other language
- **THEN** the browser navigates to that article's public URL on the current site.

#### Scenario: Loading
- **WHEN** resolution is pending
- **THEN** no option navigates, including in single-option mode.

#### Scenario: Ambiguous or unknown
- **WHEN** a locale is ambiguous or unknown
- **THEN** its option does not navigate to an unverified URL.

### Requirement: Missing translation
The selector SHALL keep a confirmed missing translation visible but disabled with an accessible localized explanation, and MAY offer a separate, explicitly labeled link to that locale's Inspiration Guide landing page that is not presented as the translated article.

#### Scenario: Confirmed missing
- **WHEN** a locale is missing
- **THEN** its option is visible, disabled and explained, and does not link to an article.

#### Scenario: Secondary landing link
- **WHEN** the landing link is offered
- **THEN** it is labeled as the Inspiration Guide home and is distinct from the option.

### Requirement: Lookup failure and recovery
On a temporary lookup failure the selector SHALL keep the current page, show a nonblocking announced error, and offer a retry that restores normal behavior.

#### Scenario: Failure
- **WHEN** the index request fails
- **THEN** the page is preserved, an error with retry is shown, and no locale is reported missing.

#### Scenario: Recovery
- **WHEN** a retry succeeds
- **THEN** options show verified, missing or ambiguous states without a reload.

### Requirement: Alternate links
Each article SHALL expose one absolute `rel="alternate"` link per verified, SEO-eligible locale, including itself, with `es-ES`, `en-US`, `en-GB`, `fr-FR`, `de-DE` and `pt-BR`, reciprocal across the translation set, without duplicates or entries for other locales, and using absolute URLs correct for the environment.

#### Scenario: Reciprocal set
- **GIVEN** three locales share an identity
- **WHEN** each head is inspected
- **THEN** each contains the same three alternates pointing to their public URLs.

#### Scenario: Missing locale
- **WHEN** a locale is missing, ambiguous or unknown
- **THEN** no alternate is emitted for it.

#### Scenario: noindex locale
- **WHEN** a verified locale is `noindex`
- **THEN** it remains navigable but no alternate is emitted for it.

#### Scenario: Environment URLs
- **WHEN** the page runs in DEV, preproduction or production
- **THEN** alternates use that environment's canonical origin and no Author path.

### Requirement: Canonical consistency
The system SHALL NOT change the canonical link, and the self-referencing alternate SHALL equal it; a canonical that differs from an indexed path SHALL be reported but not treated as invalid.

#### Scenario: Self reference
- **WHEN** alternates are generated
- **THEN** the self-reference equals the page's canonical URL.

#### Scenario: Canonical differs from path
- **WHEN** an entry's canonical differs from its path
- **THEN** a consistency warning is reported and the entry is not discarded for that reason.

### Requirement: Hreflang preserved on failure
The system SHALL preserve existing verified hreflang when lookup fails or is incomplete and SHALL NOT add alternates from unverified data.

#### Scenario: Lookup fails
- **GIVEN** a page already has verified alternates
- **WHEN** the lookup fails
- **THEN** they remain unchanged.

### Requirement: x-default
The system SHALL preserve the current EN-US x-default policy pending SEO confirmation, and SHALL NOT replace an unavailable EN-US article with a landing page.

#### Scenario: EN-US verified
- **WHEN** a verified EN-US article exists in the set
- **THEN** every article in the set has exactly one `x-default` to it.

#### Scenario: EN-US unavailable
- **WHEN** no verified EN-US article exists
- **THEN** no landing-page x-default is generated.

### Requirement: Crawler-visible hreflang
The released solution SHALL deliver complete hreflang in a form the search crawler can see, supported by evidence; if client-side generation is insufficient, the limitation SHALL be reported and any further architectural change SHALL require approval.

#### Scenario: Evidence
- **WHEN** release readiness is assessed
- **THEN** evidence shows crawler-visible hreflang matches the verified set.

#### Scenario: Insufficient client-side delivery
- **WHEN** client-side tags are not reliably consumed
- **THEN** the limitation is reported and release is blocked until an approved alternative is in place.

### Requirement: Existing behavior preserved
The selector SHALL preserve its design, accessibility, current-language highlight, keyboard and currency interactions and authoring instrumentation, and non-article pages SHALL behave as before.

#### Scenario: Interactions
- **WHEN** readers open, close and operate the selector by keyboard or use the currency tab
- **THEN** behavior and the current-language highlight are unchanged.

#### Scenario: Non-article page
- **WHEN** the selector is used on a non-article page
- **THEN** its navigation is unchanged.
