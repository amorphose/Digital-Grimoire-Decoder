// A body's card: clicking a glyph on the sky's chart raises a short, wide reader card from it
// with that body's "In my chart" note, open, on the reader look of its sign's element (the
// theme's `bodyCard.looks`). The card grows out of the glyph and comes to rest centred over the
// chart, wholly on the screen; it scrolls when the note is long, and is placed again if the
// window changes size. Its title line carries the body's glyph on the left and its sign's glyph
// on the right. Arrows either side (and the ← and → keys) turn to the next card round the wheel:
// right goes clockwise, left counterclockwise, wrapping round. A link to a page opens it in the
// reader over the card (the card waits beneath), as on the report.
import type { OverlayPiece } from './overlay';
import type { PlacementNote } from './chart/notes';
import { chartPart } from './chart/notes';
import { blocks } from './reader/parts';
import { notesContext, type NoteLinks } from './tablet';
import { dress, type ReaderStyle } from './reader/style';

const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);

/**
 * Where the card rests: centred over the chart's centre, moved only as far as it must be to sit
 * wholly inside the screen with `margin` around it.
 */
export function cardPlace(centre: [number, number], size: [number, number], screen: [number, number], margin = 16): [number, number] {
  const [w, h] = size, [sw, sh] = screen;
  const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), Math.max(lo, hi));
  return [clamp(centre[0] - w / 2, margin, sw - margin - w), clamp(centre[1] - h / 2, margin, sh - margin - h)];
}

/**
 * The order the arrows turn through: clockwise round the wheel, which is falling longitude (the
 * zodiac runs counterclockwise). Points at the same longitude keep the order they came in.
 */
export function cardOrder(points: readonly { id: string; longitude: number }[]): string[] {
  const norm = (l: number) => ((l % 360) + 360) % 360;
  return points.map((p, i) => ({ id: p.id, l: norm(p.longitude), i }))
    .sort((a, b) => b.l - a.l || a.i - b.i)
    .map((p) => p.id);
}

/** One card the arrows can turn to. */
export interface CardEntry {
  note: PlacementNote;
  /** The reader look for the body's element. */
  style: ReaderStyle;
  /** The body's glyph for the title line's left (an angle's label, e.g. "AC", when `label`). */
  mark?: string;
  label?: boolean;
  /** The sign's glyph for the title line's right. */
  sign?: string;
  /** Where its glyph is on the screen now. */
  glyph: () => [number, number];
}

export interface BodyCardDeps {
  doc: Document;
  host: HTMLElement;
  /** The cards in clockwise order, and the one to open. */
  entries: readonly CardEntry[];
  start: number;
  width: number;
  maxHeight: number;
  /** The chart's glyph font family (the theme's), for the title line's glyphs. */
  glyphFont: string;
  /** Where the chart's centre is on the screen now (asked again on resize). */
  centre: () => [number, number];
  close: () => void;
  /** Called when the arrows turn to another card (for its sound). */
  turned?: () => void;
  /** Where the notes' links lead; carved (never followed) when not given. */
  links?: NoteLinks | null;
}

/** Whether a note has a part a card can show. */
export const cardable = (note: PlacementNote | undefined): note is PlacementNote => !!note && !!chartPart(note);

