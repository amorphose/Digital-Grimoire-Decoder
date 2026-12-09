// The natal wheel's geometry, separate from its look: where a longitude falls on the wheel,
// the house segments, the spreading of crowded glyphs, which aspects are drawn, and the hover
// label. Everything here is pure, so it is tested without drawing.
//
// Angles are in degrees, counter-clockwise from the right (the usual maths way); the view
// turns them into screen points with y running down. The Ascendant is on the left (180°) and
// the zodiac runs counter-clockwise from it, as on a Cafe Astrology wheel.

import type { ChartAspect, ChartBody, NatalChart } from './natal';

const norm = (a: number) => ((a % 360) + 360) % 360;

/** Where a longitude falls on the wheel: the Ascendant on the left; with no chart, 0° Aries there. */
export function wheelAngle(longitude: number, ascendant: number | null): number {
  return norm(180 + (longitude - (ascendant ?? 0)));
}

/** A point on the wheel, in screen terms (y down), `r` from the centre at angle `a`. */
export function wheelPoint(cx: number, cy: number, r: number, a: number): [number, number] {
  const t = (a * Math.PI) / 180;
  return [cx + r * Math.cos(t), cy - r * Math.sin(t)];
}

/** The angle of a screen point around the centre, the inverse of wheelPoint. */
export function angleAt(cx: number, cy: number, x: number, y: number): number {
  return norm((Math.atan2(cy - y, x - cx) * 180) / Math.PI);
}

/** The counter-clockwise distance from angle a to angle b, in [0, 360). */
export function arc(a: number, b: number): number {
  return norm(b - a);
}

/** The four axes at their true longitudes: AC, DC = AC + 180, MC, IC = MC + 180. */
export function axes(chart: Pick<NatalChart, 'ascendant' | 'midheaven'>): { ac: number; dc: number; mc: number; ic: number } {
  const ac = chart.ascendant.longitude, mc = chart.midheaven.longitude;
  return { ac, dc: norm(ac + 180), mc, ic: norm(mc + 180) };
}

/**
 * The house cusps drawn as ordinary lines: every cusp except those an axis already marks, judged
 * by their longitudes, never by their house numbers. In Placidus the 1st, 4th, 7th and 10th cusps
 * sit on the axes and give way to them; in Equal or Whole Sign houses a cusp off its axis keeps its
 * own line beside it, however close. `within` is only the data's rounding: charts store degrees and
 * minutes, so two places a whole arcminute apart (1/60°) are always distinct.
 */
export function cuspLines(cusps: number[], axisLons: number[], within = 0.01): number[] {
  const near = (a: number, b: number) => Math.min(arc(a, b), arc(b, a)) <= within;
  return cusps.filter((c) => !axisLons.some((x) => near(c, x)));
}

/** One house: its cusp, the next cusp, and the middle between them (where its numeral sits), as longitudes. */
export interface HouseSegment { house: number; from: number; to: number; mid: number }

/**
 * The houses between the Placidus cusps. Each runs counter-clockwise from its cusp to the next,
 * whatever the signs do, so a sign wholly inside one house (intercepted) needs no special case.
 */
export function houseSegments(cusps: readonly number[]): HouseSegment[] {
  return cusps.map((from, i) => {
    const to = cusps[(i + 1) % cusps.length];
    return { house: i + 1, from, to, mid: norm(from + arc(from, to) / 2) };
  });
}

/** Which segment of a circle of segments a longitude is in (each runs from its own start to the next's), or -1. */
export function segmentAt(starts: readonly number[], longitude: number): number {
  for (let i = 0; i < starts.length; i++) {
    // A lone start is the whole circle; a repeated start (no width) is never picked.
    const span = arc(starts[i], starts[(i + 1) % starts.length]) || (starts.length === 1 ? 360 : 0);
    if (arc(starts[i], longitude) < span) return i;
  }
  return -1;
}

/** The sign a longitude is in (0 = Aries), and where the sign begins. */
export function signAt(longitude: number): number {
  return Math.floor(norm(longitude) / 30) % 12;
}

/**
 * Spreads crowded glyphs apart so none is nearer than `min` degrees to the next, keeping their
 * order. The walls (the axes, as wheel angles) are kept clear and never crossed: each glyph stays
 * in the sector between two walls where its body really is, as on a Cafe Astrology wheel. With no
 * walls, the widest empty gap between the bodies serves as the one wall, so a cluster across
 * 0° Aries is spread as one cluster. Returns each body's display angle, in the input's order.
 * Only the glyphs move: ticks and aspect lines stay at the true angles.
 */
