// @vitest-environment happy-dom
// Hostile content reaching the pages: the sample grimoire with its fields swapped for the wrong
// kinds of value, run from a real .grim through the main process's checks and into every page's
// layout, as the app does; links to every scheme a page must never follow; markup in text; and
// titles no hand should write. Required fields are refused before the pages (hostile-grim.test.ts);
// everything else must leave the page building, with the bad part left out.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { zipFile } from './zip';
import { SAMPLE_DB } from './sample';
import { Grimoire, type GrimoireData } from '../src/engine/grimoire';
import { layoutOf } from '../src/engine/layouts';
import { plain } from '../src/engine/layouts/layout';
import { alchemy } from '../src/engine/layouts/alchemy';
import { buildPage } from '../src/engine/reader/page';
import { rich, type PageContext } from '../src/engine/reader/parts';
import { buildCollection } from '../src/engine/reader/contents';
import { buildReadme } from '../src/engine/reader/readme';
import { buildJournal } from '../src/engine/reader/journal';
import { Reader } from '../src/engine/reader/frame';
import { hrefTarget, refTarget } from '../src/engine/reader/links';
import { fontChars, titleText } from '../src/engine/titlepath';

const grim = createRequire(import.meta.url)('../electron/grim.cjs');
const sample = readFileSync(SAMPLE_DB, 'utf8');

const ctx = (): PageContext => ({
  doc: document,
  canOpen: () => true,
  open: () => {},
  scrollTo: () => {},
  imageUrl: (src) => 'grim://grimoire/' + src,
  zoom: () => {},
});

const LONG = 'Ω'.repeat(20_000);
// Every wrong kind of value a field could hold, the empty and the enormous included.
const HOSTILE: [string, unknown][] = [
  ['a number', 42], ['NaN text', 'NaN'], ['null', null], ['true', true], ['an empty list', []], ['an empty object', {}],
  ['a list of numbers', [1, 2, 3]], ['a list of nulls', [null, null]], ['a list of lists', [[['deep']]]],
  ['an object of numbers', { a: 1, b: [2] }], ['an object that cannot become text', { toString: 1, valueOf: 1 }],
  ['a list of objects that cannot become text', [{ toString: 1 }, { valueOf: [] }]], ['20,000 characters', LONG], ['markup', '<img src=x onerror="alert(1)"><script>alert(2)</script>'],
];

/** Every entry of a database (entries are the objects with an id and a title). */
function entriesOf(node: unknown, out: Record<string, unknown>[] = []): Record<string, unknown>[] {
  if (!node || typeof node !== 'object' || Array.isArray(node)) return out;
  for (const value of Object.values(node as Record<string, unknown>)) {
    if (value && typeof value === 'object' && !Array.isArray(value) && typeof (value as any).id === 'string') out.push(value as Record<string, unknown>);
    else entriesOf(value, out);
  }
  return out;
}

const REQUIRED = new Set(['id', 'title']);

/** Swaps every optional field of every entry (or, one level down, every item or key in it) for `value`. */
function poisoned(value: unknown, depth: 0 | 1): Record<string, unknown> {
  const db = JSON.parse(sample);
  for (const entry of entriesOf(db)) {
    for (const key of Object.keys(entry)) {
      if (REQUIRED.has(key)) continue;
      const v = entry[key];
      if (depth === 0) entry[key] = value;
      else if (Array.isArray(v)) entry[key] = v.map(() => value);
      else if (v && typeof v === 'object') entry[key] = Object.fromEntries(Object.keys(v).map((k) => [k, value]));
    }
  }
  return db;
}

