// One entry's page: the header, then each section in the order its markdown page gives them
// (the entry's `sections` list). A section comes from a field when the category's layout names
// it, otherwise from the entry's prose. Nothing is invented: a section with nothing in it has
// no heading, and prose the list doesn't mention still shows, at the end.
import type { Entry } from '../grimoire';
import type { Layout, SectionPart } from '../layouts/layout';
import { arr, blocks, el, epithets, figure, footnote, gallery, glossed, isObj, labeled, linkNode, lines, named, original, items, pairs, rich, rowsOfField, safely, sources, str, table, type PageContext } from './parts';

/** Builds the page. Never throws: a part that fails shows a quiet line instead. */
export function buildPage(ctx: PageContext, entry: Entry, layout: Layout): HTMLElement {
  const page = el(ctx, 'div', 'page-content');
  page.appendChild(safely(ctx, () => header(ctx, entry, layout)) ?? el(ctx, 'div'));

  const body = arr(entry.body).filter(isObj);
  const used = new Set<Record<string, unknown>>();
  const order = arr(entry.sections).filter((s): s is string => typeof s === 'string');
  for (const heading of order) {
    const part = layout.sections[heading];
    let node: Node | null;
    if (part) node = safely(ctx, () => fieldSection(ctx, entry, heading, part));
    else {
      const prose = body.find((s) => s.heading === heading && !used.has(s));
      if (prose) used.add(prose);
      if (prose && layout.contents && heading === 'Contents') node = safely(ctx, () => contentsSection(ctx, prose, body));
      else node = prose ? safely(ctx, () => proseSection(ctx, prose)) : null;
    }
    if (node) page.appendChild(node);
  }
  for (const prose of body) {
    if (!used.has(prose)) { const node = safely(ctx, () => proseSection(ctx, prose)); if (node) page.appendChild(node); }
  }
  return page;
}

/** The header: the picture on the right; the title, tradition and short facts on the left. */
function header(ctx: PageContext, entry: Entry, layout: Layout): HTMLElement {
  const head = el(ctx, 'header', 'page-head');
  const image = isObj(entry.image) ? entry.image : null;
  const fig = image ? figure(ctx, image.src, image.alt, image.caption, 'portrait') : null;
  const share = layout.header?.picture;
  if (fig && typeof share === 'number' && share > 0 && share < 1) fig.style.setProperty('--portrait', `${Math.round(share * 1000) / 10}%`);
  if (fig) head.appendChild(fig);
  const text = el(ctx, 'div', 'head-text');
  const h1 = text.appendChild(el(ctx, 'h1', undefined, str(entry.title)));
  // A sign's or planet's symbol after its name, as the markdown title writes it ("Leo ♌︎"),
  // always as text, never as a coloured emoji.
  const glyph = layout.header?.glyph ? str(entry[layout.header.glyph]).trim() : '';
  if (glyph) { h1.append(' '); h1.appendChild(el(ctx, 'span', 'title-glyph', glyph.replace(/\uFE0F/g, '') + '\uFE0E')); }
  const incipit = layout.header?.incipit ? entry[layout.header.incipit] : null;
  if (isObj(incipit) && str(incipit.original)) {
    const line = el(ctx, 'p', 'incipit');
    line.appendChild(el(ctx, 'span', 'orig', str(incipit.original)));
    // Meanings that are one name's alternatives read "A" or "B"; meanings taken together, "A", "B".
    const between = incipit.meanings_are === 'alternatives' ? ' or ' : incipit.meanings_are === 'together' ? ', ' : ' · ';
    arr(incipit.meanings).filter((x): x is string => typeof x === 'string' && !!x).forEach((m, i) => {
      line.appendChild(el(ctx, 'span', i ? 'sep join' : 'sep', i ? between : ' · '));
      const em = el(ctx, 'em');
      em.append('“');
      em.appendChild(rich(ctx, m));
      em.append('”');
      line.appendChild(em);
    });
    text.appendChild(line);
  }
  const summary = layout.header?.summary ? entry[layout.header.summary] : null;
  if (typeof summary === 'string' && summary) text.appendChild(el(ctx, 'p', 'tagline')).appendChild(rich(ctx, summary));
  const traditions = arr(entry.traditions);
  if (traditions.length) {
    const line = el(ctx, 'p', 'traditions');
    line.appendChild(items(ctx, traditions));
    text.appendChild(line);
  }
  const facts = labeled(ctx, layout.facts.map(([label, field]) => [label, entry[field]]), 'facts');
  if (facts) text.appendChild(facts);
  head.appendChild(text);
  head.appendChild(el(ctx, 'div', 'flourish'));
  return head;
}

