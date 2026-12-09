// @vitest-environment happy-dom
// The Symbols scene: the chest's art and settings, its four states and what a click or a Back
// does in each (a Back during a move waits for it, once), its hops (uneven, sooner while
// hovered, never off the screen) and burst (the pictures swap at the peak, the chest's feet
// still), nothing left running after leaving it however often it is entered, the picture list
// (one, odd, sixty, missing pictures, long names), the emerald look (on its own reader only,
// coming and going with links both ways), the Symbols page layout over every symbol in the
// sample grimoire, an empty Symbols category, and a theme without the chest or the look.
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SAMPLE_DB } from './sample';
import { BackQueue, burstLevel, chestInput, chestTap, shownMask, ChestMotion, chestPlacement, idleGap, idlePose, seamGlow, type ChestState } from '../src/engine/chest';
import { Grimoire, type Entry, type GrimoireData } from '../src/engine/grimoire';
import { layoutOf } from '../src/engine/layouts';
import { entities } from '../src/engine/layouts/entities';
import type { Layout } from '../src/engine/layouts/layout';
import { symbols } from '../src/engine/layouts/symbols';
import { Navigation } from '../src/engine/navigation';
import { placeOf } from '../src/engine/place';
import { Reader } from '../src/engine/reader/frame';
import { buildPage } from '../src/engine/reader/page';
import { EMBLEM, type PageContext } from '../src/engine/reader/parts';
import { categoryStyles, PLAIN, styleOf, type ReaderStyle } from '../src/engine/reader/style';
import type { CardBoxDef, ChestDef, SceneDef, ThemeDef } from '../src/engine/types';

const themeDir = resolve(__dirname, '../themes/celestial');
const json = <T>(file: string): T => JSON.parse(readFileSync(resolve(themeDir, file), 'utf8')) as T;
const theme = json<ThemeDef>('theme.json');
const home = json<SceneDef>('scenes/home/scene.json');
const chestDir = resolve(themeDir, 'indexes/symbols');
const def = json<ChestDef>('indexes/symbols/index.json');
const entitiesDef = json<CardBoxDef>('indexes/entities/index.json');
const HREF = 'file:///app/index.html';
const BASE = './themes/celestial/';
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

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

/** A random source that repeats the same numbers, so the hops are the same on every run. */
function seeded(seed = 7): () => number {
  let s = seed;
  return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
}

/** Runs the motion on for `seconds` in steps of `dt`, collecting every frame. */
function runFor(m: ChestMotion, seconds: number, dt = 1 / 60) {
  const frames = [];
  for (let t = 0; t < seconds; t += dt) frames.push(m.tick(dt));
  return frames;
}

/** Runs the motion until a promise has settled (or `limit` seconds pass), collecting frames. */
async function runUntil(m: ChestMotion, p: Promise<unknown>, limit = 10, dt = 1 / 60) {
  let done = false;
  void p.then(() => { done = true; });
  const frames = [];
  for (let t = 0; t < limit && !done; t += dt) {
    frames.push({ frame: m.tick(dt), state: m.state });
    await Promise.resolve();
  }
  await p;
  return frames;
}

// ------------------------------------------------------------------ the grimoire for the reader

const symbol = (slug: string, title: string, extra: Record<string, unknown> = {}) => ({
  id: `symbols/${slug}`, title, image: { src: `symbols/pages/images/${slug}.png` },
  sections: ['Appears in', 'Key sources'], traditions: [{ name: 'Greek' }], type: 'object', meaning: [{ name: 'light' }],
  appears_in: [{ name: 'Hermes', ref: 'entities/hermes', description: 'carries it' }], key_sources: [{ text: 'Hesiod' }], ...extra,
});
const item = (slug: string, title: string, pic: string | null = `symbols/pages/images/${slug}-readme.png`) => ({
  id: `symbols/${slug}`, category: 'symbols', image: pic ? { src: pic } : null, text: [`**[${title}](grimoire:symbols/${slug})**`],
});
const LONG = 'Golden Bough of the Sibyl Gathered at the Lake of Avernus';

/** A small Symbols and Entities in the shape the compiler writes (database 6), linking both ways. */
function data(count?: number): GrimoireData {
  const many = count === undefined ? null : Array.from({ length: count }, (_, i) => [`s${i}`, `Symbol ${i + 1}`] as const);
  const list = many ?? [['torch', 'Torch'], ['lyre', 'Lyre'], ['key', 'Key'], ['bough', LONG], ['cup', 'Cup']] as const;
  const syms: Record<string, unknown> = {};
  for (const [slug, title] of list) syms[slug] = symbol(slug, title, slug === 'cup' ? { image: null } : {});
  return {
    manifest: { title: 'T', defaultTheme: 'celestial' },
    database: {
      database_version: 6,
      groups: {},
      symbols: syms,
      entities: {
        hermes: {
          id: 'entities/hermes', title: 'Hermes', sections: ['Correspondences'], traditions: [{ name: 'Greek' }],
          correspondences: { symbols: [{ name: 'Lyre', ref: 'symbols/lyre' }] }, key_sources: [{ text: 'HH 4' }],
        },
      },
      readmes: {
        // README order, not the database's: Lyre before Torch. One grid, no headings.
        symbols: { title: 'Symbols', index: 'grid', contents: [{ name: null, entries: many ? many.map(([s, t]) => item(s, t)) : [item('lyre', 'Lyre'), item('torch', 'Torch'), item('key', 'Key', null), item('bough', LONG), item('cup', 'Cup', null)] }] },
        entities: { title: 'Entities', index: 'grid', contents: [{ name: 'Greek', entries: [{ id: 'entities/hermes', category: 'entities', image: null, text: ['**[Hermes](grimoire:entities/hermes)**'] }] }] },
      },
    },
    theme: 'celestial',
  } as unknown as GrimoireData;
}