/** Through a real .grim and the main process's checks, then every page with its own layout and the plain one. */
async function buildAll(db: Record<string, unknown>, expectTitles = true) {
  const manifest = { schemaVersion: 1, title: 'Sample Grimoire', defaultTheme: 'celestial', database: { file: 'database.json', format: 'json', version: db.database_version } };
  const file = zipFile([['manifest.json', JSON.stringify(manifest)], ['database.json', JSON.stringify(db), { deflate: true }]]);
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const opened = await grim.open(file);
  opened.close();
  const data: GrimoireData = { manifest: opened.manifest, database: opened.database, theme: 'celestial' };
  const g = new Grimoire(data);
  let built = 0;
  for (const category of g.categories()) {
    // Everything the scenes read to lay out their indexes, and every book built from it.
    g.sections(category, category);
    for (const sub of g.subcategories(category)) {
      g.sections(sub.id, sub.folder);
      const readme = g.readme(sub.id);
      if (readme) buildJournal(ctx(), { id: sub.id, title: readme.title, readme, cover: null, entries: g.entries(sub.id), shape: 'book' });
    }
    const { collections } = g.collections(category);
    for (const c of collections) buildCollection(ctx(), c);
    for (const system of g.systems(category)) buildReadme(ctx(), system);
    g.readme(category);
    g.readmePicture(category);
    for (const entry of g.entries(category)) {
      for (const layout of [layoutOf(entry.id) ?? plain, plain]) {
        const page = buildPage(ctx(), entry, layout);
        if (expectTitles) expect(page.textContent, entry.id).toContain(entry.title);
        // Text stays text: nothing in a field becomes markup that runs or loads.
        expect(page.querySelector('script, iframe, object, embed, img[onerror], [onerror], [onload]'), entry.id).toBeNull();
        built++;
      }
    }
  }
  vi.restoreAllMocks();
  return built;
}

describe('a sample grimoire with every optional field the wrong kind of value', () => {
  it('builds the untouched sample first, so the counts below mean something', async () => {
    expect(await buildAll(JSON.parse(sample))).toBe(50);
  });

  for (const [name, value] of HOSTILE) {
    it(`opens and builds every page when each field is ${name}`, async () => {
      expect(await buildAll(poisoned(value, 0))).toBe(50);
    }, 20_000);
    it(`opens and builds every page when each item in a field is ${name}`, async () => {
      expect(await buildAll(poisoned(value, 1))).toBe(50);
    }, 20_000);
  }

  it('stays responsive with 20,000-character text in every item of every field', async () => {
    const started = Date.now();
    expect(await buildAll(poisoned(LONG, 1))).toBe(50);
    expect(Date.now() - started).toBeLessThan(15_000);
  }, 30_000);

  it('refuses a database grown past the per-file limit, with a sentence, before any page', async () => {
    await expect(buildAll(poisoned('Ω'.repeat(100_000), 1))).rejects.toThrow('This .grim contains a file that is too large.');
    vi.restoreAllMocks();
  }, 30_000);
});

// The parts of the database outside the pages: groups (and their variants), collections and
// READMEs. Every node at one depth of each is swapped for each wrong value in turn.
function poisonedTop(key: 'groups' | 'collections' | 'readmes', value: unknown, depth: number): Record<string, unknown> {
  const db = JSON.parse(sample);
  const swap = (node: unknown, d: number): unknown => {
    if (d === depth) return value;
    if (Array.isArray(node)) return node.map((n) => swap(n, d + 1));
    if (node && typeof node === 'object') return Object.fromEntries(Object.entries(node).map(([k, v]) => [k, swap(v, d + 1)]));
    return node;
  };
  db[key] = swap(db[key], 0);
  return db;
}

