// @vitest-environment happy-dom
// The theme's cursors: the block checked on the way in, the CSS values, which set a scene wears,
// the pressed state, the scenes' pointer, the Celestial files, the page's CSS and the window swap.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanCursors, cursorValue, setFor, setValues, twoX, pointCursor, Cursors, type CursorsDef } from '../src/engine/cursor';

const themeDir = resolve(__dirname, '../themes/celestial');
const srcDir = resolve(__dirname, '../src');
const json = (file: string) => JSON.parse(readFileSync(resolve(themeDir, file), 'utf8'));

const good = () => ({
  size: 32,
  hotspot: [5, 5],
  sets: {
    a: { default: 'cursors/a.png', interact: 'cursors/a-on.png', pressed: 'cursors/a-down.png' },
    b: { default: 'cursors/b.png', interact: 'cursors/b-on.png', pressed: 'cursors/b-down.png' },
  },
  room: 'a',
});

describe('the cursors block', () => {
  it('takes a good block whole', () => {
    const { def, problem } = cleanCursors(good());
    expect(problem).toBeNull();
    expect(def!.room).toBe('a');
    expect(Object.keys(def!.sets)).toEqual(['a', 'b']);
    expect(def!.hotspot).toEqual([5, 5]);
  });

  it('is simply absent, with no complaint, when the theme has none', () => {
    expect(cleanCursors(undefined)).toEqual({ def: null, problem: null });
  });

  it.each([
    ['a size out of range', { ...good(), size: 300 }],
    ['a click point outside the picture', { ...good(), hotspot: [32, 4] }],
    ['a click point that is not whole', { ...good(), hotspot: [4.5, 4] }],
    ['a set missing its pressed picture', { ...good(), sets: { a: { default: 'cursors/a.png', interact: 'cursors/a-on.png' } } }],
    ['a picture that is not a .png', { ...good(), sets: { a: { default: 'cursors/a.cur', interact: 'cursors/a-on.png', pressed: 'cursors/a-down.png' } } }],
    ['a file name that would break the CSS', { ...good(), sets: { a: { default: 'cursors/a").png', interact: 'cursors/a-on.png', pressed: 'cursors/a-down.png' } } }],
    ['no sets', { ...good(), sets: {} }],
    ['a room naming no set', { ...good(), room: 'nowhere' }],
    ['not an object', 'gold'],
  ])('leaves every cursor out for %s, saying why', (_why, raw) => {
    const { def, problem } = cleanCursors(raw);
    expect(def).toBeNull();
    expect(problem).toBeTruthy();
  });
});

describe('the CSS values', () => {
  const def = cleanCursors(good()).def as CursorsDef;

  it('finds each picture its high-DPI copy beside it', () => {
    expect(twoX('cursors/sky-default.png')).toBe('cursors/sky-default@2x.png');
  });

  it('gives both copies, the shared click point and the system cursor behind them', () => {
    expect(cursorValue('file:///t/', 'cursors/a.png', [5, 5], 'default'))
      .toBe('image-set(url("file:///t/cursors/a.png") 1x, url("file:///t/cursors/a@2x.png") 2x) 5 5, default');
  });

  it('falls back to the plain arrow and hand when no picture is refused', () => {
    const v = setValues(def, 'b', 'x/', () => true);
    expect(v.default).toContain('cursors/b.png');
    expect(v.default.endsWith(', default')).toBe(true);
    expect(v.interact.endsWith(', pointer')).toBe(true);
    expect(v.pressed).toContain('cursors/b-down@2x.png');
  });

  it('drops to the 1x pictures alone, for the whole set, if the page refuses image-set()', () => {
    const v = setValues(def, 'a', 'x/', (s) => !s.startsWith('image-set('));
    expect(v.default).toBe('url("x/cursors/a.png") 5 5, default');
    expect(v.interact).toBe('url("x/cursors/a-on.png") 5 5, pointer');
    expect(v.pressed).toBe('url("x/cursors/a-down.png") 5 5, pointer');
  });

  it('never mixes both copies and the 1x alone within a set', () => {
    let n = 0;
    const v = setValues(def, 'a', 'x/', () => ++n !== 2); // the second sharp value is refused
    for (const p of ['default', 'interact', 'pressed'] as const) expect(v[p].startsWith('url(')).toBe(true);
  });

  it('shows the system cursors for the whole set if the page refuses both kinds', () => {
    expect(setValues(def, 'a', 'x/', () => false)).toEqual({ default: 'default', interact: 'pointer', pressed: 'pointer' });
  });
});

