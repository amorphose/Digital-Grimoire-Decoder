// A stone tablet raised over the sky: the aspects tablet (the grid carved whole, its cells
// hovered) or the report tablet (the small chart, every placement note, synastry and the grid
// again, scrolling inside the carved border). It rises from below the screen and settles with a
// little dust, and lowers again on close. HTML over the canvas, so the carving's text is crisp
// and the report scrolls the usual ways. The art, the face and the carving's colors come from
// the theme (`tablets` in the sky's index.json); which overlay is open is OverlayHost's affair.
import type { ChartDef, TabletArtDef, TabletsDef } from './types';
import type { NatalChart } from './chart/natal';
import type { OverlayPiece } from './overlay';
import { gridView } from './chart/carved';
import { GRID_FRAME } from './chart/grid';
import type { ChartNotes, PlacementNote } from './chart/notes';
import { reportOrder } from './chart/notes';
import { blocks, type PageContext } from './reader/parts';

const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);
// A rise that overshoots a hair and settles, as something heavy coming to rest.
const settle = (t: number) => { const c = 0.6; const u = t - 1; return 1 + (c + 1) * u * u * u + c * u * u; };

/** Where a note's links lead: whether a page can open, and opening it (from the link pressed). */
export interface NoteLinks {
  canOpen(id: string): boolean;
  open(id: string, anchor: string | undefined, from: HTMLElement | null): void;
}

/**
 * A page context for notes on a tablet or a card: with `links`, a link to a page that can open
 * opens it in the reader (over the tablet or card, which waits beneath); a link to a part of a
 * page stays carved. Without, every link is carved (its target kept as data-target).
 */
export function notesContext(doc: Document, links?: NoteLinks | null): PageContext {
  if (!links) return inertContext(doc);
  return {
    doc,
    inertAnchors: true,
    canOpen: (id) => links.canOpen(id),
    open: (id, anchor) => links.open(id, anchor, doc.activeElement instanceof HTMLElement ? doc.activeElement : null),
    scrollTo: () => {},
    imageUrl: () => '',
    zoom: () => {},
  };
}

/** A page context for notes on stone: links are carved, never followed (their target kept as data-target). */
export function inertContext(doc: Document): PageContext {
  return {
    doc,
    inert: true,
    canOpen: () => false,
    open: () => {},
    scrollTo: () => {},
    imageUrl: () => '',
    zoom: () => {},
  };
}

/** How big the tablet is on this screen, and where it rests. */
export function tabletFit(size: [number, number], sw: number, sh: number): { scale: number; x: number; y: number } {
  const [w, h] = size;
  const scale = Math.max(0.05, Math.min((sw * 0.94) / w, (sh * 0.86) / h));
  return { scale, x: (sw - w * scale) / 2, y: Math.max(8, (sh * 0.955 - h * scale) / 2) };
}

interface TabletParts {
  layer: HTMLElement;
  tablet: HTMLElement;
  face: HTMLElement;
}

/** The tablet's elements: a backdrop, the stone, and its face (in the art's pixels). */
function frame(doc: Document, host: HTMLElement, art: TabletArtDef, themeBase: string, label: string, kind: string): TabletParts {
  const layer = doc.createElement('div');
  layer.className = `tablet-layer ${kind}`;
  const backdrop = doc.createElement('div');
  backdrop.className = 'tablet-backdrop';
  const tablet = doc.createElement('div');
  tablet.className = 'tablet';
  tablet.tabIndex = -1;
  tablet.setAttribute('role', 'dialog');
  tablet.setAttribute('aria-label', label);
  tablet.style.width = `${art.size[0]}px`;
  tablet.style.height = `${art.size[1]}px`;
  const img = doc.createElement('img');
  img.className = 'tablet-art';
  img.alt = '';
  img.draggable = false;
  img.src = themeBase + art.image;
  const face = doc.createElement('div');
  face.className = 'tablet-face';
  const [fx, fy, fw, fh] = art.face;
  Object.assign(face.style, { left: `${fx}px`, top: `${fy}px`, width: `${fw}px`, height: `${fh}px` });
  tablet.append(img, face);
  layer.append(backdrop, tablet);
  host.appendChild(layer);
  return { layer, tablet, face };
}

