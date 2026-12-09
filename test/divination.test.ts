// @vitest-environment happy-dom
// The Divination orb: its systems from the READMEs (order, names, scroll or book), the picture
// grid on the scroll, the README in the book, the Tarot and Numerology page layouts and the
// layout lookup by id prefix, the orb's points and keys, the held haze, the orb's levels
// of navigation, and where a link from another category lands.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { SAMPLE_DB } from './sample';
import { Assets, Container, Texture } from 'pixi.js';
import { Grimoire, linkWords, systemSections, type GrimoireData } from '../src/engine/grimoire';
import { buildGrid } from '../src/engine/scrollgrid';
import { buildReadme } from '../src/engine/reader/readme';
import { buildPage } from '../src/engine/reader/page';
import { layoutOf, layouts, type Layout } from '../src/engine/layouts';
import { tarot } from '../src/engine/layouts/tarot';
import { numerology } from '../src/engine/layouts/numerology';
import { alchemy } from '../src/engine/layouts/alchemy';
import { plain } from '../src/engine/layouts/layout';
import { Reader } from '../src/engine/reader/frame';
import type { PageContext } from '../src/engine/reader/parts';
import { Orb, assignPoints, pointAt, stepPoint } from '../src/engine/orb';

// The orb's glows are drawn on a canvas, which happy-dom lacks: plain white stands in.
vi.mock('../src/engine/textures', async () => {
  const { Texture: T } = await import('pixi.js');
  return { softDot: () => T.WHITE, sparkle: () => T.WHITE, puff: () => T.WHITE, beam: () => T.WHITE };
});
import { advanceHaze, keepOf, type HazeState } from '../src/engine/haze';
import { Navigation } from '../src/engine/navigation';
import { placeOf, systemCategories } from '../src/engine/place';
import type { OrbDef, SceneDef } from '../src/engine/types';

const ctx = (over: Partial<PageContext> = {}): PageContext & { opened: string[] } => {
  const opened: string[] = [];
  return {
    doc: document,
    canOpen: (id) => id.startsWith('divination/'),
    open: (id) => { opened.push(id); },
    scrollTo: () => {},
    imageUrl: (src) => 'grim://grimoire/' + src,
    zoom: () => {},
    opened,
    ...over,
  };
};

const card = (slug: string, title: string, number: string) => ({ id: `divination/tarot/${slug}`, title, number, image: { src: `divination/tarot/pages/images/${slug}.jpg` } });
const position = (slug: string, title: string) => ({ id: `divination/numerology/${slug}`, title, found_from: 'the date', readings: [{ number: '1', meanings: ['a start', 'a talent'] }] });

/** A small Divination in the shape the compiler writes (database 6). */
function data(readmes: unknown = defaultReadmes(), extra: Record<string, unknown> = {}): GrimoireData {
  return {
    manifest: { title: 'T', defaultTheme: 'celestial' },
    database: {
      database_version: 6,
      groups: {},
      divination: {
        tarot: { fool: card('fool', 'The Fool', '0'), magician: card('magician', 'The Magician', 'I'), chariot: card('chariot', 'The Chariot', 'VII') },
        numerology: { 'life-path': position('life-path', 'Life Path'), birthday: position('birthday', 'Birthday') },
        ...extra,
      },
      readmes,
    },
    theme: 'celestial',
  };
}

