// @vitest-environment happy-dom
// The stone tablets and the body cards in the sky (0.9.2, with 0.9.3's review fixes). The notes matched to the
// chart's points, the report's order, the aspect grid, one overlay at a time, the tablets and
// the cards themselves, and the Celestial theme's data for all of it.
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SAMPLE_DB } from './sample';
import type { LookDef, SkyDef, ThemeDef } from '../src/engine/types';
import { validateChart, type NatalChart } from '../src/engine/chart/natal';
import { allNotes, chartPart, chartPoints, matchNotes, nameKey, reportOrder, signRulers, type ChartNotes, type PlacementNote } from '../src/engine/chart/notes';
import { boxHitsGrid, cellAt, cellUnder, diamond, GRID_FRAME, gridCells, gridLayout, keyGroups, orbText, pointAt, SVG_GRID, type Box } from '../src/engine/chart/grid';
import { carvedChartDef, gridView, mix, pigment, pointGlyph, readoutText } from '../src/engine/chart/carved';
import { OverlayHost, Preparing, type OverlayPiece } from '../src/engine/overlay';
import { aspectsTablet, inertContext, reportTablet, tabletFit, type TabletDeps } from '../src/engine/tablet';
import { bodyCard, cardable, cardOrder, cardPlace, type CardEntry } from '../src/engine/bodycard';
import { blocks } from '../src/engine/reader/parts';
import { PLAIN, styleOf } from '../src/engine/reader/style';

const themeDir = resolve(__dirname, '../themes/celestial');
const json = <T>(file: string): T => JSON.parse(readFileSync(resolve(themeDir, file), 'utf8')) as T;
const sky = json<SkyDef>('indexes/astrology/index.json');
const theme = json<ThemeDef>('theme.json');
const tablets = sky.tablets!;
const dbFile = SAMPLE_DB;
const database = JSON.parse(readFileSync(dbFile, 'utf8')) as Record<string, unknown>;
const astrology = () => database!.astrology as Record<string, Record<string, unknown>>;

/** The sample grimoire's chart (Alex), as compiled: it carries the other names ("Rising", "Black Moon Lilith") itself. */
function real(): NatalChart {
  const raw = structuredClone(astrology().charts['natal-chart']);
  const r = validateChart(raw);
  if (!r.chart) throw new Error(r.reason);
  return r.chart;
}
const realNotes = () => matchNotes(real(), allNotes(astrology()), signRulers(astrology()), sky.chart.signs.map((s) => s.name));

/** A small chart to change one part of at a time. */
function sample(extra: { bodies?: Record<string, unknown>[]; aspects?: Record<string, unknown>[] } = {}): NatalChart {
  const raw = {
    chart_version: 1, type: 'natal',
    bodies: extra.bodies ?? [
      { id: 'sun', name: 'Sun', sign: 'Capricorn', longitude: 280.3833, degree: 10, minute: 23, retrograde: false, source: 'a' },
      { id: 'moon', name: 'Moon', sign: 'Scorpio', longitude: 223.3167, degree: 13, minute: 19, retrograde: false, source: 'a' },
      { id: 'mars', name: 'Mars', sign: 'Aquarius', longitude: 327.9833, degree: 27, minute: 59, retrograde: false, source: 'a' },
      { id: 'saturn', name: 'Saturn', sign: 'Taurus', longitude: 40.4, degree: 10, minute: 24, retrograde: true, source: 'a' },
    ],
    angles: [
      { id: 'ascendant', name: 'Ascendant', also_called: ['Rising'], sign: 'Aries', longitude: 23.9333, degree: 23, minute: 56 },
      { id: 'midheaven', name: 'Midheaven', sign: 'Capricorn', longitude: 279.45, degree: 9, minute: 27 },
    ],
    // the sample grimoire's made-up chart (Alex), cut down
    houses: [23.93, 60.95, 81.87, 99.45, 118.87, 147.43, 203.93, 240.95, 261.87, 279.45, 298.87, 327.43].map((longitude, i) => ({ house: i + 1, longitude })),
    aspects: extra.aspects ?? [
      { a: 'sun', b: 'saturn', aspect: 'trine', orb: 0.02, source: 'a' },
      { a: 'saturn', b: 'moon', aspect: 'opposition', orb: 2.93, source: 'a' },
      { a: 'sun', b: 'midheaven', aspect: 'conjunction', orb: 0.92, source: 'a' },
    ],
  };
  const r = validateChart(raw);
  if (!r.chart) throw new Error(r.reason);
  return r.chart;
}

const fold = (text: string) => ({ type: 'collapsible', label: 'In my chart', chart: true, blocks: [{ type: 'paragraph', text }] });
const note = (heading: string, placement: Record<string, unknown>, chart = true, page = 'astrology/signs/x'): PlacementNote => ({
  page, anchor: nameKey(heading).replace(/ /g, '-'), heading, blocks: [{ type: 'paragraph', text: 'About it.' }, ...(chart ? [fold(`My ${heading}.`)] : [])],
  body: placement.body as string, sign: (placement.sign as string) ?? null, rules: (placement.rules as number) ?? null, person: (placement.person as string) ?? null,
});
const signNames = ['Aries', 'Taurus', 'Gemini', 'Cancer', 'Leo', 'Virgo', 'Libra', 'Scorpio', 'Sagittarius', 'Capricorn', 'Aquarius', 'Pisces'];
const rulers = new Map([['leo', ['sun']], ['virgo', ['mercury']], ['libra', ['venus']], ['aquarius', ['saturn', 'uranus']], ['pisces', ['jupiter', 'neptune']], ['aries', ['mars']], ['taurus', ['venus']], ['gemini', ['mercury']], ['cancer', ['moon']], ['scorpio', ['mars', 'pluto']], ['sagittarius', ['jupiter']], ['capricorn', ['saturn']]]);

