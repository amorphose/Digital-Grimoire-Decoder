// @vitest-environment happy-dom
// Decoder 0.9.4: the starlight cartouche under the moon and the Astrology reader it opens. The
// vector art and its trace, the plaque from the chart's birth details, the links (their list,
// their fit, the chart parts they light), the midnight look, the glyph font, the Astrology
// pages' layouts, the reader over the sky, and live links in the notes on the tablets and cards.
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SAMPLE_DB } from './sample';
import type { CartoucheDef, CartoucheLinkDef, SkyDef, ThemeDef } from '../src/engine/types';
import { above, Cartouche, cartoucheLinks, fitLink, fitPlaque, linkCentres, linkLight, parseArt, partial, pathPoints, plaqueLines, roughMeasure, type CartoucheLink } from '../src/engine/cartouche';
import { isCalendarDate, readBirth, validateChart, type NatalChart } from '../src/engine/chart/natal';
import { ChartView } from '../src/engine/chart/view';
import { Grimoire } from '../src/engine/grimoire';
import { placeOf, subcategoryCategories, type PlaceRules } from '../src/engine/place';
import { layoutOf } from '../src/engine/layouts';
import { houses, planets, signs } from '../src/engine/layouts/astrology';
import { buildPage } from '../src/engine/reader/page';
import { glossed, table, value, type PageContext } from '../src/engine/reader/parts';
import { categoryStyles, styleOf } from '../src/engine/reader/style';
import { wheelPage } from '../src/engine/chart/pages';
import { notesContext, type NoteLinks } from '../src/engine/tablet';
import { OverlayHost, type OverlayPiece } from '../src/engine/overlay';
import { registerFonts, resetFontRegistry } from '../src/engine/fonts';
import { blocks } from '../src/engine/reader/parts';
import { Sky } from '../src/engine/sky';
import { Reader } from '../src/engine/reader/frame';

// The sparkles' halos are drawn on a canvas, which happy-dom lacks: plain white stands in.
vi.mock('../src/engine/textures', async () => {
  const { Texture: T } = await import('pixi.js');
  return { softDot: () => T.WHITE, sparkle: () => T.WHITE, puff: () => T.WHITE, beam: () => T.WHITE };
});

const themeDir = resolve(__dirname, '../themes/celestial');
const json = <T>(file: string): T => JSON.parse(readFileSync(resolve(themeDir, file), 'utf8')) as T;
const sky = json<SkyDef>('indexes/astrology/index.json');
const theme = json<ThemeDef>('theme.json');
const cart = sky.cartouche!;
const svg = readFileSync(resolve(themeDir, 'indexes/astrology', cart.art), 'utf8');
const dbFile = SAMPLE_DB;
const database = JSON.parse(readFileSync(dbFile, 'utf8')) as Record<string, unknown>;
const grimoire = database ? new Grimoire({ manifest: { title: 'T', defaultTheme: 'celestial' }, database: { database_version: 6, groups: {}, ...database } as never, theme: 'celestial' }) : null;
const realRaw = () => ((database!.astrology as Record<string, unknown>).charts as Record<string, unknown>)['natal-chart'];
const real = (): NatalChart => {
  const r = validateChart(realRaw());
  if (!r.chart) throw new Error(r.reason);
  return r.chart;
};

const ctx = (over: Partial<PageContext> = {}): PageContext => ({
  doc: document,
  canOpen: (id) => !!grimoire?.entry(id) && !!layoutOf(id),
  open: () => {},
  scrollTo: () => {},
  imageUrl: (src) => 'grim://grimoire/' + src,
  zoom: () => {},
  ...over,
});

// ---------------------------------------------------------------- the art

describe('the cartouche art', () => {
  const art = parseArt(svg);

  it('reads the vector frame whole: its lines, the plaque, the sparkles and the dots', () => {
    expect(art.problems).toEqual([]);
    expect(art.size).toEqual([898, 1273]);
    expect(art.paths).toHaveLength(40);
    expect(art.paths.filter((p) => p.plaque)).toHaveLength(4);
    expect(art.stars).toHaveLength(20);
    expect(art.dots).toHaveLength(4);
    for (const p of art.paths) {
      expect(p.points.length).toBeGreaterThan(1);
      expect(p.length).toBeGreaterThan(0);
      for (const [x, y] of p.points) { expect(x).toBeGreaterThanOrEqual(0); expect(x).toBeLessThanOrEqual(898); expect(y).toBeGreaterThanOrEqual(0); expect(y).toBeLessThanOrEqual(1273); }
    }
  });

  it('is symmetric, as the drawing is: its sparkles pair across the middle', () => {
    const mid = art.size[0] / 2;
    for (const s of art.stars) {
      const twin = art.stars.find((t) => Math.abs(t.y - s.y) < 6 && Math.abs((art.size[0] - t.x) - s.x) < 8);
      expect(twin, `${s.x},${s.y}`).toBeTruthy();
    }
    expect(art.stars.some((s) => Math.abs(s.x - mid) < 4)).toBe(true); // the finials on the middle line
  });

  it('reads path data with lines and curves, and refuses what it cannot', () => {
    expect(pathPoints('M0 0L10 0L10 10Z')).toEqual({ points: [[0, 0], [10, 0], [10, 10]], closed: true });
    const curve = pathPoints('M0 0C0 10 10 10 10 0', 4)!;
    expect(curve.points[0]).toEqual([0, 0]);
    expect(curve.points.at(-1)).toEqual([10, 0]);
    expect(curve.points.length).toBe(5);
    expect(pathPoints('')).toBeNull();
    expect(pathPoints('banana')).toBeNull();
  });

  it('says what is wrong with art it cannot use, and draws nothing from it', () => {
    const bad = parseArt('<svg><path d="M0 0L1 1"/></svg>');
    expect(bad.problems.join(' ')).toMatch(/size/);
    const junk = parseArt('<svg viewBox="0 0 10 10"><path d="nonsense"/><circle class="star" cx="x"/></svg>');
    expect(junk.paths).toHaveLength(0);
    expect(junk.problems.length).toBeGreaterThan(0);
  });

  it('traces a line by its length, and the frame from the top down', () => {
    const p = { points: [[0, 0], [10, 0], [10, 10]] as [number, number][], closed: false, plaque: false, length: 20 };
    expect(partial(p, 0)).toEqual([]);
    expect(partial(p, 1)).toEqual(p.points);
    expect(partial(p, 0.25).at(-1)).toEqual([5, 0]);
    expect(partial(p, 0.75).at(-1)).toEqual([10, 5]);
    const down = { points: [[0, 0], [0, 10], [0, 20]] as [number, number][], closed: false, plaque: false, length: 20 };
    const cut = above(down, 15);
    expect(cut.at(-1)![1]).toBeCloseTo(15, 9);
    expect(above(down, -1)).toEqual([]);
  });
});

