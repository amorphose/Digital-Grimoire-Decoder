// The starlight cartouche in the sky: a frame of light drawn from the theme's line art, with
// the chart's birth details on its plaque and the links into the category's folders beneath.
// The frame is drawn the way the chart is, in the same starlight: it traces in from the top
// once the chart has drawn in, then breathes slowly. The words are HTML over the canvas, so
// they can be read, focused and pressed like the sky's buttons. Everything it shows comes from
// the theme (indexes/<id>/index.json and the art) and the grimoire (the chart, its folders);
// nothing here names a folder or a sign.
import { Container, Graphics, Sprite } from 'pixi.js';
import type { CartoucheDef, CartoucheLinkDef } from './types';
import type { ChartBirth } from './chart/natal';
import type { ChartGroup } from './chart/view';
import { softDot } from './textures';

// ---- The art --------------------------------------------------------------------------------

/** One stroke of the art: its points in order (top first), whether it closes, whether it is the plaque's. */
export interface ArtPath { points: [number, number][]; closed: boolean; plaque: boolean; length: number }
/** A four-point sparkle: its centre, its sideways rays and its upper and lower ones. */
export interface ArtStar { x: number; y: number; r: number; up: number; down: number }
export interface ArtDot { x: number; y: number; r: number }
export interface CartoucheArt { size: [number, number]; paths: ArtPath[]; stars: ArtStar[]; dots: ArtDot[]; problems: string[] }

const num = (v: string | null | undefined): number | null => {
  if (v === null || v === undefined || v.trim() === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/** The attributes of one tag, by name (values unescaped only for the few entities SVG text uses). */
function attrs(tag: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of tag.matchAll(/([a-zA-Z_:][-\w:.]*)\s*=\s*("([^"]*)"|'([^']*)')/g)) out[m[1]] = (m[3] ?? m[4] ?? '').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
  return out;
}

/**
 * A path's points from its `d`: absolute M, L, C (each curve sampled) and Z only, as the art is
 * written. Anything else makes the path unreadable (null), never half drawn.
 */
export function pathPoints(d: string, curveSteps = 12): { points: [number, number][]; closed: boolean } | null {
  const tokens = d.match(/[A-Za-z]|-?\d*\.?\d+(?:e[-+]?\d+)?/g);
  if (!tokens) return null;
  const pts: [number, number][] = [];
  let closed = false, i = 0, cmd = '';
  const take = (): number | null => { const t = tokens[i]; if (t === undefined || /[A-Za-z]/.test(t)) return null; i++; return Number(t); };
  while (i < tokens.length) {
    if (/[A-Za-z]/.test(tokens[i])) cmd = tokens[i++];
    if (cmd === 'Z') { closed = true; continue; }
    if (cmd === 'M' || cmd === 'L') {
      const x = take(), y = take();
      if (x === null || y === null) return null;
      if (cmd === 'M' && pts.length) return null; // one stroke per path
      pts.push([x, y]);
      if (cmd === 'M') cmd = 'L'; // further pairs after M are lines
      continue;
    }
    if (cmd === 'C') {
      const v = [take(), take(), take(), take(), take(), take()];
      if (v.some((n) => n === null) || !pts.length) return null;
      const [x1, y1, x2, y2, x, y] = v as number[];
      const [x0, y0] = pts[pts.length - 1];
      for (let s = 1; s <= curveSteps; s++) {
        const t = s / curveSteps, u = 1 - t;
        pts.push([u * u * u * x0 + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x, u * u * u * y0 + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y]);
      }
      continue;
    }
    return null; // a command the art doesn't use
  }
  if (pts.length < 2) return null;
  return { points: pts, closed };
}

const lengthOf = (p: [number, number][], closed: boolean) => {
  let L = 0;
  for (let i = 1; i < p.length; i++) L += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
  if (closed) L += Math.hypot(p[0][0] - p[p.length - 1][0], p[0][1] - p[p.length - 1][1]);
  return L;
};

/** Reads the cartouche's SVG: its size, its strokes, its sparkles and its dots. What can't be read is noted and left out. */
export function parseArt(svg: string): CartoucheArt {
  const problems: string[] = [];
  const root = /<svg\b[^>]*>/.exec(svg);
  const ra = root ? attrs(root[0]) : {};
  const vb = (ra.viewBox ?? '').trim().split(/[\s,]+/).map(Number);
  const w = vb.length === 4 && vb[2] > 0 ? vb[2] : num(ra.width) ?? 0;
  const h = vb.length === 4 && vb[3] > 0 ? vb[3] : num(ra.height) ?? 0;
  if (!(w > 0 && h > 0)) return { size: [0, 0], paths: [], stars: [], dots: [], problems: ['the art has no size'] };
  const paths: ArtPath[] = [], stars: ArtStar[] = [], dots: ArtDot[] = [];
  for (const m of svg.matchAll(/<(path|circle)\b[^>]*>/g)) {
    const a = attrs(m[0]);
    const cls = (a.class ?? '').split(/\s+/);
    if (m[1] === 'path') {
      const read = a.d ? pathPoints(a.d) : null;
      if (!read) { problems.push(`a path that can't be read (${(a.d ?? '').slice(0, 24)}...)`); continue; }
      paths.push({ ...read, plaque: cls.includes('plaque'), length: lengthOf(read.points, read.closed) });
      continue;
    }
    const x = num(a.cx), y = num(a.cy), r = num(a.r);
    if (x === null || y === null || r === null || r <= 0) { problems.push('a star or dot with no place or size'); continue; }
    if (cls.includes('star')) stars.push({ x, y, r, up: num(a['data-up']) ?? r, down: num(a['data-down']) ?? r });
    else if (cls.includes('dot')) dots.push({ x, y, r });
  }
  if (!paths.length) problems.push('the art has no strokes');
  return { size: [w, h], paths, stars, dots, problems };
}

/** The first `k` (0 to 1) of a stroke, by length, ending part way along a segment. */
export function partial(path: ArtPath, k: number): [number, number][] {
  const pts = path.closed ? [...path.points, path.points[0]] : path.points;
  if (k >= 1) return pts;
  if (k <= 0) return [];
  let left = path.length * k;
  const out: [number, number][] = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1], [bx, by] = pts[i];
    const seg = Math.hypot(bx - ax, by - ay);
    if (seg >= left) { const t = seg ? left / seg : 0; out.push([ax + (bx - ax) * t, ay + (by - ay) * t]); return out; }
    left -= seg;
    out.push([bx, by]);
  }
  return out;
}