// ---------------------------------------------------------------- notes and the chart
describe('matching notes to the chart', () => {
  it('finds a sign note for each of the sample chart\'s points on a sample sign page, and none for the rest', () => {
    const chart = real(), m = realNotes();
    expect(chartPoints(chart)).toHaveLength(20);
    // Capricorn holds the Sun, Mercury, Juno and the Midheaven; Scorpio the Moon; Leo Pallas and the North Node.
    expect([...m.sign.keys()].sort()).toEqual(['juno', 'mercury', 'midheaven', 'moon', 'north-node', 'pallas', 'sun']);
    expect(m.sign.get('midheaven')!.heading).toBe('Capricorn Midheaven');
    expect(m.sign.get('north-node')!.heading).toBe('North Node in Leo');
    expect(m.log).toEqual([]);
  });

  it('finds the Ascendant and Lilith by their other names, and both open a card', () => {
    const chart = sample({
      bodies: [
        { id: 'sun', name: 'Sun', sign: 'Capricorn', longitude: 280.3833, degree: 10, minute: 23, retrograde: false },
        { id: 'lilith', name: 'Lilith', also_called: ['Black Moon Lilith'], sign: 'Sagittarius', longitude: 254.5, degree: 14, minute: 30, retrograde: false },
      ],
      aspects: [],
    });
    expect(chart.bodies.find((b) => b.id === 'lilith')!.alsoCalled).toEqual(['Black Moon Lilith']);
    const m = matchNotes(chart, [note('Aries Rising', { body: 'Rising', sign: 'Aries' }), note('Black Moon Lilith in Sagittarius', { body: 'Black Moon Lilith', sign: 'Sagittarius' })], rulers, signNames);
    expect(m.sign.get('ascendant')!.heading).toBe('Aries Rising');
    expect(m.sign.get('lilith')!.heading).toBe('Black Moon Lilith in Sagittarius');
    expect(m.log).toEqual([]);
    expect(cardable(m.sign.get('ascendant'))).toBe(true);
    expect(cardable(m.sign.get('lilith'))).toBe(true);
    expect(cardOrder(chartPoints(chart)).filter((id) => cardable(m.sign.get(id)))).toEqual(expect.arrayContaining(['ascendant', 'lilith']));
  });

  it('attaches the sample\'s house note to its body, passing the ruler check (Capricorn on the 10th, ruled by Saturn)', () => {
    const m = realNotes();
    const houses = Object.fromEntries([...m.houses].map(([id, ns]) => [id, ns.map((n) => n.rules)]));
    expect(houses).toEqual({ saturn: [10] });
  });

  it('matches by name ignoring case and spacing, and needs the sign the chart gives', () => {
    const m = matchNotes(sample(), [note('Sun in Capricorn', { body: '  sUN ', sign: 'capricorn' }), note('Mars in Leo', { body: 'Mars', sign: 'Leo' })], rulers);
    expect(m.sign.get('sun')?.heading).toBe('Sun in Capricorn');
    expect(m.sign.has('mars')).toBe(false);
    expect(m.log.join('\n')).toContain('the chart puts Mars in Aquarius');
  });

  it('never matches a note about another person, and keeps those in body order, sign notes first', () => {
    const notes = [
      note("Lover's Moon in Aquarius", { body: 'Moon', sign: 'Aquarius', person: 'lover' }),
      note("Lover's Sun Ruling the 3rd", { body: 'Sun', rules: 3, person: 'lover' }),
      note("Lover's Sun in Sagittarius", { body: 'Sun', sign: 'Sagittarius', person: 'lover' }),
    ];
    const m = matchNotes(sample(), notes, rulers);
    expect(m.sign.size).toBe(0);
    expect(m.houses.size).toBe(0);
    expect(m.synastry.map((n) => n.heading)).toEqual(["Lover's Sun in Sagittarius", "Lover's Sun Ruling the 3rd", "Lover's Moon in Aquarius"]);
  });

  it('keeps the sample\'s synastry note apart from the chart\'s own notes', () => {
    const m = realNotes();
    expect(m.synastry.map((n) => n.heading)).toEqual(["Lover's Moon in Capricorn"]);
    expect([...m.sign.values()].some((n) => n.person)).toBe(false);
  });

  it('drops a note whose name fits two points, and a point with two sign notes uses neither', () => {
    const chart = sample({
      bodies: [
        { id: 'sun', name: 'Sun', sign: 'Cancer', longitude: 100, degree: 10, minute: 0, retrograde: false },
        { id: 'sun2', name: 'Sol', also_called: ['Sun'], sign: 'Cancer', longitude: 98, degree: 8, minute: 0, retrograde: false },
        { id: 'moon', name: 'Moon', sign: 'Gemini', longitude: 70, degree: 10, minute: 0, retrograde: false },
      ],
      aspects: [],
    });
    const m = matchNotes(chart, [note('Sun in Cancer', { body: 'Sun', sign: 'Cancer' }), note('Moon in Gemini', { body: 'Moon', sign: 'Gemini' }), note('Moon in Gemini again', { body: 'moon', sign: 'Gemini' })], rulers);
    expect(m.sign.has('sun')).toBe(false);
    expect(m.sign.has('sun2')).toBe(false);
    expect(m.sign.has('moon')).toBe(false);
    expect(m.log.join('\n')).toMatch(/names 2 chart points/);
    expect(m.log.join('\n')).toMatch(/2 sign notes for moon/);
  });

  it('keeps a house note only for a house its body rules in this chart, unchecked when the sign names no rulers', () => {
    // House 10's cusp is in Capricorn (Saturn rules it); house 1's in Aries (Mars, not the Sun).
    const notes = [note('Saturn Ruling the 10th', { body: 'Saturn', rules: 10 }, true, 'astrology/houses/tenth'), note('Sun Ruling the 1st', { body: 'Sun', rules: 1 }, true, 'astrology/houses/first')];
    const m = matchNotes(sample(), notes, rulers, signNames);
    expect(m.houses.get('saturn')?.map((n) => n.rules)).toEqual([10]);
    expect(m.houses.has('sun')).toBe(false);
    expect(m.log.join('\n')).toContain("Sun doesn't rule house 1");
    const open = matchNotes(sample(), notes, new Map(), signNames);
    expect(open.houses.get('sun')?.map((n) => n.rules)).toEqual([1]);
    expect(open.log.join('\n')).toContain('kept unchecked');
  });

  it('uses neither of two notes for one body and one house', () => {
    const notes = [note('Saturn Ruling the 10th', { body: 'Saturn', rules: 10 }), note('Saturn Ruling the 10th, again', { body: 'Saturn', rules: 10 })];
    const m = matchNotes(sample(), notes, rulers, signNames);
    expect(m.houses.has('saturn')).toBe(false);
    expect(m.log.join('\n')).toMatch(/2 notes for saturn ruling house 10/);
  });

  it('loads a chart with no other names, and ignores other names that are not a list of words', () => {
    const plain = sample({ bodies: [{ id: 'sun', name: 'Sun', longitude: 100, degree: 10, minute: 0, retrograde: false }], aspects: [] });
    expect(plain.bodies[0].alsoCalled).toEqual([]);
    const odd = sample({ bodies: [{ id: 'sun', name: 'Sun', also_called: 'Sol', longitude: 100, degree: 10, minute: 0, retrograde: false }, { id: 'moon', name: 'Moon', also_called: ['Luna', 4, '', 'Luna'], longitude: 70, degree: 10, minute: 0, retrograde: false }], aspects: [] });
    expect(odd.bodies[0].alsoCalled).toEqual([]);
    expect(odd.bodies[1].alsoCalled).toEqual(['Luna']);
  });

  it('finds a note\'s "In my chart" part, and none in a note without one', () => {
    expect(chartPart(note('Sun in Cancer', { body: 'Sun', sign: 'Cancer' }))?.label).toBe('In my chart');
    expect(chartPart(note('Sun in Cancer', { body: 'Sun', sign: 'Cancer' }, false))).toBeNull();
  });

  it('finds the "In my chart" part of every sample sign note', () => {
    for (const n of realNotes().sign.values()) expect(chartPart(n), n.heading).toBeTruthy();
  });
});

