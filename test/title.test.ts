// The grimoire's title written in light above the home scene's book: which titles a hand can
// write, how one is fitted to its box, how its letters thin to a pen's line and the order and
// moments that pen writes them in (on drawn shapes and on the theme's real hand), the run's
// clock and its guard, the book's soft hover, and the Celestial theme's data for all of it.
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { SceneDef, ThemeDef, TitleDef } from '../src/engine/types';
import { fitScale, fontChars, penAt, penPath, phaseAt, pieceOrder, pieces, thin, TitleClock, titleText, type Piece, type TitleTiming } from '../src/engine/titlepath';
import { titleSettings } from '../src/engine/title';
import { inPolygon } from '../src/engine/scene';
import { readFont, titleMask } from './hand';

const themeDir = resolve(__dirname, '../themes/celestial');
const json = <T>(file: string): T => JSON.parse(readFileSync(resolve(themeDir, file), 'utf8')) as T;
const home = json<SceneDef>('scenes/home/scene.json');
const theme = json<ThemeDef>('theme.json');
const def = home.title as TitleDef;
const handFile = resolve(themeDir, def.font.file);
const handBytes = readFileSync(handFile);
const handChars = fontChars(handBytes.buffer.slice(handBytes.byteOffset, handBytes.byteOffset + handBytes.byteLength));

/** A w × h mask with the given rectangles inked ([x0, y0, x1, y1], inclusive). */
function mask(w: number, h: number, rects: [number, number, number, number][]): Uint8Array {
  const ink = new Uint8Array(w * h);
  for (const [x0, y0, x1, y1] of rects) for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) ink[y * w + x] = 1;
  return ink;
}

const neighbours = (a: number, b: number, w: number) => a !== b && Math.abs((a % w) - (b % w)) <= 1 && Math.abs(Math.floor(a / w) - Math.floor(b / w)) <= 1;

describe('which titles the hand writes', () => {
  it("reads the real hand's characters from its cmap", () => {
    for (const c of 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz ,.\'-ŒœéèàüçñÉ') expect(handChars.has(c.codePointAt(0)!), c).toBe(true);
    for (const c of 'αΩЖאت') expect(handChars.has(c.codePointAt(0)!), c).toBe(false); // Greek, Cyrillic, Hebrew, Arabic: other hands, later
  });

  it('reads nothing from a file that is not a font', () => {
    expect(fontChars(new ArrayBuffer(0)).size).toBe(0);
    expect(fontChars(new Uint8Array(64).buffer).size).toBe(0);
  });

  it('writes titles of up to 18 characters the hand has, trimmed', () => {
    expect(titleText('Digital Grimoire', 18, handChars)).toBe('Digital Grimoire');
    expect(titleText('  Codex Astralium ', 18, handChars)).toBe('Codex Astralium');
    expect(titleText('The Silver Lantern', 18, handChars)).toBe('The Silver Lantern'); // 18, spaces counted
    expect(titleText('Œuvre Dorée', 18, handChars)).toBe('Œuvre Dorée');
    expect(titleText("Hecate's Key, Vol. I", 20, handChars)).toBe("Hecate's Key, Vol. I");
  });

  it('writes nothing for an empty, too long or unsupported title', () => {
    for (const raw of [undefined, null, 7, {}, '', '   ']) expect(titleText(raw, 18, handChars)).toBeNull();
    expect(titleText('The Silver Lanterns', 18, handChars)).toBeNull(); // 19
    expect(titleText('Βίβλος', 18, handChars)).toBeNull();
    expect(titleText('Codex ★', 18, handChars)).toBeNull();
  });
});

