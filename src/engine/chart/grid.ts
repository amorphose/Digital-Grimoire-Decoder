// The aspect grid: every pair of the chart's points once, in a triangle turned 45° with its
// point up and the points' glyphs in diamonds along the bottom, as the grimoire's own
// aspect-grid.svg draws it. Each pair's cell holds its aspect and orb, or nothing. Pure: the
// cells, their places, the keys and which cell is under a point, in the grid's own units, so
// the aspects tablet and the report's copy are drawn from the same answer.
import type { ChartAspect, NatalChart } from './natal';
import { chartPoints } from './notes';

/** One pair's cell: its two points (in the chart's order), and the aspect shown, if any. */
export interface GridCell {
  a: string;
  b: string;
  /** Column of each point (0 = the first point along the bottom). */
  i: number;
  j: number;
  /** The aspect carved in the cell: the first record by source order, then file order. */
  shown: ChartAspect | null;
  /** Every record for this pair, in that order (the shown one first). */
  records: ChartAspect[];
  /** Whether the records disagree on the aspect. */
  conflict: boolean;
}

/**
 * Every pair of points once, with its aspects. A pair is the same whichever way round it is
 * written. Several records for one pair are all kept, ordered by `sources` (a source not listed
 * comes after those that are) and then by their order in the chart; the first is shown. Only
 * records from `sources` count, when it is given.
 */
export function gridCells(chart: NatalChart, sources?: readonly string[]): { points: string[]; cells: GridCell[]; conflicts: string[] } {
  const points = chartPoints(chart).map((p) => p.id);
  const col = new Map(points.map((id, i) => [id, i]));
  const rank = (a: ChartAspect) => {
    if (!sources) return 0;
    const i = a.source ? sources.indexOf(a.source) : -1;
    return i < 0 ? sources.length : i;
  };
  const byPair = new Map<string, { rec: ChartAspect; n: number }[]>();
  chart.aspects.forEach((rec, n) => {
    if (sources && !(rec.source && sources.includes(rec.source))) return;
    const ia = col.get(rec.a), ib = col.get(rec.b);
    if (ia === undefined || ib === undefined || ia === ib) return;
    const key = ia < ib ? `${ia}:${ib}` : `${ib}:${ia}`;
    byPair.set(key, [...(byPair.get(key) ?? []), { rec, n }]);
  });
  const cells: GridCell[] = [];
  const conflicts: string[] = [];
  for (let i = 0; i < points.length; i++) {
    for (let j = i + 1; j < points.length; j++) {
      const recs = (byPair.get(`${i}:${j}`) ?? []).sort((x, y) => rank(x.rec) - rank(y.rec) || x.n - y.n).map((x) => x.rec);
      const kinds = new Set(recs.map((r) => r.aspect));
      if (kinds.size > 1) conflicts.push(`${points[i]}–${points[j]}: ${[...kinds].join(' / ')}`);
      cells.push({ a: points[i], b: points[j], i, j, shown: recs[0] ?? null, records: recs, conflict: kinds.size > 1 });
    }
  }
  return { points, cells, conflicts };
}

/**
 * Where things go, in grid units: the points' diamonds sit on a line at `base`, `step` apart,
 * starting at `x0`; every diamond and cell has half-diagonal `half` (= step / 2).
 */
export interface GridGeometry { x0: number; base: number; step: number; half: number }

/** The grid's frame, in its own units: aspect-grid.svg's 864 × 475. */
export const GRID_FRAME = { width: 864, height: 475, base: 442, margin: 12, maxStep: 42 } as const;

/** The geometry of aspect-grid.svg (864 × 475): diamonds from x 33, 42 apart, on y 442 (its 20 points). */
export const SVG_GRID: GridGeometry = { x0: 33, base: 442, step: 42, half: 21 };

/**
 * The grid for `n` points, `width` units wide along its bottom (from the left of the first
 * diamond to the right of the last), centred in the frame on its base line. The triangle is
 * half as tall as it is wide.
 */
export function gridGeometry(n: number, width: number): GridGeometry {
  const step = width / Math.max(1, n);
  return { x0: GRID_FRAME.width / 2 - (step * (n - 1)) / 2, base: GRID_FRAME.base, step, half: step / 2 };
}