describe("the report's order", () => {
  it('runs Sun, Moon, Ascendant, Midheaven, then the chart\'s order, each sign note before its house notes', () => {
    const order = reportOrder(real(), realNotes(), tablets.report.lead).map((e) => e.note.heading);
    // No Ascendant note in the sample, so the lead runs Sun, Moon, Midheaven; Saturn's house note comes in Saturn's place.
    expect(order).toEqual(['Sun in Capricorn', 'Moon in Scorpio', 'Capricorn Midheaven', 'Mercury in Capricorn', 'Juno in Capricorn', 'Pallas in Leo', 'Saturn Ruling the 10th', 'North Node in Leo']);
  });

  it('runs a full report on made-up notes: two house notes for one body in house order, each after its sign note', () => {
    // The sample grimoire has one house note; this covers a body ruling several houses.
    // In the made-up chart, Capricorn is on the 10th and 11th (Saturn) and Aries on the 1st (Mars).
    const notes = [
      note('Saturn Ruling the 11th', { body: 'Saturn', rules: 11 }, true, 'astrology/houses/eleventh'),
      note('Mars in Aquarius', { body: 'Mars', sign: 'Aquarius' }),
      note('Saturn Ruling the 10th', { body: 'Saturn', rules: 10 }, true, 'astrology/houses/tenth'),
      note('Moon in Scorpio', { body: 'Moon', sign: 'Scorpio' }),
      note('Mars Ruling the 1st', { body: 'Mars', rules: 1 }, true, 'astrology/houses/first'),
      note('Saturn in Taurus', { body: 'Saturn', sign: 'Taurus' }),
      note('Aries Rising', { body: 'Rising', sign: 'Aries' }),
      note('Sun in Capricorn', { body: 'Sun', sign: 'Capricorn' }),
      note('Capricorn Midheaven', { body: 'Midheaven', sign: 'Capricorn' }),
    ];
    const m = matchNotes(sample(), notes, rulers, signNames);
    expect(m.log).toEqual([]);
    expect(Object.fromEntries([...m.houses].map(([id, ns]) => [id, ns.map((n) => n.rules)]))).toEqual({ mars: [1], saturn: [10, 11] });
    expect(reportOrder(sample(), m, tablets.report.lead).map((e) => e.note.heading)).toEqual([
      'Sun in Capricorn', 'Moon in Scorpio', 'Aries Rising', 'Capricorn Midheaven',
      'Mars in Aquarius', 'Mars Ruling the 1st', 'Saturn in Taurus', 'Saturn Ruling the 10th', 'Saturn Ruling the 11th',
    ]);
  });

  it('skips a lead id the chart lacks, and is empty with no notes', () => {
    const m = matchNotes(sample(), [note('Sun in Capricorn', { body: 'Sun', sign: 'Capricorn' }), note('Aries Rising', { body: 'Rising', sign: 'Aries' })], rulers);
    expect(reportOrder(sample(), m, ['vertex', 'ascendant', 'sun']).map((e) => e.point)).toEqual(['ascendant', 'sun']);
    const none: ChartNotes = { sign: new Map(), houses: new Map(), synastry: [], log: [] };
    expect(reportOrder(sample(), none, tablets.report.lead)).toEqual([]);
  });
});

// ---------------------------------------------------------------- the aspect grid
describe('the aspect grid', () => {
  it('has every pair of the real 20 points once, each chart aspect in its cell', () => {
    const chart = real();
    const { cells, points, conflicts } = gridCells(chart);
    expect(points).toHaveLength(20);
    expect(cells).toHaveLength(190);
    expect(new Set(cells.map((c) => [c.a, c.b].sort().join('|'))).size).toBe(190);
    expect(conflicts).toEqual([]);
    for (const a of chart.aspects) {
      const c = cells.find((x) => (x.a === a.a && x.b === a.b) || (x.a === a.b && x.b === a.a))!;
      expect(c.shown?.aspect).toBe(a.aspect);
      expect(c.shown?.orb).toBe(a.orb);
    }
    expect(cells.filter((c) => c.shown)).toHaveLength(chart.aspects.length);
  });

  it('puts a reversed pair in the same cell, and leaves pairs with no aspect empty', () => {
    const { cells } = gridCells(sample());
    const moonSaturn = cells.find((c) => c.a === 'moon' && c.b === 'saturn')!; // given as Saturn, Moon
    expect(moonSaturn.shown?.aspect).toBe('opposition');
    expect(cells.find((c) => c.a === 'sun' && c.b === 'mars')!.shown).toBeNull();
  });

  it('shows one of several records by source order, then file order, keeping the others', () => {
    const two = (recs: Record<string, unknown>[]) => gridCells(sample({ aspects: recs }), ['a', 'b']).cells.find((c) => c.a === 'sun' && c.b === 'mars')!;
    const same = two([{ a: 'sun', b: 'mars', aspect: 'sextile', orb: 3, source: 'b' }, { a: 'mars', b: 'sun', aspect: 'sextile', orb: 3.1, source: 'a' }]);
    expect(same.records.map((r) => r.source)).toEqual(['a', 'b']);
    expect(same.shown?.orb).toBe(3.1);
    expect(same.conflict).toBe(false);
    const clash = [{ a: 'sun', b: 'mars', aspect: 'square', orb: 1, source: 'b' }, { a: 'sun', b: 'mars', aspect: 'sextile', orb: 3, source: 'a' }];
    const c1 = two(clash), c2 = two([...clash].reverse());
    expect(c1.shown?.aspect).toBe('sextile');
    expect(c2.shown?.aspect).toBe('sextile'); // file order doesn't matter across sources
    expect(c1.conflict).toBe(true);
    expect(gridCells(sample({ aspects: clash })).conflicts).toHaveLength(1);
    // Within one source, the file's order breaks the tie.
    const tie = [{ a: 'sun', b: 'mars', aspect: 'square', orb: 1, source: 'a' }, { a: 'sun', b: 'mars', aspect: 'sextile', orb: 3, source: 'a' }];
    expect(two(tie).shown?.aspect).toBe('square');
    expect(two([...tie].reverse()).shown?.aspect).toBe('sextile');
  });

  it('counts only the sources it is given', () => {
    const recs = [{ a: 'sun', b: 'mars', aspect: 'sextile', orb: 3, source: 'x' }];
    expect(gridCells(sample({ aspects: recs }), ['a']).cells.some((c) => c.shown)).toBe(false);
    expect(gridCells(sample({ aspects: recs })).cells.some((c) => c.shown)).toBe(true);
  });

  it('finds the cell under a point, edges included, as the SVG lays it out', () => {
    const g = SVG_GRID, n = 20;
    expect(pointAt(g, 0)).toEqual([33, 442]);
    for (const [i, j] of [[0, 1], [0, 19], [7, 12], [18, 19]]) {
      const [x, y] = cellAt(g, i, j);
      expect(cellUnder(g, n, x, y)).toEqual([i, j]);
      // Just inside each corner of the diamond.
      for (const [px, py] of diamond(g, [x, y])) expect(cellUnder(g, n, x + (px - x) * 0.96, y + (py - y) * 0.96)).toEqual([i, j]);
    }
    // A shared edge goes to one cell, the same one every time; outside the triangle, none.
    const [x, y] = cellAt(g, 3, 5);
    const edge = cellUnder(g, n, x + g.half / 2, y + g.half / 2);
    expect(edge).toEqual(cellUnder(g, n, x + g.half / 2, y + g.half / 2));
    expect(cellUnder(g, n, 10, 10)).toBeNull();
    expect(cellUnder(g, n, ...pointAt(g, 4))).toBeNull(); // a point's own diamond is not a cell
  });

  it('groups the points as the theme lists them, the rest under "Other"', () => {
    const groups = keyGroups(['sun', 'moon', 'vertex', 'ascendant'], tablets.keys.groups, tablets.keys.other.title);
    expect(groups.map((g) => [g.title, g.ids])).toEqual([['Planets', ['sun', 'moon']], ['Points', ['ascendant']], ['Other', ['vertex']]]);
  });

  it('writes orbs as degrees and minutes', () => {
    expect(orbText(3.07)).toBe('3°04′');
    expect(orbText(0.999)).toBe('1°00′');
    expect(orbText(null)).toBe('');
  });
});

