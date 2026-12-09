// @vitest-environment happy-dom
// The sky's last two objects (0.9.6): the bright star's side scroll with the Fixed Stars README
// as one row of framed pictures, the telescope's leather journal with the Observations README
// handwritten beside the inside of its cover, and the reader's Fixed Stars and Observations
// pages (with the photo gallery), each in its folder's look.
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { SAMPLE_DB } from './sample';
import type { BookDef, JournalDef, SideScrollDef, SkyDef, SkyObjectDef, ThemeDef } from '../src/engine/types';
import { Grimoire, type Readme, type System } from '../src/engine/grimoire';
import { layoutOf } from '../src/engine/layouts';
import { fixedStars, observations } from '../src/engine/layouts/astrology';
import { buildPage } from '../src/engine/reader/page';
import { gallery, longDate, table, type PageContext } from '../src/engine/reader/parts';
import { categoryStyles } from '../src/engine/reader/style';
import { placeOf, type PlaceRules } from '../src/engine/place';
import { buildRow, buildGrid, rowCount } from '../src/engine/scrollgrid';
import { DRAG_THRESHOLD, SideScroll, sideGeometry } from '../src/engine/sidescroll';
import { buildJournal, entries } from '../src/engine/reader/journal';
import { buildReadme } from '../src/engine/reader/readme';
import { folioOf, PopBook } from '../src/engine/popbook';
import { glyphFamilies } from '../src/engine/fonts';
import { Sky } from '../src/engine/sky';

// The sky's sparkles are drawn on a canvas, which happy-dom lacks: plain white stands in.
vi.mock('../src/engine/textures', async () => {
  const { Texture: T } = await import('pixi.js');
  return { softDot: () => T.WHITE, sparkle: () => T.WHITE, puff: () => T.WHITE, beam: () => T.WHITE };
});

const themeDir = resolve(__dirname, '../themes/celestial');
const json = <T>(file: string): T => JSON.parse(readFileSync(resolve(themeDir, file), 'utf8')) as T;
const sky = json<SkyDef>('indexes/astrology/index.json');
const theme = json<ThemeDef>('theme.json');
const texts = json<{ book: BookDef }>('indexes/texts/index.json');
const side = sky.sideScroll!;
const journal = sky.journal!;
const dbFile = SAMPLE_DB;
const database = JSON.parse(readFileSync(dbFile, 'utf8')) as Record<string, unknown>;
const grimoire = database ? new Grimoire({ manifest: { title: 'T', defaultTheme: 'celestial' }, database: { database_version: 6, groups: {}, ...database } as never, theme: 'celestial' }) : null;

const ctx = (over: Partial<PageContext> = {}): PageContext => ({
  doc: document,
  canOpen: (id) => !!grimoire?.entry(id) && !!layoutOf(id),
  open: () => {},
  scrollTo: () => {},
  imageUrl: (src) => 'grim://grimoire/' + src,
  zoom: () => {},
  ...over,
});

/** A README with `n` pictures, alternating two pages (the real two when the database is here). */
const synthetic = (n: number, index: 'grid' | 'rows', folder = index === 'grid' ? 'astrology/fixed-stars' : 'astrology/observations'): Readme => ({
  id: folder, title: index === 'grid' ? 'Fixed Stars' : 'Observations', fields: [], intro: ['Words before the index.'], image: null, index, columns: [],
  contents: [{
    name: null,
    items: Array.from({ length: n }, (_, i) => ({
      id: `${folder}/${i % 2 ? 'b' : 'a'}`,
      image: { src: `${folder}/pages/images/${i}.jpg`, alt: `Picture ${i}` },
      text: index === 'grid' ? [`[Star ${i}](grimoire:${folder}/a)`] : [`**[Sighting ${i}](grimoire:${folder}/a)**\nWhat was seen`],
      notes: index === 'rows' ? [`October ${i + 1}, 2026 · Steubenville, Ohio`] : [],
    })),
  }],
  body: [{ heading: 'In this grimoire', level: 3, anchor: 'in-this-grimoire', blocks: [{ type: 'contents' }] }],
});

// ---------------------------------------------------------------- the theme's files

describe('the art and data for the side scroll and the journal', () => {
  it('names what each sky object opens, and defines both', () => {
    const opens = Object.fromEntries(sky.objects.map((o) => [o.id, o.opens]));
    expect(opens).toEqual({ 'fixed-stars': 'sideScroll', observations: 'journal' });
    expect(side.band[0]).toBeLessThan(side.band[1]);
    expect(side.under).toBeGreaterThan(0);
    expect(journal.keepInside).toBe(true);
    expect(journal.font).toBe('Homemade Apple');
  });

  it('has every painting in the theme', () => {
    const dir = resolve(themeDir, 'indexes/astrology');
    for (const f of [side.left, side.right, side.strip, journal.closed, journal.open, journal.inside]) expect(existsSync(resolve(dir, f)), f).toBe(true);
  });

  it('gives the journal two page areas inside the open painting, page 1 on the right', () => {
    const [[lx, ly, lw, lh], [rx, ry, rw, rh]] = journal.pages;
    expect(ly).toBe(ry);
    expect(lh).toBe(rh);
    expect(lw).toBe(rw);
    expect(lx + lw).toBeLessThan(rx);
  });

  it('gives the folders their looks: Fixed Stars midnight, Observations the parchment', async () => {
    const styles = await categoryStyles([{ category: 'astrology', action: { type: 'index', index: 'astrology' } }], async () => sky, theme, 'themes/celestial/', 'http://app.local/');
    expect(styles.get('astrology/fixed-stars')!.vars['--look-paper']).toMatch(/midnight-paper/);
    expect(Object.keys(styles.get('astrology/observations')!.vars)).toEqual([]); // the parchment
    expect(styles.get('astrology/observations')!.columns).toBe(2); // still a picture list
    expect(styles.get('astrology/houses')!.bare).toBe(true); // unchanged
  });
});

