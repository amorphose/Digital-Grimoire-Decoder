// Decoder 0.9.0: the flight through the home window into the sky, and the natal chart drawn
// there. The chart's lookup and checks, the wheel's geometry, the flight's math, what the
// pointer picks in the sky, and the Celestial theme's data for all of it.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SAMPLE_DB } from './sample';
import type { SceneDef, SkyDef, SkyObjectDef, ThemeDef } from '../src/engine/types';
import { cuspProblem, findChart, signPosition, validateChart, type NatalChart } from '../src/engine/chart/natal';
import { angleAt, arc, aspectLines, axes, bodyLabel, cuspLines, houseSegments, pickBody, segmentAt, segmentDistance, spreadGlyphs, wallClearance, wheelAngle, wheelPoint } from '../src/engine/chart/wheel';
import { camBetween, camRect, camTransform, easeIn, easeOut, endCam, flightPose, FlightSkip, homeCam, pushAmount, windowStars, zoomProgress, type Cam } from '../src/engine/flight';
import { hull, nearHull, skyObjectAt } from '../src/engine/skyhit';
import { fitScene } from '../src/engine/fit';
import { fontChars } from '../src/engine/titlepath';
import { woff2Chars } from './hand';
import { brotliDecompressSync } from 'node:zlib';

const themeDir = resolve(__dirname, '../themes/celestial');
const json = <T>(file: string): T => JSON.parse(readFileSync(resolve(themeDir, file), 'utf8')) as T;
const home = json<SceneDef>('scenes/home/scene.json');
const sky = json<SkyDef>('indexes/astrology/index.json');
// The chart's glyph font is the theme's (theme.json `fonts`), by family.
const glyphFiles = (json<ThemeDef>('theme.json').fonts ?? []).find((f) => f.family === sky.chart.font.family)?.files ?? [];
const vista = home.vista!;
const dbFile = SAMPLE_DB;
const database = JSON.parse(readFileSync(dbFile, 'utf8')) as Record<string, unknown>;

/** The sample grimoire's natal chart, as the database holds it. */
const realRaw = () => ((database!.astrology as Record<string, unknown>).charts as Record<string, unknown>)['natal-chart'];
const real = (): NatalChart => {
  const r = validateChart(realRaw());
  if (!r.chart) throw new Error(r.reason);
  return r.chart;
};

/** A small sound chart to change one part of at a time. */
function sample(): Record<string, unknown> {
  return {
    chart_version: 1, type: 'natal',
    bodies: [
      { id: 'sun', name: 'Sun', longitude: 280.3833, degree: 10, minute: 23, retrograde: false, source: 'a' },
      { id: 'moon', name: 'Moon', longitude: 223.3167, degree: 13, minute: 19, retrograde: false, source: 'a' },
      { id: 'saturn', name: 'Saturn', longitude: 40.4, degree: 10, minute: 24, retrograde: true, source: 'a' },
    ],
    angles: [
      { id: 'ascendant', name: 'Ascendant', longitude: 23.9333, degree: 23, minute: 56 },
      { id: 'midheaven', name: 'Midheaven', longitude: 279.45, degree: 9, minute: 27 },
    ],
    // the sample grimoire's made-up chart (Alex), cut down
    houses: [23.93, 60.95, 81.87, 99.45, 118.87, 147.43, 203.93, 240.95, 261.87, 279.45, 298.87, 327.43].map((longitude, i) => ({ house: i + 1, longitude })),
    aspects: [
      { a: 'sun', b: 'saturn', aspect: 'trine', source: 'a' },
      { a: 'sun', b: 'moon', aspect: 'sextile', source: 'b' },
      { a: 'moon', b: 'ascendant', aspect: 'sextile', source: 'a' },
    ],
  };
}