describe('fitting a title to its box', () => {
  it('grows until the ink touches the width or the height, whichever comes first', () => {
    expect(fitScale({ w: 100, h: 10 }, { w: 390, h: 73 })).toBeCloseTo(3.9);
    expect(fitScale({ w: 100, h: 50 }, { w: 390, h: 73 })).toBeCloseTo(1.46);
    expect(fitScale({ w: 780, h: 146 }, { w: 390, h: 73 })).toBeCloseTo(0.5);
  });

  it('gives nothing for a shape with no ink or a box with no room', () => {
    expect(fitScale({ w: 0, h: 10 }, { w: 390, h: 73 })).toBe(0);
    expect(fitScale({ w: 10, h: 10 }, { w: 0, h: 73 })).toBe(0);
    expect(fitScale({ w: NaN, h: 10 }, { w: 390, h: 73 })).toBe(0);
  });
});

describe("thinning ink to a pen's line", () => {
  it('thins a thick bar to a line one pixel high along its middle', () => {
    const w = 40, h = 11;
    const ink = mask(w, h, [[3, 3, 35, 7]]);
    const line = thin(ink, w, h);
    const rows = new Map<number, number>();
    for (let i = 0; i < line.length; i++) {
      if (!line[i]) continue;
      expect(ink[i]).toBe(1); // the line stays inside the ink
      rows.set(i % w, (rows.get(i % w) ?? 0) + 1);
    }
    expect(Math.max(...rows.values())).toBe(1);
    expect(rows.size).toBeGreaterThan(25);
    expect(ink.reduce((a, b) => a + b, 0)).toBe(33 * 5); // the ink itself is untouched
  });

  it('keeps a ring a closed loop', () => {
    const w = 30, h = 30;
    const ink = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const d = Math.hypot(x - 15, y - 15); if (d >= 8 && d <= 11) ink[y * w + x] = 1; }
    const line = thin(ink, w, h);
    expect(line[15 * w + 15]).toBe(0);
    // Every line pixel has two line neighbours or more: no loose ends on a loop.
    for (let i = 0; i < line.length; i++) {
      if (!line[i]) continue;
      let n = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && line[i + dy * w + dx]) n++;
      expect(n).toBeGreaterThanOrEqual(2);
    }
  });
});

describe('the pieces of a title and their order', () => {
  it('counts pieces touching only at a corner as one', () => {
    const w = 20, h = 10;
    expect(pieces(mask(w, h, [[1, 1, 3, 3], [4, 4, 6, 6]]), w, h).list).toHaveLength(1);
    expect(pieces(mask(w, h, [[1, 1, 3, 3], [5, 5, 7, 7]]), w, h).list).toHaveLength(2);
  });

  const p = (id: number, minX: number, maxX: number, minY: number, maxY: number, area: number): Piece => ({ id, minX, maxX, minY, maxY, area });

  it('writes the letters left to right, each dot straight after the letter it sits over', () => {
    const a = p(1, 0, 30, 20, 60, 600), b = p(2, 40, 70, 20, 60, 600);
    const dotA = p(3, 20, 24, 5, 9, 20), dotB = p(4, 41, 45, 5, 9, 20);
    expect(pieceOrder([dotB, b, dotA, a]).map((q) => q.id)).toEqual([1, 3, 2, 4]);
  });

  it("takes the letter straight below a mark as its host when it is told which that is", () => {
    // The accent's middle (x 38) lies inside both letters' spans; the ink below it is b's.
    const a = p(1, 0, 45, 20, 60, 600), b = p(2, 30, 70, 30, 60, 600);
    const accent = p(3, 36, 40, 5, 9, 20);
    expect(pieceOrder([a, b, accent], () => 2).map((q) => q.id)).toEqual([1, 2, 3]);
    expect(pieceOrder([])).toEqual([]);
  });
});

