function getRichTextElement(row) {
  if (row.matches?.('[data-aue-prop="text"]')) return row;
  return row.querySelector?.('[data-aue-prop="text"]') || null;
}

/**
 * Wraps each table in a horizontal scroll container so that only the table
 * scrolls on narrow viewports and the preceding heading stays in place.
 * @param {Element} article The rendered article element
 */
function wrapTables(article) {
  article.querySelectorAll('table').forEach((table) => {
    if (table.parentElement.classList.contains('editorial-article-content-table-scroll')) return;

    const scroller = document.createElement('div');
    scroller.className = 'editorial-article-content-table-scroll';
    table.before(scroller);
    scroller.append(table);
  });
}

export default function decorate(block) {
  [...block.children].forEach((row) => {
    row.classList.add('editorial-article-content-row');
    const richText = getRichTextElement(row);
    const contents = richText ? [richText] : [...row.children];
    contents.forEach((content) => {
      content.classList.add('editorial-article-content-rendered');
      if (!content.children.length && content.textContent.trim()) {
        const paragraph = document.createElement('p');
        paragraph.append(...content.childNodes);
        content.append(paragraph);
      }
    });
  });

  wrapTables(block);
}