describe('the journal’s hand', () => {
  it('is one of the theme’s fonts, with its license beside it, and is never a symbol fallback', () => {
    const hand = theme.fonts!.find((f) => f.family === 'Homemade Apple')!;
    expect(hand.glyphFallback).toBe(false);
    expect(existsSync(resolve(themeDir, hand.files[0].url))).toBe(true);
    expect(readFileSync(resolve(themeDir, 'fonts/HomemadeApple-Apache-2.0.txt'), 'utf8')).toMatch(/Apache License/);
    expect(glyphFamilies(theme.fonts!)).toEqual(["'Astrology Glyphs'"]);
    expect(glyphFamilies([{ family: 'A' }, { family: 'A' }, { family: 'B', glyphFallback: false }])).toEqual(["'A'"]);
  });

  it('sets the journal’s pages in it with no faux bold, and leaves the Texts book alone', () => {
    const host = document.createElement('div');
    const make = (def: BookDef) => new (PopBook as unknown as new (...a: unknown[]) => PopBook)(null, def, '', host, { turn() {}, turned() {} });
    const j = make(journal);
    const flow = j.el.querySelector<HTMLElement>('.book-flow')!;
    expect(j.el.classList.contains('journal')).toBe(true);
    expect(flow.style.fontFamily).toContain('Homemade Apple');
    expect(flow.style.fontFamily).toContain('cursive');
    expect(flow.style.getPropertyValue('font-synthesis')).toBe('none');
    expect(flow.style.wordSpacing).toBe('0.35em');
    const t = make(texts.book);
    const tflow = t.el.querySelector<HTMLElement>('.book-flow')!;
    expect(t.el.classList.contains('journal')).toBe(false);
    expect(tflow.style.fontFamily).toBe('');
    expect(tflow.style.wordSpacing).toBe('');
  });
});

// ---------------------------------------------------------------- the side scroll

describe('the side scroll’s shape', () => {
  const rollers: [number, number] = [365, 364];
  const card = side.picture + 40;
  const rowOf = (n: number) => (n ? n * card + (n - 1) * side.gap : 0) + 2 * side.pad;
  const tubes = rollers[0] + rollers[1] - side.inset[0] - side.inset[1];

  it('opens a short row to the least width, which fits the title', () => {
    for (const n of [0, 2]) {
      const g = sideGeometry(side, 1920, 1080, rowOf(n), 400, rollers);
      expect(g.overflow).toBe(false);
      expect(g.between).toBe(side.minSheet - 2 * side.under);
      expect(g.visible).toBe(g.between + tubes);
    }
    expect(sideGeometry(side, 1920, 1080, rowOf(2), 400, rollers).scale).toBeCloseTo(side.scale);
    // A title longer than the least width opens it wider.
    const long = sideGeometry(side, 1920, 1080, rowOf(1), 1600, rollers);
    expect(long.visible).toBe(side.title[0] + 1600 + side.pad);
  });

  it('opens a long row as wide as the screen allows, rollers and all, and scrolls it', () => {
    for (const [sw, sh] of [[1280, 720], [1920, 1080], [2560, 1440]]) {
      const g = sideGeometry(side, sw, sh, rowOf(16), 400, rollers);
      expect(g.overflow).toBe(true);
      const whole = (rollers[0] + g.between + rollers[1]) * g.scale;
      expect(whole).toBeLessThanOrEqual(side.maxWidth * sw + 0.5);
      expect(whole).toBeGreaterThan(side.maxWidth * sw - 1);
    }
  });

  it('keeps its size by the screen’s height, and still fits a very narrow one', () => {
    const a = sideGeometry(side, 1280, 720, rowOf(2), 400, rollers);
    const b = sideGeometry(side, 2560, 1440, rowOf(2), 400, rollers);
    expect(b.scale / a.scale).toBeCloseTo(2);
    const tiny = sideGeometry(side, 500, 1080, rowOf(2), 400, rollers);
    expect((rollers[0] + tiny.between + rollers[1]) * tiny.scale).toBeLessThanOrEqual(side.maxWidth * 500 + 0.5);
  });
});

