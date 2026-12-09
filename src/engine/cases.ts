// The scroll cases that rise for an index (Spells): one metal case per page, lying on its side
// in a column over the softened room, its page's name engraved on its plate. Hovered, a case's
// lid swings up on its hinge and, once it is mostly open, the scroll inside slides out; leaving,
// the scroll goes back in first and the lid shuts. A click opens the page. When there are more
// cases than fit, the column scrolls a case at a time and fades at the edge where more wait.
//
// The art and its measurements come from the theme (indexes/<id>/index.json); nothing here knows
// how many pages there are or what they are called. The cases are HTML: every piece is an image
// in one shared frame, the lid turns about its hinge, and the names are real text.
//
// The pure parts (the column's shape, a case's pose for its openness, the name's fit, which case
// the pointer is on, and the openness of each case) are exported for the tests.
import type { CasesDef, CaseMetal } from './types';
import { AlphaHitMask } from './hit';

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** How long one case takes to rise into place, before the beat (`column.stagger`) between cases. */
const RISE_MS = 700;
/** The line height of an engraved name, as a share of its size. */
const LINE = 1.12;
/** The space between an engraved name's letters, as a share of its size. */
const TRACK = 0.06;

export interface View { w: number; h: number }

/** The column's shape on one screen, in screen pixels. */
export interface ColumnLayout {
  scale: number;
  /** Screen x of every case's frame. */
  x: number;
  /** A case's body on screen, the gap below it, and the step from one case to the next. */
  bodyH: number;
  gap: number;
  pitch: number;
  /** The band the column keeps to. */
  areaTop: number;
  areaH: number;
  /** Screen y of the first case's body, scrolled to the top. */
  top: number;
  /** How far the column scrolls: 0 when every case fits. */
  max: number;
  /** How many whole cases show at once. */
  shows: number;
}

/**
 * Lays out `count` cases on a screen. A case is `column.width` of the screen wide, or smaller when
 * the screen is too short for even one. The column is spaced by the closed case's bounds
 * (`body`), never by the frame, which keeps room around the case for the lid and the scroll.
 * A column that fits sits in the middle of its band; one that doesn't starts at the band's top.
 */
export function columnLayout(count: number, view: View, def: CasesDef): ColumnLayout {
  const [bx, , bw, bh] = def.body;
  const c = def.column;
  const areaTop = view.h * c.top;
  const areaH = Math.max(1, view.h * (1 - c.top - c.bottom));
  const scale = Math.max(0.01, Math.min((view.w * c.width) / bw, areaH / bh));
  const bodyH = bh * scale;
  const gap = bodyH * c.gap;
  const pitch = bodyH + gap;
  const need = count > 0 ? count * bodyH + (count - 1) * gap : 0;
  const max = need > areaH + 0.5 ? need - areaH : 0;
  const shows = Math.max(1, Math.min(count, Math.floor((areaH + gap + 0.5) / pitch)));
  return {
    scale,
    x: (view.w - bw * scale) / 2 - bx * scale,
    bodyH,
    gap,
    pitch,
    areaTop,
    areaH,
    top: max > 0 ? areaTop : areaTop + (areaH - need) / 2,
    max,
    shows,
  };
}

/** Screen y of case `i`'s frame, with the column scrolled `offset` down. */
export function caseY(layout: ColumnLayout, def: CasesDef, i: number, offset: number): number {
  return layout.top + i * layout.pitch - offset - def.body[1] * layout.scale;
}

/** The cases at least partly inside the column's band, scrolled `offset` down: first and last, or null for none. */
export function visibleRange(layout: ColumnLayout, count: number, offset: number): [number, number] | null {
  let first = -1, last = -1;
  for (let i = 0; i < count; i++) {
    const top = layout.top + i * layout.pitch - offset;
    if (top + layout.bodyH > layout.areaTop + 0.5 && top < layout.areaTop + layout.areaH - 0.5) {
      if (first < 0) first = i;
      last = i;
    }
  }
  return first < 0 ? null : [first, last];
}

