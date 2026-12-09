// The grimoire's title, written in light above the home scene's book: the parts that need no
// Pixi and no page. Which titles a hand can write (its font's own characters and a length),
// how large one is drawn to fit its box, how its letters thin to the line a pen would follow,
// the order that pen writes them in, the moment every inked pixel is reached, and the run's
// clock (write, hold, dissolve) with its guard against starting twice. title.ts draws it.

/** The characters a font draws, read from its cmap table (TrueType or OpenType, not WOFF). */
export function fontChars(buf: ArrayBuffer): Set<number> {
  const v = new DataView(buf);
  const out = new Set<number>();
  if (v.byteLength < 12) return out;
  const tables = v.getUint16(4);
  let cmap = -1;
  for (let i = 0; i < tables; i++) {
    const rec = 12 + i * 16;
    if (rec + 16 > v.byteLength) return out;
    const tag = String.fromCharCode(v.getUint8(rec), v.getUint8(rec + 1), v.getUint8(rec + 2), v.getUint8(rec + 3));
    if (tag === 'cmap') cmap = v.getUint32(rec + 8);
  }
  if (cmap < 0 || cmap + 4 > v.byteLength) return out;
  const n = v.getUint16(cmap + 2);
  // The best subtable: full Unicode (format 12) first, then the Basic Multilingual Plane (format 4).
  let best = -1;
  let bestRank = 0;
  for (let i = 0; i < n; i++) {
    const rec = cmap + 4 + i * 8;
    const platform = v.getUint16(rec), encoding = v.getUint16(rec + 2);
    const at = cmap + v.getUint32(rec + 4);
    if (at + 2 > v.byteLength) continue;
    const format = v.getUint16(at);
    const unicode = platform === 0 || (platform === 3 && (encoding === 1 || encoding === 10));
    if (!unicode) continue;
    const rank = format === 12 ? 2 : format === 4 ? 1 : 0;
    if (rank > bestRank) { best = at; bestRank = rank; }
  }
  if (best < 0) return out;
  if (bestRank === 2) {
    const groups = v.getUint32(best + 12);
    for (let g = 0; g < groups; g++) {
      const at = best + 16 + g * 12;
      const start = v.getUint32(at), end = v.getUint32(at + 4), glyph = v.getUint32(at + 8);
      for (let c = start; c <= end && c <= 0x10ffff; c++) if (glyph + (c - start) !== 0) out.add(c);
    }
    return out;
  }
  const segs = v.getUint16(best + 6) / 2;
  const ends = best + 14, starts = ends + segs * 2 + 2, deltas = starts + segs * 2, ranges = deltas + segs * 2;
  for (let s = 0; s < segs; s++) {
    const end = v.getUint16(ends + s * 2), start = v.getUint16(starts + s * 2);
    const delta = v.getInt16(deltas + s * 2), rangeAt = ranges + s * 2, range = v.getUint16(rangeAt);
    for (let c = start; c <= end && c !== 0xffff; c++) {
      let glyph: number;
      if (range === 0) glyph = (c + delta) & 0xffff;
      else {
        const g = rangeAt + range + (c - start) * 2;
        if (g + 2 > v.byteLength) continue;
        glyph = v.getUint16(g);
        if (glyph !== 0) glyph = (glyph + delta) & 0xffff;
      }
      if (glyph !== 0) out.add(c);
    }
  }
  return out;
}

/**
 * The title a hand writes, trimmed: null when it is empty, longer than `maxLength` characters
 * (spaces count), or holds a character the hand's font doesn't draw. Then nothing is written.
 */
export function titleText(raw: unknown, maxLength: number, chars: ReadonlySet<number>): string | null {
  if (typeof raw !== 'string') return null;
  const text = raw.trim();
  const points = [...text];
  if (!points.length || points.length > maxLength) return null;
  for (const p of points) if (!chars.has(p.codePointAt(0)!)) return null;
  return text;
}

/** How much a title's ink (its visible bounds) is scaled to fit a box: until it touches the box's width or its height. */
export function fitScale(ink: { w: number; h: number }, box: { w: number; h: number }): number {
  if (!(ink.w > 0) || !(ink.h > 0) || !(box.w > 0) || !(box.h > 0)) return 0;
  return Math.min(box.w / ink.w, box.h / ink.h);
}

