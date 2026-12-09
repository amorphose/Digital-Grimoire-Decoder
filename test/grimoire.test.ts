// The grimoire as the pages see it: entries by category and the sections an index shows.
import { describe, expect, it } from 'vitest';
import { Grimoire, type GrimoireData } from '../src/engine/grimoire';

const entry = (id: string, extra = {}) => ({ id, title: id.split('/').pop()!, ...extra });
const data = (alchemy: Record<string, unknown>, groups: { name: string; entries: string[] }[] = []): GrimoireData => ({
  manifest: { title: 'T', defaultTheme: 'celestial' },
  database: { database_version: 3, generated_at: 'now', alchemy, astrology: { charts: { 'natal-chart': { sun: 'cancer' } } }, groups: { alchemy: groups } },
  theme: 'celestial',
});

describe('Grimoire', () => {
  const alchemy = { a: entry('alchemy/a'), b: entry('alchemy/b'), colors: { c: entry('alchemy/c') }, d: entry('alchemy/d') };

  it('lists categories and walks into folders, skipping other data', () => {
    const g = new Grimoire(data(alchemy));
    expect(g.categories()).toEqual(['alchemy', 'astrology']);
    expect(g.entries('alchemy').map((e) => e.id)).toEqual(['alchemy/a', 'alchemy/b', 'alchemy/c', 'alchemy/d']);
    expect(g.entries('astrology')).toEqual([]);
    expect(g.entry('alchemy/c')?.title).toBe('c');
  });

  it('does not take the collections for a category', () => {
    const d = data(alchemy);
    d.database.collections = { texts: { collections: [{ id: 'texts/hermetica', title: 'Hermetica' }], standalone: [] } };
    const g = new Grimoire(d);
    expect(g.categories()).toEqual(['alchemy', 'astrology']);
    expect(g.entry('texts/hermetica')).toBeUndefined();
  });

  it('shows README groups in order, then entries in no group behind a blank divider', () => {
    const g = new Grimoire(data(alchemy, [{ name: 'Colors', entries: ['alchemy/c'] }, { name: 'Elixirs', entries: ['alchemy/d', 'alchemy/a'] }]));
    expect(g.sections('alchemy', 'Recipes').map((s) => [s.kind, s.name, s.entries.map((e) => e.id)])).toEqual([
      ['group', 'Colors', ['alchemy/c']],
      ['group', 'Elixirs', ['alchemy/d', 'alchemy/a']],
      ['ungrouped', null, ['alchemy/b']],
    ]);
  });

  it('has no blank divider when every entry is in a group', () => {
    const g = new Grimoire(data({ a: entry('alchemy/a') }, [{ name: 'Elixirs', entries: ['alchemy/a'] }]));
    expect(g.sections('alchemy', 'Recipes').map((s) => s.kind)).toEqual(['group']);
  });

  it('falls back to one named divider when the README has no groups', () => {
    const g = new Grimoire(data(alchemy));
    const sections = g.sections('alchemy', 'Recipes');
    expect(sections).toHaveLength(1);
    expect(sections[0]).toMatchObject({ kind: 'fallback', name: 'Recipes' });
    expect(sections[0].entries).toHaveLength(4);
  });

  it('shows nothing for an empty category', () => {
    expect(new Grimoire(data({})).sections('alchemy', 'Recipes')).toEqual([]);
  });

  it('addresses pictures inside the bundle, encoding each part of the path', () => {
    const g = new Grimoire(data({}));
    expect(g.imageUrl('alchemy/images/aurum potabile#1.png')).toBe('grim://grimoire/alchemy/images/aurum%20potabile%231.png');
  });
});
