// Backward compatibility: every later version of the app must still open a grimoire made for
// 1.0. test/fixtures/grimoire-1.0.grim is the sample grimoire as 1.0 packaged it (bundle schema
// 1, database version 6). It is frozen: never rebuild or edit it. When the bundle or database
// format changes, add a new frozen fixture beside it and keep this one.
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Grimoire } from '../src/engine/grimoire';

const grim = createRequire(import.meta.url)('../electron/grim.cjs');
const FIXTURE = resolve(__dirname, 'fixtures/grimoire-1.0.grim');
const SHA256 = '8e962bc3051fad8f07f495acd3243b1836aaa3385625c3681ef5133b8a8ebe6c';

const IDS = [
  'alchemy/aurum-potabile', 'alchemy/gold-ink',
  'astrology/fixed-stars/regulus', 'astrology/fixed-stars/spica', 'astrology/houses/tenth',
  'astrology/observations/alignment-of-mars-jupiter-regulus', 'astrology/observations/lunar-occultation-of-jupiter',
  'astrology/planets/jupiter', 'astrology/signs/capricorn', 'astrology/signs/leo', 'astrology/signs/scorpio',
  'divination/numerology/soul-urge', 'divination/tarot/magician',
  'entities/hermes', 'entities/mnemosyne', 'entities/yaldabaoth',
  'materials/frankincense', 'materials/gold', 'materials/storax',
  'rituals/hymn-to-chthonic-hermes', 'rituals/hymn-to-hermes',
  'spells/dream-request-hermes',
  'symbols/heralds-staff', 'symbols/white-cypress',
  'texts/orphic-gold-tablets/petelia',
];
const CATEGORIES = ['alchemy', 'astrology', 'divination', 'entities', 'materials', 'rituals', 'spells', 'symbols', 'texts'];
const READMES = [
  'astrology', 'astrology/fixed-stars', 'astrology/houses', 'astrology/observations', 'astrology/planets',
  'astrology/signs', 'divination', 'divination/numerology', 'divination/tarot', 'entities', 'materials', 'spells', 'symbols',
];
const PICTURES = ['images/placeholder.jpg', 'images/placeholder.png'];

/** Every picture path the database names. */
function sources(value: unknown, out = new Set<string>()): Set<string> {
  if (Array.isArray(value)) value.forEach((v) => sources(v, out));
  else if (value && typeof value === 'object') {
    for (const [key, v] of Object.entries(value)) {
      if (key === 'src' && typeof v === 'string') out.add(v);
      else sources(v, out);
    }
  }
  return out;
}

afterEach(() => vi.restoreAllMocks());

describe('a grimoire made for 1.0', () => {
  it('is still the frozen file', () => {
    expect(createHash('sha256').update(readFileSync(FIXTURE)).digest('hex')).toBe(SHA256);
  });

  it('is bundle schema 1 with database version 6, and the launcher accepts it', async () => {
    const manifest = await grim.peek(FIXTURE);
    expect(manifest.schemaVersion).toBe(1);
    expect(manifest.database).toEqual({ file: 'database.json', format: 'json', version: 6 });
    expect(manifest).toMatchObject({ title: 'Sample Grimoire', version: '1.0', defaultTheme: 'celestial', entries: 26, images: 2 });
  });

  it('opens with its database passing every check, with nothing to report', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const g = await grim.open(FIXTURE);
    try {
      expect(g.database.database_version).toBe(6);
      expect(warn).not.toHaveBeenCalled();
    } finally {
      g.close();
    }
  });

  it('keeps every entry, group, collection, README and chart', async () => {
    const g = await grim.open(FIXTURE);
    try {
      const book = new Grimoire({ manifest: g.manifest, database: g.database, theme: 'celestial' });
      expect(book.categories()).toEqual(CATEGORIES);
      const ids = CATEGORIES.flatMap((c) => book.entries(c).map((e) => e.id));
      expect(ids).toEqual(IDS);
      for (const id of IDS) expect(book.entry(id)?.title, id).toBeTruthy();

      const groups = (c: string) => book.sections(c, 'All').map((s) => [s.kind, s.name, s.entries.map((e) => e.id)]);
      expect(groups('alchemy')).toEqual([
        ['group', 'Elixirs and Potions', ['alchemy/aurum-potabile']],
        ['group', 'Colors', ['alchemy/gold-ink']],
      ]);
      expect(groups('rituals')).toEqual([['group', 'Hymns', ['rituals/hymn-to-hermes', 'rituals/hymn-to-chthonic-hermes']]]);

      const texts = book.collections('texts');
      expect(texts.standalone).toEqual([]);
      expect(texts.collections.map((c) => [c.id, c.title, c.contents.flatMap((p) => p.entries.map((e) => e.entry.id))])).toEqual([
        ['texts/orphic-gold-tablets', 'Orphic Gold Tablets', ['texts/orphic-gold-tablets/petelia']],
      ]);

      expect(Object.keys(g.database.readmes)).toEqual(READMES);
      for (const id of READMES) expect(book.readme(id), id).not.toBeNull();

      expect(Object.keys(g.database.astrology.charts)).toEqual(['natal-chart']);
    } finally {
      g.close();
    }
  });

  it('shows every picture it names', async () => {
    const g = await grim.open(FIXTURE);
    try {
      expect([...sources(g.database)].sort()).toEqual(PICTURES);
      for (const src of PICTURES) {
        const picture = await g.image(src);
        expect(picture?.data.length, src).toBeGreaterThan(0);
      }
    } finally {
      g.close();
    }
  });
});
