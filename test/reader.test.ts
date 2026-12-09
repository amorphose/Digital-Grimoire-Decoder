// @vitest-environment happy-dom
// The reader: the light formatting in text, links, building pages from the .grim's data
// (including bad data), and the frame's list, side panel, path back and picture overlay.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SAMPLE_DB } from './sample';
import { Grimoire, type Entry, type GrimoireData } from '../src/engine/grimoire';
import { alchemy } from '../src/engine/layouts/alchemy';
import { rituals } from '../src/engine/layouts/rituals';
import { plain, type Layout } from '../src/engine/layouts/layout';
import { parseInline, plainText } from '../src/engine/reader/inline';
import { hrefTarget, refTarget } from '../src/engine/reader/links';
import { buildPage } from '../src/engine/reader/page';
import { UNSUPPORTED, rich, type PageContext } from '../src/engine/reader/parts';
import { Reader } from '../src/engine/reader/frame';

const ctx = (over: Partial<PageContext> = {}): PageContext & { opened: string[] } => {
  const opened: string[] = [];
  return {
    doc: document,
    canOpen: (id) => id.startsWith('alchemy/'),
    open: (id) => { opened.push(id); },
    scrollTo: () => {},
    imageUrl: (src) => 'grim://grimoire/' + src,
    zoom: () => {},
    opened,
    ...over,
  };
};
const headings = (root: HTMLElement) => [...root.querySelectorAll('section > h2')].map((h) => h.textContent);

describe('inline formatting', () => {
  it('reads italics, bold, links and markers', () => {
    expect(parseInline('*Homeric Hymn* 206 and **bold** x<sup>3</sup>')).toEqual([
      { t: 'em', c: [{ t: 'text', v: 'Homeric Hymn' }] },
      { t: 'text', v: ' 206 and ' },
      { t: 'strong', c: [{ t: 'text', v: 'bold' }] },
      { t: 'text', v: ' x' },
      { t: 'sup', c: [{ t: 'text', v: '3' }] },
    ]);
    expect(parseInline('see [*Kykeon*](grimoire:alchemy/kykeon).')).toEqual([
      { t: 'text', v: 'see ' },
      { t: 'link', href: 'grimoire:alchemy/kykeon', c: [{ t: 'em', c: [{ t: 'text', v: 'Kykeon' }] }] },
      { t: 'text', v: '.' },
    ]);
  });

  it('keeps unmatched marks, escapes and editorial brackets as written', () => {
    expect(plainText('a * b and 2*3')).toBe('a * b and 2*3');
    expect(plainText('**open')).toBe('**open');
    expect(plainText('\\*not italic\\*')).toBe('*not italic*');
    expect(plainText('&lt;restored&gt; and <ε>')).toBe('<restored> and <ε>');
  });

  it('stays quick on long runs of marks that never close, keeping them as text', () => {
    const cases = [
      '['.repeat(28),
      '['.repeat(5000),
      '*'.repeat(5000),
      '**'.repeat(3000),
      '<sup>'.repeat(2000),
      '[*[**[<sup>'.repeat(800),
      '['.repeat(3000) + '](x)', // one closing pair at the very end
      '[a] '.repeat(3000) + '[b](grimoire:alchemy/kykeon)', // many labels that are not links
      '*a **b [c '.repeat(2000) + '*',
    ];
    for (const src of cases) {
      const t0 = performance.now();
      const out = plainText(src);
      const ms = performance.now() - t0;
      // A guard against runaway time, not a benchmark: the slowest case takes about 230 ms on a
      // fast machine and more on a busy one, while a runaway would take many seconds.
      expect(ms, `${src.slice(0, 12)}… (${src.length} chars) took ${ms.toFixed(0)} ms`).toBeLessThan(1000);
      expect(out.length).toBeGreaterThan(0);
    }
    expect(plainText('['.repeat(28))).toBe('['.repeat(28));
    expect(plainText('[lacuna … *Hymn* 3')).toBe('[lacuna … Hymn 3'); // formatting after a stray bracket still works
  });

  it('never turns text into markup', () => {
    const host = document.createElement('div');
    host.appendChild(rich(ctx(), '<img src=x onerror="alert(1)"> <b>no</b> <script>x</script>'));
    expect(host.querySelector('img, b, script')).toBeNull();
    expect(host.textContent).toBe('<img src=x onerror="alert(1)"> <b>no</b> <script>x</script>');
  });

  it('shows a web link as its words and address, never as a link out', () => {
    const host = document.createElement('div');
    host.appendChild(rich(ctx(), 'Antonopoulos, [*Sci. Rep.* 16](https://doi.org/10.1038/x)'));
    expect(host.querySelector('a')).toBeNull();
    expect(host.querySelector('.url')?.textContent).toBe('https://doi.org/10.1038/x');
    host.replaceChildren(rich(ctx(), '[bad](javascript:alert(1))'));
    expect(host.querySelector('a')).toBeNull();
    expect(host.textContent).toBe('bad)');
  });
});