const NX = [-1, 0, 1, -1, 1, -1, 0, 1];
const NY = [-1, -1, -1, 0, 0, 1, 1, 1];

/**
 * Thins a shape (1 = ink) to lines one pixel wide down its middle (Zhang and Suen's method):
 * the line a pen would have followed. The shape is left as it was; the lines come back.
 */
export function thin(ink: Uint8Array, w: number, h: number): Uint8Array {
  const a = new Uint8Array(ink.length);
  for (let i = 0; i < ink.length; i++) a[i] = ink[i] ? 1 : 0;
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : a[y * w + x]);
  const gone: number[] = [];
  let changed = true;
  while (changed) {
    changed = false;
    for (let pass = 0; pass < 2; pass++) {
      gone.length = 0;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          if (!a[y * w + x]) continue;
          const p2 = at(x, y - 1), p3 = at(x + 1, y - 1), p4 = at(x + 1, y), p5 = at(x + 1, y + 1);
          const p6 = at(x, y + 1), p7 = at(x - 1, y + 1), p8 = at(x - 1, y), p9 = at(x - 1, y - 1);
          const b = p2 + p3 + p4 + p5 + p6 + p7 + p8 + p9;
          if (b < 2 || b > 6) continue;
          const seq = [p2, p3, p4, p5, p6, p7, p8, p9, p2];
          let turns = 0;
          for (let k = 0; k < 8; k++) if (seq[k] === 0 && seq[k + 1] === 1) turns++;
          if (turns !== 1) continue;
          if (pass === 0 ? p2 * p4 * p6 !== 0 || p4 * p6 * p8 !== 0 : p2 * p4 * p8 !== 0 || p2 * p6 * p8 !== 0) continue;
          gone.push(y * w + x);
        }
      }
      for (const i of gone) a[i] = 0;
      if (gone.length) changed = true;
    }
  }
  return a;
}

/** How many of a line pixel's eight neighbours are line too. */
function degree(line: Uint8Array, w: number, h: number, i: number): number {
  const x = i % w, y = (i - x) / w;
  let d = 0;
  for (let k = 0; k < 8; k++) {
    const nx = x + NX[k], ny = y + NY[k];
    if (nx >= 0 && ny >= 0 && nx < w && ny < h && line[ny * w + nx]) d++;
  }
  return d;
}

/** Clips the short whiskers thinning leaves on thick strokes: free ends shorter than `minLen` pixels before a fork. */
export function pruneSpurs(line: Uint8Array, w: number, h: number, minLen: number): Uint8Array {
  const out = line.slice();
  for (let i = 0; i < out.length; i++) {
    if (!out[i] || degree(out, w, h, i) !== 1) continue;
    const path = [i];
    const seen = new Set(path);
    let cur = i;
    let fork = false;
    while (path.length <= minLen) {
      const x = cur % w, y = (cur - x) / w;
      const next: number[] = [];
      for (let k = 0; k < 8; k++) {
        const nx = x + NX[k], ny = y + NY[k];
        const j = ny * w + nx;
        if (nx >= 0 && ny >= 0 && nx < w && ny < h && out[j] && !seen.has(j)) next.push(j);
      }
      if (next.length !== 1) { fork = next.length > 1; break; }
      cur = next[0];
      if (degree(out, w, h, cur) > 2) { fork = true; break; }
      path.push(cur);
      seen.add(cur);
    }
    // Only a whisker off a fork goes: a short line standing alone (a dot, a short tick) stays.
    if (fork && path.length < minLen) for (const j of path) out[j] = 0;
  }
  return out;
}

/** Separate pieces of ink (8-connected): label 0 is paper, pieces count from 1. */
export interface Piece { id: number; minX: number; maxX: number; minY: number; maxY: number; area: number }

