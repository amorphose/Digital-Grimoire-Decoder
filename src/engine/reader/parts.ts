// The pieces a page is built from, shared by every category's layout. Each one takes data
// straight from the .grim, checks its shape as it goes and builds the page from elements and
// text nodes only. A piece that can't be read becomes one quiet line, so a single bad field
// never stops the rest of the page from showing.
import { parseInline, plainText, type Inline } from './inline';
import { categoryOf, hrefTarget, refTarget, type LinkTarget } from './links';
import type { TableColumn } from '../layouts/layout';

export interface PageContext {
  doc: Document;
  /** Whether an entry exists and its category has a page layout, so a link to it can open. */
  canOpen(id: string): boolean;
  /** Opens another entry in place. */
  open(id: string, anchor?: string): void;
  /** Scrolls the page to one of its own sections. */
  scrollTo(anchor: string): void;
  /** The address of a picture inside the .grim. */
  imageUrl(src: string): string;
  /** Shows a picture large, with its caption. */
  zoom(src: string, alt: string, caption: unknown): void;
  /**
   * Links are shown but never followed (notes carved on a tablet, a body's card): each keeps
   * where it points as `data-target`, so they can be switched on later in one place.
   */
  inert?: boolean;
  /** Links to a part of a page are shown but not followed (notes away from their page); links to pages still open. */
  inertAnchors?: boolean;
}

export const MAX_NESTING = 8;
export const UNSUPPORTED = 'This part can’t be shown yet.';

// Small shape checks, so nothing below trusts the .grim's data blindly.
export const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
export const str = (v: unknown): string => (typeof v === 'string' ? v : '');
export const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