function defaultReadmes(): Record<string, unknown> {
  return {
    divination: {
      id: 'divination', title: 'Divination', index: 'rows',
      contents: [{ name: null, entries: [
        { category: 'divination/tarot', image: { src: 'divination/tarot/pages/images/wheel.jpg', alt: 'A wheel' }, text: ['**[Tarot](grimoire:divination/tarot)**\nGuidance from the cards'], notes: ['The wheel, from Papus.'] },
        { category: 'divination/numerology', image: { src: 'divination/numerology/pages/images/sphere.jpg' }, text: ['**[Numerology](grimoire:divination/numerology)**\nNumbers'], notes: ['A sphere.'] },
      ] }],
      body: [{ heading: 'Systems', anchor: 'systems', blocks: [{ type: 'contents' }] }],
    },
    'divination/tarot': {
      id: 'divination/tarot', title: 'Tarot', index: 'grid', intro: ['The Major Arcana.'],
      contents: [{ name: null, entries: [
        { id: 'divination/tarot/fool', image: { src: 'divination/tarot/pages/images/fool.jpg', alt: 'The Fool' }, text: ['**0**', '[The Fool](grimoire:divination/tarot/fool)'] },
        { id: 'divination/tarot/magician', image: { src: 'divination/tarot/pages/images/magician.jpg' }, text: ['**I**', '[The Magician](grimoire:divination/tarot/magician)'] },
      ] }],
      body: [{ heading: 'In this grimoire', anchor: 'in-this-grimoire', blocks: [{ type: 'paragraph', text: 'Before the grid.' }, { type: 'contents' }, { type: 'note', text: 'Images from the Rider-Waite-Smith deck.' }] }],
    },
    'divination/numerology': {
      id: 'divination/numerology', title: 'Numerology', index: 'rows', intro: ['Numbers in positions.'], columns: ['Position', 'From', 'Shows'],
      contents: [{ name: null, entries: [
        { id: 'divination/numerology/birthday', text: ['**[Birthday](grimoire:divination/numerology/birthday)**', 'from the day', 'one gift'] },
        { id: 'divination/numerology/life-path', text: ['**[Life Path](grimoire:divination/numerology/life-path)**', 'from the date', 'the road'] },
      ] }],
      body: [
        { heading: 'In this grimoire', anchor: 'in-this-grimoire', blocks: [{ type: 'contents' }] },
        { heading: 'The numbers', anchor: 'the-numbers', blocks: [{ type: 'table', rows: [['**1**', 'the leader']] }] },
        { heading: 'Reducing a number', anchor: 'reducing-a-number', blocks: [{ type: 'paragraph', text: 'Add the digits.' }] },
      ],
    },
  };
}

describe('the systems, from the READMEs', () => {
  it("come in the category README's order, named by their own READMEs", () => {
    const systems = new Grimoire(data()).systems('divination');
    expect(systems.map((s) => [s.id, s.title, s.shape])).toEqual([
      ['divination/tarot', 'Tarot', 'scroll'],
      ['divination/numerology', 'Numerology', 'book'],
    ]);
  });

  it("keep their pages in their own README's order, then the rest in database order", () => {
    const [tarot, numerology] = new Grimoire(data()).systems('divination');
    expect(tarot.entries.map((e) => e.id)).toEqual(['divination/tarot/fool', 'divination/tarot/magician', 'divination/tarot/chariot']);
    expect(numerology.entries.map((e) => e.id)).toEqual(['divination/numerology/birthday', 'divination/numerology/life-path']);
  });

  it('carry their picture and note from the category README', () => {
    const [tarot] = new Grimoire(data()).systems('divination');
    expect(tarot.cover?.image?.src).toBe('divination/tarot/pages/images/wheel.jpg');
    expect(tarot.cover?.notes).toEqual(['The wheel, from Papus.']);
  });

  it('name a system with no README of its own by its link in the category README, then by its folder; it opens in the book', () => {
    const readmes = defaultReadmes();
    delete readmes['divination/numerology'];
    const g = new Grimoire(data(readmes, { runes: { fehu: { id: 'divination/runes/fehu', title: 'Fehu' } } }));
    const systems = g.systems('divination');
    expect(systems.map((s) => [s.title, s.shape])).toEqual([['Tarot', 'scroll'], ['Numerology', 'book'], ['Runes', 'book']]);
    expect(systems[1].readme).toBeNull();
    expect(systems[1].entries.map((e) => e.id)).toEqual(['divination/numerology/life-path', 'divination/numerology/birthday']);
  });

  it('put a system the category README misses after the listed ones', () => {
    const readmes = defaultReadmes();
    (readmes.divination as { contents: { entries: unknown[] }[] }).contents[0].entries.splice(0, 1);
    expect(new Grimoire(data(readmes)).systems('divination').map((s) => s.id)).toEqual(['divination/numerology', 'divination/tarot']);
  });

  it('survive a malformed readmes, and a category with no README at all', () => {
    for (const bad of [null, 'readmes', [], { divination: 5, 'divination/tarot': { contents: 'x', body: 3, intro: [1, 'ok'] } }]) {
      const g = new Grimoire(data(bad));
      const systems = g.systems('divination');
      expect(systems.map((s) => s.id).sort()).toEqual(['divination/numerology', 'divination/tarot']);
      expect(systems.every((s) => s.title && s.entries.length)).toBe(true);
    }
    const tarot = new Grimoire(data({ 'divination/tarot': { contents: 'x', body: 3, intro: [1, 'ok'] } })).readme('divination/tarot')!;
    expect(tarot.title).toBe('Tarot');
    expect(tarot.intro).toEqual(['ok']);
    expect(tarot.contents).toEqual([]);
  });

  it('are none when the grimoire has no Divination', () => {
    const g = new Grimoire({ manifest: { title: 'T', defaultTheme: 'celestial' }, database: { database_version: 6, groups: {} }, theme: 'celestial' });
    expect(g.systems('divination')).toEqual([]);
  });

  it('read the link words of an item', () => {
    expect(linkWords(['**[Tarot](grimoire:divination/tarot)**\nGuidance'], 'divination/tarot')).toBe('Tarot');
    expect(linkWords(['[*Other*](grimoire:x/y)'], 'divination/tarot')).toBe('Other');
    expect(linkWords(['no link'], 'divination/tarot')).toBeNull();
  });

  it("list a system's pages in the reader under its name, and find a page's system", () => {
    const g = new Grimoire(data());
    const [tarot] = g.systems('divination');
    const sections = systemSections(tarot);
    expect(sections.map((s) => [s.kind, s.name, s.entries.length])).toEqual([['ungrouped', 'Tarot', 3]]);
    expect(g.systemOf('divination/numerology/birthday')?.title).toBe('Numerology');
    expect(g.systemOf('alchemy/kykeon')).toBeNull();
  });
});

