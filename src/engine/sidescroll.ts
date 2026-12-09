// The slim scroll that opens from the sides (the sky's bright star opens it, its theme's
// `sideScroll`): it rises closed, its two rollers side by side, then they travel apart and the
// parchment between them carries a README's pictures as one row (scrollgrid.ts buildRow), with
// its title at the top left. A short row opens the scroll only as wide as it needs (never
// narrower than `minSheet`); a long one opens it as wide as the screen allows (`maxWidth`) and
// scrolls sideways inside, its ends fading while more lies that way. The strip of parchment runs
// under both rollers, so its joins never show at any width. Like the other scrolls it is HTML:
// what it carries is crisp, and can be scrolled with the wheel, a drag, the keys or Tab.
import type { SideScrollDef } from './types';

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/** How far the pointer must move before a press on the row is a drag, not a click (screen pixels). */
export const DRAG_THRESHOLD = 6;
/** The screen the theme's `scale` is given for. */
const BASE: [number, number] = [1920, 1080];

/** The scroll's shape for one screen and one row, in the art's pixels unless said otherwise. */
export interface SideGeometry {
  scale: number;
  /** How much strip shows between the two rollers' paintings when open (0 = closed). */
  between: number;
  /** How wide the parchment shows from one roller's tube to the other's, when open. */
  visible: number;
  /** Whether the row is wider than the parchment, and scrolls. */
  overflow: boolean;
}

/**
 * Works out the scroll's shape. `row` is the row's width with its padding and `title` the
 * title's, in the art's pixels; `rollers` the two rollers' painting widths. The whole scroll,
 * rollers and all, is never wider than `maxWidth` of the screen.
 */
export function sideGeometry(def: SideScrollDef, sw: number, sh: number, row: number, title: number, rollers: [number, number]): SideGeometry {
  const [lw, rw] = rollers;
  const [il, ir] = def.inset;
  const tubes = lw + rw - il - ir; // what the rollers' own parchment shows, closed
  let scale = def.scale * Math.min(sw / BASE[0], sh / BASE[1]);
  // On a very narrow screen the rollers and a little parchment still fit.
  scale = Math.max(0.05, Math.min(scale, (def.maxWidth * sw) / (lw + rw + 2 * def.under)));
  const least = Math.max(0, def.minSheet - 2 * def.under) + tubes;
  const need = Math.max(row, def.title[0] + title + def.pad);
  const most = Math.max(tubes, (def.maxWidth * sw) / scale - il - ir);
  const visible = Math.min(Math.max(least, need), most);
  return { scale, between: Math.max(0, visible - tubes), visible, overflow: need > visible + 0.5 };
}

export class SideScroll {
  readonly root: HTMLElement;
  private frame: HTMLElement;
  private sheet: HTMLElement;
  private left: HTMLElement;
  private right: HTMLElement;
  private text: HTMLElement;
  private view: HTMLElement;
  private geo: SideGeometry | null = null;
  private rollers: [number, number] = [0, 0];
  private rise = 0;
  private open = 0;
  private shown = 0;
  private _interactive = false;
  // A press on the row: where it began, and whether it has become a drag.
  private press: { x: number; left: number; id: number; drag: boolean } | null = null;
  private swallowClick = false;

  /** `title` and `row` are what the parchment carries, built by the caller; the cards do their own work. */
  constructor(host: HTMLElement, private def: SideScrollDef, base: string, private title: HTMLElement, private row: HTMLElement) {
    const url = (file: string) => `url("${new URL(base + file, location.href).href}")`;
    const div = (cls: string) => { const d = document.createElement('div'); d.className = cls; return d; };
    this.root = div('side-scroll');
    this.root.hidden = true;
    this.root.inert = true;
    this.frame = div('side-frame');
    this.frame.style.height = `${def.height}px`;
    this.sheet = div('side-sheet');
    this.sheet.style.backgroundImage = url(def.strip);
    this.left = div('side-roller left');
    this.left.style.backgroundImage = url(def.left);
    this.right = div('side-roller right');
    this.right.style.backgroundImage = url(def.right);
    this.text = div('side-text');
    this.text.style.top = `${def.band[0]}px`;
    this.text.style.height = `${def.band[1] - def.band[0]}px`;
    this.text.style.left = `${def.inset[0]}px`;
    this.text.style.fontSize = `${def.fontSize}px`;
    this.text.style.setProperty('--picture', `${def.picture}px`);
    this.text.style.setProperty('--gap', `${def.gap}px`);
    title.style.left = `${def.title[0]}px`;
    title.style.top = `${def.title[1]}px`;
    this.view = div('side-view');
    this.view.style.top = `${def.row}px`;
    row.style.paddingLeft = row.style.paddingRight = `${def.pad}px`;
    this.view.appendChild(row);
    this.text.append(title, this.view);
    this.frame.append(this.sheet, this.left, this.right, this.text);
    this.root.appendChild(this.frame);
    host.appendChild(this.root);

    this.view.addEventListener('scroll', () => this.markMore());
    this.view.addEventListener('wheel', (e) => this.onWheel(e), { passive: false });
    this.view.addEventListener('pointerdown', (e) => this.onDown(e));
    this.view.addEventListener('pointermove', (e) => this.onDrag(e));
    this.view.addEventListener('pointerup', (e) => this.onUp(e));
    this.view.addEventListener('pointercancel', (e) => this.onUp(e));
    this.view.addEventListener('lostpointercapture', (e) => { if (this.press?.id === e.pointerId) this.endPress(); });
    // A drag's release is not a click on the card under it.
    this.view.addEventListener('click', (e) => {
      if (!this.swallowClick) return;
      this.swallowClick = false;
      e.preventDefault();
      e.stopPropagation();
    }, true);
    // Tab onto a card out of view brings it in.
    this.view.addEventListener('focusin', (e) => { if (e.target instanceof HTMLElement && e.target !== this.view) this.reveal(e.target); });
    window.addEventListener('resize', () => { if (!this.root.hidden) this.layout(); });
  }