describe('links', () => {
  it('tells pages, sections and web addresses apart', () => {
    expect(hrefTarget('grimoire:alchemy/kykeon')).toEqual({ kind: 'entry', id: 'alchemy/kykeon' });
    expect(hrefTarget('grimoire:astrology/signs/taurus#mars-in-taurus')).toEqual({ kind: 'entry', id: 'astrology/signs/taurus', anchor: 'mars-in-taurus' });
    expect(hrefTarget('#method')).toEqual({ kind: 'anchor', anchor: 'method' });
    expect(hrefTarget('https://example.org/a')).toEqual({ kind: 'web', url: 'https://example.org/a' });
    expect(hrefTarget('javascript:alert(1)')).toEqual({ kind: 'none' });
    expect(hrefTarget('grimoire:../etc')).toEqual({ kind: 'none' });
    expect(refTarget('materials/barley')).toEqual({ kind: 'entry', id: 'materials/barley' });
    expect(refTarget(42)).toEqual({ kind: 'none' });
  });

  it('opens Alchemy refs in place and leaves refs into other categories plain', () => {
    const c = ctx();
    const page = buildPage(c, recipe(), alchemy);
    const quint = [...page.querySelectorAll<HTMLElement>('a.ref')].find((a) => a.textContent === 'Quintessence of Wine')!;
    quint.click();
    expect(c.opened).toEqual(['alchemy/quintessence-of-wine']);
    const later = [...page.querySelectorAll('.ref-later')].map((s) => s.textContent);
    expect(later).toContain('Barley');
    expect(later).toContain('Demeter');
  });
});

/** A recipe shaped like the compiler writes it, with every kind of item detail. */
function recipe(over: Partial<Entry> = {}): Entry {
  return {
    id: 'alchemy/test',
    title: 'Test Draught',
    image: { src: 'alchemy/pages/images/test.png', alt: 'A cup', caption: '*Codex*, 1461.' },
    sections: ['Correspondences', 'Materials', 'Equipment', 'Method', 'Operations', 'Key sources', 'Notes'],
    traditions: [{ name: 'Hermetic' }],
    also_called: [{ name: 'water of life' }, { name: 'aqua vitae', qualifier: 'Latin' }],
    made_from: [{ name: 'Barley', ref: 'materials/barley' }, { name: 'Water' }],
    type: 'potion',
    uses: [{ name: 'restoring youth' }],
    correspondences: {
      element: [{ name: 'Aether', note: 'the fifth element' }],
      astrology: [{ name: 'Asteroid 1108 Demeter', modern: true }],
      attributed_to: [{ name: 'Demeter', ref: 'entities/demeter' }],
    },
    materials: [
      { name: 'Barley', ref: 'materials/barley', description: 'coarse meal' },
      { name: 'Quintessence of Wine', ref: 'alchemy/quintessence-of-wine', description: 'to mix in' },
      { name: 'Hades and Persephone', description: 'two names', members: [{ name: 'Hades', ref: 'entities/hades' }, { name: 'Persephone' }] },
    ],
    operations: [{ name: 'Grinding', description: 'turning barley into meal' }],
    key_sources: [{ text: '*Homeric Hymn to Demeter* 206' }, { text: 'A modern study', modern: true }],
    body: [
      { heading: 'Equipment', level: 3, anchor: 'equipment', blocks: [{ type: 'list', ordered: false, items: ['A mortar'] }] },
      { heading: 'Method', level: 3, anchor: 'method', blocks: [{ type: 'list', ordered: true, items: ['Grind.', 'Stir.'] }] },
      { heading: 'Notes', level: 3, anchor: 'notes', personal: true, blocks: [{ type: 'paragraph', text: 'My own note.' }] },
    ],
    ...over,
  };
}