describe("the Celestial theme's cartouche", () => {
  it('sits in its reserved place under the moon, clear of the wheel', () => {
    const artH = 1273 * (cart.width / 898);
    const rect = sky.reserved!.find((r) => r.id === 'cartouche')!.rect;
    expect(Math.abs(rect[0] - (cart.at[0] - cart.width / 2))).toBeLessThan(1);
    expect(Math.abs(rect[1] - (cart.at[1] - artH / 2))).toBeLessThan(1);
    expect(Math.abs(rect[2] - cart.width)).toBeLessThan(1.5);
    expect(Math.abs(rect[3] - artH)).toBeLessThan(1.5);
    const [cx, cy] = sky.chart.center;
    const nearestX = Math.max(rect[0], Math.min(cx, rect[0] + rect[2]));
    const nearestY = Math.max(rect[1], Math.min(cy, rect[1] + rect[3]));
    expect(Math.hypot(nearestX - cx, nearestY - cy)).toBeGreaterThan(sky.chart.radius + 40);
    // the core of the sky view (2048 wide, 1152 tall from y 106) holds it whole
    expect(rect[0] + rect[2]).toBeLessThanOrEqual(2048);
    expect(rect[1] + rect[3]).toBeLessThanOrEqual(106 + 1152);
  });

  it('keeps the plaque and the links inside the frame, the plaque above the links', () => {
    const [px, py, pw, ph] = cart.plaque.box, [lx, ly, lw, lh] = cart.links.box;
    for (const [x, y, w, h] of [cart.plaque.box, cart.links.box]) { expect(x).toBeGreaterThan(0); expect(y).toBeGreaterThan(0); expect(x + w).toBeLessThan(898); expect(y + h).toBeLessThan(1273); }
    expect(py + ph).toBeLessThanOrEqual(ly);
    expect(px + pw / 2).toBeCloseTo(449, 0);
    expect(lx + lw / 2).toBeCloseTo(449, 0);
    expect(cart.plaque.minSize).toBeLessThan(cart.plaque.size);
    expect(cart.links.minSize).toBeLessThan(cart.links.size);
  });

  it('lists Signs, Planets and Houses, each lighting its own part of the chart', () => {
    expect(cart.links.list.map((l) => [l.category, l.label, l.lights])).toEqual([
      ['signs', 'Signs', 'signs'], ['planets', 'Planets', 'bodies'], ['houses', 'Houses', 'houses'],
    ]);
    expect(cart.links.max).toBe(5);
    expect(sky.subcategories).toBe(true);
  });

  it('draws in starlight alongside the wheel, done by the time the wheel is, then breathes gently', () => {
    const wheel = Object.values(sky.chart.drawIn).reduce((a, b) => a + b, 0);
    expect(cart.trace.delayMs + cart.trace.ms + cart.trace.plaqueMs + cart.trace.fadeMs).toBeLessThanOrEqual(wheel);
    expect(cart.pulse.depth).toBeGreaterThan(0);
    expect(cart.pulse.depth).toBeLessThanOrEqual(0.25);
  });
});

// ---------------------------------------------------------------- the plaque

describe('the plaque', () => {
  it("shows the sample chart's date, time and place, the place to two parts", () => {
    expect(plaqueLines(real().birth, 2)).toEqual({ when: 'January 1, 2000 · 12:00 PM', place: 'London, England' });
    expect(plaqueLines(real().birth, 1).place).toBe('London');
    expect(plaqueLines(real().birth, 9).place).toBe('London, England, United Kingdom');
  });

  it('writes the chart’s own local date and time, never moved by a time zone', () => {
    expect(plaqueLines({ date: '2000-01-01', time: '00:05' }, 2).when).toBe('January 1, 2000 · 12:05 AM');
    expect(plaqueLines({ date: '1999-12-31', time: '23:59' }, 2).when).toBe('December 31, 1999 · 11:59 PM');
  });

  it('shows only the parts the chart has', () => {
    expect(plaqueLines({ date: '2000-01-01' }, 2)).toEqual({ when: 'January 1, 2000', place: null });
    expect(plaqueLines({ time: '09:05' }, 2)).toEqual({ when: '9:05 AM', place: null });
    expect(plaqueLines({ place: 'Rome' }, 2)).toEqual({ when: null, place: 'Rome' });
    expect(plaqueLines(null, 2)).toEqual({ when: null, place: null });
    expect(plaqueLines({ place: 'A, B' }, 0).place).toBe('A'); // at least one part
    expect(plaqueLines({ place: ' , A , ' }, 2).place).toBe('A');
  });

  it('shrinks the type to fit, then wraps the place, then cuts it', () => {
    const P = cart.plaque;
    const short = fitPlaque({ when: 'January 1, 2000 · 12:00 PM', place: 'Rome' }, P, 400, roughMeasure, 'x');
    expect(short).toEqual({ size: P.size, wrap: false, clip: false });
    const longish = fitPlaque({ when: 'January 1', place: 'A'.repeat(36) }, P, 200, roughMeasure, 'x');
    expect(longish.size).toBeLessThan(P.size);
    expect(longish.size).toBeGreaterThanOrEqual(P.minSize);
    const wraps = fitPlaque({ when: 'January 1', place: 'A'.repeat(40) }, P, 200, roughMeasure, 'x');
    expect(wraps).toEqual({ size: P.minSize, wrap: true, clip: false });
    const cut = fitPlaque({ when: 'January 1', place: 'A'.repeat(200) }, P, 200, roughMeasure, 'x');
    expect(cut).toEqual({ size: P.minSize, wrap: true, clip: true });
  });
});

describe("the chart's birth details", () => {
  it('keeps good details and leaves out malformed ones, saying so, without failing the chart', () => {
    const dropped: string[] = [];
    expect(readBirth({ date: '2000-01-01', time: '12:00', place: 'London' }, dropped)).toEqual({ date: '2000-01-01', time: '12:00', place: 'London' });
    expect(dropped).toEqual([]);
    expect(readBirth({ date: '2001-02-29', time: '9:05', place: '  ' }, dropped)).toBeNull();
    expect(dropped).toHaveLength(3);
    expect(readBirth({ date: '2000-01-01', time: 905 }, dropped)).toEqual({ date: '2000-01-01' });
    expect(readBirth('June', dropped)).toBeNull();
    expect(readBirth(undefined)).toBeNull();
  });

  it('knows a calendar date', () => {
    expect(isCalendarDate('2000-02-29')).toBe(true);
    expect(isCalendarDate('1900-02-29')).toBe(false);
    expect(isCalendarDate('2000-13-01')).toBe(false);
    expect(isCalendarDate('2000-1-01')).toBe(false);
  });

  it('comes with the sample chart, which stays valid with or without them', () => {
    expect(real().birth).toEqual({ date: '2000-01-01', time: '12:00', place: 'London, England, United Kingdom' });
    const raw = structuredClone(realRaw()) as Record<string, unknown>;
    delete raw.birth;
    const r = validateChart(raw);
    expect(r.chart).toBeTruthy();
    expect(r.chart!.birth).toBeUndefined();
    raw.birth = { date: 'soon' };
    const bad = validateChart(raw);
    if (!bad.chart) throw new Error(bad.reason);
    expect(bad.chart.birth).toBeUndefined();
    expect(bad.dropped.join(' ')).toMatch(/birth date/);
  });
});

// ---------------------------------------------------------------- the links