describe('the picture grid on the scroll', () => {
  const readme = new Grimoire(data()).readme('divination/tarot')!;

  it('has the title, then straight into one card per item, then what follows the grid', () => {
    const picked: string[] = [];
    const root = buildGrid(ctx(), readme, { pick: (id) => picked.push(id) });
    expect(root.querySelector('.grid-title')?.textContent).toBe('Tarot');
    // No summary, intro or prose from before the grid: the title, then the grid.
    expect(root.querySelector('.intro, .tagline')).toBeNull();
    expect(root.textContent).not.toContain('Before the grid.');
    expect([...root.children].slice(0, 2).map((n) => n.className)).toEqual(['grid-title', 'grid-index']);
    const cards = [...root.querySelectorAll<HTMLButtonElement>('.card')];
    expect(cards.map((c) => [...c.querySelectorAll('.line')].map((l) => l.textContent))).toEqual([['0', 'The Fool'], ['I', 'The Magician']]);
    expect(cards[0].querySelector('img')?.getAttribute('src')).toBe('grim://grimoire/divination/tarot/pages/images/fool.jpg');
    // The credit stays under the grid.
    expect(root.querySelector('.grid-index ~ .note')?.textContent).toBe('Images from the Rider-Waite-Smith deck.');
    cards[1].click();
    expect(picked).toEqual(['divination/tarot/magician']);
  });

  it('sets everything as text, and leaves a card that cannot open unclickable', () => {
    const r = structuredClone(readme);
    r.contents[0].items[0].text = ['<img src=x onerror=alert(1)>', '[Gone](grimoire:divination/tarot/gone)'];
    r.contents[0].items[0].id = 'elsewhere/gone';
    const root = buildGrid(ctx(), r, { pick: () => {} });
    expect(root.querySelector('img[src=x]')).toBeNull();
    const first = root.querySelector<HTMLButtonElement>('.card')!;
    expect(first.disabled).toBe(true);
    expect(first.textContent).toContain('<img src=x onerror=alert(1)>');
  });

  it('is the title and the grid when no part marks the index', () => {
    const r = { ...readme, summary: 'A summary.', body: [{ heading: 'About', anchor: 'about', blocks: [{ type: 'paragraph', text: 'Prose.' }] }] };
    const root = buildGrid(ctx(), r, { pick: () => {} });
    expect([...root.children].map((n) => n.className)).toEqual(['grid-title', 'grid-index']);
  });

  it('keeps the parts after the index, and leaves off the ones before it', () => {
    const r = { ...readme, body: [
      { heading: 'Before', anchor: 'before', blocks: [{ type: 'paragraph', text: 'Earlier part.' }] },
      ...readme.body,
      { heading: 'Gallery', anchor: 'gallery', blocks: [{ type: 'paragraph', text: 'Later part.' }, { type: 'contents' }] },
    ] };
    const root = buildGrid(ctx(), r, { pick: () => {} });
    expect(root.textContent).not.toContain('Earlier part.');
    expect([...root.querySelectorAll('section > h2')].map((h) => h.textContent)).toEqual(['Gallery']);
    expect(root.textContent).toContain('Later part.');
    expect(root.querySelectorAll('.grid-index')).toHaveLength(1);
  });
});