describe("the pen's path on drawn shapes", () => {
  it('writes a bar in one stroke, left to right, over the whole writing', () => {
    const w = 50, h = 9;
    const path = penPath(mask(w, h, [[2, 3, 45, 5]]), w, h);
    expect(path.strokes).toHaveLength(1);
    const s = path.strokes[0];
    expect(s.pixels[0] % w).toBeLessThan(s.pixels[s.pixels.length - 1] % w);
    expect([s.t0, s.t1]).toEqual([0, 1]);
    for (let k = 1; k < s.pixels.length; k++) {
      expect(neighbours(s.pixels[k - 1], s.pixels[k], w)).toBe(true);
      expect(path.times[s.pixels[k]]).toBeGreaterThan(path.times[s.pixels[k - 1]]);
    }
    expect(path.ends).toContain(s.pixels[0]);
    expect(path.ends).toContain(s.pixels[s.pixels.length - 1]);
  });

  it('times every pixel, the ink by its line and the paper by its nearest ink', () => {
    const w = 50, h = 9;
    const path = penPath(mask(w, h, [[2, 3, 45, 5]]), w, h);
    for (let i = 0; i < w * h; i++) {
      expect(path.times[i]).toBeGreaterThanOrEqual(0);
      expect(path.times[i]).toBeLessThanOrEqual(1);
    }
    // The paper above the bar's left end lights when the pen passes, not when it finishes.
    expect(path.times[0 * w + 5]).toBeLessThan(0.2);
    expect(path.times[8 * w + 44]).toBeGreaterThan(0.8);
  });

  it('writes the left shape before the right one, and lifts between them', () => {
    const w = 60, h = 9;
    const path = penPath(mask(w, h, [[35, 3, 55, 5], [2, 3, 25, 5]]), w, h);
    expect(path.strokes).toHaveLength(2);
    const [first, second] = path.strokes;
    expect(first.pixels[0] % w).toBeLessThan(30);
    expect(first.t1).toBeCloseTo(second.t0);
    expect(neighbours(first.pixels[first.pixels.length - 1], second.pixels[0], w)).toBe(false);
  });

  it('gives a fleck too small to thin a single pixel of its own', () => {
    const w = 40, h = 12;
    const path = penPath(mask(w, h, [[2, 6, 30, 8], [15, 1, 15, 1]]), w, h);
    expect(path.strokes.some((s) => s.pixels.length === 1 && s.pixels[0] === 1 * w + 15)).toBe(true);
  });
});

describe("where the pen is", () => {
  const strokes = [{ pixels: [0, 1, 2, 3, 4], t0: 0, t1: 0.5 }, { pixels: [10, 11, 12], t0: 0.5, t1: 1 }];

  it('follows the stroke being written', () => {
    expect(penAt(strokes, 0.25, 2.6)!.pixel).toBe(2);
    expect(penAt(strokes, 0.75, 2.6)!.pixel).toBe(11);
    expect(penAt(strokes, 1.2, 2.6)).toBeNull();
    expect(penAt([], 0.5, 2.6)).toBeNull();
  });

  it('fades out at a stroke\'s end and in at the next one\'s start, never sliding across', () => {
    expect(penAt(strokes, 0, 2.6)!.alpha).toBe(0);
    expect(penAt(strokes, 0.25, 2.6)!.alpha).toBe(1);
    expect(penAt(strokes, 0.499, 2.6)!.alpha).toBeLessThan(0.05);
    expect(penAt(strokes, 0.501, 2.6)!.pixel).toBe(10);
  });
});

