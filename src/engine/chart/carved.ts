// The chart and the aspect grid as carvings in a stone tablet. The grid is built as SVG (crisp
// at any size, and its cells can be hovered on the aspects tablet); the small chart is the sky's
// own wheel, drawn once in the carving's colors. Every color comes from the theme's `carve`:
// lines and glyphs in the cut's ink, the aspects' colors faded toward the stone as old pigment.
import type { ChartDef, TabletsDef } from '../types';
import type { NatalChart } from './natal';
import { chartPoints } from './notes';
import { cellAt, cellUnder as cellUnderPoint, diamond, GRID_FRAME, gridCells, gridLayout, KEY, keyGroups, orbText, pointAt, type GridCell, type GridGeometry } from './grid';

const SVG = 'http://www.w3.org/2000/svg';
// The theme's lettering (main.ts sets these properties from theme.json): headings and text.
const HEAD = 'font-family: var(--font, serif)';
const BODY = 'font-family: var(--body-font, serif)';

/** `a` mixed toward `b` by `k` (0 = a), both #rrggbb. */
export function mix(a: string, b: string, k: number): string {
  const p = (h: string) => { const v = h.replace('#', ''); return [0, 2, 4].map((i) => parseInt(v.slice(i, i + 2), 16)); };
  const [x, y] = [p(a), p(b)];
  if (x.some(Number.isNaN) || y.some(Number.isNaN)) return a;
  return '#' + x.map((c, i) => Math.round(c + (y[i] - c) * k).toString(16).padStart(2, '0')).join('');
}

/** An aspect's pigment on the stone: its color, faded toward the stone; the cut's ink where the theme gives it no color. */
export function pigment(kind: string, chart: ChartDef, t: TabletsDef): string {
  const c = chart.aspects.colors[kind];
  return c ? mix(c, t.carve.stone, 1 - t.carve.pigment) : t.carve.ink;
}

/** The glyph a point is shown by: the theme's glyph, the axis label for the angles, else a dot. */
export function pointGlyph(chart: ChartDef, natal: NatalChart, id: string): string {
  if (chart.glyphs[id]) return chart.glyphs[id];
  if (id === natal.ascendant.id) return chart.axes.ac;
  if (id === natal.midheaven.id) return chart.axes.mc;
  return '•';
}

/** The sky chart's look, turned to carving: no glow, no band tint, lines and glyphs in the cut's ink, colors as pigment. */
export function carvedChartDef(def: ChartDef, t: TabletsDef): ChartDef {
  const elements: Record<string, string> = {};
  for (const [k, v] of Object.entries(def.elements)) elements[k] = mix(v, t.carve.stone, 1 - t.carve.pigment);
  const colors: Record<string, string> = {};
  for (const k of Object.keys(def.aspects.colors)) colors[k] = pigment(k, def, t);
  return {
    ...def,
    center: [0, 0],
    elements,
    glyphColor: t.carve.ink,
    line: { ...def.line, color: t.carve.ink, glow: undefined, bandAlpha: 0, alpha: Math.max(def.line.alpha, 0.9) },
    aspects: { ...def.aspects, colors, rest: 1 },
  };
}

function node<K extends keyof SVGElementTagNameMap>(doc: Document, tag: K, attrs: Record<string, string | number>, text?: string): SVGElementTagNameMap[K] {
  const e = doc.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  if (text !== undefined) e.textContent = text;
  return e;
}

/**
 * What a hovered cell's readout says: the pair, then what its records give. Records that agree
 * on the aspect and the orb are one line, with every source that gave it when there are several
 * ("from a, b"); records that differ in either are each a line of their own, with their sources,
 * the carved one first.
 */
export function readoutText(cell: GridCell, name: (id: string) => string, kinds: TabletsDef['aspectKinds']): string[] {
  const first = cell.shown;
  if (!first) return [];
  const kname = (k: string) => kinds[k]?.name ?? k;
  const lines = [`${name(cell.a)} ${kinds[first.aspect]?.glyph ?? '·'} ${name(cell.b)}`];
  // The records grouped by what they say, in their order (the carved one's group first).
  const said = new Map<string, { aspect: string; orb: string; sources: string[] }>();
  for (const r of cell.records) {
    const orb = orbText(r.orb), key = `${r.aspect}|${orb}`;
    const g = said.get(key) ?? { aspect: r.aspect, orb, sources: [] };
    if (r.source && !g.sources.includes(r.source)) g.sources.push(r.source);
    said.set(key, g);
  }
  const what = (g: { aspect: string; orb: string }) => [kname(g.aspect), g.orb ? `orb ${g.orb}` : ''].filter(Boolean).join(' · ');
  const groups = [...said.values()];
  if (groups.length === 1) {
    lines.push(what(groups[0]));
    if (groups[0].sources.length > 1) lines.push(`from ${groups[0].sources.join(', ')}`);
  } else {
    for (const g of groups) lines.push(`${what(g)}${g.sources.length ? ` (${g.sources.join(', ')})` : ''}`);
  }
  return lines;
}