/** Where the column may rest: at each case's top, and at its very end. */
export function scrollStops(layout: ColumnLayout): number[] {
  if (layout.max <= 0) return [0];
  const stops: number[] = [];
  for (let s = 0; s < layout.max - 0.5; s += layout.pitch) stops.push(s);
  stops.push(layout.max);
  return stops;
}

/** The stop `dir` steps from `at`: one case (±1), a column's worth (±2), or either end (±3). */
export function stepStop(layout: ColumnLayout, at: number, dir: number): number {
  const stops = scrollStops(layout);
  if (Math.abs(dir) >= 3) return dir > 0 ? stops[stops.length - 1] : 0;
  const n = Math.abs(dir) >= 2 ? layout.shows : 1;
  // The stop at or nearest `at`, then n stops on.
  let here = 0;
  for (let i = 0; i < stops.length; i++) if (Math.abs(stops[i] - at) < Math.abs(stops[here] - at)) here = i;
  const to = Math.min(stops.length - 1, Math.max(0, here + Math.sign(dir) * n));
  return stops[to];
}

/** After a resize: the same case at the column's top, as far as the new column scrolls. */
export function keepPlace(offset: number, from: ColumnLayout, to: ColumnLayout): number {
  if (to.max <= 0) return 0;
  const top = Math.round(offset / from.pitch);
  return Math.min(top * to.pitch, to.max);
}

/** The metal of the `i`th case: they take turns down the column. */
export function metalOf(i: number, metals: CaseMetal[]): CaseMetal {
  return metals[((i % metals.length) + metals.length) % metals.length];
}

/**
 * A case's pose for its openness `t` (0 shut, 1 open): how far the lid has turned (`lid`, 0 to
 * 1, and `angle` in degrees) and how far the scroll has come out (`scroll`, 0 to 1, and `out` in
 * frame pixels). Both come from `t` alone, so a case reversing halfway is always in a pose it
 * passed through, and the scroll can only be out while the lid is at least `after` open.
 */
export interface Pose { lid: number; angle: number; scroll: number; out: number }

/** How long a case takes to open fully: the lid, and the scroll that follows it. */
export function openMs(def: CasesDef): number {
  return Math.max(def.lid.ms, def.lid.ms * def.scroll.after + def.scroll.ms);
}

export function pose(t: number, def: CasesDef): Pose {
  const at = clamp01(t) * openMs(def);
  const lid = clamp01(at / def.lid.ms);
  const scroll = clamp01((at - def.lid.ms * def.scroll.after) / def.scroll.ms);
  return { lid, angle: def.lid.open * ease(lid), scroll, out: def.scroll.peek * ease(scroll) };
}

/**
 * Every case's openness, moving toward its target at one fixed rate. Only one case is ever
 * opening: hovering another sends the last one back from wherever it is. `raised` is the order
 * the cases still open or opening are drawn in over the rest, the hovered one last (on top).
 */
export class Openness {
  readonly t: number[];
  private target: number[];
  private up: number[] = [];
  hovered: number | null = null;

  constructor(count: number, private ms: number) {
    this.t = new Array(count).fill(0);
    this.target = new Array(count).fill(0);
  }

  /** Hovers case `i`, or none; true when that changed anything. */
  hover(i: number | null): boolean {
    if (i !== null && (i < 0 || i >= this.t.length)) i = null;
    if (i === this.hovered) return false;
    if (this.hovered !== null) this.target[this.hovered] = 0;
    this.hovered = i;
    if (i !== null) {
      this.target[i] = 1;
      this.up = this.up.filter((j) => j !== i);
      this.up.push(i);
    }
    return true;
  }

  /** Moves every case `dt` ms on; true while anything is still moving. */
  step(dt: number): boolean {
    const d = dt / this.ms;
    let moving = false;
    for (const i of this.up) {
      const goal = this.target[i];
      const next = goal > this.t[i] ? Math.min(goal, this.t[i] + d) : Math.max(goal, this.t[i] - d);
      this.t[i] = next;
      if (next !== goal) moving = true;
    }
    this.up = this.up.filter((i) => this.t[i] > 0 || this.target[i] > 0);
    return moving;
  }