/** A stroke up to a front coming down the art: its points until the first below `y`, the last cut at the front. */
export function above(path: ArtPath, y: number): [number, number][] {
  const pts = path.closed ? [...path.points, path.points[0]] : path.points;
  if (!pts.length || pts[0][1] > y) return [];
  const out: [number, number][] = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1], [bx, by] = pts[i];
    if (by > y) { const t = by !== ay ? (y - ay) / (by - ay) : 0; out.push([ax + (bx - ax) * t, y]); return out; }
    out.push([bx, by]);
  }
  return out;
}

// ---- The plaque -----------------------------------------------------------------------------

/**
 * The plaque's two lines from the chart's birth details: "January 1, 2000 · 12:00 PM" and the
 * place's first `placeParts` comma parts. The date and time are the chart's own local ones,
 * shown as written (no time zone moves them); a part the chart lacks is simply not shown.
 */
export function plaqueLines(birth: ChartBirth | null | undefined, placeParts: number): { when: string | null; place: string | null } {
  if (!birth) return { when: null, place: null };
  let date: string | null = null, time: string | null = null;
  const d = birth.date ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(birth.date) : null;
  if (d) {
    try {
      date = new Intl.DateTimeFormat('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(+d[1], +d[2] - 1, +d[3])));
    } catch { date = null; }
  }
  const t = birth.time ? /^(\d{2}):(\d{2})$/.exec(birth.time) : null;
  if (t) {
    try {
      time = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'UTC' }).format(new Date(Date.UTC(2000, 0, 1, +t[1], +t[2])));
    } catch { time = null; }
  }
  const when = [date, time].filter(Boolean).join(' · ') || null;
  const parts = (birth.place ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  const place = parts.length ? parts.slice(0, Math.max(1, Math.floor(placeParts) || 1)).join(', ') : null;
  return { when, place };
}

/** Measures a line of text at a size, in the same units as the size. */
export type Measure = (text: string, font: { family: string; weight: number; size: number; spacing?: number; upper?: boolean }) => number;

/** A rough measure for where no canvas can measure (tests): an average letter, plus its spacing. */
export const roughMeasure: Measure = (text, f) => {
  const s = f.upper ? text.toUpperCase() : text;
  const avg = f.upper ? 0.74 : 0.5;
  return s.length * f.size * (avg + (f.spacing ?? 0));
};