describe('the Alchemy page', () => {
  it('follows the recipe’s own section order', () => {
    const page = buildPage(ctx(), recipe(), alchemy);
    expect(headings(page)).toEqual(['Correspondences', 'Materials', 'Equipment', 'Method', 'Operations', 'Key sources', 'Notes']);
    expect(page.querySelector('h1')?.textContent).toBe('Test Draught');
    expect(page.querySelector('.traditions')?.textContent).toBe('Hermetic');
  });

  it('keeps qualifiers, notes, ✦ and each member of a row', () => {
    const text = buildPage(ctx(), recipe(), alchemy).textContent!;
    expect(text).toContain('aqua vitae (Latin)');
    expect(text).toContain('Aether — the fifth element');
    expect(text).toContain('Asteroid 1108 Demeter ✦');
    expect(text).toContain('A modern study ✦');
    const page = buildPage(ctx(), recipe(), alchemy);
    const row = [...page.querySelectorAll('.named .row')].find((r) => r.textContent?.includes('Hades'))!;
    expect([...row.querySelectorAll('dt .item')].map((i) => i.textContent)).toEqual(['Hades', 'Persephone']);
  });

  it('shows personal Notes, and gives empty sections no heading', () => {
    expect(buildPage(ctx(), recipe(), alchemy).textContent).toContain('My own note.');
    const bare = recipe({ correspondences: undefined, body: (recipe().body as unknown[]).slice(0, 2) });
    expect(headings(buildPage(ctx(), bare, alchemy))).toEqual(['Materials', 'Equipment', 'Method', 'Operations', 'Key sources']);
  });

  it('still shows prose the layout and section list don’t know about', () => {
    const extra = recipe({ body: [...(recipe().body as unknown[]), { heading: 'Variations', level: 3, anchor: 'variations', blocks: [{ type: 'paragraph', text: 'With honey.' }] }] });
    const page = buildPage(ctx(), extra, alchemy);
    expect(headings(page).at(-1)).toBe('Variations');
    expect(page.textContent).toContain('With honey.');
  });

  it('draws every block type the compiler writes, nested', () => {
    const page = buildPage(ctx(), recipe({
      sections: ['Lore'],
      body: [{
        heading: 'Lore', level: 3, anchor: 'lore',
        blocks: [
          { type: 'paragraph', segments: [{ text: 'Before.' }, { n: '1.5', text: 'After.' }] },
          { type: 'verse', lines: [{ n: '1', text: 'Hear me' }] },
          { type: 'quote', blocks: [{ type: 'paragraph', text: 'NEPHERIERI' }] },
          { type: 'table', header: ['1', '2'], rows: [['A', 'B']] },
          { type: 'image', src: 'spells/x.svg', alt: 'marks', caption: 'Traced' },
          { type: 'note', marker: '1', text: 'Ptolemy.' },
          { type: 'collapsible', label: 'In my chart', blocks: [{ type: 'original', language: 'Greek', blocks: [{ type: 'paragraph', text: 'μῆνιν' }] }] },
        ],
        original: { language: 'Coptic', range: '1.1–2.25', blocks: [{ type: 'paragraph', text: 'ⲁⲛⲟⲕ' }] },
        subsections: [{ heading: 'Sun in Cancer', level: 4, anchor: 'sun-in-cancer', blocks: [{ type: 'paragraph', text: 'Mine.' }] }],
      }],
    }), plain);
    for (const sel of ['sup.marker', '.verse .line', 'blockquote', 'table td', 'figure.inline img', 'p.note', 'details summary', 'details.original', '.subsection h3']) {
      expect(page.querySelector(sel), sel).not.toBeNull();
    }
    expect(page.textContent).toContain('ⲁⲛⲟⲕ');
    expect(page.textContent).toContain('μῆνιν');
    expect(page.querySelector('.unsupported')).toBeNull();
  });

  it('survives malformed data: one quiet line per bad part, the rest still shows', () => {
    const page = buildPage(ctx(), recipe({
      title: 5 as unknown as string,
      sections: ['Materials', 'Method', 'Correspondences', 7 as unknown as string],
      materials: [null, 'oops', { name: 'Water', description: 'cold' }] as unknown[],
      correspondences: 'not an object' as unknown,
      traditions: 'Hermetic' as unknown,
      image: { src: 12 } as unknown as Entry['image'],
      body: [
        null,
        { heading: 'Method', level: 3, anchor: 'method', blocks: [{ type: 'mystery' }, { type: 'list', ordered: true, items: 'not a list' }, { type: 'paragraph', text: 'Stir.' }] },
      ] as unknown[],
    }), alchemy);
    expect(page.textContent).toContain('Water');
    expect(page.textContent).toContain('Stir.');
    expect(page.querySelectorAll('.unsupported').length).toBeGreaterThanOrEqual(3);
    expect(page.querySelector('.unsupported')?.textContent).toBe(UNSUPPORTED);
  });

  it('stops at very deep nesting instead of running away', () => {
    let deep: Record<string, unknown> = { type: 'paragraph', text: 'bottom' };
    for (let i = 0; i < 50; i++) deep = { type: 'quote', blocks: [deep] };
    const page = buildPage(ctx(), recipe({ sections: ['Deep'], body: [{ heading: 'Deep', level: 3, anchor: 'deep', blocks: [deep] }] }), plain);
    expect(page.textContent).not.toContain('bottom');
    expect(page.querySelector('.unsupported')).not.toBeNull();
  });
});