  targetOf(i: number): number { return this.target[i] ?? 0; }

  /** The cases opening now: never more than one. */
  get opening(): number[] {
    return this.up.filter((i) => this.target[i] === 1 && this.t[i] < 1);
  }

  /** The cases drawn over the rest, bottom to top. */
  get raised(): readonly number[] { return this.up; }
}

/** Anything that answers whether a point of a picture is solid: an AlphaHitMask, or a test's stand-in. */
export interface Mask { hit(x: number, y: number): boolean }
export interface CaseMasks { body: Mask; lid: Mask; pin: Mask; mouth: Mask }

/** A case as it stands on screen: its frame's place and scale, its pose, and its pieces' masks. */
export interface PlacedCase { index: number; x: number; y: number; scale: number; pose: Pose; masks: CaseMasks }

/** Where the scroll lies in the frame, at `out` past its resting place. */
export function scrollBox(def: CasesDef, size: [number, number], out: number): [number, number, number, number] {
  const w = size[0] * def.scroll.scale, h = size[1] * def.scroll.scale;
  return [def.scroll.mouthRight + out - w, def.scroll.centerY + def.scroll.drop - h / 2, w, h];
}

/**
 * The case the pointer (screen px, py) is on, or null. First the cases drawn over the rest, top
 * first: their turned lid, the scroll out of them, their open mouth, each by its own picture at
 * its pose. So the lid that swings over the case above, and the scroll sticking out, belong to
 * their own case. Then (unless `bodies` is false) every case's body, hinge pin and shut lid. A
 * gap between cases is nothing.
 */
export function pickCase(px: number, py: number, placed: PlacedCase[], raised: readonly number[], def: CasesDef, scrollMask: Mask, scrollSize: [number, number], bodies = true): number | null {
  const [hx, hy] = def.hinge;
  const local = (c: PlacedCase) => [(px - c.x) / c.scale, (py - c.y) / c.scale] as const;
  const onLid = (c: PlacedCase, fx: number, fy: number) => {
    const a = (c.pose.angle * Math.PI) / 180, dx = fx - hx, dy = fy - hy;
    // The lid turns up (counterclockwise on screen); turn the point back the other way.
    return c.masks.lid.hit(hx + dx * Math.cos(a) - dy * Math.sin(a), hy + dx * Math.sin(a) + dy * Math.cos(a));
  };
  const byIndex = new Map(placed.map((c) => [c.index, c]));
  for (let r = raised.length - 1; r >= 0; r--) {
    const c = byIndex.get(raised[r]);
    if (!c || c.pose.lid <= 0) continue;
    const [fx, fy] = local(c);
    if (onLid(c, fx, fy)) return c.index;
    if (c.pose.out > 0) {
      const [sx, sy] = scrollBox(def, scrollSize, c.pose.out);
      if (scrollMask.hit((fx - sx) / def.scroll.scale, (fy - sy) / def.scroll.scale)) return c.index;
    }
    if (c.masks.mouth.hit(fx, fy)) return c.index;
  }
  if (!bodies) return null;
  for (const c of placed) {
    const [fx, fy] = local(c);
    if (c.masks.body.hit(fx, fy) || c.masks.pin.hit(fx, fy) || onLid(c, fx, fy)) return c.index;
  }
  return null;
}

/** A name set to fit its plate: its size (frame px), its lines, and whether it had to be cut short. */
export interface LabelFit { size: number; lines: string[]; cut: boolean }
/** The width a line takes at a size, in the same pixels as the plate. */
export type Measure = (text: string, size: number) => number;

/**
 * Fits a name to its plate (`box`: width, height). On one line, as large as `maxSize`, shrinking
 * to `minSize`; then on two lines, broken between words where the lines come out most even;
 * then, as a last resort at `minSize`, the second line (or a single word too long for any line)
 * ends in an ellipsis. Whole letters only: nothing is cut through, and no name is refused.
 */