export function pieces(ink: Uint8Array, w: number, h: number): { labels: Int32Array; list: Piece[] } {
  const labels = new Int32Array(w * h);
  const list: Piece[] = [];
  const stack: number[] = [];
  for (let i = 0; i < ink.length; i++) {
    if (!ink[i] || labels[i]) continue;
    const p: Piece = { id: list.length + 1, minX: w, maxX: -1, minY: h, maxY: -1, area: 0 };
    labels[i] = p.id;
    stack.push(i);
    while (stack.length) {
      const j = stack.pop()!;
      const x = j % w, y = (j - x) / w;
      p.area++;
      if (x < p.minX) p.minX = x;
      if (x > p.maxX) p.maxX = x;
      if (y < p.minY) p.minY = y;
      if (y > p.maxY) p.maxY = y;
      for (let k = 0; k < 8; k++) {
        const nx = x + NX[k], ny = y + NY[k];
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const q = ny * w + nx;
        if (ink[q] && !labels[q]) { labels[q] = p.id; stack.push(q); }
      }
    }
    list.push(p);
  }
  return { labels, list };
}

/**
 * The order the pen writes the pieces in: left to right by their leftmost ink, each small mark
 * (an accent, an i's dot) straight after the larger piece it sits over, as a pen goes back for it.
 */
export function pieceOrder(list: Piece[], below?: (p: Piece) => number): Piece[] {
  if (!list.length) return [];
  const big = Math.max(...list.map((p) => p.area));
  const cx = (p: Piece) => (p.minX + p.maxX) / 2;
  const hostOf = new Map<Piece, Piece>();
  for (const p of list) {
    if (p.area >= big * 0.2) continue;
    // The piece straight below the mark is the letter it belongs to, when there is one.
    const under = below ? list.find((q) => q.id === below(p)) : undefined;
    if (under && under !== p && under.area >= p.area * 3 && under.area >= big * 0.2) { hostOf.set(p, under); continue; }
    let host: Piece | null = null;
    let gap = Infinity;
    for (const q of list) {
      if (q === p || q.area < p.area * 3 || q.area < big * 0.2) continue;
      if (cx(p) < q.minX || cx(p) > q.maxX) continue;
      const g = p.maxY < q.minY ? q.minY - p.maxY : p.minY > q.maxY ? p.minY - q.maxY : 0;
      if (g < gap) { gap = g; host = q; }
    }
    if (host) hostOf.set(p, host);
  }
  const byLeft = (a: Piece, b: Piece) => a.minX - b.minX || a.minY - b.minY;
  const out: Piece[] = [];
  for (const q of list.filter((p) => !hostOf.has(p)).sort(byLeft)) {
    out.push(q);
    out.push(...list.filter((p) => hostOf.get(p) === q).sort(byLeft));
  }
  return out;
}

/** One stroke of the pen: the line pixels it passes, in order, and when (0 to 1 of the writing) it starts and ends. */
export interface Stroke { pixels: number[]; t0: number; t1: number }

export interface PenPath {
  strokes: Stroke[];
  /** Every pixel's pen time (0 to 1): when the writing reaches it. Ink takes its nearest line's along the ink; paper its nearest ink's. -1 where no ink exists. */
  times: Float32Array;
  /** Where strokes end freely (flourish tips, tails): pixel indices, for the stars. */
  ends: number[];
}

/**
 * Walks one piece's line from its leftmost free end, always carrying on the way it is heading,
 * so the pen goes straight through a crossing and round a loop; where a line runs out, the pen
 * lifts and starts again at the leftmost part still unwritten that touches what it has written
 * (a branch it passed), or failing that the leftmost part left at all.
 */