export interface GridView {
  svg: SVGSVGElement;
  cells: GridCell[];
  points: string[];
  geometry: GridGeometry;
  /** Lights one cell (or none) and writes its readout; answers the cell lit. */
  hover(cell: GridCell | null): void;
  /** The cell under a point in the SVG's own units. */
  cellAt(x: number, y: number): GridCell | null;
}

/**
 * The grid as SVG, in aspect-grid.svg's layout (864 × 475 units): the triangle of cells, the
 * points' diamonds along the bottom, the aspects key top left and the points' keys top right.
 * The cells are sized from the chart's number of points (gridLayout): aspect-grid.svg's own
 * size for its 20, smaller for more, never crossing a key.
 * With `readout`, a few lines under the aspects key say what a hovered cell holds.
 */
export function gridView(doc: Document, natal: NatalChart, chart: ChartDef, t: TabletsDef, opts: { sources?: string[]; readout: boolean }): GridView {
  const { cells, points } = gridCells(natal, opts.sources);
  const byId = new Map(chartPoints(natal).map((p) => [p.id, p]));
  const name = (id: string) => byId.get(id)?.name ?? id;
  const kinds = Object.entries(t.aspectKinds);
  // The grid sized for this chart's points, clear of the keys and the tallest readout.
  const tallest = opts.readout ? Math.max(0, ...cells.map((c) => readoutText(c, name, t.aspectKinds).length)) : 0;
  const layout = gridLayout(points.length, keyGroups(points, t.keys.groups, t.keys.other.title), t.keys, kinds.length, tallest);
  const g = layout.geometry;
  const k = g.step / GRID_FRAME.maxStep; // the lettering in the cells and diamonds scales with them
  const svg = node(doc, 'svg', { viewBox: `0 0 ${GRID_FRAME.width} ${GRID_FRAME.height}`, class: 'carved-grid', role: 'img', 'aria-label': 'Aspect grid' });
  const font = `"${chart.font.family}", serif`;
  const ink = t.carve.ink;
  const pts = (ps: [number, number][]) => ps.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join(' ');

  // The cells, empty ones too, so the lattice reads as one carving.
  const lattice = node(doc, 'g', { fill: 'none', stroke: ink, 'stroke-width': 0.8, 'stroke-opacity': 0.55 });
  for (const c of cells) lattice.appendChild(node(doc, 'polygon', { points: pts(diamond(g, cellAt(g, c.i, c.j))) }));
  svg.appendChild(lattice);
  const lit = node(doc, 'polygon', { points: '', fill: ink, 'fill-opacity': 0.16, stroke: ink, 'stroke-width': 1.4, visibility: 'hidden' });
  svg.appendChild(lit);

  // Each aspect: its symbol in its pigment, its orb under it.
  for (const c of cells) {
    if (!c.shown) continue;
    const [x, y] = cellAt(g, c.i, c.j);
    const kind = t.aspectKinds[c.shown.aspect];
    svg.appendChild(node(doc, 'text', { x, y: y + 2.5 * k, 'text-anchor': 'middle', 'font-family': font, 'font-size': 15 * k, 'font-weight': 700, fill: pigment(c.shown.aspect, chart, t) }, kind?.glyph ?? '•'));
    const orb = orbText(c.shown.orb);
    if (orb) svg.appendChild(node(doc, 'text', { x, y: y + 11.5 * k, 'text-anchor': 'middle', style: BODY, 'font-size': 7 * k, fill: ink, 'fill-opacity': 0.9 }, orb));
  }

  // The points' diamonds along the bottom, each with its glyph cut into it.
  points.forEach((id, i) => {
    const c = pointAt(g, i);
    svg.appendChild(node(doc, 'polygon', { points: pts(diamond(g, c)), fill: t.carve.well ?? t.carve.dark, 'fill-opacity': t.carve.well ? 0.65 : 0.5, stroke: ink, 'stroke-width': 1 }));
    const glyph = pointGlyph(chart, natal, id);
    const isText = glyph === chart.axes.ac || glyph === chart.axes.mc;
    svg.appendChild(node(doc, 'text', { x: c[0], y: c[1] + (isText ? 3 : 4.5) * k, 'text-anchor': 'middle', ...(isText ? { style: HEAD } : { 'font-family': font }), 'font-size': (isText ? 9 : 14) * k, fill: ink }, glyph));
  });

  // The aspects key, top left: the kinds the theme knows, in its order.
  const keyH = KEY.head + kinds.length * KEY.rowAspect;
  svg.appendChild(node(doc, 'rect', { x: 14, y: 16, width: KEY.aspectsWidth, height: keyH, rx: 8, fill: 'none', stroke: ink, 'stroke-opacity': 0.6, 'stroke-width': 0.9 }));
  svg.appendChild(node(doc, 'text', { x: 25, y: 35, style: HEAD, 'font-size': 10.5, fill: ink, 'letter-spacing': 0.6 }, t.keys.aspects));
  kinds.forEach(([kind, kd], n) => {
    const y = 56 + n * KEY.rowAspect;
    svg.appendChild(node(doc, 'text', { x: 31, y: y + 2, 'text-anchor': 'middle', 'font-family': font, 'font-size': 15, 'font-weight': 700, fill: pigment(kind, chart, t) }, kd.glyph));
    svg.appendChild(node(doc, 'text', { x: 45, y, style: BODY, 'font-size': 10.5, fill: ink }, kd.name));
  });
  svg.appendChild(node(doc, 'text', { x: 18, y: 16 + keyH + 18, style: BODY, 'font-style': 'italic', 'font-size': 9.5, fill: ink, 'fill-opacity': 0.85 }, t.keys.note));

  // The points' keys, top right: the theme's groups at their places, the rest where the layout put them.
  for (const gr of layout.groups) {
    const [x0, y0, x1, y1] = gr.box;
    svg.appendChild(node(doc, 'rect', { x: x0, y: y0, width: x1 - x0, height: y1 - y0, rx: 8, fill: 'none', stroke: ink, 'stroke-opacity': 0.6, 'stroke-width': 0.9 }));
    svg.appendChild(node(doc, 'text', { x: x0 + 11, y: y0 + 19, style: HEAD, 'font-size': 10.5, fill: ink, 'letter-spacing': 0.6 }, gr.title));
    gr.ids.forEach((id, n) => {
      const y = y0 + 39 + n * KEY.rowPoint;
      const glyph = pointGlyph(chart, natal, id);
      const isText = glyph === chart.axes.ac || glyph === chart.axes.mc;
      svg.appendChild(node(doc, 'text', { x: x0 + 17, y: y + (isText ? -1 : 1), 'text-anchor': 'middle', ...(isText ? { style: HEAD } : { 'font-family': font }), 'font-size': isText ? 7.5 : 12, fill: ink }, glyph));
      svg.appendChild(node(doc, 'text', { x: x0 + 31, y, style: BODY, 'font-size': 10.5, fill: ink }, name(id)));
    });
  }

  // The readout of a hovered cell, under the aspects key, kept to its box's width.
  const readout = node(doc, 'g', { class: 'grid-readout' });
  if (opts.readout) svg.appendChild(readout);
  const ry = 16 + keyH + 44;
  const wide = layout.readout ? layout.readout[2] - 18 : 172;
  const say = (lines: string[]) => {
    readout.replaceChildren(...lines.map((s, n) => node(doc, 'text', {
      x: 18, y: ry + n * 15, ...(n === 0 ? { 'font-family': font } : { style: BODY }), 'font-size': n === 0 ? 12 : 10, fill: ink,
    }, s)));
    for (const el of readout.children) {
      const text = el as SVGTextElement;
      try { if (text.getComputedTextLength() > wide) { text.setAttribute('textLength', String(wide)); text.setAttribute('lengthAdjust', 'spacingAndGlyphs'); } } catch { /* not measurable here */ }
    }
  };

  const view: GridView = {
    svg, cells, points, geometry: g,
    hover(cell) {
      if (!cell || !cell.shown) { lit.setAttribute('visibility', 'hidden'); say([]); return; }
      lit.setAttribute('points', pts(diamond(g, cellAt(g, cell.i, cell.j))));
      lit.setAttribute('visibility', 'visible');
      say(readoutText(cell, name, t.aspectKinds));
    },
    cellAt(x, y) {
      const ij = cellUnderPoint(g, points.length, x, y);
      return ij ? cells.find((c) => c.i === ij[0] && c.j === ij[1]) ?? null : null;
    },
  };
  return view;
}

