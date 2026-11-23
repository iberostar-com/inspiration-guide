# Inspiration Guide Site Structure

## AEM Content Structure

Illustrative author-side content structure for the microsite:

```text
/inspiration-guide/
  /nav
  /footer
  /404
  /home
  /category/
    /beach
    /city
    /family
  /tag/
    /wellness
    /gastronomy
    /sustainability
  /articles/
    /best-beaches-in-mallorca
    /family-hotels-in-riviera-maya
```

Stage and production map the `articles`, `category`, and `tag` folders out of
the public URL for each configured locale. For example, the Author category
`/content/inspiration-guide/es-es/inspiration-guide/category/destinos/islas-baleares.html`
is published as `/es-es/inspiration-guide/destinos/islas-baleares`. Article and
tag pages follow the same mapping. As the resulting paths can collide, retain
the correct `page-type` metadata and do not infer a type from a flattened slug.

## Required EDS Pages / Fragments

- `/inspiration-guide/nav`
  - dedicated fragment page for the microsite header
  - consumed by `blocks/header/header.js`
- `/inspiration-guide/footer`
  - dedicated fragment page for the microsite footer
  - consumed by `blocks/footer/footer.js`
- `/inspiration-guide/404`
  - authorable 404 page, one per locale, built with the `not-found` block (title, subtitle, CTA, image)
  - `404.html` loads it as the generic error page for every missing path of that locale; when it does not exist the block falls back to the locale placeholders and the default image
  - excluded from `/query-index.json` (and the sitemap) in `helix-query.yaml`
- `/inspiration-guide/home`
  - Home page
- `/{locale}/inspiration-guide/{category-path}`
  - Category landing pages, including nested categories
- `/{locale}/inspiration-guide/{tag-slug}`
  - Tag landing pages
- `/{locale}/inspiration-guide/{article-slug}`
  - Article detail pages

## Required Page Metadata

Each microsite page should expose these metadata values:

- `nav`
  - recommended value: `/inspiration-guide/nav`
- `footer`
  - recommended value: `/inspiration-guide/footer`
- `page-type`
  - one of: `home`, `category`, `tag`, `article`, `fragment`
- `inspiration-data-mode`
  - `mock` during scaffold/prototype
  - `aem` when JSON/index endpoints are ready
- `inspiration-aem-data-url`
  - optional page-level data endpoint override

These fields are now available in [`models/_page.json`](/Users/josuerodriguez/aem/projects/p84-grscms-eds-inspiration-guide/models/_page.json).

## Editorial Highlight Grid

- The Home variant displays manually selected Article Page references.
- The Default variant supports manual references, Auto by Tag, and Auto by Category.
  Auto by Tag uses the page's `article-tags` metadata or the tag in the page URL;
  without a tag context it displays all articles in the current locale. Auto by
  Category uses the block's Filter Category or the current page category, including
  articles in subcategories.
- Tag and Category variants use their respective page context when no manual
  articles are supplied. Page Size controls the initial number of articles and
  the number added by each load-more action.
- Article data comes from the locale's articles index. In Author, selected
  references use AEM content paths; the grid matches them to mapped index paths.
  In Author, a selected article missing from the index is resolved directly
  from its article page; published listings still depend on the index.
- Tag and category context for mapped pages comes from page metadata, or from the
  mapped URL when `page-type` identifies the page. Blog Split List, Editorial
  Article Grid and content grouping use this context as well. Without a type or
  taxonomy metadata, a flattened URL is not sufficient to identify the page.

## Article hreflang

[`hreflang.js`](../scripts/iberostar/hreflang.js) uses the same
[`translation-resolver.js`](../scripts/iberostar/translation-resolver.js) instance,
in-flight request and valid-only index cache as the language selector. Article
alternates use verified, SEO-eligible `seoUrl` values, never navigation paths or
locale-prefix substitution. Regional tags cover es-ES, en-US, en-GB, fr-FR, de-DE
and pt-BR. A published `noindex` article remains navigable but is excluded from
hreflang. Canonical links and non-article behavior are unchanged.

A complete resolution replaces language alternates deterministically, including
the self-reference; unrelated alternates such as RSS remain intact. Failed or
incomplete lookups preserve the head and log a warning; reinitialization retries,
and `decorateHreflang({ force: true })` refreshes the shared index. Superseded
lookups cannot apply stale metadata. If the current canonical disagrees with the
resolved SEO URL, the head is preserved with a warning instead of producing
contradictory self-references.

EN-US is the **provisional** `x-default`, pending final SEO approval. It points
only to the verified, SEO-eligible EN-US article (including its alias); missing,
ambiguous, unknown or `noindex` EN-US never falls back to a homepage.