describe('a sample grimoire with its groups, collections or READMEs broken', () => {
  for (const key of ['groups', 'collections', 'readmes'] as const) {
    for (const depth of [0, 1, 2, 3, 4]) {
      it(`opens and builds everything with each part of ${key}, ${depth} levels down, the wrong kind of value`, async () => {
        for (const [name, value] of HOSTILE) {
          await expect(buildAll(poisonedTop(key, value, depth)), `${name}`).resolves.toBe(50);
        }
      }, 60_000);
    }
  }

  it('treats categories, groups and pages named like built-in properties as names only', async () => {
    const db = JSON.parse(sample);
    const reserved = ['constructor', '__proto__', 'toString', 'hasOwnProperty', 'valueOf', 'prototype'];
    // Own keys, as JSON.parse makes them from a .grim's database, even "__proto__" (Object.assign
    // or a plain assignment would set the object's prototype instead).
    const put = (o: object, k: string, v: unknown) => Object.defineProperty(o, k, { value: v, enumerable: true, writable: true, configurable: true });
    for (const name of reserved) {
      put(db, name, JSON.parse(`{"${name}": {"id": "${name}/${name}", "title": "${name}"}}`));
      put(db.groups, name, [{ name, entries: [`${name}/${name}`], variants: JSON.parse(`{"${name}/${name}": ["${name}/${name}"]}`) }]);
    }
    // Groups for reserved categories the database doesn't have, and a broken toString in a group.
    put(db.groups, 'isPrototypeOf', [{ name: 'x', entries: ['alchemy/gold-ink'] }]);
    db.groups.alchemy[0].entries.push({ toString: 1 }, { valueOf: 'x' });
    db.groups.alchemy[0].variants = JSON.parse('{"__proto__": ["alchemy/gold-ink"], "alchemy/aurum-potabile": [{"toString": 1}]}');
    db.collections = JSON.parse('{"__proto__": {"collections": []}, "constructor": {"collections": [{"id": "constructor/x", "contents": [{"entries": [{"id": {"toString": 1}}]}]}]}}');
    db.readmes = JSON.parse('{"__proto__": {"id": "__proto__", "title": "x"}, "toString": {"toString": 1}}');
    expect(await buildAll(db)).toBe(50 + reserved.length * 2);
  });

  // Found in review: a category named like a built-in property with no groups of its own
  // reached the inherited value, and a standalone text that wasn't text was turned into text.
  it('builds categories named like built-in properties that have no groups, collections or README', async () => {
    const db = JSON.parse(sample);
    const reserved = ['constructor', '__proto__', 'toString', 'hasOwnProperty', 'valueOf', 'prototype', 'isPrototypeOf'];
    const put = (o: object, k: string, v: unknown) => Object.defineProperty(o, k, { value: v, enumerable: true, writable: true, configurable: true });
    for (const name of reserved) put(db, name, JSON.parse(`{"${name}": {"id": "${name}/${name}", "title": "${name}"}, "sub": {"x": {"id": "${name}/sub/x", "title": "x"}}}`));
    expect(await buildAll(db)).toBe(50 + reserved.length * 4);
  });

  it('keeps the standalone texts that are ids, and leaves out the rest', async () => {
    const db = JSON.parse(sample);
    const texts = Object.keys(db.texts);
    db.collections.texts.standalone = [{ toString: 1, valueOf: 1 }, 7, null, ['x'], 'texts/nowhere'];
    expect(await buildAll(db)).toBe(50);
    expect(texts.length).toBeGreaterThan(0);
  });
});

describe('a large grimoire', () => {
  it('builds its index, its frame\'s list and its pages quickly: 5,000 entries, one with a 100,000-character title', async () => {
    const db = JSON.parse(sample);
    for (let i = 0; i < 5000; i++) db.alchemy[`e${i}`] = { id: `alchemy/e${i}`, title: `Elixir ${i}`, notes: 'x'.repeat(200) };
    db.alchemy.long = { id: 'alchemy/long', title: 'T'.repeat(100_000) };
    db.groups.alchemy[0].entries.push(...Object.keys(db.alchemy).filter((k) => k.startsWith('e')).map((k) => `alchemy/${k}`));
    const started = Date.now();
    const manifest = { schemaVersion: 1, title: 'Large', defaultTheme: 'celestial', database: { file: 'database.json', format: 'json', version: db.database_version } };
    const opened = await grim.open(zipFile([['manifest.json', JSON.stringify(manifest)], ['database.json', JSON.stringify(db), { deflate: true }]]));
    opened.close();
    const g = new Grimoire({ manifest: opened.manifest, database: opened.database, theme: 'celestial' });
    const sections = g.sections('alchemy', 'Alchemy');
    expect(sections.reduce((n, sec) => n + sec.entries.length, 0)).toBe(5003);
    // The reader's frame with its list of every page in the category, open on the long one.
    document.body.replaceChildren();
    const reader = new Reader(document.body, g, sections, { paper: 'p.png', category: 'Alchemy', layout: alchemy, play: () => {} }, { back: () => {}, pick: () => {}, path: () => {} });
    await reader.openList(sections[0]);
    expect(document.querySelectorAll('.sheet .row').length).toBeGreaterThan(5000);
    await reader.openPage('alchemy/long');
    await reader.turnTo('alchemy/e4999');
    const entries = g.entries('alchemy');
    for (const entry of [entries[0], entries[2500], g.entry('alchemy/long')!]) buildPage(ctx(), entry, alchemy);
    document.body.replaceChildren();
    expect(Date.now() - started).toBeLessThan(10_000);
  }, 30_000);
});