describe('the README in the book', () => {
  const g = new Grimoire(data());
  const [, numerology] = g.systems('divination');

  it('has every part in order, the index as rows under its headings, and the cover from the category README', () => {
    const c = ctx();
    const root = buildReadme(c, numerology);
    expect(root.querySelector('h1')?.textContent).toBe('Numerology');
    expect([...root.querySelectorAll('section > h2')].map((h) => h.textContent)).toEqual(['In this grimoire', 'The numbers', 'Reducing a number']);
    expect([...root.querySelectorAll('.readme-index th')].map((th) => th.textContent)).toEqual(['Position', 'From', 'Shows']);
    const rows = [...root.querySelectorAll('.readme-index tr.entry')].map((tr) => [...tr.querySelectorAll('td')].map((td) => td.textContent));
    expect(rows).toEqual([['Birthday', 'from the day', 'one gift'], ['Life Path', 'from the date', 'the road']]);
    const cover = root.querySelector('figure.cover');
    expect(cover?.querySelector('img')?.getAttribute('src')).toBe('grim://grimoire/divination/numerology/pages/images/sphere.jpg');
    expect(cover?.querySelector('figcaption')?.textContent).toBe('A sphere.');
    expect(root.querySelector('.unsupported')).toBeNull();
    (root.querySelector('.readme-index a.ref') as HTMLElement).click();
    expect(c.opened).toEqual(['divination/numerology/birthday']);
    expect(root.lastElementChild?.className).toBe('book-end');
  });

  it('gives a system with no README its title, its cover and a list of its pages', () => {
    const readmes = defaultReadmes();
    delete readmes['divination/numerology'];
    const [, bare] = new Grimoire(data(readmes)).systems('divination');
    const root = buildReadme(ctx(), bare);
    expect(root.querySelector('h1')?.textContent).toBe('Numerology');
    expect([...root.querySelectorAll('li.entry')].map((li) => li.textContent)).toEqual(['Life Path', 'Birthday']);
    expect(root.querySelector('figure.cover')).not.toBeNull();
  });
});

describe('the page layouts by id', () => {
  it('take the longest prefix, matched at whole parts only', () => {
    expect(layoutOf('divination/tarot/chariot')).toBe(tarot);
    expect(layoutOf('divination/numerology/birthday')).toBe(numerology);
    expect(layoutOf('divination/tarotx/chariot')).toBeNull();
    expect(layoutOf('divination/chariot')).toBeNull();
    expect(layoutOf('alchemy/kykeon')).toBe(alchemy);
    expect(layoutOf('alchemyx/kykeon')).toBeNull();
    expect(layoutOf('constructor/x')).toBeNull();
    const table: Record<string, Layout> = { divination: plain, 'divination/tarot': tarot };
    expect(layoutOf('divination/tarot/fool', table)).toBe(tarot);
    expect(layoutOf('divination/runes/fehu', table)).toBe(plain);
  });

  it('keep the categories that had one', () => {
    expect(Object.keys(layouts)).toEqual(expect.arrayContaining(['alchemy', 'rituals', 'texts']));
  });

  it("set a numerology position's readings as a table of number and meanings", () => {
    const page = buildPage(ctx(), { id: 'divination/numerology/x', title: 'X', sections: ['Reading the number'], readings: [{ number: '1', meanings: ['a start', 'a talent'] }, { number: 11 }, 'bad'] }, numerology);
    const rows = [...page.querySelectorAll('table.pairs tr')].map((tr) => [tr.querySelector('th')?.textContent, tr.querySelector('td')?.textContent]);
    expect(rows).toEqual([['1', 'a start · a talent'], ['11', '']]);
  });
});

