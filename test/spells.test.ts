// @vitest-environment happy-dom
// The Spells scroll cases: the column's shape and scrolling, the metals in turn, a case's pose
// for its openness, fitting names to the plate, hovering (fast sweeps, reversing and clicking
// mid-swing, which case the pointer is on), an empty category, the README's order (and every
// other category's sections left as they were), the theme's settings and art, and the layout.
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SAMPLE_DB } from './sample';
import {
  Cases, Openness, caseY, columnLayout, fitLabel, keepPlace, metalOf, openMs, pickCase, pose, scrollStops, stepStop, visibleRange,
  type CaseMasks, type Mask, type Measure, type PlacedCase,
} from '../src/engine/cases';
import { Grimoire, sectionOf, type Entry, type GrimoireData, type IndexSection } from '../src/engine/grimoire';
import { spells } from '../src/engine/layouts/spells';
import { layoutOf } from '../src/engine/layouts';
import { buildPage } from '../src/engine/reader/page';
import type { PageContext } from '../src/engine/reader/parts';
import { Reader } from '../src/engine/reader/frame';
import type { CasesDef, SceneDef } from '../src/engine/types';

const dir = resolve(__dirname, '../themes/celestial/indexes/spells');
const def: CasesDef = JSON.parse(readFileSync(resolve(dir, 'index.json'), 'utf8'));

/** A rectangle standing in for a piece's painted shape, in frame pixels. */
const rect = (x0: number, y0: number, x1: number, y1: number): Mask => ({ hit: (x, y) => x >= x0 && x <= x1 && y >= y0 && y <= y1 });
/** The Celestial pieces' bounds, measured on the art. */
const masks: CaseMasks = { body: rect(8, 84, 949, 271), lid: rect(950, 94, 1057, 271), pin: rect(930, 83, 995, 99), mouth: rect(935, 100, 981, 268) };
const SCROLL: [number, number] = [964, 158];
const scrollMask = rect(0, 0, SCROLL[0], SCROLL[1]);

describe('the column', () => {
  it('shows five cases at 1920x1080 without scrolling, half the screen wide, spaced by the case and not the frame', () => {
    const g = columnLayout(5, { w: 1920, h: 1080 }, def);
    expect(g.max).toBe(0);
    expect(g.shows).toBe(5);
    expect(def.body[2] * g.scale).toBeCloseTo(960);
    expect(g.pitch).toBeCloseTo(def.body[3] * g.scale * (1 + def.column.gap));
    // Centered in its band, and inside it.
    const first = g.top, last = g.top + 4 * g.pitch + g.bodyH;
    expect(first).toBeGreaterThanOrEqual(g.areaTop - 1e-9);
    expect(last).toBeLessThanOrEqual(g.areaTop + g.areaH + 1e-9);
    expect(first - g.areaTop).toBeCloseTo(g.areaTop + g.areaH - last);
    expect(visibleRange(g, 5, 0)).toEqual([0, 4]);
    // The case's body is centered across the screen.
    expect(g.x + (def.body[0] + def.body[2] / 2) * g.scale).toBeCloseTo(960);
  });

  it('a sixth case scrolls, and a shorter or narrower window shows fewer', () => {
    const six = columnLayout(6, { w: 1920, h: 1080 }, def);
    expect(six.max).toBeGreaterThan(0);
    expect(six.shows).toBe(5);
    expect(columnLayout(5, { w: 1920, h: 900 }, def).max).toBeGreaterThan(0);
    expect(columnLayout(5, { w: 1280, h: 720 }, def).shows).toBeGreaterThanOrEqual(5);
    expect(columnLayout(5, { w: 1920, h: 720 }, def).shows).toBeLessThan(5);
  });

  it('never makes a case taller than the band on a very short screen', () => {
    const g = columnLayout(3, { w: 1920, h: 200 }, def);
    expect(g.bodyH).toBeLessThanOrEqual(g.areaH + 1e-9);
    expect(g.shows).toBe(1);
  });

  it('scrolls a case at a time, a column at a time, and to either end, stopping exactly at the end', () => {
    const g = columnLayout(14, { w: 1920, h: 1080 }, def);
    const stops = scrollStops(g);
    expect(stops[0]).toBe(0);
    expect(stops.at(-1)).toBeCloseTo(g.max);
    expect(stops[1]).toBeCloseTo(g.pitch);
    expect(stepStop(g, 0, 1)).toBeCloseTo(g.pitch);
    expect(stepStop(g, 0, -1)).toBe(0);
    expect(stepStop(g, 0, 2)).toBeCloseTo(g.shows * g.pitch);
    expect(stepStop(g, 0, 3)).toBeCloseTo(g.max);
    expect(stepStop(g, g.max, 1)).toBeCloseTo(g.max);
    expect(stepStop(g, g.max, -3)).toBe(0);
    // At the end, the last case sits at the band's foot.
    const last = g.top + 13 * g.pitch - g.max + g.bodyH;
    expect(last).toBeCloseTo(g.areaTop + g.areaH);
    expect(visibleRange(g, 14, g.max)![1]).toBe(13);
    // A case's frame stands above its body by the body's place in the frame.
    expect(caseY(g, def, 2, 0) + def.body[1] * g.scale).toBeCloseTo(g.top + 2 * g.pitch);
  });

  it('keeps the case at the top of the column when the window is resized', () => {
    const big = columnLayout(14, { w: 1920, h: 1080 }, def);
    const small = columnLayout(14, { w: 1280, h: 720 }, def);
    const at = 4 * big.pitch;
    expect(keepPlace(at, big, small)).toBeCloseTo(4 * small.pitch);
    expect(keepPlace(big.max, big, small)).toBeLessThanOrEqual(small.max + 1e-9);
    expect(keepPlace(at, big, columnLayout(3, { w: 1920, h: 1080 }, def))).toBe(0);
  });
});