describe('links a page must never follow', () => {
  const schemes = [
    'javascript:alert(1)', 'JaVaScRiPt:alert(1)', ' javascript:alert(1)', 'vbscript:msgbox(1)', 'file:///C:/Windows/win.ini', 'file:///etc/hosts',
    'data:text/html,<script>alert(1)</script>', 'blob:app://grimoire/1', 'grim://grimoire/database.json', 'app://grimoire/launcher.html',
    'chrome://settings', 'devtools://devtools/x', 'ms-settings:privacy', 'smb://server/share', 'mailto:a@b.c', 'grimoire:../../etc', 'grimoire:',
    '//example.com/x', '\\\\server\\share', 'https:/example.com', 'http//example.com',
  ];

  it('opens none of them, as a page link or anything else', () => {
    for (const s of schemes) {
      expect(hrefTarget(s).kind, s).toBe('none');
      expect(refTarget(s).kind, s).toBe('none');
    }
  });

  it('draws none of them as a link: the words stay, the address goes nowhere', () => {
    const host = document.createElement('div');
    for (const s of schemes) {
      host.replaceChildren(rich(ctx(), `[words](${s}) and <a href="${s}">more</a>`));
      expect(host.querySelector('a, [href]'), s).toBeNull();
      expect(host.textContent, s).toContain('words');
    }
  });

  it('shows web addresses as text only', () => {
    const host = document.createElement('div');
    host.replaceChildren(rich(ctx(), '[site](https://example.com/a?b=1#c)'));
    expect(host.querySelector('a, [href]')).toBeNull();
    expect(host.textContent).toContain('https://example.com/a?b=1#c');
  });
});

describe('markup in text', () => {
  it('is shown as the characters it is, never made into elements', () => {
    const host = document.createElement('div');
    const markup = '<script>alert(1)</script><img src=x onerror=alert(2)><iframe src="https://example.com"></iframe><svg onload=alert(3)><style>*{display:none}</style>';
    host.replaceChildren(rich(ctx(), markup));
    expect(host.querySelector('script, img, iframe, svg, style')).toBeNull();
    expect(host.textContent).toBe(markup);
  });
});

describe('titles no hand should write', () => {
  const themeDir = resolve(__dirname, '../themes/celestial');
  const home = JSON.parse(readFileSync(resolve(themeDir, 'scenes/home/scene.json'), 'utf8'));
  const fontFile = resolve(themeDir, home.title.font.file);
  const bytes = readFileSync(fontFile);
  const chars = fontChars(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));

  it('writes nothing for long, empty, odd or non-text titles, quickly', () => {
    const started = Date.now();
    for (const raw of ['T'.repeat(10_000), 'x'.repeat(1_000_000), '', '\u200b', '\ud800', 'Codex 🜍', 'מגילה', 'كتاب', 'A\u202eB', 'a\u0000b', 42, null, {}, ['Codex']]) {
      expect(titleText(raw, 18, chars), JSON.stringify(raw).slice(0, 40)).toBeNull();
    }
    expect(Date.now() - started).toBeLessThan(1000);
  });
});
