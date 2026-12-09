// The open grimoire as the pages see it: its manifest, its entries by category, the README
// groups, and addresses for its pictures. The data arrives from the main process, already
// checked (electron/grim.cjs).

/** Top-level database keys that aren't categories (collections arrived in database version 4). */
const NOT_CATEGORIES = ['database_version', 'generated_at', 'groups', 'collections', 'readmes'];

export interface Entry {
  id: string;
  title: string;
  image?: { src: string; alt?: string; caption?: string };
  [field: string]: unknown;
}

export interface Group {
  name: string;
  /** Every page in the group, in README order, variants included (right after their page). */
  entries: string[];
  /** A page's variants, listed under it in the README's small print (database 5). */
  variants?: Record<string, string[]>;
}

/** A text collection, as the compiler writes it from the collection's README (database 4). */
export interface Collection {
  id: string;
  title: string;
  summary?: string;
  traditions?: unknown[];
  fields: { label: string; items: unknown }[];
  intro: string[];
  image?: { src: string; alt?: string; caption?: string } | null;
  /** The contents, by group; a group with no name is the plain list. Only texts that exist. */
  contents: { name: string | null; entries: { entry: Entry; note?: string }[] }[];
  /** The README's other sections, as prose sections. */
  body: unknown[];
}

/** One item of a README's index: a page (`id`) or a system (`category`), its picture and its words as written. */
export interface ReadmeItem {
  id?: string;
  category?: string;
  image: { src: string; alt?: string; caption?: string } | null;
  /** The item's lines, one per cell (a grid's card: its number, then its name). */
  text: string[];
  notes: string[];
}

/**
 * A whole README, as the compiler writes it for a category that asks for one (database 6): its
 * header, its index (`grid` when it is a picture grid, `rows` when it is a table of rows), and
 * every other part as prose sections. A `{type: "contents"}` block in the prose marks where the
 * index stood. Read through Grimoire.readme, which checks every part's shape.
 */
export interface Readme {
  id: string;
  title: string;
  summary?: string;
  traditions?: unknown[];
  fields: { label: string; items: unknown }[];
  intro: string[];
  image: { src: string; alt?: string; caption?: string } | null;
  index: string | null;
  /** The index table's column headings, when it has a heading row. */
  columns: string[];
  contents: { name: string | null; items: ReadmeItem[] }[];
  body: unknown[];
}

/**
 * A system of a category whose README lists its subfolders (Divination's Tarot and Numerology):
 * its own README, if it has one, its item in the category's README (its cover there), and its
 * pages in its README's order. A README whose index is a picture grid goes on the scroll; any
 * other, or none, in the book.
 */
export interface System {
  id: string;
  title: string;
  readme: Readme | null;
  cover: ReadmeItem | null;
  entries: Entry[];
  shape: 'scroll' | 'book';
}

export interface Collections {
  collections: Collection[];
  standalone: Entry[];
}

export interface Manifest {
  title: string;
  ownerName?: string;
  version?: string;
  defaultTheme: string;
}

export interface GrimoireData {
  manifest: Manifest;
  database: { database_version: number; groups: Record<string, Group[]> } & Record<string, unknown>;
  theme: string;
}

/** One row of an index: a page, and its variants listed under it (most rows have none). */
export interface IndexRow {
  entry: Entry;
  variants: Entry[];
}

/**
 * One divider's worth of an index.
 * - group: a README group, named.
 * - ungrouped: entries in no group, shown behind a blank divider after the groups.
 * - fallback: every entry, when the README has no groups at all.
 *
 * `rows` is the section's shape: each page with its variants under it. `entries` is the same
 * pages flattened in that order (each row's page, then its variants), which is the order the
 * reader turns through. Both come from sectionOf, so they always agree. A section built
 * without rows (a shelf's collection) has one row per entry: read it through rowsOf.
 */