describe('which set a scene wears', () => {
  const def = cleanCursors(good()).def as CursorsDef;
  it("is its own when the theme has it, else the room's", () => {
    expect(setFor(def, 'b')).toBe('b');
    expect(setFor(def, undefined)).toBe('a');
    expect(setFor(def, 'starlight')).toBe('a');
  });

  it("takes no name of Object's own for a set", () => {
    for (const name of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) expect(setFor(def, name)).toBe('a');
    expect(cleanCursors({ ...good(), room: 'constructor' }).def).toBeNull();
  });

  it('keeps a set whose name is one of Object\'s own as a set like any other', () => {
    const raw = good() as { sets: Record<string, unknown>; room: string };
    Object.defineProperty(raw.sets, 'constructor', { value: raw.sets.b, enumerable: true });
    const d = cleanCursors(raw).def!;
    expect(setFor(d, 'constructor')).toBe('constructor');
    expect(setValues(d, 'constructor', 'x/', () => true).default).toContain('cursors/b.png');
  });
});

describe('the cursors on the page', () => {
  let made: Cursors | null = null;
  afterEach(() => {
    made?.destroy();
    made = null;
    for (const p of ['--cur-set-default', '--cur-set-interact', '--cur-set-pressed']) document.documentElement.style.removeProperty(p);
    delete document.body.dataset.point;
  });
  const prop = (p: string) => document.documentElement.style.getPropertyValue(p);
  const press = (type: string, button = 0) => window.dispatchEvent(new PointerEvent(type, { button }));

  it("wears the room's set from the start, and a sky's own when asked", () => {
    made = new Cursors(document, cleanCursors(good()).def, 'file:///t/', () => true);
    expect(made.set).toBe('a');
    expect(prop('--cur-set-default')).toContain('cursors/a.png');
    made.use('constructor');
    expect(made.set).toBe('a');
    made.use('b');
    expect(made.set).toBe('b');
    expect(prop('--cur-set-interact')).toContain('cursors/b-on.png');
    expect(prop('--cur-set-pressed')).toContain('cursors/b-down.png');
    made.room();
    expect(prop('--cur-set-default')).toContain('cursors/a.png');
  });

  it("writes nothing for a theme with no cursors, so the system's show", () => {
    made = new Cursors(document, null, 'file:///t/', () => true);
    made.use('b');
    expect(made.set).toBeNull();
    expect(prop('--cur-set-default')).toBe('');
  });

  it('is pressed while the main button is held, and never stuck after', () => {
    made = new Cursors(document, cleanCursors(good()).def, 'file:///t/', () => true);
    press('pointerdown', 2);
    expect(document.body.classList.contains('pressing')).toBe(false);
    press('pointerdown');
    expect(document.body.classList.contains('pressing')).toBe(true);
    press('pointerup');
    expect(document.body.classList.contains('pressing')).toBe(false);
    press('pointerdown');
    press('pointercancel');
    expect(document.body.classList.contains('pressing')).toBe(false);
    press('pointerdown');
    window.dispatchEvent(new Event('blur'));
    expect(document.body.classList.contains('pressing')).toBe(false);
  });

  it("marks the page while a scene's pointer is on something that takes a click", () => {
    pointCursor(true);
    expect(document.body.dataset.point).toBe('');
    pointCursor(false);
    expect(document.body.dataset.point).toBeUndefined();
  });
});