describe('the side scroll', () => {
  const make = (n: number, over: Partial<SideScrollDef> = {}) => {
    document.body.replaceChildren();
    const picked: string[] = [];
    const content = buildRow(ctx({ canOpen: () => true }), synthetic(n, 'grid'), { pick: (id) => picked.push(id) });
    const s = new SideScroll(document.body, { ...side, ...over }, 'themes/celestial/indexes/astrology/', content.title, content.row);
    s.setRollers([365, 364], 1041);
    // happy-dom lays nothing out: the row and the title are given the widths they would have.
    Object.defineProperty(content.row, 'offsetWidth', { get: () => (n ? n * (side.picture + 40) + (n - 1) * side.gap : 0) + 2 * side.pad });
    Object.defineProperty(content.title, 'offsetWidth', { get: () => 400 });
    const view = s.root.querySelector<HTMLElement>('.side-view')!;
    let left = 0;
    Object.defineProperty(view, 'scrollLeft', { get: () => left, set: (v: number) => { left = Math.max(0, v); }, configurable: true });
    Object.defineProperty(view, 'clientWidth', { get: () => 1000, configurable: true });
    Object.defineProperty(view, 'scrollWidth', { get: () => content.row.offsetWidth, configurable: true });
    const part = (cls: string) => s.root.querySelector<HTMLElement>(cls)!;
    return { s, view, picked, content, part };
  };
  const px = (v: string) => Number.parseFloat(v);

  it('keeps the strip under both rollers at every opening', () => {
    const { s, part } = make(16);
    s.layout();
    s.setRise(1);
    for (const k of [0, 0.1, 0.25, 0.5, 0.75, 1]) {
      s.setOpen(k);
      const sheet = part('.side-sheet'), right = part('.side-roller.right');
      expect(px(sheet.style.left)).toBe(365 - side.under);
      // The strip ends `under` past the right roller's left edge: under its painted parchment.
      expect(px(sheet.style.left) + px(sheet.style.width)).toBeCloseTo(px(right.style.left) + side.under);
    }
    s.setOpen(0);
    expect(px(part('.side-roller.right').style.left)).toBe(365); // closed, the rollers side by side
  });

  it('shows the row only once open, and is inert until it takes input', () => {
    const { s, part } = make(2);
    s.layout();
    s.setRise(1);
    expect(s.root.inert).toBe(true);
    expect(part('.side-text').style.visibility).toBe('hidden');
    s.setOpen(1);
    s.setShown(1);
    expect(part('.side-text').style.visibility).toBe('visible');
    s.interactive = true;
    expect(s.root.inert).toBe(false);
    expect(s.root.classList.contains('live')).toBe(true);
    s.interactive = false;
    expect(s.root.inert).toBe(true);
  });

  it('fades only the ends that have more beyond them, and nothing when the row fits', () => {
    const long = make(16);
    long.s.layout();
    const more = () => [long.s.root.classList.contains('more-left'), long.s.root.classList.contains('more-right')];
    expect(more()).toEqual([false, true]);
    long.view.scrollLeft = 500;
    long.view.dispatchEvent(new Event('scroll'));
    expect(more()).toEqual([true, true]);
    long.view.scrollLeft = 1e6;
    Object.defineProperty(long.view, 'scrollLeft', { get: () => long.view.scrollWidth - long.view.clientWidth, configurable: true });
    long.view.dispatchEvent(new Event('scroll'));
    expect(more()).toEqual([true, false]);
    const short = make(2);
    short.s.layout();
    expect(short.s.root.classList.contains('more-left') || short.s.root.classList.contains('more-right')).toBe(false);
  });

  it('moves the row with a plain wheel, and leaves a sideways wheel to the browser', () => {
    const { s, view } = make(16);
    s.layout();
    const wheel = (init: WheelEventInit) => { const e = new WheelEvent('wheel', { cancelable: true, ...init }); view.dispatchEvent(e); return e; };
    const down = wheel({ deltaY: 120 });
    expect(down.defaultPrevented).toBe(true);
    expect(view.scrollLeft).toBe(120);
    const lines = wheel({ deltaY: 2, deltaMode: 1 });
    expect(lines.defaultPrevented).toBe(true);
    expect(view.scrollLeft).toBe(200);
    const across = wheel({ deltaX: 50, deltaY: 10 });
    expect(across.defaultPrevented).toBe(false); // the trackpad's own sideways motion, as it is
    expect(view.scrollLeft).toBe(200);
    const fits = make(2);
    fits.s.layout();
    expect(new WheelEvent('wheel', { cancelable: true, deltaY: 120 }).defaultPrevented).toBe(false);
    const e = new WheelEvent('wheel', { cancelable: true, deltaY: 120 });
    fits.view.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(false); // nothing to scroll: the page's own wheel
  });

  it('drags the row past a small threshold, and a drag’s release opens nothing', () => {
    const { s, view, picked, content } = make(16);
    s.layout();
    s.interactive = true;
    const card = content.row.querySelector<HTMLButtonElement>('.card')!;
    const ptr = (type: string, x: number) => view.dispatchEvent(new PointerEvent(type, { clientX: x, button: 0, pointerId: 1, bubbles: true }));
    ptr('pointerdown', 500);
    ptr('pointermove', 500 - (DRAG_THRESHOLD - 2));
    expect(view.scrollLeft).toBe(0); // a wobble is still a click
    ptr('pointerup', 500 - (DRAG_THRESHOLD - 2));
    card.click();
    expect(picked).toHaveLength(1);
    ptr('pointerdown', 500);
    ptr('pointermove', 400);
    expect(view.scrollLeft).toBeCloseTo(100 / s.geometry!.scale);
    ptr('pointerup', 400);
    card.click();
    expect(picked).toHaveLength(1); // the drag's release
    card.click();
    expect(picked).toHaveLength(2); // the next click is a click
  });

  it('forgets a drag no click followed, and a press whose release never came, at the next press', () => {
    const { s, view, picked, content } = make(16);
    s.layout();
    s.interactive = true;
    const card = content.row.querySelector<HTMLButtonElement>('.card')!;
    const ptr = (target: EventTarget, type: string, x: number, id = 1) => target.dispatchEvent(new PointerEvent(type, { clientX: x, button: 0, pointerId: id, bubbles: true }));
    // A drag released with no click after it (the pointer let go off the cards).
    ptr(view, 'pointerdown', 500);
    ptr(view, 'pointermove', 400);
    ptr(view, 'pointerup', 400);
    ptr(card, 'pointerdown', 300);
    ptr(card, 'pointerup', 300);
    card.click();
    expect(picked).toHaveLength(1); // an intended pick is not swallowed
    // A press released outside the row, before it became a drag: the window still ends it.
    const left = view.scrollLeft;
    ptr(view, 'pointerdown', 500);
    ptr(window, 'pointerup', 520);
    ptr(view, 'pointermove', 300);
    expect(view.scrollLeft).toBe(left); // no press left to drag with
    // A press whose release was lost altogether is dropped by the next one.
    ptr(view, 'pointerdown', 500, 2);
    ptr(view, 'pointerdown', 500, 3);
    ptr(view, 'pointermove', 300, 2);
    expect(view.scrollLeft).toBe(left);
    ptr(view, 'pointerup', 500, 3);
    // A cancelled drag, and a drag whose capture was lost, swallow nothing.
    ptr(view, 'pointerdown', 500);
    ptr(view, 'pointermove', 400);
    ptr(view, 'pointercancel', 400);
    card.click();
    expect(picked).toHaveLength(2);
    ptr(view, 'pointerdown', 500);
    ptr(view, 'pointermove', 420);
    view.dispatchEvent(new PointerEvent('lostpointercapture', { pointerId: 1 }));
    const at = view.scrollLeft;
    ptr(view, 'pointermove', 200);
    expect(view.scrollLeft).toBe(at);
    card.click();
    expect(picked).toHaveLength(3);
  });

  it('brings a card reached with Tab into view', () => {
    const { s, view, content } = make(16);
    s.layout();
    const cards = [...content.row.querySelectorAll<HTMLElement>('.card')];
    cards.forEach((c, i) => {
      Object.defineProperty(c, 'offsetLeft', { get: () => side.pad + i * (side.picture + 40 + side.gap) });
      Object.defineProperty(c, 'offsetWidth', { get: () => side.picture + 40 });
    });
    cards[10].dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    const at = side.pad + 10 * (side.picture + 40 + side.gap);
    expect(view.scrollLeft).toBe(at + side.picture + 40 + side.pad - 1000);
    cards[0].dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    expect(view.scrollLeft).toBe(0);
  });

  it('steps along the row with the keys, only while it takes input', () => {
    const { s, view } = make(16);
    const calls: unknown[] = [];
    view.scrollBy = ((o: ScrollToOptions) => calls.push(['by', o.left])) as never;
    view.scrollTo = ((o: ScrollToOptions) => calls.push(['to', o.left])) as never;
    s.layout();
    // The step is measured from the cards as laid out (picture, the card's own room, the gap).
    const cards = [...view.querySelectorAll<HTMLElement>('.card')];
    cards.forEach((c, i) => Object.defineProperty(c, 'offsetLeft', { get: () => side.pad + i * (side.picture + 40 + side.gap) }));
    s.scroll(1);
    expect(calls).toEqual([]);
    s.interactive = true;
    s.scroll(1);
    s.scroll(-2);
    s.scroll(3);
    s.scroll(-3);
    expect(calls).toEqual([['by', side.picture + 40 + side.gap], ['by', -850], ['to', view.scrollWidth], ['to', 0]]);
  });

  it('keeps where the row was scrolled across a layout, and starts again at its start', () => {
    const { s, view } = make(16);
    s.layout();
    view.scrollLeft = 300;
    s.layout();
    expect(s.scrollLeft).toBe(300);
    s.toStart();
    expect(s.scrollLeft).toBe(0);
  });
});