  /**
   * Loads the three paintings first, so nothing pops in while the scroll rises, and nothing is
   * put on the page (or listens for resizing) when one of them fails to load.
   */
  static async load(host: HTMLElement, def: SideScrollDef, base: string, content: { title: HTMLElement; row: HTMLElement }): Promise<SideScroll> {
    const widths = await Promise.all([def.left, def.right, def.strip].map(async (file) => {
      const img = new Image();
      img.src = base + file;
      await img.decode();
      return img.naturalWidth * (def.height / (img.naturalHeight || def.height));
    }));
    const s = new SideScroll(host, def, base, content.title, content.row);
    s.setRollers([widths[0], widths[1]], widths[2]);
    return s;
  }

  /** The rollers' painting widths and the strip's (one repeat), at the scroll's height. */
  setRollers(rollers: [number, number], strip: number): void {
    this.rollers = rollers;
    this.left.style.width = `${rollers[0]}px`;
    this.right.style.width = `${rollers[1]}px`;
    this.sheet.style.backgroundSize = `${strip}px ${this.def.height}px`;
  }

  get interactive(): boolean { return this._interactive; }

  /** Off while it moves or a page is open over it: then nothing on it can be clicked or reached with Tab. */
  set interactive(on: boolean) {
    this._interactive = on;
    this.root.classList.toggle('live', on);
    this.root.inert = !on;
    if (!on) this.endPress();
    if (on) this.view.focus({ preventScroll: true });
  }

  /** The shape now, for tests and the caller. */
  get geometry(): SideGeometry | null { return this.geo; }

  /** Sizes the scroll for the screen and the row, keeping the place the row is scrolled to. */
  layout(): void {
    const was = this.root.hidden;
    const read = this.view.scrollLeft;
    this.root.hidden = false;
    const rowW = this.row.offsetWidth;
    const titleW = this.title.offsetWidth;
    this.root.hidden = was;
    this.geo = sideGeometry(this.def, window.innerWidth, window.innerHeight, rowW, titleW, this.rollers);
    this.text.style.width = `${this.geo.visible}px`;
    this.apply();
    this.view.scrollLeft = Math.max(0, Math.min(read, this.view.scrollWidth - this.view.clientWidth));
    this.markMore();
  }

  /** 0 below the screen … 1 in place; 0 closed … 1 open; the row 0 hidden … 1 shown. */
  setRise(k: number): void { this.rise = k; this.root.hidden = k <= 0.001; this.apply(); }
  setOpen(k: number): void { this.open = k; this.apply(); }
  setShown(k: number): void { this.shown = k; this.apply(); }

  private apply(): void {
    const g = this.geo;
    if (!g) return;
    const [lw, rw] = this.rollers;
    const between = g.between * ease(this.open);
    const width = lw + between + rw;
    const sw = window.innerWidth, sh = window.innerHeight;
    const x = (sw - width * g.scale) / 2;
    const y = (sh - this.def.height * g.scale) / 2 + (1 - this.rise) * sh * 0.75;
    this.frame.style.width = `${width}px`;
    this.frame.style.transform = `translate(${x}px, ${y}px) scale(${g.scale})`;
    this.root.style.opacity = String(Math.min(1, this.rise * 1.6));
    // The strip from under the left roller to under the right one, whatever the opening.
    this.sheet.style.left = `${lw - this.def.under}px`;
    this.sheet.style.width = `${between + 2 * this.def.under}px`;
    this.right.style.left = `${lw + between}px`;
    this.text.style.visibility = this.shown > 0.001 ? 'visible' : 'hidden';
    this.text.style.opacity = String(this.shown);
    this.root.classList.toggle('overflow', g.overflow);
  }