describe('the links', () => {
  const list: CartoucheLinkDef[] = [
    { category: 'signs', label: 'Signs', lights: 'signs' },
    { category: 'planets', label: 'Planets', lights: 'bodies' },
    { category: 'houses', label: 'Houses', lights: 'houses' },
  ];
  const folders = (...names: string[]) => names.map((f) => ({ id: `astrology/${f}`, folder: f, count: 3 }));

  it("takes the theme's own in its order, with their names and lights", () => {
    const r = cartoucheLinks(list, 'astrology', folders('houses', 'planets', 'signs'), new Set(), () => true, 5);
    expect(r.links.map((l) => [l.id, l.label, l.lights])).toEqual([
      ['astrology/signs', 'Signs', 'signs'], ['astrology/planets', 'Planets', 'bodies'], ['astrology/houses', 'Houses', 'houses'],
    ]);
    expect(r.skipped).toEqual([]);
  });

  it('leaves out a folder with no pages or whose pages cannot open, and says why', () => {
    const r = cartoucheLinks(list, 'astrology', [...folders('signs', 'houses'), { id: 'astrology/planets', folder: 'planets', count: 0 }], new Set(), (id) => id !== 'astrology/houses', 5);
    expect(r.links.map((l) => l.label)).toEqual(['Signs']);
    expect(r.skipped).toEqual(['planets: no pages', "houses: its pages can't open yet"]);
  });

  it('adds any other folder no object claims, named from its folder, after the theme’s own', () => {
    const r = cartoucheLinks(list, 'astrology', folders('signs', 'planets', 'houses', 'fixed-stars', 'observations', 'lunar-mansions'), new Set(['fixed-stars', 'observations']), () => true, 5);
    expect(r.links.map((l) => l.label)).toEqual(['Signs', 'Planets', 'Houses', 'Lunar Mansions']);
    expect(r.links.at(-1)!.lights).toBeNull();
  });

  it('holds at most its number, saying what it left out', () => {
    const r = cartoucheLinks(list, 'astrology', folders('signs', 'planets', 'houses', 'a', 'b', 'c'), new Set(), () => true, 5);
    expect(r.links).toHaveLength(5);
    expect(r.skipped).toEqual(['c: more links than the cartouche holds (5)']);
  });

  it('takes a link once, and a light it does not know as none', () => {
    const odd = [...list, { category: 'signs', label: 'Again' }, { category: 'x', label: ' ', lights: 'stars' as never }];
    const r = cartoucheLinks(odd, 'astrology', folders('signs', 'planets', 'houses', 'x'), new Set(), () => true, 5);
    expect(r.links.map((l) => l.label)).toEqual(['Signs', 'Planets', 'Houses', 'X']);
    expect(r.links.at(-1)!.lights).toBeNull();
  });

  it('are Signs, Planets and Houses for the sample grimoire', () => {
    const subs = grimoire!.subcategories('astrology');
    expect(subs.map((s) => s.folder).sort()).toEqual(['fixed-stars', 'houses', 'observations', 'planets', 'signs'].filter((f) => subs.some((s) => s.folder === f)).sort());
    expect(subs.find((s) => s.folder === 'charts')).toBeUndefined(); // records, not pages
    const claimed = new Set(sky.objects.map((o) => o.category));
    const r = cartoucheLinks(cart.links.list, 'astrology', subs, claimed, (id) => grimoire!.entries(id).some((e) => layoutOf(e.id)), cart.links.max);
    expect(r.links.map((l) => l.label)).toEqual(['Signs', 'Planets', 'Houses']);
    expect(grimoire!.entries('astrology/signs').map((e) => e.id)).toEqual(['astrology/signs/capricorn', 'astrology/signs/leo', 'astrology/signs/scorpio']);
    expect(grimoire!.entries('astrology/houses').map((e) => e.id)).toEqual(['astrology/houses/tenth']);
  });

  it('shrinks a long word, then drops its dashes, then cuts it; never past the frame', () => {
    const L = cart.links;
    expect(fitLink('Signs', L, 220, roughMeasure, 'x')).toEqual({ size: L.size, dashes: true, clip: false });
    const smaller = fitLink('Observations', L, 260, roughMeasure, 'x');
    expect(smaller.dashes).toBe(true);
    expect(smaller.size).toBeLessThan(L.size);
    expect(fitLink('Lunar Mansions', L, 220, roughMeasure, 'x')).toEqual({ size: L.minSize, dashes: false, clip: false });
    expect(fitLink('A Very Long Folder Name Indeed', L, 220, roughMeasure, 'x')).toEqual({ size: L.minSize, dashes: false, clip: true });
  });

  it('spaces the links down their box, centred, no farther apart than the pitch', () => {
    expect(linkCentres(3, [0, 100, 10, 600], 150)).toEqual([250, 400, 550]);
    expect(linkCentres(1, [0, 100, 10, 600], 150)).toEqual([400]);
    expect(linkCentres(5, [0, 0, 10, 400], 150)).toEqual([40, 120, 200, 280, 360]);
    expect(linkCentres(0, [0, 0, 10, 400], 150)).toEqual([]);
  });

  it('light their part only while the sky takes input and the links are shown', () => {
    const link: CartoucheLink = { id: 'astrology/signs', folder: 'signs', label: 'Signs', lights: 'signs' };
    expect(linkLight(true, true, link)).toEqual({ group: 'signs', link });
    expect(linkLight(false, true, link)).toEqual({ group: null, link: null }); // a reader, tablet or card is up
    expect(linkLight(true, false, link)).toEqual({ group: null, link: null }); // still tracing in
    expect(linkLight(true, true, null)).toEqual({ group: null, link: null });
    expect(linkLight(true, true, { ...link, lights: null })).toEqual({ group: null, link: { ...link, lights: null } });
  });
});

// ---------------------------------------------------------------- the cartouche itself