export interface IndexSection {
  kind: 'group' | 'ungrouped' | 'fallback';
  name: string | null;
  entries: Entry[];
  rows?: IndexRow[];
}

/** A section's rows: its own, or one plain row for each entry. */
export function rowsOf(section: IndexSection): IndexRow[] {
  return section.rows ?? section.entries.map((entry) => ({ entry, variants: [] }));
}

/**
 * A section's rows from its pages in order and the README's variants. A variant goes under
 * its page when both are in this section; one listed under two pages stays with the first;
 * a variant whose page isn't here is a row of its own. `entries` is rebuilt from the rows.
 */
export function sectionOf(kind: IndexSection['kind'], name: string | null, entries: Entry[], variants: Record<string, string[]> = {}): IndexSection {
  const here = new Map(entries.map((e) => [e.id, e]));
  const under = new Map<string, string>(); // variant id -> its page's id
  for (const [parent, list] of Object.entries(variants)) {
    if (!here.has(parent) || !Array.isArray(list)) continue;
    for (const id of list) {
      if (typeof id !== 'string') continue;
      const its = own(variants, id);
      if (id !== parent && here.has(id) && !under.has(id) && !(Array.isArray(its) && its.length)) under.set(id, parent);
    }
  }
  const rows: IndexRow[] = [];
  const byParent = new Map<string, IndexRow>();
  for (const e of entries) {
    if (under.has(e.id)) continue;
    const row = { entry: e, variants: [] as Entry[] };
    rows.push(row);
    byParent.set(e.id, row);
  }
  for (const e of entries) {
    const parent = under.get(e.id);
    if (parent) byParent.get(parent)?.variants.push(e);
  }
  return { kind, name, rows, entries: rows.flatMap((r) => [r.entry, ...r.variants]) };
}

/**
 * A variant's short name under its page: the words their titles don't share at either end
 * ("Hymn to Zeus Keraunios" under "Hymn to Zeus" is "Keraunios"; "Hymn to Chthonic Hermes"
 * under "Hymn to Hermes" is "Chthonic"). The whole title when nothing is left.
 */
export function variantLabel(parent: string, variant: string): string {
  const a = parent.split(/\s+/), b = variant.split(/\s+/);
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  let j = 0;
  while (j < a.length - i && j < b.length - i && a[a.length - 1 - j] === b[b.length - 1 - j]) j++;
  const rest = b.slice(i, b.length - j).join(' ');
  return rest || variant;
}

export class Grimoire {
  readonly manifest: Manifest;
  readonly theme: string;
  private byId = new Map<string, Entry>();
  private pictures = new Map<string, Map<string, { src: string; alt?: string; caption?: string }>>();

  constructor(private data: GrimoireData) {
    this.manifest = data.manifest;
    this.theme = data.theme;
    for (const category of this.categories()) {
      for (const entry of this.entries(category)) this.byId.set(entry.id, entry);
    }
  }

  categories(): string[] {
    return Object.keys(this.data.database).filter((k) => !NOT_CATEGORIES.includes(k));
  }

  /**
   * A category's entries, in the database's order, including those in its folders. A folder
   * inside a category is named by its path ("astrology/signs"): only its own entries.
   */
  entries(category: string): Entry[] {
    const out: Entry[] = [];
    const [top, ...rest] = category.split('/');
    const walk = (node: unknown, depth: number) => {
      if (!node || typeof node !== 'object' || Array.isArray(node) || depth > 8) return;
      for (const value of Object.values(node as Record<string, unknown>)) {
        if (value && typeof value === 'object' && typeof (value as Entry).id === 'string') out.push(value as Entry);
        else walk(value, depth + 1);
      }
    };
    let node: unknown = this.categories().includes(top) ? this.data.database[top] : undefined;
    for (const part of rest) node = own(node, part);
    walk(node, 0);
    return rest.length ? out.filter((e) => e.id.startsWith(category + '/')) : out;
  }

