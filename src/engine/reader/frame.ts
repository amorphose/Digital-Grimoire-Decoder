// The reader's frame, the same for every category: the list of entries, the parchment page
// beside it, the path back along its top, and a picture shown large. Which page layout to use
// comes from the category; how the page looks comes from the theme. Where you are and the way
// back belong to the app's Navigation, which calls in here; the frame only draws.
import type { Grimoire, IndexSection } from '../grimoire';
import { layoutOf, type Layout } from '../layouts';
import { EntryList, type ListState } from './list';
import { buildPage, pageParts } from './page';
import { el, rich, type PageContext } from './parts';
import { dress, PLAIN, type ReaderStyle } from './style';

export interface ReaderOptions {
  paper: string; // the list's parchment image
  category: string; // the category's name, e.g. "Alchemy"
  layout: Layout;
  play: (sound: 'turn') => void;
  /**
   * Where an entry outside this reader's own sections lives: its category's name and sections.
   * A link there shows that category's list and path while its page is open.
   */
  place?: (id: string) => Place | null;
  /** How this category's reader looks and lists (style.ts); the parchment when not set. */
  style?: ReaderStyle;
}

/** A category's name and sections, as its own index shows them, and how its reader looks. */
export interface Place {
  category: string;
  sections: IndexSection[];
  style?: ReaderStyle;
}

/** What the reader shows, kept while a link leads elsewhere so Back can put it back. */
export interface ReaderView {
  id: string | null;
  list: ListState;
  top: number;
}

/** How openDirect opens a page: at a part of it (`anchor`), and with or without its sound. */
export interface DirectOpts {
  anchor?: string;
  silent?: boolean;
}

export interface ReaderEvents {
  /** Back from the list (its Back button). */
  back(): void;
  /** An entry was chosen, in the list or by a link on the page. */
  pick(id: string): void;
  /**
   * The way back to a level was chosen: 'index' is the category's index (the path's first
   * part, or a click on the room around the reader), 'list' its section.
   */
  path(to: 'index' | 'list'): void;
  /** The room around the reader was clicked; without this, it goes back to the index. */
  room?(): void;
  /**
   * Whether a section's step in the path leads to a real level beneath the reader. Without
   * this, it always does (the list the reader was opened from shows whichever section it last
   * showed). The shelf's reader answers yes only for the open book's collection.
   */
  step?(section: IndexSection): boolean;
}

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const frame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

export class Reader {
  private el: HTMLElement;
  private list: EntryList;
  private pageWrap: HTMLElement;
  private pathEl: HTMLElement;
  private scroller: HTMLElement;
  private sideTab: HTMLButtonElement;
  private zoomEl: HTMLElement;
  private current: string | null = null;
  private ctx: PageContext;
  private home: Place; // the reader's own category
  private elsewhere = false; // the list shows another category, after a link
  private worn: string[] = []; // the look's properties on the reader now
  private listTop: number | null = null; // the list's scroll when the page opened

  constructor(host: HTMLElement, private grimoire: Grimoire, sections: IndexSection[], private opts: ReaderOptions, private events: ReaderEvents) {
    this.el = document.createElement('div');
    this.el.className = 'reader';
    this.el.hidden = true;
    // The room around the list and page: clicking it closes the reader, back to the index.
    const backdrop = document.createElement('div');
    backdrop.className = 'backdrop';
    backdrop.addEventListener('click', () => (events.room ? events.room() : events.path('index')));
    this.home = { category: opts.category, sections, style: opts.style ?? PLAIN };
    this.list = new EntryList(grimoire, sections, {
      paper: opts.paper,
      category: opts.category,
      style: this.home.style,
      // A picture list shows each entry as its category's README pictures it.
      picture: (entry) => grimoire.readmePicture(entry.id) ?? entry.image,
      parts: (entry) => pageParts(entry, layoutOf(entry.id) ?? opts.layout),
      onPart: (anchor) => this.ctx.scrollTo(anchor),
    }, (id) => events.pick(id), () => events.back());

    // The page: the path back, then the page itself, which scrolls.
    this.pageWrap = document.createElement('div');
    this.pageWrap.className = 'page-wrap';
    this.pageWrap.hidden = true;
    const page = document.createElement('article');
    page.className = 'page';
    this.pathEl = document.createElement('nav');
    this.pathEl.className = 'path';
    this.scroller = document.createElement('div');
    this.scroller.className = 'page-scroll';
    this.scroller.tabIndex = -1;
    let spying = false;
    this.scroller.addEventListener('scroll', () => {
      if (spying) return;
      spying = true;
      requestAnimationFrame(() => { spying = false; this.spyPart(); });
    });
    page.append(this.pathEl, this.scroller);
    this.pageWrap.appendChild(page);

    // On narrow screens the list folds away behind a tab at the left edge.
    this.sideTab = document.createElement('button');
    this.sideTab.type = 'button';
    this.sideTab.className = 'side-tab';
    this.sideTab.textContent = opts.category;
    this.sideTab.addEventListener('click', () => this.el.classList.toggle('side-open'));

    this.zoomEl = document.createElement('div');
    this.zoomEl.className = 'zoom';
    this.zoomEl.hidden = true;
    this.zoomEl.addEventListener('click', () => this.closeZoom());

    this.el.append(backdrop, this.pageWrap, this.list.el, this.sideTab, this.zoomEl);
    host.appendChild(this.el);
    this.dress();

    this.ctx = {
      doc: document,
      canOpen: (id) => !!grimoire.entry(id) && !!layoutOf(id),
      open: (id) => events.pick(id),
      scrollTo: (anchor) => {
        const target = [...this.scroller.querySelectorAll<HTMLElement>('[data-anchor]')].find((n) => n.dataset.anchor === anchor);
        target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      },
      imageUrl: (src) => grimoire.imageUrl(src),
      zoom: (src, alt, caption) => this.openZoom(src, alt, caption),
    };
  }