const emerald: ReaderStyle = styleOf(def, theme, BASE, HREF);
const lapis: ReaderStyle = styleOf(entitiesDef, theme, BASE, HREF);
const ctx = (over: Partial<PageContext> = {}): PageContext => ({
  doc: document, canOpen: () => true, open: () => {}, scrollTo: () => {}, imageUrl: (src) => 'grim://grimoire/' + src, zoom: () => {}, ...over,
});
const LABELS: Record<string, string> = { symbols: 'Symbols', entities: 'Entities' };

/** A reader as the chest makes it (main.ts loadChest), with the app's routing for links. */
function symbolReader(g = new Grimoire(data()), style: ReaderStyle | null = emerald, styles: (c: string) => ReaderStyle | undefined = (c) => (c === 'symbols' ? emerald : c === 'entities' ? lapis : undefined)) {
  document.body.replaceChildren();
  const sections = g.sections('symbols', 'Symbols');
  const picks: string[] = [];
  const nav = new Navigation();
  const route = (id: string) => {
    if (reader.holds(id)) return;
    const from = reader.view;
    void nav.go('page', () => reader.turnTo(id), () => reader.restore(from));
  };
  const reader: Reader = new Reader(document.body, g, sections, {
    paper: 'p.png', category: 'Symbols', layout: symbols, play: () => {}, style: style ?? undefined,
    place: (id) => placeOf(g, id, { label: (c) => LABELS[c] ?? null, hasSystems: () => false, style: styles }),
  }, { back: () => {}, pick: (id) => { picks.push(id); route(id); }, path: () => {}, step: () => false });
  return { g, reader, sections, picks, nav };
}
const cells = () => [...document.querySelectorAll<HTMLElement>('.sheet .row.pic')];
const readerEl = () => document.querySelector<HTMLElement>('.reader')!;

// ------------------------------------------------------------------ the chest

describe("the theme's chest", () => {
  it('is a chest in the emerald look, listing pictures two to a row, with both pictures present', () => {
    expect(def.kind).toBe('chest');
    expect(def.look).toBe('emerald');
    expect(def.list).toBe('pictures');
    expect(emerald.columns).toBe(2);
    for (const f of [def.closed, def.open]) expect(existsSync(resolve(chestDir, f)), f).toBe(true);
    expect(def.emptyLabel).toBeTruthy();
    expect(def.fallbackLabel).toBe('Symbols');
  });

  it('opens from the Symbols on the home scene', () => {
    const obj = home.objects.find((o) => o.category === 'symbols')!;
    expect(obj.action).toEqual({ type: 'index', index: 'symbols' });
  });

  it('draws both pictures on one canvas, so the swap keeps the feet, the seam and the mouth where they are', () => {
    const closed = webpSize(resolve(chestDir, def.closed));
    expect(webpSize(resolve(chestDir, def.open))).toEqual(closed);
    const [w, h] = closed;
    const [ax, ay] = def.anchor;
    expect(ax).toBeCloseTo(w / 2, -1); // centred across
    expect(ay).toBeGreaterThan(h * 0.9); // at the feet
    expect(ay).toBeLessThanOrEqual(h);
    const [sl, sy, sr] = def.seam;
    expect(sl).toBeGreaterThanOrEqual(0);
    expect(sr).toBeLessThanOrEqual(w);
    expect(sy).toBeLessThan(ay);
    expect(def.mouth[0]).toBeGreaterThan(sl);
    expect(def.mouth[0]).toBeLessThan(sr);
  });

  it('settles lower and larger once open, and both places fit the screen at common sizes', () => {
    const size: [number, number] = [...webpSize(resolve(chestDir, def.closed))] as [number, number];
    for (const [sw, sh] of [[1920, 1080], [1280, 720], [2560, 1440], [1366, 768], [1600, 1200]]) {
      const a = chestPlacement({ w: sw, h: sh }, size, def.waiting);
      const b = chestPlacement({ w: sw, h: sh }, size, def.settled);
      expect(b.y).toBeGreaterThan(a.y);
      expect(b.scale).toBeGreaterThanOrEqual(a.scale);
      expect(a.x).toBe(sw / 2);
      // The whole chest is on screen: its top (a hop's height above, too) and its sides.
      expect(a.y - (def.anchor[1] + def.idle.hop * 1.35) * a.scale, `${sw}x${sh}`).toBeGreaterThan(0);
      expect(size[0] * a.scale).toBeLessThanOrEqual(sw);
      expect(b.y).toBeLessThanOrEqual(sh);
    }
  });

  it('takes its emerald artwork only from the look: its own paper is the ordinary parchment', () => {
    const alchemy = json<CardBoxDef>('indexes/alchemy/index.json');
    expect(new URL(def.paper, 'file:///t/indexes/symbols/').href).toBe(new URL(alchemy.paper, 'file:///t/indexes/alchemy/').href);
    expect(theme.looks!.emerald.paper).toMatch(/emerald/);
  });
});