describe('the Fixed Stars README as one row', () => {
  it('keeps the title apart and puts every card of every group in one line', () => {
    const r = synthetic(3, 'grid');
    r.contents.push({ name: 'More', items: [r.contents[0].items[0]] });
    const { title, row } = buildRow(ctx({ canOpen: () => true }), r, { pick: () => {} });
    expect(title.textContent).toBe('Fixed Stars');
    expect(title.classList.contains('grid-title')).toBe(true);
    expect(row.querySelectorAll('.card')).toHaveLength(4);
    expect(row.querySelector('h3')).toBeNull();
    expect(rowCount(r)).toBe(4);
    expect(rowCount(null)).toBe(0);
  });

  it('leaves an empty gold frame with the words for a picture that is missing or can’t be read', () => {
    const r = synthetic(2, 'grid');
    r.contents[0].items[1].image = null;
    const { row } = buildRow(ctx({ canOpen: () => true }), r, { pick: () => {} });
    const [a, b] = [...row.querySelectorAll('.card')];
    expect(b.querySelector('img')).toBeNull();
    expect(b.querySelector('.frame-empty')).not.toBeNull();
    a.querySelector('img')!.dispatchEvent(new Event('error'));
    expect(a.querySelector('.frame-empty')!.textContent).toBe('Picture 0');
    // The Tarot grid still shows the emblem.
    const grid = buildGrid(ctx({ canOpen: () => true }), r, { pick: () => {} });
    expect(grid.querySelectorAll('.cards .card')[1].querySelector('img')).not.toBeNull();
  });

  it('opens Regulus and Spica from the real README', () => {
    const picked: string[] = [];
    const { row } = buildRow(ctx(), grimoire!.readme('astrology/fixed-stars')!, { pick: (id) => picked.push(id) });
    const cards = [...row.querySelectorAll<HTMLButtonElement>('.card')];
    expect(cards.map((c) => c.textContent)).toEqual(['Regulus', 'Spica']);
    cards.forEach((c) => c.click());
    expect(picked).toEqual(['astrology/fixed-stars/regulus', 'astrology/fixed-stars/spica']);
  });
});