// ---------------------------------------------------------------- chart lookup and checks
describe('finding the natal chart', () => {
  const src = { category: 'astrology', folder: 'charts', id: 'natal-chart' };

  it('takes the chart the theme names', () => {
    const r = findChart({ charts: { 'natal-chart': sample(), other: { ...sample(), type: 'natal' } } }, src);
    expect(r.chart?.bodies.map((b) => b.id)).toEqual(['sun', 'moon', 'saturn']);
  });

  it('falls back to the one natal chart only when there is exactly one', () => {
    expect(findChart({ charts: { mine: sample() } }, src).chart).not.toBeNull();
    const two = findChart({ charts: { a: sample(), b: sample() } }, src);
    expect(two.chart).toBeNull();
    expect((two as { reason: string }).reason).toMatch(/2 natal charts/);
    expect(findChart({ charts: { a: { ...sample(), type: 'synastry' } } }, src).chart).toBeNull();
  });

  it('gives a reason, never a throw, when there is nothing to find', () => {
    for (const data of [undefined, null, 3, 'x', {}, { charts: [] }, { charts: null }]) {
      const r = findChart(data, src);
      expect(r.chart).toBeNull();
      expect((r as { reason: string }).reason.length).toBeGreaterThan(0);
    }
  });

  it('reads version 1, and another version only when it has the same shape', () => {
    expect(validateChart(sample()).chart?.version).toBe(1);
    expect(validateChart({ ...sample(), chart_version: 2 }).chart?.version).toBe(2);
    const broken = validateChart({ ...sample(), chart_version: 2, houses: [] });
    expect(broken.chart).toBeNull();
    expect((broken as { reason: string }).reason).toMatch(/unsupported chart version 2/);
    expect(validateChart({ ...sample(), chart_version: undefined }).chart).toBeNull();
  });

  it('gives the empty wheel for unsound cusps or angles', () => {
    const cases: [string, (c: Record<string, unknown>) => void][] = [
      ['NaN cusp', (c) => { (c.houses as { longitude: number }[])[3].longitude = NaN; }],
      ['cusp out of range', (c) => { (c.houses as { longitude: number }[])[0].longitude = 360; }],
      ['negative cusp', (c) => { (c.houses as { longitude: number }[])[5].longitude = -1; }],
      ['11 cusps', (c) => { (c.houses as unknown[]).pop(); }],
      ['a house twice', (c) => { (c.houses as { house: number }[])[2].house = 2; }],
      ['no ascendant', (c) => { (c.angles as unknown[]).shift(); }],
      ['midheaven not a number', (c) => { (c.angles as { longitude: unknown }[])[1].longitude = '24'; }],
      ['no angles', (c) => { delete c.angles; }],
    ];
    for (const [name, change] of cases) {
      const c = sample();
      change(c);
      const r = validateChart(c);
      expect(r.chart, name).toBeNull();
    }
  });

  it('rejects cusps that repeat or run out of order, as the review found', () => {
    const cusps = (c: Record<string, unknown>, list: number[]) => { c.houses = list.map((longitude, i) => ({ house: i + 1, longitude })); };
    const even = [0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330];
    const cases: [string, number[], RegExp][] = [
      ['duplicate cusp', [0, 30, 30, 90, 120, 150, 180, 210, 240, 270, 300, 330], /house 2 has no width/],
      ['swapped neighbors', [0, 60, 30, 90, 120, 150, 180, 210, 240, 270, 300, 330], /out of order/],
      ['all twelve the same', Array(12).fill(10), /no width/],
      ['backwards', [...even].reverse(), /out of order/],
    ];
    for (const [name, list, why] of cases) {
      const c = sample();
      cusps(c, list);
      const r = validateChart(c);
      expect(r.chart, name).toBeNull();
      expect((r as { reason: string }).reason, name).toMatch(why);
    }
    // in order across 0° Aries is fine, with no system named to tie it to the angles
    const c = sample();
    cusps(c, [300, 330, 0, 30, 60, 90, 120, 150, 180, 210, 240, 270]);
    expect(validateChart(c).chart).not.toBeNull();
    expect(cuspProblem([359.995, 29, 59, 89, 119, 149, 179, 209, 239, 269, 299, 329])).toBeNull();
  });

  it('ties the 1st and 10th cusps to the angles where the house system does', () => {
    const placidus = (): Record<string, unknown> => ({ ...sample(), system: { house_system: 'placidus' } });
    expect(validateChart(placidus()).chart).not.toBeNull();
    const off = placidus();
    (off.houses as { longitude: number }[])[9].longitude = 285;
    expect((validateChart(off) as { reason: string }).reason).toMatch(/10th house cusp is not on the Midheaven/);
    const asc = placidus();
    (asc.angles as { longitude: number }[])[0].longitude = 120;
    expect((validateChart(asc) as { reason: string }).reason).toMatch(/1st house cusp is not on the Ascendant/);
    // equal houses tie only the 1st; whole signs and unnamed systems aren't tied
    const equal = { ...off, system: { house_system: 'Equal' } };
    expect(validateChart(equal).chart).not.toBeNull();
    expect(validateChart({ ...asc, system: { house_system: 'whole-sign' } }).chart).not.toBeNull();
    expect(validateChart({ ...asc, system: undefined }).chart).not.toBeNull();
    // the sample's chart is Placidus, and passes
    expect(validateChart({ ...(realRaw() as object) }).chart).not.toBeNull();
  });

  it('handles bodies and aspects that are not lists', () => {
    const c = sample();
    c.bodies = { sun: { id: 'sun', longitude: 97 } };
    expect((validateChart(c) as { reason: string }).reason).toMatch(/bodies are not a list/);
    const a = sample();
    a.aspects = 'sun trine moon';
    const r = validateChart(a) as { chart: NatalChart; dropped: string[] };
    expect(r.chart.aspects).toEqual([]);
    expect(r.dropped.join(' ')).toMatch(/aspects are not a list/);
    const none = sample();
    delete none.bodies; delete none.aspects;
    expect(validateChart(none).chart!.bodies).toEqual([]);
  });

  it('drops a body with no longitude, and the aspects that need it', () => {
    const c = sample();
    (c.bodies as Record<string, unknown>[])[1].longitude = undefined;
    const r = validateChart(c);
    expect(r.chart!.bodies.map((b) => b.id)).toEqual(['sun', 'saturn']);
    expect(r.chart!.aspects.map((a) => `${a.a}-${a.b}`)).toEqual(['sun-saturn']);
    expect((r as { dropped: string[] }).dropped.join(' ')).toMatch(/moon: no longitude/);
  });

  it('drops an aspect naming a body that is not on the chart', () => {
    const c = sample();
    (c.aspects as unknown[]).push({ a: 'sun', b: 'sedna', aspect: 'trine', source: 'a' }, { a: 'sun', aspect: 'trine' });
    const r = validateChart(c);
    expect(r.chart!.aspects).toHaveLength(3);
  });

  it('keeps the angles as aspect ends', () => {
    expect(validateChart(sample()).chart!.aspects.some((a) => a.b === 'ascendant')).toBe(true);
  });
});

describe('degrees and minutes', () => {
  it('carries a rounded minute into the next degree, and 30° into the next sign', () => {
    expect(signPosition(280.3833)).toEqual({ sign: 9, degree: 10, minute: 23 });
    expect(signPosition(29 + 59.7 / 60)).toEqual({ sign: 1, degree: 0, minute: 0 });
    expect(signPosition(10 + 59.6 / 60)).toEqual({ sign: 0, degree: 11, minute: 0 });
    expect(signPosition(359.999)).toEqual({ sign: 0, degree: 0, minute: 0 });
    expect(signPosition(273.9)).toEqual({ sign: 9, degree: 3, minute: 54 });
  });

  it("uses the database's own degree and minute when they agree, else computes them", () => {
    const c = sample();
    const b = (c.bodies as Record<string, unknown>[]);
    b[0].minute = 59; // 10°59' Capricorn is far from 280.3833: not trusted
    b[1].degree = 13; b[1].minute = 19; // agrees with 223.3167
    const r = validateChart(c).chart!;
    expect(bodyLabel(r.bodies[0])).toBe('Sun 10°23′');
    expect(bodyLabel(r.bodies[1])).toBe('Moon 13°19′');
  });

  it('labels a body by name and position only', () => {
    expect(bodyLabel({ name: 'Sun', degree: 10, minute: 3 })).toBe('Sun 10°03′');
    expect(bodyLabel({ name: 'North Node', degree: 3, minute: 54 })).toBe('North Node 3°54′');
  });
});

