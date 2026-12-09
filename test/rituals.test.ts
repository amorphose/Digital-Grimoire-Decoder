// @vitest-environment happy-dom
// The Rituals scroll: variants kept with their page from the database to the scroll and the
// reader's list, the scroll's table and merged columns, the scroll's shape on screen, and the
// theme's scroll settings.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SAMPLE_DB } from './sample';
import { Grimoire, sectionOf, variantLabel, type Entry, type Group, type GrimoireData } from '../src/engine/grimoire';
import { buildTable, cellItems, names } from '../src/engine/scrolltable';
import { Scroll, scrollGeometry } from '../src/engine/scroll';
import { rituals } from '../src/engine/layouts/rituals';
import { layouts } from '../src/engine/layouts';
import { Reader } from '../src/engine/reader/frame';
import type { ScrollDef } from '../src/engine/types';

const entry = (id: string, title: string, extra: Record<string, unknown> = {}) => ({ id, title, ...extra });
const mat = (name: string, ref?: string) => (ref ? { name, ref } : { name });

/** A small Rituals: three hymns (Zeus with two epithets, Hermes with one) and an offering. */
function data(version = 5, groups?: unknown): GrimoireData {
  const r = (slug: string, title: string, materials: unknown[] = []) => entry(`rituals/${slug}`, title, { materials, offered_to: [{ name: title.split(' ').pop() }] });
  return {
    manifest: { title: 'T', defaultTheme: 'celestial' },
    database: {
      database_version: version,
      rituals: {
        'hymn-to-zeus': r('hymn-to-zeus', 'Hymn to Zeus', [mat('Storax', 'materials/storax')]),
        'hymn-to-zeus-astrapios': r('hymn-to-zeus-astrapios', 'Hymn to Zeus Astrapios', [mat('Frankincense', 'materials/frankincense')]),
        'hymn-to-zeus-keraunios': r('hymn-to-zeus-keraunios', 'Hymn to Zeus Keraunios', [mat('Aromatics'), mat('Storax', 'materials/storax')]),
        'hymn-to-eros': r('hymn-to-eros', 'Hymn to Eros', [mat('Aromatics')]),
        'hymn-to-hypnos': r('hymn-to-hypnos', 'Hymn to Hypnos', [mat('Aromatics'), mat('Poppy', 'materials/poppy')]),
        'hymn-to-hermes': r('hymn-to-hermes', 'Hymn to Hermes', [mat('Frankincense', 'materials/frankincense')]),
        'hymn-to-chthonic-hermes': r('hymn-to-chthonic-hermes', 'Hymn to Chthonic Hermes', [mat('Aromatics'), mat('Milk', 'materials/milk')]),
        chytroi: r('chytroi', "Hermes's Chytroi", [mat('Seeds')]),
        stray: r('stray', 'A Stray Rite'),
      },
      materials: {
        storax: entry('materials/storax', 'Storax'),
        frankincense: entry('materials/frankincense', 'Frankincense'),
        poppy: entry('materials/poppy', 'Poppy'),
        milk: entry('materials/milk', 'Milk', { uses: [{ name: 'libations' }] }),
      },
      groups: {
        rituals: (groups as Group[] | undefined) ?? [
          {
            name: 'Hymns',
            entries: ['rituals/hymn-to-eros', 'rituals/hymn-to-hermes', 'rituals/hymn-to-chthonic-hermes', 'rituals/hymn-to-hypnos',
              'rituals/hymn-to-zeus', 'rituals/hymn-to-zeus-astrapios', 'rituals/hymn-to-zeus-keraunios'],
            variants: { 'rituals/hymn-to-hermes': ['rituals/hymn-to-chthonic-hermes'], 'rituals/hymn-to-zeus': ['rituals/hymn-to-zeus-astrapios', 'rituals/hymn-to-zeus-keraunios'] },
          },
          { name: 'Offerings', entries: ['rituals/chytroi'] },
        ],
      },
    },
    theme: 'celestial',
  };
}