describe('the metals and the pose', () => {
  it('takes the metals in turn down the column', () => {
    expect(def.metals.map((m) => m.id)).toEqual(['gold', 'bronze', 'silver']);
    expect([0, 1, 2, 3, 4, 5, 6].map((i) => metalOf(i, def.metals).id)).toEqual(['gold', 'bronze', 'silver', 'gold', 'bronze', 'silver', 'gold']);
  });

  it('is shut at 0 and fully open at 1: the lid at its angle, the scroll at its peek', () => {
    expect(pose(0, def)).toEqual({ lid: 0, angle: 0, scroll: 0, out: 0 });
    const open = pose(1, def);
    expect(open.lid).toBe(1);
    expect(open.angle).toBeCloseTo(def.lid.open);
    expect(open.scroll).toBe(1);
    expect(open.out).toBeCloseTo(def.scroll.peek);
  });

  it('only lets the scroll out once the lid is `after` open, at every point between', () => {
    const at = (def.lid.ms * def.scroll.after) / openMs(def);
    expect(pose(at, def).scroll).toBe(0);
    expect(pose(at, def).lid).toBeCloseTo(def.scroll.after);
    for (let t = 0; t <= 1.0001; t += 0.005) {
      const p = pose(t, def);
      if (p.scroll > 0) expect(p.lid).toBeGreaterThanOrEqual(def.scroll.after - 1e-9);
      expect(p.angle).toBeGreaterThanOrEqual(0);
      expect(p.angle).toBeLessThanOrEqual(def.lid.open + 1e-9);
    }
  });
});