// ---------------------------------------------------------------- wheel geometry
describe('the wheel', () => {
  it('puts the Ascendant on the left and runs counter-clockwise', () => {
    expect(wheelAngle(23.9333, 23.9333)).toBeCloseTo(180, 9);
    expect(wheelAngle(23.9333 + 90, 23.9333)).toBeCloseTo(270, 9); // below
    expect(wheelAngle(23.9333 + 180, 23.9333)).toBeCloseTo(0, 9);
    expect(wheelAngle(23.9333 - 90, 23.9333)).toBeCloseTo(90, 9); // above
    const [x, y] = wheelPoint(0, 0, 10, 180);
    expect(x).toBeCloseTo(-10, 9); expect(y).toBeCloseTo(0, 9);
    expect(wheelPoint(0, 0, 10, 270)[1]).toBeCloseTo(10, 9); // screen y runs down
    expect(angleAt(0, 0, ...wheelPoint(0, 0, 5, 123))).toBeCloseTo(123, 9);
  });

  it('puts 0° Aries on the left when there is no chart', () => {
    expect(wheelAngle(0, null)).toBe(180);
    expect(wheelAngle(90, null)).toBe(270);
  });

  it('draws the axes at their true longitudes, not at right angles', () => {
    const c = real();
    const a = axes(c);
    expect(a.ac).toBe(c.ascendant.longitude);
    expect(a.mc).toBe(c.midheaven.longitude);
    expect(arc(a.ac, a.dc)).toBeCloseTo(180, 9);
    expect(arc(a.mc, a.ic)).toBeCloseTo(180, 9);
    const between = Math.abs(wheelAngle(a.mc, a.ac) - wheelAngle(a.ac, a.ac));
    expect(Math.abs(between - 90)).toBeGreaterThan(5); // this chart's MC is far from square
  });

  it('runs each house from its cusp to the next, whatever the signs do', () => {
    const c = real();
    const h = houseSegments(c.cusps);
    expect(h).toHaveLength(12);
    const total = h.reduce((t, s) => t + arc(s.from, s.to), 0);
    expect(total).toBeCloseTo(360, 6);
    for (const s of h) expect(segmentAt(c.cusps, s.mid)).toBe(s.house - 1);
    // An intercepted sign: one whole sign inside one house, the band still 30° a sign.
    const intercepted = (realRaw() as { intercepted_signs?: string[] }).intercepted_signs ?? [];
    expect(intercepted).toEqual(['Taurus', 'Virgo', 'Scorpio', 'Pisces']);
    const signs = ['Aries', 'Taurus', 'Gemini', 'Cancer', 'Leo', 'Virgo', 'Libra', 'Scorpio', 'Sagittarius', 'Capricorn', 'Aquarius', 'Pisces'];
    for (const name of intercepted) {
      const start = signs.indexOf(name) * 30;
      const house = segmentAt(c.cusps, start + 0.01);
      expect(segmentAt(c.cusps, start + 29.99)).toBe(house);
    }
  });

  it('finds the segment across 0° Aries', () => {
    expect(segmentAt([350, 20, 100, 200], 355)).toBe(0);
    expect(segmentAt([350, 20, 100, 200], 5)).toBe(0);
    expect(segmentAt([350, 20, 100, 200], 349)).toBe(3);
    // a repeated start has no width and is never picked (it used to take the whole wheel)
    expect(segmentAt([0, 30, 30, 90], 45)).toBe(2);
    expect(segmentAt([0, 30, 30, 90], 10)).toBe(0);
    expect(segmentAt([42], 300)).toBe(0); // a lone start is the whole circle
  });
});

describe('spreading crowded glyphs', () => {
  const walls = [180, 0, 80, 260];

  it('spreads a tight cluster apart, in order, leaving the true angles alone', () => {
    const t = [200, 201.5, 203];
    const out = spreadGlyphs(t, walls, 9.5, wallClearance);
    expect(out[1] - out[0]).toBeCloseTo(9.5, 6);
    expect(out[2] - out[1]).toBeCloseTo(9.5, 6);
    expect((out[0] + out[2]) / 2).toBeGreaterThan(195);
    expect(t).toEqual([200, 201.5, 203]);
  });

  it('keeps each glyph in its own sector between two axes', () => {
    const t = [178, 179, 181, 182];
    const out = spreadGlyphs(t, walls, 9.5, wallClearance);
    expect(out[0]).toBeLessThan(180); expect(out[1]).toBeLessThan(180);
    expect(out[2]).toBeGreaterThan(180); expect(out[3]).toBeGreaterThan(180);
  });

  it('spreads a cluster across 0° as one cluster, with no glyph sent round the far side', () => {
    const t = [358.5, 359.5, 0.5, 1.5];
    const out = spreadGlyphs(t, [], 9.5);
    const offs = out.map((a) => ((a + 180) % 360) - 180); // as -180..180
    for (let i = 1; i < offs.length; i++) expect(offs[i] - offs[i - 1]).toBeCloseTo(9.5, 6);
    for (const o of offs) expect(Math.abs(o)).toBeLessThan(20);
  });

  it('leaves well-spaced glyphs where they are', () => {
    expect(spreadGlyphs([200, 220, 300], walls, 9.5, wallClearance)).toEqual([200, 220, 300]);
  });

  it('spreads the sample chart with every pair in a sector at least the gap apart, and clear of the axes', () => {
    const c = real();
    const asc = c.ascendant.longitude;
    const a = axes(c);
    const t = c.bodies.map((b) => wheelAngle(b.longitude, asc));
    const walls = [a.ac, a.dc, a.mc, a.ic].map((l) => wheelAngle(l, asc)).sort((x, y) => x - y);
    const out = spreadGlyphs(t, walls, 9.5, wallClearance);
    const sector = (x: number) => walls.filter((w) => w <= x).length % walls.length;
    const s = out.map((x, i) => ({ x, sec: sector(x), true: sector(t[i]) })).sort((p, q) => p.x - q.x);
    for (const g of s) expect(g.sec).toBe(g.true); // every glyph stays in its body's sector
    for (let i = 1; i < s.length; i++) if (s[i].sec === s[i - 1].sec) expect(s[i].x - s[i - 1].x).toBeGreaterThan(9.5 - 1e-6);
    for (const x of out) for (const w of walls) expect(Math.min(arc(x, w), arc(w, x))).toBeGreaterThan(wallClearance(w) - 1e-6);
  });
});