export function fitLabel(text: string, box: [number, number], measure: Measure, label: CasesDef['label']): LabelFit {
  const name = text.replace(/\s+/g, ' ').trim();
  const [w, h] = box;
  const min = Math.max(1, Math.floor(label.minSize));
  const lines = Math.max(1, Math.floor(label.lines));
  const one = Math.floor(Math.min(label.maxSize, h / LINE));
  for (let s = one; s >= min; s--) if (measure(name, s) <= w) return { size: s, lines: [name], cut: false };
  const words = name.split(' ');
  if (lines >= 2 && words.length > 1) {
    const two = Math.floor(Math.min(label.maxSize, h / (2 * LINE)));
    for (let s = two; s >= min; s--) {
      let best: { m: number; lines: string[] } | null = null;
      for (let k = 1; k < words.length; k++) {
        const a = words.slice(0, k).join(' '), b = words.slice(k).join(' ');
        const m = Math.max(measure(a, s), measure(b, s));
        if (m <= w && (!best || m < best.m)) best = { m, lines: [a, b] };
      }
      if (best) return { size: s, lines: best.lines, cut: false };
    }
  }
  // The last resort, at the smallest size.
  const s = min;
  const ellipsis = (line: string) => {
    if (measure(line, s) <= w) return line;
    let chars = Array.from(line);
    while (chars.length > 1 && measure(chars.join('').trimEnd() + '…', s) > w) chars = chars.slice(0, -1);
    return chars.join('').trimEnd() + '…';
  };
  let k = 0;
  while (k < words.length && measure(words.slice(0, k + 1).join(' '), s) <= w) k++;
  if (k === 0 || lines < 2) return { size: s, lines: [ellipsis(name)], cut: true };
  const rest = words.slice(k).join(' ');
  return { size: s, lines: [words.slice(0, k).join(' '), ellipsis(rest)], cut: measure(rest, s) > w };
}

/** A page as its case shows it. */
export interface CaseItem { id: string; title: string }

export interface CasesEvents {
  /** A case was clicked: open its page. */
  pick(id: string): void;
  /** The pointer came onto a case. */
  hover?(id: string): void;
}

interface CaseView {
  el: HTMLElement;
  mouth: HTMLElement;
  scroll: HTMLElement;
  lid: HTMLElement;
  masks: CaseMasks;
}

export class Cases {
  readonly root: HTMLElement;
  private column: HTMLElement;
  private views: CaseView[] = [];
  private state: Openness;
  private geo!: ColumnLayout;
  private offset = 0;
  private offsetTarget = 0;
  private rise = 0;
  private _interactive = false;
  private pointer: [number, number] | null = null;
  private frame = 0;
  private last = 0;
  readonly fits: LabelFit[] = [];