const ids = (list: Entry[]) => list.map((e) => e.id.replace('rituals/', ''));
const shape = (g: Grimoire) => g.sections('rituals', 'Rites').map((s) => [s.name, (s.rows ?? []).map((r) => [r.entry.id.replace('rituals/', ''), ids(r.variants)])]);

describe('variants, from the database to the sections', () => {
  it('keeps each page with its variants, in README order, with nothing listed twice', () => {
    const g = new Grimoire(data());
    expect(shape(g)).toEqual([
      ['Hymns', [['hymn-to-eros', []], ['hymn-to-hermes', ['hymn-to-chthonic-hermes']], ['hymn-to-hypnos', []], ['hymn-to-zeus', ['hymn-to-zeus-astrapios', 'hymn-to-zeus-keraunios']]]],
      ['Offerings', [['chytroi', []]]],
      [null, [['stray', []]]],
    ]);
  });

  it('turns through the pages in README order, each variant after its page', () => {
    const [hymns] = new Grimoire(data()).sections('rituals', 'Rites');
    expect(ids(hymns.entries)).toEqual(['hymn-to-eros', 'hymn-to-hermes', 'hymn-to-chthonic-hermes', 'hymn-to-hypnos', 'hymn-to-zeus', 'hymn-to-zeus-astrapios', 'hymn-to-zeus-keraunios']);
  });

  it('still lists every page, each once, when the variants name pages that are not there', () => {
    const g = new Grimoire(data(5, [{
      name: 'Hymns',
      entries: ['rituals/hymn-to-zeus', 'rituals/hymn-to-zeus-astrapios', 'rituals/hymn-to-eros'],
      variants: { 'rituals/hymn-to-zeus': ['rituals/hymn-to-zeus-astrapios', 'rituals/nowhere', 'rituals/hymn-to-zeus'], 'rituals/gone': ['rituals/hymn-to-eros'] },
    }]));
    const [hymns] = g.sections('rituals', 'Rites');
    expect(hymns.rows!.map((r) => [r.entry.id, ids(r.variants)])).toEqual([['rituals/hymn-to-zeus', ['hymn-to-zeus-astrapios']], ['rituals/hymn-to-eros', []]]);
    const listed = g.sections('rituals', 'Rites').flatMap((s) => ids(s.entries));
    expect(new Set(listed).size).toBe(listed.length);
    expect(listed).toHaveLength(9);
  });

  it('keeps a variant under its first page only, and never nests a page that has variants of its own', () => {
    const s = sectionOf('group', 'G', [entry('a', 'A'), entry('b', 'B'), entry('c', 'C')], { a: ['b', 'c'], b: ['c'] });
    expect(s.rows!.map((r) => [r.entry.id, r.variants.map((v) => v.id)])).toEqual([['a', ['c']], ['b', []]]);
    expect(s.entries.map((e) => e.id)).toEqual(['a', 'c', 'b']);
  });

  it('reads an older database (no variants) as plain rows', () => {
    const g = new Grimoire(data(4, [{ name: 'Hymns', entries: ['rituals/hymn-to-zeus', 'rituals/hymn-to-zeus-astrapios'] }]));
    expect(g.sections('rituals', 'Rites')[0].rows!.every((r) => r.variants.length === 0)).toBe(true);
  });

  it('falls back to one plain list when the README has no groups', () => {
    const g = new Grimoire(data(5, []));
    const sections = g.sections('rituals', 'Rites');
    expect(sections.map((s) => [s.kind, s.name])).toEqual([['fallback', 'Rites']]);
    expect(sections[0].entries).toHaveLength(9);
  });

  it('names a variant by the words its title adds to its page', () => {
    expect(variantLabel('Hymn to Zeus', 'Hymn to Zeus Keraunios')).toBe('Keraunios');
    expect(variantLabel('Hymn to Hermes', 'Hymn to Chthonic Hermes')).toBe('Chthonic');
    expect(variantLabel('Hymn to Dionysus', 'Hymn to Dionysus Amphietes')).toBe('Amphietes');
    expect(variantLabel('Hymn to Zeus', 'Hymn to Zeus')).toBe('Hymn to Zeus');
  });
});