describe("the real hand's letters", () => {
  const font = readFont(handBytes);
  const res = 3;
  const [, , bw, bh] = def.box;
  const titles = ['Digital Grimoire', 'Codex Astralium', 'The Silver Lantern', 'Œuvre Dorée'];

  for (const title of titles) {
    it(`writes "${title}" whole, left to right, in strokes of touching pixels`, () => {
      const m = titleMask(font, title, (ink) => fitScale(ink, { w: bw, h: bh }) * res);
      // Fitted: inside the box, touching its width or its height.
      expect(m.inkW).toBeLessThanOrEqual(bw * res + 1);
      expect(m.inkH).toBeLessThanOrEqual(bh * res + 1);
      expect(Math.max(m.inkW / (bw * res), m.inkH / (bh * res))).toBeGreaterThan(0.99);

      const path = penPath(m.ink, m.w, m.h, { spur: 3 * res, minStroke: 4 * res });
      for (let i = 0; i < m.ink.length; i++) if (m.ink[i]) expect(path.times[i]).toBeGreaterThanOrEqual(0);
      let t = 0;
      for (const s of path.strokes) {
        expect(s.t0).toBeCloseTo(t, 6);
        expect(s.t1).toBeGreaterThanOrEqual(s.t0);
        t = s.t1;
        // Within a stroke the pen only ever moves to a touching pixel; anything else is a lift.
        for (let k = 1; k < s.pixels.length; k++) expect(neighbours(s.pixels[k - 1], s.pixels[k], m.w)).toBe(true);
      }
      expect(t).toBeCloseTo(1, 6);

      // The letters (pieces of real size) are first reached left to right.
      const { labels, list } = pieces(m.ink, m.w, m.h);
      const big = Math.max(...list.map((q) => q.area));
      const byId = new Map(list.map((q) => [q.id, q]));
      const seen: Piece[] = [];
      for (const s of path.strokes) {
        const q = byId.get(labels[s.pixels[0]])!;
        if (q.area >= big * 0.2 && !seen.includes(q)) seen.push(q);
      }
      for (let k = 1; k < seen.length; k++) expect(seen[k].minX).toBeGreaterThanOrEqual(seen[k - 1].minX);
      expect(seen.length).toBe(list.filter((q) => q.area >= big * 0.2).length);
      expect(path.ends.length).toBeGreaterThan(0); // flourish tips for the stars
    });
  }
});