export function el<K extends keyof HTMLElementTagNameMap>(ctx: PageContext, tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = ctx.doc.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

/** The quiet line shown in place of a part that can't be read. */
export function unsupported(ctx: PageContext): HTMLElement {
  return el(ctx, 'p', 'unsupported', UNSUPPORTED);
}

/** Runs one part's builder; if it fails on bad data, shows the quiet line instead. */
export function safely(ctx: PageContext, build: () => Node | null): Node | null {
  try {
    return build();
  } catch (err) {
    console.warn('[reader] a part could not be shown:', err);
    return unsupported(ctx);
  }
}

// ---------------------------------------------------------------- text and links

/** Text with its light formatting, as nodes. */
export function rich(ctx: PageContext, md: unknown): DocumentFragment {
  const frag = ctx.doc.createDocumentFragment();
  for (const n of parseInline(md)) frag.appendChild(inlineNode(ctx, n));
  return frag;
}

function inlineNode(ctx: PageContext, n: Inline): Node {
  if (n.t === 'text') return ctx.doc.createTextNode(n.v);
  if (n.t === 'link') return linkNode(ctx, hrefTarget(n.href), () => n.c.map((c) => inlineNode(ctx, c)));
  const e = el(ctx, n.t === 'em' ? 'em' : n.t === 'strong' ? 'strong' : 'sup');
  for (const c of n.c) e.appendChild(inlineNode(ctx, c));
  return e;
}

/**
 * A link's words, styled by where it points:
 * - another page that can open: gold, and clicking opens it
 * - another page whose category has no layout yet: a faint dotted underline, not clickable
 * - a section of this page: gold, and clicking scrolls to it
 * - a web address: the words and the address as plain text, never opened
 */
export function linkNode(ctx: PageContext, target: LinkTarget, label: () => Node[]): Node {
  if ((ctx.inert && (target.kind === 'entry' || target.kind === 'anchor')) || (ctx.inertAnchors && target.kind === 'anchor')) {
    const span = el(ctx, 'span', 'ref-inert');
    span.dataset.target = target.kind === 'entry' ? target.id + (target.anchor ? `#${target.anchor}` : '') : `#${target.anchor}`;
    span.append(...label());
    return span;
  }
  if (target.kind === 'entry') {
    if (ctx.canOpen(target.id)) {
      const a = el(ctx, 'a', 'ref');
      a.tabIndex = 0;
      a.setAttribute('role', 'link');
      a.append(...label());
      const go = () => ctx.open(target.id, target.anchor);
      a.addEventListener('click', (e) => { e.preventDefault(); go(); });
      a.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
      return a;
    }
    const span = el(ctx, 'span', 'ref-later');
    span.title = `Opens once ${titleCase(categoryOf(target.id))} has its pages`;
    span.append(...label());
    return span;
  }
  if (target.kind === 'anchor') {
    const a = el(ctx, 'a', 'ref');
    a.tabIndex = 0;
    a.setAttribute('role', 'link');
    a.append(...label());
    a.addEventListener('click', (e) => { e.preventDefault(); ctx.scrollTo(target.anchor); });
    return a;
  }
  const frag = ctx.doc.createDocumentFragment();
  const words = label();
  frag.append(...words);
  if (target.kind === 'web') {
    const said = words.map((w) => w.textContent ?? '').join('');
    if (said.trim() !== target.url) {
      frag.append(ctx.doc.createTextNode(' '));
      frag.appendChild(el(ctx, 'span', 'url', target.url));
    }
  }
  return frag;
}

const titleCase = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

// ---------------------------------------------------------------- field items

/**
 * One item of a · list, with everything the compiler keeps on it: the name (a link when it
 * has a page), its qualifier in italic brackets, ✦ when modern, and its note after a dash.
 */
export function item(ctx: PageContext, it: unknown): Node {
  if (typeof it === 'string') return rich(ctx, it);
  if (!isObj(it)) throw new Error('item is not an object');
  // A citation: its text, as written.
  if (typeof it.text === 'string' && typeof it.name !== 'string') {
    const cite = el(ctx, 'span', 'item cite');
    cite.appendChild(rich(ctx, it.text));
    if (it.modern === true) cite.appendChild(el(ctx, 'span', 'modern', ' ✦'));
    return cite;
  }
  // A relation and the ones it names: "mother of Eros, Phobos and Harmonia (or ...)".
  if (typeof it.relation === 'string' && Array.isArray(it.members)) return relation(ctx, it);
  const span = el(ctx, 'span', 'item');
  const name = str(it.name);
  span.appendChild(linkNode(ctx, refTarget(it.ref), () => [ctx.doc.createTextNode(name)]));
  if (str(it.qualifier)) {
    span.append(' ');
    span.appendChild(el(ctx, 'em', 'qualifier', `(${str(it.qualifier)})`));
  }
  if (it.modern === true) span.appendChild(el(ctx, 'span', 'modern', ' ✦'));
  if (str(it.note)) {
    span.append(' — ');
    span.appendChild(rich(ctx, it.note));
  }
  return span;
}

/**
 * A relation: its words, then the ones it names, each a link when it has a page, joined as a
 * sentence would join them ("A", "A and B", "A, B and C"), then its qualifier in italic.
 */
function relation(ctx: PageContext, it: Record<string, unknown>): Node {
  const span = el(ctx, 'span', 'item relation');
  if (str(it.relation)) span.append(`${str(it.relation)} `);
  const members = arr(it.members).filter(isObj).filter((m) => str(m.name));
  members.forEach((m, i) => {
    if (i) span.append(i === members.length - 1 ? ' and ' : ', ');
    const b = el(ctx, 'strong', 'member');
    b.appendChild(linkNode(ctx, refTarget(m.ref), () => [ctx.doc.createTextNode(str(m.name))]));
    span.appendChild(b);
  });
  if (str(it.qualifier)) {
    span.append(' ');
    const q = el(ctx, 'em', 'qualifier');
    q.appendChild(rich(ctx, str(it.qualifier)));
    span.appendChild(q);
  }
  return span;
}

/** Items joined by a gold middle dot, as on the markdown pages. */
export function items(ctx: PageContext, list: unknown): HTMLElement {
  const span = el(ctx, 'span', 'items');
  arr(list).forEach((it, i) => {
    if (i) span.appendChild(el(ctx, 'span', 'sep', ' · '));
    span.appendChild(safely(ctx, () => item(ctx, it)) ?? ctx.doc.createTextNode(''));
  });
  return span;
}

/** A value that may be a list of items, one named item (a house's natural sign) or a piece of text. */
export function value(ctx: PageContext, v: unknown): Node | null {
  if (Array.isArray(v)) return v.length ? items(ctx, v) : null;
  if (typeof v === 'string') return v ? rich(ctx, v) : null;
  if (isObj(v) && str(v.name)) return items(ctx, [v]);
  return null;
}

/** Label and value pairs, such as the header's facts or Correspondences. Empty rows are left out. */
export function labeled(ctx: PageContext, rows: [string, unknown][], cls = 'labeled'): HTMLElement | null {
  const dl = el(ctx, 'dl', cls);
  for (const [label, v] of rows) {
    const node = safely(ctx, () => value(ctx, v));
    if (!node) continue;
    const row = el(ctx, 'div', 'row');
    const dd = el(ctx, 'dd');
    dd.appendChild(node);
    row.append(el(ctx, 'dt', undefined, label), dd);
    dl.appendChild(row);
  }
  return dl.childElementCount ? dl : null;
}

/**
 * Every row of an object field, in its own order, each labelled from its key ("sacred_trees"
 * is "Sacred trees"), so a page shows whatever rows it has without a list of them in code.
 */
export function rowsOfField(data: unknown): [string, unknown][] {
  if (!isObj(data)) return [];
  return Object.entries(data).map(([key, v]) => {
    const words = key.replace(/[_-]+/g, ' ').trim();
    return [words.charAt(0).toUpperCase() + words.slice(1), v];
  });
}

/** Small print under a part, such as the line on what ✦ marks. Nothing when there is none. */
export function footnote(ctx: PageContext, text: unknown): HTMLElement | null {
  if (typeof text !== 'string' || !text.trim()) return null;
  const p = el(ctx, 'p', 'note footnote');
  p.appendChild(rich(ctx, text));
  return p;
}

/** One item a line, with a gold diamond before each. Items that can't be read are left out. */
export function lines(ctx: PageContext, list: unknown): HTMLElement | null {
  const ul = el(ctx, 'ul', 'bullets lines');
  for (const it of arr(list)) {
    if (typeof it === 'string' && !it.trim()) continue;
    const node = safely(ctx, () => item(ctx, it));
    if (!node) continue;
    const li = el(ctx, 'li');
    li.appendChild(node);
    ul.appendChild(li);
  }
  return ul.childElementCount ? ul : null;
}

/**
 * Epithets: each one's words in italic with its source beside them, its original beneath in
 * the reading face (Greek, Coptic, any script the theme's book face covers, wrapping and never
 * cut), and its note under that in small type. An epithet with neither words nor original is
 * left out.
 */
export function epithets(ctx: PageContext, list: unknown): HTMLElement | null {
  const box = el(ctx, 'div', 'epithets');
  for (const e of arr(list)) {
    const row = safely(ctx, () => {
      if (!isObj(e)) throw new Error('epithet is not an object');
      if (!str(e.epithet) && !str(e.original)) return null;
      const row = el(ctx, 'div', 'epithet');
      const words = el(ctx, 'div', 'words');
      if (str(e.epithet)) {
        const em = el(ctx, 'em', 'name');
        em.appendChild(rich(ctx, e.epithet));
        words.appendChild(em);
      }
      if (str(e.original)) words.appendChild(el(ctx, 'div', 'orig', str(e.original)));
      if (str(e.note)) {
        const note = el(ctx, 'div', 'note');
        note.appendChild(rich(ctx, e.note));
        words.appendChild(note);
      }
      row.appendChild(words);
      const src = el(ctx, 'div', 'source');
      if (str(e.source)) src.appendChild(rich(ctx, e.source));
      row.appendChild(src);
      return row;
    });
    if (row) box.appendChild(row);
  }
  return box.childElementCount ? box : null;
}

/**
 * Rows of a two-column table whose left side names something (Materials, Operations): the
 * name, or each of several names when the row names more than one, then its description.
 */
export function named(ctx: PageContext, rows: unknown): HTMLElement | null {
  const list = arr(rows);
  if (!list.length) return null;
  const dl = el(ctx, 'dl', 'named');
  for (const r of list) {
    const row = el(ctx, 'div', 'row');
    const built = safely(ctx, () => {
      if (!isObj(r)) throw new Error('row is not an object');
      const dt = el(ctx, 'dt');
      const members = arr(r.members);
      dt.appendChild(members.length ? items(ctx, members) : linkNode(ctx, refTarget(r.ref), () => [ctx.doc.createTextNode(str(r.name))]));
      const dd = el(ctx, 'dd');
      dd.appendChild(rich(ctx, r.description));
      row.append(dt, dd);
      return row;
    });
    if (built) dl.appendChild(built);
  }
  return dl;
}

/**
 * A two-column table from a list of objects: each one's `labelKey` on the left, in bold, and
 * its `itemsKey` (a list, or text) on the right, joined by middle dots. Rows that can't be
 * read are left out; with none left, nothing.
 */
export function pairs(ctx: PageContext, list: unknown, labelKey: string, itemsKey: string): HTMLElement | null {
  const rows = arr(list).filter(isObj);
  const table = el(ctx, 'table', 'pairs');
  const body = table.appendChild(el(ctx, 'tbody'));
  for (const r of rows) {
    const label = r[labelKey];
    if (typeof label !== 'string' && typeof label !== 'number') continue;
    const right = safely(ctx, () => value(ctx, r[itemsKey]));
    const tr = el(ctx, 'tr');
    const th = el(ctx, 'th');
    th.scope = 'row';
    th.appendChild(rich(ctx, String(label)));
    const td = el(ctx, 'td');
    if (right) td.appendChild(right);
    tr.append(th, td);
    body.appendChild(tr);
  }
  if (!body.childElementCount) return null;
  const wrap = el(ctx, 'div', 'table-wrap');
  wrap.appendChild(table);
  return wrap;
}

/**
 * A table from a list of objects, as the markdown page draws it (a sign's Decans): a heading
 * row, then one row each, the first column in bold as the row's label. A cell is text, a
 * number with its unit, a range of two numbers ("0°–10°"), a named item or a list of them;
 * one that can't be read stays empty. With no rows, nothing.
 */
export function table(ctx: PageContext, list: unknown, columns: TableColumn[]): HTMLElement | null {
  const rows = arr(list).filter(isObj);
  if (!rows.length || !columns.length) return null;
  const t = el(ctx, 'table', 'grid');
  const head = t.appendChild(el(ctx, 'thead')).appendChild(el(ctx, 'tr'));
  for (const c of columns) { const th = el(ctx, 'th', undefined, c.heading); th.scope = 'col'; head.appendChild(th); }
  const body = t.appendChild(el(ctx, 'tbody'));
  for (const r of rows) {
    const tr = el(ctx, 'tr');
    columns.forEach((c, i) => {
      const cell = el(ctx, i ? 'td' : 'th');
      if (!i) (cell as HTMLTableCellElement).scope = 'row';
      const node = safely(ctx, () => cellValue(ctx, r, c));
      if (node) cell.appendChild(node);
      tr.appendChild(cell);
    });
    body.appendChild(tr);
  }
  const wrap = el(ctx, 'div', 'table-wrap');
  wrap.appendChild(t);
  return wrap;
}

function cellValue(ctx: PageContext, r: Record<string, unknown>, c: TableColumn): Node | null {
  const num = (v: unknown): string | null => (typeof v === 'number' && Number.isFinite(v) ? `${v}${c.unit ?? ''}` : null);
  const v = r[c.key];
  if (c.to) {
    const a = num(v), b = num(r[c.to]);
    return a !== null && b !== null ? ctx.doc.createTextNode(`${a}–${b}`) : a !== null ? ctx.doc.createTextNode(a) : null;
  }
  const n = num(v);
  if (n !== null) return ctx.doc.createTextNode(n);
  if (c.format === 'date' && typeof v === 'string') { const d = longDate(v); if (d) return ctx.doc.createTextNode(d); }
  return value(ctx, v);
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** A yyyy-mm-dd date as words ("2026-10-06": "October 6, 2026"); null for anything else. */
export function longDate(v: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v.trim());
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return `${MONTHS[mo - 1]} ${d}, ${y}`;
}

/**
 * Photos side by side, wrapping onto new lines, each in its frame with its caption beneath
 * (as markdown). A click shows one large; one that can't be read is left out, and once none
 * is left the whole section goes with it, heading and all. Nothing for an empty list.
 */
export function gallery(ctx: PageContext, list: unknown): HTMLElement | null {
  const wrap = el(ctx, 'div', 'gallery');
  for (const it of arr(list)) {
    if (!isObj(it)) continue;
    const fig = figure(ctx, it.src, it.alt, it.caption, 'gallery-photo');
    if (!fig) continue;
    fig.querySelector('img')?.addEventListener('error', () => {
      fig.remove();
      if (!wrap.querySelector('.gallery-photo')) (wrap.closest('section') ?? wrap).remove();
    }, { once: true });
    wrap.appendChild(fig);
  }
  return wrap.childElementCount ? wrap : null;
}

/**
 * Names with their glosses, run together with " · " as the page writes them (a sign's Stars):
 * each name (a link when it has a page), its meaning in italic quotes, then its description,
 * after commas. Items without a name are left out; with none, nothing.
 */
export function glossed(ctx: PageContext, list: unknown): HTMLElement | null {
  const span = el(ctx, 'p', 'items glossed');
  for (const it of arr(list)) {
    if (!isObj(it) || !str(it.name)) continue;
    const built = safely(ctx, () => {
      const one = el(ctx, 'span', 'item');
      one.appendChild(linkNode(ctx, refTarget(it.ref), () => [ctx.doc.createTextNode(str(it.name))]));
      if (str(it.meaning)) {
        one.append(', ');
        const em = el(ctx, 'em');
        em.append('“');
        em.appendChild(rich(ctx, it.meaning));
        em.append('”');
        one.appendChild(em);
      }
      if (str(it.description)) { one.append(', '); one.appendChild(rich(ctx, it.description)); }
      return one;
    });
    if (!built) continue;
    if (span.childNodes.length) span.appendChild(el(ctx, 'span', 'sep', ' · '));
    span.appendChild(built);
  }
  return span.childNodes.length ? span : null;
}

/**
 * Key sources: one block, as the page writes them, the citations run together with " · "
 * between them, ✦ on modern ones.
 */
export function sources(ctx: PageContext, list: unknown): HTMLElement | null {
  const built: Node[] = [];
  for (const c of arr(list)) {
    const one = safely(ctx, () => {
      const text = isObj(c) ? c.text : c;
      if (typeof text !== 'string') throw new Error('citation has no text');
      const frag = rich(ctx, text);
      if (isObj(c) && c.modern === true) frag.appendChild(el(ctx, 'span', 'modern', ' ✦'));
      return frag;
    });
    if (one) built.push(one);
  }
  if (!built.length) return null;
  const p = el(ctx, 'p', 'sources');
  built.forEach((frag, i) => {
    if (i) p.appendChild(el(ctx, 'span', 'sep', ' · '));
    const cite = el(ctx, 'span', 'cite');
    cite.appendChild(frag);
    p.appendChild(cite);
  });
  return p;
}

// ---------------------------------------------------------------- prose blocks

/** A run of prose blocks, of every kind the compiler writes, nested up to MAX_NESTING deep. */
export function blocks(ctx: PageContext, list: unknown, depth = 0): DocumentFragment {
  const frag = ctx.doc.createDocumentFragment();
  if (depth > MAX_NESTING) { frag.appendChild(unsupported(ctx)); return frag; }
  for (const b of arr(list)) {
    const node = safely(ctx, () => block(ctx, b, depth));
    if (node) frag.appendChild(node);
  }
  return frag;
}

function block(ctx: PageContext, b: unknown, depth: number): Node | null {
  if (!isObj(b)) throw new Error('block is not an object');
  switch (b.type) {
    case 'paragraph': {
      const p = el(ctx, 'p');
      if (Array.isArray(b.segments)) {
        for (const seg of b.segments) {
          if (!isObj(seg)) continue;
          if (str(seg.n)) p.appendChild(el(ctx, 'sup', 'marker', str(seg.n)));
          p.appendChild(rich(ctx, seg.text));
          p.append(' ');
        }
      } else p.appendChild(rich(ctx, b.text));
      return p;
    }
    case 'list': {
      const list = el(ctx, b.ordered === true ? 'ol' : 'ul', b.ordered === true ? 'steps' : 'bullets');
      for (const it of arr(b.items)) {
        const li = el(ctx, 'li');
        const paras = str(it).split(/\n\s*\n/);
        if (paras.length === 1) li.appendChild(rich(ctx, paras[0]));
        else for (const para of paras) { const p = el(ctx, 'p'); p.appendChild(rich(ctx, para)); li.appendChild(p); }
        list.appendChild(li);
      }
      return list;
    }
    case 'verse': {
      const v = el(ctx, 'div', 'verse');
      for (const line of arr(b.lines)) {
        if (!isObj(line)) continue;
        const row = el(ctx, 'div', 'line');
        row.appendChild(el(ctx, 'span', 'n', str(line.n)));
        const t = el(ctx, 'span', 't');
        t.appendChild(rich(ctx, line.text));
        row.appendChild(t);
        v.appendChild(row);
      }
      return v;
    }
    case 'quote': {
      const q = el(ctx, 'blockquote');
      q.appendChild(blocks(ctx, b.blocks, depth + 1));
      return q;
    }
    case 'table': {
      const table = el(ctx, 'table');
      const header = arr(b.header);
      if (header.length && header.some((h) => str(h))) {
        const tr = el(ctx, 'tr');
        for (const h of header) { const th = el(ctx, 'th'); th.appendChild(rich(ctx, h)); tr.appendChild(th); }
        table.appendChild(el(ctx, 'thead')).appendChild(tr);
      }
      const body = table.appendChild(el(ctx, 'tbody'));
      for (const r of arr(b.rows)) {
        const tr = el(ctx, 'tr');
        for (const cell of arr(r)) { const td = el(ctx, 'td'); td.appendChild(rich(ctx, cell)); tr.appendChild(td); }
        body.appendChild(tr);
      }
      const wrap = el(ctx, 'div', 'table-wrap');
      wrap.appendChild(table);
      return wrap;
    }
    case 'image':
      return figure(ctx, b.src, b.alt, b.caption, 'inline');
    case 'note': {
      const p = el(ctx, 'p', 'note');
      if (str(b.marker)) p.appendChild(el(ctx, 'sup', undefined, str(b.marker)));
      p.appendChild(rich(ctx, b.text));
      return p;
    }
    case 'collapsible': {
      const d = el(ctx, 'details');
      const s = el(ctx, 'summary');
      s.appendChild(rich(ctx, b.label));
      d.append(s, blocks(ctx, b.blocks, depth + 1));
      return d;
    }
    case 'original':
      return original(ctx, b, depth);
    default:
      return unsupported(ctx);
  }
}

/** Original-language text, plainly for now: the side-by-side layout comes with Texts. */
export function original(ctx: PageContext, o: unknown, depth = 0): HTMLElement {
  if (!isObj(o)) throw new Error('original is not an object');
  const d = el(ctx, 'details', 'original');
  const label = [str(o.language), str(o.range)].filter(Boolean).join(' · ');
  d.appendChild(el(ctx, 'summary', undefined, label || 'Original'));
  d.appendChild(blocks(ctx, o.blocks, depth + 1));
  return d;
}

/** A picture with its caption. Clicking shows it large. A picture that can't be read shows the emblem. */
export function figure(ctx: PageContext, src: unknown, alt: unknown, caption: unknown, cls: string): HTMLElement | null {
  if (typeof src !== 'string' || !src) return null;
  const fig = el(ctx, 'figure', cls);
  const img = el(ctx, 'img');
  img.alt = str(alt);
  img.draggable = false;
  img.addEventListener('error', () => { img.src = EMBLEM; fig.classList.add('missing'); }, { once: true });
  img.src = ctx.imageUrl(src);
  img.addEventListener('click', () => { if (!fig.classList.contains('missing')) ctx.zoom(src, str(alt), caption); });
  fig.appendChild(img);
  if (str(caption)) {
    const cap = el(ctx, 'figcaption');
    cap.appendChild(rich(ctx, caption));
    fig.appendChild(cap);
  }
  return fig;
}

export { plainText };

/** Shown when a picture is missing or can't be read. */
export const EMBLEM = 'data:image/svg+xml,' + encodeURIComponent(
  "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'><circle cx='32' cy='32' r='31' fill='#2a2036'/>"
  + "<circle cx='32' cy='32' r='27' fill='none' stroke='#c9a45c' stroke-width='1.5'/>"
  + "<path d='M32 12l3.6 16.4L52 32l-16.4 3.6L32 52l-3.6-16.4L12 32l16.4-3.6z' fill='#e7c47a'/></svg>");
