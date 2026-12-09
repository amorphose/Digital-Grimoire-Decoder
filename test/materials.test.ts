// @vitest-environment happy-dom
// The Materials scene: the cabinet's art and settings, which drawer each section gets (a short
// last row of one in the middle, of two from the left), the words on the cards (one size, in
// the real font, never cut: two lines, then an ellipsis on the card only), the four states and
// a Back during a move, the drawers sliding out and back, picking that never flickers and takes
// what is seen, nothing left running after leaving, every page reachable in every database
// (none, no groups, eleven groups, pages the README misses), Back through the "all" view, the
// garnet look, links both ways, the Materials page layout over the sample grimoire, an empty
// Materials category, and the reader's list rising from a point.
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SAMPLE_DB } from './sample';
import { cabinetInput, cabinetPlacement, cabinetSlots, CabinetMotion, clickDrawer, drawerControls, drawerSections, drawerShape, drawOrder, fitLabels, pickDrawer, stepDrawer, type CabinetState, type Rect } from '../src/engine/cabinet';
import { BackQueue } from '../src/engine/chest';
import { Grimoire, type Entry, type GrimoireData, type IndexSection } from '../src/engine/grimoire';
import { layoutOf } from '../src/engine/layouts';
import { materials } from '../src/engine/layouts/materials';
import { symbols } from '../src/engine/layouts/symbols';
import type { Layout } from '../src/engine/layouts/layout';
import { Navigation } from '../src/engine/navigation';
import { placeOf } from '../src/engine/place';
import { Reader } from '../src/engine/reader/frame';
import { buildPage } from '../src/engine/reader/page';
import type { PageContext } from '../src/engine/reader/parts';
import { categoryStyles, PLAIN, styleOf, type ReaderStyle } from '../src/engine/reader/style';
import type { CabinetDef, CardBoxDef, ChestDef, SceneDef, ThemeDef } from '../src/engine/types';

const themeDir = resolve(__dirname, '../themes/celestial');
const json = <T>(file: string): T => JSON.parse(readFileSync(resolve(themeDir, file), 'utf8')) as T;
const theme = json<ThemeDef>('theme.json');
const home = json<SceneDef>('scenes/home/scene.json');
const cabDir = resolve(themeDir, 'indexes/materials');
const def = json<CabinetDef>('indexes/materials/index.json');
const symbolsDef = json<ChestDef>('indexes/symbols/index.json');
const entitiesDef = json<CardBoxDef>('indexes/entities/index.json');
const HREF = 'file:///app/index.html';
const BASE = './themes/celestial/';
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const places = def.drawers as Rect[];

/** A WebP's width and height, from its header (lossy, lossless or extended). */
function webpSize(file: string): [number, number] {
  const b = readFileSync(file);
  expect(b.toString('ascii', 0, 4)).toBe('RIFF');
  expect(b.toString('ascii', 8, 12)).toBe('WEBP');
  const kind = b.toString('ascii', 12, 16);
  if (kind === 'VP8X') return [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)];
  if (kind === 'VP8L') { const v = b.readUInt32LE(21); return [1 + (v & 0x3fff), 1 + ((v >> 14) & 0x3fff)]; }
  return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
}

