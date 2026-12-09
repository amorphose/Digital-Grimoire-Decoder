// What the book's pages say for a system with a README of rows (Numerology): the whole README,
// as a Texts collection's book shows its README. Its title, tagline, tradition and facts; its
// intro; the system's picture from the category's README with its note there; its own header
// picture; then every part in order, with the index where it stood (the `{type: "contents"}`
// block): a table with one row per item and one cell per line, under the index's column
// headings when it has them. A system with no README gets its title, its picture and a plain
// list of its pages. The book lays this out over as many pages as it needs (popbook.ts).
import type { Readme, ReadmeItem, System } from '../grimoire';
import { arr, blocks, el, figure, isObj, items, labeled, linkNode, rich, safely, str, type PageContext } from './parts';
import { proseSection, slug } from './page';
import { isContents } from '../scrollgrid';

/** How the README's index is set: a table of rows, unless the caller sets it otherwise (a journal's entries). */
export type IndexBuilder = (ctx: PageContext, readme: Readme) => HTMLElement | null;

export function buildReadme(ctx: PageContext, system: System, setIndex: IndexBuilder = index, cls = 'readme-book'): HTMLElement {
  const readme = system.readme;
  const root = el(ctx, 'div', `page-content book-content ${cls}`);

  const head = el(ctx, 'header', 'book-head');
  head.appendChild(el(ctx, 'h1', undefined, readme?.title ?? system.title));
  if (readme?.summary) head.appendChild(el(ctx, 'p', 'tagline')).appendChild(rich(ctx, readme.summary));
  if (readme?.traditions?.length) head.appendChild(el(ctx, 'p', 'traditions')).appendChild(items(ctx, readme.traditions));
  const facts = readme ? safely(ctx, () => labeled(ctx, readme.fields.map((f) => [f.label, f.items]), 'facts')) : null;
  if (facts) head.appendChild(facts);
  root.appendChild(head);

  for (const para of readme?.intro ?? []) root.appendChild(el(ctx, 'p', 'intro')).appendChild(rich(ctx, para));
  const cover = system.cover?.image;
  if (cover) {
    const fig = safely(ctx, () => figure(ctx, cover.src, cover.alt, system.cover!.notes.join(' ') || cover.caption, 'book-figure cover'));
    if (fig) root.appendChild(fig);
  }
  if (readme?.image) {
    const image = readme.image;
    const fig = safely(ctx, () => figure(ctx, image.src, image.alt, image.caption, 'book-figure'));
    if (fig) root.appendChild(fig);
  }

  if (!readme) root.appendChild(pageList(ctx, system));
  else {
    let placed = false;
    for (const s of readme.body) {
      if (!isObj(s)) continue;
      const list = arr(s.blocks);
      const at = placed ? -1 : list.findIndex(isContents);
      if (at < 0) {
        const node = safely(ctx, () => proseSection(ctx, { ...s, blocks: list.filter((b) => !isContents(b)) }));
        if (node) root.appendChild(node);
        continue;
      }
      placed = true;
      const node = safely(ctx, () => indexSection(ctx, readme, s, list, at, setIndex));
      if (node) root.appendChild(node);
    }
    if (!placed) {
      const node = safely(ctx, () => setIndex(ctx, readme));
      if (node) root.appendChild(node);
    }
  }
  // Marks the end, so the book can count its pages.
  root.appendChild(el(ctx, 'div', 'book-end'));
  return root;
}

/** The part that holds the index: its heading, what comes before the index, the index, then the rest. */
function indexSection(ctx: PageContext, readme: Readme, s: Record<string, unknown>, list: unknown[], at: number, setIndex: IndexBuilder): HTMLElement {
  const sec = el(ctx, 'section');
  sec.dataset.anchor = str(s.anchor) || slug(str(s.heading));
  if (str(s.heading)) sec.appendChild(el(ctx, 'h2')).appendChild(el(ctx, 'span', undefined, str(s.heading)));
  sec.appendChild(blocks(ctx, list.slice(0, at)));
  const table = setIndex(ctx, readme);
  if (table) sec.appendChild(table);
  sec.appendChild(blocks(ctx, list.slice(at + 1).filter((b) => !isContents(b))));
  for (const sub of arr(s.subsections)) {
    const node = safely(ctx, () => {
      if (!isObj(sub)) throw new Error('subsection is not an object');
      const wrap = el(ctx, 'div', 'subsection');
      wrap.dataset.anchor = str(sub.anchor) || slug(str(sub.heading));
      wrap.appendChild(el(ctx, 'h3', undefined, str(sub.heading)));
      wrap.appendChild(blocks(ctx, sub.blocks));
      return wrap;
    });
    if (node) sec.appendChild(node);
  }
  return sec;
}

/** The index as a table: a row per item, a cell per line; a named group gets a row of its own. */
export function index(ctx: PageContext, readme: Readme): HTMLElement | null {
  const width = Math.max(1, readme.columns.length, ...readme.contents.flatMap((g) => g.items.map((it) => it.text.length)));
  const table = el(ctx, 'table', 'readme-index');
  if (readme.columns.some(Boolean)) {
    const tr = el(ctx, 'tr');
    for (const c of readme.columns) { const th = el(ctx, 'th'); th.appendChild(rich(ctx, c)); tr.appendChild(th); }
    table.appendChild(el(ctx, 'thead')).appendChild(tr);
  }
  const body = table.appendChild(el(ctx, 'tbody'));
  for (const g of readme.contents) {
    if (g.name) {
      const tr = el(ctx, 'tr', 'group');
      const td = el(ctx, 'td', undefined, g.name);
      td.colSpan = width;
      tr.appendChild(td);
      body.appendChild(tr);
    }
    for (const it of g.items) body.appendChild(row(ctx, it, width));
  }
  if (!body.childElementCount) return null;
  const wrap = el(ctx, 'div', 'table-wrap');
  wrap.appendChild(table);
  return wrap;
}

function row(ctx: PageContext, it: ReadmeItem, width: number): HTMLElement {
  const tr = el(ctx, 'tr', 'entry');
  if (it.id) tr.dataset.id = it.id;
  it.text.forEach((line, i) => {
    const td = el(ctx, 'td');
    td.appendChild(rich(ctx, line));
    if (i === it.text.length - 1 && it.text.length < width) td.colSpan = width - i;
    tr.appendChild(td);
  });
  return tr;
}

/** A system with no README: its pages, one a line, each a link. */
function pageList(ctx: PageContext, system: System): HTMLElement {
  const sec = el(ctx, 'section', 'book-contents');
  const list = el(ctx, 'ul', 'entries');
  for (const e of system.entries) {
    const li = el(ctx, 'li', 'entry');
    li.dataset.id = e.id;
    const title = el(ctx, 'span', 'entry-title');
    title.appendChild(linkNode(ctx, { kind: 'entry', id: e.id }, () => [ctx.doc.createTextNode(str(e.title))]));
    li.appendChild(title);
    list.appendChild(li);
  }
  if (!system.entries.length) list.appendChild(el(ctx, 'li', 'entry empty', 'Nothing here yet.'));
  sec.appendChild(list);
  return sec;
}