describe('the carving', () => {
  it('fades the aspect colors toward the stone, conjunction in plain carving', () => {
    expect(mix('#000000', '#ffffff', 0.5)).toBe('#808080');
    expect(pigment('square', sky.chart, tablets)).toBe(mix(sky.chart.aspects.colors.square, tablets.carve.stone, 1 - tablets.carve.pigment));
    expect(pigment('conjunction', sky.chart, tablets)).toBe(tablets.carve.ink);
  });

  it('draws the small chart in the cut\'s ink, with no glow', () => {
    const d = carvedChartDef(sky.chart, tablets);
    expect(d.glyphColor).toBe(tablets.carve.ink);
    expect(d.line.color).toBe(tablets.carve.ink);
    expect(d.line.glow).toBeUndefined();
    expect(d.center).toEqual([0, 0]);
  });

  it('carves the same cells on the tablet and in the report, and reads a hovered cell out', () => {
    const chart = real();
    const live = gridView(document, chart, sky.chart, tablets, { sources: tablets.aspects.sources, readout: true });
    const copy = gridView(document, chart, sky.chart, tablets, { sources: tablets.aspects.sources, readout: false });
    expect(copy.cells).toEqual(live.cells);
    expect(pointGlyph(sky.chart, chart, 'ascendant')).toBe('AC');
    const sunSaturn = live.cells.find((c) => c.a === 'sun' && c.b === 'saturn')!;
    expect(live.geometry).toEqual(SVG_GRID);
    expect(live.cellAt(...cellAt(live.geometry, sunSaturn.i, sunSaturn.j))).toBe(sunSaturn);
    live.hover(sunSaturn);
    const lines = [...live.svg.querySelectorAll('.grid-readout text')].map((t) => t.textContent);
    expect(lines).toEqual(['Sun △ Saturn', `Trine · orb ${orbText(sunSaturn.shown!.orb)}`]);
    live.hover(live.cells.find((c) => !c.shown)!);
    expect(live.svg.querySelectorAll('.grid-readout text')).toHaveLength(0);
    expect(copy.svg.querySelector('.grid-readout')).toBeNull();
  });

  it('names the sources in the readout when two agree, and the others when they disagree', () => {
    const chart = sample({ aspects: [{ a: 'sun', b: 'mars', aspect: 'sextile', orb: 3, source: 'a' }, { a: 'sun', b: 'mars', aspect: 'sextile', orb: 3, source: 'b' }, { a: 'sun', b: 'moon', aspect: 'square', orb: 1, source: 'a' }, { a: 'sun', b: 'moon', aspect: 'trine', orb: 2, source: 'b' }] });
    const v = gridView(document, chart, sky.chart, tablets, { sources: ['a', 'b'], readout: true });
    const say = (a: string, b: string) => { v.hover(v.cells.find((c) => c.a === a && c.b === b)!); return [...v.svg.querySelectorAll('.grid-readout text')].map((t) => t.textContent); };
    expect(say('sun', 'mars')).toEqual(['Sun ⚹ Mars', 'Sextile · orb 3°00′', 'from a, b']);
    expect(say('sun', 'moon')).toEqual(['Sun □ Moon', 'Square · orb 1°00′ (a)', 'Trine · orb 2°00′ (b)']);
  });

  it('shows differing orbs each with its own sources, never one orb for all', () => {
    const recs = [
      { a: 'sun', b: 'mars', aspect: 'sextile', orb: 3, source: 'a' },
      { a: 'sun', b: 'mars', aspect: 'sextile', orb: 3.1, source: 'b' },
      { a: 'sun', b: 'mars', aspect: 'sextile', orb: 3, source: 'c' },
    ];
    const chart = sample({ aspects: recs });
    const cell = gridCells(chart, ['a', 'b', 'c']).cells.find((c) => c.a === 'sun' && c.b === 'mars')!;
    const name = (id: string) => ({ sun: 'Sun', mars: 'Mars' } as Record<string, string>)[id] ?? id;
    expect(readoutText(cell, name, tablets.aspectKinds)).toEqual(['Sun ⚹ Mars', 'Sextile · orb 3°00′ (a, c)', 'Sextile · orb 3°06′ (b)']);
    // The same, rendered.
    const v = gridView(document, chart, sky.chart, tablets, { sources: ['a', 'b', 'c'], readout: true });
    v.hover(v.cells.find((c) => c.a === 'sun' && c.b === 'mars')!);
    expect([...v.svg.querySelectorAll('.grid-readout text')].map((t) => t.textContent)).toEqual(['Sun ⚹ Mars', 'Sextile · orb 3°00′ (a, c)', 'Sextile · orb 3°06′ (b)']);
    // One source, or several agreeing to the minute: one line, as before.
    expect(readoutText({ ...cell, records: [recs[0]] as never }, name, tablets.aspectKinds)).toEqual(['Sun ⚹ Mars', 'Sextile · orb 3°00′']);
  });
});

// ---------------------------------------------------------------- the grid for any number of points
/** A chart of `n` points: the angles, then the theme's known bodies, then made-up ones (they go under "Other"). */
function chartOf(n: number, unknownFirst = false): NatalChart {
  const known = ['sun', 'moon', 'mercury', 'venus', 'mars', 'vesta', 'juno', 'ceres', 'pallas', 'jupiter', 'saturn', 'chiron', 'uranus', 'neptune', 'pluto', 'eris', 'lilith', 'north-node'];
  const unknown = Array.from({ length: 40 }, (_, i) => `extra-${i + 1}`);
  const ids = (unknownFirst ? [...unknown, ...known] : [...known, ...unknown]).slice(0, Math.max(0, n - 2));
  const bodies = ids.map((id, i) => ({ id, name: id.replace(/^./, (c) => c.toUpperCase()), sign: 'Aries', longitude: (i * 13.7) % 360, degree: 1, minute: 0, retrograde: false, source: 'a' }));
  const aspects = ids.slice(1).map((id, i) => ({ a: ids[i], b: id, aspect: ['trine', 'square', 'sextile'][i % 3], orb: 1.5, source: 'a' }));
  return sample({ bodies, aspects });
}