describe("the run's clock", () => {
  const timing: TitleTiming = { write: 2.6, hold: 26, dissolve: 1.9 };

  it('splits the run into write, hold and dissolve', () => {
    expect(phaseAt(0, timing)).toEqual({ phase: 'write', k: 0 });
    expect(phaseAt(1.3, timing)).toEqual({ phase: 'write', k: 0.5 });
    expect(phaseAt(2.6, timing)).toEqual({ phase: 'hold', k: 0 });
    expect(phaseAt(28.6, timing).phase).toBe('dissolve');
    expect(phaseAt(29.55, timing).k).toBeCloseTo(0.5);
    expect(phaseAt(30.5, timing)).toEqual({ phase: 'done', k: 1 });
  });

  /** Runs the clock in steps of dt, gathering what each part began. */
  function run(c: TitleClock, seconds: number, dt = 0.05) {
    const began: string[] = [];
    let last = c.advance(0);
    began.push(...last.began);
    for (let n = Math.round(seconds / dt); n > 0; n--) { last = c.advance(dt); began.push(...last.began); }
    return { began, last };
  }

  it('starts a run, begins each sound once, and ends after 30.5 s', () => {
    const c = new TitleClock(timing);
    expect(c.advance(0.1)).toMatchObject({ phase: 'done', alpha: 0, began: [], ended: false }); // idle
    expect(c.play()).toBe(true);
    const a = run(c, 30.3);
    expect(a.began).toEqual(['write', 'dissolve']);
    expect(c.running).toBe(true);
    const b = run(c, 0.2);
    expect(b.last.ended).toBe(true);
    expect(c.running).toBe(false);
  });

  it('turns a second play away while a run is going, and takes one again after', () => {
    const c = new TitleClock(timing);
    c.play();
    run(c, 4);
    expect(c.play()).toBe(false);
    expect(c.advance(0.05).phase).toBe('hold'); // the run carried on where it was
    run(c, 27);
    expect(c.running).toBe(false);
    expect(c.play()).toBe(true);
    expect(c.advance(0.05).began).toEqual(['write']);
  });

  for (const [phase, at] of [['write', 1], ['hold', 15], ['dissolve', 29]] as const) {
    it(`fades out and ends when stopped during the ${phase}`, () => {
      const c = new TitleClock(timing);
      c.play();
      const before = run(c, at);
      expect(before.last.phase).toBe(phase);
      c.stop(300);
      const mid = c.advance(0.15);
      expect(mid.alpha).toBeCloseTo(0.5, 5);
      c.stop(300); // a second stop doesn't restart the fade
      const end = c.advance(0.16);
      expect(end.ended).toBe(true);
      expect(c.running).toBe(false);
      expect([...before.began, ...mid.began, ...end.began].filter((b) => b === 'dissolve').length).toBe(phase === 'dissolve' ? 1 : 0);
    });
  }

  it("never begins the dissolve's sound while fading out", () => {
    const c = new TitleClock(timing);
    c.play();
    run(c, 28.5);
    c.stop(1000);
    expect(run(c, 0.5).began).toEqual([]);
  });

  it("never begins the writing's sound when stopped before its first step", () => {
    const c = new TitleClock(timing);
    c.play();
    c.stop(300);
    const began: string[] = [];
    let f = c.advance(0.016);
    began.push(...f.began);
    while (!f.ended) { f = c.advance(0.016); began.push(...f.began); }
    expect(began).toEqual([]);
    expect(c.running).toBe(false);
  });

  for (const [first, phase, sounds] of [[0.016, 'write', ['write']], [3, 'hold', []], [29, 'dissolve', ['dissolve']], [31, 'done', []]] as const) {
    it(`starts only the sound of the part showing after a first step of ${first} s`, () => {
      const c = new TitleClock(timing);
      c.play();
      const f = c.advance(first);
      expect(f.phase).toBe(phase);
      expect(f.began).toEqual(sounds);
      expect(f.ended).toBe(phase === 'done');
    });
  }

  it('skips the dissolve\'s sound when a stall carries the run from the hold to its end', () => {
    const c = new TitleClock(timing);
    c.play();
    expect(c.advance(10).began).toEqual([]); // already holding: the writing's sound is skipped too
    const f = c.advance(25);
    expect(f).toMatchObject({ ended: true, began: [] });
  });

  for (const fps of [60, 20, 10, 4]) {
    it(`keeps to real time at ${fps} frames a second`, () => {
      const c = new TitleClock(timing);
      c.play();
      let t = 0, f = c.advance(0), dissolveAt = -1;
      while (!f.ended) { f = c.advance(1 / fps); t += 1 / fps; if (f.began.includes('dissolve')) dissolveAt = t; }
      expect(t).toBeGreaterThanOrEqual(30.5 - 1e-6);
      expect(t).toBeLessThan(30.5 + 1 / fps + 1e-6);
      expect(dissolveAt).toBeGreaterThanOrEqual(28.6 - 1e-6);
      expect(dissolveAt).toBeLessThan(28.6 + 1 / fps + 1e-6);
    });
  }

  it('stops at once for 0, and does nothing when idle or for time going backwards', () => {
    const c = new TitleClock(timing);
    c.stop(300);
    expect(c.running).toBe(false);
    c.play();
    c.advance(1);
    expect(c.advance(-5).k).toBeCloseTo(1 / 2.6);
    c.stop(0);
    expect(c.running).toBe(false);
  });
});