function section(ctx: PageContext, heading: string, anchor: string, content: Node): HTMLElement {
  const sec = el(ctx, 'section');
  sec.dataset.anchor = anchor || slug(heading);
  const h = el(ctx, 'h2');
  h.appendChild(el(ctx, 'span', undefined, heading));
  sec.append(h, content);
  return sec;
}

function fieldSection(ctx: PageContext, entry: Entry, heading: string, part: SectionPart): HTMLElement | null {
  const data = entry[part.field];
  let content: Node | null = null;
  if (part.part === 'labeled') {
    const rows = !isObj(data) ? null : part.rows === 'all' ? labeled(ctx, rowsOfField(data)) : labeled(ctx, part.rows.map(([label, key]) => [label, data[key]]));
    // The footnote speaks of the rows, so it only shows under them.
    const note = rows && part.footnote ? footnote(ctx, entry[part.footnote]) : null;
    if (rows && note) { const frag = ctx.doc.createDocumentFragment(); frag.append(rows, note); content = frag; } else content = rows;
  }
  else if (part.part === 'list') content = lines(ctx, data);
  else if (part.part === 'epithets') content = epithets(ctx, data);
  else if (part.part === 'named') content = named(ctx, data);
  else if (part.part === 'items') content = arr(data).length ? items(ctx, data) : null;
  else if (part.part === 'sources') content = sources(ctx, data);
  else if (part.part === 'pairs') content = pairs(ctx, data, part.label, part.items);
  else if (part.part === 'table') content = table(ctx, data, part.columns);
  else if (part.part === 'glossed') content = glossed(ctx, data);
  else if (part.part === 'gallery') content = gallery(ctx, data);
  else if (part.part === 'citations') content = isObj(data) ? labeled(ctx, part.rows.map(([label, key]) => [label === '*' ? originalLabel(entry) : label, data[key]]), 'labeled citations') : null;
  return content ? section(ctx, heading, slug(heading), content) : null;
}

export function proseSection(ctx: PageContext, s: Record<string, unknown>): HTMLElement | null {
  const content = ctx.doc.createDocumentFragment();
  // A short poem with its original for the whole section: the two side by side, line for line.
  const poem = isObj(s.original) && !str(s.original.range) && arr(s.blocks).some((b) => isObj(b) && b.type === 'verse');
  const pair = poem ? safely(ctx, () => parallel(ctx, s.blocks, s.original as Record<string, unknown>)) : null;
  if (pair) content.appendChild(pair);
  else {
    content.appendChild(blocks(ctx, s.blocks));
    // A poem that can't be set line for line shows its original whole beneath it, open; prose folds it.
    const node = isObj(s.original) ? safely(ctx, () => original(ctx, s.original)) : null;
    if (node) { if (poem) (node as HTMLDetailsElement).open = true; content.appendChild(node); }
  }
  for (const sub of arr(s.subsections)) {
    const node = safely(ctx, () => {
      if (!isObj(sub)) throw new Error('subsection is not an object');
      const wrap = el(ctx, 'div', 'subsection');
      wrap.dataset.anchor = str(sub.anchor) || slug(str(sub.heading));
      wrap.appendChild(el(ctx, 'h3', undefined, str(sub.heading)));
      wrap.appendChild(blocks(ctx, sub.blocks));
      return wrap;
    });
    if (node) content.appendChild(node);
  }
  if (!content.childNodes.length) return null;
  return section(ctx, str(s.heading), str(s.anchor), content);
}

/** A heading's anchor, the way GitHub makes it. */
export function slug(text: string): string {
  return text.toLowerCase().trim().replace(/[^\p{L}\p{N}\s-]/gu, '').replace(/\s/g, '-');
}

