// The scroll that rises for an index: rolled, it comes up over the softened room, then the
// bottom roller travels down and the parchment between the rollers carries what it was given:
// a category's table (scrolltable.ts) or a README's picture grid (scrollgrid.ts). A short table unrolls only as far as it needs; a long one unrolls
// to the screen's height and scrolls inside, with a soft fade while more lies below. The art
// and its measurements come from the theme (indexes/<id>/index.json). The scroll is HTML, so
// what it carries is crisp, can be scrolled the usual ways, and nothing in it is drawn by hand.
import type { ScrollArt } from './types';

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const smooth = (a: number, b: number, k: number) => { const t = Math.min(1, Math.max(0, (k - a) / (b - a))); return t * t * (3 - 2 * t); };

/**
 * Share of the screen the open scroll may fill; the sheet the scale is chosen for, so a good
 * stretch of the table shows at a comfortable size; and the shortest sheet it unrolls to.
 */
const FILL_H = 0.92;
const FILL_W = 0.46;
const FOR_SHEET = 700;
const MIN_SHEET = 180;
const READABLE = 15;
/** Room above and below the table on the parchment, in frame pixels. */
const PAD_TOP = 18;
const PAD_BOTTOM = 26;

/**
 * The scroll's shape for one screen, in frame pixels: where the sheet starts, how far it
 * unrolls (`sheet`), where it starts closed (`closed`, negative: the bottom roller then sits
 * behind the top one), and the scale and place on screen.
 */
export interface ScrollGeometry {
  scale: number;
  x: number;
  y: number;
  start: number;
  closed: number;
  sheet: number;
  overflow: boolean;
}

/** Works out the scroll's shape: `need` is the table's height on the parchment, in frame pixels. */
export function scrollGeometry(def: ScrollArt, sw: number, sh: number, need: number, rolledHeight: number): ScrollGeometry {
  const start = def.top.band[1] + 2; // the sheet starts just under the top roll's bands
  const below = def.bottom.band[1] - def.bottom.feather + 4; // the bottom roller under the sheet's end
  const topBand = (def.top.band[0] + def.top.band[1]) / 2;
  const bottomBand = (def.bottom.band[0] + def.bottom.band[1]) / 2;
  // Closed, the bottom roll lies behind the top one, band on band.
  const closed = topBand - bottomBand - start + def.bottom.feather;
  // Never so small the table is hard to read (READABLE px on screen), as long as the scroll fits.
  const fits = Math.min((sw * 0.92) / def.width, (sh * FILL_H) / (start + MIN_SHEET + below));
  const scale = Math.min(Math.max(Math.min((sw * FILL_W) / def.width, (sh * FILL_H) / (start + FOR_SHEET + below), 1.4), READABLE / def.fontSize), fits);
  const most = Math.max(MIN_SHEET, (sh * FILL_H) / scale - start - below);
  const want = Math.max(MIN_SHEET, need);
  const sheet = Math.min(want, most);
  const total = (start + sheet + below) * scale;
  return {
    scale,
    x: (sw - def.width * scale) / 2,
    y: Math.max(0, (sh - Math.max(total, rolledHeight * scale)) / 2),
    start,
    closed,
    sheet,
    overflow: want > most + 0.5,
  };
}

export class Scroll {
  readonly root: HTMLElement;
  private frame: HTMLElement;
  private rolled: HTMLElement;
  private top: HTMLElement;
  private sheet: HTMLElement;
  private text: HTMLElement;
  private bottom: HTMLElement;
  private more: HTMLElement;
  private geo!: ScrollGeometry;
  private rise = 0;
  private open = 0;
  private shown = 0;
  private rolledHeight = 0;
  private _interactive = false;

  /** `content` is what the parchment carries, built by the caller; its buttons do their own work. */
  constructor(host: HTMLElement, private def: ScrollArt, base: string, content: HTMLElement) {
    const url = (file: string) => `url("${new URL(base + file, location.href).href}")`;
    const div = (cls: string) => { const d = document.createElement('div'); d.className = cls; return d; };
    this.root = div('scroll-index');
    this.root.hidden = true;
    this.root.inert = true;
    this.frame = div('scroll-frame');
    this.frame.style.width = `${def.width}px`;

    this.rolled = div('scroll-rolled');
    this.rolled.style.backgroundImage = url(def.rolled.image);
    this.rolled.style.top = `${def.top.band[0] - def.rolled.band[0]}px`;

    this.top = div('scroll-top');
    this.top.style.backgroundImage = url(def.top.image);

    // The sheet: the top roller's flap, then the strip repeated down as far as it unrolls.
    this.sheet = div('scroll-sheet');
    this.text = div('scroll-text');
    this.text.tabIndex = -1;
    this.text.style.left = `${def.text[0]}px`;
    this.text.style.width = `${def.text[1] - def.text[0]}px`;
    this.text.style.fontSize = `${def.fontSize}px`;
    this.text.style.paddingTop = `${PAD_TOP}px`;
    this.text.style.paddingBottom = `${PAD_BOTTOM + def.bottom.feather}px`;
    this.text.appendChild(content);
    this.text.addEventListener('scroll', () => this.markMore());
    this.more = div('scroll-more');
    this.sheet.append(this.text, this.more);

    this.bottom = div('scroll-bottom');
    this.bottom.style.backgroundImage = url(def.bottom.image);

    this.frame.append(this.sheet, this.bottom, this.top, this.rolled);
    this.root.appendChild(this.frame);
    host.appendChild(this.root);

    const start = def.top.band[1] + 2;
    this.top.style.height = `${start}px`;
    this.sheet.style.top = `${start}px`;
    this.sheet.style.backgroundImage = `${url(def.top.image)}, ${url(def.strip.image)}`;
    this.sheet.style.backgroundPosition = `0 ${-start}px, 0 ${def.top.cut - start}px`;
    this.sheet.style.backgroundRepeat = 'no-repeat, repeat-y';
    this.sheet.style.backgroundSize = `${def.width}px auto, ${def.width}px ${def.strip.height}px`;
    window.addEventListener('resize', () => { if (!this.root.hidden) this.layout(); });
  }