// ------------------------------------------------------------------ states

describe('the chest’s states', () => {
  it('answers a click and a Back in each of its four states', () => {
    const table: Record<ChestState, [pick: string, back: string]> = {
      closed: ['open', 'leave'],
      opening: ['ignore', 'queue'],
      open: ['ignore', 'close'],
      closing: ['ignore', 'queue'],
    };
    for (const [state, [pick, back]] of Object.entries(table) as [ChestState, [string, string]][]) {
      expect(chestInput(state, 'pick'), state).toBe(pick);
      expect(chestInput(state, 'back'), state).toBe(back);
    }
  });

  it('goes closed → opening → open → closing → closed, and only a closed, waiting chest with pages can be picked', async () => {
    const m = new ChestMotion(def, 3, seeded());
    expect(m.pickable).toBe(false); // not yet on screen
    m.active = true;
    expect(m.pickable).toBe(true);
    const opening = m.open();
    expect(m.state).toBe('opening');
    expect(m.pickable).toBe(false);
    void m.open(); // a second click while it opens does nothing
    const frames = await runUntil(m, opening);
    expect(new Set(frames.map((f) => f.state))).toEqual(new Set(['opening', 'open']));
    expect(m.state).toBe('open');
    expect(m.pickable).toBe(false);
    const closing = m.close();
    expect(m.state).toBe('closing');
    await runUntil(m, closing);
    expect(m.state).toBe('closed');
    expect(m.pickable).toBe(true);
    expect(m.pending).toBe(0);
  });

  it('does not close a chest that is not open, nor open one that is not closed', async () => {
    const m = new ChestMotion(def, 3, seeded());
    m.active = true;
    await m.close();
    expect(m.state).toBe('closed');
    const p = m.open();
    void m.close(); // while it opens
    expect(m.state).toBe('opening');
    await runUntil(m, p);
    expect(m.state).toBe('open');
  });
});

describe('a click while the chest is on screen', () => {
  it('opens only a chest that can open, and on the room goes back in every case, empty or not', () => {
    // [can open, on the chest] → what happens
    expect(chestTap(true, true)).toBe('open'); // a waiting chest with pages
    expect(chestTap(true, false)).toBe('room'); // the room beside it
    expect(chestTap(false, true)).toBe('ignore'); // an empty chest, or one opening or closing
    expect(chestTap(false, false)).toBe('room'); // the room beside an empty or moving chest
  });

  it('tests a click against the picture showing, so the open chest’s raised lid is the chest, not the room', async () => {
    const masks = { closed: 'closed picture', open: 'open picture' };
    const m = new ChestMotion(def, 3, seeded());
    m.active = true;
    const seen = new Set<string>();
    const frames = await runUntil(m, m.open(), 10, 1 / 240);
    for (const { frame } of frames) seen.add(shownMask(frame.shown, masks));
    expect([...seen]).toEqual(['closed picture', 'open picture']);
    expect(shownMask(m.tick(0).shown, masks)).toBe('open picture'); // open, and while it closes until the swap
  });

  it('can never open an empty chest, which still answers the room', () => {
    const m = new ChestMotion(def, 0, seeded());
    m.active = true;
    expect(chestTap(m.pickable, true)).toBe('ignore');
    expect(chestTap(m.pickable, false)).toBe('room');
  });

  it('answers the room while it opens and closes, so a room click waits like Back', async () => {
    const m = new ChestMotion(def, 3, seeded());
    m.active = true;
    const p = m.open();
    expect(m.state).toBe('opening');
    expect(chestTap(m.pickable, false)).toBe('room');
    expect(chestTap(m.pickable, true)).toBe('ignore');
    await runUntil(m, p);
    const q = m.close();
    expect(chestTap(m.pickable, false)).toBe('room');
    await runUntil(m, q);
  });

  it('closes the reader around a page one step at a time: the page, then the list and chest', async () => {
    const nav = new Navigation();
    const log: string[] = [];
    const step = (name: string) => nav.go(name, async () => { log.push(`${name} in`); }, async () => { await wait(5); log.push(`${name} out`); });
    await step('index');
    await step('list');
    await step('page');
    await step('page'); // a link followed from the page
    log.length = 0;
    await nav.backTo(nav.depthOf('index') + 1); // the reader's room, as main.ts loadChest does
    expect(log).toEqual(['page out', 'page out', 'list out']);
    expect(nav.here).toBe('index');
  });
});

