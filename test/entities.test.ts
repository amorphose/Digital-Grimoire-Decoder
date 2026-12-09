// @vitest-environment happy-dom
// The Entities scene: the casket's art and the stack with more and longer traditions, the
// picture list (one tradition two to a row in the README's order, the whole category under
// both headings, missing and broken pictures, odd counts, long names, the open entry marked),
// every other category's list left as it was, the lapis look (on its own reader only, coming
// and going with links), the Entities page layout over every entity in the sample grimoire, the
// eyes that kindle on hover, the four points of light out of step, the swirling clouds' mask
// and clock, an empty Entities category, and a theme with none of the new settings.
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { SAMPLE_DB, samplePage } from './sample';
import { fitName } from '../src/engine/cardbox';
import { pointRhythm, pointsOf } from '../src/engine/effects';
import { Grimoire, type Entry, type GrimoireData } from '../src/engine/grimoire';
import { layoutOf } from '../src/engine/layouts';
import { entities } from '../src/engine/layouts/entities';
import type { Layout } from '../src/engine/layouts/layout';
import { Navigation } from '../src/engine/navigation';
import { placeOf } from '../src/engine/place';
import { Reader } from '../src/engine/reader/frame';
import { buildPage } from '../src/engine/reader/page';
import { EMBLEM, type PageContext } from '../src/engine/reader/parts';
import { categoryStyles, dress, PLAIN, styleOf, type ReaderStyle } from '../src/engine/reader/style';
import { focusOf, hoverLightsOn, outlineOf, stepHoverLight } from '../src/engine/scene';
import { depthOf, layoutStack, maxCards, planStack, type Placed, type StackGeometry } from '../src/engine/stack';
import { stepClock, swirlSettings, SWIRL_DEFAULTS } from '../src/engine/swirl';
import type { CardBoxDef, EffectDef, SceneDef, ThemeDef } from '../src/engine/types';

const themeDir = resolve(__dirname, '../themes/celestial');
const json = <T>(file: string): T => JSON.parse(readFileSync(resolve(themeDir, file), 'utf8')) as T;
const theme = json<ThemeDef>('theme.json');
const home = json<SceneDef>('scenes/home/scene.json');
const boxDir = resolve(themeDir, 'indexes/entities');
const def = json<CardBoxDef>('indexes/entities/index.json');
const HREF = 'file:///app/index.html';
const BASE = './themes/celestial/';

/** A WebP's width and height, from its header (lossy, lossless or extended). */
function webpSize(file: string): [number, number] {
  const b = readFileSync(file);
  expect(b.toString('ascii', 0, 4)).toBe('RIFF');
  expect(b.toString('ascii', 8, 12)).toBe('WEBP');
  const kind = b.toString('ascii', 12, 16);
  if (kind === 'VP8X') return [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)];
  if (kind === 'VP8L') { const v = b.readUInt32LE(21); return [1 + (v & 0x3fff), 1 + ((v >> 14) & 0x3fff)]; }
  return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
}

/** An 8-bit greyscale PNG's pixels (the swirl's mask), decoded with nothing but zlib. */
function readGrey(file: string): { w: number; h: number; at: (x: number, y: number) => number } {
  const b = readFileSync(file);
  let p = 8, w = 0, h = 0;
  const idat: Buffer[] = [];
  while (p < b.length) {
    const len = b.readUInt32BE(p), type = b.toString('ascii', p + 4, p + 8);
    const data = b.subarray(p + 8, p + 8 + len);
    if (type === 'IHDR') {
      w = data.readUInt32BE(0); h = data.readUInt32BE(4);
      expect([data[8], data[9]]).toEqual([8, 0]); // 8-bit greyscale
    } else if (type === 'IDAT') idat.push(data);
    p += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const px = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (w + 1)], row = raw.subarray(y * (w + 1) + 1, (y + 1) * (w + 1));
    for (let x = 0; x < w; x++) {
      const a = x ? px[y * w + x - 1] : 0, up = y ? px[(y - 1) * w + x] : 0, c = x && y ? px[(y - 1) * w + x - 1] : 0;
      const pa = Math.abs(up - c), pb = Math.abs(a - c), pc = Math.abs(a + up - 2 * c);
      const pred = f === 1 ? a : f === 2 ? up : f === 3 ? (a + up) >> 1 : f === 4 ? (pa <= pb && pa <= pc ? a : pb <= pc ? up : c) : 0;
      px[y * w + x] = (row[x] + pred) & 255;
    }
  }
  return { w, h, at: (x, y) => px[y * w + x] };
}