describe('the cartouche', () => {
  const links: CartoucheLink[] = cart.links.list.map((l) => ({ id: `astrology/${l.category}`, folder: l.category, label: l.label!, lights: l.lights ?? null }));
  const make = (over: Partial<ConstructorParameters<typeof Cartouche>[1]> = {}) => {
    document.body.replaceChildren();
    const hovered: (string | null)[] = [];
    const picked: string[] = [];
    const c = new Cartouche(cart as CartoucheDef, {
      doc: document, host: document.body, art: parseArt(svg), links, birth: { date: '2000-01-01', time: '12:00', place: 'London, England, United Kingdom' },
      line: sky.chart.line, measure: roughMeasure, fonts: { plaque: 'EB Garamond', links: 'Cinzel' },
      hover: (l) => hovered.push(l?.label ?? null), pick: (l) => picked.push(l.label), ...over,
    });
    return { c, hovered, picked, buttons: () => [...document.querySelectorAll<HTMLButtonElement>('.cartouche-link')] };
  };

  it('writes the plaque and a link for each, with their dashes, all asleep until traced', () => {
    const { c, buttons } = make();
    expect(c.state.plaque).toEqual(['January 1, 2000 · 12:00 PM', 'London, England']);
    expect(buttons().map((b) => b.getAttribute('aria-label'))).toEqual(['Signs', 'Planets', 'Houses']);
    for (const b of buttons()) {
      expect(b.querySelectorAll('.cartouche-dash')).toHaveLength(2);
      expect(b.querySelector('.cartouche-dash.right')).toBeTruthy();
      expect(b.disabled).toBe(true);
      expect(b.tabIndex).toBe(-1);
    }
  });

  it('takes the pointer only once its words are shown and the sky lets it', () => {
    const { c, hovered, picked, buttons } = make();
    c.setEnabled(true);
    expect(c.enabled).toBe(false); // not traced yet
    const t = cart.trace;
    c.setTrace(t.delayMs + t.ms + t.plaqueMs / 2 + t.fadeMs / 2);
    expect(c.enabled).toBe(false); // words still fading in
    c.setTrace(c.duration);
    expect(c.complete).toBe(true);
    expect(c.enabled).toBe(true);
    const [signs, planets] = buttons();
    expect(signs.disabled).toBe(false);
    signs.dispatchEvent(new Event('pointerenter'));
    signs.click();
    signs.dispatchEvent(new Event('pointerleave'));
    expect(hovered).toEqual(['Signs', null]);
    expect(picked).toEqual(['Signs']);
    c.setEnabled(false);
    expect(planets.disabled).toBe(true);
    planets.dispatchEvent(new Event('pointerenter'));
    expect(hovered).toEqual(['Signs', null]);
  });

  it('marks the link whose part is lit', () => {
    const { c, buttons } = make();
    c.markLit(links[1]);
    expect(buttons().map((b) => b.classList.contains('lit'))).toEqual([false, true, false]);
    c.markLit(null);
    expect(buttons().some((b) => b.classList.contains('lit'))).toBe(false);
  });

  // 0.9.5 (review 2.3): the pointer and the keyboard each hold a link; the lit one is the
  // pointer's, else the keyboard's, and neither one's leaving puts out the other's.
  const ready = (c: Cartouche) => { c.setEnabled(true); c.setTrace(c.duration); };

  it('keeps a link the keyboard is on lit when the pointer leaves it', () => {
    const { c, hovered, buttons } = make();
    ready(c);
    const [signs, planets] = buttons();
    signs.focus();
    expect(c.active?.label).toBe('Signs');
    signs.dispatchEvent(new Event('pointerenter'));
    signs.dispatchEvent(new Event('pointerleave'));
    expect(c.active?.label).toBe('Signs'); // the keyboard still holds it
    planets.dispatchEvent(new Event('pointerenter'));
    expect(c.active?.label).toBe('Planets'); // the pointer's outranks the keyboard's
    planets.dispatchEvent(new Event('pointerleave'));
    expect(c.active?.label).toBe('Signs');
    signs.blur();
    expect(c.active).toBeNull();
    expect(hovered).toEqual(['Signs', 'Planets', 'Signs', null]);
  });

  it('keeps a link under the pointer lit when the keyboard leaves it', () => {
    const { c, hovered, buttons } = make();
    ready(c);
    const [signs, planets] = buttons();
    planets.dispatchEvent(new Event('pointerenter'));
    signs.focus();
    signs.blur();
    expect(c.active?.label).toBe('Planets');
    expect(hovered).toEqual(['Planets']);
  });

  it('gives the pointer the focus a press brings, so a clicked link goes out with the pointer', () => {
    const { c, hovered, buttons } = make();
    ready(c);
    const [signs] = buttons();
    signs.dispatchEvent(new Event('pointerenter'));
    signs.dispatchEvent(new Event('pointerdown'));
    signs.focus();
    signs.dispatchEvent(new Event('pointerup'));
    signs.dispatchEvent(new Event('pointerleave'));
    expect(c.active).toBeNull();
    expect(hovered).toEqual(['Signs', null]);
    signs.blur();
    signs.focus(); // the keyboard coming back to it later does count
    expect(c.active?.label).toBe('Signs');
  });

  it('lets both go while the links take no input, and takes the keyboard back once they do', () => {
    const { c, hovered, buttons } = make();
    ready(c);
    const [signs, planets] = buttons();
    signs.focus();
    planets.dispatchEvent(new Event('pointerenter'));
    c.setEnabled(false);
    expect(c.active).toBeNull();
    expect(document.activeElement).not.toBe(signs);
    expect(hovered.at(-1)).toBeNull();
    c.setEnabled(true);
    expect(c.active).toBeNull(); // nothing lights by itself
    signs.focus();
    expect(document.activeElement).toBe(signs);
    expect(c.active?.label).toBe('Signs');
  });

  it('traces the frame first, then the plaque, then shows the words', () => {
    const { c } = make();
    const t = cart.trace;
    c.setTrace(t.delayMs + t.ms / 2);
    expect(c.state.shown).toBe(0);
    c.setTrace(t.delayMs + t.ms + t.plaqueMs);
    expect(c.state.shown).toBeGreaterThan(0);
    expect(c.state.shown).toBeLessThan(1);
    c.setTrace(1e9);
    expect(c.state.traced).toBe(c.duration);
    expect(c.state.shown).toBe(1);
    c.setTrace(0); // a fresh visit
    expect(c.state.shown).toBe(0);
    expect(c.enabled).toBe(false);
  });

  it('breathes within its depth', () => {
    const { c } = make();
    const seen = Array.from({ length: 40 }, (_, i) => { c.breathe((i * cart.pulse.period) / 40); return c.view.alpha; });
    expect(Math.min(...seen)).toBeCloseTo(1 - cart.pulse.depth, 2);
    expect(Math.max(...seen)).toBeLessThanOrEqual(1);
  });

  it('places its words over the frame at any size', () => {
    const { c, buttons } = make();
    c.layout([100, 50], 0.5);
    const el = document.querySelector<HTMLElement>('.cartouche')!;
    expect(parseFloat(el.style.width)).toBeCloseTo(cart.width * 0.5, 3);
    const tops = buttons().map((b) => parseFloat(b.style.top));
    expect(tops[0]).toBeLessThan(tops[1]);
    expect(tops[1]).toBeLessThan(tops[2]);
  });

  it('drops the dashes from a word too long for them, and cuts one too long for the frame', () => {
    const long: CartoucheLink[] = [{ id: 'astrology/x', folder: 'x', label: 'An Extremely Long Folder Name', lights: null }];
    const { c, buttons } = make({ links: long });
    expect(c.state.fit.links[0].dashes).toBe(false);
    expect(buttons()[0].querySelector('.cartouche-dash')).toBeNull();
    expect(buttons()[0].classList.contains('clip')).toBe(true);
    expect(buttons()[0].getAttribute('aria-label')).toBe('An Extremely Long Folder Name');
  });

  it('shows no plaque lines for a chart without birth details', () => {
    const { c } = make({ birth: null });
    expect(c.state.plaque).toEqual([]);
    c.destroy();
    expect(document.querySelector('.cartouche')).toBeNull();
  });
});

// ---------------------------------------------------------------- the chart's groups

