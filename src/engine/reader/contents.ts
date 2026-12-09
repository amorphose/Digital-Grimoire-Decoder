// What the grimoire's pages say for one collection: its header from the README (title,
// summary, tradition, short facts, intro and picture), its contents by group with each text's
// note, then the rest of the README section by section. The book lays this out over as many
// pages as it needs (popbook.ts); nothing here knows about pages.
import type { Collection } from '../grimoire';
import { el, figure, items, labeled, linkNode, rich, safely, str, type PageContext } from './parts';
import { proseSection } from './page';

export function buildCollection(ctx: PageContext, c: Collection): HTMLElement {
  const root = el(ctx, 'div', 'page-content book-content');

  const head = el(ctx, 'header', 'book-head');
  head.appendChild(el(ctx, 'h1', undefined, c.title));
  if (c.summary) head.appendChild(el(ctx, 'p', 'tagline')).appendChild(rich(ctx, c.summary));
  if (c.traditions?.length) head.appendChild(el(ctx, 'p', 'traditions')).appendChild(items(ctx, c.traditions));
  const facts = safely(ctx, () => labeled(ctx, c.fields.map((f) => [f.label, f.items]), 'facts'));
  if (facts) head.appendChild(facts);
  root.appendChild(head);

  for (const para of c.intro) root.appendChild(el(ctx, 'p', 'intro')).appendChild(rich(ctx, para));
  if (c.image) {
    const fig = safely(ctx, () => figure(ctx, c.image!.src, c.image!.alt, c.image!.caption, 'book-figure'));
    if (fig) root.appendChild(fig);
  }

  const contents = el(ctx, 'section', 'book-contents');
  contents.appendChild(el(ctx, 'h2')).appendChild(el(ctx, 'span', undefined, 'Contents'));
  for (const group of c.contents) {
    if (group.name) contents.appendChild(el(ctx, 'h3', undefined, group.name));
    const list = el(ctx, 'ul', 'entries');
    for (const { entry, note } of group.entries) {
      const li = el(ctx, 'li', 'entry');
      li.dataset.id = entry.id;
      const title = el(ctx, 'span', 'entry-title');
      title.appendChild(linkNode(ctx, { kind: 'entry', id: entry.id }, () => [ctx.doc.createTextNode(str(entry.title))]));
      li.appendChild(title);
      if (note) li.appendChild(el(ctx, 'span', 'entry-note')).appendChild(rich(ctx, note));
      list.appendChild(li);
    }
    contents.appendChild(list);
  }
  root.appendChild(contents);

  for (const s of c.body) {
    if (!s || typeof s !== 'object') continue;
    const node = safely(ctx, () => proseSection(ctx, s as Record<string, unknown>));
    if (node) root.appendChild(node);
  }
  // Marks the end, so the book can count its pages.
  root.appendChild(el(ctx, 'div', 'book-end'));
  return root;
}