  /**
   * A category's folders that hold pages, in the database's order, by path ("astrology/signs")
   * and folder name ("signs"). A folder whose records have no pages (the charts) is not one.
   */
  subcategories(category: string): { id: string; folder: string; count: number }[] {
    const data = this.categoryData(category);
    if (!data || typeof data !== 'object' || Array.isArray(data)) return [];
    const out: { id: string; folder: string; count: number }[] = [];
    for (const folder of Object.keys(data as Record<string, unknown>)) {
      const id = `${category}/${folder}`;
      const count = this.entries(id).length;
      if (count) out.push({ id, folder, count });
    }
    return out;
  }

  entry(id: string): Entry | undefined {
    return this.byId.get(id);
  }

  /**
   * A category's data as the database has it, unchecked: for readers that check it themselves,
   * such as the natal chart (chart/natal.ts). Undefined when the grimoire has no such category.
   */
  categoryData(category: string): unknown {
    return this.categories().includes(category) ? this.data.database[category] : undefined;
  }

  /**
   * The sections an index shows for a category, front to back. README groups (the compiler's
   * `x-readme-groups`) come first. A category with none but a whole README (`x-readme`) is
   * listed in that README's order: one section for each of its named groups, or one fallback
   * section when it names none. Pages the README misses go after, in the database's order.
   * With neither, it is one fallback section in the database's order.
   */
  sections(category: string, fallbackName: string): IndexSection[] {
    const all = this.entries(category);
    const given = own(this.data.database.groups, category);
    // Only well-formed groups (the main process has already checked them; this holds for any data).
    const groups = (Array.isArray(given) ? given : []).filter((g): g is { name: string; entries: string[]; variants?: Record<string, string[]> } =>
      isRecord(g) && typeof g.name === 'string' && Array.isArray(g.entries));
    if (!groups.length) {
      const readme = this.readme(category);
      const ordered = readme ? readmeSections(all, readme, fallbackName) : null;
      if (ordered) return ordered;
      return all.length ? [sectionOf('fallback', fallbackName, all)] : [];
    }
    const placed = new Set<string>();
    const sections: IndexSection[] = groups.map((g) => {
      const entries = g.entries.map((id) => (typeof id === 'string' ? this.byId.get(id) : undefined)).filter((e): e is Entry => !!e && !placed.has(e.id));
      entries.forEach((e) => placed.add(e.id));
      return sectionOf('group', g.name, entries, isRecord(g.variants) ? (g.variants as Record<string, string[]>) : {});
    });
    const rest = all.filter((e) => !placed.has(e.id));
    if (rest.length) sections.push(sectionOf('ungrouped', null, rest));
    return sections;
  }