  /**
   * `masks` holds each piece's mask by file name (the scroll's too); `scrollSize` is the scroll
   * picture's own size. Use Cases.load, which reads them from the art.
   */
  constructor(host: HTMLElement, private def: CasesDef, base: string, readonly items: CaseItem[], masks: Map<string, Mask>, private scrollSize: [number, number], private events: CasesEvents, measure: Measure = canvasMeasure()) {
    const div = (cls: string) => { const d = document.createElement('div'); d.className = cls; return d; };
    const img = (cls: string, file: string) => {
      const i = document.createElement('img');
      i.className = cls;
      i.src = base + file;
      i.alt = '';
      i.draggable = false;
      return i;
    };
    const none: Mask = { hit: () => false };
    this.root = div('cases-index');
    this.root.hidden = true;
    this.root.inert = true;
    this.column = div('cases-column');
    this.root.append(this.column);
    this.state = new Openness(items.length, openMs(def));

    const [fw, fh] = def.frame;
    const [nx, ny, nw, nh] = def.nameplate;
    items.forEach((item, i) => {
      const metal = metalOf(i, def.metals);
      const el = div('case');
      el.style.width = `${fw}px`;
      el.style.height = `${fh}px`;
      const mouth = img('case-mouth', metal.mouth);
      const scroll = img('case-scroll', def.scroll.image);
      scroll.style.width = `${scrollSize[0] * def.scroll.scale}px`;
      scroll.style.height = `${scrollSize[1] * def.scroll.scale}px`;
      const [sx, sy] = scrollBox(def, scrollSize, 0);
      scroll.style.left = `${sx}px`;
      scroll.style.top = `${sy}px`;
      const lid = img('case-lid', metal.lid);
      lid.style.transformOrigin = `${def.hinge[0]}px ${def.hinge[1]}px`;
      // The name, engraved: dark ink cut into the plate, with a light edge under each stroke.
      const fit = fitLabel(item.title, [nw, nh], measure, def.label);
      this.fits.push(fit);
      const plate = div('case-plate');
      Object.assign(plate.style, { left: `${nx}px`, top: `${ny}px`, width: `${nw}px`, height: `${nh}px`, fontSize: `${fit.size}px`, lineHeight: String(LINE), letterSpacing: `${TRACK}em`, color: metal.ink });
      plate.style.textShadow = `0 1px 0 ${metal.shine}, 0 -1px 0 rgba(0,0,0,.25)`;
      for (const line of fit.lines) { const l = div('case-line'); l.textContent = line; plate.appendChild(l); }
      el.append(mouth, scroll, img('case-body', metal.body), plate, lid, img('case-pin', metal.pin));
      el.setAttribute('aria-label', item.title);
      this.column.appendChild(el);
      const m = (file: string) => masks.get(file) ?? none;
      this.views.push({ el, mouth, scroll, lid, masks: { body: m(metal.body), lid: m(metal.lid), pin: m(metal.pin), mouth: m(metal.mouth) } });
    });
    this.scrollMask = masks.get(def.scroll.image) ?? none;

    if (!items.length) {
      const empty = div('cases-empty');
      empty.textContent = def.emptyLabel;
      this.column.appendChild(empty);
    }
    host.appendChild(this.root);

    this.root.addEventListener('pointermove', (e) => { this.pointer = [e.clientX, e.clientY]; this.hoverAt(); });
    this.root.addEventListener('pointerleave', () => { this.pointer = null; this.clearHover(); });
    this.root.addEventListener('click', (e) => {
      if (!this._interactive) return;
      const i = this.pickAt(e.clientX, e.clientY);
      if (i !== null) this.events.pick(this.items[i].id);
    });
    this.root.addEventListener('wheel', (e) => {
      e.preventDefault();
      const d = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
      if (Math.abs(d) > 0.5) this.scroll(d > 0 ? 1 : -1);
    }, { passive: false });
    window.addEventListener('blur', () => this.clearHover());
    window.addEventListener('resize', () => { if (!this.root.hidden) this.layout(); });
  }

  private scrollMask: Mask;

  /**
   * Loads every piece first (and reads its mask from it), so nothing pops in while the cases
   * rise, and nothing is put on the page when one of them fails. No pages, nothing to load.
   */
  static async load(host: HTMLElement, def: CasesDef, base: string, items: CaseItem[], events: CasesEvents): Promise<Cases> {
    const masks = new Map<string, Mask>();
    let size: [number, number] = [0, 0];
    if (items.length) {
      await document.fonts.ready;
      const files = new Set<string>([def.scroll.image]);
      for (const m of def.metals) for (const f of [m.body, m.lid, m.pin, m.mouth]) files.add(f);
      await Promise.all([...files].map(async (f) => {
        const mask = await AlphaHitMask.fromUrl(base + f, 96);
        masks.set(f, mask);
        if (f === def.scroll.image) size = [mask.width, mask.height];
      }));
    }
    return new Cases(host, def, base, items, masks, size, events);
  }

  get interactive(): boolean { return this._interactive; }