/** The page's own measure, by canvas, falling back to the rough one. */
export function canvasMeasure(doc: Document = document): Measure {
  let ctx: CanvasRenderingContext2D | null = null;
  try { ctx = doc.createElement('canvas').getContext('2d'); } catch { ctx = null; }
  if (!ctx) return roughMeasure;
  const c = ctx;
  return (text, f) => {
    const s = f.upper ? text.toUpperCase() : text;
    c.font = `${f.weight} ${f.size}px "${f.family}"`;
    const w = c.measureText(s).width;
    return (Number.isFinite(w) && w > 0 ? w : roughMeasure(text, f)) + Math.max(0, s.length - 1) * f.size * (f.spacing ?? 0);
  };
}

/**
 * How the plaque's lines fit its width: the type shrinks (to `minSize` at the least); if the
 * place is still too wide it wraps onto a second line; if two lines can't hold it either, it
 * is cut with an ellipsis (its whole text kept as a tooltip). The date line never wraps.
 */
export function fitPlaque(lines: { when: string | null; place: string | null }, def: CartoucheDef['plaque'], width: number, measure: Measure, family: string): { size: number; wrap: boolean; clip: boolean } {
  const font = (size: number) => ({ family, weight: 600, size });
  const fits = (size: number, placeLines: number) =>
    (!lines.when || measure(lines.when, font(size)) <= width) && (!lines.place || measure(lines.place, font(size)) <= width * placeLines);
  for (let size = def.size; size >= def.minSize - 1e-6; size -= 0.25) if (fits(size, 1)) return { size, wrap: false, clip: false };
  const min = def.minSize;
  if (fits(min, 2)) return { size: min, wrap: true, clip: false };
  return { size: min, wrap: true, clip: true };
}

/**
 * How a link's word fits between the frame's sides: the type shrinks (to `minSize` at the
 * least); then its dashes are left off; then it is cut with an ellipsis (its whole name still
 * its accessible label). It never runs over the frame.
 */
export function fitLink(label: string, def: CartoucheDef['links'], width: number, measure: Measure, family: string): { size: number; dashes: boolean; clip: boolean } {
  const font = (size: number) => ({ family, weight: 700, size, spacing: def.spacing, upper: true });
  const dashes = 2 * (def.dash.length + def.dash.gap);
  for (let size = def.size; size >= def.minSize - 1e-6; size -= 0.25) if (measure(label, font(size)) + dashes <= width) return { size, dashes: true, clip: false };
  const min = def.minSize;
  if (measure(label, font(min)) <= width) return { size: min, dashes: false, clip: false };
  return { size: min, dashes: false, clip: true };
}

/** Where `n` links' centres go down the links box (art pixels): `pitch` apart at most, the set centred in the box. */
export function linkCentres(n: number, box: [number, number, number, number], pitch: number): number[] {
  if (n <= 0) return [];
  const step = Math.min(pitch, box[3] / n);
  const mid = box[1] + box[3] / 2;
  return Array.from({ length: n }, (_, i) => mid + (i - (n - 1) / 2) * step);
}

// ---- The links ------------------------------------------------------------------------------

/** A link the cartouche shows: the folder's path and name, its words, what it lights. */
export interface CartoucheLink { id: string; folder: string; label: string; lights: ChartGroup | null }

/**
 * The links, in order: the theme's own, each only if its folder has pages that can open; then
 * any other folder of the category with pages that can open, not claimed by something else
 * in the sky (an object, the chart), named after the folder; at most `max`. What is left out
 * is said in `skipped`.
 */
