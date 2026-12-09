// The .grim reader in the main process: the archive's limits and names, the manifest, and
// the database checks that guard what the pages are given.
import { createRequire } from 'node:module';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { zipFile } from './zip';
import { png } from './pictures';

const grim = createRequire(import.meta.url)('../electron/grim.cjs');
const saved = { ...grim.LIMITS };
afterEach(() => Object.assign(grim.LIMITS, saved));

const manifest = (version = 3, extra = {}) => ({
  schemaVersion: 1, title: 'Test Grimoire', defaultTheme: 'celestial',
  database: { file: 'database.json', format: 'json', version }, ...extra,
});
const entry = (id: string, extra = {}) => ({ id, title: id.split('/').pop(), ...extra });
const database = (extra: Record<string, unknown> = {}): any => ({
  database_version: 3,
  alchemy: { a: entry('alchemy/a'), b: entry('alchemy/b') },
  groups: { alchemy: [{ name: 'Elixirs', entries: ['alchemy/a'] }] },
  ...extra,
});
const bundle = (m: unknown = manifest(), db: unknown = database(), more: [string, string | Buffer][] = []) =>
  zipFile([['manifest.json', JSON.stringify(m)], ['database.json', JSON.stringify(db)], ...more]);

async function refusal(file: string): Promise<string> {
  try {
    const g = await grim.open(file);
    g.close();
  } catch (err) {
    expect(err).toBeInstanceOf(grim.GrimError);
    return (err as Error).message;
  }
  throw new Error('expected the .grim to be refused');
}

describe('opening a .grim', () => {
  it('opens a good bundle and reads its pictures', async () => {
    const g = await grim.open(bundle(manifest(), database(), [['alchemy/images/a.png', png(900, 1200)]]));
    expect(g.manifest.title).toBe('Test Grimoire');
    expect((await g.image('alchemy/images/a.png')).type).toBe('image/png');
    expect(await g.image('alchemy/images/missing.png')).toBeNull();
    expect(await g.image('database.json')).toBeNull(); // not a picture
    g.close();
  });

  it('reads an SVG drawing as a picture', async () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2 2"><path d="M0 0h2v2z"/></svg>';
    const g = await grim.open(bundle(manifest(), database(), [['spells/pages/images/marks.svg', svg]]));
    const image = await g.image('spells/pages/images/marks.svg');
    expect(image.type).toBe('image/svg+xml');
    expect(image.data.toString()).toBe(svg);
    g.close();
  });

  it('peeks at the manifest alone', async () => {
    expect((await grim.peek(bundle())).title).toBe('Test Grimoire');
  });

  it('refuses a file that is not a ZIP', async () => {
    const file = join(mkdtempSync(join(tmpdir(), 'grim-test-')), 'notes.grim');
    writeFileSync(file, 'just some text');
    expect(await refusal(file)).toBe('This file is not a .grim grimoire.');
  });

  it('refuses a ZIP with no manifest', async () => {
    expect(await refusal(zipFile([['readme.txt', 'hi']]))).toBe('This file is not a .grim grimoire.');
  });

  it('refuses unsafe names', async () => {
    for (const name of ['../evil.txt', 'a/../../evil.txt', '/abs.txt', 'C:/win.txt', 'back\\slash.txt']) {
      expect(await refusal(bundle(manifest(), database(), [[name, 'x']]))).toBe('This .grim contains a file with an unsafe name.');
    }
  });

  it('refuses the same name twice, folders included', async () => {
    expect(await refusal(bundle(manifest(), database(), [['a.png', '1'], ['a.png', '2']]))).toBe('This .grim contains the same file twice.');
    expect(await refusal(bundle(manifest(), database(), [['images/', ''], ['images/', '']]))).toBe('This .grim contains the same file twice.');
  });

  it('counts folders toward the file limit', async () => {
    grim.LIMITS.files = 3;
    expect(await refusal(bundle(manifest(), database(), [['images/', ''], ['more/', '']]))).toBe('This .grim holds too many files.');
  });

  it('refuses a file over the size limits', async () => {
    grim.LIMITS.entry = 1000;
    expect(await refusal(bundle(manifest(), database(), [['big.png', 'x'.repeat(1001)]]))).toBe('This .grim contains a file that is too large.');
    Object.assign(grim.LIMITS, saved);
    grim.LIMITS.total = 1500;
    expect(await refusal(bundle(manifest(), database(), [['a.png', 'x'.repeat(800)], ['b.png', 'x'.repeat(800)]]))).toBe('This .grim is too large to open.');
  });

  it('refuses a damaged manifest or database', async () => {
    expect(await refusal(zipFile([['manifest.json', '{nope']]))).toBe("This .grim's manifest.json is damaged.");
    expect(await refusal(zipFile([['manifest.json', JSON.stringify(manifest())]]))).toBe('This .grim has no database.');
  });
});