describe('fitting a name to the plate', () => {
  /** Every letter as wide as 0.6 of the size. */
  const measure: Measure = (text, size) => Array.from(text).length * size * 0.6;
  const label = { minSize: 14, maxSize: 34, lines: 2 };
  const box: [number, number] = [390, 52];
  const fits = (lines: string[], size: number) => lines.every((l) => measure(l, size) <= box[0]);

  it('sets a short name on one line at the largest size that fits the plate', () => {
    const f = fitLabel('Memory Spell', box, measure, label);
    expect(f.lines).toEqual(['Memory Spell']);
    expect(f.size).toBe(Math.floor(Math.min(34, 52 / 1.12)));
    expect(f.cut).toBe(false);
  });

  it('shrinks a longer name on one line', () => {
    const f = fitLabel('Dream Request on Tin Leaf', box, measure, label);
    expect(f.lines).toHaveLength(1);
    expect(f.size).toBeLessThan(34);
    expect(f.size).toBeGreaterThanOrEqual(14);
    expect(fits(f.lines, f.size)).toBe(true);
    expect(fits(f.lines, f.size + 1)).toBe(false);
  });

  it('breaks onto two even lines below the smallest size', () => {
    const name = 'The Great Invocation of the Seven Thunders of the Mountain';
    const f = fitLabel(name, box, measure, label);
    expect(f.lines).toHaveLength(2);
    expect(f.lines.join(' ')).toBe(name);
    expect(fits(f.lines, f.size)).toBe(true);
    expect(f.cut).toBe(false);
  });

  it('ends the second line in an ellipsis as a last resort, whole letters only', () => {
    const name = 'An Exceedingly Long Spell Name That Goes On And On Well Past What Any Plate Could Ever Hold';
    const f = fitLabel(name, box, measure, label);
    expect(f.size).toBe(14);
    expect(f.lines).toHaveLength(2);
    expect(f.lines[1].endsWith('…')).toBe(true);
    expect(f.cut).toBe(true);
    expect(fits(f.lines, f.size)).toBe(true);
    // The first line is whole words, the second the next words cut short.
    expect(name.startsWith(f.lines[0] + ' ')).toBe(true);
    expect(name).toContain(f.lines[1].slice(0, -1).trim());
  });

  it('cuts a single word too long for any line, and never refuses a name', () => {
    const f = fitLabel('Abracadabraabracadabraabracadabraabracadabraabracadabra', box, measure, label);
    expect(f.lines).toHaveLength(1);
    expect(f.lines[0].endsWith('…')).toBe(true);
    expect(fits(f.lines, f.size)).toBe(true);
    expect(fitLabel('', box, measure, label).lines).toEqual(['']);
  });

  it('keeps to one line when the theme allows only one', () => {
    const f = fitLabel('The Great Invocation of the Seven Thunders of the Mountain', box, measure, { ...label, lines: 1 });
    expect(f.lines).toHaveLength(1);
    expect(f.lines[0].endsWith('…')).toBe(true);
  });
});

describe('hovering the cases', () => {
  const ms = openMs(def);

  it('opens only one case at a time, however fast the pointer sweeps across them', () => {
    const o = new Openness(14, ms);
    for (let round = 0; round < 4; round++) {
      const order = round % 2 ? [...Array(14).keys()].reverse() : [...Array(14).keys()];
      for (const i of order) {
        o.hover(i);
        for (let f = 0; f < 2; f++) {
          o.step(8);
          expect(o.opening.length).toBeLessThanOrEqual(1);
          for (let j = 0; j < 14; j++) {
            if (j !== i) expect(o.targetOf(j)).toBe(0);
            const p = pose(o.t[j], def);
            if (p.scroll > 0) expect(p.lid).toBeGreaterThanOrEqual(def.scroll.after - 1e-9);
          }
          expect(o.raised.at(-1)).toBe(i);
        }
      }
    }
    o.hover(null);
    for (let f = 0; f < 100; f++) o.step(16);
    expect(o.t.every((t) => t === 0)).toBe(true);
    expect(o.raised).toEqual([]);
  });

  it('reverses from where it is: nothing restarts, snaps or jumps', () => {
    const o = new Openness(3, ms);
    o.hover(1);
    o.step(ms * 0.5);
    expect(o.t[1]).toBeCloseTo(0.5);
    o.hover(null);
    o.step(16);
    expect(o.t[1]).toBeCloseTo(0.5 - 16 / ms);
    o.hover(1);
    o.step(16);
    expect(o.t[1]).toBeCloseTo(0.5);
    // Back and forth between two cases mid-swing: each moves by one step from where it was.
    o.hover(2);
    o.step(ms * 0.3);
    const before = [...o.t];
    o.step(10);
    expect(o.t[1]).toBeCloseTo(before[1] - 10 / ms);
    expect(o.t[2]).toBeCloseTo(before[2] + 10 / ms);
    o.hover(1);
    o.step(10);
    expect(o.t[1]).toBeCloseTo(before[1]);
    expect(o.t[2]).toBeCloseTo(before[2]);
    // The closing case stays above the rest until it has shut, under the hovered one.
    expect(o.raised).toEqual([2, 1]);
    o.hover(null);
    for (let f = 0; f < 100; f++) o.step(16);
    expect(o.raised).toEqual([]);
  });

  /** Cases 0 and 1, one above the other, at 1920x1080; case 1 at openness `t1`. */
  const pair = (t1: number) => {
    const g = columnLayout(5, { w: 1920, h: 1080 }, def);
    const placed: PlacedCase[] = [0, 1].map((i) => ({ index: i, x: g.x, y: caseY(g, def, i, 0), scale: g.scale, pose: pose(i === 1 ? t1 : 0, def), masks }));
    const at = (i: number, fx: number, fy: number) => [g.x + fx * g.scale, caseY(g, def, i, 0) + fy * g.scale] as const;
    return { g, placed, at };
  };

  it("gives the open lid and the scroll out of it to their own case, never the neighbor's", () => {
    // A point on case 1's lid, turned up into case 0's own lid.
    const { placed, at } = pair(1);
    const [px, py] = at(1, 990, 20);
    expect(masks.lid.hit(990, 20 + def.body[3] * (1 + def.column.gap))).toBe(true);
    expect(pickCase(px, py, placed, [1], def, scrollMask, SCROLL)).toBe(1);
    // Shut, the same point is case 0's.
    const shut = pair(0);
    expect(pickCase(px, py, shut.placed, [], def, scrollMask, SCROLL)).toBe(0);
    // The scroll out past the case's end belongs to it.
    const [sx, sy] = at(1, def.scroll.mouthRight + def.scroll.peek - 5, def.scroll.centerY + def.scroll.drop);
    expect(pickCase(sx, sy, placed, [1], def, scrollMask, SCROLL)).toBe(1);
    expect(pickCase(sx, sy, shut.placed, [], def, scrollMask, SCROLL)).toBeNull();
  });

  it('picks a case by its body, and nothing in the gap between cases or off to the side', () => {
    const { placed, at } = pair(0);
    expect(pickCase(...at(0, 500, 180), placed, [], def, scrollMask, SCROLL)).toBe(0);
    expect(pickCase(...at(1, 500, 180), placed, [], def, scrollMask, SCROLL)).toBe(1);
    expect(pickCase(...at(0, 500, 278), placed, [], def, scrollMask, SCROLL)).toBeNull();
    expect(pickCase(...at(0, 2, 180), placed, [], def, scrollMask, SCROLL)).toBeNull();
    expect(pickCase(...at(0, 1075, 180), placed, [], def, scrollMask, SCROLL)).toBeNull();
  });
});