describe("the Celestial theme's cursors", () => {
  const { def, problem } = cleanCursors(json('theme.json').cursors);

  it('are whole', () => {
    expect(problem).toBeNull();
    expect(def).not.toBeNull();
  });

  it('has every picture and its high-DPI copy, at 32 and 64 pixels', () => {
    const size = (file: string) => {
      const b = readFileSync(resolve(themeDir, file));
      expect(b.subarray(1, 4).toString()).toBe('PNG');
      return [b.readUInt32BE(16), b.readUInt32BE(20)];
    };
    for (const set of Object.values(def!.sets)) {
      for (const file of [set.default, set.interact, set.pressed]) {
        expect(size(file)).toEqual([def!.size, def!.size]);
        expect(size(twoX(file))).toEqual([def!.size * 2, def!.size * 2]);
      }
    }
  });

  it('dresses the sky in a set the theme has, and the room in another', () => {
    const sky = json('indexes/astrology/index.json');
    expect(sky.kind).toBe('sky');
    expect(def!.sets[sky.cursor]).toBeTruthy();
    expect(sky.cursor).not.toBe(def!.room);
  });

  it('keeps no picture the theme does not name', () => {
    const named = new Set(Object.values(def!.sets).flatMap((s) => [s.default, s.interact, s.pressed].flatMap((f) => [f, twoX(f)])));
    for (const f of readdirSync(resolve(themeDir, 'cursors'))) expect(named.has(`cursors/${f}`)).toBe(true);
    for (const f of named) expect(existsSync(resolve(themeDir, f))).toBe(true);
  });
});

describe("the page's CSS", () => {
  const css = (f: string) => readFileSync(resolve(srcDir, f), 'utf8');

  it('names the system arrow, hand or text cursor nowhere but the launcher', () => {
    for (const f of readdirSync(srcDir).filter((n) => n.endsWith('.css') && n !== 'launcher.css')) {
      expect(css(f), f).not.toMatch(/cursor:\s*(pointer|default|auto)\b/);
    }
  });

  it("keeps the I-beam on page text at no weight, so a link in it keeps the theme's hand", () => {
    const ui = css('ui.css');
    expect(ui).toMatch(/:where\(\.page-content, \.tablet-text\) :where\(p, [^)]*\) \{ cursor: text; \}/);
    expect(css('reader.css')).toMatch(/\.page-content a\.ref \{[^}]*cursor: var\(--cur-interact\)/);
    expect(css('tablet.css')).toMatch(/\.tablet-text a\.ref \{[^}]*cursor: var\(--cur-interact\)/);
  });

  it('turns the hand to the pressed picture while a button is held', () => {
    expect(css('ui.css')).toMatch(/body\.pressing \{ --cur-interact: var\(--cur-set-pressed, pointer\); \}/);
  });

  it("leaves the scenes' cursor to the shared pointer, not the body's style", () => {
    for (const f of readdirSync(resolve(srcDir, 'engine')).filter((n) => n.endsWith('.ts'))) {
      expect(readFileSync(resolve(srcDir, 'engine', f), 'utf8'), f).not.toContain('document.body.style.cursor');
    }
  });
});

describe('the swap at the window', () => {
  const main = readFileSync(resolve(srcDir, 'main.ts'), 'utf8');

  it("turns to the sky's set as the vista leaves the room, and back as it returns", () => {
    expect(main).toMatch(/sky\.holdVista\(vista\);\s*cursors\.use\(def\.cursor\);/);
    expect(main).toMatch(/scene\.attachVista\(vista\);\s*cursors\.room\(\);/);
  });

  it("is the room's again however the flight back ends, skipped or not", () => {
    expect(main).toMatch(/finally \{\s*flightAudio\.home\(flightSkip\.skipping\);\s*flightSkip\.end\(\);[^}]*cursors\.room\(\);/);
  });
});