// The sample grimoire (test/sample-grimoire).
describe('Divination in the sample grimoire', () => {
  const file = SAMPLE_DB;
  let grimoire: Grimoire | null = null;
  const database = JSON.parse(readFileSync(file, 'utf8'));
  grimoire = new Grimoire({ manifest: { title: 'T', defaultTheme: 'celestial' }, database: { groups: {}, ...database }, theme: 'celestial' });
  const systems = grimoire?.systems('divination') ?? [];

  it('has the sample pages to check (none of these tests pass on an empty list)', () => {
    expect(systems.map((s) => s.id).sort()).toEqual(['divination/numerology', 'divination/tarot']);
  });

  it('builds every system: the grid on the scroll, the README in the book, every page with its layout', () => {
    for (const s of systems) {
      expect(s.title).toBeTruthy();
      if (s.shape === 'scroll') {
        const root = buildGrid(ctx(), s.readme!, { pick: () => {} });
        expect(root.querySelectorAll('.card').length, s.id).toBe(s.readme!.contents.flatMap((g) => g.items).length);
        expect(root.querySelector('.unsupported'), s.id).toBeNull();
      } else {
        const root = buildReadme(ctx(), s);
        expect(root.querySelector('.unsupported'), s.id).toBeNull();
      }
      for (const e of s.entries) {
        const layout = layoutOf(e.id);
        expect(layout, e.id).not.toBeNull();
        const page = buildPage(ctx(), e, layout!);
        expect(page.querySelector('.unsupported'), e.id).toBeNull();
      }
    }
  });

  it('puts the Tarot credit under its grid', () => {
    const t = systems.find((s) => s.id === 'divination/tarot')!;
    const root = buildGrid(ctx(), t.readme!, { pick: () => {} });
    expect(root.querySelector('.grid-index ~ .note')).not.toBeNull();
  });
});

describe("a link from a Tarot page to another category", () => {
  const g = new Grimoire({
    ...data(),
    database: {
      ...data().database,
      divination: { tarot: { chariot: { ...card('chariot', 'The Chariot', 'VII'), sections: ['Correspondences'], correspondences: { astrology: [{ name: 'Cancer', ref: 'astrology/signs/cancer' }] } } } },
      astrology: { signs: { cancer: { id: 'astrology/signs/cancer', title: 'Cancer' } } },
    },
  });

  it('stays plain text while that category has no layout', () => {
    // (Astrology's signs have had one since 0.9.4: a table without it stands for a category that has none yet.)
    const without = Object.fromEntries(Object.entries(layouts).filter(([k]) => !k.startsWith('astrology')));
    const c = ctx({ canOpen: (id) => !!g.entry(id) && !!layoutOf(id, without) });
    const page = buildPage(c, g.entry('divination/tarot/chariot')!, tarot);
    expect(page.querySelector('.ref-later')?.textContent).toBe('Cancer');
    expect(page.querySelector('a.ref')).toBeNull();
  });

  it('is a link once that category has one (Astrology, since 0.9.4)', () => {
    const c = ctx({ canOpen: (id) => !!g.entry(id) && !!layoutOf(id) });
    const page = buildPage(c, g.entry('divination/tarot/chariot')!, tarot);
    expect(page.querySelector('a.ref')?.textContent).toBe('Cancer');
  });

  it('opens with its own list and path once it has one, and Back returns to the Tarot page with its own', async () => {
    const table: Record<string, Layout> = { ...layouts, astrology: plain };
    const [tarotSystem] = g.systems('divination');
    const sections = systemSections(tarotSystem);
    const host = document.createElement('div');
    document.body.appendChild(host);
    const nav = new Navigation();
    const reader: Reader = new Reader(host, g, sections, {
      paper: 'p.png', category: 'Tarot', layout: tarot, play: () => {},
      // The app's own routing, with Divination's index an orb and Astrology's not.
      place: (id) => placeOf(g, id, { label: (c) => ({ astrology: 'Astrology', divination: 'Divination' })[c] ?? null, hasSystems: (c) => c === 'divination' }),
    }, {
      back: () => {},
      pick: (id) => {
        if (reader.holds(id)) return;
        const from = reader.view;
        void nav.go('page', () => reader.turnTo(id), () => reader.restore(from));
      },
      path: () => {},
    });
    await reader.openDirect(sections[0], 'divination/tarot/chariot');
    const link = host.querySelector('.page-content .ref-later, .page-content a.ref');
    expect(link?.textContent).toBe('Cancer');
    // With a stub layout for Astrology the same route opens it: here, straight through pick.
    expect(!!g.entry('astrology/signs/cancer') && !!layoutOf('astrology/signs/cancer', table)).toBe(true);
    reader.pick('astrology/signs/cancer');
    await new Promise((r) => setTimeout(r, 500));
    expect(reader.open).toBe('astrology/signs/cancer');
    expect(host.querySelector('.path')?.textContent).toContain('Astrology');
    // Astrology's sign folder is not a system: the list is Astrology's own sections.
    expect(host.querySelector('.path')?.textContent).not.toContain('Signs');
    await nav.back();
    expect(reader.open).toBe('divination/tarot/chariot');
    expect(host.querySelector('.path')?.textContent).toContain('Tarot');
    host.remove();
  });
});