/**
 * "Greek text" from a language such as "Ancient Greek", "Coptic text" from "Coptic, translated
 * from Greek"; "Original text" when there is none.
 */
export function originalLabel(entry: Entry): string {
  const first = arr(entry.language).map((l) => (isObj(l) ? str(l.name) : str(l))).find(Boolean) ?? '';
  const word = first.split(/[,;(]/)[0].trim().split(/\s+/).at(-1) ?? '';
  return /^[\p{L}-]+$/u.test(word) ? `${word.charAt(0).toUpperCase()}${word.slice(1)} text` : 'Original text';
}

/** One part of a text, as its Contents lists it. */
export interface Part {
  anchor: string;
  heading: string;
  range: string;
}

/** The parts after a section: those with a range of the text or an original. */
function partsAfter(body: Record<string, unknown>[], s: Record<string, unknown>): Part[] {
  return body.slice(body.indexOf(s) + 1).filter((p) => str(p.range) || isObj(p.original)).map((p) => ({
    anchor: str(p.anchor) || slug(str(p.heading)),
    heading: str(p.heading),
    range: str(p.range),
  }));
}

/**
 * The parts a Contents section lists: its own links in order, when the database keeps them
 * (the Gospel of Thomas links 8 places, not each of its 116 parts), each with the range of the
 * part it points at; otherwise every part after it, as an older database gives no links.
 * A link to an anchor that is no heading on the page is left out, and if none is left the
 * older rule applies. A link whose words are its part's heading less a leading part number
 * ("The vision" for "1. The vision") shows the full heading, so a text whose Contents lists
 * each part looks as it did before; any other link shows its own words.
 */
function contentsParts(body: Record<string, unknown>[], s: Record<string, unknown>): Part[] {
  const rest = body.slice(body.indexOf(s) + 1);
  const anchorOf = (p: Record<string, unknown>) => str(p.anchor) || slug(str(p.heading));
  const headings = new Map<string, string>();
  for (const p of rest) {
    headings.set(anchorOf(p), str(p.heading));
    for (const sub of arr(p.subsections).filter(isObj)) headings.set(str(sub.anchor) || slug(str(sub.heading)), str(sub.heading));
  }
  const links = arr(s.links).filter(isObj).filter((l) => str(l.text) && headings.has(str(l.anchor)));
  if (!links.length) return partsAfter(body, s);
  return links.map((l) => {
    const text = str(l.text), full = headings.get(str(l.anchor))!;
    const target = rest.find((p) => anchorOf(p) === str(l.anchor));
    const numbered = full.match(/^\s*\d+[a-z]?[.)]\s+(.*)$/);
    return { anchor: str(l.anchor), heading: numbered && numbered[1].trim() === text.trim() ? full : text, range: target ? str(target.range) : '' };
  });
}

/**
 * The parts an entry's Contents lists, when its layout fills a Contents section and the page
 * has one: what the side list shows under an open text, to jump between them.
 */
export function pageParts(entry: Entry, layout: Layout): Part[] {
  if (!layout.contents) return [];
  const body = arr(entry.body).filter(isObj);
  const contents = body.find((s) => s.heading === 'Contents');
  return contents ? contentsParts(body, contents) : [];
}

/**
 * The Contents section: a link to each part its list names (or, from an older database, each
 * part that follows it with a range or an original), with the range in soft ink, then the
 * section's own note.
 */
function contentsSection(ctx: PageContext, s: Record<string, unknown>, body: Record<string, unknown>[]): HTMLElement | null {
  const list = el(ctx, 'ol', 'contents');
  for (const p of contentsParts(body, s)) {
    const li = el(ctx, 'li');
    li.appendChild(linkNode(ctx, { kind: 'anchor', anchor: p.anchor }, () => [ctx.doc.createTextNode(p.heading)]));
    if (p.range) li.appendChild(el(ctx, 'span', 'range', ` ${p.range}`));
    list.appendChild(li);
  }
  const content = ctx.doc.createDocumentFragment();
  if (list.childElementCount) content.appendChild(list);
  content.appendChild(blocks(ctx, s.blocks));
  if (!content.childNodes.length) return null;
  return section(ctx, str(s.heading), str(s.anchor), content);
}