describe('the grid for any number of points', () => {
  const groupsOf = (chart: NatalChart) => keyGroups(gridCells(chart).points, tablets.keys.groups, tablets.keys.other.title);
  const layoutOf = (chart: NatalChart, lines = 2) => gridLayout(gridCells(chart).points.length, groupsOf(chart), tablets.keys, Object.keys(tablets.aspectKinds).length, lines);

  it('keeps the 20-point grid layout exactly (the sample chart has 20 points), keys at the theme\'s places', () => {
    const chart = real();
    const l = layoutOf(chart);
    expect(gridCells(chart).points).toHaveLength(20);
    expect(l.geometry).toEqual(SVG_GRID);
    for (const gr of l.groups) expect([gr.box[0], gr.box[1]], gr.title).toEqual(tablets.keys.groups.find((x) => x.title === gr.title)!.at);
  });

  it('stays inside the frame and clear of every key from 2 to 40 points, any number under "Other"', () => {
    for (const unknownFirst of [false, true]) {
      for (let n = 2; n <= 40; n++) {
        for (const lines of [0, 2, 5]) {
          const chart = chartOf(n, unknownFirst);
          const l = layoutOf(chart, lines);
          const g = l.geometry, tag = `${n} points${unknownFirst ? ', unknown first' : ''}, ${lines} lines`;
          expect(g.step, tag).toBeLessThanOrEqual(GRID_FRAME.maxStep + 1e-9);
          expect(g.step, tag).toBeGreaterThan(2);
          // The triangle inside the frame: the first and last diamonds and the apex cell.
          expect(g.x0 - g.half, tag).toBeGreaterThanOrEqual(GRID_FRAME.margin - 1e-6);
          expect(g.x0 + g.step * (n - 1) + g.half, tag).toBeLessThanOrEqual(GRID_FRAME.width - GRID_FRAME.margin + 1e-6);
          expect(g.base + g.half, tag).toBeLessThanOrEqual(GRID_FRAME.height);
          if (n > 1) expect(cellAt(g, 0, n - 1)[1] - g.half, tag).toBeGreaterThanOrEqual(0);
          const boxes: Box[] = [l.aspects, ...(l.readout ? [l.readout] : []), ...l.groups.map((x) => x.box)];
          for (const b of boxes) {
            expect(boxHitsGrid(g, n, b, 0), `${tag}: ${b}`).toBe(false);
            expect(b[0] >= 0 && b[1] >= 0 && b[2] <= GRID_FRAME.width && b[3] <= GRID_FRAME.height, `${tag}: ${b} in frame`).toBe(true);
          }
          for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
            const [a, b] = [boxes[i], boxes[j]];
            expect(a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3], `${tag}: ${a} / ${b}`).toBe(false);
          }
          // Every point is in exactly one key.
          expect(l.groups.flatMap((x) => x.ids).sort(), tag).toEqual(gridCells(chart).points.slice().sort());
        }
      }
    }
  });

  it('only shrinks the grid as far as it must', () => {
    const chart = chartOf(21);
    const l = layoutOf(chart);
    const g = l.geometry;
    // 20 known points + 1 other: the full width, its cells a little smaller, "Other" beside Minor Planets.
    expect(g.step * 21).toBeCloseTo(840, 1);
    expect(l.groups.find((x) => x.title === 'Other')!.ids).toEqual(['extra-1']);
    // A few more still keep the cells readable.
    expect(layoutOf(chartOf(25)).geometry.step).toBeGreaterThan(28);
  });

  it('picks the cell under the pointer with the same geometry it draws, at 25 points', () => {
    const chart = chartOf(25);
    const v = gridView(document, chart, sky.chart, tablets, { readout: true });
    const g = v.geometry;
    expect(g).not.toEqual(SVG_GRID);
    for (const c of v.cells) {
      const [x, y] = cellAt(g, c.i, c.j);
      expect(v.cellAt(x, y)).toBe(c);
      expect(cellUnder(g, v.points.length, x, y)).toEqual([c.i, c.j]);
    }
    // Every drawn cell lies inside the frame.
    for (const poly of v.svg.querySelectorAll('polygon')) {
      for (const pair of (poly.getAttribute('points') ?? '').split(' ').filter(Boolean)) {
        const [x, y] = pair.split(',').map(Number);
        expect(x).toBeGreaterThanOrEqual(0); expect(x).toBeLessThanOrEqual(GRID_FRAME.width);
        expect(y).toBeGreaterThanOrEqual(0); expect(y).toBeLessThanOrEqual(GRID_FRAME.height);
      }
    }
  });
});

// ---------------------------------------------------------------- a report still being made
describe('a report still being made', () => {
  const later = <T>() => { let done!: (v: T) => void; const p = new Promise<T>((r) => { done = r; }); return { p, done }; };

  it('opens when its chart is ready, if nothing cancelled it', async () => {
    const prep = new Preparing();
    const img = later<string>();
    const run = prep.run(() => img.p);
    expect(prep.active).toBe(true);
    img.done('chart.png');
    expect(await run).toEqual({ value: 'chart.png' });
    expect(prep.active).toBe(false);
  });

  it('never opens after Esc, Back or leaving the sky cancelled it, though its chart arrives', async () => {
    const prep = new Preparing();
    const img = later<string>();
    const opened: string[] = [];
    const open = (async () => { const r = await prep.run(() => img.p); if (r) opened.push(r.value); })();
    expect(prep.cancel()).toBe(true); // Esc: taken by the waiting report
    expect(prep.active).toBe(false);
    expect(prep.cancel()).toBe(false); // a second Esc goes on to mean Back
    img.done('chart.png');
    await open;
    expect(opened).toEqual([]);
    // The next request works as usual.
    const again = prep.run(() => Promise.resolve('chart.png'));
    expect(await again).toEqual({ value: 'chart.png' });
  });

  it('lets only the latest request open', async () => {
    const prep = new Preparing();
    const a = later<string>(), b = later<string>();
    const ra = prep.run(() => a.p), rb = prep.run(() => b.p);
    a.done('a'); b.done('b');
    expect(await ra).toBeNull();
    expect(await rb).toEqual({ value: 'b' });
  });
});