describe('the scroll table', () => {
  const g = new Grimoire(data());
  const sections = g.sections('rituals', 'Rites');
  const materials = { field: 'materials', merge: true };
  const row = (id: string) => sections.flatMap((s) => s.rows!).find((r) => r.entry.id === id)!;

  it('merges a page and its variants, first appearance first, with no repeats', () => {
    expect(cellItems(row('rituals/hymn-to-zeus'), materials)).toEqual(['Storax', 'Frankincense', 'Aromatics']);
  });

  it('keeps every item a variant brings, Aromatics included', () => {
    expect(cellItems(row('rituals/hymn-to-hermes'), materials)).toEqual(['Frankincense', 'Aromatics', 'Milk']);
  });

  it('keeps a single row exactly as its page has it', () => {
    expect(cellItems(row('rituals/hymn-to-hypnos'), materials)).toEqual(['Aromatics', 'Poppy']);
    expect(cellItems(row('rituals/hymn-to-eros'), materials)).toEqual(['Aromatics']);
  });

  it('reads names from lists and plain text', () => {
    expect(names([{ name: ' Zeus ' }, 'Hera', { title: 'x' }, ''])).toEqual(['Zeus', 'Hera']);
    expect(names('Dawn')).toEqual(['Dawn']);
    expect(names(undefined)).toEqual([]);
  });

  it('draws a group row per group, one row per page, and the variants on its small line', () => {
    const picked: string[] = [];
    const table = buildTable(document, sections, [{ field: 'title' }, { field: 'offered_to' }, materials], { pick: (id) => picked.push(id) });
    // No heading line, and nothing reacts to the pointer passing over.
    expect(table.tHead).toBeNull();
    expect(table.querySelectorAll('th')).toHaveLength(0);
    expect([...table.querySelectorAll('tr.group')].map((t) => t.textContent)).toEqual(['Hymns', 'Offerings', '']);
    expect([...table.querySelectorAll('.rite')].map((b) => b.textContent)).toEqual(['Hymn to Eros', 'Hymn to Hermes', 'Hymn to Hypnos', 'Hymn to Zeus', "Hermes's Chytroi", 'A Stray Rite']);
    const zeus = table.querySelector('.rite[data-id="rituals/hymn-to-zeus"]')!.closest('tr')!;
    expect([...zeus.querySelectorAll('.variant')].map((b) => b.textContent)).toEqual(['Astrapios', 'Keraunios']);
    expect(zeus.querySelector('.variants')!.textContent).toBe('Astrapios · Keraunios');
    expect(zeus.cells[2].textContent).toBe('Storax · Frankincense · Aromatics');
    // Every page can be opened from the table, each by its own id, and no variant has a row of its own.
    expect(table.querySelectorAll('tr.entry')).toHaveLength(6);
    (table.querySelector('.variant[data-id="rituals/hymn-to-zeus-keraunios"]') as HTMLElement).click();
    expect(picked).toEqual(['rituals/hymn-to-zeus-keraunios']);
  });

  it('sets names as text, never as markup', () => {
    const d = data();
    (d.database.rituals as Record<string, Entry>)['hymn-to-eros'].title = '<img src=x onerror=alert(1)>';
    const g2 = new Grimoire(d);
    const table = buildTable(document, g2.sections('rituals', 'Rites'), [{ field: 'title' }], { pick: () => {} });
    expect(table.querySelector('img')).toBeNull();
    expect(table.querySelector('.rite')!.textContent).toBe('<img src=x onerror=alert(1)>');
  });
});

