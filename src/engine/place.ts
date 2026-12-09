// Where an entry lives, for a link from another category's page: the name and the list the
// reader shows beside it, as that category's own index lists its pages. A category whose
// theme index is an orb lists a page under its system (a tarot card under "Tarot"); a category
// with collections lists one section per collection, then its pages in none; a category whose
// index says its folders are read apart (`subcategories`, Astrology) lists a page with its own
// folder's pages, as that folder's README orders them, under the folder's name; any other
// category lists its sections as its README groups them. Which categories have systems or
// subcategories comes from the theme's indexes, never from the folders alone: Texts'
// collection folders are neither.
import type { Collections, Grimoire, IndexSection } from './grimoire';
import { folderTitle, systemSections } from './grimoire';
import type { Place } from './reader/frame';
import { categoryOf } from './reader/links';
import type { ReaderStyle } from './reader/style';

/** A shelf's sections: one for each collection, then its texts in none, under the category's name. */
export function shelfSections(found: Collections, label: string) {
  const sections = new Map<string, IndexSection>(found.collections.map((c) => [c.id, {
    kind: 'group', name: c.title, entries: c.contents.flatMap((g) => g.entries.map((r) => r.entry)),
  } satisfies IndexSection]));
  const loose: IndexSection = { kind: 'ungrouped', name: label, entries: found.standalone };
  return { sections, loose, all: [...sections.values(), ...(loose.entries.length ? [loose] : [])] };
}

export interface PlaceRules {
  /** The name the scene gives a category, if it has one. */
  label(category: string): string | null;
  /** Whether the category's theme index shows systems (an orb). */
  hasSystems(category: string): boolean;
  /** How the category's reader looks and lists, when its index says (style.ts). */
  style?(category: string): ReaderStyle | undefined;
  /** Whether the category's index reads its folders apart (`subcategories: true`). */
  hasSubcategories?(category: string): boolean;
  /** The name the theme gives one of those folders ("astrology/signs" → "Signs"), if it has one. */
  folderLabel?(folder: string): string | null;
}

export function placeOf(grimoire: Grimoire, id: string, rules: PlaceRules): Place | null {
  if (!grimoire.entry(id)) return null;
  const category = categoryOf(id);
  if (rules.hasSystems(category)) {
    const system = grimoire.systemOf(id);
    if (system) return withStyle({ category: system.title, sections: systemSections(system) }, rules.style?.(category));
  }
  if (rules.hasSubcategories?.(category)) {
    const parts = id.split('/');
    if (parts.length > 2) {
      const folder = parts.slice(0, 2).join('/');
      const label = rules.folderLabel?.(folder) ?? folderTitle(folder);
      const sections = grimoire.sections(folder, label);
      // The path reads "Astrology › Signs › Leo": the category, then its folder's list.
      const name = rules.label(category) ?? category.charAt(0).toUpperCase() + category.slice(1);
      if (sections.some((s) => s.entries.some((e) => e.id === id))) return withStyle({ category: name, sections }, rules.style?.(folder) ?? rules.style?.(category));
    }
  }
  const label = rules.label(category) ?? category.charAt(0).toUpperCase() + category.slice(1);
  const found = grimoire.collections(category);
  const sections = found.collections.length ? shelfSections(found, label).all : grimoire.sections(category, label);
  return withStyle({ category: label, sections }, rules.style?.(category));
}

const withStyle = (place: Place, style: ReaderStyle | undefined): Place => (style ? { ...place, style } : place);

/**
 * The categories whose theme index is an orb, from the scene's objects and a way to read an
 * index's kind (main.ts reads each index.json once). An object without an index, or whose
 * index can't be read, has no systems.
 */
export async function systemCategories(
  objects: readonly { category: string; action?: { type: string; index?: string } }[],
  kindOf: (index: string) => Promise<string>,
): Promise<Set<string>> {
  const out = new Set<string>();
  await Promise.all(objects.map(async (o) => {
    const index = o.action?.type === 'index' ? o.action.index : undefined;
    if (!index) return;
    try { if ((await kindOf(index)) === 'orb') out.add(o.category); } catch { /* no systems */ }
  }));
  return out;
}

/**
 * The categories whose theme index reads their folders apart (`subcategories: true`), each
 * with the names the index gives its folders, by path ("astrology/signs" → "Signs"). From the
 * scene's objects and a way to read an index (main.ts reads each index.json once).
 */
export async function subcategoryCategories(
  objects: readonly { category: string; action?: { type: string; index?: string } }[],
  read: (index: string) => Promise<{ subcategories?: unknown; labels?: Record<string, string> } | null>,
): Promise<Map<string, Map<string, string>>> {
  const out = new Map<string, Map<string, string>>();
  await Promise.all(objects.map(async (o) => {
    const index = o.action?.type === 'index' ? o.action.index : undefined;
    if (!index) return;
    try {
      const def = await read(index);
      if (def?.subcategories !== true) return;
      const labels = new Map<string, string>();
      for (const [folder, label] of Object.entries(def.labels ?? {})) {
        if (typeof label === 'string' && label.trim()) labels.set(`${o.category}/${folder}`, label.trim());
      }
      out.set(o.category, labels);
    } catch { /* read as one */ }
  }));
  return out;
}