function walkPiece(line: Uint8Array, w: number, h: number, own: number[], done: Uint8Array): number[][] {
  const strokes: number[][] = [];
  const left = (a: number, b: number) => (a % w) - (b % w) || a - b;
  // The pen sets down at the free end furthest left, counting one that hangs far above or
  // below the piece's middle as further right: a word starts on its line, not at a tail.
  let cy = 0;
  for (const i of own) cy += (i - (i % w)) / w;
  cy /= own.length || 1;
  const reach = (i: number) => (i % w) + 0.5 * Math.abs((i - (i % w)) / w - cy);
  const free = own.filter((i) => degree(line, w, h, i) === 1).sort((a, b) => reach(a) - reach(b));
  let start: number | undefined = free[0] ?? [...own].sort(left)[0];
  let remaining = own.length;
  const unvisitedNeighbours = (i: number): number[] => {
    const x = i % w, y = (i - x) / w;
    const out: number[] = [];
    for (let k = 0; k < 8; k++) {
      const nx = x + NX[k], ny = y + NY[k];
      const j = ny * w + nx;
      if (nx >= 0 && ny >= 0 && nx < w && ny < h && line[j] && !done[j]) out.push(j);
    }
    return out;
  };
  while (start !== undefined && remaining > 0) {
    const s = [start];
    done[start] = 1;
    remaining--;
    for (;;) {
      const last = s[s.length - 1];
      const next = unvisitedNeighbours(last);
      if (!next.length) break;
      const lx = last % w, ly = (last - lx) / w;
      let pick = next[0];
      if (s.length >= 2) {
        const back = s[Math.max(0, s.length - 6)];
        const bx = back % w, by = (back - bx) / w;
        let dx = lx - bx, dy = ly - by;
        const dl = Math.hypot(dx, dy) || 1;
        dx /= dl; dy /= dl;
        let best = -Infinity;
        for (const j of next) {
          const jx = j % w - lx, jy = (j - (j % w)) / w - ly;
          const score = (jx * dx + jy * dy) / Math.hypot(jx, jy);
          if (score > best) { best = score; pick = j; }
        }
      } else {
        // The first step: rightwards, as writing goes, then the side step before the diagonal.
        pick = next.sort((a, b) => (b % w) - (a % w) || Math.abs((a - (a % w)) / w - ly) - Math.abs((b - (b % w)) / w - ly))[0];
      }
      // A neighbour also touching the pixel taken is the same line's other corner: it is
      // passed over with it, so a stair-stepped line never leaves a one-pixel crumb behind.
      for (const j of next) {
        if (j === pick) continue;
        const ax = j % w, ay = (j - ax) / w, px = pick % w, py = (pick - px) / w;
        if (Math.abs(ax - px) <= 1 && Math.abs(ay - py) <= 1 && unvisitedNeighbours(j).every((q) => q === pick || isNeighbour(q, pick, w))) {
          done[j] = 1;
          remaining--;
        }
      }
      done[pick] = 1;
      remaining--;
      s.push(pick);
    }
    strokes.push(s);
    start = undefined;
    if (remaining <= 0) break;
    let touching: number | undefined;
    let any: number | undefined;
    for (const i of own) {
      if (done[i]) continue;
      if (any === undefined || left(i, any) < 0) any = i;
      const x = i % w, y = (i - x) / w;
      let near = false;
      for (let k = 0; k < 8 && !near; k++) {
        const nx = x + NX[k], ny = y + NY[k];
        const j = ny * w + nx;
        near = nx >= 0 && ny >= 0 && nx < w && ny < h && line[j] === 1 && done[j] === 1;
      }
      if (near && (touching === undefined || left(i, touching) < 0)) touching = i;
    }
    start = touching ?? any;
  }
  return strokes;
}

const isNeighbour = (a: number, b: number, w: number) => Math.abs((a % w) - (b % w)) <= 1 && Math.abs(Math.floor(a / w) - Math.floor(b / w)) <= 1;

/**
 * The pen's whole path over a title's ink (1 = ink): its strokes in writing order with their
 * times, and the moment the writing reaches every pixel. Strokes shorter than `minStroke` line
 * pixels are left out of the pen's path (the ink round them still lights with its neighbours).
 */