export function cartoucheLinks(
  list: readonly CartoucheLinkDef[],
  category: string,
  folders: readonly { id: string; folder: string; count: number }[],
  claimed: ReadonlySet<string>,
  canOpen: (folderId: string) => boolean,
  max: number,
): { links: CartoucheLink[]; skipped: string[] } {
  const skipped: string[] = [];
  const here = new Map(folders.map((f) => [f.folder, f]));
  const out: CartoucheLink[] = [];
  const seen = new Set<string>();
  const groups: ChartGroup[] = ['signs', 'bodies', 'houses'];
  for (const l of Array.isArray(list) ? list : []) {
    if (!l || typeof l.category !== 'string' || seen.has(l.category)) continue;
    seen.add(l.category);
    const f = here.get(l.category);
    if (!f || !f.count) { skipped.push(`${l.category}: no pages`); continue; }
    if (!canOpen(f.id)) { skipped.push(`${l.category}: its pages can't open yet`); continue; }
    const label = typeof l.label === 'string' && l.label.trim() ? l.label.trim() : titleOf(l.category);
    out.push({ id: f.id, folder: f.folder, label, lights: l.lights && groups.includes(l.lights) ? l.lights : null });
  }
  for (const f of folders) {
    if (seen.has(f.folder) || claimed.has(f.folder)) continue;
    if (!canOpen(f.id)) { skipped.push(`${f.folder}: its pages can't open yet`); continue; }
    out.push({ id: f.id, folder: f.folder, label: titleOf(f.folder), lights: null });
  }
  const most = Math.max(0, Math.floor(max) || 0);
  for (const l of out.slice(most)) skipped.push(`${l.folder}: more links than the cartouche holds (${most})`);
  void category;
  return { links: out.slice(0, most), skipped };
}

/**
 * What the chart lights for the cartouche, by priority: while the sky takes input and the
 * links are shown, the part of the link under the pointer (it outranks the wheel's own hover);
 * otherwise nothing, and the link is let go so it can't light later by itself.
 */
export function linkLight(live: boolean, enabled: boolean, link: CartoucheLink | null): { group: ChartGroup | null; link: CartoucheLink | null } {
  if (!live || !enabled || !link) return { group: null, link: null };
  return { group: link.lights, link };
}

/** Whether the pointer is over `el` now (false where the page can't tell). */
function hovered(el: Element): boolean {
  try { return el.matches(':hover'); } catch { return false; }
}

const titleOf = (folder: string) => folder.split('-').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');

// ---- The cartouche itself -------------------------------------------------------------------

export interface CartoucheDeps {
  doc: Document;
  /** Where its words go (HTML over the canvas). */
  host: HTMLElement;
  art: CartoucheArt;
  links: CartoucheLink[];
  birth: ChartBirth | null;
  /** The chart's line look, so the frame is the same starlight. */
  line: { color: string; width: number; alpha: number; glow?: { width: number; alpha: number }[] };
  measure?: Measure;
  /** The type faces: the plaque's and the links'. */
  fonts: { plaque: string; links: string };
  /** The link to light changed: under the pointer, else the keyboard's (null when none). */
  hover(link: CartoucheLink | null): void;
  /** A link pressed. */
  pick(link: CartoucheLink, el: HTMLElement): void;
}

/** The dash beside a link's word: a small four-point star at its outer end, then a line tapering in toward the word. */
function dashSvg(doc: Document, length: number, right: boolean): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = doc.createElementNS(ns, 'svg');
  const L = Math.max(12, length);
  svg.setAttribute('viewBox', `0 0 ${L} 12`);
  svg.setAttribute('class', `cartouche-dash${right ? ' right' : ''}`);
  svg.setAttribute('aria-hidden', 'true');
  const star = doc.createElementNS(ns, 'path');
  const c = 5, r = 5, y = 6;
  star.setAttribute('d', `M${c} ${y - r}Q${c} ${y} ${c + r} ${y}Q${c} ${y} ${c} ${y + r}Q${c} ${y} ${c - r} ${y}Q${c} ${y} ${c} ${y - r}Z`);
  const line = doc.createElementNS(ns, 'polygon');
  line.setAttribute('points', `9,6 ${L},5.25 ${L},6.75`);
  star.setAttribute('fill', 'currentColor');
  line.setAttribute('fill', 'currentColor');
  svg.append(star, line);
  return svg;
}

export class Cartouche {
  /** In the art's pixels; the sky places and scales it. */
  readonly view = new Container();
  readonly el: HTMLDivElement;
  private halos: Graphics[] = [];
  private core = new Graphics();
  private starG = new Graphics();
  private starHalos: Sprite[] = [];
  private plaqueEl: HTMLDivElement;
  private whenEl: HTMLDivElement | null = null;
  private placeEl: HTMLDivElement | null = null;
  readonly buttons: HTMLButtonElement[] = [];
  private fit: { plaque: { size: number; wrap: boolean; clip: boolean }; links: { size: number; dashes: boolean; clip: boolean }[] };
  private top: number;
  private bottom: number;
  private traced = -1; // ms of the trace last drawn
  private _enabled = false;
  private pointerLink: CartoucheLink | null = null; // the link under the pointer
  private focusLink: CartoucheLink | null = null; // the link the keyboard is on
  private pressing: HTMLButtonElement | null = null; // a link being pressed (its focus is the pointer's)
  private told: CartoucheLink | null = null; // the link last given to hover()
  private shown = 0; // the words' fade, 0 to 1
  private readonly centres: number[];