describe('the chart parts a link lights', () => {
  const view = (chart: NatalChart | null) => {
    const v = new ChartView(sky.chart, chart, 1);
    v.setDrawIn(1e9);
    v.settle();
    return v;
  };
  const run = (v: ChartView, s = 2) => { for (let i = 0; i < s * 60; i++) v.update(1 / 60); };

  it('lights every sign, every body glyph but no angle, or every house', () => {
    const v = view(real());
    const bodies = v.groupParts('bodies');
    expect(bodies.bodies).toHaveLength(real().bodies.length);
    expect(bodies.bodies).not.toContain('ascendant');
    expect(bodies.bodies).not.toContain('midheaven');
    expect(v.groupParts('signs')).toMatchObject({ signs: 12, lines: true });
    expect(v.groupParts('houses')).toMatchObject({ numerals: 12, lines: true });
  });

  it('glows the group without growing it, and dims the rest', () => {
    const v = view(real());
    v.setGroup('bodies');
    run(v);
    const s = v.lightState();
    expect(s.group).toBe('bodies');
    expect(s.level).toBeGreaterThan(0.99);
    for (const id of v.groupParts('bodies').bodies) expect(s.bodies[id], id).toBeGreaterThan(0.99);
    expect(s.bodies.ascendant).toBe(0);
    for (const k of Object.values(s.scales)) expect(k).toBeCloseTo(1 + (sky.chart.group?.grow ?? 0), 3);
    expect(s.bodyLayer).toBeCloseTo(1, 3);
    expect(s.signLayer).toBeCloseTo(sky.chart.group!.dim, 2);
    expect(s.numeralLayer).toBeCloseTo(sky.chart.group!.dim, 2);
  });

  it('adds light to the band for Signs and to the house lines for Houses', () => {
    const v = view(real());
    v.setGroup('signs');
    run(v);
    let s = v.lightState();
    expect(s.signs.every((k) => k > 0.99)).toBe(true);
    expect(s.bandLit).toBeGreaterThan(0.5);
    expect(s.houseLit).toBe(0);
    v.setGroup('houses');
    run(v);
    s = v.lightState();
    expect(s.numerals.every((k) => k > 0.99)).toBe(true);
    expect(s.houseLit).toBeGreaterThan(0.5);
    expect(s.signs.every((k) => k < 0.01)).toBe(true);
  });

  it('fades back to rest when the link is let go, and settles at once', () => {
    const v = view(real());
    v.setGroup('houses');
    run(v);
    v.setGroup(null);
    run(v);
    const s = v.lightState();
    expect(s.group).toBeNull();
    expect(s.numeralLayer).toBeCloseTo(1, 3);
    expect(s.signLayer).toBeCloseTo(1, 3);
    v.setGroup('signs');
    run(v, 0.2);
    v.settle();
    expect(v.lightState()).toMatchObject({ group: null, level: 0 });
  });

  it('lights the bare wheel’s signs and houses when there is no chart, and no bodies', () => {
    const v = view(null);
    expect(v.groupParts('bodies').bodies).toEqual([]);
    expect(v.groupParts('signs').signs).toBe(12);
  });
});

// ---------------------------------------------------------------- the reader

describe('the Astrology pages', () => {
  it('have a layout for each folder the cartouche opens, and (since 0.9.6) for the sky objects’ folders, but none for the charts', () => {
    expect(layoutOf('astrology/signs/leo')).toBe(signs);
    expect(layoutOf('astrology/planets/mars')).toBe(planets);
    expect(layoutOf('astrology/houses/eighth')).toBe(houses);
    expect(layoutOf('astrology/fixed-stars/regulus')).not.toBeNull();
    expect(layoutOf('astrology/observations/x')).not.toBeNull();
    expect(layoutOf('astrology/charts/natal-chart')).toBeNull();
  });

  const page = (id: string) => {
    const entry = grimoire!.entry(id)!;
    return buildPage(ctx(), entry, layoutOf(id)!);
  };
  const facts = (p: HTMLElement) => [...p.querySelectorAll('.facts .row')].map((r) => [r.querySelector('dt')!.textContent, r.querySelector('dd')!.textContent]);
  const headings = (p: HTMLElement) => [...p.querySelectorAll('section > h2')].map((h) => h.textContent);

  it("draws a sign as its markdown page does: glyph, facts, decans as a table, stars on one line", () => {
    const p = page('astrology/signs/leo');
    const h1 = p.querySelector('h1')!;
    expect(h1.querySelector('.title-glyph')!.textContent).toBe('♌︎');
    expect(h1.textContent).toBe('Leo ♌︎');
    expect(p.querySelector('.incipit')!.textContent).toBe('Λέων · “the Lion”');
    expect(facts(p).map((f) => f[0])).toEqual(["Sun's dates", 'Modality', 'Polarity', 'Ruler', 'Detriment', 'Keywords']);
    expect(Object.fromEntries(facts(p)).Ruler).toBe('Sun');
    expect(p.querySelector('.facts a.ref')).toBeNull(); // the Sun has no page here, so no link
    expect(headings(p)).toEqual(['Correspondences', 'Decans', 'Stars', 'Lore', 'Key sources', 'Notes']);
    const rows = [...p.querySelectorAll('table.grid tr')].map((tr) => [...tr.children].map((c) => c.textContent));
    expect(rows).toEqual([
      ['', 'Degrees', 'Ruler', 'Modern ruler', 'Tarot'],
      ['First', '0°–10°', 'Saturn', 'Sun', 'Five of Wands'],
      ['Second', '10°–20°', 'Jupiter', 'Jupiter', 'Six of Wands'],
      ['Third', '20°–30°', 'Mars', 'Mars', 'Seven of Wands'],
    ]);
    expect(p.querySelector('.glossed')!.textContent).toBe('Regulus, “the little king”, the Lion\'s heart · Denebola, “the Lion\'s tail” · Zosma, “the girdle”, on the Lion\'s back');
    expect((p.querySelector('figure.portrait') as HTMLElement).style.getPropertyValue('--portrait')).toBe('30%');
  });

  it('draws a planet with its dignities, a single place (its joy), and a dignity with a page as a link', () => {
    const p = page('astrology/planets/jupiter');
    expect(p.querySelector('h1 .title-glyph')!.textContent).toBe('♃︎');
    expect(facts(p).map((f) => f[0])).toEqual(['Also called', 'Cycle', 'Nature', 'Sect', 'Joy', 'Rules', 'Exaltation', 'Detriment', 'Fall', 'Keywords']);
    expect(Object.fromEntries(facts(p)).Joy).toBe('11th house');
    expect(Object.fromEntries(facts(p)).Rules).toBe('Sagittarius · Pisces');
    expect([...p.querySelectorAll('.facts a.ref')].map((a) => a.textContent)).toEqual(['Capricorn']);
    expect((p.querySelector('figure.portrait') as HTMLElement).style.getPropertyValue('--portrait')).toBe('');
  });

  it('draws a house with its natural sign, and no glyph', () => {
    const p = page('astrology/houses/tenth');
    expect(p.querySelector('h1 .title-glyph')).toBeNull();
    expect(Object.fromEntries(facts(p))).toMatchObject({ Angularity: 'Angular', 'Natural sign': 'Capricorn' });
    expect(headings(p)).toEqual(['Key sources', 'Notes']);
  });

  it('builds every sign, planet and house page whole', () => {
    for (const folder of ['signs', 'planets', 'houses']) {
      for (const entry of grimoire!.entries(`astrology/${folder}`)) {
        const p = buildPage(ctx(), entry, layoutOf(entry.id)!);
        expect(p.querySelector('.unsupported'), entry.id).toBeNull();
        expect(headings(p), entry.id).toEqual((entry.sections as string[]).filter((h) => h !== 'Notes' || (entry.body as Record<string, unknown>[]).some((s) => s.heading === 'Notes' && ((s.blocks as unknown[])?.length || (s.subsections as unknown[])?.length))));
      }
    }
  });

  it('draws a table and glosses from rough data without failing', () => {
    const c = ctx();
    expect(table(c, [], [{ heading: '', key: 'a' }])).toBeNull();
    const t = table(c, [{ a: 'One', from: 5, to: 'x' }, 'junk', { a: 2 }], [{ heading: '', key: 'a' }, { heading: 'D', key: 'from', to: 'to', unit: '°' }])!;
    expect([...t.querySelectorAll('tbody tr')].map((tr) => [...tr.children].map((c) => c.textContent))).toEqual([['One', '5°'], ['2', '']]);
    expect(glossed(c, [{ meaning: 'nameless' }, 'junk'])).toBeNull();
    expect(glossed(c, [{ name: 'Spica', meaning: 'the ear of grain' }])!.textContent).toBe('Spica, “the ear of grain”');
    expect(value(c, { name: 'Scorpio' })!.textContent).toBe('Scorpio');
    expect(value(c, { other: 1 })).toBeNull();
  });
});