describe('a Back while the chest moves', () => {
  it('waits for the move, then runs once, however often it was pressed', async () => {
    let busy = true, backs = 0;
    const q = new BackQueue(() => busy, () => { backs++; });
    let finish!: () => void;
    const move = q.during(() => new Promise<void>((r) => { finish = r; }));
    q.press(); q.press(); q.press();
    expect(q.waiting).toBe(true);
    q.flush(); // still moving: nothing yet
    expect(backs).toBe(0);
    finish();
    await move;
    busy = false;
    q.flush();
    expect(backs).toBe(1);
    q.flush();
    expect(backs).toBe(1);
    expect(q.waiting).toBe(false);
  });

  it('is dropped during any other transition, as everywhere else', () => {
    let backs = 0;
    const q = new BackQueue(() => false, () => { backs++; });
    q.press();
    q.flush();
    expect(backs).toBe(0);
    expect(q.waiting).toBe(false);
  });

  it('keeps the move going even when it fails, and lets the next Back through', async () => {
    let backs = 0;
    const q = new BackQueue(() => false, () => { backs++; });
    await expect(q.during(async () => { q.press(); throw new Error('art failed'); })).rejects.toThrow();
    q.flush();
    expect(backs).toBe(1);
  });
});

// ------------------------------------------------------------------ motion

describe('the waiting chest', () => {
  it('hops and rattles at uneven times inside the theme’s range, and sooner while hovered', () => {
    const [a, b] = def.idle.every;
    const gaps = [0, 0.13, 0.5, 0.77, 1].map((r) => idleGap(r, def.idle, false));
    expect(Math.min(...gaps)).toBe(a);
    expect(Math.max(...gaps)).toBe(b);
    expect(new Set(gaps).size).toBe(gaps.length);
    expect(idleGap(0.5, def.idle, true)).toBeCloseTo(idleGap(0.5, def.idle, false) / def.idle.hover);

    const still = new ChestMotion(def, 3, seeded(3));
    still.active = true;
    runFor(still, 60);
    const hovered = new ChestMotion(def, 3, seeded(3));
    hovered.active = true;
    hovered.setHovered(true);
    runFor(hovered, 60);
    expect(still.started).toBeGreaterThanOrEqual(Math.floor(60 / (b + 1)));
    expect(still.started).toBeLessThanOrEqual(Math.ceil(60 / a));
    expect(hovered.started).toBeGreaterThan(still.started * 1.4);
  });

  it('mixes hops and rattles, and never moves further than the theme allows', () => {
    const m = new ChestMotion(def, 3, seeded(11));
    m.active = true;
    m.setHovered(true);
    const frames = runFor(m, 90);
    const lift = Math.max(...frames.map((f) => -f.dy));
    const tilt = Math.max(...frames.map((f) => Math.abs(f.angle)));
    expect(lift).toBeGreaterThan(def.idle.hop * 0.5); // a hop really lifts it
    expect(lift).toBeLessThanOrEqual(def.idle.hop * 1.35 + 1e-9);
    expect(tilt).toBeGreaterThan(0.5);
    expect(tilt).toBeLessThanOrEqual(def.idle.rattle * 1.35 + 1e-9);
    expect(frames.some((f) => f.dy === 0 && f.angle === 0)).toBe(true); // and rests between
    for (const kind of ['hop', 'rattle'] as const) {
      const ms = kind === 'hop' ? def.idle.hopMs : def.idle.rattleMs;
      expect(idlePose(kind, 0, def.idle)).toEqual({ dx: 0, dy: 0, angle: 0 });
      expect(idlePose(kind, ms / 1000, def.idle)).toEqual({ dx: 0, dy: 0, angle: 0 });
    }
  });

  it('only while it waits on screen with pages: not before it rises, nor open, nor empty', () => {
    const away = new ChestMotion(def, 3, seeded());
    runFor(away, 30);
    expect(away.started).toBe(0);
    const empty = new ChestMotion(def, 0, seeded());
    empty.active = true;
    empty.setHovered(true);
    const frames = runFor(empty, 30);
    expect(empty.started).toBe(0);
    expect(empty.hovering).toBe(false);
    expect(frames.every((f) => f.seam === 0 && f.hover === 0 && f.dy === 0)).toBe(true);
  });

  it('breathes light along its seam, brighter while hovered', () => {
    for (let t = 0; t < 4; t += 0.1) {
      expect(seamGlow(t, 0, def.light.period)).toBeGreaterThan(0.3);
      expect(seamGlow(t, 1, def.light.period)).toBeGreaterThan(seamGlow(t, 0, def.light.period));
      expect(seamGlow(t, 1, def.light.period)).toBeLessThanOrEqual(1);
    }
  });

  it('runs on real time at any frame rate, and never jumps after a pause', () => {
    const m = new ChestMotion(def, 3, seeded());
    m.active = true;
    const p = m.open();
    const f = m.tick(30); // a long gap counts as a twentieth of a second
    expect(m.state).toBe('opening');
    expect(f.place).toBe(0);
    void p;
  });
});