export function spreadGlyphs(trueAngles: readonly number[], walls: readonly number[], min: number, clearance: (wall: number) => number = () => min / 2): number[] {
  const n = trueAngles.length;
  const out = new Array<number>(n).fill(0);
  if (!n) return out;
  let W = [...new Set(walls.map(norm))].sort((a, b) => a - b);
  let soft = false; // a made-up wall needs no clearance
  if (!W.length) {
    const sorted = [...trueAngles].map(norm).sort((a, b) => a - b);
    let best = 0, bestGap = -1;
    sorted.forEach((a, i) => {
      const gap = i + 1 < sorted.length ? sorted[i + 1] - a : sorted[0] + 360 - a;
      if (gap > bestGap) { bestGap = gap; best = norm(a + gap / 2); }
    });
    W = [best];
    soft = true;
  }
  for (let s = 0; s < W.length; s++) {
    const A0 = W[s], A1 = W[(s + 1) % W.length];
    const span = W.length === 1 ? 360 : arc(A0, A1);
    const lo = soft ? 0 : clearance(A0), hi = span - (soft ? 0 : clearance(A1));
    const idx = trueAngles.map((a, i) => i).filter((i) => arc(A0, trueAngles[i]) < span)
      .sort((i, j) => arc(A0, trueAngles[i]) - arc(A0, trueAngles[j]));
    if (!idx.length) continue;
    const vals = idx.map((i) => arc(A0, trueAngles[i]));
    const place = (cl: number[]) => {
      const m = cl.reduce((t, k) => t + vals[k], 0) / cl.length;
      const w = (cl.length - 1) * min;
      let ps = cl.map((_, j) => m - w / 2 + j * min);
      if (ps[ps.length - 1] > hi) ps = ps.map((x) => x - (ps[ps.length - 1] - hi));
      if (ps[0] < lo) ps = ps.map((x) => x + (lo - ps[0]));
      if (ps[ps.length - 1] > hi && cl.length > 1) {
        const st = (hi - lo) / (cl.length - 1);
        ps = cl.map((_, j) => lo + j * st);
      }
      return ps;
    };
    let clusters = idx.map((_, k) => [k]);
    for (let changed = true; changed;) {
      changed = false;
      for (let c = 0; c + 1 < clusters.length; c++) {
        const pa = place(clusters[c]), pb = place(clusters[c + 1]);
        if (pb[0] - pa[pa.length - 1] < min - 1e-9) {
          clusters = [...clusters.slice(0, c), [...clusters[c], ...clusters[c + 1]], ...clusters.slice(c + 2)];
          changed = true;
          break;
        }
      }
    }
    for (const cl of clusters) place(cl).forEach((p, j) => { out[idx[cl[j]]] = norm(A0 + p); });
  }
  return out;
}

/** A Cafe Astrology wheel's wall clearance: wider at the top and bottom, where glyphs sit across the line. */
export function wallClearance(a: number): number {
  return 2.5 + 2.0 * Math.abs(Math.sin((a * Math.PI) / 180));
}

export interface AspectLine { a: string; b: string; aspect: string; from: number; to: number }

/**
 * The aspects to draw: not the kinds in `skip`, only the `sources` given (every source when
 * there is no list), and only between bodies or angles the chart has. Each line runs between the
 * two true longitudes, never the spread glyphs.
 */
export function aspectLines(chart: NatalChart, opts: { skip?: readonly string[]; sources?: readonly string[] }): AspectLine[] {
  const lon = new Map<string, number>();
  for (const b of chart.bodies) lon.set(b.id, b.longitude);
  lon.set(chart.ascendant.id, chart.ascendant.longitude);
  lon.set(chart.midheaven.id, chart.midheaven.longitude);
  const out: AspectLine[] = [];
  for (const x of chart.aspects as ChartAspect[]) {
    if (opts.skip?.includes(x.aspect)) continue;
    if (opts.sources && opts.sources.length && !(x.source && opts.sources.includes(x.source))) continue;
    const from = lon.get(x.a), to = lon.get(x.b);
    if (from === undefined || to === undefined) continue;
    out.push({ a: x.a, b: x.b, aspect: x.aspect, from, to });
  }
  return out;
}

/** The hover label: the body's name, then its degrees and minutes in its sign, e.g. "Sun 10°23′". */
export function bodyLabel(b: Pick<ChartBody, 'name' | 'degree' | 'minute'>): string {
  return `${b.name} ${b.degree}°${String(b.minute).padStart(2, '0')}′`;
}

/** The nearest of some points within `hit` of (x, y), or -1. */
export function nearest(points: readonly [number, number][], x: number, y: number, hit: number): number {
  let best = -1, bestD = hit * hit;
  points.forEach(([px, py], i) => {
    const d = (px - x) ** 2 + (py - y) ** 2;
    if (d <= bestD) { best = i; bestD = d; }
  });
  return best;
}

/** How far a point is from the segment a-b. */
export function segmentDistance(x: number, y: number, a: readonly [number, number], b: readonly [number, number]): number {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const len = dx * dx + dy * dy;
  const t = len ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / len)) : 0;
  return Math.hypot(x - (a[0] + t * dx), y - (a[1] + t * dy));
}

/**
 * Which body a point picks, in a fixed order: the nearest glyph within `glyphReach`; failing
 * that, the body whose tick (the polyline from its true degree out to its glyph) passes nearest,
 * within `tickReach`. -1 for none, and the point goes on to the sign or house beneath it.
 */
export function pickBody(glyphs: readonly (readonly [number, number])[], ticks: readonly (readonly (readonly [number, number])[])[], x: number, y: number, glyphReach: number, tickReach: number): number {
  const g = nearest(glyphs as [number, number][], x, y, glyphReach);
  if (g >= 0) return g;
  let best = -1, bestD = tickReach;
  ticks.forEach((t, i) => {
    for (let k = 0; k + 1 < t.length; k++) {
      const d = segmentDistance(x, y, t[k], t[k + 1]);
      if (d < bestD || (d === bestD && best < 0)) { bestD = d; best = i; }
    }
  });
  return best;
}