  /**
   * A category's collections and its texts in none, in the README's order. A database older
   * than version 4 has no collections, so they are built from each entry's `collection`,
   * named after its folder, with the texts in database order.
   */
  collections(category: string): Collections {
    const all = this.entries(category);
    const raw = (this.data.database as Record<string, unknown>).collections as Record<string, unknown> | undefined;
    const found = own(raw, category);
    const data = isRecord(found) ? found : undefined;
    if (data && Array.isArray(data.collections)) {
      const out: Collection[] = [];
      const placed = new Set<string>();
      for (const c of data.collections as Record<string, unknown>[]) {
        if (!c || typeof c !== 'object' || typeof c.id !== 'string') continue;
        const contents: Collection['contents'] = [];
        for (const g of Array.isArray(c.contents) ? (c.contents as Record<string, unknown>[]) : []) {
          const entries: { entry: Entry; note?: string }[] = [];
          for (const r of Array.isArray(g?.entries) ? (g.entries as Record<string, unknown>[]) : []) {
            const entry = typeof r?.id === 'string' ? this.byId.get(r.id) : undefined; // never coerced: an object's toString may be broken
            if (!entry) continue;
            entries.push(typeof r.note === 'string' ? { entry, note: r.note } : { entry });
            placed.add(entry.id);
          }
          if (entries.length) contents.push({ name: typeof g?.name === 'string' ? g.name : null, entries });
        }
        out.push({
          id: c.id,
          title: typeof c.title === 'string' && c.title ? c.title : folderTitle(c.id),
          summary: typeof c.summary === 'string' ? c.summary : undefined,
          traditions: Array.isArray(c.traditions) ? c.traditions : undefined,
          fields: (Array.isArray(c.fields) ? c.fields : []).filter((f: Record<string, unknown>) => typeof f?.label === 'string') as Collection['fields'],
          intro: (Array.isArray(c.intro) ? c.intro : []).filter((p: unknown): p is string => typeof p === 'string'),
          image: c.image && typeof c.image === 'object' && typeof (c.image as { src?: unknown }).src === 'string' ? (c.image as Collection['image']) : null,
          contents,
          body: Array.isArray(c.body) ? c.body : [],
        });
      }
      // A text in a collection's folder that its README missed goes at the end of that
      // collection, or of one named after the folder when the README lists no such collection.
      for (const e of all) {
        if (placed.has(e.id) || typeof e.collection !== 'string' || !e.collection) continue;
        let home = out.find((c) => c.id === e.collection);
        if (!home) {
          home = { id: e.collection, title: folderTitle(e.collection), fields: [], intro: [], image: null, body: [], contents: [] };
          out.push(home);
        }
        let tail = home.contents.at(-1);
        if (!tail || tail.name !== null) { tail = { name: null, entries: [] }; home.contents.push(tail); }
        tail.entries.push({ entry: e });
        placed.add(e.id);
      }
      // Only text ids: anything else in the list is left out, never turned into text.
      const listed = new Set((Array.isArray(data.standalone) ? data.standalone : []).filter((id): id is string => typeof id === 'string'));
      const standalone = [...listed].map((id) => this.byId.get(id)).filter((e): e is Entry => !!e && !placed.has(e.id));
      // A text the README missed still gets a book, after the listed ones.
      for (const e of all) if (!placed.has(e.id) && !listed.has(e.id) && !e.collection) standalone.push(e);
      return { collections: out, standalone };
    }
    const groups = new Map<string, Entry[]>();
    const standalone: Entry[] = [];
    for (const e of all) {
      const home = typeof e.collection === 'string' && e.collection ? e.collection : null;
      if (!home) { standalone.push(e); continue; }
      if (!groups.has(home)) groups.set(home, []);
      groups.get(home)!.push(e);
    }
    const collections = [...groups].map(([id, entries]) => ({
      id, title: folderTitle(id), fields: [], intro: [], image: null, body: [],
      contents: [{ name: null, entries: entries.map((entry) => ({ entry })) }],
    }));
    return { collections, standalone };
  }

