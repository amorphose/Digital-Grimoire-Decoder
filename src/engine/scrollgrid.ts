// What a scroll carries for a README whose index is a picture grid (Tarot's cards): the
// README's title, then straight into the grid, then whatever the README puts after its index
// (a credit written under the grid stays under it, and later parts follow). The summary, the
// intro and anything written before the index are left off: the scroll is a picture index, and
// the system's prose lives on its pages. Each card is one button: its picture, its lines as
// written (a number, a name) and a click opens its page. Everything from the grimoire is set as
// text, never as markup.
import type { Readme, ReadmeItem } from './grimoire';
import { arr, blocks, el, isObj, plainText, safely, str, type PageContext } from './reader/parts';
import { proseSection } from './reader/page';
import { EMBLEM } from './reader/parts';

export interface GridEvents {
  /** A card was chosen: open its page. */
  pick(id: string): void;
}

/** Whether a block marks where the README's index stood. */
export const isContents = (b: unknown): boolean => isObj(b) && b.type === 'contents';

/** The README for the scroll, ready to set on the parchment. */
export function buildGrid(ctx: PageContext, readme: Readme, events: GridEvents): HTMLElement {
  const root = el(ctx, 'div', 'scroll-grid');
  root.appendChild(el(ctx, 'h1', 'grid-title', readme.title));
  root.appendChild(cards(ctx, readme, events));

  // Only what follows the index: the rest of its part (its heading stays off; the grid speaks
  // for itself), that part's subsections, and the parts after it. A README whose prose never
  // marks the index has nothing after it, so the scroll is the title and the grid.
  const body = readme.body.filter(isObj);
  const at = body.findIndex((s) => arr(s.blocks).some(isContents));
  if (at < 0) return root;
  const list = arr(body[at].blocks);
  root.appendChild(blocks(ctx, list.slice(list.findIndex(isContents) + 1).filter((b) => !isContents(b))));
  const after = [...arr(body[at].subsections), ...body.slice(at + 1)];
  for (const s of after) {
    if (!isObj(s)) continue;
    // A second index marker is left out.
    const node = safely(ctx, () => proseSection(ctx, { ...s, blocks: arr(s.blocks).filter((b) => !isContents(b)) }));
    if (node) root.appendChild(node);
  }
  return root;
}

/** The grid itself: a named group gets its heading, then one card per item. */
function cards(ctx: PageContext, readme: Readme, events: GridEvents): HTMLElement {
  const wrap = el(ctx, 'div', 'grid-index');
  for (const g of readme.contents) {
    if (g.name) wrap.appendChild(el(ctx, 'h3', 'grid-group', g.name));
    const list = el(ctx, 'div', 'cards');
    for (const it of g.items) list.appendChild(card(ctx, it, events));
    wrap.appendChild(list);
  }
  return wrap;
}

/**
 * The same README as one row, for the side scroll (sidescroll.ts): its title apart, so it
 * stays put while the row scrolls, and every card of every group in one line, in order. A
 * picture that can't be read leaves its frame empty, with its words in it.
 */
export function buildRow(ctx: PageContext, readme: Readme, events: GridEvents): { title: HTMLElement; row: HTMLElement } {
  const title = el(ctx, 'h1', 'grid-title', readme.title);
  const row = el(ctx, 'div', 'side-cards');
  for (const g of readme.contents) for (const it of g.items) row.appendChild(card(ctx, it, events, true));
  return { title, row };
}

/** How many cards a README's row holds. */
export const rowCount = (readme: Readme | null): number => readme?.contents.reduce((n, g) => n + g.items.length, 0) ?? 0;

function card(ctx: PageContext, it: ReadmeItem, events: GridEvents, emptyFrame = false): HTMLElement {
  const id = it.id && ctx.canOpen(it.id) ? it.id : null;
  const b = el(ctx, 'button', 'card');
  b.type = 'button';
  b.disabled = !id;
  if (id) {
    b.dataset.id = id;
    b.addEventListener('click', () => events.pick(id));
  }
  const img = el(ctx, 'img');
  img.alt = str(it.image?.alt);
  img.draggable = false;
  const blank = () => { const f = el(ctx, 'span', 'frame-empty', img.alt); img.replaceWith(f); };
  img.addEventListener('error', () => { if (emptyFrame) blank(); else img.src = EMBLEM; }, { once: true });
  if (it.image) img.src = ctx.imageUrl(it.image.src); else if (!emptyFrame) img.src = EMBLEM;
  b.appendChild(img);
  if (!it.image && emptyFrame) blank();
  // Its lines as plain words: a button holds no links of its own.
  it.text.forEach((line, i) => b.appendChild(el(ctx, 'span', i === 0 && it.text.length > 1 ? 'line first' : 'line', plainText(line))));
  return b;
}