  /**
   * Loads the images first, so nothing pops in while the scroll rises, and so nothing is put on
   * the page (or listens for resizing) when one of them fails to load.
   */
  static async load(host: HTMLElement, def: ScrollArt, base: string, content: HTMLElement): Promise<Scroll> {
    const sizes = await Promise.all([def.rolled.image, def.top.image, def.bottom.image, def.strip.image].map(async (file) => {
      const img = new Image();
      img.src = base + file;
      await img.decode();
      return img.naturalHeight;
    }));
    const scroll = new Scroll(host, def, base, content);
    scroll.rolledHeight = sizes[0];
    scroll.rolled.style.height = `${sizes[0]}px`;
    scroll.bottom.style.height = `${sizes[2]}px`;
    return scroll;
  }

  get interactive(): boolean {
    return this._interactive;
  }

  /** Off while a page is open over the scroll: then nothing on it can be clicked or reached with Tab. */
  set interactive(on: boolean) {
    this._interactive = on;
    this.root.classList.toggle('live', on);
    this.root.inert = !on;
    if (on) this.text.focus({ preventScroll: true });
  }

  /** Sizes the scroll for the screen and the table, keeping the place it is read to. */
  layout(): void {
    const was = this.root.hidden;
    const read = this.text.scrollTop;
    this.root.hidden = false;
    // The table's height at the frame's own size: the text box is laid out unscaled inside.
    // Measuring at full height loses the scroll position, so it is put back after.
    const kept = this.text.style.height;
    this.text.style.height = 'auto';
    const need = this.text.scrollHeight;
    this.text.style.height = kept;
    this.root.hidden = was;
    this.geo = scrollGeometry(this.def, window.innerWidth, window.innerHeight, need, this.rolledHeight);
    this.apply();
    this.text.scrollTop = Math.max(0, Math.min(read, this.text.scrollHeight - this.text.clientHeight));
    this.markMore();
  }

  /** How far it has risen (0 below the screen, 1 in place), unrolled (0 rolled, 1 open), and the table shown. */
  setRise(k: number): void { this.rise = k; this.root.hidden = k <= 0.001; this.apply(); }
  setOpen(k: number): void { this.open = k; this.apply(); }
  setShown(k: number): void { this.shown = k; this.apply(); }

  private apply(): void {
    const g = this.geo;
    if (!g) return;
    const sh = window.innerHeight;
    this.frame.style.transform = `translate(${g.x}px, ${g.y + (1 - this.rise) * sh * 0.75}px) scale(${g.scale})`;
    this.root.style.opacity = String(Math.min(1, this.rise * 1.6));
    const k = ease(this.open);
    const h = g.closed + (g.sheet - g.closed) * k;
    this.sheet.style.height = `${Math.max(0, h)}px`;
    const bottomTop = g.start + h - this.def.bottom.feather;
    this.bottom.style.top = `${bottomTop}px`;
    // While the bottom roller still lies behind the top one, nothing of it shows above the top
    // roll: it is cut off above the roll's middle (the roll is rounder than its end bands).
    const hide = (this.def.top.band[0] + this.def.top.band[1]) / 2 - bottomTop;
    this.bottom.style.clipPath = hide > 0 ? `inset(${hide}px 0 0 0)` : '';
    this.text.style.height = `${Math.max(0, g.sheet)}px`;
    this.text.style.visibility = this.shown > 0.001 ? 'visible' : 'hidden';
    this.text.style.opacity = String(this.shown);
    // The rolled painting gives way to the two rollers as soon as they part.
    this.rolled.style.opacity = String(1 - smooth(0, 0.1, this.open));
    this.root.classList.toggle('overflow', g.overflow);
    this.markMore();
  }

  /** Marks whether more of the table lies below the parchment's edge. */
  private markMore(): void {
    const t = this.text;
    const more = this.geo?.overflow && t.scrollTop + t.clientHeight < t.scrollHeight - 2;
    this.root.classList.toggle('more', !!more);
  }

  /** Scrolls the table: by a few lines (±1), a screenful (±2), or to either end (±3). */
  scroll(dir: -3 | -2 | -1 | 1 | 2 | 3): void {
    if (!this._interactive) return;
    const t = this.text;
    const line = this.def.fontSize * 1.6 * 2;
    if (Math.abs(dir) === 3) t.scrollTo({ top: dir > 0 ? t.scrollHeight : 0, behavior: 'smooth' });
    else t.scrollBy({ top: Math.sign(dir) * (Math.abs(dir) === 2 ? t.clientHeight * 0.85 : line), behavior: 'smooth' });
  }

  /** Back to the top, for the next time the scroll opens. */
  toTop(): void { this.text.scrollTop = 0; }

  /** How far down the table is read, kept while a page is open over it. */
  get scrollTop(): number { return this.text.scrollTop; }

  /** Dims the scroll while a page is open over it (0 clear, 1 dimmed). */
  setDim(k: number): void {
    this.frame.style.filter = k > 0.001 ? `brightness(${1 - 0.45 * k}) blur(${1.5 * k}px)` : '';
  }
}