Delivery remains client-side, invoked without awaiting it after lazy section
loading; it does not gate eager/LCP rendering. Local EDS checks against DEV
content on 2026-11-23 found identical four-link sets on the ES-ES, EN-US and
PT-BR article aliases, one automatic translation-index request per page, and no
additional requests or duplicate tags after repeated initialization. Raw HTML
contained no hreflang. Non-rendering crawlers therefore cannot discover these
tags; reliable search-crawler discovery is **not established** and remains a
mandatory pre-release gate. No server-side or sitemap architecture is added.

Focused regressions: `node --experimental-vm-modules --test tools/hreflang.test.mjs`.

For the combined regression command, current DEV evidence, environment blockers
and Google crawler-rendering evidence procedure, see the
[Phase 5 validation report](./localized-navigation-dev-validation.md).

## Header Fragment Authoring Shape

Recommended content shape for `/inspiration-guide/nav`:

1. Brand section
   - add one `header-brand` block
   - fields:
     - logo
     - logo alt
     - link
     - fallback label
2. Main navigation section
   - one top-level `ul`
   - each top-level item may contain:
     - parent link
     - nested `ul`
     - first nested item can be `Ver todos`
3. Utility blocks
   - `nav-hotels`
     - use for `Volver a Iberostar`
   - `nav-language`
     - current language + language options
   - `nav-search`
     - optional, only if search is part of the microsite scope

Important when authoring `/nav` and `/footer`:

- set `page-type = fragment`
- this prevents the global `header` and `footer` shell from being loaded while you edit the fragment page itself

## Footer Fragment Authoring Shape

Recommended content shape for `/inspiration-guide/footer`:

1. Brand section
   - logo image or brand text link
2. Hotels column
   - title in the first paragraph
   - link list in one `ul`
3. Mundo Iberostar column
   - title in the first paragraph
   - link list in one `ul`
4. Help column
   - title in the first paragraph
   - link list in one `ul`
5. Legal/meta row
   - one `ul` with inline links

Important:

- the footer block treats the first section as brand
- the last section as the legal/meta row
- every section in between is rendered as a link column

## Required Repo Files

Global shell:

- [`blocks/header/header.js`](/Users/josuerodriguez/aem/projects/p84-grscms-eds-inspiration-guide/blocks/header/header.js)
- [`blocks/header/header.css`](/Users/josuerodriguez/aem/projects/p84-grscms-eds-inspiration-guide/blocks/header/header.css)
- [`blocks/footer/footer.js`](/Users/josuerodriguez/aem/projects/p84-grscms-eds-inspiration-guide/blocks/footer/footer.js)
- [`blocks/footer/footer.css`](/Users/josuerodriguez/aem/projects/p84-grscms-eds-inspiration-guide/blocks/footer/footer.css)
- [`models/_page.json`](/Users/josuerodriguez/aem/projects/p84-grscms-eds-inspiration-guide/models/_page.json)

Current reusable nav utility blocks:

- [`blocks/nav-hotels/`](/Users/josuerodriguez/aem/projects/p84-grscms-eds-inspiration-guide/blocks/nav-hotels)
- [`blocks/nav-language/`](/Users/josuerodriguez/aem/projects/p84-grscms-eds-inspiration-guide/blocks/nav-language)
- [`blocks/nav-search/`](/Users/josuerodriguez/aem/projects/p84-grscms-eds-inspiration-guide/blocks/nav-search)

Home blocks to evolve next:

- [`blocks/hero-blog/`](/Users/josuerodriguez/aem/projects/p84-grscms-eds-inspiration-guide/blocks/hero-blog)
- [`blocks/featured-articles/`](/Users/josuerodriguez/aem/projects/p84-grscms-eds-inspiration-guide/blocks/featured-articles)
- [`blocks/topic-tag-cloud/`](/Users/josuerodriguez/aem/projects/p84-grscms-eds-inspiration-guide/blocks/topic-tag-cloud)
- [`blocks/carousel-category-gallery/`](/Users/josuerodriguez/aem/projects/p84-grscms-eds-inspiration-guide/blocks/carousel-category-gallery)
- [`blocks/editorial-highlight-grid/`](/Users/josuerodriguez/aem/projects/p84-grscms-eds-inspiration-guide/blocks/editorial-highlight-grid)
- [`blocks/grid-category-gallery/`](/Users/josuerodriguez/aem/projects/p84-grscms-eds-inspiration-guide/blocks/grid-category-gallery)
- [`blocks/lead-subscription-form/`](/Users/josuerodriguez/aem/projects/p84-grscms-eds-inspiration-guide/blocks/lead-subscription-form)

## Local Draft Files

For local development without authored content, keep draft pages under:

```text
drafts/inspiration-guide/
  nav.plain.html
  footer.plain.html
  home.plain.html
```

The `nav` and `footer` draft fragments are enough to start validating the shell locally while the AEM-authored pages are being prepared.