describe('picking a body', () => {
  it('measures the distance to a segment, ends included', () => {
    expect(segmentDistance(5, 3, [0, 0], [10, 0])).toBeCloseTo(3, 9);
    expect(segmentDistance(-4, 3, [0, 0], [10, 0])).toBeCloseTo(5, 9);
    expect(segmentDistance(1, 1, [0, 0], [0, 0])).toBeCloseTo(Math.SQRT2, 9);
  });

  it('takes a glyph first, then a tick, then nothing', () => {
    const glyphs: [number, number][] = [[0, 0], [100, 0]];
    const ticks: [number, number][][] = [[[50, 50], [50, 40], [5, 5]], [[200, 50], [200, 40], [105, 5]]];
    expect(pickBody(glyphs, ticks, 2, 1, 10, 3)).toBe(0); // on a glyph
    expect(pickBody(glyphs, ticks, 50, 46, 10, 3)).toBe(0); // on body 0's true-degree tick, far from its glyph
    expect(pickBody(glyphs, ticks, 201, 45, 10, 3)).toBe(1);
    expect(pickBody(glyphs, ticks, 101, 1, 10, 3)).toBe(1); // a glyph beats a tick passing under it
    expect(pickBody(glyphs, ticks, 150, 150, 10, 3)).toBe(-1); // to the sign or house beneath
    // the nearest tick wins, whatever the order
    const close: [number, number][][] = [[[0, 50], [0, 60]], [[2, 50], [2, 60]]];
    expect(pickBody([], close, 1.6, 55, 1, 3)).toBe(1);
    expect(pickBody([], [...close].reverse(), 1.6, 55, 1, 3)).toBe(0);
  });

  it("picks every body of the sample chart at its true degree, even where its glyph was moved", () => {
    const c = real();
    const def = sky.chart, R = def.rings, r = (k: number) => def.radius * k;
    const asc = c.ascendant.longitude, a = axes(c);
    const t = c.bodies.map((b) => wheelAngle(b.longitude, asc));
    const walls = [a.ac, a.dc, a.mc, a.ic].map((l) => wheelAngle(l, asc));
    const shown = spreadGlyphs(t, walls, def.minGap, wallClearance);
    const glyphs = shown.map((x) => wheelPoint(0, 0, r(R.glyphs), x));
    const ticks = c.bodies.map((_, i) => [wheelPoint(0, 0, r(R.ticks), t[i]), wheelPoint(0, 0, r(R.ticks - 0.022), t[i]), wheelPoint(0, 0, r(R.ticks - 0.032), shown[i])]);
    let moved = 0;
    c.bodies.forEach((_, i) => {
      const [x, y] = wheelPoint(0, 0, r(R.ticks - 0.008), t[i]); // on the tick, at the true degree
      const got = pickBody(glyphs, ticks, x, y, r(def.glyphSize * 0.75), r(0.014));
      // bodies within a degree share their tick, so either may answer; anywhere else it is this one
      const twins = c.bodies.map((q, j) => j).filter((j) => Math.min(arc(t[i], t[j]), arc(t[j], t[i])) < 1);
      expect(twins).toContain(got);
      if (Math.min(arc(t[i], shown[i]), arc(shown[i], t[i])) > 3) moved++;
    });
    expect(moved).toBeGreaterThan(0); // the sample chart does have glyphs moved off their degree
  });
});

describe('the cusp lines', () => {
  it('leaves out only the cusps an axis marks, by longitude', () => {
    const c = real(), a = axes(c), ax = [a.ac, a.dc, a.mc, a.ic];
    expect(cuspLines(c.cusps, ax)).toEqual(c.cusps.filter((_, i) => ![0, 3, 6, 9].includes(i))); // Placidus: the 1st, 4th, 7th and 10th
    const equal = Array.from({ length: 12 }, (_, i) => (a.ac + i * 30) % 360); // Equal: only the 1st and 7th sit on axes
    expect(cuspLines(equal, ax)).toEqual(equal.filter((_, i) => i !== 0 && i !== 6));
    const whole = Array.from({ length: 12 }, (_, i) => i * 30); // Whole Sign: an Ascendant mid-sign leaves every cusp its line
    expect(cuspLines(whole, [100.5, 280.5, 5.5, 185.5])).toHaveLength(12);
  });

  it('matches across 0° Aries, and only the same place, never a cusp merely near an axis', () => {
    expect(cuspLines([359.995, 10, 20], [0.004])).toEqual([10, 20]); // the same place, across the seam
    expect(cuspLines([0, 30, 60], [0.4])).toEqual([0, 30, 60]); // Whole Sign: 0° Aries cusp, Ascendant 0°24′
    expect(cuspLines([10, 20], [10 + 1 / 60])).toEqual([10, 20]); // one arcminute apart stays
    expect(cuspLines([10.0333, 20], [10.0333])).toEqual([20]);
  });
});