/**
 * The headings a page should show, worked out from the entry's data alone, without the page
 * builder: each listed section that has content, in the entry's order, then any prose
 * section the list doesn't name. A section the builder dropped would be missing here.
 */
function expectedHeadings(entry: Entry, layout: Layout): string[] {
  const full = (v: unknown) => (Array.isArray(v) ? v.length > 0 : typeof v === 'string' ? v.length > 0 : false);
  const body = Array.isArray(entry.body) ? (entry.body as Record<string, unknown>[]) : [];
  const proseFull = (s: Record<string, unknown>) => full(s.blocks) || !!s.original || full(s.subsections);
  const out: string[] = [];
  const listed = (entry.sections as string[]) ?? [];
  for (const heading of listed) {
    const part = layout.sections[heading];
    if (part) {
      const data = entry[part.field] as Record<string, unknown> | unknown[] | undefined;
      const has = part.part === 'labeled'
        ? !!data && !Array.isArray(data) && (part.rows === 'all'
          ? Object.values(data).some(full)
          : part.rows.some(([, key]) => full((data as Record<string, unknown>)[key])))
        : full(data);
      if (has) out.push(heading);
    } else if (body.some((s) => s.heading === heading && proseFull(s))) out.push(heading);
  }
  for (const s of body) if (!listed.includes(s.heading as string) && proseFull(s)) out.push(s.heading as string);
  return out;
}