  /** The entry on the page, if one is open. */
  get open(): string | null {
    return this.current;
  }

  get zoomed(): boolean {
    return !this.zoomEl.hidden;
  }

  /** Opens the list on one section. Resolves when it has finished unrolling. */
  async openList(section: IndexSection): Promise<void> {
    this.goHome();
    this.list.show(section);
    this.list.mark(null);
    this.el.hidden = false;
    await frame();
    this.el.classList.add('on');
    await wait(450);
  }

  async closeList(): Promise<void> {
    this.el.classList.remove('on');
    await wait(350);
    this.el.hidden = true;
  }

  /**
   * Where the list rises from and sinks back to (a screen point, such as an open drawer), or
   * null for the middle of the screen, where it unrolls as usual.
   */
  riseFrom(point: { x: number; y: number } | null): void {
    this.el.classList.toggle('from-point', !!point);
    if (point) {
      this.el.style.setProperty('--from-dx', `${Math.round(point.x - window.innerWidth / 2)}px`);
      this.el.style.setProperty('--from-dy', `${Math.round(point.y - window.innerHeight / 2)}px`);
    }
  }

  /** Opens an entry's page: the list moves aside and the page unrolls beside it. */
  async openPage(id: string): Promise<void> {
    // The list as it was left, to come back to when the page closes: the side panel scrolls
    // to keep the open entry in view.
    this.listTop = this.list.top;
    this.render(id);
    this.opts.play('turn');
    this.pageWrap.hidden = false;
    // Only now: a hidden page keeps the last page's scroll and would open as far down as it was read.
    this.scroller.scrollTop = 0;
    this.el.classList.add('reading');
    await frame();
    // The list is now the side panel: keep the open entry in view at its new size.
    this.list.reveal();
    this.el.classList.add('page-on');
    await wait(450);
    this.list.reveal();
    this.scroller.focus({ preventScroll: true });
  }

  /** Turns the open page to another entry. */
  async turnTo(id: string): Promise<void> {
    this.opts.play('turn');
    this.el.classList.add('turning');
    await wait(160);
    this.follow(id);
    this.render(id);
    this.el.classList.remove('turning');
    this.el.classList.remove('side-open');
    await wait(160);
    this.scroller.focus({ preventScroll: true });
  }

  /**
   * Opens a page with no list before it (a text chosen in the book or on the shelf): the
   * reader comes up with the list already aside, showing `section`, or (`all`) the whole
   * category under its sections' headings. With `anchor` (a link to a note on the page), the
   * page opens at that part instead of its top. `silent` leaves out the page sound, for an
   * entry whose own sound already plays (a sign or a house clicked on the natal wheel).
   */
  async openDirect(section: IndexSection, id: string, all = false, opts: DirectOpts = {}): Promise<void> {
    const { anchor, silent = false } = opts;
    this.goHome();
    this.list.show(section, all);
    this.follow(id); // a page from outside `section` (a link in a collection's README) shows its own list
    this.render(id);
    if (!silent) this.opts.play('turn');
    this.el.hidden = false;
    this.pageWrap.hidden = false;
    this.scroller.scrollTop = 0;
    this.el.classList.add('reading', 'direct');
    await frame();
    if (anchor) this.showPart(anchor);
    this.list.reveal();
    this.el.classList.add('on', 'page-on');
    await wait(450);
    this.list.reveal();
    this.scroller.focus({ preventScroll: true });
  }