/** The cases on a 1920x1080 window, risen and live, with stand-in masks. */
function liveCases(items: { id: string; title: string }[], picked: string[] = [], hovered: string[] = []) {
  document.body.replaceChildren();
  Object.defineProperty(window, 'innerWidth', { value: 1920, configurable: true });
  Object.defineProperty(window, 'innerHeight', { value: 1080, configurable: true });
  const m = new Map<string, Mask>();
  for (const metal of def.metals) { m.set(metal.body, masks.body); m.set(metal.lid, masks.lid); m.set(metal.pin, masks.pin); m.set(metal.mouth, masks.mouth); }
  m.set(def.scroll.image, scrollMask);
  const cases = new Cases(document.body, def, 'base/', items, m, SCROLL, { pick: (id) => picked.push(id), hover: (id) => hovered.push(id) }, (t, s) => Array.from(t).length * s * 0.6);
  cases.layout();
  cases.setRise(1);
  cases.interactive = true;
  return cases;
}

const five = ['Aphrodite’s Secret Name', 'Singing Voice Spell', 'Dream Request to Hermes', 'Memory Spell', 'Dream Request on Tin Leaf'].map((title, i) => ({ id: `spells/s${i}`, title }));

describe('the cases on screen', () => {
  it('engraves each name on its plate, in the metals in turn, and draws the pieces in order', () => {
    const cases = liveCases(five);
    const els = [...document.querySelectorAll<HTMLElement>('.case')];
    expect(els).toHaveLength(5);
    expect(els.map((e) => e.querySelector('.case-plate')!.textContent)).toEqual(five.map((f) => f.title));
    expect(els.map((e) => (e.querySelector('.case-body') as HTMLImageElement).getAttribute('src'))).toEqual(['base/gold-body.webp', 'base/bronze-body.webp', 'base/silver-body.webp', 'base/gold-body.webp', 'base/bronze-body.webp']);
    expect([...els[0].children].map((c) => c.className)).toEqual(['case-mouth', 'case-scroll', 'case-body', 'case-plate', 'case-lid', 'case-pin']);
    expect(cases.fits.every((f) => !f.cut)).toBe(true);
  });

  it('opens a page on a click while the lid is still moving, with no name label popping up', () => {
    const picked: string[] = [], hovered: string[] = [];
    const cases = liveCases(five, picked, hovered);
    const g = cases.layoutNow;
    const x = g.x + 500 * g.scale, y = caseY(g, def, 2, 0) + 180 * g.scale;
    cases.root.dispatchEvent(new MouseEvent('pointermove', { clientX: x, clientY: y, bubbles: true }));
    expect(hovered).toEqual(['spells/s2']);
    expect(cases.openness.hovered).toBe(2);
    expect(cases.openness.t[2]).toBeLessThan(1); // the lid has hardly started
    // The name is on the plate already: nothing else pops up.
    expect(document.querySelector('.label')).toBeNull();
    cases.root.dispatchEvent(new MouseEvent('click', { clientX: x, clientY: y, bubbles: true }));
    expect(picked).toEqual(['spells/s2']);
    // Opening the page takes the cases out of play, and the open case starts to shut.
    cases.interactive = false;
    expect(cases.openness.hovered).toBeNull();
  });

  it("keeps the top case's open lid live above the column's edge, while the faded cases beyond stay out of reach", () => {
    const picked: string[] = [];
    const many = Array.from({ length: 14 }, (_, i) => ({ id: `spells/m${i}`, title: `Spell ${i + 1}` }));
    const cases = liveCases(many, picked);
    const g = cases.layoutNow;
    expect(g.max).toBeGreaterThan(0);
    const move = (x: number, y: number) => cases.root.dispatchEvent(new MouseEvent('pointermove', { clientX: x, clientY: y, bubbles: true }));
    // A point on the first case's lid, turned fully up: above the band.
    const lx = g.x + 990 * g.scale, ly = caseY(g, def, 0, 0) + 20 * g.scale;
    expect(ly).toBeLessThan(g.areaTop - g.gap);
    expect(cases.pickAt(lx, ly)).toBeNull(); // shut, there is nothing there
    move(g.x + 500 * g.scale, caseY(g, def, 0, 0) + 180 * g.scale);
    expect(cases.openness.hovered).toBe(0);
    cases.openness.step(openMs(def));
    expect(cases.openness.t[0]).toBe(1);
    move(lx, ly);
    expect(cases.openness.hovered).toBe(0);
    cases.root.dispatchEvent(new MouseEvent('click', { clientX: lx, clientY: ly, bubbles: true }));
    expect(picked).toEqual(['spells/m0']);
    // The case fading past the foot of the column can't be hovered or clicked.
    const fx = g.x + 500 * g.scale, fy = caseY(g, def, g.shows, 0) + 180 * g.scale;
    expect(fy).toBeGreaterThan(g.areaTop + g.areaH + g.gap);
    expect(cases.pickAt(fx, fy)).toBeNull();
  });

  it('lets the open case go when the window loses focus or the column scrolls', () => {
    const many = Array.from({ length: 14 }, (_, i) => ({ id: `spells/m${i}`, title: `Spell ${i + 1}` }));
    const cases = liveCases(many);
    const g = cases.layoutNow;
    const hover = () => cases.root.dispatchEvent(new MouseEvent('pointermove', { clientX: g.x + 500 * g.scale, clientY: caseY(g, def, 1, cases.scrolled) + 180 * g.scale, bubbles: true }));
    hover();
    expect(cases.openness.hovered).toBe(1);
    window.dispatchEvent(new Event('blur'));
    expect(cases.openness.hovered).toBeNull();
    hover();
    cases.scroll(1);
    expect(cases.openness.hovered).toBeNull();
    expect(cases.scrolled).toBeCloseTo(g.pitch);
    cases.scroll(3);
    expect(cases.scrolled).toBeCloseTo(g.max);
  });

  it('does nothing while it is not in play', () => {
    const picked: string[] = [];
    const cases = liveCases(five, picked);
    cases.interactive = false;
    const g = cases.layoutNow;
    cases.root.dispatchEvent(new MouseEvent('click', { clientX: g.x + 500 * g.scale, clientY: caseY(g, def, 0, 0) + 180 * g.scale, bubbles: true }));
    cases.scroll(1);
    expect(picked).toEqual([]);
    expect(cases.root.inert).toBe(true);
  });
});