/** WCAG contrast between two #rrggbb colors. */
function contrast(a: string, b: string): number {
  const lum = (hex: string) => {
    const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ------------------------------------------------------------------ the grimoire for the reader

const entity = (slug: string, title: string, extra: Record<string, unknown> = {}) => ({
  id: `entities/${slug}`, title, image: { src: `entities/pages/images/${slug}.jpg` },
  sections: ['Epithets', 'Key sources'], summary: `About ${title}`, traditions: [{ name: 'Greek' }],
  epithets: [{ epithet: 'shining', original: 'φαεινή', source: 'Hesiod' }], key_sources: [{ text: 'Hesiod' }], ...extra,
});
const item = (slug: string, title: string, pic: string | null = `entities/pages/images/${slug}-readme.jpg`) => ({
  id: `entities/${slug}`, category: 'entities', image: pic ? { src: pic } : null, text: [`**[${title}](grimoire:entities/${slug})**`],
});
/** A small Entities in the shape the compiler writes (database 6), with a ritual that links into it. */
function data(): GrimoireData {
  return {
    manifest: { title: 'T', defaultTheme: 'celestial' },
    database: {
      database_version: 6,
      groups: {},
      entities: {
        zeus: entity('zeus', 'Zeus'), hera: entity('hera', 'Hera'), apollo: entity('apollo', 'Apollo'),
        sophia: entity('sophia', 'Sophia'), barbelo: entity('barbelo', 'Barbelo', { image: null }),
        long: entity('long', 'Hermes Trismegistus the Thrice-Greatest of the Ogdoad'),
      },
      rituals: {
        'hymn-to-zeus': { id: 'rituals/hymn-to-zeus', title: 'Hymn to Zeus', sections: ['Key sources'], offered_to: [{ name: 'Zeus', ref: 'entities/zeus' }], key_sources: [{ text: 'OH 15' }] },
      },
      readmes: {
        entities: {
          title: 'Entities', index: 'grid',
          contents: [
            // README order, not the database's: Hera before Zeus.
            { name: 'Greek', entries: [item('hera', 'Hera'), item('zeus', 'Zeus'), item('apollo', 'Apollo', null)] },
            { name: 'Gnostic', entries: [item('sophia', 'Sophia'), item('barbelo', 'Barbelo', null), item('long', 'Hermes Trismegistus')] },
          ],
        },
      },
    },
    theme: 'celestial',
  };
}

const lapis: ReaderStyle = styleOf(def, theme, BASE, HREF);
const ctx = (over: Partial<PageContext> = {}): PageContext => ({
  doc: document, canOpen: () => true, open: () => {}, scrollTo: () => {}, imageUrl: (src) => 'grim://grimoire/' + src, zoom: () => {}, ...over,
});

function entityReader(g = new Grimoire(data()), style: ReaderStyle | null = lapis) {
  document.body.replaceChildren();
  const sections = g.sections('entities', 'Entities');
  const picks: string[] = [];
  const nav = new Navigation();
  // The app's own routing (main.ts openEntry): a page outside the list is a step Back undoes.
  const route = (id: string) => {
    if (reader.holds(id)) return;
    const from = reader.view;
    void nav.go('page', () => reader.turnTo(id), () => reader.restore(from));
  };
  const reader: Reader = new Reader(document.body, g, sections, {
    paper: 'p.png', category: 'Entities', layout: entities, play: () => {}, style: style ?? undefined,
    place: (id) => placeOf(g, id, { label: (c) => ({ entities: 'Entities', rituals: 'Rituals' })[c] ?? null, hasSystems: () => false, style: (c) => (c === 'entities' ? lapis : undefined) }),
  }, { back: () => {}, pick: (id) => { picks.push(id); route(id); }, path: () => {} });
  return { g, reader, sections, picks, nav };
}
const cells = () => [...document.querySelectorAll<HTMLElement>('.sheet .row.pic')];
const readerEl = () => document.querySelector<HTMLElement>('.reader')!;

// ------------------------------------------------------------------ the casket

describe("the theme's casket", () => {
  it('is a card box in the lapis look, listing pictures two to a row, with every piece of art present', () => {
    expect(def.kind).toBe('cardBox');
    expect(def.look).toBe('lapis');
    expect(def.list).toBe('pictures');
    expect(def.perRow).toBe(2);
    expect(def.fallbackLabel).toBe('Entities');
    for (const f of [def.box.back, def.box.front, ...def.dividers.map((d) => d.image), ...def.cards, def.paper]) expect(existsSync(resolve(boxDir, f)), f).toBe(true);
  });

  it('cuts the front at its rim and keeps each tab and plate on its divider', () => {
    const [bw, bh] = webpSize(resolve(boxDir, def.box.back));
    const [fw, fh] = webpSize(resolve(boxDir, def.box.front));
    expect(fw).toBe(bw);
    expect(def.box.frontTop + fh).toBe(bh);
    for (const d of def.dividers) {
      const [w] = webpSize(resolve(boxDir, d.image));
      expect(d.tab[0]).toBeGreaterThanOrEqual(0);
      expect(d.tab[1]).toBeLessThanOrEqual(w);
      const [px, , pw] = d.plate;
      expect(px).toBeGreaterThanOrEqual(d.tab[0]);
      expect(px + pw).toBeLessThanOrEqual(d.tab[1]);
    }
    // Left, centre and right tabs.
    const mids = def.dividers.map((d) => (d.tab[0] + d.tab[1]) / 2);
    expect(mids[0]).toBeLessThan(mids[1]);
    expect(mids[1]).toBeLessThan(mids[2]);
  });

  it('engraves the names in a dark gold-brown', () => {
    expect(def.label.color).toMatch(/^#[0-9a-f]{6}$/i);
    expect(contrast(def.label.color, '#e8c66a')).toBeGreaterThan(4);
  });
});

describe('the casket with more traditions', () => {
  const geometry: StackGeometry = {
    stack: def.stack,
    dividers: def.dividers,
    dividerHeights: def.dividers.map((d) => webpSize(resolve(boxDir, d.image))[1]),
    divW: webpSize(resolve(boxDir, def.dividers[0].image))[0],
  };
  const place = (counts: number[], start = 0): Placed[] =>
    layoutStack(planStack(counts, def.stack, def.dividers.length, def.cards.length).filter((p) => p.si >= start), geometry);

  it('stands Greek and Gnostic with all their cards inside the casket', () => {
    const placed = place([20, 18]);
    expect(new Set(placed.map((p) => p.si)).size).toBe(2);
    expect(Math.max(...placed.map((p) => p.depth))).toBeLessThanOrEqual(depthOf(def.stack));
  });

  it('keeps 3, 6 and 12 traditions and 60 entities in one inside the casket, the front one always shown', () => {
    for (const counts of [[20, 18, 5], Array(6).fill(8), Array(12).fill(4), [60], [2, 60, 3]]) {
      const placed = place(counts);
      expect(Math.max(...placed.map((p) => p.depth))).toBeLessThanOrEqual(depthOf(def.stack));
      expect(placed[0]).toMatchObject({ kind: 'divider', si: 0, depth: 0 });
    }
    expect(place([60]).filter((p) => p.kind === 'card')).toHaveLength(Math.min(60, maxCards(def.stack)));
  });

  it('shrinks a long tradition name and then ends it in an ellipsis, whole letters only', () => {
    const measure = { measureText: (s: string) => ({ width: s.length * 10 }) as TextMetrics };
    expect(fitName(measure, 'Greek', 200)).toBe('Greek');
    const long = 'The Thrice-Greatest Hermetists';
    expect(long).toHaveLength(30);
    const fitted = fitName(measure, long, 200);
    expect(fitted.endsWith('…')).toBe(true);
    expect(fitted.length * 10).toBeLessThanOrEqual(200 + 10);
    expect(long.startsWith(fitted.slice(0, -1).trimEnd())).toBe(true);
  });
});

// ------------------------------------------------------------------ the picture list

describe('the picture list', () => {
  it('shows one tradition two to a row, in the README’s order, each with its README picture and name', async () => {
    const { reader, sections } = entityReader();
    expect(sections.map((s) => s.name)).toEqual(['Greek', 'Gnostic']);
    await reader.openList(sections[0]);
    const grid = document.querySelector<HTMLElement>('.sheet .list .grid')!;
    expect(grid.style.getPropertyValue('--columns')).toBe('2');
    expect(cells().map((c) => c.title)).toEqual(['Hera', 'Zeus', 'Apollo']);
    expect(cells().map((c) => c.querySelector('.name')!.textContent)).toEqual(['Hera', 'Zeus', 'Apollo']);
    // The README's own pictures, not the page's.
    expect(cells()[0].querySelector('img')!.getAttribute('src')).toBe('grim://grimoire/entities/pages/images/hera-readme.jpg');
    // An odd count: the last row is simply half full, in the same grid.
    expect(grid.children).toHaveLength(3);
  });

  it('falls back to the page’s picture, then to the grimoire emblem, and to the emblem when a picture breaks', async () => {
    const { reader, sections } = entityReader();
    await reader.openList(sections[0]);
    const apollo = cells().find((c) => c.title === 'Apollo')!.querySelector('img')!;
    expect(apollo.getAttribute('src')).toBe('grim://grimoire/entities/pages/images/apollo.jpg');
    apollo.dispatchEvent(new Event('error'));
    expect(apollo.getAttribute('src')).toBe(EMBLEM);
    expect(apollo.classList.contains('emblem')).toBe(true);
    await reader.openList(sections[1]);
    const barbelo = cells().find((c) => c.title === 'Barbelo')!.querySelector('img')!;
    expect(barbelo.getAttribute('src')).toBe(EMBLEM);
  });

  it('keeps a long name whole in its title, for the eye to read where two lines end in an ellipsis', async () => {
    const { reader, sections } = entityReader();
    await reader.openList(sections[1]);
    const long = cells().find((c) => c.dataset.id === 'entities/long')!;
    expect(long.title).toBe('Hermes Trismegistus the Thrice-Greatest of the Ogdoad');
    expect(long.querySelector('.name')!.textContent).toBe(long.title);
  });

  it('shows the whole category under both headings, the same way', async () => {
    const { reader, sections } = entityReader();
    await reader.openList(sections[0]);
    (document.querySelector('.sheet .toggle') as HTMLElement).click();
    expect([...document.querySelectorAll('.sheet .list h3')].map((h) => h.textContent)).toEqual(['Greek', 'Gnostic']);
    expect(document.querySelectorAll('.sheet .list .grid')).toHaveLength(2);
    expect(cells().map((c) => c.title)).toEqual(['Hera', 'Zeus', 'Apollo', 'Sophia', 'Barbelo', 'Hermes Trismegistus the Thrice-Greatest of the Ogdoad']);
  });

  it('opens the right page, and marks it in the side list, kept in view', async () => {
    const { reader, sections, picks } = entityReader();
    await reader.openList(sections[0]);
    cells().find((c) => c.title === 'Zeus')!.click();
    expect(picks).toEqual(['entities/zeus']);
    const seen: string[] = [];
    const proto = HTMLElement.prototype as unknown as { scrollIntoView?: () => void };
    const before = proto.scrollIntoView;
    // Which row was brought into view, and whether the list had become the side panel by then.
    proto.scrollIntoView = function (this: HTMLElement) { seen.push(`${this.dataset.id ?? ''}${readerEl().classList.contains('reading') ? ' at the side' : ''}`); };
    try {
      await reader.openPage('entities/zeus');
      expect(cells().filter((c) => c.classList.contains('current')).map((c) => c.title)).toEqual(['Zeus']);
      // Kept in view once the list has its side-panel size, not only in the centred card.
      expect(seen.at(-1)).toBe('entities/zeus at the side');
      expect(cells().map((c) => c.title)).toEqual(['Hera', 'Zeus', 'Apollo']); // still two to a row, still in order
    } finally { proto.scrollIntoView = before; }
  });

  it('keeps the open entry in view when a page opens straight into the side list', async () => {
    const { reader, sections } = entityReader();
    const seen: string[] = [];
    const proto = HTMLElement.prototype as unknown as { scrollIntoView?: () => void };
    const before = proto.scrollIntoView;
    proto.scrollIntoView = function (this: HTMLElement) { seen.push(`${this.dataset.id ?? ''}${readerEl().classList.contains('page-on') ? ' settled' : ''}`); };
    try {
      await reader.openDirect(sections[0], 'entities/apollo');
      expect(seen.at(-1)).toBe('entities/apollo settled');
    } finally { proto.scrollIntoView = before; }
  });

  it('leaves every other category’s list as one row per entry', async () => {
    const g = new Grimoire(data());
    const { reader, sections } = entityReader(g, null);
    await reader.openList(sections[0]);
    expect(cells()).toHaveLength(0);
    expect(document.querySelectorAll('.sheet .row')).toHaveLength(3);
    expect(document.querySelector('.sheet .list .grid')).toBeNull();
    expect(readerEl().classList.contains('looked')).toBe(false);
  });

  it('opens an empty Entities category (the template) with nothing to list and no crash', () => {
    const empty = new Grimoire({ manifest: { title: 'T', defaultTheme: 'celestial' }, database: { database_version: 6, groups: {}, entities: {} }, theme: 'celestial' });
    expect(empty.sections('entities', 'Entities')).toEqual([]);
    expect(planStack([], def.stack, def.dividers.length, def.cards.length)).toEqual([]);
    const { reader } = entityReader(empty);
    expect(reader.open).toBeNull();
    expect(readerEl().hidden).toBe(true);
  });
});

// ------------------------------------------------------------------ the lapis look

describe('the lapis look', () => {
  const look = theme.looks!.lapis;

  it('is a midnight-blue page with cream ink and gold, framed by the cut lapis card, its pieces present', () => {
    expect(look.colors!['page-color']).toBe('#16224a');
    expect(look.colors!.ink).toBe('#efe3c4');
    expect(look.colors!.gold).toBe('#d4ae5e');
    for (const f of [look.paper!, look.fill!]) expect(existsSync(resolve(themeDir, f)), f).toBe(true);
    const [w, h] = webpSize(resolve(themeDir, look.paper!));
    const [t, r, b, l] = look.paperSlice!;
    expect(l + r).toBeLessThan(w);
    expect(t + b).toBeLessThan(h);
  });

  it('reads well: body text, small text, links, originals and gold all pass WCAG AA on the page', () => {
    const page = look.colors!['page-color'];
    for (const k of ['ink', 'ink-soft', 'link', 'link-strong', 'ink-strong', 'ink-orig', 'gold', 'gold-bright', 'ink-deep']) {
      expect(contrast(look.colors![k], page), k).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrast(look.colors!.ink, page)).toBeGreaterThanOrEqual(7); // body text: AAA
  });

  it('turns into custom properties with full addresses, and only for names a look may set', () => {
    expect(lapis.columns).toBe(2);
    expect(lapis.vars['--ink']).toBe('#efe3c4');
    expect(lapis.vars['--look-paper']).toBe(`url("${new URL(BASE + look.paper, HREF).href}")`);
    expect(lapis.vars['--page-slice']).toBe(look.paperSlice!.join(' '));
    expect(lapis.vars['--page-fill-size']).toBe(`${look.fillSize}px ${look.fillSize}px`);
    const odd = styleOf({ look: 'x' }, { looks: { x: { colors: { ink: '#fff', 'Bad Name': 'red', 'ok-2': 'a;b', '--dash': '#000' } } } }, BASE, HREF);
    expect(odd.vars).toEqual({ '--ink': '#fff' });
  });

  it('sets its properties on its own reader only, never on the document, and takes them off again', () => {
    const el = document.createElement('div');
    const worn = dress(el, lapis, []);
    expect(el.style.getPropertyValue('--page-color')).toBe('#16224a');
    expect(el.classList.contains('looked')).toBe(true);
    expect(document.documentElement.style.getPropertyValue('--page-color')).toBe('');
    expect(dress(el, PLAIN, worn)).toEqual([]);
    expect(el.style.getPropertyValue('--page-color')).toBe('');
    expect(el.classList.contains('looked')).toBe(false);
  });

  it('dresses the Entities reader, and nothing else', async () => {
    const { reader, sections } = entityReader();
    await reader.openList(sections[0]);
    expect(readerEl().style.getPropertyValue('--ink')).toBe('#efe3c4');
    expect(document.documentElement.style.getPropertyValue('--ink')).toBe('');
  });

  it('comes with a link into Entities from a ritual, and goes again on the way back', async () => {
    document.body.replaceChildren();
    const g = new Grimoire(data());
    const nav = new Navigation();
    const sections = g.sections('rituals', 'Rituals');
    const rules = { label: (c: string) => ({ entities: 'Entities', rituals: 'Rituals' })[c] ?? null, hasSystems: () => false, style: (c: string) => (c === 'entities' ? lapis : undefined) };
    const reader: Reader = new Reader(document.body, g, sections, {
      paper: 'p.png', category: 'Rituals', layout: entities, play: () => {}, place: (id) => placeOf(g, id, rules),
    }, {
      back: () => {},
      pick: (id) => { if (reader.holds(id)) return; const from = reader.view; void nav.go('page', () => reader.turnTo(id), () => reader.restore(from)); },
      path: () => {},
    });
    await reader.openDirect(sections[0], 'rituals/hymn-to-zeus');
    expect(readerEl().classList.contains('looked')).toBe(false);
    reader.pick('entities/zeus');
    await wait(500);
    expect(reader.open).toBe('entities/zeus');
    expect(readerEl().style.getPropertyValue('--page-color')).toBe('#16224a');
    expect(document.querySelector('.path')!.textContent).toContain('Entities');
    expect(cells().map((c) => c.title)).toEqual(['Hera', 'Zeus', 'Apollo']); // the Entities list, as Entities shows it
    await nav.back();
    expect(reader.open).toBe('rituals/hymn-to-zeus');
    expect(readerEl().style.getPropertyValue('--page-color')).toBe('');
    expect(readerEl().classList.contains('looked')).toBe(false);
    expect(cells()).toHaveLength(0);
  });

  it('goes with a link out of Entities into a ritual, and comes back with Back', async () => {
    const { g, reader, sections, nav } = entityReader();
    await reader.openList(sections[0]);
    await reader.openPage('entities/zeus');
    reader.pick('rituals/hymn-to-zeus');
    await wait(500);
    expect(reader.open).toBe('rituals/hymn-to-zeus');
    expect(readerEl().style.getPropertyValue('--page-color')).toBe('');
    // No lapis artwork is left behind: the look's paper goes, and the sheet's own paper is the
    // reader's ordinary one, so the ritual's list has the parchment's border.
    expect(readerEl().style.getPropertyValue('--look-paper')).toBe('');
    expect((document.querySelector('.sheet') as HTMLElement).style.getPropertyValue('--sheet-paper')).toContain('p.png');
    expect(document.querySelector('.sheet .row:not(.pic)')).not.toBeNull();
    await nav.back();
    expect(reader.open).toBe('entities/zeus');
    expect(readerEl().style.getPropertyValue('--page-color')).toBe('#16224a');
    expect(cells().find((c) => c.classList.contains('current'))?.title).toBe('Zeus');
    expect(g.entry('rituals/hymn-to-zeus')).toBeTruthy();
  });

  it('takes its lapis artwork only from the look: the index’s own paper is the ordinary parchment', () => {
    // The paper a reader falls back on when the look comes off (a link out to a ritual).
    const alchemy = json<CardBoxDef>('indexes/alchemy/index.json');
    expect(new URL(def.paper, 'file:///t/indexes/entities/').href).toBe(new URL(alchemy.paper, 'file:///t/indexes/alchemy/').href);
    for (const piece of [...def.cards, def.box.back, def.box.front]) expect(def.paper).not.toBe(piece);
    expect(theme.looks!.lapis.paper).toMatch(/lapis/);
  });

  it('is read for each category from its index, once, before any index opens', async () => {
    const read = async (id: string) => (id === 'entities' ? def : id === 'alchemy' ? json<CardBoxDef>('indexes/alchemy/index.json') : null);
    const styles = await categoryStyles(home.objects, read, theme, BASE, HREF);
    expect([...styles.keys()]).toEqual(['entities']);
    expect(styles.get('entities')).toEqual(lapis);
  });
});

// ------------------------------------------------------------------ the Entities page

describe('the Entities page', () => {
  it('is the Entities layout, found by id, and links into Entities now open', () => {
    expect(layoutOf('entities/zeus')).toBe(entities);
  });

  it('shows the name, its original with its meanings, the summary, traditions and the short facts', () => {
    const e = entity('hermes', 'Hermes', {
      subtitle: { original: 'Ἑρμῆς', meanings: ['he of the cairn', 'the interpreter'], meanings_are: 'alternatives' },
      also_called: [{ name: 'Mercurius', qualifier: 'Latin' }],
      domains: [{ name: 'roads' }, { name: 'luck' }],
      family: [
        { relation: 'son of', members: [{ name: 'Zeus', ref: 'entities/zeus' }, { name: 'Maia' }] },
        { relation: 'father of', members: [{ name: 'Pan' }, { name: 'Autolycus' }, { name: 'Eudoros' }], qualifier: '(as **Chthonic Hermes**)' },
      ],
    }) as unknown as Entry;
    const page = buildPage(ctx({ canOpen: (id) => id === 'entities/zeus' }), e, entities);
    expect(page.querySelector('h1')!.textContent).toBe('Hermes');
    expect(page.querySelector('.incipit')!.textContent).toBe('Ἑρμῆς · “he of the cairn” or “the interpreter”');
    expect(page.querySelector('.tagline')!.textContent).toBe('About Hermes');
    const facts = [...page.querySelectorAll('.facts .row')].map((r) => r.textContent);
    expect(facts).toEqual(['Also calledMercurius (Latin)', 'Domainsroads · luck', 'Familyson of Zeus and Maia · father of Pan, Autolycus and Eudoros (as Chthonic Hermes)']);
    expect(page.querySelector('.facts a.ref')!.textContent).toBe('Zeus');
    const together = buildPage(ctx(), entity('m', 'M', { subtitle: { original: 'Μ', meanings: ['Memory', 'Remembrance'], meanings_are: 'together' } }) as unknown as Entry, entities);
    expect(together.querySelector('.incipit')!.textContent).toBe('Μ · “Memory”, “Remembrance”');
    const none = buildPage(ctx(), entity('a', 'A', { subtitle: { original: 'ⲁⲣⲙⲟⲍⲏⲗ' } }) as unknown as Entry, entities);
    expect(none.querySelector('.incipit')!.textContent).toBe('ⲁⲣⲙⲟⲍⲏⲗ');
  });

  it('draws epithets with the original beneath, the source beside and the note under, and skips an empty one', () => {
    const e = entity('a', 'Adamas', {
      epithets: [
        { epithet: 'the perfect Man', original: 'ⲡⲣⲱⲙⲉ ⲛ̄ⲧⲉⲗⲉⲓⲟⲥ', source: '*Apocryphon of John* II 8.32' },
        { epithet: 'Pigeradamas', original: 'ⲡⲓⲅⲉⲣⲁⲁⲇⲁⲙⲁⲛ', source: 'AJ II 8.34', note: 'The name the Spirit gave him.' },
        { source: 'nothing else' },
      ],
    }) as unknown as Entry;
    const page = buildPage(ctx(), e, entities);
    const rows = [...page.querySelectorAll('.epithets .epithet')];
    expect(rows).toHaveLength(2);
    expect(rows[0].querySelector('.name')!.textContent).toBe('the perfect Man');
    expect(rows[0].querySelector('.orig')!.textContent).toBe('ⲡⲣⲱⲙⲉ ⲛ̄ⲧⲉⲗⲉⲓⲟⲥ'); // combining marks kept
    expect(rows[0].querySelector('.source em')!.textContent).toBe('Apocryphon of John');
    expect(rows[0].querySelector('.note')).toBeNull();
    expect(rows[1].querySelector('.note')!.textContent).toBe('The name the Spirit gave him.');
  });

  it('shows whatever correspondence rows the page has, ✦ and the footnote only when it has them', () => {
    const e = entity('h', 'H', {
      sections: ['Correspondences'],
      correspondences: { number: [{ name: '4', note: 'the fourth' }], sacred_trees: [{ name: 'Olive' }], astrology: [{ name: 'Asteroid', modern: true }] },
      correspondences_footnote: 'Everything here is ancient except items marked ✦.',
    }) as unknown as Entry;
    const page = buildPage(ctx(), e, entities);
    expect([...page.querySelectorAll('.labeled dt')].map((d) => d.textContent)).toEqual(['Number', 'Sacred trees', 'Astrology']);
    expect(page.querySelectorAll('.labeled .modern')).toHaveLength(1);
    expect(page.querySelector('.footnote')!.textContent).toContain('✦');
    const plain = buildPage(ctx(), entity('h', 'H', { sections: ['Correspondences'], correspondences: { number: [{ name: '4' }] } }) as unknown as Entry, entities);
    expect(plain.querySelector('.modern')).toBeNull();
    expect(plain.querySelector('.footnote')).toBeNull();
    // A footnote with no rows to speak of shows nothing, heading and all.
    const bare = buildPage(ctx(), entity('h', 'H', { sections: ['Correspondences'], correspondences: {}, correspondences_footnote: 'x' }) as unknown as Entry, entities);
    expect(bare.querySelector('.footnote')).toBeNull();
    expect(headings(bare)).toEqual([]);
  });
});

/** The headings a page should show, from the entry's data alone, without the page builder. */
const headings = (root: HTMLElement) => [...root.querySelectorAll('section > h2')].map((h) => h.textContent);
function expectedHeadings(entry: Entry, layout: Layout): string[] {
  const full = (v: unknown): boolean => (Array.isArray(v) ? v.length > 0 : typeof v === 'string' ? v.length > 0 : false);
  const body = Array.isArray(entry.body) ? (entry.body as Record<string, unknown>[]) : [];
  const out: string[] = [];
  for (const heading of (entry.sections as string[]) ?? []) {
    const part = layout.sections[heading];
    if (part) {
      const data = entry[part.field];
      const has = part.part === 'labeled'
        ? !!data && typeof data === 'object' && !Array.isArray(data) && (part.rows === 'all' ? Object.values(data).some(full) : part.rows.some(([, k]) => full((data as Record<string, unknown>)[k])))
        : part.part === 'epithets' ? Array.isArray(data) && data.some((e) => e && (e.epithet || e.original)) : full(data);
      if (has) out.push(heading);
    } else if (body.some((s) => s.heading === heading && (full(s.blocks) || !!s.original || full(s.subsections)))) out.push(heading);
  }
  return out;
}

describe('every entity in the sample grimoire', () => {
  const file = SAMPLE_DB;
  let grimoire: Grimoire | null = null;
  const database = JSON.parse(readFileSync(file, 'utf8'));
  grimoire = new Grimoire({ manifest: { title: 'T', defaultTheme: 'celestial' }, database: { groups: {}, ...database }, theme: 'celestial' });
  const all = grimoire?.entries('entities') ?? [];

  it('has the sample pages to check (none of these tests pass on an empty list)', () => {
    expect(all.map((e) => e.id).sort()).toEqual(['entities/hermes', 'entities/mnemosyne', 'entities/yaldabaoth']);
  });

  it('builds every entity page in full: each section with content in its own order, no empty one and no "None"', () => {
    for (const entry of all) {
      const page = buildPage(ctx(), entry, entities);
      expect(page.querySelector('.unsupported'), entry.id).toBeNull();
      expect(headings(page), entry.id).toEqual(expectedHeadings(entry, entities));
      for (const sec of page.querySelectorAll('section')) expect(sec.children.length, `${entry.id} ${sec.querySelector('h2')?.textContent}`).toBeGreaterThan(1);
      expect(page.textContent, entry.id).not.toMatch(/\bNone\b|undefined|\[object Object\]/);
    }
  });

  it('draws every field any entity fills in, so a field the layout forgot would fail here', () => {
    const header = new Set(['id', 'path', 'title', 'image', 'sections', 'body', 'traditions', entities.header!.incipit!, entities.header!.summary!]);
    const drawn = new Set([...header, ...entities.facts.map(([, f]) => f), ...Object.values(entities.sections).flatMap((p) => [p.field, ...('footnote' in p && p.footnote ? [p.footnote] : [])])]);
    const filled = new Set(all.flatMap((e) => Object.entries(e).filter(([, v]) => v !== null && v !== '' && !(Array.isArray(v) && !v.length)).map(([k]) => k)));
    expect([...filled].filter((k) => !drawn.has(k))).toEqual([]);
  });

  it('writes Key sources as one block, as the page does, never as a list', () => {
    const plainText = (md: string) => md.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\*/g, '').trim();
    let checked = 0;
    for (const entry of all) {
      const page = buildPage(ctx(), entry, entities);
      const sec = page.querySelector('section[data-anchor="key-sources"]');
      expect(sec, entry.id).not.toBeNull(); // every sample entity has Key sources
      expect(sec!.querySelector('ul, li'), entry.id).toBeNull();
      const block = sec!.querySelectorAll('p.sources');
      expect(block, entry.id).toHaveLength(1);
      // The same words as the page's own Key sources paragraph, " · " and all.
      const para = readFileSync(samplePage(String(entry.path)), 'utf8').split(/^### Key sources\s*$/m)[1]?.split(/^#{1,3} /m)[0]?.trim();
      expect(para, entry.id).toBeTruthy();
      expect(block[0].textContent!.replace(/ ✦/g, '').trim(), entry.id).toBe(plainText(para!).replace(/ ?✦/g, ''));
      checked++;
    }
    expect(checked).toBe(3);
  });

  it('keeps every original epithet exactly as written, Greek and Coptic alike', () => {
    let coptic = 0;
    for (const entry of all) {
      const page = buildPage(ctx(), entry, entities);
      const want = (entry.epithets as { original?: string }[]).map((e) => e.original).filter(Boolean);
      expect([...page.querySelectorAll('.epithet .orig')].map((o) => o.textContent), entry.id).toEqual(want);
      coptic += want.filter((w) => /[Ⲁ-⳿Ϣ-ϯ]/.test(w!)).length;
    }
    expect(coptic).toBeGreaterThan(0);
  });

  it('shows ✦ only on pages whose data marks something modern', () => {
    for (const entry of all) {
      const page = buildPage(ctx(), entry, entities);
      const modern = JSON.stringify(entry).includes('"modern":true');
      expect(page.querySelector('.modern') !== null, entry.id).toBe(modern);
    }
  });

  it('lists Greek then Gnostic, every entity in exactly one, in the README’s order', () => {
    const sections = grimoire!.sections('entities', 'Entities');
    expect(sections.map((s) => s.name)).toEqual(['Greek', 'Gnostic']);
    const readme = grimoire!.readme('entities')!;
    for (const [i, s] of sections.entries()) {
      expect(s.entries.map((e) => e.id)).toEqual(readme.contents[i].items.map((it) => it.id));
      for (const e of s.entries) expect(grimoire!.readmePicture(e.id)?.src).toBe(readme.contents[i].items.find((it) => it.id === e.id)!.image!.src);
    }
    expect(sections.flatMap((s) => s.entries).length).toBe(all.length);
  });
});

// ------------------------------------------------------------------ the home scene

describe('the busts on the home scene', () => {
  const busts = home.objects.find((o) => o.category === 'entities')!;
  const [bw, bh] = (() => { const b = readFileSync(resolve(themeDir, 'scenes/home', busts.image)); return [b.readUInt32BE(16), b.readUInt32BE(20)]; })();

  it('open the Entities casket, with a fainter outline and the label kept', () => {
    expect(busts.action).toEqual({ type: 'index', index: 'entities' });
    expect(busts.label).toBe('Entities');
    expect(outlineOf(busts)).toBe(0.5);
    expect(outlineOf({})).toBe(1);
    expect(outlineOf({ outline: -2 })).toBe(0);
  });

  it('kindle four blue eyes on the busts themselves, each far eye lit like its near one', () => {
    const lights = busts.hoverLights ?? [];
    const at = (l: EffectDef) => `${l.x},${l.y}`;
    const eyes = [...new Set(lights.map(at))];
    expect(eyes).toHaveLength(4);
    // Every eye wears the same lights (size, shape, colour and strength), so the far eyes,
    // half turned away, glow just like the near ones.
    const look = (e: string) => lights.filter((l) => at(l) === e).map(({ x: _x, y: _y, ...rest }) => rest);
    for (const e of eyes) expect(look(e)).toEqual(look(eyes[0]));
    for (const l of lights) {
      expect(l.type).toBe('glow');
      expect(l.x).toBeGreaterThan(busts.x);
      expect(l.x).toBeLessThan(busts.x + bw);
      expect(l.y).toBeGreaterThan(busts.y);
      expect(l.y).toBeLessThan(busts.y + bh);
      const c = String(l.color);
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
      // Blue, not white: blue leads and red stays well down.
      expect(b).toBeGreaterThan(g);
      expect(g).toBeGreaterThan(r);
      expect(r).toBeLessThan(0x80);
    }
    // One light lays its blue over the eye, so it stays blue on the pale marble.
    expect(look(eyes[0]).some((l) => l.blend === 'normal')).toBe(true);
  });

  it('keep the eyes lit through the walk in and while the casket is open, and only then', () => {
    // At home they follow the pointer, clicked or not.
    expect(hoverLightsOn(true, true, false)).toBe(true);
    expect(hoverLightsOn(false, true, true)).toBe(false);
    // Away from home: lit for the object that was clicked, whatever the pointer does.
    expect(hoverLightsOn(false, false, true)).toBe(true);
    expect(hoverLightsOn(true, false, false)).toBe(false);
    // So, once clicked, the eyes never dim on the way in.
    let level = 0;
    for (let t = 0; t < 0.6; t += 1 / 60) level = stepHoverLight(level, 1 / 60, hoverLightsOn(true, true, false));
    const lit = level;
    for (let t = 0; t < 3; t += 1 / 60) level = stepHoverLight(level, 1 / 60, hoverLightsOn(false, false, true));
    expect(level).toBeGreaterThanOrEqual(lit);
  });

  it('push the camera in on the ring, not on the busts', () => {
    const twinkle = home.effects.find((e) => e.type === 'twinkle' && Array.isArray(e.points))!;
    const pts = pointsOf(twinkle.points)!;
    // The ring's middle, from its own four points.
    const mid = [pts.reduce((a, p) => a + p[0], 0) / pts.length, pts.reduce((a, p) => a + p[1], 0) / pts.length];
    expect(Math.abs(busts.focus![0] - mid[0])).toBeLessThan(10);
    expect(Math.abs(busts.focus![1] - mid[1])).toBeLessThan(10);
    expect(focusOf(busts, [0, 0])).toEqual(busts.focus);
    // Without a focus (or with a broken one) the camera goes to the object's own centre.
    expect(focusOf({}, [12, 34])).toEqual([12, 34]);
    expect(focusOf({ focus: [Number.NaN, 3] as [number, number] }, [12, 34])).toEqual([12, 34]);
  });

  it('bring the eyes up over about half a second, keep them while hovered, and let them go', () => {
    let level = 0;
    for (let t = 0; t < 0.5; t += 1 / 60) level = stepHoverLight(level, 1 / 60, true);
    expect(level).toBeGreaterThan(0.85);
    expect(level).toBeLessThan(1);
    for (let t = 0; t < 2; t += 1 / 60) level = stepHoverLight(level, 1 / 60, true);
    expect(level).toBeCloseTo(1, 3);
    // The same at 30 frames a second.
    let slow = 0;
    for (let t = 0; t < 0.5; t += 1 / 30) slow = stepHoverLight(slow, 1 / 30, true);
    expect(Math.abs(slow - 0.92)).toBeLessThan(0.05);
    // Off (the pointer left, or the scene stopped taking it): down to nothing.
    for (let t = 0; t < 1.5; t += 1 / 60) level = stepHoverLight(level, 1 / 60, false);
    expect(level).toBe(0);
  });
});

describe('the points of light on the ring', () => {
  const twinkles = home.effects.filter((e) => e.type === 'twinkle' && Array.isArray(e.points));

  it('are the left, top and right points and the one where the beam crosses the bottom, not the centre', () => {
    expect(twinkles).toHaveLength(1);
    const pts = pointsOf(twinkles[0].points);
    expect(pts).toHaveLength(4);
    expect(pts).toEqual([[713, 214], [834, 112], [949, 213], [834, 311]]);
    expect(pointsOf([[1, 2], ['a', 3], [4], null, [5, 6, 7]])).toEqual([[1, 2], [5, 6]]);
  });

  it('each keep their own slow, uneven rhythm, so they never all flare together', () => {
    const rhythm = pointRhythm(4, 1, 7);
    const peaks: number[][] = [[], [], [], []];
    let together = 0;
    for (let t = 0; t < 240; t += 0.05) {
      const v = [0, 1, 2, 3].map((i) => rhythm(i, t));
      v.forEach((x, i) => { if (x > 0.6) peaks[i].push(t); });
      if (v.every((x) => x > 0.5)) together++;
      expect(v.every((x) => x >= 0 && x <= 1)).toBe(true);
    }
    expect(together).toBe(0);
    for (const p of peaks) expect(p.length).toBeGreaterThan(0);
    // Their first flares fall at different moments.
    const first = peaks.map((p) => p[0]);
    expect(new Set(first.map((t) => Math.round(t))).size).toBe(4);
  });
});

describe('the swirling clouds', () => {
  const swirlDef = home.effects.find((e) => e.type === 'swirl')!;
  const s = swirlSettings(swirlDef)!;
  const mask = readGrey(resolve(themeDir, 'scenes/home', s.mask));
  const at = (x: number, y: number) => mask.at(x - s.rect[0], y - s.rect[1]);

  it('has its plate and mask, the size of its region, inside the painting', () => {
    expect(existsSync(resolve(themeDir, 'scenes/home', s.plate))).toBe(true);
    expect(webpSize(resolve(themeDir, 'scenes/home', s.plate))).toEqual([s.rect[2], s.rect[3]]);
    expect([mask.w, mask.h]).toEqual([s.rect[2], s.rect[3]]);
    expect(s.rect[0] + s.rect[2]).toBeLessThanOrEqual(home.size[0]);
    expect(s.rect[1] + s.rect[3]).toBeLessThanOrEqual(home.size[1]);
  });

  it('moves the clouds and never the ring, its points, the beam or the moon', () => {
    // The ring's line all the way round, the four points and the centre star, the beam, the moon.
    const still: [number, number][] = [[834, 112], [713, 214], [949, 213], [834, 311], [834, 190], [835, 248], [834, 160], [834, 280]];
    for (let a = 0; a < 360; a += 5) still.push([Math.round(831 + 117 * Math.cos((a * Math.PI) / 180)), Math.round(213 + 117 * Math.sin((a * Math.PI) / 180))]);
    for (const [x, y] of still) expect(at(x, y), `${x},${y}`).toBe(0);
    // Nothing at the region's edge, so its rectangle never shows.
    for (let x = 0; x < mask.w; x++) { expect(mask.at(x, 0)).toBe(0); expect(mask.at(x, mask.h - 1)).toBe(0); }
    for (let y = 0; y < mask.h; y++) { expect(mask.at(0, y)).toBe(0); expect(mask.at(mask.w - 1, y)).toBe(0); }
    // And a fair share of cloud does move.
    let moving = 0;
    for (let y = 0; y < mask.h; y++) for (let x = 0; x < mask.w; x++) if (mask.at(x, y) > 128) moving++;
    expect(moving / (mask.w * mask.h)).toBeGreaterThan(0.04);
  });

  it('is feathered: its edges fall off over several pixels rather than cutting', () => {
    const levels = new Set<number>();
    for (let y = 0; y < mask.h; y++) for (let x = 0; x < mask.w; x++) levels.add(mask.at(x, y));
    expect(levels.size).toBeGreaterThan(100);
  });

  it('runs on real time at any frame rate, never jumps after a gap, and holds still while paused', () => {
    let a = 0, b = 0;
    for (let i = 0; i < 60; i++) a = stepClock(a, 1 / 60, false);
    for (let i = 0; i < 30; i++) b = stepClock(b, 1 / 30, false);
    expect(a).toBeCloseTo(1, 6);
    expect(b).toBeCloseTo(1, 6);
    expect(stepClock(5, 30, false)).toBeCloseTo(5.05); // back from a reader or a hidden window
    expect(stepClock(5, 0.016, true)).toBe(5);
    expect(stepClock(5, Number.NaN, false)).toBe(5);
  });

  it('can be turned off alone, and needs its plate, mask and region to run', () => {
    expect(swirlSettings({ ...swirlDef, enabled: false })).toBeNull();
    const base = { type: 'swirl', layer: 'back', x: 0, y: 0 } as EffectDef;
    expect(swirlSettings(base)).toBeNull();
    expect(swirlSettings({ ...base, plate: 'p.webp', mask: 'm.png' })).toBeNull();
    expect(swirlSettings({ ...base, plate: 'p.webp', mask: 'm.png', rect: [0, 0, 0, 10] })).toBeNull();
    const d = swirlSettings({ ...base, plate: 'p.webp', mask: 'm.png', rect: [10, 20, 100, 50] })!;
    expect(d).toMatchObject({ center: [60, 45], strength: SWIRL_DEFAULTS.strength, period: SWIRL_DEFAULTS.period, direction: 1 });
    // The other effects don't depend on it: the twinkle and the eyes stay with it off.
    expect(home.effects.filter((e) => e.type === 'twinkle').length).toBeGreaterThan(0);
  });
});

describe('a theme with none of the new settings', () => {
  it('keeps the parchment, a row per entry, a full outline and still clouds', () => {
    expect(styleOf(undefined, {}, BASE, HREF)).toBe(PLAIN);
    expect(styleOf({}, {}, BASE, HREF)).toBe(PLAIN);
    expect(styleOf({ look: 'lapis' }, {}, BASE, HREF)).toBe(PLAIN); // a look the theme doesn't have
    expect(styleOf({ list: 'rows' }, theme, BASE, HREF)).toBe(PLAIN);
    expect(styleOf({ list: 'pictures' }, {}, BASE, HREF).columns).toBe(2);
    expect(styleOf({ list: 'pictures', perRow: 40 }, {}, BASE, HREF).columns).toBe(6);
    expect(outlineOf({})).toBe(1);
    expect(swirlSettings({ type: 'twinkle', layer: 'back', x: 0, y: 0 })).toBeNull();
    // Every other index in the theme keeps its parchment and its rows.
    for (const id of ['alchemy', 'rituals', 'spells', 'texts', 'divination']) {
      const other = json<Record<string, unknown>>(`indexes/${id}/index.json`);
      expect(styleOf(other, theme, BASE, HREF), id).toBe(PLAIN);
    }
  });
});