describe('expected headings', () => {
  it('are worked out from the data, so a dropped section would show', () => {
    expect(expectedHeadings(recipe(), alchemy)).toEqual(['Correspondences', 'Materials', 'Equipment', 'Method', 'Operations', 'Key sources', 'Notes']);
    expect(headings(buildPage(ctx(), recipe(), alchemy))).toEqual(expectedHeadings(recipe(), alchemy));
  });
});

// The owner's own grimoire, when there is one. A new grimoire from the template has no pages
// yet, so these skip themselves there; every other test uses its own small examples.
describe('every page in the sample grimoire', () => {
  // Tests run from _system/decoder/ (npm test); the database sits beside it in _system/.
  const file = SAMPLE_DB;
  let grimoire: Grimoire | null = null;
  const database = JSON.parse(readFileSync(file, 'utf8'));
  grimoire = new Grimoire({ manifest: { title: 'T', defaultTheme: 'celestial' }, database: { groups: {}, ...database }, theme: 'celestial' });
  const recipes = grimoire?.entries('alchemy') ?? [];
  const all = grimoire ? grimoire.categories().flatMap((c) => grimoire!.entries(c)) : [];

  it('has the sample pages to check (none of these tests pass on an empty list)', () => {
    expect([recipes.length, rites.length, all.length]).toEqual([2, 2, 25]);
  });

  it('builds every Alchemy recipe in full: each section with content, in its own order', () => {
    for (const entry of recipes) {
      const page = buildPage(ctx(), entry, alchemy);
      expect(page.querySelector('.unsupported'), entry.id).toBeNull();
      expect(headings(page), entry.id).toEqual(expectedHeadings(entry, alchemy));
    }
  });

  const rites = grimoire?.entries('rituals') ?? [];
  it('builds every Rituals page in full with its own layout: each section with content, in its own order', () => {
    for (const entry of rites) {
      const page = buildPage(ctx(), entry, rituals);
      expect(page.querySelector('.unsupported'), entry.id).toBeNull();
      expect(headings(page), entry.id).toEqual(expectedHeadings(entry, rituals));
      expect(page.querySelector('.facts')?.textContent, entry.id).toContain('Offered to');
    }
  });

  it('builds every page of every category without a failed part', () => {
    for (const entry of all) {
      const page = buildPage(ctx(), entry, plain);
      expect(page.querySelector('.unsupported'), entry.id).toBeNull();
      expect(headings(page), entry.id).toEqual(expectedHeadings(entry, plain));
    }
  });
});