describe('the burst', () => {
  it('rises to full at the swap and fades to nothing', () => {
    const s = def.opening.swapAt;
    expect(burstLevel(0, s)).toBe(0);
    expect(burstLevel(s, s)).toBeCloseTo(1);
    expect(burstLevel(1, s)).toBe(0);
    expect(burstLevel(s / 2, s)).toBeLessThan(1);
    expect(burstLevel((1 + s) / 2, s)).toBeLessThan(1);
  });

  it('swaps the closed picture for the open one at its brightest, with the chest’s feet still', async () => {
    const m = new ChestMotion(def, 3, seeded());
    m.active = true;
    const frames = (await runUntil(m, m.open(), 10, 1 / 240)).map((f) => f.frame);
    const swap = frames.findIndex((f) => f.shown === 'open');
    expect(swap).toBeGreaterThan(0);
    const peak = Math.max(...frames.map((f) => f.flash));
    expect(peak).toBeGreaterThan(0.95);
    expect(frames[swap].flash).toBeGreaterThan(0.95); // swapped under the brightest light
    // Around the swap the chest stands still where it waited: no hop, no rock, no move.
    for (const f of frames.slice(swap - 20, swap + 20)) {
      expect(f.dx).toBe(0); expect(f.dy).toBe(0); expect(f.angle).toBe(0); expect(f.place).toBe(0);
    }
    // Then it settles low, and the open glow stays on.
    const last = frames.at(-1)!;
    expect(last.place).toBe(1);
    expect(last.flash).toBe(0);
    expect(last.pulse).toBeGreaterThan(0);
  });

  it('closes under a smaller flash, back in the middle', async () => {
    const m = new ChestMotion(def, 3, seeded());
    m.active = true;
    await runUntil(m, m.open());
    const frames = (await runUntil(m, m.close(), 10, 1 / 240)).map((f) => f.frame);
    const swap = frames.findIndex((f) => f.shown === 'closed');
    expect(frames[swap].place).toBe(0);
    expect(Math.max(...frames.map((f) => f.flash))).toBeLessThanOrEqual(def.closing.flash + 1e-9);
    expect(frames.at(-1)!.flash).toBe(0);
  });
});

describe('leaving the chest', () => {
  it('leaves nothing running, however often it is entered and left, even mid-move', async () => {
    const m = new ChestMotion(def, 3, seeded());
    for (let i = 0; i < 20; i++) {
      m.reset();
      m.active = true;
      m.setHovered(true);
      runFor(m, 1.5);
      const moving = i % 3 === 0 ? m.open() : i % 3 === 1 ? (async () => { await runUntil(m, m.open()); await m.close(); })() : null;
      runFor(m, 0.2);
      m.reset(); // the way out
      if (moving) await moving; // a move cut short still finishes for whatever waits on it
      expect(m.pending).toBe(0);
      expect(m.state).toBe('closed');
      expect(m.hovering).toBe(false);
      expect(m.active).toBe(false);
      const f = m.tick(1 / 60);
      expect([f.dx, f.dy, f.angle, f.place, f.flash, f.hover]).toEqual([0, 0, 0, 0, 0, 0]);
      expect(f.shown).toBe('closed');
    }
    // Away, it stays still.
    const before = m.started;
    runFor(m, 20);
    expect(m.started).toBe(before);
  });
});

// ------------------------------------------------------------------ the picture list