describe('where a link from another category lands', () => {
  // The Celestial theme's own index kinds, read as main.ts reads them.
  const home = JSON.parse(readFileSync(resolve(__dirname, '../themes/celestial/scenes/home/scene.json'), 'utf8')) as SceneDef;
  const kindOf = async (index: string) => (JSON.parse(readFileSync(resolve(__dirname, `../themes/celestial/indexes/${index}/index.json`), 'utf8')) as { kind: string }).kind;
  const textsData = (): GrimoireData => {
    const d = data();
    return {
      ...d,
      database: {
        ...d.database,
        collections: { texts: { collections: [{ id: 'texts/nag-hammadi-library', title: 'Nag Hammadi Library', contents: [{ name: null, entries: [{ id: 'texts/nag-hammadi-library/thomas' }] }] }], standalone: ['texts/hymn'] } },
        texts: {
          'nag-hammadi-library': { thomas: { id: 'texts/nag-hammadi-library/thomas', title: 'Gospel of Thomas', collection: 'texts/nag-hammadi-library' } },
          hymn: { id: 'texts/hymn', title: 'A Hymn' },
        },
      },
    } as GrimoireData;
  };

  it('finds the orb categories from the theme: Divination only on Celestial', async () => {
    expect([...await systemCategories(home.objects, kindOf)]).toEqual(['divination']);
    expect([...await systemCategories([{ category: 'x', action: { type: 'index', index: 'gone' } }, { category: 'y' }], kindOf)]).toEqual([]);
  });

  it('keeps a Texts collection page under Texts, with every collection, and a tarot card under Tarot', async () => {
    const orbs = await systemCategories(home.objects, kindOf);
    const g = new Grimoire(textsData());
    const rules = { label: (c: string) => home.objects.find((o) => o.category === c)?.label ?? null, hasSystems: (c: string) => orbs.has(c) };
    const thomas = placeOf(g, 'texts/nag-hammadi-library/thomas', rules)!;
    expect(thomas.category).toBe('Texts');
    expect(thomas.sections.map((s) => s.name)).toEqual(['Nag Hammadi Library', 'Texts']);
    const fool = placeOf(g, 'divination/tarot/fool', rules)!;
    expect(fool.category).toBe('Tarot');
    expect(fool.sections.flatMap((s) => s.entries.map((e) => e.id))).toEqual(['divination/tarot/fool', 'divination/tarot/magician', 'divination/tarot/chariot']);
    expect(placeOf(g, 'texts/gone', rules)).toBeNull();
  });

  it('lists a category by its own sections when its index is not an orb, even with subfolders', () => {
    const g = new Grimoire(data());
    const p = placeOf(g, 'divination/tarot/fool', { label: () => 'Divination', hasSystems: () => false })!;
    expect(p.category).toBe('Divination');
    expect(p.sections.flatMap((s) => s.entries.map((e) => e.id))).toContain('divination/numerology/birthday');
  });
});

describe('the orb on the way back from a system', () => {
  const def = JSON.parse(readFileSync(resolve(__dirname, '../themes/celestial/indexes/divination/index.json'), 'utf8')) as OrbDef;
  const make = async () => {
    vi.spyOn(Assets, 'load').mockResolvedValue(Texture.WHITE as never);
    const app = { renderer: { on() {} }, stage: new Container(), ticker: { add() {} }, screen: { width: 1920, height: 1080 } };
    const picked: number[] = [];
    const labels = document.createElement('div');
    const orb = await Orb.load(app as never, def, '', { play() {} } as never, ['Tarot', 'Numerology', 'Astrology'], { onPick: (i) => picked.push(i) }, labels);
    const label = labels.querySelector('.orb-label')!;
    return { orb, picked, shown: () => (label.classList.contains('on') ? label.textContent : null) };
  };

  it('chooses the point just closed again, so the keys go on from it', async () => {
    const { orb, picked, shown } = await make();
    orb.interactive = true;
    orb.step(1); orb.step(1);
    orb.enter();
    expect(picked).toEqual([1]);
    orb.interactive = false; // the system is open
    expect(shown()).toBeNull();
    orb.resume(); // nothing while it is off
    expect(shown()).toBeNull();
    orb.interactive = true;
    orb.resume();
    expect(shown()).toBe('Numerology');
    orb.step(1);
    expect(shown()).toBe('Astrology');
    orb.step(-1);
    orb.enter();
    expect(picked).toEqual([1, 1]);
  });

  it('starts with no point chosen on the next visit from the room', async () => {
    const { orb, picked, shown } = await make();
    orb.interactive = true;
    orb.step(-1);
    orb.enter();
    expect(picked).toEqual([2]);
    orb.forget();
    orb.interactive = false;
    orb.interactive = true;
    orb.resume();
    expect(shown()).toBeNull();
    orb.enter();
    expect(picked).toEqual([2]);
    orb.step(1);
    expect(shown()).toBe('Tarot');
  });
});