  /** Marks whether more of the row lies past either end of the parchment. */
  private markMore(): void {
    const v = this.view;
    const over = !!this.geo?.overflow;
    this.root.classList.toggle('more-left', over && v.scrollLeft > 2);
    this.root.classList.toggle('more-right', over && v.scrollLeft + v.clientWidth < v.scrollWidth - 2);
  }

  /**
   * One card's step along the row, in the row's pixels: measured between the first two cards as
   * laid out, so it follows whatever the theme's CSS makes of a card (one card alone: its own
   * width and the gap).
   */
  private get step(): number {
    const cards = this.view.querySelectorAll<HTMLElement>('.card');
    const d = cards.length > 1 ? cards[1].offsetLeft - cards[0].offsetLeft : 0;
    if (d > 0) return d;
    return (cards[0]?.offsetWidth || this.def.picture) + this.def.gap;
  }

  /** Scrolls the row: by a card (±1), a parchment's width (±2), or to either end (±3). */
  scroll(dir: -3 | -2 | -1 | 1 | 2 | 3): void {
    if (!this._interactive) return;
    const v = this.view;
    if (Math.abs(dir) === 3) v.scrollTo({ left: dir > 0 ? v.scrollWidth : 0, behavior: 'smooth' });
    else v.scrollBy({ left: Math.sign(dir) * (Math.abs(dir) === 2 ? v.clientWidth * 0.85 : this.step), behavior: 'smooth' });
  }

  /** Back to the row's start, for the next time the scroll opens. */
  toStart(): void { this.view.scrollLeft = 0; this.markMore(); }

  /** How far along the row is scrolled, kept while a page is open over it. */
  get scrollLeft(): number { return this.view.scrollLeft; }

  /** Dims the scroll while a page is open over it (0 clear, 1 dimmed). */
  setDim(k: number): void {
    this.frame.style.filter = k > 0.001 ? `brightness(${1 - 0.45 * k}) blur(${1.5 * k}px)` : '';
  }

  /** A sideways wheel or trackpad moves the row as it is; a plain wheel's up and down moves it along. */
  private onWheel(e: WheelEvent): void {
    if (!this.geo?.overflow || e.deltaX !== 0 || e.deltaY === 0) return;
    e.preventDefault();
    const unit = e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? this.view.clientWidth : 1;
    this.view.scrollLeft += e.deltaY * unit;
  }

  /**
   * A new press starts clean: any press left from a gesture that never ended here is dropped,
   * and so is a drag's click-swallowing that no click came to use. Until the press becomes a
   * drag (and captures the pointer), its release or cancel is caught on the window too, so a
   * release outside the row still ends it.
   */
  private onDown(e: PointerEvent): void {
    this.swallowClick = false;
    if (this.press) this.endPress();
    if (e.button !== 0 || !this._interactive || !this.geo?.overflow) return;
    this.press = { x: e.clientX, left: this.view.scrollLeft, id: e.pointerId, drag: false };
    window.addEventListener('pointerup', this.onWindowUp);
    window.addEventListener('pointercancel', this.onWindowUp);
  }

  private readonly onWindowUp = (e: PointerEvent): void => {
    if (this.press?.id === e.pointerId && !this.press.drag) this.endPress();
  };

  private onDrag(e: PointerEvent): void {
    const p = this.press;
    if (!p || e.pointerId !== p.id) return;
    const dx = e.clientX - p.x;
    if (!p.drag && Math.abs(dx) < DRAG_THRESHOLD) return;
    if (!p.drag) {
      p.drag = true;
      this.root.classList.add('dragging');
      try { this.view.setPointerCapture(p.id); } catch { /* gone */ }
    }
    this.view.scrollLeft = p.left - dx / (this.geo?.scale || 1);
  }

  private onUp(e: PointerEvent): void {
    const p = this.press;
    if (!p || e.pointerId !== p.id) return;
    if (p.drag) this.swallowClick = e.type === 'pointerup';
    this.endPress();
  }

  private endPress(): void {
    const p = this.press;
    this.press = null;
    window.removeEventListener('pointerup', this.onWindowUp);
    window.removeEventListener('pointercancel', this.onWindowUp);
    this.root.classList.remove('dragging');
    if (p?.drag) { try { this.view.releasePointerCapture(p.id); } catch { /* gone */ } }
  }

  /** Brings a card into view, with the row's padding around it. */
  private reveal(card: HTMLElement): void {
    const v = this.view;
    const at = card.offsetLeft, w = card.offsetWidth, pad = this.def.pad;
    if (at - pad < v.scrollLeft) v.scrollLeft = Math.max(0, at - pad);
    else if (at + w + pad > v.scrollLeft + v.clientWidth) v.scrollLeft = at + w + pad - v.clientWidth;
  }
}