// ---------------------------------------------------------------- one overlay at a time
/** A piece whose entrance and exit end when the test says. */
function fakePiece(host: HTMLElement) {
  const el = document.createElement('div');
  const focus = document.createElement('div');
  focus.tabIndex = -1;
  const btn = document.createElement('button');
  el.append(focus, btn);
  host.appendChild(el);
  let endEnter = () => {}, endLeave = () => {};
  const calls: string[] = [];
  const piece: OverlayPiece = {
    el, focus,
    enter: () => { calls.push('enter'); return new Promise<void>((r) => { endEnter = r; }); },
    finish: () => { calls.push('finish'); endEnter(); },
    leave: () => { calls.push('leave'); return new Promise<void>((r) => { endLeave = r; }); },
    layout: () => { calls.push('layout'); },
    dispose: () => { calls.push('dispose'); el.remove(); },
  };
  return { piece, calls, btn, endEnter: () => endEnter(), endLeave: () => endLeave() };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

describe('one overlay at a time', () => {
  afterEach(() => { document.body.replaceChildren(); });

  it('blocks the scene from opening to gone, and never makes a second one', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const blocked: boolean[] = [];
    const o = new OverlayHost(host, (on) => blocked.push(on));
    const f = fakePiece(host);
    expect(o.open(() => f.piece)).toBe(true);
    expect(o.state).toBe('opening');
    expect(o.open(() => fakePiece(host).piece)).toBe(false); // while opening
    f.endEnter(); await tick();
    expect(o.state).toBe('open');
    expect(o.open(() => fakePiece(host).piece)).toBe(false); // while open
    void o.close();
    expect(o.state).toBe('closing');
    expect(o.open(() => fakePiece(host).piece)).toBe(false); // while closing
    f.endLeave(); await tick();
    expect(o.state).toBe('none');
    expect(blocked).toEqual([true, false]);
    expect(host.children).toHaveLength(0);
  });

  it('Esc during the entrance ends it and then closes; during the exit it is only swallowed', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const o = new OverlayHost(host, () => {});
    const f = fakePiece(host);
    o.open(() => f.piece);
    expect(o.escape()).toBe(true);
    await tick();
    expect(f.calls).toEqual(['enter', 'finish', 'leave']);
    expect(o.escape()).toBe(true); // closing: swallowed
    expect(f.calls.filter((c) => c === 'leave')).toHaveLength(1);
    f.endLeave(); await tick();
    expect(o.escape()).toBe(false); // nothing left: Esc means what it meant before
  });

  it('moves focus in, keeps Tab inside, and gives it back to the opener', async () => {
    const host = document.createElement('div');
    const opener = document.createElement('button');
    document.body.append(opener, host);
    opener.focus();
    const o = new OverlayHost(host, () => {});
    const f = fakePiece(host);
    o.open(() => f.piece, opener);
    expect(document.activeElement).toBe(f.piece.focus);
    f.endEnter(); await tick();
    const tab = () => { const e = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }); (document.activeElement as HTMLElement).dispatchEvent(e); return e.defaultPrevented; };
    expect(tab()).toBe(true);
    expect(f.piece.el.contains(document.activeElement)).toBe(true);
    expect(tab()).toBe(true);
    expect(f.piece.el.contains(document.activeElement)).toBe(true);
    void o.close(); f.endLeave(); await tick();
    expect(document.activeElement).toBe(opener);
  });

  it('places it again on resize while it is there, and not after', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const o = new OverlayHost(host, () => {});
    const f = fakePiece(host);
    o.open(() => f.piece);
    window.dispatchEvent(new Event('resize'));
    expect(f.calls).toContain('layout');
    f.endEnter(); await tick();
    void o.close(); f.endLeave(); await tick();
    const n = f.calls.length;
    window.dispatchEvent(new Event('resize'));
    expect(f.calls).toHaveLength(n);
  });

  it('tears down mid-animation leaving nothing behind', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const blocked: boolean[] = [];
    const o = new OverlayHost(host, (on) => blocked.push(on));
    const f = fakePiece(host);
    o.open(() => f.piece);
    o.destroy();
    expect(f.calls).toContain('dispose');
    expect(host.children).toHaveLength(0);
    expect(o.state).toBe('none');
    expect(blocked).toEqual([true, false]);
  });

  it('opens nothing, and unblocks, when the overlay cannot be made', () => {
    const host = document.createElement('div');
    const blocked: boolean[] = [];
    const o = new OverlayHost(host, (on) => blocked.push(on));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(o.open(() => { throw new Error('no'); })).toBe(false);
    warn.mockRestore();
    expect(o.state).toBe('none');
    expect(blocked).toEqual([true, false]);
  });
});

// ---------------------------------------------------------------- the tablets and the cards
const quick = { ...tablets, rise: { ms: 1, fallMs: 1, shimmer: 3 } };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('the tablets', () => {
  afterEach(() => { document.body.replaceChildren(); });

  it('fits the stone on the screen with a margin, whole', () => {
    for (const [sw, sh] of [[1920, 1080], [1280, 720], [1440, 1080], [2560, 1080]]) {
      for (const art of [tablets.aspects, tablets.report]) {
        const f = tabletFit(art.size, sw, sh);
        expect(f.x).toBeGreaterThanOrEqual(0);
        expect(f.y).toBeGreaterThanOrEqual(0);
        expect(f.x + art.size[0] * f.scale).toBeLessThanOrEqual(sw);
        expect(f.y + art.size[1] * f.scale).toBeLessThanOrEqual(sh * 0.955);
      }
    }
  });

  it('carves the report: the chart, every note in order, synastry, then the grid, with links kept but inert', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const chart = real();
    const deps: TabletDeps = { doc: document, host, themeBase: './themes/celestial/', def: quick, chartDef: sky.chart, chart, close: () => {} };
    const piece = reportTablet({ ...deps, notes: realNotes(), chartImage: 'data:image/png;base64,AA==' });
    const kids = [...piece.el.querySelector('.tablet-text')!.children];
    expect(kids[0].className).toBe('tablet-chart');
    expect(kids.at(-1)!.classList.contains('tablet-grid')).toBe(true);
    const heads = [...piece.el.querySelectorAll('.tablet-note h3')].map((h) => h.textContent);
    expect(heads).toEqual(['Sun in Capricorn', 'Moon in Scorpio', 'Capricorn Midheaven', 'Mercury in Capricorn', 'Juno in Capricorn', 'Pallas in Leo', 'Saturn Ruling the 10th', 'North Node in Leo', "Lover's Moon in Capricorn"]);
    expect(piece.el.querySelector('h2.tablet-section')?.textContent).toBe('Synastry');
    // "In my chart" stays a fold you open.
    expect(piece.el.querySelectorAll('.tablet-note details:not([open])').length).toBeGreaterThan(0);
    // Links: no anchors at all; each kept as its target.
    expect(piece.el.querySelectorAll('a')).toHaveLength(0);
    const inert = [...piece.el.querySelectorAll<HTMLElement>('.ref-inert')];
    expect(inert.length).toBeGreaterThan(0);
    for (const s of inert) expect(s.dataset.target).toBeTruthy();
    expect(piece.focus.className).toBe('tablet-scroll');
    piece.dispose();
    expect(host.children).toHaveLength(0);
  });

  it('rises, settles with its dust, lowers, and leaves nothing behind over 20 rounds', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const adds = vi.spyOn(window, 'addEventListener'), removes = vi.spyOn(window, 'removeEventListener');
    const o = new OverlayHost(host, () => {});
    const chart = real();
    const deps: TabletDeps = { doc: document, host, themeBase: './', def: quick, chartDef: sky.chart, chart, close: () => { o.escape(); } };
    for (let i = 0; i < 20; i++) {
      const make = i % 2 ? () => aspectsTablet(deps) : () => reportTablet({ ...deps, notes: realNotes(), chartImage: null });
      expect(o.open(make)).toBe(true);
      await wait(30);
      expect(o.state).toBe('open');
      if (i % 3 === 0) (host.querySelector('.tablet-backdrop') as HTMLElement).click(); else o.escape();
      await wait(30);
      expect(o.state).toBe('none');
    }
    expect(host.children).toHaveLength(0);
    const resize = (spy: typeof adds) => spy.mock.calls.filter((c) => c[0] === 'resize').length;
    expect(resize(adds)).toBe(resize(removes));
    adds.mockRestore(); removes.mockRestore();
  });

  it('lights an aspects cell under the pointer, measured in the SVG\'s own units', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const piece = aspectsTablet({ doc: document, host, themeBase: './', def: quick, chartDef: sky.chart, chart: real(), close: () => {} });
    const svg = piece.el.querySelector('svg')!;
    svg.getBoundingClientRect = () => ({ left: 100, top: 50, width: 864 * 2, height: 475 * 2, right: 0, bottom: 0, x: 100, y: 50, toJSON() {} }) as DOMRect;
    const cells = gridCells(real()).cells;
    const c = cells.find((x) => x.a === 'sun' && x.b === 'saturn')!;
    const [x, y] = cellAt(SVG_GRID, c.i, c.j);
    svg.dispatchEvent(new MouseEvent('pointermove', { clientX: 100 + x * 2, clientY: 50 + y * 2, bubbles: true }));
    expect(svg.querySelector('.grid-readout text')?.textContent).toBe('Sun △ Saturn');
    piece.dispose();
  });
});