export function penPath(ink: Uint8Array, w: number, h: number, opts: { spur?: number; minStroke?: number } = {}): PenPath {
  const spur = opts.spur ?? 6;
  const minStroke = opts.minStroke ?? 3;
  const line = pruneSpurs(thin(ink, w, h), w, h, spur);
  const { labels, list } = pieces(ink, w, h);
  const own = new Map<number, number[]>();
  for (let i = 0; i < line.length; i++) {
    if (!line[i]) continue;
    const id = labels[i];
    if (!own.has(id)) own.set(id, []);
    own.get(id)!.push(i);
  }
  const done = new Uint8Array(w * h);
  const raw: number[][] = [];
  // The first ink straight below a mark's middle (a few columns either side): the letter it dots.
  const below = (p: Piece): number => {
    const cx = Math.round((p.minX + p.maxX) / 2);
    for (let y = p.maxY + 1; y < h; y++) {
      for (const dx of [0, -1, 1, -2, 2]) {
        const x = cx + dx;
        if (x < 0 || x >= w) continue;
        const id = labels[y * w + x];
        if (id && id !== p.id) return id;
      }
    }
    return 0;
  };
  for (const p of pieceOrder(list, below)) {
    let mine = own.get(p.id);
    if (!mine?.length) {
      // A piece too small to keep a line (a fleck): one pixel at its middle stands for it.
      let best = -1, bd = Infinity;
      const cx = (p.minX + p.maxX) / 2, cy = (p.minY + p.maxY) / 2;
      for (let y = p.minY; y <= p.maxY; y++) for (let x = p.minX; x <= p.maxX; x++) {
        const i = y * w + x;
        if (labels[i] !== p.id) continue;
        const d = (x - cx) ** 2 + (y - cy) ** 2;
        if (d < bd) { bd = d; best = i; }
      }
      if (best < 0) continue;
      line[best] = 1;
      mine = [best];
    }
    // Writing runs left to right: a stroke walked the other way is turned round, and the
    // piece's strokes go in the order they start, so the letters appear as they are read.
    const walked = walkPiece(line, w, h, mine, done).filter((s) => s.length >= minStroke || mine!.length < minStroke);
    for (const s of walked) if ((s[s.length - 1] % w) < (s[0] % w) - 2) s.reverse();
    walked.sort((a, b) => (a[0] % w) - (b[0] % w));
    raw.push(...walked);
  }
  // Time along the path, by length (a diagonal step is √2), shared out over the whole writing.
  const lengths = raw.map((s) => {
    let len = 0;
    for (let k = 1; k < s.length; k++) len += isDiagonal(s[k - 1], s[k], w) ? Math.SQRT2 : 1;
    return Math.max(len, 1);
  });
  const total = lengths.reduce((a, b) => a + b, 0) || 1;
  const times = new Float32Array(w * h).fill(-1);
  const strokes: Stroke[] = [];
  let acc = 0;
  raw.forEach((s, n) => {
    const t0 = acc / total;
    let len = 0;
    for (let k = 0; k < s.length; k++) {
      if (k > 0) len += isDiagonal(s[k - 1], s[k], w) ? Math.SQRT2 : 1;
      times[s[k]] = (acc + len) / total;
    }
    acc += lengths[n];
    strokes.push({ pixels: s, t0, t1: acc / total });
  });
  // The ink takes the time of its nearest pen line, reached through the ink itself (never
  // across paper to another stroke); then the paper round it takes its nearest ink's, for the glow.
  spread(times, w, h, (i) => ink[i] === 1, strokes.flatMap((s) => s.pixels));
  const inked: number[] = [];
  for (let i = 0; i < ink.length; i++) if (ink[i] && times[i] >= 0) inked.push(i);
  spread(times, w, h, () => true, inked);
  const ends: number[] = [];
  for (const s of strokes) {
    for (const i of s.pixels.length > 1 ? [s.pixels[0], s.pixels[s.pixels.length - 1]] : []) if (degree(line, w, h, i) <= 1) ends.push(i);
  }
  return { strokes, times, ends };
}

const isDiagonal = (a: number, b: number, w: number) => (a % w) !== (b % w) && Math.floor(a / w) !== Math.floor(b / w);

/** Breadth-first from `from` (pixels with a time) into every pixel `allowed` without one, each taking the time it was reached from. */
function spread(times: Float32Array, w: number, h: number, allowed: (i: number) => boolean, from: number[]): void {
  const queue = new Int32Array(w * h);
  let head = 0, tail = 0;
  for (const i of from) queue[tail++] = i;
  while (head < tail) {
    const i = queue[head++];
    const x = i % w, y = (i - x) / w;
    for (let k = 0; k < 8; k++) {
      const nx = x + NX[k], ny = y + NY[k];
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const j = ny * w + nx;
      if (times[j] >= 0 || !allowed(j)) continue;
      times[j] = times[i];
      queue[tail++] = j;
    }
  }
}