/** The widest a grid of `n` points may be: the frame's width inside its margins, and no cell larger than aspect-grid.svg's. */
export function gridWidthFor(n: number): number {
  return Math.min(GRID_FRAME.width - 2 * GRID_FRAME.margin, GRID_FRAME.maxStep * Math.max(1, n));
}

/** A box in grid units: left, top, right, bottom. */
export type Box = [number, number, number, number];

/** Whether a box comes within `gap` of the grid's triangle (its cells and the points' row). */
export function boxHitsGrid(g: GridGeometry, n: number, box: Box, gap = 6): boolean {
  const w = g.step * n, xc = g.x0 + (g.step * (n - 1)) / 2;
  const [x1, y1, x2, y2] = box;
  if (y1 > g.base + g.half + gap) return false;
  const x = Math.min(Math.max(xc, x1), x2); // the box's point nearest the apex's column
  const off = Math.abs(x - xc);
  if (off >= w / 2 + gap) return false;
  // The triangle's top edge at that column, raised by the gap.
  const top = g.base - (w / 2 - off) - gap;
  return y2 > top;
}

const overlaps = (a: Box, b: Box, gap = 6) => a[0] < b[2] + gap && b[0] < a[2] + gap && a[1] < b[3] + gap && b[1] < a[3] + gap;

/** The keys' sizes in grid units (carved.ts draws them so). */
export const KEY = { aspectsWidth: 140, rowAspect: 21, groupWidth: 112, rowPoint: 17, head: 36, gap: 6, maxRows: 9 } as const;

export interface GridLayout {
  geometry: GridGeometry;
  /** The points' key groups with their boxes. */
  groups: { title: string; ids: string[]; box: Box }[];
  /** The aspects key's box (with its note under it), and the readout's, when there is one. */
  aspects: Box;
  readout: Box | null;
}

/**
 * The grid and its keys laid out together for `n` points: the aspects key top left (and the
 * readout under it, `readoutLines` tall), the theme's point groups at their places top right,
 * and the last group ("Other", for points the theme doesn't list) where it lets the grid be
 * widest: at its own place, under any group or to its left, in boxes of at most `maxRows`. The grid is as wide as `gridWidthFor` allows
 * (aspect-grid.svg's own size for 20 points), and only as much narrower as it must be to keep
 * clear of every key.
 */
export function gridLayout(
  n: number,
  groups: readonly { title: string; ids: string[] }[],
  keys: { groups: readonly { title: string; at: readonly [number, number] }[]; other: { title: string; at: readonly [number, number] } },
  aspectKinds: number,
  readoutLines: number,
): GridLayout {
  const keyH = KEY.head + aspectKinds * KEY.rowAspect;
  const aspects: Box = [14, 16, 14 + KEY.aspectsWidth, 16 + keyH + 24]; // the box and its note
  const ry = 16 + keyH + 44; // the readout's first baseline
  const readout: Box | null = readoutLines > 0 ? [14, ry - 13, 190, ry + 15 * (readoutLines - 1) + 5] : null;
  const fixed = [aspects, ...(readout ? [readout] : [])];
  const at = new Map(keys.groups.map((gr) => [gr.title, gr.at] as const));
  const size = (count: number) => [KEY.groupWidth, KEY.head + count * KEY.rowPoint] as const;
  const placed: { title: string; ids: string[]; box: Box }[] = [];
  const loose: { title: string; ids: string[] }[] = [];
  for (const gr of groups) {
    const p = at.get(gr.title);
    if (!p) { loose.push(gr); continue; }
    const [w, h] = size(gr.ids.length);
    placed.push({ ...gr, box: [p[0], p[1], p[0] + w, p[1] + h] });
  }
  /** The widest grid that keeps clear of these boxes (to a tenth of a unit). */
  const widest = (boxes: Box[]): number => {
    let hi = gridWidthFor(n);
    if (!boxes.some((b) => boxHitsGrid(gridGeometry(n, hi), n, b))) return hi;
    let lo = 0;
    while (hi - lo > 0.1) {
      const mid = (lo + hi) / 2;
      if (boxes.some((b) => boxHitsGrid(gridGeometry(n, mid), n, b))) hi = mid; else lo = mid;
    }
    return lo;
  };
  const inFrame = (b: Box) => b[0] >= 0 && b[1] >= 0 && b[2] <= GRID_FRAME.width && b[3] <= GRID_FRAME.height;
  // A long last group is cut into boxes of at most `maxRows`, each under the same title.
  const pieces = loose.flatMap((gr) => Array.from({ length: Math.ceil(gr.ids.length / KEY.maxRows) }, (_, i) => ({ title: gr.title, ids: gr.ids.slice(i * KEY.maxRows, (i + 1) * KEY.maxRows) })));
  for (const gr of pieces) {
    const [w, h] = size(gr.ids.length);
    // Its own place, under any box, or to the left of any group.
    const spots: [number, number][] = [
      [keys.other.at[0], keys.other.at[1]],
      ...placed.flatMap((p) => [[p.box[0], p.box[3] + KEY.gap], [p.box[0] - KEY.gap - w, p.box[1]]] as [number, number][]),
    ];
    let best: { box: Box; width: number } | null = null;
    for (const [x, y] of spots) {
      const box: Box = [x, y, x + w, y + h];
      if (!inFrame(box) || [...fixed, ...placed.map((p) => p.box)].some((b) => overlaps(b, box, KEY.gap - 0.5))) continue;
      const width = widest([...fixed, ...placed.map((p) => p.box), box]);
      if (!best || width > best.width + 1e-6) best = { box, width };
    }
    // Nowhere free (not with the Celestial keys): its own place, the grid shrinking to clear it.
    const box = best?.box ?? [keys.other.at[0], keys.other.at[1], keys.other.at[0] + w, keys.other.at[1] + h];
    placed.push({ ...gr, box });
  }
  const width = widest([...fixed, ...placed.map((p) => p.box)]);
  return { geometry: gridGeometry(n, width), groups: placed, aspects, readout };
}

