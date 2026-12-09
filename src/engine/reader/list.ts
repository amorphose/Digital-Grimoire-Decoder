// The list of entries: a parchment sheet with one section's entries, or the whole category
// under its sections' headings. It opens in the middle of the screen from a divider, and
// becomes the side panel beside an open page, with the open entry marked. Everything from the
// grimoire is set as text, never as markup, so nothing in a .grim can become code.
import { rowsOf, variantLabel, type Entry, type Grimoire, type IndexSection } from '../grimoire';
import type { Part } from './page';
import { EMBLEM } from './parts';
import { PLAIN, type ReaderStyle } from './style';

/** What the list shows, kept while a link leads elsewhere and put back after. */
export interface ListState {
  sections: IndexSection[];
  category: string;
  section: IndexSection | null;
  all: boolean;
  /** How the category's reader looks and lists (style.ts). */
  style: ReaderStyle;
}

export interface ListOptions {
  paper: string; // the sheet's parchment image
  category: string; // shown as "All of <category>"
  /** The open entry's own parts, listed under it so a long text can be jumped around. */
  parts?: (entry: Entry) => Part[];
  /** A part under the open entry was chosen. */
  onPart?: (anchor: string) => void;
  /** How the category's reader looks and lists; the parchment, a row per entry, when not set. */
  style?: ReaderStyle;
  /** The picture an entry has in a picture list (its README's); its own when not set. */
  picture?: (entry: Entry) => { src: string } | null | undefined;
}

export class EntryList {
  readonly el: HTMLElement;
  private title: HTMLElement;
  private toggle: HTMLButtonElement;
  private body: HTMLElement;
  private section: IndexSection | null = null;
  private all = false;
  private current: string | null = null;
  private partsEl: HTMLElement | null = null;

  constructor(private grimoire: Grimoire, private sections: IndexSection[], private opts: ListOptions, private onPick: (id: string) => void, onBack: () => void) {
    this.el = document.createElement('div');
    this.el.className = 'sheet';
    // A full address: a relative one in a custom property would resolve against the stylesheet.
    this.el.style.setProperty('--sheet-paper', `url("${new URL(opts.paper, location.href).href}")`);
    const head = document.createElement('header');
    this.title = document.createElement('h2');
    this.toggle = document.createElement('button');
    this.toggle.type = 'button';
    this.toggle.className = 'toggle';
    this.toggle.addEventListener('click', () => { this.all = !this.all; this.render(); });
    head.append(this.title, this.toggle);
    this.body = document.createElement('div');
    this.body.className = 'list';
    const back = document.createElement('button');
    back.type = 'button';
    back.className = 'back';
    back.textContent = 'Back';
    back.addEventListener('click', onBack);
    this.el.append(head, this.body, back);
  }

  /** How far down the list is scrolled. */
  get top(): number {
    return this.body.scrollTop;
  }

  set top(v: number) {
    this.body.scrollTop = v;
  }

  /** The section shown, for the path back. */
  get shown(): IndexSection | null {
    return this.section;
  }

  /** What the list shows now. */
  get state(): ListState {
    return { sections: this.sections, category: this.opts.category, section: this.section, all: this.all, style: this.opts.style ?? PLAIN };
  }

  /** Shows what a state held: its category's sections, and its section or the whole category. */
  restore(state: ListState): void {
    this.sections = state.sections;
    this.opts = { ...this.opts, category: state.category, style: state.style ?? PLAIN };
    this.section = state.section;
    this.all = state.all;
    this.render();
  }

  /** Shows one section, or (`all`) the whole category under its sections' headings. */
  show(section: IndexSection, all = false): void {
    this.section = section;
    this.all = all;
    this.render();
  }

  /** The section an entry is in: the shown one if it holds it, else the first that does. */
  sectionOf(id: string): IndexSection | null {
    if (this.section?.entries.some((e) => e.id === id)) return this.section;
    return this.sections.find((s) => s.entries.some((e) => e.id === id)) ?? null;
  }

  /**
   * Marks the open entry and keeps it in view. The entry's own section becomes the list's
   * section, so the path back names it; when the list shows one section, it follows there.
   */
  mark(id: string | null): void {
    this.current = id;
    const home = id ? this.sectionOf(id) : null;
    if (home && home !== this.section) {
      this.section = home;
      if (!this.all) { this.render(); return; }
      this.toggle.textContent = `\u2039 ${home.name ?? 'This tab'}`;
    }
    this.applyMark();
  }

  /** The entries in the order the list shows them. */
  order(): Entry[] {
    if (this.all) return this.sections.flatMap((s) => s.entries);
    return this.section?.entries ?? [];
  }

  private render(): void {
    const s = this.section;
    if (!s) return;
    this.body.replaceChildren();
    this.body.scrollTop = 0;
    // A category of one section has nothing to switch between: its list is that section.
    this.toggle.hidden = this.sections.length < 2;
    if (this.all && this.sections.length < 2) {
      this.heading(this.title, s.name ?? this.opts.category);
      this.rows(s);
    } else if (this.all) {
      this.heading(this.title, `All of ${this.opts.category}`);
      this.toggle.textContent = `‹ ${s.name ?? 'This tab'}`;
      for (const sec of this.sections) {
        const h = document.createElement('h3');
        this.heading(h, sec.name);
        this.body.appendChild(h);
        this.rows(sec);
      }
    } else {
      this.heading(this.title, s.name);
      this.toggle.textContent = `All of ${this.opts.category} ›`;
      this.rows(s);
    }
    this.applyMark();
  }