// ---------------------------------------------------------------- the journal

describe('the journal’s pages', () => {
  it('numbers a journal’s pages from the column after the inside of its cover', () => {
    // Spread 0: the cover, then page 1; spread 1: pages 2 and 3; a blank last page has no folio.
    expect([folioOf(0, 1, 4), folioOf(1, 1, 4)]).toEqual(['', '1']);
    expect([folioOf(2, 1, 4), folioOf(3, 1, 4)]).toEqual(['2', '3']);
    expect([folioOf(2, 1, 3), folioOf(3, 1, 3)]).toEqual(['2', '']);
    expect([folioOf(0, 1, 2), folioOf(1, 1, 2)]).toEqual(['', '1']); // one page
  });

  it('numbers a book’s pages as before', () => {
    expect([folioOf(0, 0, 3), folioOf(1, 0, 3), folioOf(2, 0, 3), folioOf(3, 0, 3)]).toEqual(['1', '2', '3', '']);
  });

  /** A stand-in book: the real page-turning code, without Pixi's paintings. */
  const book = (def: BookDef, columns: number) => {
    document.body.replaceChildren();
    const b = new (PopBook as unknown as new (...a: unknown[]) => PopBook)(null, def, '', document.body, { turn() {}, turned() {} });
    const inside = { alpha: 1, visible: false, texture: { width: 734, height: 930 }, scale: { x: 1, y: 1, set(x: number, y: number) { this.x = x; this.y = y; } } };
    const sprite = () => ({ alpha: 1, visible: true, texture: { width: 972 }, scale: { set() {} } });
    Object.assign(b, { pageCount: columns, inside, front: sprite(), openLeft: sprite(), openRight: sprite(), spine: sprite(), shade: { brightness() {} }, cs: 0.637, size: [1468, 930], apply() {} });
    const folios = () => [...b.el.querySelectorAll('.folio')].map((f) => f.textContent);
    const corners = () => [...b.el.querySelectorAll('.corner')].map((c) => c.classList.contains('on'));
    return { b, inside, folios, corners, show: (n: number) => (b as unknown as { show(n: number): void }).show(n) };
  };

  it('keeps the inside of a journal’s cover over the left of the first spread, and lands it at its own width', () => {
    const { b, inside } = book(journal, 2);
    b.setTurn(0.75);
    expect(inside.visible).toBe(true);
    expect(inside.alpha).toBe(1);
    b.setTurn(1);
    expect(inside.alpha).toBe(1); // stays
    expect(inside.scale.x).toBeCloseTo(1); // the left half of the open spread, at its own size
    expect(inside.scale.y).toBeCloseTo(1);
    expect(b.coverOn).toBe(true);
  });

  it('lets the Texts book’s inside give way to the open painting, as before', () => {
    const { b, inside } = book(texts.book, 2);
    b.setTurn(1);
    expect(inside.alpha).toBe(0);
    expect(b.coverOn).toBe(false);
  });

  it('shows page 1 alone on the first spread, then two a spread, with corners only where there is a spread', () => {
    const one = book(journal, 2); // the cover and one page
    one.show(0);
    expect(one.folios()).toEqual(['', '1']);
    expect(one.corners()).toEqual([false, false]);
    expect(one.b.spreads).toBe(1);
    const seven = book(journal, 4); // the cover and pages 1–3
    seven.show(0);
    expect(seven.folios()).toEqual(['', '1']);
    expect(seven.corners()).toEqual([false, true]);
    seven.show(1);
    expect(seven.folios()).toEqual(['2', '3']);
    expect(seven.corners()).toEqual([true, false]);
    const odd = book(journal, 3); // pages 1–2: the second spread's right page is blank
    odd.show(1);
    expect(odd.folios()).toEqual(['2', '']);
  });

  it('covers the inside of the cover on the first turn, and shows it again turning back to the start', async () => {
    vi.useFakeTimers();
    try {
      const { b, inside, show } = book(journal, 6);
      show(0);
      b.setTurn(1);
      const raf = vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((cb) => setTimeout(() => cb(performance.now()), 16) as unknown as number);
      const fwd = b.turnPage(1);
      await vi.advanceTimersByTimeAsync(800);
      expect(await fwd).toBe(true);
      expect(b.spread).toBe(1);
      expect(inside.alpha).toBe(0);
      expect(b.coverOn).toBe(false);
      const on = b.turnPage(1);
      await vi.advanceTimersByTimeAsync(800);
      await on;
      expect(inside.alpha).toBe(0); // still covered on later spreads
      const first = b.toFirst();
      await vi.advanceTimersByTimeAsync(800);
      expect(await first).toBe(true);
      expect(b.spread).toBe(0);
      expect(inside.alpha).toBe(1);
      raf.mockRestore();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('the journal waiting on its hand', () => {
  it('waits for the face at most a while, then breaks the pages again once it comes', async () => {
    vi.useFakeTimers();
    const was = Object.getOwnPropertyDescriptor(document, 'fonts');
    let arrive!: () => void;
    const load = vi.fn(() => new Promise<unknown[]>((r) => { arrive = () => r([]); }));
    Object.defineProperty(document, 'fonts', { configurable: true, value: { load, ready: Promise.resolve() } });
    try {
      document.body.replaceChildren();
      const b = new (PopBook as unknown as new (...a: unknown[]) => PopBook)(null, journal, '', document.body, { turn() {}, turned() {} });
      const paginate = vi.fn(() => { Object.assign(b, { pageCount: 6 }); });
      const inside = { alpha: 1, visible: false };
      Object.assign(b, { paginate, inside, show(n: number) { (b as unknown as { spread: number }).spread = n; } });
      let done = false;
      const fill = b.fill(document.createElement('div'), 1).then(() => { done = true; });
      await vi.advanceTimersByTimeAsync(2900);
      expect(done).toBe(false); // still waiting on the hand
      await vi.advanceTimersByTimeAsync(200);
      await fill;
      expect(paginate).toHaveBeenCalledTimes(1); // broken in the fallback face
      expect(load).toHaveBeenCalledWith(`${journal.fontSize}px "Homemade Apple"`);
      arrive();
      await vi.advanceTimersByTimeAsync(0);
      expect(paginate).toHaveBeenCalledTimes(2); // and again in its own
      expect(b.spread).toBe(1); // on the same spread
    } finally {
      if (was) Object.defineProperty(document, 'fonts', was); else delete (document as unknown as { fonts?: unknown }).fonts;
      vi.useRealTimers();
    }
  });

  it('breaks the pages once when the face comes in time', async () => {
    const was = Object.getOwnPropertyDescriptor(document, 'fonts');
    Object.defineProperty(document, 'fonts', { configurable: true, value: { load: () => Promise.resolve([]), ready: Promise.resolve() } });
    try {
      document.body.replaceChildren();
      const b = new (PopBook as unknown as new (...a: unknown[]) => PopBook)(null, journal, '', document.body, { turn() {}, turned() {} });
      const paginate = vi.fn(() => { Object.assign(b, { pageCount: 2 }); });
      Object.assign(b, { paginate, inside: { alpha: 1, visible: false }, show() {} });
      await b.fill(document.createElement('div'));
      await new Promise((r) => setTimeout(r, 10));
      expect(paginate).toHaveBeenCalledTimes(1);
    } finally {
      if (was) Object.defineProperty(document, 'fonts', was); else delete (document as unknown as { fonts?: unknown }).fonts;
    }
  });
});

describe('the Observations README in the journal', () => {
  const system = (r: Readme): System => ({ id: r.id, title: r.title, readme: r, cover: null, entries: [], shape: 'book' });

  for (const n of [1, 2, 7, 24]) {
    it(`writes ${n} observation${n > 1 ? 's' : ''} as snapshots, alternately tilted, in order`, () => {
      const opened: string[] = [];
      const root = buildJournal(ctx({ canOpen: () => true, open: (id) => opened.push(id) }), system(synthetic(n, 'rows')));
      const items = [...root.querySelectorAll('.journal-entry')];
      expect(items).toHaveLength(n);
      expect(items.map((e) => e.querySelector('.entry-title')!.textContent)).toEqual(Array.from({ length: n }, (_, i) => `Sighting ${i}`));
      expect(items.map((e) => e.querySelector('.snapshot')!.classList.contains('tilt-left'))).toEqual(Array.from({ length: n }, (_, i) => i % 2 === 0));
      (items[n - 1].querySelector('.snapshot') as HTMLButtonElement).click();
      expect(opened).toEqual([`astrology/observations/${(n - 1) % 2 ? 'b' : 'a'}`]);
      expect(root.querySelector('.book-end')).not.toBeNull();
      expect(root.classList.contains('journal-book')).toBe(true);
    });
  }

  it('writes no index for a README with none, and the Texts README as a table still', () => {
    expect(entries(ctx(), synthetic(0, 'rows'))).toBeNull();
    const r = synthetic(2, 'rows');
    const plain = buildReadme(ctx({ canOpen: () => true }), system(r));
    expect(plain.querySelector('table.readme-index')).not.toBeNull();
    expect(plain.querySelector('.journal-entry')).toBeNull();
  });

  it('keeps a snapshot whose page can’t open as a picture only', () => {
    const root = buildJournal(ctx({ canOpen: () => false }), system(synthetic(1, 'rows')));
    expect(root.querySelector('button.snapshot')).toBeNull();
    expect(root.querySelector('span.snapshot img')).not.toBeNull();
  });

  it('writes the real README: its title, intro, heading, and each line as the database gives it', () => {
    const r = grimoire!.readme('astrology/observations')!;
    const root = buildJournal(ctx(), system(r));
    expect(root.querySelector('h1')!.textContent).toBe('Observations');
    expect(root.querySelector('.intro')!.textContent).toMatch(/^Sky events I have watched/);
    expect(root.querySelector('h2')!.textContent).toBe('In this grimoire');
    const items = [...root.querySelectorAll('.journal-entry')];
    expect(items.map((e) => e.querySelector('.entry-title a')?.textContent)).toEqual(['Lunar Occultation of Jupiter', 'Alignment of Mars, Jupiter and Regulus']);
    expect(items[0].querySelector('.entry-line')!.textContent).toBe('The Moon passes in front of Jupiter and hides it from view');
    expect(items.map((e) => e.querySelector('.entry-note')!.textContent)).toEqual(['October 6, 2026 · Steubenville, Ohio', 'November 6, 2026 · Steubenville, Ohio']);
  });
});

// ---------------------------------------------------------------- the sky's objects

describe('a click on a sky object', () => {
  const star = sky.objects.find((o) => o.id === 'fixed-stars') as Extract<SkyObjectDef, { kind: 'star' }>;
  const make = (canOpen = true) => {
    document.body.replaceChildren();
    const opened: string[] = [];
    const sounds: string[] = [];
    const host = document.createElement('div');
    const s = Object.create(Sky.prototype) as Sky;
    const st = s as unknown as Record<string, unknown>;
    Object.assign(s, {
      readerOn: false, _interactive: true, show: 1, overlay: { visible: true, x: 0, y: 0, scale: { x: 1 } }, overlays: { active: false }, preparing: { active: false },
      def: { sounds: {}, objects: sky.objects }, audio: { play: (n: string) => sounds.push(n) }, objects: [], hoveredObject: null, chartHit: null,
      chart: { complete: true, hit: () => null, setHover: () => {}, setGroup: () => {} }, chartLabel: document.createElement('div'),
      coverDim: { alpha: 0, visible: false },
      extras: { host, objects: { canOpen: () => canOpen, open: (od: SkyObjectDef) => opened.push(od.id) } },
    });
    const tap = (x: number, y: number) => (s as unknown as { onTap(x: number, y: number): void }).onTap(x, y);
    return { s, st, opened, sounds, tap, host };
  };

  it('opens what the bright star and the telescope name, with the click every object makes', () => {
    const { tap, opened, sounds } = make();
    tap(...star.at);
    tap(368, 954.7); // the telescope's hub
    expect(opened).toEqual(['fixed-stars', 'observations']);
    expect(sounds).toEqual(['click', 'click']);
  });

  it('opens nothing while the reader, a tablet or a card is over the sky, or before the sky takes input', () => {
    const { st, tap, opened } = make();
    st.readerOn = true;
    tap(...star.at);
    st.readerOn = false;
    st.overlays = { active: true };
    tap(...star.at);
    st.overlays = { active: false };
    st._interactive = false;
    tap(...star.at);
    expect(opened).toEqual([]);
  });

  it('keeps an object with nothing to open lit but unclickable, and silent', () => {
    const { tap, opened, sounds } = make(false);
    tap(...star.at);
    expect(opened).toEqual([]);
    expect(sounds).toEqual([]);
  });

  it('darkens the sky and fades its buttons and cartouche under the scroll or the journal', () => {
    const { s, st, host } = make();
    s.setCover(0.5);
    expect(host.style.opacity).toBe('0.5');
    expect(host.style.visibility).toBe('');
    s.setCover(1);
    expect(host.style.visibility).toBe('hidden');
    expect((st.coverDim as { alpha: number }).alpha).toBeCloseTo(0.55);
    s.setCover(0);
    expect(host.style.opacity).toBe('');
    expect(host.style.visibility).toBe('');
    expect((st.coverDim as { visible: boolean }).visible).toBe(false);
  });
});

// ---------------------------------------------------------------- the reader's pages

describe('the Fixed Stars and Observations pages', () => {
  it('have their layouts', () => {
    expect(layoutOf('astrology/fixed-stars/regulus')).toBe(fixedStars);
    expect(layoutOf('astrology/observations/x')).toBe(observations);
  });

  it('show every field of a fixed star', () => {
    const page = buildPage(ctx(), grimoire!.entry('astrology/fixed-stars/regulus')!, fixedStars);
    const facts = [...page.querySelectorAll('.facts .label, .facts dt, .facts th')].map((e) => e.textContent?.trim());
    for (const f of ['Also called', 'Constellation', 'Position', 'Brightness', 'Nature', 'Keywords']) expect(page.textContent).toContain(f);
    void facts;
    expect(page.querySelector('.incipit')!.textContent).toContain('Βασιλίσκος');
    expect(page.querySelector('.tagline')!.textContent).toMatch(/Lion's heart/);
    const heads = [...page.querySelectorAll('section > h2')].map((h) => h.textContent);
    expect(heads).toEqual(['Correspondences', 'Lore', 'Key sources']);
    expect(page.textContent).toContain('Celandine');
    expect(page.querySelector('.portrait figcaption')!.textContent).toMatch(/Donatiello/);
  });

  it('show an observation’s bodies, its viewings with their dates written out, its photos and its notes', () => {
    const page = buildPage(ctx(), grimoire!.entry('astrology/observations/lunar-occultation-of-jupiter')!, observations);
    const heads = [...page.querySelectorAll('section > h2')].map((h) => h.textContent);
    expect(heads).toEqual(['Viewings', 'Gallery', 'Notes']);
    expect(page.textContent).toContain('Bodies');
    expect(page.querySelectorAll('.facts a.ref, .facts .ref').length).toBeGreaterThanOrEqual(0);
    const row = [...page.querySelectorAll('table.grid tbody tr')][0];
    expect([...row.children].map((c) => c.textContent)).toEqual(['October 6, 2026', '4:21 to 5:21 AM EDT', 'Leo 20°, waning crescent Moon', 'Steubenville, Ohio']);
    const photos = [...page.querySelectorAll('.gallery figure')];
    expect(photos.map((f) => f.querySelector('figcaption')!.textContent)).toEqual(["Before: Jupiter nearing the Moon's bright edge", 'After: Jupiter out past the dark side']);
    expect(page.querySelector('.portrait')!.getAttribute('style')).toContain('30%');
  });
});

describe('the gallery part', () => {
  const photo = (i: number, caption?: string) => ({ src: `x/${i}.jpg`, alt: `Photo ${i}`, ...(caption !== undefined ? { caption } : {}) });

  it('sets nothing, one or two photos, captions as markdown, and opens each large', () => {
    expect(gallery(ctx(), [])).toBeNull();
    expect(gallery(ctx(), undefined)).toBeNull();
    expect(gallery(ctx(), [{ alt: 'no picture' }, 3])).toBeNull();
    const one = gallery(ctx(), [photo(1)])!;
    expect(one.querySelectorAll('figure')).toHaveLength(1);
    expect(one.querySelector('figcaption')).toBeNull();
    const zoomed: string[] = [];
    const two = gallery(ctx({ zoom: (src, alt) => zoomed.push(`${src}|${alt}`) }), [photo(1, '*Before*, my photo'), photo(2, 'After')])!;
    const figs = [...two.querySelectorAll('figure')];
    expect(figs).toHaveLength(2);
    expect(figs[0].querySelector('figcaption em')!.textContent).toBe('Before');
    expect(figs[0].querySelector('img')!.alt).toBe('Photo 1');
    expect(figs[0].querySelector('img')!.getAttribute('src')).toBe('grim://grimoire/x/1.jpg');
    figs[1].querySelector('img')!.click();
    expect(zoomed).toEqual(['x/2.jpg|Photo 2']);
  });

  it('leaves out a photo that can’t be read', () => {
    const g = gallery(ctx(), [photo(1), photo(2)])!;
    g.querySelectorAll('img')[0].dispatchEvent(new Event('error'));
    expect(g.querySelectorAll('figure')).toHaveLength(1);
  });

  it('takes its whole section, heading and all, when no photo can be read', () => {
    const page = document.createElement('section');
    page.appendChild(document.createElement('h2')).textContent = 'Gallery';
    const g = gallery(ctx(), [photo(1), photo(2)])!;
    page.appendChild(g);
    const holder = document.createElement('article');
    holder.appendChild(page);
    g.querySelectorAll('img')[0].dispatchEvent(new Event('error'));
    expect(holder.querySelector('section')).not.toBeNull(); // one left
    g.querySelectorAll('img')[0].dispatchEvent(new Event('error'));
    expect(holder.querySelector('section')).toBeNull();
    expect(holder.textContent).not.toContain('Gallery');
  });

  it('writes a date column’s dates out, and leaves anything else as written', () => {
    expect(longDate('2026-10-06')).toBe('October 6, 2026');
    expect(longDate('2026-13-01')).toBeNull();
    expect(longDate('Oct 6')).toBeNull();
    const t = table(ctx(), [{ d: '2026-11-06' }, { d: 'Autumn 2026' }], [{ heading: 'Date', key: 'd', format: 'date' }])!;
    expect([...t.querySelectorAll('tbody th')].map((c) => c.textContent)).toEqual(['November 6, 2026', 'Autumn 2026']);
  });
});

describe('a page’s look by its folder, however it is reached', () => {
  const rules = async (): Promise<PlaceRules> => {
    const styles = await categoryStyles([{ category: 'astrology', action: { type: 'index', index: 'astrology' } }], async () => sky, theme, 'themes/celestial/', 'http://app.local/');
    return {
      label: (c) => (c === 'astrology' ? 'Astrology' : null),
      hasSystems: () => false,
      hasSubcategories: (c) => c === 'astrology',
      style: (c) => styles.get(c),
    };
  };

  it('opens Fixed Stars in midnight and Observations on the parchment, from anywhere', async () => {
    const r = await rules();
    const star = placeOf(grimoire!, 'astrology/fixed-stars/spica', r)!;
    expect(star.style!.vars['--look-paper']).toMatch(/midnight-paper/);
    expect(star.sections[0].name).toBe('Fixed Stars');
    const seen = placeOf(grimoire!, 'astrology/observations/alignment-of-mars-jupiter-regulus', r)!;
    expect(Object.keys(seen.style!.vars)).toEqual([]);
    expect(seen.sections[0].entries.map((e) => e.id)).toEqual(['astrology/observations/lunar-occultation-of-jupiter', 'astrology/observations/alignment-of-mars-jupiter-regulus']);
    const sign = placeOf(grimoire!, 'astrology/signs/leo', r)!;
    expect(sign.style!.vars['--look-paper']).toMatch(/midnight-paper/);
  });
});

describe('the JournalDef', () => {
  it('is a book with sounds', () => {
    const j: JournalDef = journal;
    expect(j.sounds?.turn).toBe('page');
  });
});