describe('the aspect lines', () => {
  it('draws the theme’s sources only, without the kinds it skips', () => {
    const c = validateChart(sample()).chart!;
    expect(aspectLines(c, { skip: ['conjunction'], sources: ['a'] }).map((l) => l.b)).toEqual(['saturn', 'ascendant']);
    expect(aspectLines(c, { sources: [] })).toHaveLength(3); // an empty list = every source
    expect(aspectLines(c, {})).toHaveLength(3); // no list = every source
    expect(aspectLines(c, { skip: ['sextile'] })).toHaveLength(1);
  });

  it('ends each line at the true longitudes, never the spread glyphs', () => {
    const c = validateChart(sample()).chart!;
    const [l] = aspectLines(c, { sources: ['a'] });
    expect(l.from).toBe(280.3833);
    expect(l.to).toBe(40.4);
  });

  it("matches a Cafe Astrology wheel on the sample chart: the report's aspects, no conjunctions", () => {
    const raw = realRaw() as { aspects: { a: string; b: string; aspect: string; source: string }[] };
    const want = raw.aspects.filter((x) => x.source === 'cafe-astrology' && x.aspect !== 'conjunction').map((x) => `${x.a}-${x.b}-${x.aspect}`);
    const got = aspectLines(real(), { skip: sky.chart.aspects.skip, sources: sky.chart.aspects.sources }).map((x) => `${x.a}-${x.b}-${x.aspect}`);
    expect(got).toEqual(want);
    expect(got.length).toBeGreaterThan(10);
  });

  it('puts every body, axis and aspect end of the sample chart within 0.01° of its longitude', () => {
    const c = real();
    const asc = c.ascendant.longitude;
    const lon = new Map(c.bodies.map((b) => [b.id, b.longitude]));
    lon.set('ascendant', asc); lon.set('midheaven', c.midheaven.longitude);
    for (const b of c.bodies) {
      const [x, y] = wheelPoint(0, 0, 100, wheelAngle(b.longitude, asc));
      const back = (angleAt(0, 0, x, y) - 180 + asc + 720) % 360;
      expect(Math.abs(back - b.longitude)).toBeLessThan(0.01);
    }
    for (const l of aspectLines(c, {})) {
      expect(l.from).toBe(lon.get(l.a));
      expect(l.to).toBe(lon.get(l.b));
    }
  });
});