describe("the orb's points", () => {
  const def = JSON.parse(readFileSync(resolve(__dirname, '../themes/celestial/indexes/divination/index.json'), 'utf8')) as OrbDef;
  const home = JSON.parse(readFileSync(resolve(__dirname, '../themes/celestial/scenes/home/scene.json'), 'utf8')) as SceneDef;

  it('are ten on Celestial, inside the close-up, picked by the nearest within reach', () => {
    expect(def.kind).toBe('orb');
    expect(def.points.at).toHaveLength(10);
    for (const [x, y] of def.points.at) {
      expect(x).toBeGreaterThan(0); expect(x).toBeLessThan(def.plate.size[0]);
      expect(y).toBeGreaterThan(0); expect(y).toBeLessThan(def.plate.size[1]);
    }
    const two = def.points.at.slice(0, 2);
    expect(pointAt(two, two[0][0] + 5, two[0][1] - 5, def.points.hit)).toBe(0);
    expect(pointAt(two, two[1][0], two[1][1] + def.points.hit - 1, def.points.hit)).toBe(1);
    expect(pointAt(two, 0, 0, def.points.hit)).toBe(-1);
  });

  it('show the close-up at the home painting\'s shape, opened from the Divination object', () => {
    const [, , w, h] = def.plate.home;
    expect(w / h).toBeCloseTo(def.plate.size[0] / def.plate.size[1], 2);
    expect(home.objects.find((o) => o.category === 'divination')?.action).toEqual({ type: 'index', index: 'divination' });
  });

  it('go to the systems in order, and a system past the last point gets none', () => {
    const titles = Array.from({ length: 12 }, (_, i) => `System ${i + 1}`);
    const { lit, left } = assignPoints(titles, def.points.at);
    expect(lit.map((p) => p.title)).toEqual(titles.slice(0, 10));
    expect(lit[0].at).toEqual(def.points.at[0]);
    expect(left).toEqual(['System 11', 'System 12']);
    expect(assignPoints(['Tarot', 'Numerology'], def.points.at).lit.map((p) => p.at)).toEqual(def.points.at.slice(0, 2));
  });

  it('step around with the arrows and Tab, from none chosen', () => {
    expect(stepPoint(-1, 1, 2)).toBe(0);
    expect(stepPoint(-1, -1, 2)).toBe(1);
    expect(stepPoint(0, 1, 2)).toBe(1);
    expect(stepPoint(1, 1, 2)).toBe(0);
    expect(stepPoint(0, -1, 2)).toBe(1);
    expect(stepPoint(-1, 1, 0)).toBe(-1);
  });
});

describe('the held haze', () => {
  const timing = { rise: 6, fall: 2, rush: 1 };

  it('climbs to full and thickens while held, whatever the pointer and the scene do', () => {
    const s: HazeState = { level: 0.3, rushing: false, hold: true };
    for (let i = 0; i < 8; i++) advanceHaze(s, 0.25, false, false, timing);
    expect(s.level).toBe(1);
    expect(s.thick).toBe(1);
    for (let i = 0; i < 40; i++) advanceHaze(s, 0.25, false, false, timing);
    expect(s.level).toBe(1);
  });

  it('keeps nothing clear when it has no object, as over the close-up', () => {
    expect(keepOf({ keep: 1 })).toEqual({ amount: 0, rect: [0, 0, 1, 1] });
    expect(keepOf({}, { texture: { width: 80, height: 60 }, x: 10, y: 20 })).toEqual({ amount: 1, rect: [10, 20, 80, 60] });
    expect(keepOf({ keep: 0.5 }, { texture: { width: 80, height: 60 }, x: 10, y: 20 }).amount).toBe(0.5);
  });

  it('clears as after a hover once let go', () => {
    const s: HazeState = { level: 1, rushing: false, hold: true, thick: 1 };
    s.hold = false;
    for (let i = 0; i < 4; i++) advanceHaze(s, 0.25, false, true, timing);
    expect(s.level).toBeCloseTo(0.5);
    expect(s.thick).toBeCloseTo(0.5);
    for (let i = 0; i < 4; i++) advanceHaze(s, 0.25, false, true, timing);
    expect(s.level).toBe(0);
    expect(s.thick).toBe(0);
  });
});