export function bodyCard(d: BodyCardDeps): OverlayPiece {
  if (!d.entries.length) throw new Error('a body card needs a note');
  for (const e of d.entries) if (!chartPart(e.note)) throw new Error(`"${e.note.heading}" has no chart part`);
  const n = d.entries.length;
  let at = ((d.start % n) + n) % n;
  const layer = d.doc.createElement('div');
  layer.className = 'body-card-layer';
  const backdrop = d.doc.createElement('div');
  backdrop.className = 'body-card-backdrop';
  const card = d.doc.createElement('div');
  card.className = 'body-card';
  card.tabIndex = -1;
  card.setAttribute('role', 'dialog');
  card.style.width = `min(${d.width}px, calc(100vw - 32px))`;
  card.style.maxHeight = `${Math.round(d.maxHeight * 100)}vh`;
  const scroll = d.doc.createElement('div');
  scroll.className = 'body-card-scroll page-content';
  card.appendChild(scroll);
  const arrow = (dir: -1 | 1) => {
    const b = d.doc.createElement('button');
    b.type = 'button';
    b.className = `body-card-arrow ${dir < 0 ? 'prev' : 'next'}`;
    b.textContent = dir < 0 ? '\u2039' : '\u203A';
    b.addEventListener('click', () => turn(dir));
    return b;
  };
  const prev = arrow(-1), next = arrow(1);
  layer.append(backdrop, card);
  if (n > 1) layer.append(prev, next);
  d.host.appendChild(layer);

  let worn: string[] = [];
  const glyphSpan = (text: string | undefined, side: string, glyphFont: boolean) => {
    const g = d.doc.createElement('span');
    g.className = `body-card-glyph ${side}`;
    g.setAttribute('aria-hidden', 'true');
    if (text) {
      g.textContent = text;
      if (glyphFont) g.style.fontFamily = `"${d.glyphFont}", serif`;
      else g.classList.add('axis');
    }
    return g;
  };
  /** Puts card `i` in the frame: its look, its title line and its note. */
  const fill = (i: number) => {
    const e = d.entries[i];
    worn = dress(card, e.style, worn);
    card.setAttribute('aria-label', e.note.heading);
    const h = d.doc.createElement('h3');
    h.className = 'body-card-title';
    const words = d.doc.createElement('span');
    words.className = 'body-card-heading';
    words.textContent = e.note.heading;
    h.append(glyphSpan(e.mark, 'left', !e.label), words, glyphSpan(e.sign, 'right', true));
    scroll.replaceChildren(h, blocks(notesContext(d.doc, d.links), chartPart(e.note)!.blocks));
    scroll.scrollTop = 0;
    if (n > 1) {
      prev.setAttribute('aria-label', `Previous: ${d.entries[(i - 1 + n) % n].note.heading}`);
      next.setAttribute('aria-label', `Next: ${d.entries[(i + 1) % n].note.heading}`);
    }
  };
  fill(at);

  let k = 0; // the rise: 0 at the glyph, 1 at rest
  let m = 1; // the turn: the card fades out and back in as it changes
  let raf = 0, turnRaf = 0;
  let done: (() => void) | null = null;
  const place = () => {
    const glyph = d.entries[at].glyph(), centre = d.centre();
    const r = card.getBoundingClientRect();
    const scale = 0.25 + 0.75 * k;
    const size: [number, number] = [card.offsetWidth || r.width || d.width, card.offsetHeight || r.height || 200];
    const [sw, sh] = [window.innerWidth, window.innerHeight];
    const [x, y] = cardPlace(centre, size, [sw, sh]);
    // From the glyph to its place, growing as it goes.
    const cx = glyph[0] + (x - glyph[0]) * k, cy = glyph[1] + (y - glyph[1]) * k;
    card.style.transform = `translate(${cx}px, ${cy}px) scale(${scale})`;
    const shown = Math.min(1, k * 1.8);
    card.style.opacity = String(shown * m);
    backdrop.style.opacity = String(k);
    // The arrows sit either side of the card, halfway down, kept on the screen.
    const mid = cy + (size[1] * scale) / 2, gap = 46;
    const keep = (v: number) => Math.min(Math.max(v, 26), sw - 26);
    prev.style.left = `${keep(cx - gap)}px`;
    next.style.left = `${keep(cx + size[0] * scale + gap)}px`;
    for (const a of [prev, next]) { a.style.top = `${mid}px`; a.style.opacity = String(Math.max(0, k * 2 - 1)); }
  };
  const run = (from: number, to: number, ms: number) => new Promise<void>((res) => {
    cancelAnimationFrame(raf);
    const t0 = performance.now();
    done = () => { k = to; place(); res(); };
    const step = (now: number) => {
      const x = Math.min(1, (now - t0) / ms);
      k = from + (to - from) * easeOut(x);
      place();
      if (x < 1) raf = requestAnimationFrame(step); else { done = null; res(); }
    };
    raf = requestAnimationFrame(step);
  });
  /**
   * Turns to the next card clockwise (1) or counterclockwise (-1): the card fades out, changes and
   * fades back in. Presses during a turn move the target on; the latest one is where it lands.
   */
  let target = at;
  let turning = false;
  const animate = () => {
    turning = true;
    const t0 = performance.now(), out = 110, back = 170;
    let changed = false;
    const step = (now: number) => {
      const t = now - t0;
      if (t < out) m = 1 - t / out;
      else {
        if (!changed) { changed = true; at = target; fill(at); }
        m = Math.min(1, (t - out) / back);
      }
      place();
      if (t < out + back) turnRaf = requestAnimationFrame(step);
      else { m = 1; place(); turning = false; if (target !== at) animate(); }
    };
    turnRaf = requestAnimationFrame(step);
  };
  const turn = (dir: -1 | 1) => {
    if (n < 2 || k < 1) return;
    target = (target + dir + n) % n;
    d.turned?.();
    if (!turning) animate();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); turn(e.key === 'ArrowRight' ? 1 : -1); }
  };
  backdrop.addEventListener('click', d.close);
  layer.addEventListener('keydown', onKey);
  return {
    el: layer,
    focus: card,
    enter: () => { place(); return run(0, 1, 380); },
    finish: () => { cancelAnimationFrame(raf); done?.(); done = null; },
    leave: () => { cancelAnimationFrame(turnRaf); turning = false; m = 1; return run(1, 0, 260); },
    layout: place,
    dispose: () => {
      cancelAnimationFrame(raf); cancelAnimationFrame(turnRaf);
      backdrop.removeEventListener('click', d.close);
      layer.removeEventListener('keydown', onKey);
      layer.remove();
    },
  };
}