/** The rise, the dust, the fall and the layout, shared by both tablets. */
function motion(doc: Document, parts: TabletParts, art: TabletArtDef, t: TabletsDef, onClose: () => void, extra: () => void = () => {}): OverlayPiece {
  const { layer, tablet } = parts;
  const backdrop = layer.querySelector('.tablet-backdrop') as HTMLElement;
  let k = 0; // 0 = below the screen, 1 = at rest
  let raf = 0;
  let done: (() => void) | null = null;
  const timers: number[] = [];
  const place = () => {
    const sw = window.innerWidth, sh = window.innerHeight;
    const f = tabletFit(art.size, sw, sh);
    const below = sh - f.y + 40; // far enough that the top edge starts off the screen
    const y = f.y + below * (1 - settle(Math.min(1, Math.max(0, k))));
    tablet.style.transform = `translate(${f.x}px, ${y}px) scale(${f.scale})`;
    backdrop.style.opacity = String(Math.min(1, k * 1.6));
  };
  const run = (from: number, to: number, ms: number, shape: (x: number) => number) => new Promise<void>((res) => {
    cancelAnimationFrame(raf);
    const t0 = performance.now();
    done = () => { k = to; place(); res(); };
    const step = (now: number) => {
      const x = Math.min(1, (now - t0) / Math.max(1, ms));
      k = from + (to - from) * shape(x);
      place();
      if (x < 1) raf = requestAnimationFrame(step); else { done = null; res(); }
    };
    raf = requestAnimationFrame(step);
  });
  const dust = () => {
    const n = t.rise.shimmer;
    if (!n) return;
    const r = tablet.getBoundingClientRect();
    for (let i = 0; i < n; i++) {
      const m = doc.createElement('div');
      m.className = 'tablet-mote';
      const edge = Math.random();
      const x = r.left + r.width * (0.04 + 0.92 * edge);
      const y = r.bottom - 6 - Math.random() * 10;
      m.style.left = `${x}px`;
      m.style.top = `${y}px`;
      const dx = (Math.random() - 0.5) * 60, dy = -(20 + Math.random() * 60);
      m.style.setProperty('--dx', `${dx}px`);
      m.style.setProperty('--dy', `${dy}px`);
      m.style.animationDelay = `${Math.round(Math.random() * 180)}ms`;
      layer.appendChild(m);
      timers.push(window.setTimeout(() => m.remove(), 1700));
    }
  };
  backdrop.addEventListener('click', onClose);
  return {
    el: layer,
    focus: tablet,
    enter: async () => { place(); await run(0, 1, t.rise.ms, (x) => x); dust(); },
    finish: () => { cancelAnimationFrame(raf); done?.(); done = null; },
    leave: () => run(1, 0, t.rise.fallMs, easeOut),
    layout: place,
    dispose: () => {
      cancelAnimationFrame(raf);
      for (const id of timers) clearTimeout(id);
      backdrop.removeEventListener('click', onClose);
      extra();
      layer.remove();
    },
  };
}

/** The carving's colors as CSS properties on a tablet. */
function carveVars(el: HTMLElement, t: TabletsDef): void {
  el.style.setProperty('--carve-ink', t.carve.ink);
  el.style.setProperty('--carve-light', t.carve.light);
  el.style.setProperty('--carve-dark', t.carve.dark);
  el.style.setProperty('--carve-body', `${t.type.body}px`);
  el.style.setProperty('--carve-heading', `${t.type.heading}px`);
  el.style.setProperty('--carve-title', `${t.type.title}px`);
}

export interface TabletDeps {
  doc: Document;
  host: HTMLElement;
  themeBase: string;
  def: TabletsDef;
  chartDef: ChartDef;
  chart: NatalChart;
  /** Asks the overlay host to close (a click outside the tablet). */
  close: () => void;
  /** Where the notes' links lead; carved (never followed) when not given. */
  links?: NoteLinks | null;
}