// ---------------------------------------------------------------- flight math
describe('the flight', () => {
  const screens: [number, number][] = [[1280, 720], [1920, 1080], [1440, 1080], [2560, 1080]];

  /** The scene camera at the push-in's end, as scene.ts applies it (p = 1). */
  function pushedWorld(screen: [number, number]) {
    const [sw, sh] = screen;
    const v = fitScene(sw, sh, home.size, home.core);
    const [ox, oy, ow, oh] = vista.opening;
    const fx = ox + ow / 2, fy = oy + oh / 2;
    const zoom = (Math.max(sw / ow, sh / oh) / v.scale) * (sky.flight.through ?? 1.08);
    const s = v.scale * zoom;
    return { scale: s, x: sw / 2 - fx * s, y: sh / 2 - fy * s };
  }

  it('hands off with exactly the view the push-in shows, within a pixel', () => {
    for (const screen of screens) {
      const world = pushedWorld(screen);
      const start = homeCam(world, vista, screen);
      const pose = flightPose(vista, sky.flight, 0, screen, start);
      const t = camTransform(pose.cam, screen);
      // A vista point drawn through the scene (world ∘ placement) and through the flight camera.
      for (const [vx, vy] of [[0, 0], [806, 2068], [2048, 3998], [1200, 1500]]) {
        const sx = world.x + world.scale * (vista.at[0] + vx * vista.scale);
        const sy = world.y + world.scale * (vista.at[1] + vy * vista.scale);
        expect(Math.abs(t.x + vx * t.scale - sx)).toBeLessThan(1);
        expect(Math.abs(t.y + vy * t.scale - sy)).toBeLessThan(1);
      }
      for (const id of Object.keys(pose.shift)) expect(pose.shift[id]).toEqual([0, 0]);
    }
  });

  it('pushes in far enough that only the opening shows', () => {
    for (const screen of screens) {
      const world = pushedWorld(screen);
      const [ox, oy, ow, oh] = vista.opening;
      const left = world.x + ox * world.scale, right = world.x + (ox + ow) * world.scale;
      expect(left).toBeLessThan(0);
      expect(right).toBeGreaterThan(screen[0]);
      expect(world.y + oy * world.scale).toBeLessThan(0);
      expect(world.y + (oy + oh) * world.scale).toBeGreaterThan(screen[1]);
    }
  });

  it("ends on the sky's view, fitted as a scene", () => {
    for (const screen of screens) {
      const start = homeCam(pushedWorld(screen), vista, screen);
      const end = flightPose(vista, sky.flight, 1, screen, start).cam;
      const want = endCam(sky.flight.view, screen);
      expect(end.cx).toBeCloseTo(want.cx, 6); expect(end.cy).toBeCloseTo(want.cy, 6); expect(end.s).toBeCloseTo(want.s, 9);
      const v = fitScene(screen[0], screen[1], sky.flight.view.size, sky.flight.view.core);
      const r = camRect(end, screen);
      expect(r.x).toBeCloseTo(-v.x / v.scale, 6);
      expect(r.y).toBeCloseTo(-v.y / v.scale, 6);
    }
  });

  it('never shows past the vista on the way up, and ends with no tree or land in view', () => {
    const near = vista.layers.find((l) => l.id === 'near')!, bg = vista.layers.find((l) => l.id === 'background')!;
    // The highest tree pixel of each layer, in its own pixels (measured from the art).
    const tops: Record<string, number> = { background: 409, near: 1254 };
    for (const screen of [[1920, 1080], [1440, 1080], [1280, 720]] as [number, number][]) {
      const start = homeCam(pushedWorld(screen), vista, screen);
      for (let k = 0; k <= 1.0001; k += 0.05) {
        const p = flightPose(vista, sky.flight, k, screen, start);
        const r = camRect(p.cam, screen);
        expect(r.x).toBeGreaterThan(-1);
        expect(r.x + r.w).toBeLessThan(vista.size[0] + 1);
        expect(r.y).toBeGreaterThan(-1);
        if (k > 0.999) {
          for (const l of [near, bg]) expect(l.at[1] + tops[l.id] + p.shift[l.id][1]).toBeGreaterThan(r.y + r.h);
          expect(r.y + r.h).toBeLessThan(926 + 1000); // the plate is sky well above its mountains
        }
      }
    }
  });

  it('slides each layer by its depth, the nearest fastest, all one way', () => {
    const screen: [number, number] = [1920, 1080];
    const start = homeCam(pushedWorld(screen), vista, screen);
    let last: Record<string, number> = {};
    for (let k = 0; k <= 1.0001; k += 0.1) {
      const p = flightPose(vista, sky.flight, k, screen, start);
      for (const [id, [, dy]] of Object.entries(p.shift)) {
        if (last[id] !== undefined) expect(dy).toBeGreaterThanOrEqual(last[id] - 1e-9);
        last = { ...last, [id]: dy };
      }
      expect(p.shift.near[1]).toBeGreaterThanOrEqual(p.shift.background[1]);
      expect(p.shift['sky-lower'][1]).toBe(0);
    }
  });

  it("keeps the moon in the sky, gliding from the window's spot to its place", () => {
    const screen: [number, number] = [1920, 1080];
    const start = homeCam(pushedWorld(screen), vista, screen);
    const a = flightPose(vista, sky.flight, 0, screen, start).moon!;
    const b = flightPose(vista, sky.flight, 1, screen, start).moon!;
    expect([a.x, a.y, a.size]).toEqual(vista.moon!.at.concat(vista.moon!.size));
    expect(b.x).toBeCloseTo(sky.flight.moon!.at[0], 9);
    expect(b.y).toBeCloseTo(sky.flight.moon!.at[1], 9);
    expect(b.size).toBeCloseTo(sky.flight.moon!.size, 6);
    for (let k = 0; k <= 1.0001; k += 0.05) {
      const m = flightPose(vista, sky.flight, k, screen, start).moon!;
      expect(m.y - m.size / 2).toBeGreaterThan(0);
      expect(m.x + m.size / 2).toBeLessThan(vista.size[0]);
    }
  });

  it('keeps its path through a resize, computed afresh from the screen', () => {
    const s1: [number, number] = [1920, 1080], s2: [number, number] = [1280, 960];
    const start = homeCam(pushedWorld(s1), vista, s1);
    const p = flightPose(vista, sky.flight, 0.5, s2, start);
    const end = endCam(sky.flight.view, s2);
    const mid = camBetween(start, end, easeOut(0.5));
    expect(p.cam.cx).toBeCloseTo(mid.cx, 6);
    expect(Number.isFinite(p.cam.s)).toBe(true);
  });

  it('zooms evenly to the eye while pushing in, and fades the window stars on the way', () => {
    const zoom = 14;
    expect(pushAmount(0, zoom)).toBe(0);
    expect(pushAmount(1, zoom)).toBeCloseTo(1, 9);
    expect(zoomProgress(1 + (zoom - 1) * pushAmount(0.5, zoom), zoom)).toBeCloseTo(easeIn(0.5), 6);
    // it arrives at the hand-off still moving, and the rise leaves moving, so nothing lingers there
    const z = (t: number) => zoomProgress(1 + (zoom - 1) * pushAmount(t, zoom), zoom);
    expect((z(1) - z(0.95)) / 0.05).toBeGreaterThan(1);
    expect(easeOut(0.05) / 0.05).toBeGreaterThan(2);
    expect(easeIn(0.05) / 0.05).toBeLessThan(0.1); // and it leaves home gently
    expect(windowStars(0)).toBe(1);
    expect(windowStars(1)).toBe(0);
    expect(windowStars(0.2, [0.2, 0.6])).toBe(1);
    expect(windowStars(0.4, [0.2, 0.6])).toBeCloseTo(0.5, 6);
  });

  it('takes one skip per flight, and nothing when no flight runs', () => {
    let t = 0;
    const f = new FlightSkip(() => t, 400);
    expect(f.press()).toBe(false);
    f.begin();
    expect(f.skipping).toBe(false);
    expect(f.press()).toBe(true);
    expect(f.skipping).toBe(true);
    expect(f.press()).toBe(true); // a second press is taken and ignored, never a Back
    f.end();
    expect(f.skipping).toBe(false);
    t = 1000;
    expect(f.press()).toBe(false);
    f.begin();
    expect(f.skipping).toBe(false); // the next flight starts unskipped
  });

  it('swallows presses after a skipped flight lands until they pause, so mashing Esc never quits', () => {
    let t = 0;
    const f = new FlightSkip(() => t, 400);
    f.begin();
    expect(f.press()).toBe(true);
    t = 100;
    f.end();
    // pressed again and again, 300 ms apart, for well over the grace: all swallowed
    for (t = 400; t <= 2200; t += 300) expect(f.press()).toBe(true);
    t = 1900 + 399;
    expect(f.press()).toBe(true);
    t += 401; // a pause of over 400 ms since the last press
    expect(f.press()).toBe(false); // a Back again
    // a flight that ran to its end unskipped hands the next press straight on
    f.begin();
    t = 600;
    f.end();
    expect(f.press()).toBe(false);
  });
});