describe('the manifest', () => {
  it('opens database versions 3 to 6', () => {
    expect(() => grim.checkManifest(manifest(3))).not.toThrow();
    expect(() => grim.checkManifest(manifest(2))).toThrow('This .grim was made before README groups. Run Package grimoire again.');
    expect(() => grim.checkManifest(manifest(4))).not.toThrow();
    expect(() => grim.checkManifest(manifest(5))).not.toThrow();
    expect(() => grim.checkManifest(manifest(6))).not.toThrow();
    expect(() => grim.checkManifest(manifest(7))).toThrow('This .grim was made by a newer grimoire. Update the app to open it.');
  });

  it('asks for an update for a newer bundle layout', () => {
    expect(() => grim.checkManifest(manifest(3, { schemaVersion: 2 }))).toThrow('Update the app');
    expect(() => grim.checkManifest(manifest(3, { schemaVersion: 0 }))).toThrow('too old');
  });

  it('needs a title and a default theme', () => {
    expect(() => grim.checkManifest(manifest(3, { title: 5 }))).toThrow("manifest is damaged");
    expect(() => grim.checkManifest(manifest(3, { defaultTheme: undefined }))).toThrow("manifest is damaged");
    expect(() => grim.checkManifest([])).toThrow("manifest is damaged");
  });
});