describe('the body cards', () => {
  afterEach(() => { document.body.replaceChildren(); });
  const lookOf = (element: string) => styleOf({ look: sky.bodyCard!.looks[element] }, theme, './themes/celestial/', 'http://x/');

  it('wears its sign\'s element: fire garnet, earth emerald, water lapis, air topaz', () => {
    expect(sky.bodyCard!.looks).toEqual({ fire: 'garnet', earth: 'emerald', water: 'lapis', air: 'topaz' });
    for (const [el, look] of Object.entries(sky.bodyCard!.looks)) {
      expect(theme.looks?.[look], look).toBeTruthy();
      expect(lookOf(el).vars['--look-paper']).toContain(`looks/${look}/`);
    }
    for (const s of sky.chart.signs) expect(sky.bodyCard!.looks[s.element], s.name).toBeTruthy();
  });

  it('opens only for a note with an "In my chart" part', () => {
    expect(cardable(note('Sun in Cancer', { body: 'Sun', sign: 'Cancer' }))).toBe(true);
    expect(cardable(note('Sun in Cancer', { body: 'Sun', sign: 'Cancer' }, false))).toBe(false);
    expect(cardable(undefined)).toBe(false);
  });

  it('opens for the Midheaven too, and not for a point without a note (the sample\'s Ascendant)', () => {
    const m = realNotes();
    expect(cardable(m.sign.get('midheaven'))).toBe(true);
    expect(cardable(m.sign.get('ascendant'))).toBe(false);
  });

  it('rests centred over the chart, wholly on the screen, at every size', () => {
    for (const [sw, sh] of [[1920, 1080], [1280, 720], [1440, 1080]]) {
      for (const size of [[760, 380], [760, sh * 0.55], [sw - 32, 300]] as [number, number][]) {
        for (const centre of [[sw / 2, sh * 0.45], [0, 0], [sw, sh], [sw * 0.2, sh * 0.9]] as [number, number][]) {
          const [x, y] = cardPlace(centre, size, [sw, sh]);
          expect(x).toBeGreaterThanOrEqual(16);
          expect(y).toBeGreaterThanOrEqual(16);
          expect(x + size[0]).toBeLessThanOrEqual(sw - 16 + 1e-9);
          expect(y + size[1]).toBeLessThanOrEqual(sh - 16 + 1e-9);
        }
      }
    }
    // With room, its middle is the chart's centre.
    const [x, y] = cardPlace([960, 500], [760, 380], [1920, 1080]);
    expect([x + 380, y + 190]).toEqual([960, 500]);
  });

  it('is short and wide in the theme', () => {
    expect(sky.bodyCard!.width).toBeGreaterThan(600);
    expect(sky.bodyCard!.maxHeight).toBeLessThanOrEqual(0.6);
  });

  it('shows only the note\'s "In my chart" part, open, scrolling past its height, links inert', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const n = note('Sun in Cancer', { body: 'Sun', sign: 'Cancer' });
    (n.blocks[1] as { blocks: unknown[] }).blocks.push({ type: 'paragraph', text: 'See [Leo Rising](grimoire:astrology/signs/leo#leo-rising).' });
    let where = { glyph: [300, 300] as [number, number], centre: [960, 500] as [number, number] };
    const card = bodyCard({ doc: document, host, entries: [{ note: n, style: lookOf('water'), glyph: () => where.glyph }], start: 0, width: 760, maxHeight: 0.6, glyphFont: 'Astrology Glyphs', centre: () => where.centre, close: () => {} });
    const box = card.el.querySelector('.body-card') as HTMLElement;
    expect(box.querySelector('.body-card-heading')?.textContent).toBe('Sun in Cancer');
    expect(card.el.querySelectorAll('.body-card-arrow')).toHaveLength(0);
    expect(box.textContent).toContain('My Sun in Cancer.');
    expect(box.textContent).not.toContain('About it.');
    expect(box.querySelector('details')).toBeNull();
    expect(box.style.maxHeight).toBe('60vh');
    expect(box.classList.contains('looked')).toBe(true);
    expect(box.querySelectorAll('a')).toHaveLength(0);
    await card.enter();
    const before = box.style.transform;
    where = { glyph: [1500, 300], centre: [700, 420] };
    card.layout!();
    expect(box.style.transform).not.toBe(before);
    card.dispose();
    expect(host.children).toHaveLength(0);
    expect(PLAIN.vars).toEqual({});
  });
});

describe('turning the body cards', () => {
  afterEach(() => { document.body.replaceChildren(); vi.useRealTimers(); });
  const lookOf = (element: string) => styleOf({ look: sky.bodyCard!.looks[element] }, theme, './themes/celestial/', 'http://x/');

  it('turns clockwise round the wheel: falling longitude, wrapping, ties in their order', () => {
    expect(cardOrder([{ id: 'a', longitude: 10 }, { id: 'b', longitude: 350 }, { id: 'c', longitude: 200 }, { id: 'd', longitude: 200 }, { id: 'e', longitude: -5 }]))
      .toEqual(['e', 'b', 'c', 'd', 'a']);
  });

  it('turns clockwise through the points with notes: from the Moon, right is Pallas and left is Mercury', () => {
    const order = cardOrder(chartPoints(real())).filter((id) => cardable(realNotes().sign.get(id)));
    expect(order).toEqual(['sun', 'midheaven', 'juno', 'mercury', 'moon', 'pallas', 'north-node']);
    const i = order.indexOf('moon'), n = order.length;
    expect(order[(i + 1) % n]).toBe('pallas');
    expect(order[(i - 1 + n) % n]).toBe('mercury');
  });

  const entries = (): CardEntry[] => [
    { note: note('Sun in Cancer', { body: 'Sun', sign: 'Cancer' }), style: lookOf('water'), mark: '☉', sign: '♋', glyph: () => [100, 100] },
    { note: note('Moon in Gemini', { body: 'Moon', sign: 'Gemini' }), style: lookOf('air'), mark: '☾', sign: '♊', glyph: () => [200, 100] },
    { note: note('Ascendant in Leo', { body: 'Ascendant', sign: 'Leo' }), style: lookOf('fire'), mark: 'AC', label: true, sign: '♌', glyph: () => [300, 100] },
  ];
  const frames = async (ms: number) => { for (let t = 0; t < ms; t += 16) await new Promise((r) => setTimeout(r, 16)); };

  it('puts the body\'s glyph left and its sign\'s glyph right on the title line', () => {
    const host = document.body.appendChild(document.createElement('div'));
    const card = bodyCard({ doc: document, host, entries: entries(), start: 2, width: 760, maxHeight: 0.55, glyphFont: 'Astrology Glyphs', centre: () => [960, 500], close: () => {} });
    const title = card.el.querySelector('.body-card-title')!;
    const [left, words, right] = [...title.children] as HTMLElement[];
    expect([left.textContent, words.textContent, right.textContent]).toEqual(['AC', 'Ascendant in Leo', '♌']);
    expect(left.classList.contains('axis')).toBe(true);
    expect(left.classList.contains('label')).toBe(false); // ui.css's hover labels own that name
    expect(left.style.fontFamily).toBe('');
    expect(right.style.fontFamily).toContain('Astrology Glyphs');
    expect(left.getAttribute('aria-hidden')).toBe('true');
    card.dispose();
  });

  it('turns with the arrows and the keys, wrapping, changing look and note, once risen', async () => {
    const host = document.body.appendChild(document.createElement('div'));
    let turned = 0;
    const card = bodyCard({ doc: document, host, entries: entries(), start: 1, width: 760, maxHeight: 0.55, glyphFont: 'Astrology Glyphs', centre: () => [960, 500], close: () => {}, turned: () => { turned++; } });
    const heading = () => card.el.querySelector('.body-card-heading')!.textContent;
    const box = card.el.querySelector('.body-card') as HTMLElement;
    const [prev, next] = [...card.el.querySelectorAll<HTMLButtonElement>('.body-card-arrow')];
    expect(prev.getAttribute('aria-label')).toBe('Previous: Sun in Cancer');
    expect(next.getAttribute('aria-label')).toBe('Next: Ascendant in Leo');
    next.click(); // still rising: nothing
    expect(turned).toBe(0);
    await card.enter();
    next.click();
    await frames(400);
    expect(heading()).toBe('Ascendant in Leo');
    expect(box.style.getPropertyValue('--look-paper')).toContain('looks/garnet/');
    next.click(); // wraps
    await frames(400);
    expect(heading()).toBe('Sun in Cancer');
    card.el.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    await frames(400);
    expect(heading()).toBe('Ascendant in Leo');
    // Two quick presses land two along.
    card.el.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    card.el.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    await frames(700);
    expect(heading()).toBe('Moon in Gemini');
    expect(box.style.opacity).toBe('1');
    expect(turned).toBe(5);
    card.dispose();
    expect(host.children).toHaveLength(0);
  });
});

