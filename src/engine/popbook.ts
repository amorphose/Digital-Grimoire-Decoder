// The grimoire that rises from the shelf: one book for every collection. It rises closed, its
// cover turns on the spine, and its pages carry the collection's contents as HTML laid over
// the open painting, flowed over as many pages as they need. The paintings and the page areas
// come from the theme (the shelf index's `book`). A journal (`keepInside`) opens differently:
// the inside of its cover stays on the left of the first spread, beside page 1, until the first
// turn covers it; its pages may be written in a face of their own (`font`), such as a hand.
import { Application, Assets, ColorMatrixFilter, Container, Rectangle, Sprite, Texture } from 'pixi.js';
import type { BookDef } from './types';
import { pageOf } from './pages';

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const smooth = (a: number, b: number, k: number) => { const t = Math.min(1, Math.max(0, (k - a) / (b - a))); return t * t * (3 - 2 * t); };
/** The most of a page a short section may leave empty when it moves to the next page. */
const KEEP_GAP = 0.45;
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
/** How long the pages wait for their own face to load before they are laid out without it. */
const FONT_WAIT = 3000;

/**
 * What the folio under a page column says: its page number, or nothing for a column that
 * holds no page (the inside of a journal's cover, `lead` columns, or past the last page).
 */
export function folioOf(column: number, lead: number, columns: number): string {
  return column >= lead && column < columns ? String(column + 1 - lead) : '';
}

function animate(ms: number, fn: (k: number) => void): Promise<void> {
  return new Promise((res) => {
    const t0 = performance.now();
    const step = (now: number) => {
      const k = Math.min(1, (now - t0) / ms);
      fn(k);
      if (k < 1) requestAnimationFrame(step); else res();
    };
    requestAnimationFrame(step);
  });
}

export interface BookEvents {
  /** A page corner was clicked: turn that way (the app runs the turn, one at a time). */
  turn(dir: -1 | 1): void;
  /** A page is being turned. */
  turned(): void;
}

export class PopBook {
  readonly root = new Container();
  private holder = new Container(); // in the open painting's pixels
  private openLeft!: Sprite; // the open painting's left half, which the cover lands on
  private openRight!: Sprite; // and its right half, which the cover lifts off
  private spine!: Sprite;
  private front!: Sprite;
  private inside!: Sprite;
  private shade = new ColorMatrixFilter();
  private cs = 1; // the closed painting's scale in the open painting's pixels
  private closedW = 0;
  private hingeX = 0; // where the spine meets the cover, in the holder: the open book's gutter
  private shiftClosed = 0; // how far left the closed book sits so that it is centered
  private size: [number, number] = [0, 0];
  private rise = 0;
  private turn = 0; // 0 = closed, 1 = open
  private dim = 0;
  private away = 0;

  // The pages: HTML laid over the painting.
  readonly el: HTMLDivElement;
  private clip: HTMLDivElement;
  private flow: HTMLDivElement;
  private folios: [HTMLDivElement, HTMLDivElement];
  private corners: [HTMLButtonElement, HTMLButtonElement];
  /** Columns the content fills, the inside of a journal's cover included. */
  private pageCount = 1;
  /** Columns before page 1: 1 for a journal (the inside of its cover), else 0. */
  private readonly lead: number;
  /** How much of the inside of a journal's cover shows over the left page (1 on the first spread). */
  private coverShown = 1;
  spread = 0;