describe('the reader beside the scroll', () => {
  it('lists both groups, the variants indented under their page, and turns through them in README order', async () => {
    document.body.replaceChildren();
    const g = new Grimoire(data());
    const sections = g.sections('rituals', 'Rites');
    const picks: string[] = [];
    const reader = new Reader(document.body, g, sections, { paper: 'p.png', category: 'Rituals', layout: rituals, play: () => {} }, {
      back: () => {}, pick: (id) => picks.push(id), path: () => {}, step: () => false,
    });
    await reader.openDirect(sections[0], 'rituals/hymn-to-zeus-astrapios', true);
    expect([...document.querySelectorAll('.sheet .list h3')].map((h) => h.textContent)).toEqual(['Hymns', 'Offerings', '']);
    const rows = [...document.querySelectorAll<HTMLElement>('.sheet .row')];
    expect(rows.map((r) => [r.textContent, r.classList.contains('variant')])).toEqual([
      ['Hymn to Eros', false], ['Hymn to Hermes', false], ['Chthonic', true], ['Hymn to Hypnos', false],
      ['Hymn to Zeus', false], ['Astrapios', true], ['Keraunios', true], ["Hermes's Chytroi", false], ['A Stray Rite', false],
    ]);
    expect(document.querySelector('.sheet .row.current')!.textContent).toBe('Astrapios');
    expect(reader.neighbor(-1)).toBe('rituals/hymn-to-zeus');
    expect(reader.neighbor(1)).toBe('rituals/hymn-to-zeus-keraunios');
    // Every rite is on the open list, so moving between them turns the page in place.
    expect(reader.holds('rituals/chytroi')).toBe(true);
    // The path names the group, but it is not a level to go back to.
    expect(document.querySelector('.path')!.textContent).toBe('Rituals›Hymns›Hymn to Zeus Astrapios');
    expect(document.querySelectorAll('.path button')).toHaveLength(1);
    await reader.closeDirect();
  });

  it('has a Rituals page layout', () => {
    expect(layouts.rituals).toBe(rituals);
    expect(rituals.facts.map(([label]) => label)).toEqual(['Offered to', 'Type', 'Timing', 'Purpose']);
  });
});

describe("the scroll's shape", () => {
  const dir = resolve(__dirname, '../themes/celestial/indexes/rituals');
  const def: ScrollDef = JSON.parse(readFileSync(resolve(dir, 'index.json'), 'utf8'));

  it('starts with the bottom roll behind the top one', () => {
    const g = scrollGeometry(def, 1920, 1080, 400, 167);
    const bottomTop = g.start + g.closed - def.bottom.feather;
    const mid = (b: [number, number]) => (b[0] + b[1]) / 2;
    expect(bottomTop + mid(def.bottom.band)).toBeCloseTo(mid(def.top.band));
    expect(g.closed).toBeLessThan(0);
  });

  it('unrolls a short table only as far as it needs, on screen and centered', () => {
    const g = scrollGeometry(def, 1920, 1080, 400, 167);
    expect(g.sheet).toBe(400);
    expect(g.overflow).toBe(false);
    expect(g.x).toBeCloseTo((1920 - def.width * g.scale) / 2);
    const below = def.bottom.band[1] - def.bottom.feather + 4;
    expect(g.y + (g.start + g.sheet + below) * g.scale).toBeLessThanOrEqual(1080);
  });

  it('keeps the table readable on small screens', () => {
    for (const [w, h] of [[1280, 720], [1024, 768], [1366, 768]]) {
      const g = scrollGeometry(def, w, h, 5000, 167);
      expect(def.fontSize * g.scale, `${w}x${h}`).toBeGreaterThanOrEqual(15 - 1e-9);
    }
  });

  it('unrolls a long table to the screen and scrolls the rest inside', () => {
    for (const [w, h] of [[1920, 1080], [1280, 720], [2560, 1440], [3440, 1440], [1024, 768]]) {
      const g = scrollGeometry(def, w, h, 5000, 167);
      expect(g.overflow, `${w}x${h}`).toBe(true);
      const below = def.bottom.band[1] - def.bottom.feather + 4;
      const total = (g.start + g.sheet + below) * g.scale;
      expect(total, `${w}x${h}`).toBeLessThanOrEqual(h * 0.93);
      expect(total, `${w}x${h}`).toBeGreaterThan(h * 0.85);
      expect(def.width * g.scale, `${w}x${h}`).toBeLessThanOrEqual(w);
    }
  });

  it("matches the theme's images", () => {
    // webp: the canvas size sits in the VP8X header (24-bit, minus one) for images with alpha.
    const size = (file: string) => {
      const b = readFileSync(resolve(dir, file));
      expect(b.toString('ascii', 12, 16), file).toBe('VP8X');
      return [b.readUIntLE(24, 3) + 1, b.readUIntLE(27, 3) + 1];
    };
    for (const file of [def.rolled.image, def.top.image, def.bottom.image, def.strip.image]) expect(size(file)[0], file).toBe(def.width);
    expect(size(def.strip.image)[1]).toBe(def.strip.height);
    expect(def.top.cut).toBe(size(def.top.image)[1]);
    expect(def.text[0]).toBeGreaterThan(205); // inside the gold borders at x 205..880
    expect(def.text[1]).toBeLessThan(880);
  });
});