// ---------------------------------------------------------------- the sky's objects
describe('the sky objects', () => {
  const star = sky.objects.find((o) => o.kind === 'star')!;
  const tele = sky.objects.find((o) => o.kind === 'constellation') as Extract<SkyObjectDef, { kind: 'constellation' }>;

  it('picks the bright star and the telescope inside their outlines, and nothing elsewhere', () => {
    expect(skyObjectAt(sky.objects, star.kind === 'star' ? star.at[0] + 20 : 0, star.kind === 'star' ? star.at[1] : 0)?.id).toBe('fixed-stars');
    expect(skyObjectAt(sky.objects, tele.stars.hub[0], tele.stars.hub[1])?.id).toBe('observations');
    expect(skyObjectAt(sky.objects, tele.stars.tl[0] - 30, tele.stars.tl[1])?.id).toBe('observations');
    expect(skyObjectAt(sky.objects, ...sky.chart.center)).toBeNull();
    expect(skyObjectAt(sky.objects, 1800, 1100)).toBeNull();
  });

  it('never lets an object overlap the chart, so hovering one never also lights a body', () => {
    const [cx, cy] = sky.chart.center;
    for (let a = 0; a < 360; a += 2) {
      for (const r of [0.2, 0.6, 1.0]) {
        const x = cx + Math.cos((a * Math.PI) / 180) * sky.chart.radius * r;
        const y = cy + Math.sin((a * Math.PI) / 180) * sky.chart.radius * r;
        expect(skyObjectAt(sky.objects, x, y)).toBeNull();
      }
    }
  });

  it("draws the constellation's lines between its own stars only", () => {
    for (const [a, b] of tele.lines) { expect(tele.stars[a]).toBeTruthy(); expect(tele.stars[b]).toBeTruthy(); }
  });

  it('works out a hull and its margin', () => {
    const h = hull([[0, 0], [10, 0], [10, 10], [0, 10], [5, 5]]);
    expect(h).toHaveLength(4);
    expect(nearHull(h, 5, 5, 0)).toBe(true);
    expect(nearHull(h, 13, 5, 4)).toBe(true);
    expect(nearHull(h, 15, 5, 4)).toBe(false);
  });
});

// ---------------------------------------------------------------- theme data
function imageSize(file: string): [number, number] {
  const b = readFileSync(file);
  if (b.toString('ascii', 1, 4) === 'PNG') return [b.readUInt32BE(16), b.readUInt32BE(20)];
  if (b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') {
    const kind = b.toString('ascii', 12, 16);
    if (kind === 'VP8X') return [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)];
    if (kind === 'VP8L') { const n = b.readUInt32LE(21); return [1 + (n & 0x3fff), 1 + ((n >> 14) & 0x3fff)]; }
    if (kind === 'VP8 ') return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
  }
  throw new Error(`not an image: ${file}`);
}