  /** A folder's whole README (database 6), checked part by part; null when there is none. */
  readme(id: string): Readme | null {
    const all = (this.data.database as Record<string, unknown>).readmes;
    if (!isRecord(all)) return null;
    const r = own(all, id);
    if (!isRecord(r)) return null;
    const strings = (v: unknown): string[] => (typeof v === 'string' ? [v] : Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
    const picture = (v: unknown) => (isRecord(v) && typeof v.src === 'string' && v.src ? (v as { src: string; alt?: string; caption?: string }) : null);
    const contents: Readme['contents'] = [];
    for (const g of Array.isArray(r.contents) ? r.contents : []) {
      if (!isRecord(g)) continue;
      const items: ReadmeItem[] = [];
      for (const it of Array.isArray(g.entries) ? g.entries : []) {
        if (!isRecord(it)) continue;
        const item: ReadmeItem = { image: picture(it.image), text: strings(it.text), notes: strings(it.notes) };
        if (typeof it.id === 'string') item.id = it.id;
        if (typeof it.category === 'string') item.category = it.category;
        items.push(item);
      }
      if (items.length) contents.push({ name: typeof g.name === 'string' && g.name ? g.name : null, items });
    }
    return {
      id,
      title: typeof r.title === 'string' && r.title ? r.title : folderTitle(id),
      summary: typeof r.summary === 'string' ? r.summary : undefined,
      traditions: Array.isArray(r.traditions) ? r.traditions : undefined,
      fields: (Array.isArray(r.fields) ? r.fields : []).filter((f): f is { label: string; items: unknown } => isRecord(f) && typeof f.label === 'string'),
      intro: strings(r.intro),
      image: picture(r.image),
      index: typeof r.index === 'string' ? r.index : null,
      columns: strings(r.columns),
      contents,
      body: Array.isArray(r.body) ? r.body : [],
    };
  }

  /** The folders directly inside a category that hold pages or a README of their own. */
  private subfolders(category: string): string[] {
    const out: string[] = [];
    const add = (id: string) => { if (!out.includes(id)) out.push(id); };
    for (const e of this.entries(category)) {
      const parts = e.id.split('/');
      if (parts.length >= 3) add(parts.slice(0, 2).join('/'));
    }
    const all = (this.data.database as Record<string, unknown>).readmes;
    if (isRecord(all)) for (const id of Object.keys(all)) if (id.startsWith(category + '/') && !id.slice(category.length + 1).includes('/')) add(id);
    return out;
  }

  /**
   * A category's systems, in the order its README lists them; any it misses come after, in
   * the database's order. Each is named by its own README, else by its link's words in the
   * category's README, else by its folder.
   */
  systems(category: string): System[] {
    const parent = this.readme(category);
    const folders = this.subfolders(category);
    const order: string[] = [];
    const covers = new Map<string, ReadmeItem>();
    for (const g of parent?.contents ?? []) {
      for (const it of g.items) {
        if (!it.category || !folders.includes(it.category) || order.includes(it.category)) continue;
        order.push(it.category);
        covers.set(it.category, it);
      }
    }
    for (const f of folders) if (!order.includes(f)) order.push(f);
    return order.map((id) => {
      const readme = this.readme(id);
      const cover = covers.get(id) ?? null;
      const title = readme?.title ?? (cover && linkWords(cover.text, id)) ?? folderTitle(id);
      return { id, title, readme, cover, entries: this.systemEntries(id, readme), shape: readme?.index === 'grid' ? 'scroll' : 'book' };
    });
  }

  /** A system's pages: those its README lists, in that order, then the rest in database order. */
  private systemEntries(id: string, readme: Readme | null): Entry[] {
    const mine = this.entries(categoryOfId(id)).filter((e) => e.id.startsWith(id + '/'));
    const placed = new Set<string>();
    const out: Entry[] = [];
    for (const g of readme?.contents ?? []) {
      for (const it of g.items) {
        const e = it.id ? mine.find((m) => m.id === it.id) : undefined;
        if (e && !placed.has(e.id)) { placed.add(e.id); out.push(e); }
      }
    }
    for (const e of mine) if (!placed.has(e.id)) out.push(e);
    return out;
  }

  /** The system a page belongs to, if its category has systems. */
  systemOf(id: string): System | null {
    return this.systems(categoryOfId(id)).find((s) => id.startsWith(s.id + '/')) ?? null;
  }

  /**
   * The picture a README shows beside a page (database 6), the first time it lists it: its own
   * folder's README first, then its category's; null when none pictures it.
   */
  readmePicture(id: string): { src: string; alt?: string; caption?: string } | null {
    // The nearest README that pictures it: its own folder's ("astrology/signs" for a sign),
    // then each folder above, up to its category's. An older grimoire without folder READMEs
    // simply has only the category's.
    const parts = id.split('/');
    for (let n = parts.length - 1; n >= 1; n--) {
      const folder = parts.slice(0, n).join('/');
      let pictures = this.pictures.get(folder);
      if (!pictures) {
        pictures = new Map();
        for (const g of this.readme(folder)?.contents ?? []) {
          for (const it of g.items) if (it.id && it.image && !pictures.has(it.id)) pictures.set(it.id, it.image);
        }
        this.pictures.set(folder, pictures);
      }
      const found = pictures.get(id);
      if (found) return found;
    }
    return null;
  }

  /** The grim:// address of a picture in the bundle. */
  imageUrl(src: string): string {
    return 'grim://grimoire/' + src.split('/').map(encodeURIComponent).join('/');
  }
}

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/**
 * A key's own value in an object from the database, or undefined. A key the database names
 * ("constructor", "toString") must never reach what every object inherits.
 */
function own(obj: unknown, key: string): unknown {
  return isRecord(obj) && Object.hasOwn(obj, key) ? obj[key] : undefined;
}

/**
 * A category's sections in its README's order. An item whose page isn't in the category is
 * skipped, and a page listed twice keeps its first place. With named groups, each is a section
 * and the rest (pages in an unnamed group, then any the README missed) follow behind a blank
 * divider; with none, every page is one fallback section, the README's first. Null when the
 * README lists none of the category's pages (Divination's lists its systems), so the category
 * keeps the database's order.
 */
function readmeSections(all: Entry[], readme: Readme, fallbackName: string): IndexSection[] | null {
  const here = new Map(all.map((e) => [e.id, e]));
  const placed = new Set<string>();
  const take = (items: ReadmeItem[]) => {
    const out: Entry[] = [];
    for (const it of items) {
      const e = it.id ? here.get(it.id) : undefined;
      if (e && !placed.has(e.id)) { placed.add(e.id); out.push(e); }
    }
    return out;
  };
  const named = readme.contents.some((g) => g.name);
  const sections: IndexSection[] = [];
  const loose: Entry[] = [];
  for (const g of readme.contents) {
    const entries = take(g.items);
    if (!named || !g.name) loose.push(...entries);
    else if (entries.length) sections.push(sectionOf('group', g.name, entries));
  }
  if (!placed.size) return null;
  loose.push(...all.filter((e) => !placed.has(e.id)));
  if (!named) return [sectionOf('fallback', fallbackName, loose)];
  if (loose.length) sections.push(sectionOf('ungrouped', null, loose));
  return sections;
}
const categoryOfId = (id: string) => id.split('/', 1)[0];

/** The words of the link to `id` in an item's text ("**[Tarot](grimoire:divination/tarot)**" → "Tarot"), or of its first link. */
export function linkWords(text: string[], id: string): string | null {
  const links = [...text.join('\n').matchAll(/\[([^\]]+)\]\(([^)\s]+)\)/g)];
  const hit = links.find((m) => m[2] === `grimoire:${id}`) ?? links[0];
  const words = hit?.[1].replace(/[*_`]/g, '').trim();
  return words || null;
}

/**
 * A system's sections for the reader's list: one for each of its README's named groups, and
 * one under the system's name for the rest. Every page is in exactly one.
 */
export function systemSections(system: System): IndexSection[] {
  const byId = new Map(system.entries.map((e) => [e.id, e]));
  const placed = new Set<string>();
  const out: IndexSection[] = [];
  for (const g of system.readme?.contents ?? []) {
    if (!g.name) continue;
    const entries = g.items.map((it) => (it.id ? byId.get(it.id) : undefined)).filter((e): e is Entry => !!e && !placed.has(e.id));
    entries.forEach((e) => placed.add(e.id));
    if (entries.length) out.push(sectionOf('group', g.name, entries));
  }
  const rest = system.entries.filter((e) => !placed.has(e.id));
  if (rest.length || !out.length) out.push(sectionOf('ungrouped', system.title, rest));
  return out;
}

/** "texts/corpus-hermeticum" → "Corpus Hermeticum". */
export function folderTitle(id: string): string {
  const last = id.split('/').filter(Boolean).at(-1) ?? id;
  return last.split('-').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
}