/** The aspects tablet: the grid carved whole on its face, a cell lit with its readout under the pointer. */
export function aspectsTablet(d: TabletDeps): OverlayPiece {
  const art = d.def.aspects;
  const parts = frame(d.doc, d.host, art, d.themeBase, 'Aspects', 'aspects');
  carveVars(parts.tablet, d.def);
  const view = gridView(d.doc, d.chart, d.chartDef, d.def, { sources: art.sources, readout: true });
  parts.face.appendChild(view.svg);
  const move = (e: PointerEvent) => {
    const r = view.svg.getBoundingClientRect();
    if (!r.width || !r.height) return;
    // The SVG keeps its frame's proportions, centred in its box.
    const { width: fw, height: fh } = GRID_FRAME;
    const s = Math.min(r.width / fw, r.height / fh);
    const ox = r.left + (r.width - fw * s) / 2, oy = r.top + (r.height - fh * s) / 2;
    view.hover(view.cellAt((e.clientX - ox) / s, (e.clientY - oy) / s));
  };
  const leave = () => view.hover(null);
  view.svg.addEventListener('pointermove', move);
  view.svg.addEventListener('pointerleave', leave);
  return motion(d.doc, parts, art, d.def, d.close, () => {
    view.svg.removeEventListener('pointermove', move);
    view.svg.removeEventListener('pointerleave', leave);
  });
}

/** One note on the stone: its heading, then its text, with "In my chart" still a fold. */
function noteNode(ctx: PageContext, n: PlacementNote): HTMLElement {
  const wrap = ctx.doc.createElement('section');
  wrap.className = 'tablet-note';
  wrap.dataset.page = n.page;
  wrap.dataset.anchor = n.anchor;
  const h = ctx.doc.createElement('h3');
  h.textContent = n.heading;
  wrap.append(h, blocks(ctx, n.blocks));
  return wrap;
}

export interface ReportDeps extends TabletDeps {
  notes: ChartNotes;
  /** The small chart, drawn once as a picture (null while none can be drawn). */
  chartImage: string | null;
}

/** The report tablet: the small chart, every note in order, synastry, and the grid; it scrolls inside its border. */
export function reportTablet(d: ReportDeps): OverlayPiece {
  const art = d.def.report;
  const parts = frame(d.doc, d.host, art, d.themeBase, 'Report', 'report');
  carveVars(parts.tablet, d.def);
  const scroll = d.doc.createElement('div');
  scroll.className = 'tablet-scroll';
  scroll.tabIndex = 0;
  const content = d.doc.createElement('div');
  content.className = 'tablet-text';
  const ctx = notesContext(d.doc, d.links);
  if (d.chartImage) {
    const img = d.doc.createElement('img');
    img.className = 'tablet-chart';
    img.alt = 'The natal chart';
    img.draggable = false;
    img.src = d.chartImage;
    img.style.width = `${Math.round(art.face[2] * art.chartShare)}px`;
    content.appendChild(img);
  }
  for (const e of reportOrder(d.chart, d.notes, art.lead)) content.appendChild(noteNode(ctx, e.note));
  if (d.notes.synastry.length) {
    const h = d.doc.createElement('h2');
    h.className = 'tablet-section';
    h.textContent = art.synastryTitle;
    content.appendChild(h);
    for (const n of d.notes.synastry) content.appendChild(noteNode(ctx, n));
  }
  const grid = gridView(d.doc, d.chart, d.chartDef, d.def, { sources: d.def.aspects.sources, readout: false });
  grid.svg.classList.add('tablet-grid');
  grid.svg.style.width = `${Math.round(art.gridShare * 100)}%`;
  content.appendChild(grid.svg);
  scroll.appendChild(content);
  parts.face.appendChild(scroll);
  // Soft fades at the top and the bottom while more lies that way.
  const fades = () => {
    const more = scroll.scrollHeight - scroll.clientHeight;
    parts.face.classList.toggle('more-above', scroll.scrollTop > 2);
    parts.face.classList.toggle('more-below', scroll.scrollTop < more - 2);
  };
  scroll.addEventListener('scroll', fades, { passive: true });
  const piece = motion(d.doc, parts, art, d.def, d.close, () => scroll.removeEventListener('scroll', fades));
  const enter = piece.enter;
  piece.enter = async () => { fades(); await enter(); fades(); };
  piece.focus = scroll;
  return piece;
}