describe("the Celestial theme's sky", () => {
  it('names only files that exist', () => {
    const base = resolve(themeDir, 'scenes/home');
    const files = [home.background, ...vista.layers.map((l) => l.image), vista.fallback!.image, vista.stars!.image, vista.moon!.image];
    for (const f of files) expect(existsSync(resolve(base, f)), f).toBe(true);
    expect(glyphFiles.length).toBeGreaterThan(0);
    for (const f of glyphFiles) expect(existsSync(resolve(themeDir, f.url)), f.url).toBe(true);
    expect(home.objects.find((o) => o.id === 'astrology')?.action).toEqual({ type: 'index', index: 'astrology' });
  });

  it('keeps every theme image at most 4096 pixels a side', () => {
    const walk = (d: string): string[] => readdirSync(d).flatMap((n) => {
      const p = resolve(d, n);
      return statSync(p).isDirectory() ? walk(p) : /\.(png|webp)$/.test(n) ? [p] : [];
    });
    const all = walk(themeDir);
    expect(all.length).toBeGreaterThan(20);
    for (const f of all) {
      const [w, h] = imageSize(f);
      expect(Math.max(w, h), f).toBeLessThanOrEqual(4096);
    }
  });

  it('fits the vista layers to its size, and the two sky pictures meet with no gap', () => {
    const base = resolve(themeDir, 'scenes/home');
    for (const l of vista.layers) {
      const [w, h] = imageSize(resolve(base, l.image));
      expect(l.at[0] + w).toBeLessThanOrEqual(vista.size[0]);
      expect(l.at[1] + h).toBeLessThanOrEqual(vista.size[1]);
    }
    const lower = vista.layers.find((l) => l.id === 'sky-lower')!, upper = vista.layers.find((l) => l.id === 'sky-upper')!;
    const [, uh] = imageSize(resolve(base, upper.image));
    expect(upper.at[1]).toBe(0);
    expect(lower.at[1]).toBeLessThan(upper.at[1] + uh); // they overlap: the upper one's feather lies over the lower
    expect(lower.at[1] + imageSize(resolve(base, lower.image))[1]).toBe(vista.size[1]);
  });

  it('covers the opening with the vista, with room to spare', () => {
    const [ox, oy, ow, oh] = vista.opening;
    const [vx, vy] = vista.at, vw = vista.size[0] * vista.scale, vh = vista.size[1] * vista.scale;
    expect(vx).toBeLessThan(ox); expect(vy).toBeLessThan(oy);
    expect(vx + vw).toBeGreaterThan(ox + ow); expect(vy + vh).toBeGreaterThan(oy + oh);
  });

  it('has a glyph in the font for every sign, body and the ℞', () => {
    const ranges = glyphFiles.flatMap((f) => (f.unicodeRange ?? '').split(',').map((r) => r.trim()).filter(Boolean)).map((r) => {
      const [a, b] = r.replace(/^U\+/i, '').split('-');
      return [parseInt(a, 16), parseInt(b ?? a, 16)];
    });
    const covered = (c: string) => ranges.some(([a, b]) => c.codePointAt(0)! >= a && c.codePointAt(0)! <= b);
    const chars = [...sky.chart.signs.map((s) => s.glyph), ...Object.values(sky.chart.glyphs), sky.chart.retrograde];
    for (const c of chars) expect(covered(c), `U+${c.codePointAt(0)!.toString(16)}`).toBe(true);
    // The theme's chosen glyphs.
    expect(sky.chart.glyphs.moon).toBe('☾');
    expect(sky.chart.glyphs.pluto).toBe('⯓');
    expect(sky.chart.glyphs.eris).toBe('⯰');
    expect(sky.chart.glyphs.uranus).toBe('♅'); // the Uranus page's own glyph, not ⛢
    expect(sky.chart.signs).toHaveLength(12);
  });

  it("draws every glyph from the font file its range sends it to", () => {
    const chars = [...sky.chart.signs.map((s) => s.glyph), ...Object.values(sky.chart.glyphs), sky.chart.retrograde];
    const files = glyphFiles.map((f) => ({
      url: f.url,
      ranges: (f.unicodeRange ?? '').split(',').map((r) => r.trim()).filter(Boolean).map((r) => r.replace(/^U\+/i, '').split('-').map((x) => parseInt(x, 16))),
      has: woff2Chars(readFileSync(resolve(themeDir, f.url)), fontChars, brotliDecompressSync),
    }));
    for (const f of files) {
      // A file's range names only characters the file draws, so none falls to a blank.
      for (const [a, b = a] of f.ranges) for (let c = a; c <= b; c++) expect(f.has.has(c), `${f.url} U+${c.toString(16)}`).toBe(true);
    }
    for (const c of chars) {
      const code = c.codePointAt(0)!;
      const owners = files.filter((f) => f.ranges.some(([a, b = a]) => code >= a && code <= b));
      expect(owners.map((f) => f.url), `U+${code.toString(16)}`).toHaveLength(1);
    }
  });

  it('has a color for every element and aspect it draws', () => {
    for (const s of sky.chart.signs) expect(sky.chart.elements[s.element]).toBeTruthy();
    for (const k of ['square', 'trine', 'sextile', 'opposition']) expect(sky.chart.aspects.colors[k]).toBeTruthy();
    // the bodies' own violet, and the lines' faint halos: wider than the line, and fainter than it
    expect(sky.chart.glyphColor).toMatch(/^#[0-9a-f]{6}$/i);
    for (const g of sky.chart.line.glow ?? []) {
      expect(g.width).toBeGreaterThan(1);
      expect(g.alpha).toBeLessThan(sky.chart.line.alpha / 3);
    }
    expect(sky.chart.hoverGlyph!.grow).toBeLessThan(0.3);
  });

  it('keeps the sky twinkles off the chart, the objects and the reserved places', () => {
    const fx = sky.effects!.find((e) => e.type === 'twinkle')!;
    const pts = fx.points as [number, number][];
    expect(pts.length).toBeGreaterThan(10);
    const [cx, cy] = sky.chart.center;
    for (const [x, y] of pts) {
      expect(Math.hypot(x - cx, y - cy)).toBeGreaterThan(sky.chart.radius);
      expect(skyObjectAt(sky.objects, x, y)).toBeNull();
      for (const r of sky.reserved ?? []) {
        const [rx, ry, rw, rh] = r.rect;
        expect(x >= rx && x <= rx + rw && y >= ry && y <= ry + rh, r.id).toBe(false);
      }
    }
  });

  it('keeps the chart, the objects and the reserved places inside the 16:9 view', () => {
    const { core } = sky.flight.view;
    const [cx, cy] = sky.chart.center, R = sky.chart.radius;
    expect(cy - R).toBeGreaterThan(core.y); expect(cy + R).toBeLessThan(core.y + core.h);
    expect(Math.abs(R * 2 / core.h - 0.7)).toBeLessThan(0.01); // 70% of the view's height
    expect(cy).toBeLessThan(core.y + core.h / 2); // a little above the middle
    for (const r of sky.reserved ?? []) {
      const [rx, ry, rw, rh] = r.rect;
      expect(ry + rh).toBeLessThanOrEqual(core.y + core.h);
      expect(rx >= 0 && rx + rw <= core.w).toBe(true);
    }
    const buttons = sky.reserved!.find((r) => r.id === 'buttons')!;
    expect(buttons.rect[1]).toBeGreaterThan(cy + R);
  });

  it('keeps the window twinkles inside the opening', () => {
    const [ox, oy, ow, oh] = vista.opening;
    for (const [x, y] of vista.stars!.twinkle!.points as [number, number][]) {
      expect(x > ox && x < ox + ow && y > oy && y < oy + oh).toBe(true);
    }
  });
});

describe('the sample grimoire', () => {
  it('has a sound natal chart where the theme looks', () => {
    const r = findChart((database!).astrology, sky.chart.source);
    expect(r.chart).not.toBeNull();
    const c = r.chart!;
    expect(c.bodies).toHaveLength(18);
    expect((r as { dropped: string[] }).dropped).toEqual([]);
    for (const b of c.bodies) expect(sky.chart.glyphs[b.id], b.id).toBeTruthy();
    expect(c.bodies.filter((b) => b.retrograde).map((b) => b.id).sort()).toEqual(['eris', 'pallas', 'pluto', 'saturn']);
  });
});

// A handy cross-check of the transform helpers.
describe('camera helpers', () => {
  it('turn a camera into a transform and a rectangle that agree', () => {
    const c: Cam = { cx: 500, cy: 300, s: 2 };
    const t = camTransform(c, [800, 600]);
    const r = camRect(c, [800, 600]);
    expect(t.x + r.x * t.scale).toBeCloseTo(0, 9);
    expect(t.y + (r.y + r.h) * t.scale).toBeCloseTo(600, 9);
  });
});