/** The centre of point `i`'s diamond. */
export function pointAt(g: GridGeometry, i: number): [number, number] {
  return [g.x0 + g.step * i, g.base];
}

/** The centre of the cell for points `i` < `j`. */
export function cellAt(g: GridGeometry, i: number, j: number): [number, number] {
  return [g.x0 + (g.step * (i + j)) / 2, g.base - g.half * (j - i)];
}

/** The four corners of a diamond centred at `c`. */
export function diamond(g: GridGeometry, c: [number, number]): [number, number][] {
  const [x, y] = c, h = g.half;
  return [[x - h, y], [x, y - h], [x + h, y], [x, y + h]];
}

/**
 * The cell under a point, as its two columns, or null. Each cell is a diamond: rotated, the
 * grid is a square lattice, so the cell is found from the point's place on the two diagonals.
 * A point on a shared edge goes to the cell that is nearer the bottom (then to the left).
 */
export function cellUnder(g: GridGeometry, n: number, x: number, y: number): [number, number] | null {
  // Along the bottom-left to top-right diagonal, then the other: one unit per cell.
  const u = ((x - g.x0) + (g.base - y)) / g.step; // grows toward the upper right
  const v = ((x - g.x0) - (g.base - y)) / g.step; // grows toward the lower right
  const i = Math.floor(v + 0.5 + 1e-9);
  const j = Math.ceil(u - 0.5 - 1e-9);
  if (i < 0 || j >= n || i >= j) return null;
  return [i, j];
}

/** The keys' groups, in the theme's order: each point in the first group that lists it, the rest in a last group. */
export function keyGroups(points: readonly string[], groups: readonly { title: string; ids: string[] }[], other: string): { title: string; ids: string[] }[] {
  const placed = new Set<string>();
  const out = groups.map((gr) => {
    const ids = gr.ids.filter((id) => points.includes(id) && !placed.has(id));
    ids.forEach((id) => placed.add(id));
    return { title: gr.title, ids };
  }).filter((gr) => gr.ids.length);
  const rest = points.filter((id) => !placed.has(id));
  if (rest.length) out.push({ title: other, ids: rest });
  return out;
}

/** An orb as degrees and minutes, e.g. 3.07 → 3°04′. */
export function orbText(orb: number | null): string {
  if (orb === null) return '';
  let m = Math.round(orb * 60);
  const d = Math.floor(m / 60);
  m -= d * 60;
  return `${d}°${String(m).padStart(2, '0')}′`;
}