  constructor(private def: CartoucheDef, private d: CartoucheDeps) {
    const doc = d.doc;
    const frame = d.art.paths.filter((p) => !p.plaque);
    const ys = frame.flatMap((p) => p.points.map((q) => q[1]));
    this.top = ys.length ? Math.min(...ys) : 0;
    this.bottom = ys.length ? Math.max(...ys) : d.art.size[1];
    for (const _ of d.line.glow ?? []) { const g = new Graphics(); g.blendMode = 'add'; this.halos.push(g); this.view.addChild(g); }
    this.view.addChild(this.core);
    for (const s of d.art.stars) {
      const halo = new Sprite(softDot());
      halo.anchor.set(0.5); halo.blendMode = 'add'; halo.tint = d.line.color; halo.position.set(s.x, s.y);
      halo.width = halo.height = Math.max(s.r, (s.up + s.down) / 2) * (def.line?.starHalo ?? 2.4) * 2;
      halo.alpha = 0;
      this.starHalos.push(halo);
      this.view.addChild(halo);
    }
    this.view.addChild(this.starG);

    // The words: the plaque's two lines, then a button for each link.
    const measure = d.measure ?? canvasMeasure(doc);
    const scale = def.width / d.art.size[0]; // art pixels to the view's
    const lines = plaqueLines(d.birth, def.plaque.placeParts);
    const plaqueWidth = def.plaque.box[2] * scale;
    const plaqueFit = fitPlaque(lines, def.plaque, plaqueWidth, measure, d.fonts.plaque);
    const linkWidth = def.links.box[2] * scale;
    this.fit = { plaque: plaqueFit, links: d.links.map((l) => fitLink(l.label, def.links, linkWidth, measure, d.fonts.links)) };
    this.centres = linkCentres(d.links.length, def.links.box, def.links.pitch);

    this.el = doc.createElement('div');
    this.el.className = 'cartouche';
    this.el.setAttribute('role', 'navigation');
    this.plaqueEl = doc.createElement('div');
    this.plaqueEl.className = 'cartouche-plaque';
    if (lines.when) { this.whenEl = doc.createElement('div'); this.whenEl.className = 'when'; this.whenEl.textContent = lines.when; this.plaqueEl.appendChild(this.whenEl); }
    if (lines.place) {
      this.placeEl = doc.createElement('div');
      this.placeEl.className = `place${plaqueFit.wrap ? ' wrap' : ''}${plaqueFit.clip ? ' clip' : ''}`;
      this.placeEl.textContent = lines.place;
      if (plaqueFit.clip) this.placeEl.title = lines.place;
      this.plaqueEl.appendChild(this.placeEl);
    }
    this.el.appendChild(this.plaqueEl);
    d.links.forEach((link, i) => {
      const fit = this.fit.links[i];
      const b = doc.createElement('button');
      b.type = 'button';
      b.className = `cartouche-link${fit.clip ? ' clip' : ''}`;
      b.dataset.folder = link.folder;
      b.setAttribute('aria-label', link.label);
      b.tabIndex = -1;
      b.disabled = true;
      if (fit.dashes) b.appendChild(dashSvg(doc, def.links.dash.length, false));
      const word = doc.createElement('span');
      word.className = 'word';
      word.textContent = link.label;
      b.appendChild(word);
      if (fit.dashes) b.appendChild(dashSvg(doc, def.links.dash.length, true));
      // The pointer and the keyboard are kept apart: leaving with the pointer doesn't put out a
      // link the keyboard still holds, nor the other way round. Focus a press gives (a mouse
      // click) is the pointer's, not the keyboard's.
      b.addEventListener('pointerenter', () => { if (this.enabled) { this.pointerLink = link; this.emit(); } });
      b.addEventListener('pointerleave', () => { if (this.pointerLink === link) { this.pointerLink = null; this.emit(); } });
      b.addEventListener('pointerdown', () => { this.pressing = b; });
      b.addEventListener('pointerup', () => { this.pressing = null; });
      b.addEventListener('focus', () => {
        if (this.pressing === b || !this.enabled) return;
        this.focusLink = link;
        this.emit();
      });
      b.addEventListener('blur', () => { if (this.focusLink === link) { this.focusLink = null; this.emit(); } });
      b.addEventListener('click', () => { if (this._enabled) d.pick(link, b); });
      this.buttons.push(b);
      this.el.appendChild(b);
    });
    d.host.appendChild(this.el);
    this.setTrace(0);
  }