  private applyMark(): void {
    this.partsEl?.remove();
    this.partsEl = null;
    for (const row of this.body.querySelectorAll<HTMLElement>('.row')) {
      const on = row.dataset.id === this.current;
      row.classList.toggle('current', on);
      if (on) {
        this.partsEl = this.partsOf(row.dataset.id!);
        if (this.partsEl) row.after(this.partsEl);
        row.scrollIntoView?.({ block: 'nearest' });
      }
    }
  }

  /**
   * Scrolls the open entry's row into view. The reader calls it again once the list has taken
   * its final shape (the narrower side panel has other row heights), since a row in view in
   * the centred card can be out of view at the side.
   */
  reveal(): void {
    if (!this.current) return;
    const row = [...this.body.querySelectorAll<HTMLElement>('.row')].find((r) => r.dataset.id === this.current);
    row?.scrollIntoView?.({ block: 'nearest' });
  }

  /** The open entry's parts, when it has more than one: each a link to it on the page. */
  private partsOf(id: string): HTMLElement | null {
    const entry = this.grimoire.entry(id);
    const parts = entry && this.opts.parts ? this.opts.parts(entry) : [];
    if (parts.length < 2) return null;
    const box = document.createElement('div');
    box.className = 'parts';
    for (const p of parts) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'part';
      b.dataset.anchor = p.anchor;
      b.textContent = p.heading;
      if (p.range) {
        const r = document.createElement('span');
        r.className = 'range';
        r.textContent = p.range;
        b.appendChild(r);
      }
      b.addEventListener('click', () => { this.markPart(p.anchor); this.opts.onPart?.(p.anchor); });
      box.appendChild(b);
    }
    return box;
  }

  /** The anchors of the parts listed under the open entry. */
  partAnchors(): string[] {
    return [...this.partsEl?.querySelectorAll<HTMLElement>('.part') ?? []].map((b) => b.dataset.anchor!);
  }

  /** Marks the part being read, as the page scrolls. */
  markPart(anchor: string | null): void {
    for (const b of this.partsEl?.querySelectorAll<HTMLElement>('.part') ?? []) b.classList.toggle('on', b.dataset.anchor === anchor);
  }

  /** A section's name, or a plain gold rule for the section with no name. */
  private heading(el: HTMLElement, name: string | null): void {
    el.replaceChildren();
    el.classList.toggle('rule', !name);
    if (name) el.textContent = name;
    else el.appendChild(document.createElement('span'));
  }

  /**
   * A section's entries, each page's variants indented under it by their short names; or, in a
   * picture list, each entry as its picture and name, so many to a row, in the same order.
   */
  private rows(section: IndexSection): void {
    if (!section.entries.length) {
      const empty = document.createElement('div');
      empty.className = 'empty';
      empty.textContent = 'Nothing here yet.';
      this.body.appendChild(empty);
      return;
    }
    const columns = this.opts.style?.columns ?? 0;
    this.body.classList.toggle('pictures', columns > 0);
    this.body.classList.toggle('bare', columns > 0 && !!this.opts.style?.bare);
    if (columns > 0) {
      const grid = document.createElement('div');
      grid.className = 'grid';
      grid.style.setProperty('--columns', String(columns));
      for (const { entry: page, variants } of rowsOf(section)) {
        grid.appendChild(this.cell(page, page.title));
        for (const v of variants) grid.appendChild(this.cell(v, variantLabel(page.title, v.title)));
      }
      this.body.appendChild(grid);
      return;
    }
    for (const { entry: page, variants } of rowsOf(section)) {
      this.row(page, page.title, false);
      for (const v of variants) this.row(v, variantLabel(page.title, v.title), true);
    }
  }

  /** One entry of a picture list: its picture in a frame every entry shares (shown or bare), and its name. */
  private cell(entry: Entry, label: string): HTMLElement {
    const cell = document.createElement('button');
    cell.type = 'button';
    cell.className = 'row pic';
    cell.dataset.id = entry.id;
    cell.title = entry.title;
    const frame = document.createElement('span');
    frame.className = 'frame';
    const img = document.createElement('img');
    img.alt = '';
    img.draggable = false;
    img.addEventListener('error', () => { img.src = EMBLEM; img.classList.add('emblem'); }, { once: true });
    const pic = this.opts.picture ? this.opts.picture(entry) : entry.image;
    if (pic?.src) img.src = this.grimoire.imageUrl(pic.src);
    else { img.src = EMBLEM; img.classList.add('emblem'); }
    frame.appendChild(img);
    const name = document.createElement('span');
    name.className = 'name';
    name.textContent = label;
    cell.append(frame, name);
    cell.addEventListener('click', () => this.onPick(entry.id));
    return cell;
  }

  private row(entry: Entry, label: string, variant: boolean): void {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = variant ? 'row variant' : 'row';
    row.dataset.id = entry.id;
    if (variant) row.title = entry.title;
    const img = document.createElement('img');
    img.alt = '';
    img.draggable = false;
    img.addEventListener('error', () => { img.src = EMBLEM; }, { once: true });
    img.src = entry.image?.src ? this.grimoire.imageUrl(entry.image.src) : EMBLEM;
    const name = document.createElement('span');
    name.textContent = label;
    row.append(img, name);
    row.addEventListener('click', () => this.onPick(entry.id));
    this.body.appendChild(row);
  }
}