describe('an empty category', () => {
  it('shows the empty label and Back, with no cases, no scrolling and nothing to pick', () => {
    const picked: string[] = [];
    const cases = liveCases([], picked);
    expect(document.querySelectorAll('.case')).toHaveLength(0);
    expect(document.querySelector('.cases-empty')!.textContent).toBe('No spells yet');
    expect(cases.layoutNow.max).toBe(0);
    expect(scrollStops(cases.layoutNow)).toEqual([0]);
    expect(cases.pickAt(960, 540)).toBeNull();
    cases.scroll(1);
    expect(cases.scrolled).toBe(0);
    expect(picked).toEqual([]);
  });
});

describe('the README order', () => {
  const spell = (slug: string, title: string) => ({ id: `spells/${slug}`, title });
  const data = (readmes?: Record<string, unknown>, groups: Record<string, unknown> = {}): GrimoireData => ({
    manifest: { title: 'T', defaultTheme: 'celestial' },
    database: {
      database_version: 6,
      groups: groups as GrimoireData['database']['groups'],
      // The database's own order: alphabetical.
      spells: { a: spell('a', 'Aphrodite'), d: spell('d', 'Dream'), m: spell('m', 'Memory'), s: spell('s', 'Singing'), t: spell('t', 'Tin Leaf') },
      ...(readmes ? { readmes } : {}),
    },
    theme: 'celestial',
  });
  const items = (...ids: string[]) => ids.map((id) => ({ id: `spells/${id}`, image: null, text: [id] }));
  const shape = (g: Grimoire) => g.sections('spells', 'Spells').map((s) => [s.kind, s.name, s.entries.map((e) => e.id.replace('spells/', ''))]);

  it("lists the pages in the README's order, with any it misses after, in the database's order", () => {
    const g = new Grimoire(data({ spells: { title: 'Spells', contents: [{ name: null, entries: items('a', 's', 'd') }] } }));
    expect(shape(g)).toEqual([['fallback', 'Spells', ['a', 's', 'd', 'm', 't']]]);
  });

  it('skips an item whose page is missing, and keeps a page listed twice at its first place', () => {
    const g = new Grimoire(data({ spells: { title: 'Spells', contents: [{ name: null, entries: items('t', 'gone', 'm', 't', 'a') }] } }));
    expect(shape(g)).toEqual([['fallback', 'Spells', ['t', 'm', 'a', 'd', 's']]]);
  });

  it('makes a section of each named README group, with the rest behind a blank divider', () => {
    const g = new Grimoire(data({ spells: { title: 'Spells', contents: [{ name: 'Dreams', entries: items('t', 'd') }, { name: 'Voice', entries: items('s') }] } }));
    expect(shape(g)).toEqual([['group', 'Dreams', ['t', 'd']], ['group', 'Voice', ['s']], ['ungrouped', null, ['a', 'm']]]);
  });

  it('still lets README groups win, and falls back to the database order with no README', () => {
    const groups = { spells: [{ name: 'Love', entries: ['spells/a'] }] };
    const readmes = { spells: { title: 'Spells', contents: [{ name: null, entries: items('t', 'a') }] } };
    expect(shape(new Grimoire(data(readmes, groups)))).toEqual([['group', 'Love', ['a']], ['ungrouped', null, ['d', 'm', 's', 't']]]);
    expect(shape(new Grimoire(data()))).toEqual([['fallback', 'Spells', ['a', 'd', 'm', 's', 't']]]);
    // A README that lists none of the category's pages (Divination's lists its systems) changes nothing.
    const systems = { spells: { title: 'Spells', contents: [{ name: 'Systems', entries: [{ category: 'spells/tarot', image: null, text: ['Tarot'] }] }] } };
    expect(shape(new Grimoire(data(systems)))).toEqual([['fallback', 'Spells', ['a', 'd', 'm', 's', 't']]]);
  });

  it('shows a lone section as the whole list, with no switch, and leaves it out of the path', async () => {
    document.body.replaceChildren();
    const g = new Grimoire(data({ spells: { title: 'Spells', contents: [{ name: null, entries: items('t', 'a') }] } }));
    const sections = g.sections('spells', 'Spells');
    const reader = new Reader(document.body, g, sections, { paper: 'p.png', category: 'Spells', layout: spells, play: () => {} }, {
      back: () => {}, pick: () => {}, path: () => {}, step: () => false,
    });
    await reader.openDirect(sections[0], 'spells/a', true);
    expect(document.querySelector('.sheet .list h2, .sheet h2')?.textContent ?? document.querySelector('.sheet')!.textContent).toContain('Spells');
    expect(document.querySelectorAll('.sheet .list h3')).toHaveLength(0);
    expect((document.querySelector('.sheet .toggle') as HTMLElement).hidden).toBe(true);
    expect([...document.querySelectorAll('.sheet .row')].map((r) => r.textContent)).toEqual(['Tin Leaf', 'Aphrodite', 'Dream', 'Memory', 'Singing']);
    expect(document.querySelector('.path')!.textContent).toBe('Spells›Aphrodite');
    await reader.closeDirect();
  });

  it('opens every case in the reader with the whole category, in the same order', () => {
    const g = new Grimoire(data({ spells: { title: 'Spells', contents: [{ name: null, entries: items('t', 'a') }] } }));
    const sections = g.sections('spells', 'Spells');
    expect(sections).toHaveLength(1);
    expect(sections[0].entries.map((e) => e.title)).toEqual(['Tin Leaf', 'Aphrodite', 'Dream', 'Memory', 'Singing']);
  });
});