  /** Off while a page is open over the cases, or while they rise or sink: no hover, no clicks. */
  set interactive(on: boolean) {
    this._interactive = on;
    this.root.classList.toggle('live', on);
    this.root.inert = !on;
    if (!on) this.clearHover();
  }

  get count(): number { return this.items.length; }
  get layoutNow(): ColumnLayout { return this.geo; }
  get openness(): Openness { return this.state; }
  get scrolled(): number { return this.offsetTarget; }

  /** Lets go of the hovered case: it closes from wherever it is. */
  clearHover(): void {
    if (this.state.hover(null)) this.changed();
  }

  /** Sizes the column for the screen, keeping the case at its top. */
  layout(): void {
    const next = columnLayout(this.items.length, { w: window.innerWidth, h: window.innerHeight }, this.def);
    if (this.geo) {
      this.offsetTarget = keepPlace(this.offsetTarget, this.geo, next);
      this.offset = this.offsetTarget;
    }
    this.geo = next;
    this.apply();
  }

  /** Back to the top, for the next time the cases rise. */
  toTop(): void { this.offset = this.offsetTarget = 0; }

  /** How long the whole column takes to rise: each case a beat after the one above it. */
  get riseMs(): number {
    const shown = this.geo ? this.geo.shows : 1;
    return RISE_MS + this.def.column.stagger * Math.max(0, shown - 1);
  }

  /** How far the column has risen (0 below the screen, 1 in place), one case after another. */
  setRise(k: number): void {
    this.rise = k;
    this.root.hidden = k <= 0.001;
    this.apply();
    if (!this.root.hidden) this.run();
  }

  /** Dims the cases while a page is open over them (0 clear, 1 dimmed). */
  setDim(k: number): void {
    this.column.style.filter = k > 0.001 ? `brightness(${1 - 0.45 * k}) blur(${1.5 * k}px)` : '';
  }

  /** Scrolls the column: by one case (±1), a column's worth (±2), or to either end (±3). */
  scroll(dir: number): void {
    if (!this._interactive || !this.geo || this.geo.max <= 0) return;
    const to = stepStop(this.geo, this.offsetTarget, dir);
    if (to === this.offsetTarget) return;
    this.offsetTarget = to;
    this.clearHover();
    this.run();
  }

  /** The case under a screen point, as the cases stand now. */
  pickAt(px: number, py: number): number | null {
    const g = this.geo;
    if (!g || !this.items.length) return null;
    const range = visibleRange(g, this.items.length, this.offset);
    if (!range) return null;
    const place = (i: number): PlacedCase => ({ index: i, x: g.x, y: caseY(g, this.def, i, this.offset), scale: g.scale, pose: pose(this.state.t[i], this.def), masks: this.views[i].masks });
    // When the column scrolls, the cases fading past its ends can't be pointed at: outside its
    // band only a case inside it still answers, by its open lid or scroll reaching out (the top
    // case's lid swings up past the band's top edge).
    if (g.max > 0 && (py < g.areaTop - g.gap || py > g.areaTop + g.areaH + g.gap)) {
      const inside: PlacedCase[] = [];
      for (let i = range[0]; i <= range[1]; i++) inside.push(place(i));
      return pickCase(px, py, inside, this.state.raised, this.def, this.scrollMask, this.scrollSize, false);
    }
    // The case above and below the band too: a turned lid or a scroll can reach into it.
    const placed: PlacedCase[] = [];
    for (let i = Math.max(0, range[0] - 1); i <= Math.min(this.items.length - 1, range[1] + 1); i++) placed.push(place(i));
    return pickCase(px, py, placed, this.state.raised, this.def, this.scrollMask, this.scrollSize);
  }

  private hoverAt(): void {
    if (!this._interactive || !this.pointer) return;
    const i = this.pickAt(this.pointer[0], this.pointer[1]);
    if (this.state.hover(i)) {
      if (i !== null) this.events.hover?.(this.items[i].id);
      this.changed();
    }
  }

  private changed(): void {
    this.root.classList.toggle('pointing', this.state.hovered !== null);
    this.run();
  }

