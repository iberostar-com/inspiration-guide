// Read authored content, never the SEO title in og:title or document.title.
export default function getContentTitle(doc = document) {
  const metadataTitle = doc.querySelector('meta[name="content-title"]')?.content?.trim()
    || doc.querySelector('meta[name="jcr:title"]')?.content?.trim();
  if (metadataTitle) return metadataTitle;

  const categoryHero = doc.querySelector('main .category-hero');
  const categoryTitle = categoryHero?.querySelector('[data-aue-prop="title"]')
    || categoryHero?.querySelector(':scope > div:nth-child(2) > div:last-child');

  return categoryTitle?.textContent?.trim()
    || doc.querySelector('h1')?.textContent?.trim()
    || '';
}