/** The sections as they were before the README rule: groups, else the database's order. */
function sectionsBefore(g: Grimoire, data: GrimoireData, category: string, fallbackName: string): IndexSection[] {
  const all = g.entries(category);
  const groups = data.database.groups?.[category] ?? [];
  if (!groups.length) return all.length ? [sectionOf('fallback', fallbackName, all)] : [];
  const placed = new Set<string>();
  const out = groups.map((gr) => {
    const entries = gr.entries.map((id) => g.entry(id)).filter((e): e is Entry => !!e && !placed.has(e.id));
    entries.forEach((e) => placed.add(e.id));
    return sectionOf('group', gr.name, entries, gr.variants ?? {});
  });
  const rest = all.filter((e) => !placed.has(e.id));
  if (rest.length) out.push(sectionOf('ungrouped', null, rest));
  return out;
}

// The sample grimoire (test/sample-grimoire).
describe('Spells in the sample grimoire', () => {
  let data: GrimoireData | null = null;
  const database = JSON.parse(readFileSync(SAMPLE_DB, 'utf8'));
  data = { manifest: { title: 'T', defaultTheme: 'celestial' }, database: { groups: {}, ...database }, theme: 'celestial' };
  const g = data ? new Grimoire(data) : null;
  const ids = (s: IndexSection[]) => s.map((x) => [x.kind, x.name, x.entries.map((e) => e.id)]);

  it('has the sample pages to check (none of these tests pass on an empty list)', () => {
    expect(g!.entries('spells').map((e) => e.id)).toEqual(['spells/dream-request-hermes']);
  });

  it("leaves every other category's sections as they were", () => {
    // Entities and Spells follow their READMEs since 0.7, and Materials and Symbols since the
    // compiler carries their READMEs too (f27e6d3). Symbols is covered in its own tests;
    // Materials will be with its cabinet.
    const readmeOrdered = new Set(['spells', 'entities', 'materials', 'symbols']);
    for (const category of g!.categories()) {
      if (readmeOrdered.has(category)) continue;
      expect(ids(g!.sections(category, 'X')), category).toEqual(ids(sectionsBefore(g!, data!, category, 'X')));
    }
  });

  it("lists the spells in the Spells README's order, every spell once", () => {
    const sections = g!.sections('spells', 'Spells');
    const listed = g!.readme('spells')!.contents.flatMap((c) => c.items.map((it) => it.id)).filter((id) => id && g!.entry(id));
    const order = sections.flatMap((s) => s.entries.map((e) => e.id));
    expect(order.slice(0, listed.length)).toEqual([...new Set(listed)]);
    expect(new Set(order).size).toBe(g!.entries('spells').length);
    expect(order).toHaveLength(g!.entries('spells').length);
  });

  it('builds every spell page with the Spells layout, nothing left unsupported', () => {
    for (const e of g!.entries('spells')) {
      const page = buildPage(ctx(), e, layoutOf(e.id)!);
      expect(page.querySelector('.unsupported'), e.id).toBeNull();
      expect(page.textContent, e.id).toContain(e.title);
    }
  });
});