describe('the picture list', () => {
  it('shows every symbol two to a row in the README’s order, with its README picture and name', async () => {
    const { reader, sections } = symbolReader();
    expect(sections).toHaveLength(1);
    expect(sections[0].name).toBe('Symbols');
    await reader.openList(sections[0]);
    const grid = document.querySelector<HTMLElement>('.sheet .list .grid')!;
    expect(grid.style.getPropertyValue('--columns')).toBe('2');
    expect(cells().map((c) => c.title)).toEqual(['Lyre', 'Torch', 'Key', LONG, 'Cup']);
    expect(cells()[0].querySelector('img')!.getAttribute('src')).toBe('grim://grimoire/symbols/pages/images/lyre-readme.png');
    expect(grid.children).toHaveLength(5); // an odd count: the last row half full
  });

  it('falls back to the page’s picture, then to the emblem, and to the emblem when a picture breaks', async () => {
    const { reader, sections } = symbolReader();
    await reader.openList(sections[0]);
    const key = cells().find((c) => c.title === 'Key')!.querySelector('img')!;
    expect(key.getAttribute('src')).toBe('grim://grimoire/symbols/pages/images/key.png');
    key.dispatchEvent(new Event('error'));
    expect(key.getAttribute('src')).toBe(EMBLEM);
    const cup = cells().find((c) => c.title === 'Cup')!.querySelector('img')!;
    expect(cup.getAttribute('src')).toBe(EMBLEM);
  });

  it('shows the pictures whole, with no frame, while Entities keeps its frames', async () => {
    expect(def.frames).toBe(false);
    expect(emerald.bare).toBe(true);
    expect(lapis.bare).toBeUndefined();
    expect(styleOf({ frames: false }, theme, BASE, HREF)).toBe(PLAIN); // only for a picture list
    const { reader, sections } = symbolReader();
    await reader.openList(sections[0]);
    expect(document.querySelector('.sheet .list')!.classList.contains('bare')).toBe(true);
    const { reader: framed, sections: s2 } = symbolReader(new Grimoire(data()), lapis);
    await framed.openList(s2[0]);
    expect(document.querySelector('.sheet .list')!.classList.contains('bare')).toBe(false);
    expect(cells()).toHaveLength(5);
  });

  it('keeps a long name whole in its title', async () => {
    const { reader, sections } = symbolReader();
    await reader.openList(sections[0]);
    const long = cells().find((c) => c.dataset.id === 'symbols/bough')!;
    expect(long.title).toBe(LONG);
    expect(long.querySelector('.name')!.textContent).toBe(LONG);
  });

  it('holds one symbol, or sixty, the same way', async () => {
    for (const n of [1, 60]) {
      const { reader, sections } = symbolReader(new Grimoire(data(n)));
      await reader.openList(sections[0]);
      expect(cells(), String(n)).toHaveLength(n);
      expect(document.querySelectorAll('.sheet .list .grid')).toHaveLength(1);
      expect(cells().at(-1)!.title).toBe(`Symbol ${n}`);
    }
  });

  it('opens a page with the list at the side, the open one marked, and a path without "Symbols" twice', async () => {
    const { reader, sections, picks } = symbolReader();
    await reader.openList(sections[0]);
    cells().find((c) => c.title === 'Lyre')!.click();
    expect(picks).toEqual(['symbols/lyre']);
    await reader.openPage('symbols/lyre');
    expect(cells().filter((c) => c.classList.contains('current')).map((c) => c.title)).toEqual(['Lyre']);
    expect([...document.querySelector('.path')!.children].map((c) => c.textContent)).toEqual(['Symbols', '›', 'Lyre']);
  });
});

// ------------------------------------------------------------------ the emerald look

describe('the emerald look', () => {
  const look = theme.looks!.emerald;

  it('is a deep green page with the lapis look’s cream ink and gold, its pieces present', () => {
    expect(look.colors!['page-color']).toBe('#0b2a1b');
    const lapisColors = theme.looks!.lapis.colors!;
    for (const k of ['ink', 'ink-soft', 'ink-strong', 'gold', 'link']) expect(look.colors![k], k).toBe(lapisColors[k]);
    for (const f of [look.paper!, look.fill!]) expect(existsSync(resolve(themeDir, f)), f).toBe(true);
    const [w, h] = webpSize(resolve(themeDir, look.paper!));
    expect([w, h]).toEqual(webpSize(resolve(themeDir, theme.looks!.lapis.paper!)));
    const [t, r, b, l] = look.paperSlice!;
    expect(l + r).toBeLessThan(w);
    expect(t + b).toBeLessThan(h);
  });

  it('reads well: body text, small text, links, originals and gold all pass WCAG AA on the page', () => {
    const page = look.colors!['page-color'];
    for (const k of ['ink', 'ink-soft', 'link', 'link-strong', 'ink-strong', 'ink-orig', 'gold', 'gold-bright', 'ink-deep']) {
      expect(contrast(look.colors![k], page), k).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrast(look.colors!.ink, page)).toBeGreaterThanOrEqual(7);
  });

  it('dresses the Symbols reader only, never the document', async () => {
    const { reader, sections } = symbolReader();
    await reader.openList(sections[0]);
    expect(readerEl().style.getPropertyValue('--page-color')).toBe('#0b2a1b');
    expect(readerEl().style.getPropertyValue('--look-paper')).toContain('emerald-frame.webp');
    expect(document.documentElement.style.getPropertyValue('--page-color')).toBe('');
  });

  it('is read once for each category before any index opens: lapis for Entities, emerald for Symbols, nothing else', async () => {
    const read = async (id: string) => (id === 'symbols' ? def : id === 'entities' ? entitiesDef : id === 'alchemy' ? json<CardBoxDef>('indexes/alchemy/index.json') : null);
    const styles = await categoryStyles(home.objects, read, theme, BASE, HREF);
    expect([...styles.keys()].sort()).toEqual(['entities', 'symbols']);
    expect(styles.get('symbols')).toEqual(emerald);
    expect(styles.get('entities')).toEqual(lapis);
  });
});