/** Where the pen is at a moment of the writing (0 to 1), and how bright: it fades out at a stroke's end and in at the next one's start, never sliding between them. */
export function penAt(strokes: Stroke[], p: number, writeSeconds: number, liftSeconds = 0.08): { pixel: number; alpha: number } | null {
  for (const s of strokes) {
    if (p < s.t0 || p > s.t1) continue;
    const k = s.t1 > s.t0 ? (p - s.t0) / (s.t1 - s.t0) : 0;
    const pixel = s.pixels[Math.min(s.pixels.length - 1, Math.round(k * (s.pixels.length - 1)))];
    const span = liftSeconds / Math.max(writeSeconds, 1e-6);
    const alpha = Math.max(0, Math.min(1, (p - s.t0) / span, (s.t1 - p) / span, 1));
    return { pixel, alpha: s.t1 - s.t0 < span * 2 ? Math.min(alpha * 2, 1) : alpha };
  }
  return null;
}

/** The run's three parts, in seconds. */
export interface TitleTiming { write: number; hold: number; dissolve: number }

export type TitlePhase = 'write' | 'hold' | 'dissolve' | 'done';

/** Which part of the run a moment (seconds since it began) falls in, and how far through it (0 to 1). */
export function phaseAt(t: number, timing: TitleTiming): { phase: TitlePhase; k: number } {
  const { write, hold, dissolve } = timing;
  if (t < write) return { phase: 'write', k: Math.max(0, t) / write };
  if (t < write + hold) return { phase: 'hold', k: (t - write) / hold };
  if (t < write + hold + dissolve) return { phase: 'dissolve', k: (t - write - hold) / dissolve };
  return { phase: 'done', k: 1 };
}

/** What a step of the clock brought: the part now showing, how far through, the overall fade, and the parts just begun. */
export interface TitleFrame { phase: TitlePhase; k: number; alpha: number; began: ('write' | 'dissolve')[]; ended: boolean }

/**
 * A run's clock and its guard: `play()` starts a run only when none is going (a hover over
 * the book during one is turned away), `stop(ms)` fades a run out early, and `advance(dt)`
 * moves it on, saying which parts have just begun (for their sounds) and when it is over.
 */
export class TitleClock {
  private t = 0;
  private live = false;
  private stopping: { left: number; ms: number } | null = null;
  private dissolveBegun = false;
  private writeBegun = false;

  constructor(readonly timing: TitleTiming) {}

  get running(): boolean { return this.live; }

  /** Starts a run; false (and nothing changes) when one is already going. */
  play(): boolean {
    if (this.live) return false;
    this.live = true;
    this.t = 0;
    this.stopping = null;
    this.dissolveBegun = false;
    this.writeBegun = false;
    return true;
  }

  /** Fades the run out over `ms` (at once for 0); nothing when none is going. */
  stop(ms: number): void {
    if (!this.live) return;
    if (ms <= 0) { this.live = false; this.stopping = null; return; }
    if (!this.stopping) this.stopping = { left: ms, ms };
  }

  /** Moves the run on by dt seconds. */
  advance(dt: number): TitleFrame {
    if (!this.live) return { phase: 'done', k: 1, alpha: 0, began: [], ended: false };
    const began: ('write' | 'dissolve')[] = [];
    this.t += Math.max(0, dt);
    let alpha = 1;
    if (this.stopping) {
      this.stopping.left -= Math.max(0, dt) * 1000;
      alpha = Math.max(0, this.stopping.left / this.stopping.ms);
    }
    const { phase, k } = phaseAt(this.t, this.timing);
    // A part's sound starts only while that part is showing: never once the run is stopping,
    // and never late, for a part a long stalled step has already carried the run past.
    if (!this.writeBegun) { this.writeBegun = true; if (phase === 'write' && !this.stopping) began.push('write'); }
    if (phase === 'dissolve' && !this.dissolveBegun && !this.stopping) { this.dissolveBegun = true; began.push('dissolve'); }
    if (phase === 'done' || alpha <= 0) {
      this.live = false;
      this.stopping = null;
      return { phase: 'done', k: 1, alpha: 0, began: [], ended: true };
    }
    return { phase, k, alpha, began, ended: false };
  }
}