const ctx = (): PageContext => ({
  doc: document,
  canOpen: () => true,
  open: () => {},
  scrollTo: () => {},
  imageUrl: (src) => 'grim://grimoire/' + src,
  zoom: () => {},
});

describe('the Spells layout', () => {
  const page = () => buildPage(ctx(), {
    id: 'spells/dream', title: 'Dream Request to Hermes',
    called_on: [{ name: 'Hermes', ref: 'entities/hermes' }], type: [{ name: 'dream request' }], timing: 'At night', purpose: 'A dream',
    materials: [{ name: 'Olive branch', description: 'small enough to lie beside your pillow' }],
    key_sources: [{ text: 'PGM VII. 664-685' }],
    sections: ['Materials', 'Invocation', 'Names to write', 'Key sources'],
    body: [
      { heading: 'Invocation', level: 3, anchor: 'invocation', blocks: [{ type: 'paragraph', text: 'Hermes, lord of the world' }] },
      { heading: 'Names to write', level: 3, anchor: 'names-to-write', blocks: [{ type: 'quote', blocks: [{ type: 'paragraph', text: 'KAMBRE CHAMBRE' }] }] },
    ],
  } as Entry, spells);

  it('is the Spells layout, found by id', () => {
    expect(layoutOf('spells/memory-spell')).toBe(spells);
    expect(spells.facts.map(([label]) => label)).toEqual(['Called on', 'Type', 'Timing', 'Purpose']);
  });

  it('links Called on, names the materials, and keeps a names section as prose', () => {
    const p = page();
    document.body.replaceChildren(p);
    const text = p.textContent ?? '';
    expect(text).toContain('Called on');
    expect([...p.querySelectorAll('a, button')].some((a) => a.textContent === 'Hermes')).toBe(true);
    expect(text).toContain('Olive branch');
    expect(text).toContain('small enough to lie beside your pillow');
    expect(text).toContain('KAMBRE CHAMBRE');
    expect(text).toContain('PGM VII. 664-685');
    expect(p.querySelector('.unsupported')).toBeNull();
  });
});