// The sample grimoire (test/sample-grimoire).
describe('the scroll on the page', () => {
  const def: ScrollDef = JSON.parse(readFileSync(resolve(__dirname, '../themes/celestial/indexes/rituals/index.json'), 'utf8'));
  const sections = new Grimoire(data()).sections('rituals', 'Rites');
  afterEach(() => { vi.unstubAllGlobals(); document.body.innerHTML = ''; });

  it('keeps everything on it out of reach while a page is open over it', () => {
    const host = document.createElement('div');
    const scroll = new Scroll(host, def, '/', buildTable(document, sections, def.columns, { pick: () => {} }));
    expect(scroll.root.inert).toBe(true);
    scroll.interactive = true;
    expect(scroll.root.inert).toBe(false);
    scroll.interactive = false;
    expect(scroll.root.inert).toBe(true);
  });

  it('keeps the place it is read to when the window is resized', () => {
    const scroll = new Scroll(document.createElement('div'), def, '/', buildTable(document, sections, def.columns, { pick: () => {} }));
    const text = scroll.root.querySelector('.scroll-text') as HTMLElement;
    // A table 3,000 px long in a box 600 px high. Measuring it at full height loses the place,
    // as a browser does.
    let top = 0;
    let full = 3000;
    Object.defineProperty(text, 'clientHeight', { get: () => 600 });
    Object.defineProperty(text, 'scrollHeight', { get: () => { if (text.style.height === 'auto') top = 0; return full; } });
    Object.defineProperty(text, 'scrollTop', { get: () => top, set: (v: number) => { top = v; } });
    scroll.layout();
    text.scrollTop = 1500;
    scroll.layout();
    expect(text.scrollTop).toBe(1500);
    // A wider window: the table is shorter now, and the place is kept within it.
    full = 1800;
    scroll.layout();
    expect(text.scrollTop).toBe(1200);
  });

  it('puts nothing on the page when its art fails to load', async () => {
    vi.stubGlobal('Image', class { src = ''; naturalHeight = 0; decode() { return Promise.reject(new Error('no image')); } });
    const host = document.createElement('div');
    const listen = vi.spyOn(window, 'addEventListener');
    await expect(Scroll.load(host, def, '/', buildTable(document, sections, def.columns, { pick: () => {} }))).rejects.toThrow('no image');
    expect(host.childElementCount).toBe(0);
    expect(listen.mock.calls.some(([type]) => type === 'resize')).toBe(false);
    listen.mockRestore();
  });
});

describe('the Rituals in the sample grimoire', () => {
  const g = new Grimoire({ manifest: { title: 'T', defaultTheme: 'celestial' }, database: { groups: {}, ...JSON.parse(readFileSync(SAMPLE_DB, 'utf8')) }, theme: 'celestial' });

  it('merges the Hermes hymn with its Chthonic variant, first appearance first', () => {
    const def: ScrollDef = JSON.parse(readFileSync(resolve(__dirname, '../themes/celestial/indexes/rituals/index.json'), 'utf8'));
    const rows = g.sections('rituals', 'Rites').flatMap((s) => s.rows!);
    expect(rows.map((r) => r.entry.id)).toEqual(['rituals/hymn-to-hermes']);
    expect(rows[0].variants.map((v) => v.id)).toEqual(['rituals/hymn-to-chthonic-hermes']);
    const materials = def.columns.find((c) => c.field === 'materials')!;
    expect(cellItems(rows[0], materials)).toEqual(['Frankincense', 'Storax']);
  });
});
