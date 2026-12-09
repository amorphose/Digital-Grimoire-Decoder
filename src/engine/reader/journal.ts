// What a journal's pages say (the sky's journal, popbook.ts `keepInside`): the whole README as
// the book shows one (readme.ts), its index set as journal entries instead of a table. Each
// entry is a snapshot (the README's picture for it, white-bordered, tilted a little one way and
// the next the other), its first line (the title, a link) and the lines after it, and its notes
// beneath ("October 6, 2026 · Steubenville, Ohio"), all as the README writes them. A click on
// the snapshot opens the page, as the title's link does.
import type { Readme, ReadmeItem, System } from '../grimoire';
import { el, rich, str, type PageContext } from './parts';
import { buildReadme } from './readme';

export function buildJournal(ctx: PageContext, system: System): HTMLElement {
  return buildReadme(ctx, system, entries, 'readme-book journal-book');
}

/** The index as journal entries; a named group gets its heading. Nothing when it lists none. */
export function entries(ctx: PageContext, readme: Readme): HTMLElement | null {
  const wrap = el(ctx, 'div', 'journal-entries');
  let n = 0;
  for (const g of readme.contents) {
    if (g.name) wrap.appendChild(el(ctx, 'h3', 'journal-group', g.name));
    for (const it of g.items) wrap.appendChild(entry(ctx, it, n++));
  }
  return n ? wrap : null;
}

function entry(ctx: PageContext, it: ReadmeItem, n: number): HTMLElement {
  const box = el(ctx, 'div', 'journal-entry');
  const id = it.id && ctx.canOpen(it.id) ? it.id : null;
  if (it.id) box.dataset.id = it.id;
  if (it.image) {
    // The snapshot: a button when its page can open, kept whole on one page.
    const cls = `snapshot ${n % 2 ? 'tilt-right' : 'tilt-left'}`;
    const snap: HTMLElement = id ? el(ctx, 'button', cls) : el(ctx, 'span', cls);
    if (id) {
      (snap as HTMLButtonElement).type = 'button';
      snap.setAttribute('aria-label', str(it.image.alt) || 'Open');
      snap.addEventListener('click', () => ctx.open(id!));
    }
    const img = el(ctx, 'img');
    img.alt = str(it.image.alt);
    img.draggable = false;
    img.addEventListener('error', () => snap.classList.add('missing'), { once: true });
    img.src = ctx.imageUrl(it.image.src);
    snap.appendChild(img);
    box.appendChild(snap);
  }
  const text = el(ctx, 'div', 'entry-text');
  // Each line as the README writes it: the first is the title (its link), the rest below it.
  const lines = it.text.flatMap((t) => t.split('\n')).map((t) => t.trim()).filter(Boolean);
  lines.forEach((line, i) => text.appendChild(el(ctx, 'p', i ? 'entry-line' : 'entry-title')).appendChild(rich(ctx, line)));
  for (const note of it.notes) text.appendChild(el(ctx, 'p', 'entry-note')).appendChild(rich(ctx, note));
  box.appendChild(text);
  return box;
}