describe('links into and out of Symbols', () => {
  it('Symbol → Entity: the lapis look comes, and Back brings the emerald one again', async () => {
    const { reader, sections, nav } = symbolReader();
    await reader.openList(sections[0]);
    await reader.openPage('symbols/lyre');
    reader.pick('entities/hermes');
    await wait(500);
    expect(reader.open).toBe('entities/hermes');
    expect(readerEl().style.getPropertyValue('--page-color')).toBe('#16224a');
    expect(document.querySelector('.path')!.textContent).toContain('Entities');
    await nav.back();
    expect(reader.open).toBe('symbols/lyre');
    expect(readerEl().style.getPropertyValue('--page-color')).toBe('#0b2a1b');
    expect(cells().find((c) => c.classList.contains('current'))?.title).toBe('Lyre');
  });

  it('Entity → Symbol: the emerald look comes with the Symbols list, and goes again on the way back', async () => {
    document.body.replaceChildren();
    const g = new Grimoire(data());
    const nav = new Navigation();
    const sections = g.sections('entities', 'Entities');
    const style = (c: string) => (c === 'symbols' ? emerald : c === 'entities' ? lapis : undefined);
    const reader: Reader = new Reader(document.body, g, sections, {
      paper: 'p.png', category: 'Entities', layout: entities, play: () => {}, style: lapis,
      place: (id) => placeOf(g, id, { label: (c) => LABELS[c] ?? null, hasSystems: () => false, style }),
    }, {
      back: () => {},
      // As main.ts openEntry: within the list the page turns in place; elsewhere it is a step.
      pick: (id) => {
        if (reader.holds(id)) { void nav.replace('page', () => reader.turnTo(id)); return; }
        const from = reader.view;
        void nav.go('page', () => reader.turnTo(id), () => reader.restore(from));
      },
      path: () => {},
    });
    await reader.openDirect(sections[0], 'entities/hermes');
    expect(readerEl().style.getPropertyValue('--page-color')).toBe('#16224a');
    reader.pick('symbols/lyre');
    await wait(500);
    expect(reader.open).toBe('symbols/lyre');
    expect(readerEl().style.getPropertyValue('--page-color')).toBe('#0b2a1b');
    expect(cells().map((c) => c.title)).toEqual(['Lyre', 'Torch', 'Key', LONG, 'Cup']);
    // Symbol → Symbol stays emerald.
    reader.pick('symbols/torch');
    await wait(500);
    expect(reader.open).toBe('symbols/torch');
    expect(readerEl().style.getPropertyValue('--page-color')).toBe('#0b2a1b');
    await nav.back(); // one step back along the link, past both symbols
    expect(reader.open).toBe('entities/hermes');
    expect(readerEl().style.getPropertyValue('--page-color')).toBe('#16224a');
  });

  it('opens a symbol straight from a link (no list open first) in its own look', async () => {
    const { reader, sections } = symbolReader();
    await reader.openDirect(sections[0], 'symbols/key');
    expect(reader.open).toBe('symbols/key');
    expect(readerEl().style.getPropertyValue('--page-color')).toBe('#0b2a1b');
  });

  it('keeps the parchment and rows in a theme with no chest or look for Symbols', async () => {
    const { reader, sections } = symbolReader(new Grimoire(data()), null, () => undefined);
    await reader.openList(sections[0]);
    expect(readerEl().classList.contains('looked')).toBe(false);
    expect(cells()).toHaveLength(0);
    expect(document.querySelectorAll('.sheet .row')).toHaveLength(5);
    reader.pick('entities/hermes');
    await wait(500);
    expect(readerEl().style.getPropertyValue('--page-color')).toBe('');
  });
});

// ------------------------------------------------------------------ the Symbols page

describe('the Symbols page', () => {
  it('is the Symbols layout, found by id', () => {
    expect(layoutOf('symbols/lyre')).toBe(symbols);
  });

  it('shows the name, traditions and the short facts, then each section the page has', () => {
    const e = symbol('lyre', 'Lyre', {
      sections: ['Correspondences', 'Appears in', 'Key sources'],
      also_called: [{ name: 'Chelys', qualifier: 'Greek' }],
      type: 'instrument',
      meaning: [{ name: 'music' }, { name: 'song' }],
      correspondences: { number: [{ name: '7', note: 'its seven strings' }], astrology: [{ name: 'Lyra' }] },
    }) as unknown as Entry;
    const page = buildPage(ctx({ canOpen: (id) => id === 'entities/hermes' }), e, symbols);
    expect(page.querySelector('h1')!.textContent).toBe('Lyre');
    expect([...page.querySelectorAll('.facts .row')].map((r) => r.textContent)).toEqual(['Also calledChelys (Greek)', 'Typeinstrument', 'Meaningmusic · song']);
    expect(headings(page)).toEqual(['Correspondences', 'Appears in', 'Key sources']);
    expect([...page.querySelectorAll('.labeled dt')].map((d) => d.textContent)).toEqual(['Number', 'Astrology']);
    expect(page.querySelector('section[data-anchor="appears-in"] a.ref')!.textContent).toBe('Hermes');
    expect(page.querySelectorAll('section[data-anchor="key-sources"] p.sources')).toHaveLength(1);
  });

  it('leaves out a section with nothing in it', () => {
    const page = buildPage(ctx(), symbol('x', 'X', { sections: ['Correspondences', 'Appears in'], correspondences: {}, appears_in: [] }) as unknown as Entry, symbols);
    expect(headings(page)).toEqual([]);
    expect(page.textContent).not.toMatch(/\bNone\b|undefined/);
  });
});