  /** The whole trace, from the start of the chart's draw-in: pause, frame, plaque, words. */
  get duration(): number {
    const t = this.def.trace;
    return t.delayMs + t.ms + t.plaqueMs + t.fadeMs;
  }

  get complete(): boolean { return this.traced >= this.duration; }

  /** The trace at `ms` after the chart began drawing in (negative: not begun). */
  setTrace(ms: number): void {
    const t = this.def.trace;
    const m = Math.max(0, Math.min(this.duration, ms));
    if (m === this.traced) return;
    this.traced = m;
    const clamp = (v: number) => Math.max(0, Math.min(1, v));
    const frameK = clamp((m - t.delayMs) / Math.max(1, t.ms));
    const plaqueK = clamp((m - t.delayMs - t.ms) / Math.max(1, t.plaqueMs));
    this.shown = clamp((m - t.delayMs - t.ms - t.plaqueMs * 0.5) / Math.max(1, t.fadeMs));
    const front = this.top + (this.bottom - this.top) * frameK + (frameK >= 1 ? 1 : 0);
    const strokes = this.d.art.paths.map((p) => (p.plaque ? partial(p, plaqueK) : frameK >= 1 ? partial(p, 1) : above(p, front)));
    this.drawStrokes(strokes);
    // Each sparkle and dot comes as the trace reaches it.
    const reach = (y: number) => (frameK >= 1 ? 1 : clamp((front - y) / Math.max(1, (this.bottom - this.top) * 0.05)));
    const g = this.starG.clear();
    const L = this.def.line ?? {};
    this.d.art.stars.forEach((s, i) => {
      const k = reach(s.y);
      this.starHalos[i].alpha = (L.haloAlpha ?? 0.3) * k;
      this.starHalos[i].visible = k > 0;
      if (k <= 0) return;
      const r = s.r * k, up = s.up * k, dn = s.down * k;
      g.moveTo(s.x, s.y - up)
        .quadraticCurveTo(s.x, s.y, s.x + r, s.y)
        .quadraticCurveTo(s.x, s.y, s.x, s.y + dn)
        .quadraticCurveTo(s.x, s.y, s.x - r, s.y)
        .quadraticCurveTo(s.x, s.y, s.x, s.y - up)
        .closePath()
        .fill({ color: this.d.line.color, alpha: L.starAlpha ?? 0.95 });
    });
    for (const dot of this.d.art.dots) {
      const k = reach(dot.y);
      if (k > 0) g.circle(dot.x, dot.y, dot.r * k).fill({ color: this.d.line.color, alpha: L.starAlpha ?? 0.95 });
    }
    this.el.style.setProperty('--shown', String(this.shown));
    this.el.classList.toggle('shown', this.shown > 0.98);
    this.syncEnabled();
  }

  private drawStrokes(strokes: [number, number][][]): void {
    const L = this.d.line, own = this.def.line ?? {};
    const width = own.width ?? L.width, alpha = own.alpha ?? L.alpha;
    const draw = (g: Graphics, w: number, a: number) => {
      g.clear();
      for (const pts of strokes) {
        if (pts.length < 2) continue;
        g.moveTo(pts[0][0], pts[0][1]);
        for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
      }
      g.stroke({ color: L.color, width: w, alpha: a, cap: 'round', join: 'round' });
    };
    // The art is drawn in its own pixels, scaled down by the sky: widths are the view's, so divide.
    const toArt = this.d.art.size[0] / this.def.width;
    (L.glow ?? []).forEach((h, i) => draw(this.halos[i], width * h.width * toArt, h.alpha * (alpha / Math.max(0.01, L.alpha))));
    draw(this.core, width * toArt, alpha);
  }