/** WCAG contrast between two #rrggbb colors. */
function contrast(a: string, b: string): number {
  const lum = (hex: string) => {
    const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
}

/**
 * Cinzel Bold's advance widths (in ems), measured in Chromium with the theme's own font file
 * (fonts/cinzel-latin-700-normal.woff2), so the card words are checked in the font they are
 * drawn in. Kerning is left out, which only makes a name measure a little wider.
 */
const CINZEL_700: Record<string, number> = {
  a: 0.644, b: 0.604, c: 0.683, d: 0.748, e: 0.564, f: 0.535, g: 0.73, h: 0.751, i: 0.352, j: 0.341, k: 0.673, l: 0.549, m: 0.863,
  n: 0.779, o: 0.777, p: 0.586, q: 0.767, r: 0.658, s: 0.515, t: 0.599, u: 0.705, v: 0.637, w: 0.87, x: 0.65, y: 0.636, z: 0.607,
  A: 0.717, B: 0.674, C: 0.78, D: 0.828, E: 0.632, F: 0.596, G: 0.836, H: 0.862, I: 0.387, J: 0.385, K: 0.757, L: 0.617, M: 0.953,
  N: 0.865, O: 0.879, P: 0.656, Q: 0.883, R: 0.747, S: 0.578, T: 0.667, U: 0.821, V: 0.728, W: 0.971, X: 0.729, Y: 0.702, Z: 0.661,
  ' ': 0.25, '…': 1,
};
const cinzel = (text: string, size: number) => [...text].reduce((w, ch) => w + (CINZEL_700[ch] ?? 0.9), 0) * size;
const TYPES = ['Beverages', 'Foods', 'Metals', 'Minerals', 'Plants', 'Resins', 'Roots'];

/** Runs the motion on for `seconds` in steps of `dt`, collecting every frame. */
function runFor(m: CabinetMotion, seconds: number, dt = 1 / 60) {
  const frames = [];
  for (let t = 0; t < seconds; t += dt) frames.push(m.tick(dt));
  return frames;
}

/** Runs the motion until a promise has settled (or `limit` seconds pass). */
async function runUntil(m: CabinetMotion, p: Promise<unknown>, limit = 10, dt = 1 / 60) {
  let done = false;
  void p.then(() => { done = true; });
  for (let t = 0; t < limit && !done; t += dt) { m.tick(dt); await Promise.resolve(); }
  await p;
}

const allUsed = (n: number) => new Set(cabinetSlots(n, def.columns, places.length));
const waitingMotion = (n = 7) => { const m = new CabinetMotion(def, places.length, allUsed(n)); m.active = true; return m; };
const centre = (r: Rect): [number, number] => [r[0] + r[2] / 2, r[1] + r[3] / 2];

// ------------------------------------------------------------------ the grimoire for the reader

const material = (slug: string, title: string, extra: Record<string, unknown> = {}) => ({
  id: `materials/${slug}`, title, image: { src: `materials/pages/images/${slug}.png` },
  sections: ['Offered to', 'Used in', 'Key sources'], from: 'somewhere', type: 'resin', uses: [{ name: 'offerings' }],
  offered_to: [{ name: 'Hermes', ref: 'entities/hermes', description: 'burned for him' }], used_in: [], key_sources: [{ text: 'OH 28' }], ...extra,
});
const item = (slug: string, title: string, category = 'materials') => ({
  id: `${category}/${slug}`, category, image: { src: `${category}/pages/images/${slug}-readme.png` }, text: [`**[${title}](grimoire:${category}/${slug})**`],
});
type Group = [name: string | null, items: [slug: string, title: string][]];
const GROUPS: Group[] = [
  ['Metals', [['gold', 'Gold'], ['silver', 'Silver'], ['tin', 'Tin']]],
  ['Resins', [['frankincense', 'Frankincense'], ['storax', 'Storax']]],
  ['Roots', [['orris', 'Orris']]],
];

/** Materials (in README groups), with Entities and Symbols linking to them, in the compiler's shape (database 6). */
function data(groups: Group[] | null = GROUPS, extra: [string, string][] = []): GrimoireData {
  const mats: Record<string, unknown> = {};
  for (const [, items] of groups ?? []) for (const [slug, title] of items) mats[slug] = material(slug, title);
  for (const [slug, title] of extra) mats[slug] = material(slug, title);
  const readmes: Record<string, unknown> = {
    entities: { title: 'Entities', index: 'grid', contents: [{ name: 'Greek', entries: [item('hermes', 'Hermes', 'entities')] }] },
    symbols: { title: 'Symbols', index: 'grid', contents: [{ name: null, entries: [item('lyre', 'Lyre', 'symbols')] }] },
  };
  if (groups) readmes.materials = { title: 'Materials', index: 'grid', contents: groups.map(([name, items]) => ({ name, entries: items.map(([s, t]) => item(s, t)) })) };
  return {
    manifest: { title: 'T', defaultTheme: 'celestial' },
    database: {
      database_version: 6,
      groups: {},
      materials: mats,
      entities: {
        hermes: {
          id: 'entities/hermes', title: 'Hermes', sections: ['Correspondences'], traditions: [{ name: 'Greek' }],
          correspondences: { materials: [{ name: 'Storax', ref: 'materials/storax' }] }, key_sources: [{ text: 'HH 4' }],
        },
      },
      symbols: {
        lyre: { id: 'symbols/lyre', title: 'Lyre', sections: ['Correspondences'], traditions: [{ name: 'Greek' }], correspondences: { materials: [{ name: 'Tin', ref: 'materials/tin' }] } },
      },
      readmes,
    },
    theme: 'celestial',
  } as unknown as GrimoireData;
}

const garnet: ReaderStyle = styleOf(def, theme, BASE, HREF);
const emerald: ReaderStyle = styleOf(symbolsDef, theme, BASE, HREF);
const lapis: ReaderStyle = styleOf(entitiesDef, theme, BASE, HREF);
const STYLES = (c: string) => (c === 'materials' ? garnet : c === 'symbols' ? emerald : c === 'entities' ? lapis : undefined);
const LABELS: Record<string, string> = { materials: 'Materials', symbols: 'Symbols', entities: 'Entities' };
const ctx = (over: Partial<PageContext> = {}): PageContext => ({
  doc: document, canOpen: () => true, open: () => {}, scrollTo: () => {}, imageUrl: (src) => 'grim://grimoire/' + src, zoom: () => {}, ...over,
});

/** A reader as the cabinet makes it (main.ts loadCabinet), with the app's routing (openEntry). */
function materialReader(g = new Grimoire(data()), category = 'materials', layout: Layout = materials) {
  document.body.replaceChildren();
  const sections = g.sections(category, LABELS[category]);
  const nav = new Navigation();
  const reader: Reader = new Reader(document.body, g, sections, {
    paper: 'p.png', category: LABELS[category], layout, play: () => {}, style: STYLES(category),
    place: (id) => placeOf(g, id, { label: (c) => LABELS[c] ?? null, hasSystems: () => false, style: STYLES }),
  }, {
    back: () => {},
    pick: (id) => {
      if (nav.here === 'list') { void nav.go('page', () => reader.openPage(id), () => reader.closePage()); return; }
      if (reader.holds(id)) { void nav.replace('page', () => reader.turnTo(id)); return; }
      const from = reader.view;
      void nav.go('page', () => reader.turnTo(id), () => reader.restore(from));
    },
    path: () => {},
  });
  return { g, reader, sections, nav };
}
const cells = () => [...document.querySelectorAll<HTMLElement>('.sheet .row.pic')];
const readerEl = () => document.querySelector<HTMLElement>('.reader')!;
const listEl = () => document.querySelector<HTMLElement>('.sheet .list')!;

// ------------------------------------------------------------------ the theme's cabinet

describe("the theme's cabinet", () => {
  it('is a cabinet in the garnet look, listing bare pictures two to a row, with its pictures present', () => {
    expect(def.kind).toBe('cabinet');
    expect(def.look).toBe('garnet');
    expect(def.list).toBe('pictures');
    expect(def.frames).toBe(false);
    expect(garnet.columns).toBe(2);
    expect(garnet.bare).toBe(true);
    for (const f of [def.cabinet, def.drawer, def.inside]) expect(existsSync(resolve(cabDir, f)), f).toBe(true);
    expect(def.fallbackLabel).toBe('Materials');
    expect(def.emptyLabel).toBeTruthy();
  });

  it('opens from the Materials on the home scene', () => {
    const obj = home.objects.find((o) => o.category === 'materials')!;
    expect(obj.action).toEqual({ type: 'index', index: 'materials' });
  });

  it('has nine drawer places, three to a row, inside the cabinet and apart from each other, and the card inside the drawer', () => {
    const [w, h] = webpSize(resolve(cabDir, def.cabinet));
    expect([w, h]).toEqual([1278, 1230]);
    expect(places).toHaveLength(9);
    expect(def.columns).toBe(3);
    for (const [x, y, pw, ph] of places) {
      expect(x).toBeGreaterThan(0); expect(y).toBeGreaterThan(0);
      expect(x + pw).toBeLessThan(w); expect(y + ph).toBeLessThan(h);
    }
    // No two places touch: the rails between them pick nothing.
    for (let i = 0; i < 9; i++) for (let j = i + 1; j < 9; j++) {
      const [a, b] = [places[i], places[j]];
      const apart = a[0] + a[2] < b[0] || b[0] + b[2] < a[0] || a[1] + a[3] < b[1] || b[1] + b[3] < a[1];
      expect(apart, `${i} ${j}`).toBe(true);
    }
    const [dw, dh] = webpSize(resolve(cabDir, def.drawer));
    const [cx, cy, cw, ch] = def.card;
    expect(cx).toBeGreaterThan(0); expect(cy).toBeGreaterThan(0);
    expect(cx + cw).toBeLessThan(dw); expect(cy + ch).toBeLessThan(dh / 2);
    // One drawer picture fits every place without visible stretching (within 3%).
    for (const [, , pw, ph] of places) expect(Math.abs(pw / ph / (dw / dh) - 1)).toBeLessThan(0.03);
  });

  it('fits the screen at common sizes, a bottom drawer all the way out included', () => {
    for (const [sw, sh] of [[1920, 1080], [1280, 720], [2560, 1440], [1366, 768], [1600, 1200]]) {
      const a = cabinetPlacement({ w: sw, h: sh }, [1278, 1230], def.place);
      expect(a.y - 1230 * a.scale, `${sw}x${sh}`).toBeGreaterThan(40); // room above for the name
      expect(1278 * a.scale).toBeLessThanOrEqual(sw);
      const out = drawerShape(places[7], 1, def.slide).front;
      expect(a.y - (1230 - (out[1] + out[3])) * a.scale).toBeLessThanOrEqual(sh);
    }
  });

  it('takes its garnet artwork only from the look: its own paper is the ordinary parchment', () => {
    const alchemy = json<CardBoxDef>('indexes/alchemy/index.json');
    expect(new URL(def.paper, 'file:///t/indexes/materials/').href).toBe(new URL(alchemy.paper, 'file:///t/indexes/alchemy/').href);
  });
});

// ------------------------------------------------------------------ which drawer each section gets

describe('the drawers each section gets', () => {
  it('fills rows from the left; a last row of one sits in the middle, of two starts at the left', () => {
    const expected: Record<number, number[]> = {
      0: [], 1: [1], 2: [0, 1], 3: [0, 1, 2], 4: [0, 1, 2, 4], 5: [0, 1, 2, 3, 4], 6: [0, 1, 2, 3, 4, 5],
      7: [0, 1, 2, 3, 4, 5, 7], 8: [0, 1, 2, 3, 4, 5, 6, 7], 9: [0, 1, 2, 3, 4, 5, 6, 7, 8],
    };
    for (const [n, slots] of Object.entries(expected)) expect(cabinetSlots(Number(n), 3, 9), n).toEqual(slots);
  });

  it('gives the first nine of eleven a drawer, in order', () => {
    expect(cabinetSlots(11, 3, 9)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it('puts the seven README types where the plan says: Roots in the middle of the bottom row', () => {
    const slots = cabinetSlots(TYPES.length, 3, 9);
    expect(TYPES[slots.indexOf(7)]).toBe('Roots');
    expect([6, 8].filter((d) => slots.includes(d))).toEqual([]);
  });
});

// ------------------------------------------------------------------ the words on the cards

describe('the words on the cards', () => {
  const card: [number, number] = [def.card[2], def.card[3]];

  it('fits all seven types on one line, at one size, in the real font, inside the margin, none shortened', () => {
    const fit = fitLabels(TYPES, card, def.label, cinzel);
    const pad = card[1] * def.label.pad;
    expect(fit.size).toBeGreaterThan(card[1] * def.label.minSize);
    for (const t of TYPES) {
      expect(fit.texts.get(t), t).toEqual({ lines: [t], shortened: false });
      expect(cinzel(t, fit.size), t).toBeLessThanOrEqual(card[0] - 2 * pad);
    }
    expect(fit.size).toBeLessThanOrEqual((card[1] - 2 * pad) * def.label.maxHeight);
  });

  it('is one size for every card, set by the longest name', () => {
    const short = fitLabels(['Foods', 'Roots'], card, def.label, cinzel);
    const long = fitLabels(['Foods', 'Roots', 'Beverages'], card, def.label, cinzel);
    expect(long.size).toBeLessThan(short.size);
  });

  it('puts a long name on two lines at the smallest size, and shortens a longer one on the card only', () => {
    const two = 'Golden Bough of the Sibyl';
    const one = 'Pharmaceuticals and Unguents of the Ancients';
    const fit = fitLabels([...TYPES, two, 'Supercalifragilisticexpialidocious', one], card, def.label, cinzel);
    expect(fit.size).toBeCloseTo(card[1] * def.label.minSize, 0);
    expect(fit.texts.get('Beverages')!.lines).toEqual(['Beverages']); // the short ones stay whole
    const t = fit.texts.get(two)!;
    expect(t.shortened).toBe(false);
    expect(t.lines.join(' ')).toBe(two);
    expect(t.lines).toHaveLength(2);
    for (const name of ['Supercalifragilisticexpialidocious', one]) {
      const s = fit.texts.get(name)!;
      expect(s.shortened, name).toBe(true);
      expect(s.lines[0].endsWith('…')).toBe(true);
      expect(cinzel(s.lines[0], fit.size)).toBeLessThanOrEqual(card[0] - 2 * card[1] * def.label.pad);
    }
  });

  it('keeps the full name in the list and the path, however the card shows it', async () => {
    const LONG = 'Pharmaceuticals and Unguents of the Ancients';
    const { reader, sections } = materialReader(new Grimoire(data([[LONG, [['theriac', 'Theriac']]], ...GROUPS])));
    const s = sections.find((x) => x.name === LONG)!;
    await reader.openList(s);
    expect(document.querySelector('.sheet h2')!.textContent).toBe(LONG);
    await reader.openPage('materials/theriac');
    expect([...document.querySelector('.path')!.children].map((c) => c.textContent)).toEqual(['Materials', '›', LONG, '›', 'Theriac']);
  });
});

describe('the drawers for the keyboard and screen readers', () => {
  it('are one button per used drawer, each named with the whole name, choosing on focus and opening on press', () => {
    const LONG = 'Pharmaceuticals and Unguents of the Ancients';
    const chosen: number[] = [], pressed: number[] = [];
    const slots = cabinetSlots(TYPES.length + 1, 3, 9);
    const names = [...TYPES, LONG];
    const fit = fitLabels(names, [def.card[2], def.card[3]], def.label, cinzel);
    expect(fit.texts.get(LONG)!.shortened).toBe(true); // the card shows it shortened...
    const group = drawerControls('Materials', slots.map((d, i) => ({ drawer: d, name: names[i] })), { choose: (d) => chosen.push(d), press: (d) => pressed.push(d) });
    document.body.replaceChildren(group);
    const buttons = [...group.querySelectorAll('button')];
    expect(group.getAttribute('role')).toBe('group');
    expect(group.getAttribute('aria-label')).toBe('Materials');
    expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual(names); // ...the button whole
    expect(buttons.map((b) => Number(b.dataset.drawer))).toEqual(slots);
    buttons[6].focus();
    buttons[6].click();
    expect(chosen).toEqual([slots[6]]);
    expect(pressed).toEqual([slots[6]]);
  });
});

// ------------------------------------------------------------------ states and Back

describe('the cabinet’s states', () => {
  it('answers a drawer click and a Back in each of its four states', () => {
    const table: Record<CabinetState, [string, string]> = {
      waiting: ['open', 'leave'], opening: ['ignore', 'queue'], open: ['ignore', 'close'], closing: ['ignore', 'queue'],
    };
    for (const [state, [pick, back]] of Object.entries(table) as [CabinetState, [string, string]][]) {
      expect(cabinetInput(state, 'pick'), state).toBe(pick);
      expect(cabinetInput(state, 'back'), state).toBe(back);
    }
  });

  it('goes waiting → opening → open → closing → waiting, the drawer all the way out and back in', async () => {
    const m = waitingMotion();
    const opening = m.open(5);
    expect(m.state).toBe('opening');
    expect(m.openDrawer).toBe(5);
    expect(m.canPick(4)).toBe(false);
    await runUntil(m, opening);
    expect(m.state).toBe('open');
    expect(m.tick(0).outs[5]).toBe(1);
    expect(m.tick(0).dim).toBe(1);
    const closing = m.close();
    expect(m.state).toBe('closing');
    expect(m.openDrawer).toBe(5); // the list sinks into the drawer it came from
    await runUntil(m, closing);
    expect(m.state).toBe('waiting');
    expect(m.openDrawer).toBeNull();
    expect(m.tick(0).outs.every((o) => o === 0)).toBe(true);
  });

  it('never opens a blank drawer, nor a second one while one is open', async () => {
    const m = waitingMotion(7);
    await m.open(6); // blank with seven types
    expect(m.state).toBe('waiting');
    expect(m.pending).toBe(0);
    await runUntil(m, m.open(0));
    await m.open(1);
    expect(m.openDrawer).toBe(0);
  });

  it('waits a Back pressed while a drawer moves, then runs it once', async () => {
    const m = waitingMotion();
    let backs = 0;
    const q = new BackQueue(() => false, () => { backs++; });
    const move = q.during(() => runUntil(m, m.open(2)));
    q.press(); q.press(); q.press();
    expect(q.waiting).toBe(true);
    await move;
    q.flush();
    expect(backs).toBe(1);
    q.flush();
    expect(backs).toBe(1);
  });
});

// ------------------------------------------------------------------ sliding

describe('the drawers sliding', () => {
  it('slide out part way while hovered and back when left, never past all the way', () => {
    const m = waitingMotion();
    m.setHovered(4);
    const out = runFor(m, 1.5);
    const peak = Math.max(...out.map((f) => f.outs[4]));
    expect(peak).toBeCloseTo(def.slide.hover, 2);
    expect(out.every((f) => f.outs.every((o) => o >= 0 && o <= 1))).toBe(true);
    expect(out.at(-1)!.outs.filter((o, i) => i !== 4 && o > 0)).toEqual([]);
    m.setHovered(null);
    expect(runFor(m, 1.5).at(-1)!.outs[4]).toBe(0);
  });

  it('keeps the front and the open top joined at every step, the front growing and dropping', () => {
    for (let a = 0; a <= 1.0001; a += 0.05) {
      const s = drawerShape(places[4], a, def.slide);
      if (s.inside) {
        expect(s.inside[1]).toBe(places[4][1]); // from the place's top edge
        expect(s.inside[1] + s.inside[3]).toBeCloseTo(s.front[1], 6); // down to the front's top
        expect(s.inside[2]).toBeCloseTo(s.front[2], 6);
      } else expect(a).toBeLessThan(0.2);
      expect(s.front[1] + s.front[3]).toBeCloseTo(places[4][1] + places[4][3] + def.slide.drop * a, 6);
    }
    expect(drawerShape(places[4], 0, def.slide).front).toEqual(places[4]);
  });

  it('runs on real time, and never jumps after a pause', () => {
    const m = waitingMotion();
    m.setHovered(0);
    const f = m.tick(5); // a five-second gap counts as one short step
    expect(f.outs[0]).toBeLessThan(0.4);
  });

  it('moves nothing while away, and nothing in an empty cabinet', () => {
    const away = new CabinetMotion(def, 9, allUsed(7));
    away.setHovered(0);
    expect(runFor(away, 1).every((f) => f.outs.every((o) => o === 0))).toBe(true);
    const empty = new CabinetMotion(def, 9, new Set());
    empty.active = true;
    empty.setHovered(1);
    expect(empty.hovering).toBeNull();
    expect(runFor(empty, 1).every((f) => f.outs.every((o) => o === 0))).toBe(true);
  });

  it('draws the furthest-out drawer on top', () => {
    expect(drawOrder([0, 0.5, 0, 0.1]).at(-1)).toBe(1);
    expect(drawOrder([0, 0, 0])).toEqual([0, 1, 2]);
  });
});

// ------------------------------------------------------------------ picking

describe('picking a drawer', () => {
  const used = (n = 7) => { const s = allUsed(n); return (i: number) => s.has(i); };

  it('holds the hover under a still pointer near every edge of every drawer, for three seconds', () => {
    for (const d of [0, 1, 2, 3, 4, 5, 7]) {
      const [x, y, w, h] = places[d];
      for (const [px, py] of [[x + 1, y + 1], [x + w - 1, y + h - 1], [x + w / 2, y + h - 1], [x + w / 2, y + 1], [x + 1, y + h / 2]]) {
        const m = waitingMotion();
        const seen = new Set<number | null>();
        for (let t = 0; t < 3; t += 1 / 60) {
          const f = m.tick(1 / 60);
          const i = pickDrawer(px, py, places, f.outs, used(), m.hovering, def.slide);
          m.setHovered(i);
          seen.add(m.hovering);
        }
        expect([...seen], `${d} at ${px},${py}`).toEqual([d]);
      }
    }
  });

  it('picks nothing on the rails between drawers', () => {
    const m = waitingMotion();
    const f = m.tick(0);
    const railX = (places[0][0] + places[0][2] + places[1][0]) / 2;
    expect(pickDrawer(railX, centre(places[0])[1], places, f.outs, used(), null, def.slide)).toBeNull();
    const railY = (places[1][1] + places[1][3] + places[4][1]) / 2;
    expect(pickDrawer(centre(places[1])[0], railY, places, f.outs, used(), null, def.slide)).toBeNull();
  });

  it('gives the part of an out drawer that hangs over the one below to the drawer out, as it is seen', () => {
    const m = waitingMotion();
    m.setHovered(1);
    let f = m.tick(0);
    for (let t = 0; t < 1.5; t += 1 / 60) f = m.tick(1 / 60);
    const front = drawerShape(places[1], f.outs[1], def.slide).front;
    const below = places[4];
    const [px, py] = [centre(below)[0], front[1] + front[3] - 2]; // on drawer 1's front, inside drawer 4's place
    expect(py).toBeGreaterThan(below[1]);
    // Hovered or not (sliding back), the drawer drawn there is the one picked.
    expect(pickDrawer(px, py, places, f.outs, used(), 1, def.slide)).toBe(1);
    expect(pickDrawer(px, py, places, f.outs, used(), null, def.slide)).toBe(1);
    // Once it is back in, the place below is drawer 4's again.
    expect(pickDrawer(px, py, places, new Array(9).fill(0), used(), null, def.slide)).toBe(4);
  });

  it('clicks the drawer seen on top while one slides back and the keys choose the one below (review)', () => {
    // Foods hovered until out, then the down arrow chooses Plants: Foods slides back over it.
    const m = waitingMotion();
    m.setHovered(1);
    runFor(m, 1.5);
    m.setHovered(stepDrawer(1, 'down', cabinetSlots(7, 3, 9), 3));
    expect(m.hovering).toBe(4);
    const f = m.tick(1 / 60);
    expect(f.outs[1]).toBeGreaterThan(0.4); // still well out
    expect(f.outs[4]).toBeLessThan(0.1); // only starting out
    expect(drawOrder(f.outs).at(-1)).toBe(1); // Foods is drawn on top
    const front = drawerShape(places[1], f.outs[1], def.slide).front;
    const [px, py] = [centre(places[4])[0], front[1] + front[3] - 2]; // Foods' front, over Plants' place
    expect(py).toBeGreaterThan(places[4][1]);
    expect(pickDrawer(px, py, places, f.outs, used(), m.hovering, def.slide)).toBe(4); // the hover stays put
    expect(clickDrawer(px, py, places, f.outs, used(), def.slide)).toBe(1); // the click takes what is seen
    // Below Foods' front, the click is Plants'.
    expect(clickDrawer(px, front[1] + front[3] + 4, places, f.outs, used(), def.slide)).toBe(4);
    // Once Foods is back in, its old overhang is Plants' again.
    runFor(m, 1.5);
    const g = m.tick(1 / 60);
    expect(clickDrawer(px, py, places, g.outs, used(), def.slide)).toBe(4);
  });

  it('follows a pointer swept quickly across a row and down a column, one drawer at a time', () => {
    const m = waitingMotion();
    const path: (number | null)[] = [];
    const sweep = (from: [number, number], to: [number, number], ms: number) => {
      for (let t = 0; t <= ms; t += 16) {
        const k = t / ms;
        const f = m.tick(0.016);
        m.setHovered(pickDrawer(from[0] + (to[0] - from[0]) * k, from[1] + (to[1] - from[1]) * k, places, f.outs, used(), m.hovering, def.slide));
        if (path.at(-1) !== m.hovering) path.push(m.hovering);
        // One drawer out at a time beyond a little: the one left slides back as the next comes.
        expect(f.outs.filter((o) => o > def.slide.hover * 0.98).length).toBeLessThanOrEqual(1);
      }
    };
    sweep([places[3][0] + 5, centre(places[3])[1]], [places[5][0] + places[5][2] - 5, centre(places[5])[1]], 300);
    expect(path.filter((p) => p !== null)).toEqual([3, 4, 5]);
    path.length = 0;
    sweep([centre(places[1])[0], places[1][1] + 5], [centre(places[7])[0], places[7][1] + places[7][3] - 5], 300);
    const seen = path.filter((p) => p !== null);
    expect(seen[0]).toBe(1);
    expect(seen.at(-1)).toBe(7);
    expect(seen.every((p, i) => i === 0 || p !== seen[i - 1])).toBe(true); // no flicker back and forth
    expect(new Set(seen)).toEqual(new Set([1, 4, 7]));
  });

  it('never picks a blank drawer', () => {
    const f = waitingMotion().tick(0);
    for (const d of [6, 8]) expect(pickDrawer(...centre(places[d]), places, f.outs, used(7), null, def.slide)).toBeNull();
  });

  it('moves between the used drawers with the arrow keys', () => {
    const usedList = cabinetSlots(7, 3, 9);
    expect(stepDrawer(null, 'right', usedList, 3)).toBe(0);
    expect(stepDrawer(0, 'right', usedList, 3)).toBe(1);
    expect(stepDrawer(0, 'left', usedList, 3)).toBe(0);
    expect(stepDrawer(3, 'down', usedList, 3)).toBe(7); // to Roots, the only one below
    expect(stepDrawer(7, 'up', usedList, 3)).toBe(4);
    expect(stepDrawer(7, 'down', usedList, 3)).toBe(7);
    expect(stepDrawer(1, 'up', usedList, 3)).toBe(1);
    expect(stepDrawer(null, 'down', [], 3)).toBeNull();
  });
});

// ------------------------------------------------------------------ leaving

describe('leaving the cabinet', () => {
  it('leaves nothing running, however often it is entered and left, even mid-move', async () => {
    const m = new CabinetMotion(def, 9, allUsed(7));
    for (let i = 0; i < 20; i++) {
      m.reset();
      m.active = true;
      m.setHovered(i % 7);
      runFor(m, 0.3);
      const d = cabinetSlots(7, 3, 9)[i % 7];
      const moving = i % 3 === 0 ? m.open(d) : i % 3 === 1 ? (async () => { await runUntil(m, m.open(d)); await m.close(); })() : null;
      runFor(m, 0.1);
      m.reset();
      if (moving) await moving;
      expect(m.pending).toBe(0);
      expect(m.state).toBe('waiting');
      expect(m.hovering).toBeNull();
      expect(m.openDrawer).toBeNull();
      expect(m.active).toBe(false);
      const f = m.tick(1 / 60);
      expect(f.outs.every((o) => o === 0)).toBe(true);
      expect(f.dim).toBe(0);
    }
  });
});

// ------------------------------------------------------------------ every page reachable

describe('every page reachable', () => {
  /** What the cabinet shows for a database: the sections with drawers, and every page the lists can show. */
  const reach = (g: Grimoire) => {
    const sections = g.sections('materials', 'Materials');
    const own = drawerSections(sections);
    const drawers = cabinetSlots(own.length, 3, 9).map((_, i) => own[i]);
    // Any drawer's list shows its own section, and its "all" view (when there are two or more) every section.
    const listed = new Set(drawers.length ? (sections.length > 1 ? sections : drawers).flatMap((s) => s.entries.map((e) => e.id)) : []);
    return { sections, drawers, listed, all: g.entries('materials').map((e) => e.id) };
  };

  it('no materials: nine blank drawers and nothing to open', () => {
    const r = reach(new Grimoire({ manifest: { title: 'T', defaultTheme: 'celestial' }, database: { database_version: 6, groups: {}, materials: {} }, theme: 'celestial' }));
    expect(r.sections).toEqual([]);
    expect(r.drawers).toEqual([]);
  });

  it('materials but no README, or a README with no groups: one drawer, in the middle, opening them all', () => {
    for (const g of [new Grimoire(data(null, [['gold', 'Gold'], ['tin', 'Tin']])), new Grimoire(data([[null, [['gold', 'Gold'], ['tin', 'Tin']]]]))]) {
      const r = reach(g);
      expect(r.drawers).toHaveLength(1);
      expect(r.drawers[0].name).toBe('Materials');
      expect(cabinetSlots(r.drawers.length, 3, 9)).toEqual([1]);
      expect([...r.listed].sort()).toEqual([...r.all].sort());
    }
  });

  it('one to nine groups: a drawer each; eleven groups: the first nine, the rest in every "all" view', () => {
    const eleven: Group[] = Array.from({ length: 11 }, (_, i) => [`Type ${i + 1}`, [[`m${i}`, `Material ${i + 1}`]]]);
    const r = reach(new Grimoire(data(eleven)));
    expect(r.drawers.map((s) => s.name)).toEqual(eleven.slice(0, 9).map(([n]) => n));
    expect([...r.listed].sort()).toEqual([...r.all].sort());
    expect(r.listed.has('materials/m10')).toBe(true);
  });

  it('groups plus pages the README misses: the groups get drawers, the missed pages are in "all"', () => {
    const r = reach(new Grimoire(data(GROUPS, [['natron', 'Natron']])));
    expect(r.drawers.map((s) => s.name)).toEqual(['Metals', 'Resins', 'Roots']);
    expect(r.sections.at(-1)!.name).toBeNull(); // no drawer of its own
    expect(r.listed.has('materials/natron')).toBe(true);
    expect([...r.listed].sort()).toEqual([...r.all].sort());
  });

  it('shows the missed pages under no heading in the "all" view, after the groups', async () => {
    const { reader, sections } = materialReader(new Grimoire(data(GROUPS, [['natron', 'Natron']])));
    await reader.openList(sections[0]);
    (document.querySelector('.sheet .toggle') as HTMLButtonElement).click();
    expect(cells().map((c) => c.dataset.id).at(-1)).toBe('materials/natron');
    expect([...document.querySelectorAll('.sheet .list h3')].map((h) => h.textContent)).toEqual(['Metals', 'Resins', 'Roots', '']);
  });
});

// ------------------------------------------------------------------ Back through the "all" view

describe('Back through the "all" view', () => {
  it('Resins → all → scrolled → Gold → Back: the all list again, where it was; the cabinet still knows Resins', async () => {
    const { reader, sections, nav } = materialReader();
    const resins = sections.find((s) => s.name === 'Resins')!;
    await nav.go('list', () => reader.openList(resins), () => reader.closeList());
    (document.querySelector('.sheet .toggle') as HTMLButtonElement).click();
    expect(document.querySelector('.sheet h2')!.textContent).toBe('All of Materials');
    listEl().scrollTop = 120;
    const top = listEl().scrollTop;
    expect(top).toBe(120);
    reader.pick('materials/gold');
    await wait(1000);
    expect(reader.open).toBe('materials/gold');
    expect([...document.querySelector('.path')!.children].map((c) => c.textContent)).toEqual(['Materials', '›', 'Metals', '›', 'Gold']);
    listEl().scrollTop = 0; // the side panel scrolls to keep Gold in view
    await nav.back();
    expect(reader.open).toBeNull();
    expect(document.querySelector('.sheet h2')!.textContent).toBe('All of Materials');
    expect(listEl().scrollTop).toBe(top);
    // The cabinet's open drawer is its own: Back from here closes the card into it.
    const m = waitingMotion(3);
    await runUntil(m, m.open(cabinetSlots(3, 3, 9)[1]));
    expect(m.openDrawer).toBe(1);
  });
});

// ------------------------------------------------------------------ the garnet look

describe('the garnet look', () => {
  const look = theme.looks!.garnet;

  it('is a deep garnet page with the lapis look’s cream ink and gold, its pieces present', () => {
    expect(look.colors!['page-color']).toBe('#2a0b14');
    const lapisColors = theme.looks!.lapis.colors!;
    for (const k of ['ink', 'ink-soft', 'ink-strong', 'gold', 'link']) expect(look.colors![k], k).toBe(lapisColors[k]);
    for (const f of [look.paper!, look.fill!]) expect(existsSync(resolve(themeDir, f)), f).toBe(true);
    expect(webpSize(resolve(themeDir, look.paper!))).toEqual(webpSize(resolve(themeDir, theme.looks!.lapis.paper!)));
  });

  it('reads well: every text color passes WCAG AA on the page', () => {
    const page = look.colors!['page-color'];
    for (const k of ['ink', 'ink-soft', 'link', 'link-strong', 'ink-strong', 'ink-orig', 'gold', 'gold-bright', 'ink-deep']) {
      expect(contrast(look.colors![k], page), k).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrast(look.colors!.ink, page)).toBeGreaterThanOrEqual(7);
  });

  it('dresses the Materials reader only, never the document', async () => {
    const { reader, sections } = materialReader();
    await reader.openList(sections[0]);
    expect(readerEl().style.getPropertyValue('--page-color')).toBe('#2a0b14');
    expect(readerEl().style.getPropertyValue('--look-paper')).toContain('garnet-frame.webp');
    expect(document.documentElement.style.getPropertyValue('--page-color')).toBe('');
  });

  it('is read once for each category: garnet for Materials, beside lapis and emerald', async () => {
    const read = async (id: string) => (id === 'materials' ? def : id === 'symbols' ? symbolsDef : id === 'entities' ? entitiesDef : null);
    const styles = await categoryStyles(home.objects, read, theme, BASE, HREF);
    expect([...styles.keys()].sort()).toEqual(['entities', 'materials', 'symbols']);
    expect(styles.get('materials')).toEqual(garnet);
  });
});

// ------------------------------------------------------------------ links

describe('links into and out of Materials', () => {
  it('Material → Entity: the lapis look comes, and Back brings the garnet one again', async () => {
    const { reader, sections, nav } = materialReader();
    await nav.go('list', () => reader.openList(sections.find((s) => s.name === 'Resins')!), () => reader.closeList());
    reader.pick('materials/storax');
    await wait(800);
    reader.pick('entities/hermes');
    await wait(600);
    expect(reader.open).toBe('entities/hermes');
    expect(readerEl().style.getPropertyValue('--page-color')).toBe('#16224a');
    await nav.back();
    expect(reader.open).toBe('materials/storax');
    expect(readerEl().style.getPropertyValue('--page-color')).toBe('#2a0b14');
    expect(cells().find((c) => c.classList.contains('current'))?.dataset.id).toBe('materials/storax');
  });

  it('Symbol → Material → Material: garnet with the material’s own type, and Back to the symbol', async () => {
    const { reader, sections, nav } = materialReader(new Grimoire(data()), 'symbols', symbols);
    await reader.openDirect(sections[0], 'symbols/lyre');
    expect(readerEl().style.getPropertyValue('--page-color')).toBe('#0b2a1b');
    reader.pick('materials/tin');
    await wait(600);
    expect(reader.open).toBe('materials/tin');
    expect(readerEl().style.getPropertyValue('--page-color')).toBe('#2a0b14');
    expect(cells().map((c) => c.dataset.id)).toEqual(['materials/gold', 'materials/silver', 'materials/tin']); // Metals
    reader.pick('materials/gold'); // within Metals: the page turns in place
    await wait(600);
    expect(reader.open).toBe('materials/gold');
    await nav.back();
    expect(reader.open).toBe('symbols/lyre');
    expect(readerEl().style.getPropertyValue('--page-color')).toBe('#0b2a1b');
  });

  it('opens a material straight from a link with its type’s list', async () => {
    const { reader, sections } = materialReader();
    await reader.openDirect(sections[0], 'materials/orris');
    expect(cells().map((c) => c.dataset.id)).toEqual(['materials/orris']);
    expect(document.querySelector('.sheet h2')!.textContent).toBe('Roots');
  });
});

// ------------------------------------------------------------------ the list rising from a drawer

describe('the list rising from a drawer', () => {
  it('rises from the point given and sinks back to it; without one it unrolls in the middle', () => {
    const { reader } = materialReader();
    reader.riseFrom({ x: window.innerWidth / 2 + 200, y: window.innerHeight / 2 - 50 });
    expect(readerEl().classList.contains('from-point')).toBe(true);
    expect(readerEl().style.getPropertyValue('--from-dx')).toBe('200px');
    expect(readerEl().style.getPropertyValue('--from-dy')).toBe('-50px');
    reader.riseFrom(null);
    expect(readerEl().classList.contains('from-point')).toBe(false);
  });
});

// ------------------------------------------------------------------ the Materials page

const headings = (root: HTMLElement) => [...root.querySelectorAll('section > h2')].map((h) => h.textContent);

describe('the Materials page', () => {
  it('is the Materials layout, found by id', () => {
    expect(layoutOf('materials/storax')).toBe(materials);
  });

  it('shows the name and the short facts, then each section the page has', () => {
    const e = material('storax', 'Storax', {
      sections: ['Correspondences', 'Offered to', 'Used in', 'Key sources'],
      also_called: [{ name: 'Styrax', qualifier: 'Latin' }],
      uses: [{ name: 'offerings' }, { name: 'fumigation' }],
      correspondences: { astrology: [{ name: 'Jupiter' }] },
      used_in: [{ name: 'Hymn to Zeus', ref: 'rituals/hymn-to-zeus', kind: 'ritual' }],
    }) as unknown as Entry;
    const page = buildPage(ctx(), e, materials);
    expect(page.querySelector('h1')!.textContent).toBe('Storax');
    expect([...page.querySelectorAll('.facts .row')].map((r) => r.textContent)).toEqual(['Also calledStyrax (Latin)', 'Fromsomewhere', 'Typeresin', 'Usesofferings · fumigation']);
    expect(headings(page)).toEqual(['Correspondences', 'Offered to', 'Used in', 'Key sources']);
    expect(page.querySelector('section[data-anchor="offered-to"] dd')!.textContent).toBe('burned for him');
    expect(page.querySelector('section[data-anchor="used-in"] a.ref')!.textContent).toBe('Hymn to Zeus');
  });

  it('leaves out a section with nothing in it', () => {
    const page = buildPage(ctx(), material('x', 'X', { sections: ['Correspondences', 'Offered to', 'Used in'], correspondences: {}, offered_to: [], used_in: [] }) as unknown as Entry, materials);
    expect(headings(page)).toEqual([]);
    expect(page.textContent).not.toMatch(/\bNone\b|undefined/);
  });
});

describe('every material in the sample grimoire', () => {
  const file = SAMPLE_DB;
  let grimoire: Grimoire | null = null;
  const database = JSON.parse(readFileSync(file, 'utf8'));
  grimoire = new Grimoire({ manifest: { title: 'T', defaultTheme: 'celestial' }, database: { groups: {}, ...database }, theme: 'celestial' });
  const all = grimoire?.entries('materials') ?? [];

  it('has the sample pages to check (none of these tests pass on an empty list)', () => {
    expect(all.map((e) => e.id).sort()).toEqual(['materials/frankincense', 'materials/gold', 'materials/storax']);
  });

  it('builds every material page with no unsupported part, empty section or "None"', () => {
    for (const entry of all) {
      const page = buildPage(ctx(), entry, materials);
      expect(page.querySelector('.unsupported'), entry.id).toBeNull();
      for (const sec of page.querySelectorAll('section')) expect(sec.children.length, `${entry.id} ${sec.querySelector('h2')?.textContent}`).toBeGreaterThan(1);
      expect(page.textContent, entry.id).not.toMatch(/\bNone\b|undefined|\[object Object\]/);
    }
  });

  it('draws every field any material fills in, so a field the layout forgot would fail here', () => {
    const drawn = new Set(['id', 'path', 'title', 'image', 'sections', 'body', ...materials.facts.map(([, f]) => f), ...Object.values(materials.sections).map((p) => p.field)]);
    const filled = new Set(all.flatMap((e) => Object.entries(e).filter(([, v]) => v !== null && v !== '' && !(Array.isArray(v) && !v.length)).map(([k]) => k)));
    expect([...filled].filter((k) => !drawn.has(k))).toEqual([]);
  });

  // All seven types, and Roots in the bottom middle, are covered on made-up data above.
  it('has the README’s types, each a drawer, every material in one', () => {
    const sections: IndexSection[] = grimoire!.sections('materials', 'Materials');
    expect(sections.map((s) => s.name)).toEqual(['Metals', 'Resins']);
    expect(sections.map((s) => s.entries.map((e) => e.id))).toEqual([['materials/gold'], ['materials/frankincense', 'materials/storax']]);
    expect(sections.reduce((n, s) => n + s.entries.length, 0)).toBe(all.length);
    expect(cabinetSlots(sections.length, 3, 9)).toHaveLength(2);
    const fit = fitLabels(sections.map((s) => s.name!), [def.card[2], def.card[3]], def.label, cinzel);
    expect([...fit.texts.values()].every((t) => t.lines.length === 1 && !t.shortened)).toBe(true);
  });
});

// ------------------------------------------------------------------ empty, and other themes

describe('an empty Materials category (the template)', () => {
  it('has nothing to list, and its cabinet never slides or opens a drawer', async () => {
    const empty = new Grimoire({ manifest: { title: 'T', defaultTheme: 'celestial' }, database: { database_version: 6, groups: {}, materials: {} }, theme: 'celestial' });
    expect(empty.sections('materials', 'Materials')).toEqual([]);
    const m = new CabinetMotion(def, 9, new Set(cabinetSlots(0, 3, 9)));
    m.active = true;
    for (let i = 0; i < 9; i++) { expect(m.canPick(i)).toBe(false); await m.open(i); }
    expect(m.state).toBe('waiting');
    expect(m.pending).toBe(0);
  });
});

describe('a theme with none of the new settings', () => {
  it('keeps the parchment for a look it doesn’t have, and every other index as it was', () => {
    expect(styleOf({ look: 'garnet' }, {}, BASE, HREF)).toBe(PLAIN);
    for (const id of ['alchemy', 'rituals', 'spells', 'texts', 'divination']) {
      expect(styleOf(json<Record<string, unknown>>(`indexes/${id}/index.json`), theme, BASE, HREF), id).toBe(PLAIN);
    }
    expect(styleOf(entitiesDef, theme, BASE, HREF)).toEqual(lapis);
    expect(styleOf(symbolsDef, theme, BASE, HREF)).toEqual(emerald);
  });
});