describe('a page’s place in a folder of Astrology', () => {
  const rules = (over: Partial<PlaceRules> = {}): PlaceRules => ({
    label: (c) => (c === 'astrology' ? 'Astrology' : null),
    hasSystems: () => false,
    hasSubcategories: (c) => c === 'astrology',
    folderLabel: (f) => ({ 'astrology/signs': 'Signs', 'astrology/planets': 'Planets', 'astrology/houses': 'Houses' } as Record<string, string>)[f] ?? null,
    ...over,
  });

  it('lists a sign with the signs, under the folder’s name, in the category', () => {
    const place = placeOf(grimoire!, 'astrology/signs/leo', rules())!;
    expect(place.category).toBe('Astrology');
    expect(place.sections.map((s) => s.name)).toEqual(['Signs']);
    expect(place.sections[0].entries.map((e) => e.id)).toContain('astrology/signs/leo');
    expect(place.sections[0].entries.every((e) => e.id.startsWith('astrology/signs/'))).toBe(true);
    const jupiter = placeOf(grimoire!, 'astrology/planets/jupiter', rules())!;
    expect(jupiter.sections[0].entries.every((e) => e.id.startsWith('astrology/planets/'))).toBe(true);
  });

  it('names a folder the theme does not, and lists the whole category without the rule', () => {
    const named = placeOf(grimoire!, 'astrology/houses/tenth', rules({ folderLabel: () => null }))!;
    expect(named.sections[0].name).toBe('Houses');
    const whole = placeOf(grimoire!, 'astrology/houses/tenth', rules({ hasSubcategories: () => false }))!;
    expect(whole.sections.flatMap((s) => s.entries).some((e) => e.id.startsWith('astrology/signs/'))).toBe(true);
  });

  it('keeps the README order of each folder', () => {
    expect(grimoire!.sections('astrology/signs', 'Signs')[0].entries.map((e) => e.title)).toEqual(['Leo', 'Scorpio', 'Capricorn']);
    expect(grimoire!.sections('astrology/houses', 'Houses')[0].entries[0].title).toBe('The Tenth House');
  });

  it("takes a page's README picture from its own folder's README first", () => {
    const pic = grimoire!.readmePicture('astrology/signs/leo');
    expect(pic?.alt).toBe('Leo from a Milanese Book of Hours'); // the README's own words, not the page's
  });

  it('finds which categories read their folders apart, with their names', async () => {
    const read = vi.fn(async (index: string) => (index === 'astrology' ? { subcategories: true, labels: { signs: 'Signs', planets: ' Planets ', bad: 3 as unknown as string } } : { subcategories: false }));
    const found = await subcategoryCategories([
      { category: 'astrology', action: { type: 'index', index: 'astrology' } },
      { category: 'symbols', action: { type: 'index', index: 'symbols' } },
      { category: 'texts' },
    ], read);
    expect([...found.keys()]).toEqual(['astrology']);
    expect([...found.get('astrology')!]).toEqual([['astrology/signs', 'Signs'], ['astrology/planets', 'Planets']]);
  });
});

describe('a sign or a house clicked on the wheel', () => {
  const entries = (folder: string) => (grimoire ? grimoire.entries(folder) : []) as unknown as { id: string; title?: unknown }[];

  it("opens the sign's page by its name, and the house's by its number", () => {
    const signs = sky.chart.signs.map((_, index) => wheelPage({ kind: 'sign', index, name: '' }, sky.chart, entries));
    // the sample has three signs and one house: those open, the rest open nothing
    const has = new Set(['leo', 'scorpio', 'capricorn']);
    expect(signs).toEqual(sky.chart.signs.map((sg) => (has.has(sg.name.toLowerCase()) ? `astrology/signs/${sg.name.toLowerCase()}` : null)));
    const houses = Array.from({ length: 12 }, (_, index) => wheelPage({ kind: 'house', index }, sky.chart, entries));
    expect(houses).toEqual(houses.map((_, i) => (i === 9 ? 'astrology/houses/tenth' : null)));
    for (const id of [...signs, ...houses].filter((x) => x)) expect(layoutOf(id!), id!).toBeTruthy();
  });

  it('opens all twelve signs and all twelve houses in a full grimoire (made up)', () => {
    const words = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth', 'eleventh', 'twelfth'];
    const full = (folder: string) =>
      folder === 'astrology/signs' ? sky.chart.signs.map((sg) => ({ id: `astrology/signs/${sg.name.toLowerCase()}`, title: sg.name }))
        : folder === 'astrology/houses' ? words.map((w, i) => ({ id: `astrology/houses/${w}`, title: `The ${w} house`, number: i + 1 }))
          : [];
    const signs = sky.chart.signs.map((_, index) => wheelPage({ kind: 'sign', index, name: '' }, sky.chart, full));
    expect(signs).toEqual(sky.chart.signs.map((sg) => `astrology/signs/${sg.name.toLowerCase()}`));
    const houses = Array.from({ length: 12 }, (_, index) => wheelPage({ kind: 'house', index }, sky.chart, full));
    expect(houses).toEqual(words.map((w) => `astrology/houses/${w}`));
    expect(new Set([...signs, ...houses]).size).toBe(24);
  });

  it('opens nothing for a body, without the theme’s pages, or with no such page', () => {
    const one = (folder: string) => (folder === 'astrology/houses' ? [{ id: 'astrology/houses/x', title: 'X', number: '3' }] : [{ id: 'astrology/signs/leo', title: ' LEO ' }]);
    const def = { ...sky.chart };
    expect(wheelPage({ kind: 'sign', index: 4, name: 'Leo' }, def, one)).toBe('astrology/signs/leo'); // case and spaces aside
    expect(wheelPage({ kind: 'house', index: 2 }, def, one)).toBe('astrology/houses/x'); // a number written as text
    expect(wheelPage({ kind: 'house', index: 3 }, def, one)).toBeNull();
    expect(wheelPage({ kind: 'sign', index: 0, name: 'Aries' }, def, one)).toBeNull();
    expect(wheelPage({ kind: 'body', id: 'sun', label: 'Sun', at: [0, 0], angle: false }, def, one)).toBeNull();
    expect(wheelPage(null, def, one)).toBeNull();
    const none = { ...sky.chart, pages: undefined };
    expect(wheelPage({ kind: 'sign', index: 4, name: 'Leo' }, none, one)).toBeNull();
    expect(wheelPage({ kind: 'house', index: 2 }, { ...sky.chart, pages: { houses: { folder: 'houses', field: '' } } }, one)).toBeNull();
  });
});