describe('the database', () => {
  it('must agree with the manifest about its version', () => {
    expect(() => grim.checkDatabase(manifest(3), database({ database_version: 4 }))).toThrow('disagree');
  });

  it('reads entries in folders and leaves other data alone', () => {
    const db = database({ astrology: { charts: { 'natal-chart': { planets: [1, 2] } }, signs: { aries: entry('astrology/aries') } } });
    expect(grim.checkDatabase(manifest(), db)).toEqual([]);
  });

  it('opens a version 4 bundle with collections from end to end', async () => {
    const collections = { texts: { collections: [{ id: 'texts/hermetica', title: 'Hermetica', contents: [] }], standalone: [] } };
    const db = database({ database_version: 4, texts: { hermetica: { one: entry('texts/hermetica/one') } }, collections });
    const g = await grim.open(bundle(manifest(4), db));
    expect(g.manifest.database.version).toBe(4);
    expect(g.database.collections).toEqual(collections);
    expect(Object.keys(g.database)).toContain('texts');
    g.close();
  });

  it('reads a version 4 database without taking its collections for a category', () => {
    const collections = { texts: { collections: [{ id: 'texts/hermetica', title: 'Hermetica', contents: [{ name: null, entries: [{ id: 'texts/hermetica/one' }] }] }], standalone: [] } };
    const db = database({ database_version: 4, texts: { hermetica: { one: entry('texts/hermetica/one') } }, collections });
    expect(grim.checkDatabase(manifest(4), db)).toEqual([]);
    expect(db.collections).toEqual(collections);
  });

  it('opens a version 5 bundle whose groups have variants, keeping every entry in README order', async () => {
    const groups = { rituals: [{ name: 'Hymns', entries: ['rituals/zeus', 'rituals/zeus-astrapios', 'rituals/eros'],
      variants: { 'rituals/zeus': ['rituals/zeus-astrapios'] } }] };
    const db = database({ database_version: 5, rituals: { zeus: entry('rituals/zeus'), 'zeus-astrapios': entry('rituals/zeus-astrapios'), eros: entry('rituals/eros') }, groups });
    const g = await grim.open(bundle(manifest(5), db));
    expect(g.manifest.database.version).toBe(5);
    expect(g.database.groups.rituals[0].entries).toEqual(['rituals/zeus', 'rituals/zeus-astrapios', 'rituals/eros']);
    g.close();
  });

  it('keeps the variants that name pages of their own group, and drops the rest with a note', () => {
    const groups = { rituals: [{ name: 'Hymns', entries: ['rituals/zeus', 'rituals/zeus-astrapios', 'rituals/eros'],
      variants: { 'rituals/zeus': ['rituals/zeus-astrapios', 'rituals/nowhere', 'rituals/zeus'], 'rituals/gone': ['rituals/eros'], 'rituals/eros': 'x' } }] };
    const db = database({ database_version: 5, rituals: { zeus: entry('rituals/zeus'), 'zeus-astrapios': entry('rituals/zeus-astrapios'), eros: entry('rituals/eros') }, groups });
    const notes = grim.checkDatabase(manifest(5), db);
    expect(db.groups.rituals[0].variants).toEqual({ 'rituals/zeus': ['rituals/zeus-astrapios'] });
    expect(db.groups.rituals[0].entries).toEqual(['rituals/zeus', 'rituals/zeus-astrapios', 'rituals/eros']);
    expect(notes).toHaveLength(4);
  });

  it('leaves out variants that are not a list of pages, keeping the group', () => {
    const groups = { alchemy: [{ name: 'Elixirs', entries: ['alchemy/a'], variants: ['alchemy/a'] }] };
    const db = database({ database_version: 5, groups });
    expect(grim.checkDatabase(manifest(5), db)).toHaveLength(1);
    expect(db.groups.alchemy).toEqual([{ name: 'Elixirs', entries: ['alchemy/a'] }]);
  });

  it('needs every entry to have a title', () => {
    expect(() => grim.checkDatabase(manifest(), database({ texts: { x: { id: 'texts/x' } } }))).toThrow("database is damaged");
  });

  it('refuses two entries with the same id, even in different categories', () => {
    const db = database({ texts: { a: entry('alchemy/a') } });
    expect(() => grim.checkDatabase(manifest(), db)).toThrow('two pages share the id alchemy/a');
  });

  it('drops a picture whose path is not text, so the page shows the emblem', () => {
    const db = database({ alchemy: { a: entry('alchemy/a', { image: { src: 5 } }), b: entry('alchemy/b', { image: 'b.png' }), c: entry('alchemy/c', { image: { src: 'c.png', caption: 7, alt: 'C' } }) } });
    const notes = grim.checkDatabase(manifest(), db);
    expect(db.alchemy.a.image).toBeUndefined();
    expect(db.alchemy.b.image).toBeUndefined();
    expect(db.alchemy.c.image).toEqual({ src: 'c.png', alt: 'C' });
    expect(notes).toHaveLength(2);
  });

  it('drops group entries that name no page, or a page an earlier group holds', () => {
    const db = database({
      groups: {
        alchemy: [
          { name: 'One', entries: ['alchemy/a', 'alchemy/a', 'alchemy/nowhere', 5] },
          { name: 'Two', entries: ['alchemy/a', 'alchemy/b'] },
          { name: 'Broken' },
        ],
        nonsense: [{ name: 'X', entries: [] }],
      },
    });
    grim.checkDatabase(manifest(), db);
    expect(db.groups).toEqual({ alchemy: [{ name: 'One', entries: ['alchemy/a'] }, { name: 'Two', entries: ['alchemy/b'] }] });
  });
});