/**
 * The orb's levels as the app runs them (main.ts enterOrb and openSystem), with the same
 * Navigation and stand-ins for the room, the orb and the system: each step undoes exactly what
 * it set up, only the top level takes input, and the room's smoke hold is always let go.
 */
describe("the orb's levels", () => {
  const tick = () => new Promise((r) => setTimeout(r, 5));
  function app(opts: { failLoad?: boolean } = {}) {
    const nav = new Navigation();
    const room = { interactive: true, held: false };
    const orb = { interactive: false, shown: false };
    const system = { up: false, interactive: false, place: 0 };
    let loads = 0;
    const enterOrb = () => nav.go('index', async () => {
      room.held = true;
      room.interactive = false;
      let ok = false;
      try {
        loads++;
        await tick();
        if (opts.failLoad) throw new Error('no plate');
        await tick(); // the camera walks in
        orb.shown = true;
        orb.interactive = true;
        ok = true;
      } catch (err) {
        room.interactive = true;
        throw err;
      } finally {
        if (!ok) room.held = false;
      }
    }, async () => {
      try {
        orb.interactive = false;
        orb.shown = false;
        await tick();
        room.interactive = true;
      } finally {
        room.held = false;
      }
    });
    const openSystem = () => {
      if (nav.here !== 'index' || nav.busy || !orb.interactive) return Promise.resolve(false);
      return nav.go('scroll', async () => {
        orb.interactive = false;
        system.place = 0; // rolled, at the top, on every entry
        await tick();
        system.up = true;
        system.interactive = true;
      }, async () => {
        system.interactive = false;
        await tick();
        system.up = false;
        orb.interactive = true;
      });
    };
    const openPage = () => nav.go('page', async () => { system.interactive = false; await tick(); }, async () => { await tick(); system.interactive = true; });
    return { nav, room, orb, system, enterOrb, openSystem, openPage, loads: () => loads };
  }

  it('ignore rapid repeated steps and Back while one runs', async () => {
    const a = app();
    const first = a.enterOrb();
    expect(await a.enterOrb()).toBe(false);
    expect(await a.nav.back()).toBe('busy');
    await first;
    expect(a.nav.depth).toBe(1);
    const sys = a.openSystem();
    expect(await a.openSystem()).toBe(false);
    await sys;
    expect(a.nav.here).toBe('scroll');
  });

  it('keep the points off while a system or a page is open, and on again only once it has gone', async () => {
    const a = app();
    await a.enterOrb();
    expect(a.orb.interactive).toBe(true);
    await a.openSystem();
    expect(a.orb.interactive).toBe(false);
    await a.openPage();
    expect(a.orb.interactive).toBe(false);
    expect(a.system.interactive).toBe(false);
    await a.nav.back();
    expect(a.system.interactive).toBe(true);
    expect(a.orb.interactive).toBe(false);
    await a.nav.back();
    expect(a.orb.interactive).toBe(true);
    expect(a.system.up).toBe(false);
  });

  it('hold the smoke through the orb and let it go on the way home', async () => {
    const a = app();
    await a.enterOrb();
    expect(a.room.held).toBe(true);
    expect(a.room.interactive).toBe(false);
    await a.nav.back();
    expect(a.room.held).toBe(false);
    expect(a.room.interactive).toBe(true);
    expect(a.nav.depth).toBe(0);
  });

  it('let the smoke go and give the room back when the orb fails to load', async () => {
    const a = app({ failLoad: true });
    await expect(a.enterOrb()).rejects.toThrow('no plate');
    expect(a.room.held).toBe(false);
    expect(a.room.interactive).toBe(true);
    expect(a.nav.depth).toBe(0);
    expect(a.nav.busy).toBe(false);
  });

  it('reset a system on every visit', async () => {
    const a = app();
    await a.enterOrb();
    for (let i = 0; i < 3; i++) {
      await a.openSystem();
      a.system.place = 900; // read far down
      await a.nav.back();
    }
    await a.openSystem();
    expect(a.system.place).toBe(0);
    expect(a.nav.here).toBe('scroll');
  });
});