describe('inert links', () => {
  it('carve a link as plain words keeping its target, and never open anything', () => {
    const ctx = inertContext(document);
    const out = document.createElement('div');
    out.appendChild(blocks(ctx, [{ type: 'paragraph', text: 'See [Leo Rising](grimoire:astrology/signs/leo#leo-rising) and [the top](#top).' }]));
    expect(out.querySelectorAll('a')).toHaveLength(0);
    const spans = [...out.querySelectorAll<HTMLElement>('.ref-inert')];
    expect(spans.map((s) => s.textContent)).toEqual(['Leo Rising', 'the top']);
    for (const s of spans) expect(s.dataset.target).toBeTruthy();
  });
});

// ---------------------------------------------------------------- theme data
function imageSize(file: string): [number, number] {
  const b = readFileSync(file);
  if (b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') {
    const kind = b.toString('ascii', 12, 16);
    if (kind === 'VP8X') return [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)];
    if (kind === 'VP8L') { const n = b.readUInt32LE(21); return [1 + (n & 0x3fff), 1 + ((n >> 14) & 0x3fff)]; }
    if (kind === 'VP8 ') return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
  }
  throw new Error(`not a webp: ${file}`);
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

/** Whether a code point is in a CSS unicode-range list. */
function inRange(range: string, cp: number): boolean {
  return range.split(',').map((s) => s.trim().replace(/^U\+/i, '')).some((r) => {
    const [a, b] = r.split('-').map((h) => parseInt(h, 16));
    return cp >= a && cp <= (b ?? a);
  });
}

describe("the Celestial theme's tablets and cards", () => {
  it('names tablet art that exists, at its stated size, with the face inside it', () => {
    for (const art of [tablets.aspects, tablets.report]) {
      const file = resolve(themeDir, art.image);
      expect(existsSync(file), art.image).toBe(true);
      expect(imageSize(file)).toEqual(art.size);
      const [x, y, w, h] = art.face;
      expect(x).toBeGreaterThan(0);
      expect(y).toBeGreaterThan(0);
      expect(x + w).toBeLessThan(art.size[0]);
      expect(y + h).toBeLessThan(art.size[1]);
    }
    expect(tablets.aspects.size[0]).toBeGreaterThan(tablets.aspects.size[1]); // lying down
    expect(tablets.report.size[1]).toBeGreaterThan(tablets.report.size[0]); // standing up
  });

  it('keeps every new image at most 4096 px on a side', () => {
    const files = [tablets.aspects.image, tablets.report.image, theme.looks!.topaz.paper!, theme.looks!.topaz.fill!];
    for (const f of files) for (const side of imageSize(resolve(themeDir, f))) expect(side, f).toBeLessThanOrEqual(4096);
  });

  it('has the topaz look beside the other three, its frame and fill on disk', () => {
    const topaz = theme.looks!.topaz as LookDef;
    for (const f of [topaz.paper!, topaz.fill!]) expect(existsSync(resolve(themeDir, f)), f).toBe(true);
    expect(topaz.paperSlice).toEqual(theme.looks!.lapis.paperSlice);
  });

  it('reads well on every card look: all text passes WCAG AA on the page, body text AAA', () => {
    for (const look of Object.values(sky.bodyCard!.looks)) {
      const c = theme.looks![look].colors!;
      for (const k of ['ink', 'ink-soft', 'link', 'link-strong', 'ink-strong', 'ink-orig', 'gold', 'gold-bright', 'ink-deep']) {
        expect(contrast(c[k], c['page-color']), `${look} ${k}`).toBeGreaterThanOrEqual(4.5);
      }
      expect(contrast(c.ink, c['page-color']), look).toBeGreaterThanOrEqual(7);
    }
  });

  it('has every aspect glyph in the glyph font, and the carving readable on the stone', () => {
    for (const k of Object.values(tablets.aspectKinds)) {
      const cp = k.glyph.codePointAt(0)!;
      expect(((theme.fonts ?? []).find((f) => f.family === sky.chart.font.family)?.files ?? []).some((f) => f.unicodeRange && inRange(f.unicodeRange, cp)), k.name).toBe(true);
    }
    expect(Object.keys(tablets.aspectKinds)).toEqual(['conjunction', 'opposition', 'trine', 'square', 'sextile']);
    // The theme's mid-grey ink, read with the cut's dark and light edges.
    expect(contrast(tablets.carve.ink, tablets.carve.stone)).toBeGreaterThanOrEqual(3);
    // The pigment is faded on purpose (old paint in the cuts), but each color stays clear of the stone.
    for (const k of Object.keys(sky.chart.aspects.colors)) expect(contrast(pigment(k, sky.chart, tablets), tablets.carve.stone), k).toBeGreaterThanOrEqual(2.8);
  });

  it('puts the buttons in the strip kept for them, one for each tablet', () => {
    const strip = sky.reserved!.find((r) => r.id === 'buttons')!.rect;
    expect(sky.buttons!.map((b) => b.opens).sort()).toEqual(['aspects', 'report']);
    for (const b of sky.buttons!) {
      expect(b.at[0]).toBeGreaterThan(strip[0]);
      expect(b.at[0]).toBeLessThan(strip[0] + strip[2]);
      expect(b.at[1]).toBeGreaterThan(strip[1]);
      expect(b.at[1]).toBeLessThan(strip[1] + strip[3]);
    }
  });

  it('leads the report with chart ids, and groups the keys by chart ids only', () => {
    expect(tablets.report.lead).toEqual(['sun', 'moon', 'ascendant', 'midheaven']);
    const ids = tablets.keys.groups.flatMap((g) => g.ids);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^[a-z-]+$/);
  });
});