describe('a folder’s own reader style', () => {
  it('shows the Houses pictures whole, the rest of Astrology framed', async () => {
    const styles = await categoryStyles([{ category: 'astrology', action: { type: 'index', index: 'astrology' } }], async () => sky, theme, 'themes/celestial/', 'http://app.local/');
    expect(styles.get('astrology')!.bare).toBeUndefined();
    expect(styles.get('astrology/houses')!.bare).toBe(true);
    expect(styles.get('astrology/houses')!.columns).toBe(2);
    expect(styles.get('astrology/houses')!.vars['--look-paper']).toMatch(/midnight-paper/);
    expect(styles.get('astrology/signs')).toBeUndefined(); // takes the category's
  });

  it('ignores folder changes it cannot read', async () => {
    const styles = await categoryStyles([{ category: 'a', action: { type: 'index', index: 'a' } }], async () => ({ look: 'midnight', folders: { b: 3 as never, c: [] as never } }), theme, 't/', 'http://x/');
    expect([...styles.keys()]).toEqual(['a']);
  });
});

describe('the midnight look', () => {
  const look = theme.looks!.midnight;

  it('is the parchment card recolored deep blue, with silver ink and ornaments', () => {
    expect(existsSync(resolve(themeDir, look.paper!))).toBe(true);
    const c = look.colors!;
    expect(c['page-color']).toBe('#2c4070');
    expect(c.ornament).toBeTruthy();
    expect(c.gold).toBe(c.ornament);
    const lum = (hex: string) => {
      const v = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
      return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
    };
    const contrast = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
    expect(contrast(c.ink, c['page-color'])).toBeGreaterThanOrEqual(7);
    expect(contrast(c['ink-soft'], c['page-color'])).toBeGreaterThanOrEqual(4.5);
    expect(contrast(c.link, c['page-color'])).toBeGreaterThanOrEqual(4.5);
  });

  it('dresses the Astrology reader, ornaments and all, as a picture list two to a row', () => {
    const style = styleOf(sky, theme, 'themes/celestial/', 'http://app.local/');
    expect(style.columns).toBe(2);
    expect(style.vars['--ornament']).toBe(look.colors!.ornament);
    expect(style.vars['--look-paper']).toMatch(/midnight-paper\.webp/);
    const css = readFileSync(resolve(__dirname, '../src/reader.css'), 'utf8');
    expect(css).toMatch(/\.flourish \{[^}]*background: var\(--ornament, #a37a2c\)/);
    expect(css).not.toMatch(/background: #a37a2c/);
  });
});

describe('the shared glyph font', () => {
  afterEach(() => resetFontRegistry());

  it('is the theme’s, its files there, and the chart draws with it', () => {
    const glyphs = theme.fonts!.find((f) => f.family === 'Astrology Glyphs')!;
    expect(sky.chart.font.family).toBe('Astrology Glyphs');
    for (const f of glyphs.files) expect(existsSync(resolve(themeDir, f.url)), f.url).toBe(true);
    expect(glyphs.files.every((f) => !!f.unicodeRange)).toBe(true);
  });

  it('is registered once, each file for its own characters', () => {
    const added: { family: string; range?: string }[] = [];
    const doc = { fonts: { add: (f: { family: string; unicodeRange?: string }) => added.push({ family: f.family, range: f.unicodeRange }) } } as unknown as Document;
    class FakeFace { constructor(public family: string, public src: string, public d: { unicodeRange?: string }) { (this as unknown as { unicodeRange?: string }).unicodeRange = d.unicodeRange; } }
    vi.stubGlobal('FontFace', FakeFace);
    registerFonts(theme.fonts!, 'themes/celestial/', doc);
    registerFonts(theme.fonts!, 'themes/celestial/', doc);
    vi.unstubAllGlobals();
    const files = theme.fonts!.flatMap((f) => f.files);
    expect(added).toHaveLength(files.length);
    expect(added.map((a) => a.range)).toEqual(files.map((f) => f.unicodeRange));
  });
});

// ---------------------------------------------------------------- live links in the notes

describe('links in the notes on the tablets and cards', () => {
  const md = [{ type: 'paragraph', text: 'See [Leo Rising](grimoire:astrology/signs/leo#leo-rising), [Fixed](grimoire:astrology/fixed-stars/regulus) and [above](#notes).' }];

  it('open the page they name, at its note, from what was focused', () => {
    const opened: [string, string | undefined, HTMLElement | null][] = [];
    const links: NoteLinks = { canOpen: (id) => id.startsWith('astrology/signs/'), open: (id, anchor, from) => opened.push([id, anchor, from]) };
    const host = document.body;
    host.replaceChildren(blocks(notesContext(document, links), md));
    const a = host.querySelector<HTMLElement>('a.ref')!;
    expect(a.textContent).toBe('Leo Rising');
    a.focus();
    a.click();
    expect(opened).toEqual([['astrology/signs/leo', 'leo-rising', a]]);
    expect(host.querySelector('.ref-later')!.textContent).toBe('Fixed'); // its pages can't open yet
    expect(host.querySelector('.ref-inert')!.textContent).toBe('above'); // a part of a page stays carved
    expect(host.querySelectorAll('a.ref')).toHaveLength(1);
  });

  it('stay carved where nothing can open them', () => {
    document.body.replaceChildren(blocks(notesContext(document, null), md));
    expect(document.querySelectorAll('a.ref')).toHaveLength(0);
    expect([...document.querySelectorAll('.ref-inert')].map((s) => (s as HTMLElement).dataset.target)).toEqual(['astrology/signs/leo#leo-rising', 'astrology/fixed-stars/regulus', '#notes']);
  });

  it('leave the tablet or card waiting beneath the reader, then give it back its focus', async () => {
    document.body.replaceChildren();
    const host = document.createElement('div');
    document.body.appendChild(host);
    const el = document.createElement('div');
    const focus = document.createElement('button');
    const link = document.createElement('a');
    link.tabIndex = 0;
    el.append(focus, link);
    host.appendChild(el);
    const piece: OverlayPiece = { el, focus, enter: async () => {}, finish: () => {}, leave: async () => {} } as unknown as OverlayPiece;
    const o = new OverlayHost(host, () => {});
    o.open(() => piece);
    await new Promise((r) => setTimeout(r, 0));
    link.focus();
    o.suspend(true);
    expect(o.suspended).toBe(true);
    expect(el.inert).toBe(true);
    expect(el.classList.contains('suspended')).toBe(true);
    expect(document.activeElement).not.toBe(link);
    o.suspend(false, link);
    expect(o.suspended).toBe(false);
    expect(el.inert).toBe(false);
    expect(document.activeElement).toBe(link);
    o.suspend(true);
    o.suspend(false, null);
    expect(document.activeElement).toBe(focus);
  });
});

// ---------------------------------------------------------------- 0.9.5 (review 2.1, 2.2, 2.3)

describe('a page opened from the natal wheel', () => {
  // The sky's chime is the wheel's only sound: the reader then opens the page with none of its own.
  const make = () => {
    document.body.replaceChildren();
    const host = document.createElement('div');
    document.body.appendChild(host);
    const played: string[] = [];
    const sections = grimoire!.sections('astrology/signs', 'Signs');
    const reader = new Reader(host, grimoire!, sections, {
      paper: 'p.png', category: 'Astrology', layout: signs, play: (s: string) => played.push(s),
    } as never, { back: () => {}, pick: () => {}, path: () => {} } as never);
    return { reader, sections, played };
  };

  it('opens with no page sound when asked to be silent', async () => {
    const { reader, sections, played } = make();
    await reader.openDirect(sections[0], 'astrology/signs/leo', false, { silent: true });
    expect(reader.open).toBe('astrology/signs/leo');
    expect(played).toEqual([]);
  });

  it('keeps its page sound everywhere else (a link in a note, a page in the list)', async () => {
    const { reader, sections, played } = make();
    await reader.openDirect(sections[0], 'astrology/signs/leo', false, { anchor: 'sun-in-leo' });
    expect(played).toEqual(['turn']);
    await reader.turnTo('astrology/signs/virgo');
    expect(played).toEqual(['turn', 'turn']);
  });
});

describe('the reader closing over the sky', () => {
  // A stand-in sky: the real setReader and link handling, over a real cartouche, without Pixi's canvas.
  const make = () => {
    document.body.replaceChildren();
    const played: string[] = [];
    const lit: (unknown)[] = [];
    const s = Object.create(Sky.prototype) as Sky & Record<string, unknown>;
    const links: CartoucheLink[] = cart.links.list.map((l) => ({ id: `astrology/${l.category}`, folder: l.category, label: l.label!, lights: l.lights ?? null }));
    Object.assign(s, {
      readerOn: false, _interactive: true, show: 1, overlay: { visible: true }, overlays: { active: false }, preparing: { active: false },
      buttonsEl: document.createElement('div'), buttons: [], pointer: null, refocusing: false, linkHover: null, chartHit: null,
      hoveredObject: null, chartLabel: document.createElement('div'), def: { sounds: {} }, audio: { play: (n: string) => played.push(n) },
      objects: [], chart: { complete: true, setHover: (h: unknown) => lit.push(h), setGroup: () => {} },
    });
    const c = new Cartouche(cart as CartoucheDef, {
      doc: document, host: document.body, art: parseArt(svg), links, birth: null,
      line: sky.chart.line, measure: roughMeasure, fonts: { plaque: 'EB Garamond', links: 'Cinzel' },
      hover: (l) => (s as unknown as { onLinkHover(l: CartoucheLink | null): void }).onLinkHover(l), pick: () => {},
    });
    Object.assign(s, { cartouche: c });
    c.setTrace(c.duration);
    c.setEnabled(true);
    return { s, c, played };
  };

  it('gives the cartouche link that opened it the keyboard focus again (Tab, Enter, Esc, Esc)', () => {
    const { s, c, played } = make();
    const signs = c.buttons[0];
    signs.focus(); // Tab to Signs
    expect(played).toEqual(['hover']);
    s.setReader(true); // Enter: the reader opens over the sky, the links take nothing
    expect(signs.disabled).toBe(true);
    expect(document.activeElement).not.toBe(signs);
    s.setReader(false, signs); // Esc, Esc: back past the page and the list
    expect(signs.disabled).toBe(false);
    expect(document.activeElement).toBe(signs);
    expect(c.active?.label).toBe('Signs');
    expect(played).toEqual(['hover']); // lit again, quietly
  });

  it('lets the wheel light only while no link is lit, keeping what it is over for after', () => {
    const { s, c } = make();
    const setHover: unknown[] = [];
    (s as unknown as { chart: { setHover(h: unknown): void } }).chart.setHover = (h) => setHover.push(h);
    const glyph = { kind: 'sign', index: 4 };
    (s as unknown as { chartHit: unknown }).chartHit = glyph;
    c.buttons[0].focus();
    expect(setHover.at(-1)).toBeNull(); // Signs' whole part outranks the wheel's hover
    c.buttons[0].blur();
    expect(setHover.at(-1)).toEqual(glyph); // and the wheel's own hover comes back
  });

  it('opens no page from a segment of the wheel until the chart has drawn in', () => {
    const { s } = make();
    const opened: string[] = [];
    const chart = (s as unknown as { chart: Record<string, unknown> }).chart;
    const leo = { kind: 'sign', index: 4 };
    Object.assign(chart, { complete: false, hit: () => leo });
    Object.assign(s, {
      overlay: { visible: true, x: 0, y: 0, scale: { x: 1 } }, def: { sounds: {}, objects: [] },
      extras: { wheel: { pageOf: () => 'astrology/signs/leo', open: (id: string) => opened.push(id) } },
    });
    const tap = (s as unknown as { onTap(x: number, y: number): void }).onTap.bind(s);
    const clickable = (s as unknown as { clickable(h: unknown): boolean }).clickable.bind(s);
    expect(clickable(leo)).toBe(false); // no hand over an undrawn segment
    tap(10, 10);
    expect(opened).toEqual([]);
    chart.complete = true;
    expect(clickable(leo)).toBe(true);
    tap(10, 10);
    expect(opened).toEqual(['astrology/signs/leo']);
  });
});

describe('the window losing focus', () => {
  it("lets go of the cartouche's pointer and keyboard links, so nothing lights again by itself", () => {
    document.body.replaceChildren();
    const hovered: (string | null)[] = [];
    const links: CartoucheLink[] = cart.links.list.map((l) => ({ id: `astrology/${l.category}`, folder: l.category, label: l.label!, lights: l.lights ?? null }));
    const c = new Cartouche(cart as CartoucheDef, {
      doc: document, host: document.body, art: parseArt(svg), links, birth: null,
      line: sky.chart.line, measure: roughMeasure, fonts: { plaque: 'EB Garamond', links: 'Cinzel' },
      hover: (l) => hovered.push(l?.label ?? null), pick: () => {},
    });
    c.setTrace(c.duration);
    c.setEnabled(true);
    const [signs, planets] = c.buttons;
    signs.focus();
    planets.dispatchEvent(new Event('pointerenter'));
    expect(c.active?.label).toBe('Planets');
    c.resetInput();
    expect(c.active).toBeNull();
    expect(hovered).toEqual(['Signs', 'Planets', null]);
    planets.dispatchEvent(new Event('pointerleave')); // late events change nothing
    expect(hovered).toEqual(['Signs', 'Planets', null]);
    signs.dispatchEvent(new Event('focus')); // the window back, the keyboard still on Signs
    expect(c.active?.label).toBe('Signs');
  });
});