  /**
   * Puts a part of the open page (its anchor) at the top of the view, at once; nothing if the
   * page has no such part. Measured in the page's own size, not the screen's, since the reader
   * may still be growing in. A picture above it that loads later moves it down, so until the reader is
   * scrolled by hand the part is put back at the top each time one loads.
   */
  private showPart(anchor: string): void {
    const scroller = this.scroller;
    const target = [...scroller.querySelectorAll<HTMLElement>('[data-anchor]')].find((n) => n.dataset.anchor === anchor);
    if (!target) return;
    const place = () => {
      const box = scroller.getBoundingClientRect();
      const scale = scroller.offsetHeight ? box.height / scroller.offsetHeight : 1; // the reader's grow-in
      const top = (target.getBoundingClientRect().top - box.top) / (scale || 1) + scroller.scrollTop;
      scroller.scrollTop = Math.max(0, top - 8);
      return scroller.scrollTop;
    };
    let set = place();
    const page = this.current;
    for (const img of scroller.querySelectorAll('img')) {
      if (img.complete) continue;
      img.addEventListener('load', () => { if (this.current === page && scroller.scrollTop === set) set = place(); }, { once: true });
    }
  }

  /** Closes a page opened with openDirect, list and all. */
  async closeDirect(): Promise<void> {
    this.closeZoom();
    this.el.classList.remove('page-on', 'side-open', 'on');
    await wait(350);
    this.el.classList.remove('reading', 'direct');
    this.el.hidden = true;
    this.pageWrap.hidden = true;
    this.scroller.replaceChildren();
    this.current = null;
    this.list.mark(null);
  }

  /** What the reader shows now: the page, its list and how far down it is read. */
  get view(): ReaderView {
    return { id: this.current, list: this.list.state, top: this.scroller.scrollTop };
  }

  /** Turns back to a view kept earlier: its page, at the same place, with its own list and path. */
  async restore(view: ReaderView): Promise<void> {
    this.opts.play('turn');
    this.el.classList.add('turning');
    await wait(160);
    this.list.restore(view.list);
    this.elsewhere = view.list.sections !== this.home.sections;
    this.sideTab.textContent = view.list.category;
    this.dress();
    if (view.id) this.render(view.id);
    this.scroller.scrollTop = view.top;
    this.el.classList.remove('turning');
    await wait(160);
    this.scroller.focus({ preventScroll: true });
  }

  /**
   * Before a page outside the list opens: the list moves to the entry's own section, in this
   * category or, through `place`, in its own.
   */
  private follow(id: string): void {
    if (this.holds(id)) return;
    const has = (s: IndexSection) => s.entries.some((e) => e.id === id);
    const own = this.home.sections.find(has);
    if (own) { this.goHome(); this.list.show(own); return; }
    const there = this.opts.place?.(id);
    const section = there?.sections.find(has);
    if (!there || !section) return;
    this.list.restore({ sections: there.sections, category: there.category, section, all: false, style: there.style ?? PLAIN });
    this.elsewhere = true;
    this.sideTab.textContent = there.category;
    this.dress();
  }

  /** Back to the reader's own category, if a link had led out of it. */
  private goHome(): void {
    if (!this.elsewhere) return;
    this.elsewhere = false;
    this.list.restore({ sections: this.home.sections, category: this.home.category, section: this.list.shown, all: false, style: this.home.style ?? PLAIN });
    this.sideTab.textContent = this.home.category;
    this.dress();
  }

  /** Wears the look of the category the list shows: its own, or the one a link led into. */
  private dress(): void {
    this.worn = dress(this.el, this.list.state.style, this.worn);
  }

  /**
   * Chooses an entry, exactly as clicking it in the list does: the arrow keys come through
   * here too, so every way of moving between pages takes the same path in the app.
   */
  pick(id: string): void {
    this.events.pick(id);
  }

  /** Whether the list's section holds an entry, so moving to it turns the page in place. */
  holds(id: string): boolean {
    return this.list.order().some((e) => e.id === id);
  }

  /** The page's scroll position, kept while another page is visited. */
  get scrollTop(): number {
    return this.scroller.scrollTop;
  }

  set scrollTop(v: number) {
    this.scroller.scrollTop = v;
  }