  /** The slow breath of its light (call every frame with the sky's clock). */
  breathe(time: number): void {
    const p = this.def.pulse;
    const k = p.period > 0 ? 0.5 + 0.5 * Math.sin((time * 2 * Math.PI) / p.period) : 1;
    const a = 1 - Math.max(0, Math.min(1, p.depth)) * k;
    this.view.alpha = a;
    this.el.style.setProperty('--breath', a.toFixed(3));
  }

  /** Whether the links take the pointer and the keyboard (only once shown, while the sky takes input). */
  setEnabled(on: boolean): void {
    this._enabled = on;
    this.syncEnabled();
  }

  get enabled(): boolean { return this._enabled && this.shown > 0.98; }

  /**
   * The link the chart lights for the cartouche: the one under the pointer, else the one the
   * keyboard is on (null while the links take no input).
   */
  get active(): CartoucheLink | null {
    return this.enabled ? this.pointerLink ?? this.focusLink : null;
  }

  private syncEnabled(): void {
    const on = this.enabled;
    let changed = false;
    this.buttons.forEach((b, i) => {
      if (b.disabled === !on) return;
      changed = true;
      if (!on && this.d.doc.activeElement === b) b.blur(); // before disabling: a disabled button can't be blurred everywhere
      b.disabled = !on;
      b.tabIndex = on ? 0 : -1;
      // Back on, a link still under the pointer lights again (it gets no new pointerenter).
      if (on && !this.pointerLink && hovered(b)) this.pointerLink = this.d.links[i];
    });
    if (!changed) return;
    if (!on) { this.pointerLink = null; this.focusLink = null; this.pressing = null; }
    this.emit();
  }

  /** Lets go of the pointer's and the keyboard's links (the window lost focus). */
  resetInput(): void {
    this.pointerLink = null;
    this.focusLink = null;
    this.pressing = null;
    this.emit();
  }

  /** Tells hover() when the link to light has changed. */
  private emit(): void {
    const link = this.active;
    if (link === this.told) return;
    this.told = link;
    this.d.hover(link);
  }

  /** Lights a link's word (its group lit on the chart), or none. */
  markLit(link: CartoucheLink | null): void {
    this.buttons.forEach((b, i) => b.classList.toggle('lit', !!link && this.d.links[i] === link));
  }

  /**
   * Places the words over the frame for the screen as it is now: `origin` is where the art's
   * top-left corner is on the screen, `k` screen pixels per view pixel.
   */
  layout(origin: [number, number], k: number): void {
    const s = (this.def.width / this.d.art.size[0]) * k; // screen pixels per art pixel
    const [w, h] = this.d.art.size;
    Object.assign(this.el.style, { left: `${origin[0]}px`, top: `${origin[1]}px`, width: `${w * s}px`, height: `${h * s}px` });
    const P = this.def.plaque, B = P.box;
    const fit = this.fit.plaque;
    Object.assign(this.plaqueEl.style, {
      left: `${B[0] * s}px`, top: `${B[1] * s}px`, width: `${B[2] * s}px`, height: `${B[3] * s}px`,
      fontSize: `${fit.size * k}px`, lineHeight: `${P.lineHeight * (fit.size / P.size) * k}px`,
    });
    const LB = this.def.links.box;
    this.buttons.forEach((b, i) => {
      const fitL = this.fit.links[i];
      const h = Math.min(this.def.links.pitch, LB[3] / Math.max(1, this.buttons.length)) * s;
      Object.assign(b.style, {
        left: `${LB[0] * s}px`, width: `${LB[2] * s}px`, top: `${this.centres[i] * s - h / 2}px`, height: `${h}px`,
        fontSize: `${fitL.size * k}px`, letterSpacing: `${this.def.links.spacing}em`,
      });
      b.style.setProperty('--dash', `${this.def.links.dash.length * k}px`);
      b.style.setProperty('--dash-gap', `${this.def.links.dash.gap * k}px`);
    });
  }

  /** Shown at all (the sky's own fade). */
  setVisible(on: boolean): void {
    this.el.classList.toggle('on', on);
  }

  /** What the cartouche shows, for checks. */
  get state(): { traced: number; shown: number; links: string[]; plaque: string[]; fit: Cartouche['fit'] } {
    return {
      traced: this.traced, shown: this.shown, links: this.d.links.map((l) => l.label),
      plaque: [this.whenEl?.textContent ?? '', this.placeEl?.textContent ?? ''].filter(Boolean), fit: this.fit,
    };
  }

  destroy(): void {
    this.el.remove();
    this.view.destroy({ children: true });
  }
}