  /** Keeps animating while anything moves; stops on its own when everything is still. */
  private run(): void {
    if (this.frame) return;
    this.last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(64, now - this.last);
      this.last = now;
      const moving = this.state.step(dt);
      let scrolling = false;
      if (Math.abs(this.offsetTarget - this.offset) > 0.5) {
        this.offset += (this.offsetTarget - this.offset) * (1 - Math.exp(-dt / 90));
        scrolling = true;
      } else this.offset = this.offsetTarget;
      this.apply();
      this.frame = moving || scrolling ? requestAnimationFrame(tick) : 0;
    };
    this.frame = requestAnimationFrame(tick);
  }

  private apply(): void {
    const g = this.geo;
    if (!g) return;
    const sh = window.innerHeight;
    const total = this.riseMs * this.rise;
    const range = visibleRange(g, this.items.length, this.offset);
    const first = range ? range[0] : 0;
    const raised = this.state.raised;
    this.views.forEach((v, i) => {
      const y = caseY(g, this.def, i, this.offset);
      const top = y + this.def.body[1] * g.scale;
      // Far outside the band, not drawn at all.
      const off = top > sh + g.pitch || top + g.bodyH < -g.pitch;
      v.el.style.display = off ? 'none' : '';
      if (off) return;
      const rank = Math.min(g.shows, Math.max(0, i - first));
      const k = ease(clamp01((total - rank * this.def.column.stagger) / RISE_MS));
      v.el.style.transform = `translate(${g.x}px, ${y + (1 - k) * sh * 0.7}px) scale(${g.scale})`;
      v.el.style.opacity = String(Math.min(1, k * 1.8));
      const p = pose(this.state.t[i], this.def);
      const open = p.lid > 0;
      v.lid.style.transform = p.angle ? `rotate(${-p.angle}deg)` : '';
      v.mouth.style.visibility = open ? 'visible' : 'hidden';
      v.scroll.style.visibility = open ? 'visible' : 'hidden';
      v.scroll.style.transform = p.out ? `translateX(${p.out}px)` : '';
      const r = raised.indexOf(i);
      v.el.style.zIndex = r < 0 ? '1' : String(10 + r);
    });
    // The column fades at an edge where more cases wait beyond it.
    const more = this.items.length > 0 && g.max > 0;
    const up = more && this.offset > 0.5;
    const down = more && this.offset < g.max - 0.5;
    const a = g.areaTop, b = g.areaTop + g.areaH;
    this.column.style.maskImage = up || down
      ? `linear-gradient(to bottom, ${up ? `transparent ${Math.max(0, a - g.pitch * 0.55)}px, #000 ${a + g.gap}px` : '#000 0px'}, ${down ? `#000 ${b - g.gap}px, transparent ${Math.min(sh, b + g.pitch * 0.55)}px` : '#000 100%'})`
      : '';
    this.column.style.setProperty('-webkit-mask-image', this.column.style.maskImage);
    this.root.classList.toggle('more-up', up);
    this.root.classList.toggle('more-down', down);
    const empty = this.column.querySelector<HTMLElement>('.cases-empty');
    if (empty) {
      const k = ease(clamp01(total / RISE_MS));
      empty.style.opacity = String(k);
      empty.style.transform = `translate(-50%, calc(-50% + ${(1 - k) * 40}px))`;
    }
  }
}

/** Measures a name in the theme's display face, as it is engraved (bold, spaced a little). */
function canvasMeasure(): Measure {
  const ctx = typeof document !== 'undefined' ? document.createElement('canvas').getContext('2d') : null;
  const family = typeof document !== 'undefined' ? getComputedStyle(document.documentElement).getPropertyValue('--font').trim() || 'serif' : 'serif';
  return (text, size) => {
    const chars = Array.from(text).length;
    const spacing = TRACK * size * Math.max(0, chars - 1);
    if (!ctx) return chars * size * 0.62 + spacing;
    ctx.font = `700 ${size}px ${family}`;
    return ctx.measureText(text).width + spacing;
  };
}