  private constructor(private app: Application, private def: BookDef, private base: string, host: HTMLElement, private events: BookEvents) {
    this.lead = def.keepInside ? 1 : 0;
    this.el = document.createElement('div');
    this.el.className = def.keepInside ? 'book-pages journal' : 'book-pages';
    this.el.hidden = true;
    this.el.inert = true; // until it is open and in use (see interactive)
    this.clip = document.createElement('div');
    this.clip.className = 'book-clip';
    this.flow = document.createElement('div');
    this.flow.className = 'book-flow';
    this.clip.appendChild(this.flow);
    // A fold opened or closed on a page changes what fits: count the pages again. (toggle
    // doesn't bubble, so it is caught on the way down.)
    this.flow.addEventListener('toggle', (e) => this.refit(e.target as Element), true);
    const folio = (cls: string) => { const f = document.createElement('div'); f.className = `folio ${cls}`; return f; };
    this.folios = [folio('left'), folio('right')];
    const corner = (cls: string, dir: -1 | 1, label: string) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `corner ${cls}`;
      b.setAttribute('aria-label', label);
      b.addEventListener('click', () => this.events.turn(dir));
      return b;
    };
    this.corners = [corner('prev', -1, 'Previous pages'), corner('next', 1, 'Next pages')];
    if (def.font) {
      // A face with no bold or italic of its own: nothing is drawn thicker or slanted by hand.
      this.flow.classList.add('own-face');
      const face = `"${def.font}", "Segoe Script", cursive`;
      this.flow.style.fontFamily = face;
      this.flow.style.setProperty('--own-face', face);
      for (const f of this.folios) f.style.fontFamily = face;
      this.flow.style.setProperty('font-synthesis', 'none');
      if (typeof def.wordSpacing === 'number' && Number.isFinite(def.wordSpacing)) this.flow.style.wordSpacing = `${def.wordSpacing}em`;
    }
    this.el.append(this.clip, ...this.folios, ...this.corners);
    host.appendChild(this.el);
  }

  static async load(app: Application, def: BookDef, base: string, host: HTMLElement, events: BookEvents): Promise<PopBook> {
    const b = new PopBook(app, def, base, host, events);
    await b.build();
    return b;
  }

  private async build(): Promise<void> {
    const { def } = this;
    const [open, closed, inside] = await Promise.all([def.open, def.closed, def.inside].map((f) => Assets.load(this.base + f) as Promise<Texture>));
    this.size = [open.width, open.height];
    this.cs = open.height / closed.height;
    this.closedW = closed.width * this.cs;
    this.hingeX = open.width / 2;
    const boardW = closed.width - def.hinge;
    // Centered when closed: the closed book's middle on the open book's middle.
    this.shiftClosed = -((this.hingeX - def.hinge * this.cs + this.closedW / 2) - this.hingeX);

    // The open painting in two halves at the hinge: the right pages lie under the cover from the
    // start, solid, and the left ones come in as the cover lands.
    const half = Math.round(this.hingeX);
    this.openLeft = new Sprite(new Texture({ source: open.source, frame: new Rectangle(0, 0, half, open.height) }));
    this.openRight = new Sprite(new Texture({ source: open.source, frame: new Rectangle(half, 0, open.width - half, open.height) }));
    this.openRight.position.set(half, 0);
    this.spine = new Sprite(new Texture({ source: closed.source, frame: new Rectangle(0, 0, def.hinge, closed.height) }));
    this.spine.scale.set(this.cs);
    this.spine.position.set(this.hingeX - def.hinge * this.cs, 0);
    this.front = new Sprite(new Texture({ source: closed.source, frame: new Rectangle(def.hinge, 0, boardW, closed.height) }));
    this.front.position.set(this.hingeX, 0);
    // The inside of the cover lands on the left, its hinge edge on the spine.
    this.inside = new Sprite(inside);
    this.inside.anchor.set(1, 0);
    this.inside.position.set(this.hingeX, 0);
    this.front.filters = [this.shade];
    this.inside.filters = [this.shade];
    this.holder.addChild(this.openLeft, this.openRight, this.spine, this.front, this.inside);
    this.root.addChild(this.holder);

    // The two pages as one strip of columns, each one page wide.
    const [[lx, ly, w, h], [rx]] = def.pages;
    const gap = rx - (lx + w);
    Object.assign(this.clip.style, { left: `${lx}px`, top: `${ly}px`, width: `${2 * w + gap}px`, height: `${h}px` });
    Object.assign(this.flow.style, { width: `${2 * w + gap}px`, height: `${h}px`, columnWidth: `${w}px`, columnGap: `${gap}px`, fontSize: `${def.fontSize}px` });
    Object.assign(this.folios[0].style, { left: `${lx}px`, top: `${ly + h + 14}px`, width: `${w}px` });
    Object.assign(this.folios[1].style, { left: `${rx}px`, top: `${ly + h + 14}px`, width: `${w}px` });
    Object.assign(this.corners[0].style, { left: `${lx - 74}px`, top: `${ly + h + 23}px` });
    Object.assign(this.corners[1].style, { left: `${rx + w - 12}px`, top: `${ly + h + 23}px` });
    Object.assign(this.el.style, { width: `${this.size[0]}px`, height: `${this.size[1]}px` });

    this.app.renderer.on('resize', () => this.apply());
    this.root.visible = false;
    this.setTurn(0);
  }

  private get pageW(): number { return this.def.pages[0][2]; }
  private get gap(): number { return this.def.pages[1][0] - (this.def.pages[0][0] + this.def.pages[0][2]); }

  get spreads(): number {
    return Math.max(1, Math.ceil(this.pageCount / 2));
  }

  /**
   * Fills the pages with a collection's content and counts them. Waits for the fonts and the
   * pictures first, so the page breaks are the real ones.
   */
  /** The book's own face (when it has one), then every face the page is loading; never fails. */
  private facesReady(): Promise<void> {
    const own = this.def.font ? document.fonts.load(`${this.def.fontSize}px "${this.def.font}"`).catch(() => []) : Promise.resolve();
    return own.then(() => document.fonts.ready).then(() => undefined, () => undefined);
  }

  /** Breaks the pages again for a late face, keeping the spread, while this content is still in. */
  private repaginate(content: HTMLElement): void {
    if (!this.flow.contains(content) || this.el.hidden) return;
    this.paginate();
    this.show(Math.min(this.spread, this.spreads - 1));
    this.setCover(this.spread === 0 ? this.coverShown : 0);
  }

  async fill(content: HTMLElement, spread = 0): Promise<void> {
    // A journal's first column is the inside of its cover: page 1 starts in the second.
    if (this.lead) {
      const gap = document.createElement('div');
      gap.className = 'book-lead';
      gap.setAttribute('aria-hidden', 'true');
      this.flow.replaceChildren(gap, content);
    } else this.flow.replaceChildren(content);
    this.el.hidden = false;
    this.el.style.visibility = 'hidden';
    // The pages' own face first (it changes every break), but never waited on for long: past
    // the wait the pages break in the fallback face, and break again once the face arrives.
    const faces = this.facesReady();
    const inTime = await Promise.race([faces.then(() => true), wait(FONT_WAIT).then(() => false)]);
    if (!inTime) void faces.then(() => this.repaginate(content));
    await Promise.all([...content.querySelectorAll('img')].map((img) => (img.complete ? null : new Promise((r) => { img.addEventListener('load', r, { once: true }); img.addEventListener('error', r, { once: true }); }))));
    this.paginate();
    this.el.style.visibility = '';
    this.show(Math.min(spread, this.spreads - 1));
    this.setCover(this.spread === 0 ? 1 : 0);
  }

  /** Lays the content out on its pages and counts them. */
  private paginate(): void {
    this.keepShortSections();
    this.measure();
  }

  /** After a fold opens or closes: the pages again, and the spread that now holds the fold. */
  private refit(node: Element): void {
    if (this.el.hidden || !this.flow.contains(node)) return;
    this.paginate();
    const summary = node.querySelector(':scope > summary') ?? node;
    this.show(Math.min(this.spreads - 1, Math.floor(this.pageAt(summary.getBoundingClientRect()) / 2)));
  }

  /**
   * Lays the parts out in order, since what one does moves everything after it: keeps short
   * sections whole and repeats a table's header row on each page it runs onto.
   */
  private keepShortSections(): void {
    for (const head of this.flow.querySelectorAll('tr.again')) head.remove();
    for (const part of this.flow.querySelectorAll('.keep')) part.classList.remove('keep');
    for (const part of this.flow.querySelectorAll<HTMLElement>('.book-content > *')) {
      // The contents always start where they fall, right under the picture.
      if (part.matches('section:not(.book-contents), header')) this.keepWhole(part);
      for (const table of part.querySelectorAll('table')) this.repeatHead(table);
    }
  }

  /**
   * Keeps a short section whole. A section that breaks across pages, fits on one page, and
   * would leave less than KEEP_GAP of a page empty behind it moves whole to the next page. A
   * longer section, or one that would leave a large gap, breaks where it falls (never leaving
   * fewer than three lines on either side, nor a heading at a page's foot).
   */
  private keepWhole(part: HTMLElement): void {
    const h = this.def.pages[0][3];
    const flowBox = this.flow.getBoundingClientRect();
    const scale = flowBox.width / this.flow.offsetWidth || 1;
    const frags = [...part.getClientRects()].filter((r) => r.height > 0.5);
    if (frags.length < 2 || new Set(frags.map((r) => this.pageAt(r))).size < 2) return;
    const height = frags.reduce((sum, r) => sum + r.height / scale, 0);
    const startsAt = (frags[0].top - flowBox.top) / scale;
    if (height <= h && h - startsAt <= h * KEEP_GAP) part.classList.add('keep');
  }

  /** The page a box of the content falls on, whichever spread is showing (the flow moves with it). */
  private pageAt(r: DOMRect): number {
    const flowBox = this.flow.getBoundingClientRect();
    const scale = flowBox.width / this.flow.offsetWidth || 1;
    return pageOf((r.left - flowBox.left) / scale, this.pageW, this.gap);
  }

  /** A table that runs onto another page repeats its header row at the top of it. */
  private repeatHead(table: HTMLTableElement): void {
    const head = table.tHead?.rows[0];
    if (!head) return;
    let page = this.pageAt(head.getBoundingClientRect());
    for (const row of [...table.tBodies].flatMap((b) => [...b.rows])) {
      const at = this.pageAt(row.getBoundingClientRect());
      if (at === page) continue;
      page = at;
      const again = head.cloneNode(true) as HTMLTableRowElement;
      again.className = 'again';
      again.setAttribute('aria-hidden', 'true');
      row.before(again);
    }
  }

  /** Counts the pages from where the content's end mark falls. */
  private measure(): void {
    const end = this.flow.querySelector<HTMLElement>('.book-end');
    const flowBox = this.flow.getBoundingClientRect();
    const scale = flowBox.width / this.flow.offsetWidth || 1;
    const left = end ? (end.getBoundingClientRect().left - flowBox.left) / scale : 0;
    this.pageCount = pageOf(left, this.pageW, this.gap) + 1;
  }

  private show(spread: number): void {
    this.spread = spread;
    this.flow.style.transform = `translateX(${-spread * 2 * (this.pageW + this.gap)}px)`;
    this.folios[0].textContent = folioOf(spread * 2, this.lead, this.pageCount);
    this.folios[1].textContent = folioOf(spread * 2 + 1, this.lead, this.pageCount);
    this.corners[0].classList.toggle('on', spread > 0);
    this.corners[1].classList.toggle('on', spread < this.spreads - 1);
    this.focusSpread();
  }

  /**
   * Only the spread in view takes the keyboard: a link on another page can't be tabbed to, so
   * focusing it can never slide the pages out of line.
   */
  private focusSpread(): void {
    const seen = new Set([this.spread * 2, this.spread * 2 + 1]);
    for (const node of this.flow.querySelectorAll<HTMLElement>('a[href], a[tabindex], button, summary, input, select, textarea, [tabindex]')) {
      if (node.dataset.tab === undefined) node.dataset.tab = node.getAttribute('tabindex') ?? '';
      const here = seen.has(this.pageAt(node.getBoundingClientRect()));
      if (here) { if (node.dataset.tab) node.setAttribute('tabindex', node.dataset.tab); else node.removeAttribute('tabindex'); }
      else { node.tabIndex = -1; if (document.activeElement === node) node.blur(); }
    }
    this.clip.scrollLeft = 0;
    this.clip.scrollTop = 0;
  }

  /** Turns one spread: 1 = on, -1 = back. Resolves false when there is no page that way. */
  async turnPage(dir: -1 | 1): Promise<boolean> {
    const next = this.spread + dir;
    if (next < 0 || next >= this.spreads || this.turning) return false;
    this.turning = true;
    this.events.turned();
    this.flow.classList.add('turning', dir > 0 ? 'fwd' : 'back');
    // A journal's cover: the first turn covers its inside, and turning back to the start shows it again.
    const cover = this.coverTo(next === 0 ? 1 : 0);
    await wait(170);
    this.show(next);
    this.flow.classList.remove('turning');
    await wait(20);
    this.flow.classList.remove('fwd', 'back');
    await Promise.all([wait(170), cover]);
    this.turning = false;
    return true;
  }

  /** Fades the inside of a journal's cover in (1) or out (0) over a turn; nothing for a book. */
  private async coverTo(to: number): Promise<void> {
    if (!this.lead || this.coverShown === to) return;
    const from = this.coverShown;
    await animate(360, (k) => this.setCover(from + (to - from) * smooth(0, 1, k)));
  }

  /** How much of the inside of a journal's cover shows (0 to 1), once the book is open. */
  private setCover(k: number): void {
    if (!this.lead) return;
    this.coverShown = k;
    if (this.turn >= 1) this.inside.alpha = k;
  }

  /** Whether the inside of the cover shows over the left page now (a journal on its first spread). */
  get coverOn(): boolean { return this.lead > 0 && this.coverShown > 0.5; }
  private turning = false;

  /** Back to the first spread, in one turn. */
  async toFirst(): Promise<boolean> {
    if (this.spread === 0 || this.turning) return false;
    this.turning = true;
    this.events.turned();
    this.flow.classList.add('turning', 'back');
    const cover = this.coverTo(1);
    await wait(170);
    this.show(0);
    this.flow.classList.remove('turning');
    await wait(20);
    this.flow.classList.remove('back');
    await Promise.all([wait(170), cover]);
    this.turning = false;
    return true;
  }

  private _interactive = false;

  get interactive(): boolean {
    return this._interactive;
  }

  /**
   * On only while the book is open and is what the reader is using. Off while it rises, opens,
   * closes or sits behind a page: then nothing on its pages (links, pictures, the corners) can
   * be clicked, focused or reached with Tab, whatever its opacity.
   */
  set interactive(on: boolean) {
    this._interactive = on;
    this.el.inert = !on;
    if (!on && this.el.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
  }

  /** Sizes and places the book: as tall as the theme says, centered, never wider than the screen. */
  private apply(): void {
    const sw = this.app.screen.width, sh = this.app.screen.height;
    const [W, H] = this.size;
    const scale = Math.min((sh * this.def.height) / H, (sw * 0.96) / W);
    const shift = this.shiftClosed * (1 - ease(this.turn));
    const x = (sw - W * scale) / 2 + shift * scale;
    const y = (sh - H * scale) / 2 + (1 - this.rise) * sh * 0.8;
    this.holder.scale.set(scale);
    this.holder.position.set(x, y);
    this.root.alpha = Math.min(1, this.rise * 1.6) * (1 - 0.35 * this.dim) * (1 - this.away);
    this.el.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
    this.el.style.opacity = String(smooth(0.94, 1, this.turn) * (1 - this.dim) * (this.rise > 0.999 ? 1 : 0));
    this.el.style.pointerEvents = this.turn > 0.999 && this.dim < 0.01 ? 'auto' : 'none';
  }

  /** 0 = below the screen, 1 = in place. */
  setRise(k: number): void {
    this.rise = k;
    this.root.visible = k > 0.001;
    this.el.hidden = k <= 0.001;
    this.apply();
  }

  /** 0 = dimmed behind the reader … 1; 0 = clear. */
  setDim(k: number): void {
    this.dim = k;
    this.apply();
  }

  /** 0 = there, 1 = gone: while a page from outside its collection is open in front of it. */
  get awayNow(): number {
    return this.away;
  }

  setAway(k: number): void {
    this.away = k;
    this.apply();
  }

  /**
   * 0 = closed, 1 = open. The cover narrows toward the spine and darkens as it turns away;
   * past halfway its inside widens out to the left. The open spread comes up beneath it.
   */
  setTurn(k: number): void {
    this.turn = k;
    const boardW = this.front.texture.width;
    const insideW = this.inside.texture.width;
    const t = ease(k);
    const c = Math.cos(Math.PI * t);
    if (t < 0.5) {
      this.front.visible = true;
      this.inside.visible = false;
      this.front.scale.set(this.cs * c, this.cs);
    } else {
      this.front.visible = false;
      this.inside.visible = true;
      // The inside is as wide as the cover was; a journal's lands at its own width, as the
      // left half of the open spread it stays on.
      const hs = this.inside.texture.height ? this.size[1] / this.inside.texture.height : 1;
      const wide = this.lead ? insideW * hs : boardW * this.cs;
      this.inside.scale.set((-c * wide) / insideW, hs);
    }
    this.shade.brightness(0.55 + 0.45 * Math.abs(c), false);
    // Nothing is ever half see-through over the book: the right pages come in while the board
    // still covers most of them, and the closed spine and the inside of the cover give way to
    // the open painting only once the cover has landed on it.
    this.openRight.alpha = smooth(0, 0.12, k);
    this.openLeft.alpha = smooth(0.8, 0.94, k);
    this.spine.alpha = 1 - smooth(0.94, 1, k);
    // A journal keeps the inside of its cover on the left of its first spread.
    this.inside.alpha = this.lead ? (k >= 1 ? this.coverShown : 1) : 1 - smooth(0.94, 1, k);
    this.apply();
  }

  async slide(ms: number, up: boolean): Promise<void> {
    await animate(ms, (k) => this.setRise(ease(up ? k : 1 - k)));
  }

  async open(ms = 1100): Promise<void> {
    await animate(ms, (k) => this.setTurn(k));
  }

  async close(ms = 900): Promise<void> {
    await animate(ms, (k) => this.setTurn(1 - k));
  }
}