  /** Closes the page; the list comes back to the middle, still showing where you were. */
  async closePage(): Promise<void> {
    this.closeZoom();
    this.el.classList.remove('page-on', 'side-open');
    await wait(300);
    this.el.classList.remove('reading');
    this.pageWrap.hidden = true;
    this.scroller.replaceChildren();
    this.current = null;
    this.list.mark(null);
    // Back in the middle, the list is where it was before the page opened.
    if (this.listTop !== null) this.list.top = this.listTop;
    this.listTop = null;
    await wait(150);
  }

  /** The entry before or after the open one, in the list's order, or null at either end. */
  neighbor(step: -1 | 1): string | null {
    const order = this.list.order();
    const i = order.findIndex((e) => e.id === this.current);
    if (i < 0) return null;
    return order[i + step]?.id ?? null;
  }

  /** Scrolls the page by a screenful (dir ±1), or to the top or bottom (±2). */
  scrollPage(dir: -2 | -1 | 1 | 2): void {
    const s = this.scroller;
    if (Math.abs(dir) === 2) s.scrollTo({ top: dir > 0 ? s.scrollHeight : 0, behavior: 'smooth' });
    else s.scrollBy({ top: dir * s.clientHeight * 0.85, behavior: 'smooth' });
  }

  closeZoom(): void {
    if (this.zoomEl.hidden) return;
    this.zoomEl.classList.remove('on');
    this.zoomEl.hidden = true;
    this.zoomEl.replaceChildren();
    if (this.current) this.scroller.focus({ preventScroll: true }); // the keys go back to the page
  }

  private openZoom(src: string, alt: string, caption: unknown): void {
    const img = el(this.ctx, 'img');
    img.alt = alt;
    img.draggable = false;
    img.src = this.grimoire.imageUrl(src);
    this.zoomEl.replaceChildren(img);
    const cap = rich(this.ctx, caption);
    if (cap.childNodes.length) {
      const p = el(this.ctx, 'p');
      p.appendChild(cap);
      this.zoomEl.appendChild(p);
    }
    this.zoomEl.hidden = false;
    requestAnimationFrame(() => this.zoomEl.classList.add('on'));
  }

  private render(id: string): void {
    const entry = this.grimoire.entry(id);
    if (!entry) return;
    this.current = id;
    this.list.mark(id);
    // A link can lead into another category: its page uses that category's own layout.
    this.scroller.replaceChildren(buildPage(this.ctx, entry, layoutOf(id) ?? this.opts.layout));
    this.scroller.scrollTop = 0;
    this.renderPath(entry.title);
  }

  /** Marks, in the side list, the part of the text the page is showing: the last to start above a third of the way down. */
  private spyPart(): void {
    const marks = this.list.partAnchors();
    if (!marks.length) return;
    const line = this.scroller.getBoundingClientRect().top + this.scroller.clientHeight / 3;
    let here: string | null = null;
    for (const node of this.scroller.querySelectorAll<HTMLElement>('[data-anchor]')) {
      if (!marks.includes(node.dataset.anchor!)) continue;
      if (node.getBoundingClientRect().top <= line) here = node.dataset.anchor!;
    }
    this.list.markPart(here);
  }

  /** Alchemy › Elixirs and Potions › Kykeon. The first two step back; the last is where you are. */
  private renderPath(title: string): void {
    const crumb = (text: string, to: 'index' | 'list') => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = text;
      b.addEventListener('click', () => this.events.path(to));
      return b;
    };
    const sep = () => el(this.ctx, 'span', 'sep', '›');
    // The path always names where the page lives, but only a step to a level really beneath
    // the reader can be followed. After a link into another category neither step can: that
    // category's index was never opened. A collection whose book isn't open can't either.
    // Back returns along the link.
    const step = (text: string, to: 'index' | 'list', real: boolean) => (real ? crumb(text, to) : el(this.ctx, 'span', 'step', text));
    const parts: Node[] = [step(this.list.state.category, 'index', !this.elsewhere)];
    const section = this.list.shown;
    // A section of loose entries is not a level of its own, so it gets no step in the path;
    // nor does a category's one fallback section when no level stands for it (a page opened
    // straight from the Spells cases or the Rituals scroll): it would only name the category again.
    if (section?.name && section.kind !== 'ungrouped' && (section.kind === 'group' || (this.events.step?.(section) ?? true))) {
      parts.push(sep(), step(section.name, 'list', !this.elsewhere && (this.events.step?.(section) ?? true)));
    }
    parts.push(sep(), el(this.ctx, 'span', 'here', title));
    this.pathEl.replaceChildren(...parts);
  }
}