/** The headings a page should show, from the entry's data alone, without the page builder. */
const headings = (root: HTMLElement) => [...root.querySelectorAll('section > h2')].map((h) => h.textContent);
function expectedHeadings(entry: Entry, layout: Layout): string[] {
  const full = (v: unknown): boolean => (Array.isArray(v) ? v.length > 0 : typeof v === 'string' ? v.length > 0 : false);
  const body = Array.isArray(entry.body) ? (entry.body as Record<string, unknown>[]) : [];
  const out: string[] = [];
  for (const heading of (entry.sections as string[]) ?? []) {
    const part = layout.sections[heading];
    if (part) {
      const data = entry[part.field];
      const has = part.part === 'labeled'
        ? !!data && typeof data === 'object' && !Array.isArray(data) && (part.rows === 'all' ? Object.values(data).some(full) : part.rows.some(([, k]) => full((data as Record<string, unknown>)[k])))
        : full(data);
      if (has) out.push(heading);
    } else if (body.some((s) => s.heading === heading && (full(s.blocks) || !!s.original || full(s.subsections)))) out.push(heading);
  }
  return out;
}

describe('every symbol in the sample grimoire', () => {
  const file = SAMPLE_DB;
  let grimoire: Grimoire | null = null;
  const database = JSON.parse(readFileSync(file, 'utf8'));
  grimoire = new Grimoire({ manifest: { title: 'T', defaultTheme: 'celestial' }, database: { groups: {}, ...database }, theme: 'celestial' });
  const all = grimoire?.entries('symbols') ?? [];

  it('has the sample pages to check (none of these tests pass on an empty list)', () => {
    expect(all.map((e) => e.id).sort()).toEqual(['symbols/heralds-staff', 'symbols/white-cypress']);
  });

  it('builds every symbol page in full: each section with content in its own order, no empty one and no "None"', () => {
    for (const entry of all) {
      const page = buildPage(ctx(), entry, symbols);
      expect(page.querySelector('.unsupported'), entry.id).toBeNull();
      expect(headings(page), entry.id).toEqual(expectedHeadings(entry, symbols));
      for (const sec of page.querySelectorAll('section')) expect(sec.children.length, `${entry.id} ${sec.querySelector('h2')?.textContent}`).toBeGreaterThan(1);
      expect(page.textContent, entry.id).not.toMatch(/\bNone\b|undefined|\[object Object\]/);
    }
  });

  it('draws every field any symbol fills in, so a field the layout forgot would fail here', () => {
    const drawn = new Set(['id', 'path', 'title', 'image', 'sections', 'body', 'traditions', ...symbols.facts.map(([, f]) => f), ...Object.values(symbols.sections).map((p) => p.field)]);
    const filled = new Set(all.flatMap((e) => Object.entries(e).filter(([, v]) => v !== null && v !== '' && !(Array.isArray(v) && !v.length)).map(([k]) => k)));
    expect([...filled].filter((k) => !drawn.has(k))).toEqual([]);
  });

  it('lists every symbol once, in the README’s order, each with its README picture', () => {
    const sections = grimoire!.sections('symbols', 'Symbols');
    expect(sections).toHaveLength(1);
    const readme = grimoire!.readme('symbols')!;
    const items = readme.contents.flatMap((g) => g.items);
    expect(sections[0].entries.map((e) => e.id)).toEqual(items.map((it) => it.id));
    for (const e of sections[0].entries) expect(grimoire!.readmePicture(e.id)?.src, e.id).toBe(items.find((it) => it.id === e.id)!.image!.src);
    expect(sections[0].entries.length).toBe(all.length);
  });
});

// ------------------------------------------------------------------ empty, and other themes

describe('an empty Symbols category (the template)', () => {
  it('has nothing to list, and its chest can never open, hop or glow', async () => {
    const empty = new Grimoire({ manifest: { title: 'T', defaultTheme: 'celestial' }, database: { database_version: 6, groups: {}, symbols: {} }, theme: 'celestial' });
    expect(empty.sections('symbols', 'Symbols')).toEqual([]);
    const m = new ChestMotion(def, 0, seeded());
    m.active = true;
    expect(m.pickable).toBe(false);
    await m.open();
    expect(m.state).toBe('closed');
    expect(m.pending).toBe(0);
  });
});

describe('a theme with none of the new settings', () => {
  it('keeps the parchment for a look it doesn’t have, and every other index as it was', () => {
    expect(styleOf({ look: 'emerald' }, {}, BASE, HREF)).toBe(PLAIN);
    for (const id of ['alchemy', 'rituals', 'spells', 'texts', 'divination']) {
      const other = json<Record<string, unknown>>(`indexes/${id}/index.json`);
      expect(styleOf(other, theme, BASE, HREF), id).toBe(PLAIN);
    }
    expect(styleOf(entitiesDef, theme, BASE, HREF)).toEqual(lapis);
  });
});