/** A section's verse run: its verse blocks, which must sit together, with the blocks around them. */
interface Run { pre: unknown[]; verse: Record<string, unknown>[]; post: unknown[] }
function verseRun(list: unknown): Run | null {
  const all = arr(list);
  const at = all.flatMap((b, i) => (isObj(b) && b.type === 'verse' ? [i] : []));
  if (!at.length || at.at(-1)! - at[0] + 1 !== at.length) return null;
  return { pre: all.slice(0, at[0]), verse: at.map((i) => all[i] as Record<string, unknown>), post: all.slice(at.at(-1)! + 1) };
}

/**
 * A verse run's rows, in order: a numbered line starts a row, an unnumbered one carries on the
 * row above. A poem that numbers no line at all (its numbers in the text, or none) has a row
 * for each line, so it pairs only with an original of exactly as many lines.
 */
type Row = { key: string; n: string; lines: { text: unknown; gap: boolean }[] };
function rowsOf(run: Run): Row[] | null {
  const rows: Row[] = [];
  const seen = new Set<string>();
  const numbered = run.verse.some((block) => arr(block.lines).some((line) => isObj(line) && str(line.n)));
  let dup = false, count = 0;
  run.verse.forEach((block, b) => {
    arr(block.lines).filter(isObj).forEach((line, i) => {
      const n = str(line.n);
      const key = numbered ? n : `#${count}`;
      count++;
      if (!numbered || n || !rows.length) {
        if (seen.has(key)) dup = true;
        seen.add(key);
        rows.push({ key, n, lines: [] });
      }
      const row = rows.at(-1)!;
      row.lines.push({ text: line.text, gap: b > 0 && i === 0 && (row.lines.length > 0 || !numbered) });
    });
  });
  return dup ? null : rows;
}

/**
 * A verse translation beside its original, line for line, only when the two align exactly: each
 * side's verse sits together, and both number the same lines in the same order (a line with no
 * number carries on the line above). Anything else returns null, and the caller sets the two
 * apart, so nothing is ever dropped or moved. The original's notes stay under its own column.
 */
function parallel(ctx: PageContext, list: unknown, orig: Record<string, unknown>): DocumentFragment | null {
  const mine = verseRun(list), theirs = verseRun(orig.blocks);
  if (!mine || !theirs) return null;
  const a = rowsOf(mine), b = rowsOf(theirs);
  if (!a || !b || a.length !== b.length || a.some((r, i) => r.key !== b[i].key)) return null;
  const grid = el(ctx, 'div', 'parallel');
  const lang = str(orig.language) || 'Original';
  grid.append(el(ctx, 'span', 'n'), el(ctx, 'span', 'head', 'English'), el(ctx, 'span', 'head orig', lang));
  const extra = (left: unknown[], right: unknown[], cls: string) => {
    if (!left.length && !right.length) return;
    grid.appendChild(el(ctx, 'span', 'n'));
    const l = el(ctx, 'div', cls), r = el(ctx, 'div', `${cls} orig`);
    l.appendChild(blocks(ctx, left));
    r.appendChild(blocks(ctx, right));
    grid.append(l, r);
  };
  extra([], theirs.pre, 'aside');
  a.forEach((row, i) => {
    grid.appendChild(el(ctx, 'span', 'n', row.n));
    for (const [side, cls] of [[row, 't'], [b[i], 't orig']] as const) {
      const cell = el(ctx, 'span', cls);
      side.lines.forEach((line, k) => {
        if (k) cell.appendChild(el(ctx, 'br'));
        if (line.gap) cell.appendChild(el(ctx, 'span', 'gap'));
        cell.appendChild(rich(ctx, line.text));
      });
      grid.appendChild(cell);
    }
  });
  extra(mine.post, theirs.post, 'aside');
  const frag = ctx.doc.createDocumentFragment();
  frag.appendChild(blocks(ctx, mine.pre));
  frag.appendChild(grid);
  return frag;
}