describe("the theme's scroll cases", () => {
  /** A lossless webp's size, from its header. */
  const webpSize = (file: string): [number, number] => {
    const b = readFileSync(file);
    expect(b.toString('ascii', 0, 4)).toBe('RIFF');
    expect(b.toString('ascii', 8, 12)).toBe('WEBP');
    expect(b.toString('ascii', 12, 16)).toBe('VP8L');
    const bits = b.readUInt32LE(21);
    return [(bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1];
  };

  it('is a cases index with three metals, every piece present and drawn in the shared frame', () => {
    expect(def.kind).toBe('cases');
    expect(def.metals).toHaveLength(3);
    for (const m of def.metals) {
      for (const f of [m.body, m.lid, m.pin, m.mouth]) {
        expect(existsSync(resolve(dir, f)), f).toBe(true);
        expect(webpSize(resolve(dir, f)), f).toEqual(def.frame);
      }
      expect(m.ink).toBeTruthy();
      expect(m.shine).toBeTruthy();
    }
    expect(existsSync(resolve(dir, def.scroll.image))).toBe(true);
    expect(existsSync(resolve(dir, def.paper))).toBe(true);
  });

  it('keeps the body, hinge, plate and scroll inside the frame', () => {
    const [fw, fh] = def.frame;
    const [bx, by, bw, bh] = def.body;
    expect(bx + bw).toBeLessThanOrEqual(fw);
    expect(by + bh).toBeLessThanOrEqual(fh);
    const [nx, ny, nw, nh] = def.nameplate;
    expect(nx >= bx && ny >= by && nx + nw <= bx + bw && ny + nh <= by + bh).toBe(true);
    expect(def.hinge[0]).toBeLessThan(fw);
    const [sw] = webpSize(resolve(dir, def.scroll.image));
    expect(def.scroll.mouthRight + def.scroll.peek).toBeLessThanOrEqual(fw);
    expect(def.scroll.mouthRight - sw * def.scroll.scale).toBeGreaterThan(bx);
    expect(def.scroll.after).toBeGreaterThan(0);
    expect(def.scroll.after).toBeLessThan(1);
    expect(def.emptyLabel).toBeTruthy();
    expect(def.fallbackLabel).toBe('Spells');
  });

  it('is what the home scene’s scroll and inkwell open', () => {
    const home = JSON.parse(readFileSync(resolve(__dirname, '../themes/celestial/scenes/home/scene.json'), 'utf8')) as SceneDef;
    expect(home.objects.find((o) => o.id === 'spells')!.action).toEqual({ type: 'index', index: 'spells' });
  });
});