describe('the frame', () => {
  const entries = {
    'aurum-potabile': recipe({ id: 'alchemy/aurum-potabile', title: 'Aurum Potabile' }),
    kykeon: recipe({ id: 'alchemy/kykeon', title: 'Kykeon' }),
    'quintessence-of-wine': recipe({ id: 'alchemy/quintessence-of-wine', title: 'Quintessence of Wine' }),
    stray: recipe({ id: 'alchemy/stray', title: 'Stray' }),
  };
  const data: GrimoireData = {
    manifest: { title: 'T', defaultTheme: 'celestial' },
    database: {
      database_version: 3, alchemy: entries,
      groups: { alchemy: [{ name: 'Elixirs', entries: ['alchemy/aurum-potabile', 'alchemy/kykeon'] }, { name: 'Distillates', entries: ['alchemy/quintessence-of-wine'] }] },
    },
    theme: 'celestial',
  };
  const setup = () => {
    document.body.replaceChildren();
    const g = new Grimoire(data);
    const sections = g.sections('alchemy', 'Recipes');
    const picks: string[] = [];
    const paths: string[] = [];
    const reader = new Reader(document.body, g, sections, { paper: 'p.png', category: 'Alchemy', layout: alchemy, play: () => {} }, {
      back: () => {}, pick: (id) => picks.push(id), path: (to) => paths.push(to),
    });
    return { reader, sections, picks, paths };
  };
  const path = () => document.querySelector('.path')!.textContent;
  const current = () => [...document.querySelectorAll('.sheet .row.current')].map((r) => r.textContent);

  it('follows a link into another group: side panel, mark and path all move with it', async () => {
    const { reader, sections, picks } = setup();
    await reader.openList(sections[0]);
    (document.querySelector('.row[data-id="alchemy/aurum-potabile"]') as HTMLElement).click();
    expect(picks).toEqual(['alchemy/aurum-potabile']);
    await reader.openPage('alchemy/aurum-potabile');
    expect(path()).toBe('Alchemy›Elixirs›Aurum Potabile');
    expect(current()).toEqual(['Aurum Potabile']);
    [...document.querySelectorAll<HTMLElement>('.page-content a.ref')].find((a) => a.textContent === 'Quintessence of Wine')!.click();
    expect(picks.at(-1)).toBe('alchemy/quintessence-of-wine');
    await reader.turnTo('alchemy/quintessence-of-wine');
    expect(path()).toBe('Alchemy›Distillates›Quintessence of Wine');
    expect(current()).toEqual(['Quintessence of Wine']);
    expect(document.querySelector('.sheet h2')?.textContent).toBe('Distillates');
  });

  it('names the open entry’s own group in the path while the list shows all of the category', async () => {
    const { reader, sections } = setup();
    await reader.openList(sections[0]);
    await reader.openPage('alchemy/kykeon');
    (document.querySelector('.sheet .toggle') as HTMLElement).click();
    await reader.turnTo('alchemy/quintessence-of-wine');
    expect(path()).toBe('Alchemy›Distillates›Quintessence of Wine');
    expect(document.querySelector('.sheet h2')?.textContent).toBe('All of Alchemy');
    expect(reader.neighbor(-1)).toBe('alchemy/kykeon'); // the whole category's order
  });

  it('steps to neighbors in the list’s order and stops at the ends', async () => {
    const { reader, sections } = setup();
    await reader.openList(sections[0]);
    await reader.openPage('alchemy/aurum-potabile');
    expect(reader.neighbor(-1)).toBeNull();
    expect(reader.neighbor(1)).toBe('alchemy/kykeon');
    await reader.turnTo('alchemy/kykeon');
    expect(reader.neighbor(1)).toBeNull();
  });

  it('sends the path’s clicks back to the right level', async () => {
    const { reader, sections, paths } = setup();
    await reader.openList(sections[0]);
    await reader.openPage('alchemy/kykeon');
    const crumbs = [...document.querySelectorAll<HTMLButtonElement>('.path button')];
    crumbs[0].click();
    crumbs[1].click();
    (document.querySelector('.reader .backdrop') as HTMLElement).click(); // the room around it
    expect(paths).toEqual(['index', 'list', 'index']);
    (document.querySelector('.page-content') as HTMLElement).click(); // the page itself closes nothing
    (document.querySelector('.sheet') as HTMLElement).click();
    expect(paths).toHaveLength(3);
  });

  it('gives an entry in no group a path without a group, and closes cleanly', async () => {
    const { reader, sections } = setup();
    expect(sections.at(-1)?.kind).toBe('ungrouped');
    await reader.openList(sections.at(-1)!);
    await reader.openPage('alchemy/stray');
    expect(path()).toBe('Alchemy›Stray');
    await reader.closePage();
    expect(reader.open).toBeNull();
    expect(document.querySelector('.page-content')).toBeNull();
  });

  it('shows a picture large, and closes it before anything else', async () => {
    const { reader, sections } = setup();
    await reader.openList(sections[0]);
    await reader.openPage('alchemy/kykeon');
    (document.querySelector('.portrait img') as HTMLElement).click();
    expect(reader.zoomed).toBe(true);
    expect(document.querySelector('.zoom em')?.textContent).toBe('Codex');
    reader.closeZoom();
    expect(reader.zoomed).toBe(false);
    expect(reader.open).toBe('alchemy/kykeon');
    expect(document.activeElement?.classList.contains('page-scroll')).toBe(true); // the keys go back to the page
  });
});