describe("the title's settings", () => {
  const font = { file: 'fonts/x.ttf', family: 'X' };

  it('has none without a usable font or box', () => {
    expect(titleSettings(undefined)).toBeNull();
    expect(titleSettings(null)).toBeNull();
    expect(titleSettings({ box: [0, 0, 10, 10] } as unknown as TitleDef)).toBeNull();
    expect(titleSettings({ font: { file: '', family: 'X' }, box: [0, 0, 10, 10] } as TitleDef)).toBeNull();
    expect(titleSettings({ font, box: [0, 0, 10] } as unknown as TitleDef)).toBeNull();
    expect(titleSettings({ font, box: [0, 0, 0, 10] } as TitleDef)).toBeNull();
    expect(titleSettings({ font, box: [0, 0, 10, 'a'] } as unknown as TitleDef)).toBeNull();
  });

  it('fills every default, and falls back where a value is unusable', () => {
    const s = titleSettings({ font, box: [1, 2, 30, 40], maxLength: -3, resolution: 9, timing: { write: 'slow', hold: 0 }, beam: [1, 2] } as unknown as TitleDef)!;
    expect(s.maxLength).toBe(18);
    expect(s.resolution).toBe(4);
    expect(s.timing).toEqual({ write: 2.6, hold: 0, dissolve: 1.9 });
    expect(s.beam).toBeNull();
    expect(s.sounds).toEqual({ write: undefined, dissolve: undefined });
    expect(s.colors.gold).toMatch(/^#[0-9a-f]{6}$/i);
  });
});

describe('the book', () => {
  it('finds a point inside or outside a shape', () => {
    const sq: [number, number][] = [[0, 0], [10, 0], [10, 10], [0, 10]];
    expect(inPolygon(5, 5, sq)).toBe(true);
    expect(inPolygon(15, 5, sq)).toBe(false);
    expect(inPolygon(5, 5, sq.slice(0, 2))).toBe(false);
    expect(inPolygon(5, 5, undefined as unknown as [number, number][])).toBe(false);
  });

  it("covers the open book's pages, and nothing on the shelves", () => {
    const hit = def.book!.hit;
    expect(inPolygon(836, 680, hit)).toBe(true); // the gutter
    expect(inPolygon(720, 650, hit)).toBe(true); // the left page
    expect(inPolygon(960, 650, hit)).toBe(true); // the right page
    expect(inPolygon(836, 476, hit)).toBe(false); // the title itself, in the beam
    for (const o of home.objects) expect(inPolygon(o.x + 10, o.y + 10, hit), o.id).toBe(false);
    const [sw, sh] = home.size;
    for (const [x, y] of hit) { expect(x).toBeGreaterThan(0); expect(x).toBeLessThan(sw); expect(y).toBeGreaterThan(0); expect(y).toBeLessThan(sh); }
  });

  it('lights softly: faint glows only, over the book', () => {
    for (const l of def.book!.lights!) {
      expect(l.type).toBe('glow');
      expect(l.intensity).toBeLessThanOrEqual(0.5);
      expect(inPolygon(l.x, l.y, def.book!.hit)).toBe(true);
    }
  });
});

describe("the Celestial theme's title", () => {
  const s = titleSettings(def)!;

  it('is set in a 390 by 73 box for a long title, centred in the beam between the orb and the bright star', () => {
    expect(s).not.toBeNull();
    expect(s.box).toEqual([641, 439.5, 390, 73]);
    expect(s.box[0] + s.box[2] / 2).toBe(836);
    expect(s.box[1] + s.box[3] / 2).toBe(476);
    expect(s.box[1]).toBeGreaterThan(437); // below the silver orb
    expect(s.box[1] + s.box[3]).toBeLessThan(514); // above the bright star
    expect(s.maxLength).toBe(18);
    expect(s.timing).toEqual({ write: 2.6, hold: 26, dissolve: 1.9 });
  });

  it('ships its hand unmodified with its license, and the hand is not one the grimoire uses elsewhere', () => {
    expect(existsSync(handFile)).toBe(true);
    expect(handBytes.readUInt32BE(0)).toBe(0x00010000); // a plain TrueType file, as published
    const ofl = readFileSync(resolve(themeDir, 'fonts/MonsieurLaDoulaise-OFL.txt'), 'utf8');
    expect(ofl).toContain('SIL Open Font License, Version 1.1');
    expect(ofl).toContain('Reserved Font Name "Monsieur La Doulaise"');
    const used = (theme.fonts ?? []).flatMap((f) => f.files.map((x) => x.url));
    expect(used.some((u) => /doulaise/i.test(u))).toBe(false);
    expect((theme.fonts ?? []).some((f) => f.family === s.font.family)).toBe(false);
  });

  it('names sounds the theme has, and their files exist', () => {
    const sounds = theme.audio!.sounds!;
    for (const id of [s.sounds.write, s.sounds.dissolve]) {
      expect(id && sounds[id], id).toBeTruthy();
      const d = sounds[id!];
      expect(existsSync(resolve(themeDir, typeof d === 'string' ? d : d.file)), id).toBe(true);
    }
  });
});
