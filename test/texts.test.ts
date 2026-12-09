// @vitest-environment happy-dom
// The Texts scene: which book on the shelf holds what, fitting titles to the spines, counting a
// book's pages, reading the collections out of the database, the collection's contents in the
// book, the Texts page, and the history a link adds.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { Grimoire, folderTitle, type Entry, type GrimoireData } from '../src/engine/grimoire';
import { texts } from '../src/engine/layouts/texts';
import { Navigation } from '../src/engine/navigation';
import { pageOf } from '../src/engine/pages';
import { buildCollection } from '../src/engine/reader/contents';
import { buildPage, originalLabel, pageParts } from '../src/engine/reader/page';
import type { PageContext } from '../src/engine/reader/parts';
import { Reader } from '../src/engine/reader/frame';
import { allocate, type SlotRules } from '../src/engine/slots';
import { fitTitle } from '../src/engine/spines';

const shelf = JSON.parse(readFileSync(resolve(__dirname, '../themes/celestial/indexes/texts/index.json'), 'utf8'));
const rules: SlotRules = { row: shelf.row, accepts: shelf.accepts, order: shelf.order, fallback: shelf.fallback };
const names = (n: number, p: string) => Array.from({ length: n }, (_, i) => `${p}${i + 1}`);

/** Slot by item, plus the new books, for a shelf of `c` collections and `s` standalone texts. */
const shelve = (c: number, s: number) => {
  const a = allocate(names(c, 'C'), names(s, 'S'), rules);
  return { at: Object.fromEntries(a.placed.map((p) => [p.item, p.slot])), extras: a.extras, placed: a.placed, free: a.free };
};

describe('shelf slots', () => {
  it('puts the first collections on the scroll and the middle books, in the theme order', () => {
    expect(shelve(3, 0).at).toEqual({ C1: 'scroll', C2: 'b2', C3: 'b3' });
    expect(shelve(6, 0).at).toEqual({ C1: 'scroll', C2: 'b2', C3: 'b3', C4: 'b1', C5: 'b4', C6: 'b5' });
  });

  it('gives standalone texts their own books and the journals', () => {
    expect(shelve(0, 3).at).toEqual({ S1: 'b5', S2: 'b6', S3: 'h1' });
    expect(shelve(0, 5).at).toEqual({ S1: 'b5', S2: 'b6', S3: 'h1', S4: 'b7', S5: 'h2' });
  });

  it('makes no new book while a slot that could take the text is free', () => {
    for (const [c, s] of [[3, 0], [6, 0], [5, 5], [6, 4], [8, 2], [0, 9]]) {
      const r = shelve(c, s);
      expect(r.extras, `${c}/${s}`).toBe(0);
      expect(r.placed).toHaveLength(c + s);
    }
  });

  it('leaves an upright book for a collection when a journal can take the standalone instead', () => {
    expect(shelve(6, 4).at).toEqual({ C1: 'scroll', C2: 'b2', C3: 'b3', C4: 'b1', C5: 'b4', C6: 'b7', S1: 'b5', S2: 'b6', S3: 'h1', S4: 'h2' });
    const full = shelve(8, 2).at;
    expect([full.S1, full.S2]).toEqual(['h1', 'h2']);
    expect(['C6', 'C7', 'C8'].map((c) => full[c])).toEqual(['b5', 'b6', 'b7']);
  });

  it('adds books at the end of the row once every slot is full, collections first', () => {
    const r = shelve(8, 3);
    expect(r.extras).toBe(1);
    expect(r.placed.at(-1)).toMatchObject({ item: 'S3', slot: '+1', art: 'b1', extra: 1 });
    const ten = shelve(10, 0);
    expect(ten.placed.filter((p) => p.extra).map((p) => [p.item, p.art])).toEqual([['C9', 'b1'], ['C10', 'b2']]);
    const mixed = shelve(9, 3).placed.filter((p) => p.extra).map((p) => p.item);
    expect(mixed).toEqual(['C9', 'S3']);
  });

  it('reuses the seven upright books in order, then around again', () => {
    const art = shelve(16, 0).placed.filter((p) => p.extra).map((p) => p.art);
    expect(art).toEqual(['b1', 'b2', 'b3', 'b4', 'b5', 'b6', 'b7', 'b1']);
  });

  it('never puts a collection on a journal or a standalone text on the scroll', () => {
    for (const [c, s] of [[12, 0], [0, 12], [9, 9]]) {
      for (const p of shelve(c, s).placed) {
        if (p.extra) continue;
        expect((p.kind === 'collection' ? rules.accepts.collections : rules.accepts.standalone)).toContain(p.slot);
      }
    }
  });

  it('leaves the unused slots as decoration, and handles an empty shelf', () => {
    expect(shelve(0, 0)).toMatchObject({ at: {}, extras: 0 });
    expect(shelve(0, 0).free.sort()).toEqual(['b1', 'b2', 'b3', 'b4', 'b5', 'b6', 'b7', 'h1', 'h2', 'scroll']);
    expect(shelve(3, 0).free.sort()).toEqual(['b1', 'b4', 'b5', 'b6', 'b7', 'h1', 'h2']);
  });
});

describe('spine titles', () => {
  // A plain measure: each character half as wide as the size.
  const measure = (text: string, size: number) => text.length * size * 0.5;

  it('sets a short title on one line at the largest size the spine allows', () => {
    expect(fitTitle('Picatrix', { length: 600, breadth: 40 }, measure, 10, 60)).toEqual({ size: 40 / 0.78, lines: ['Picatrix'], cut: false });
    expect(fitTitle('Picatrix', { length: 600, breadth: 400 }, measure, 10, 60).size).toBe(60);
  });

  it('shrinks a longer title until it fits the length', () => {
    const fit = fitTitle('Corpus Hermeticum', { length: 300, breadth: 40 }, measure, 10, 60);
    expect(fit.lines).toEqual(['Corpus Hermeticum']);
    expect(measure(fit.lines[0], fit.size)).toBeLessThanOrEqual(300);
    expect(fit.size).toBeGreaterThan(30);
  });

  it('breaks onto two lines at the space nearest the middle when one line would be too small', () => {
    const fit = fitTitle('The Discourse on the Eighth and Ninth', { length: 200, breadth: 60 }, measure, 14, 60);
    expect(fit.lines).toEqual(['The Discourse on the', 'Eighth and Ninth']);
    expect(fit.cut).toBe(false);
    for (const l of fit.lines) expect(measure(l, fit.size)).toBeLessThanOrEqual(200);
  });

  it('cuts with an ellipsis what cannot fit even then', () => {
    const fit = fitTitle('Supercalifragilisticexpialidocious', { length: 100, breadth: 20 }, measure, 10, 60);
    expect(fit.cut).toBe(true);
    expect(fit.lines).toHaveLength(1);
    expect(fit.lines[0].endsWith('…')).toBe(true);
    expect(measure(fit.lines[0], fit.size)).toBeLessThanOrEqual(100);
  });

  it('tidies spaces before fitting', () => {
    expect(fitTitle('  Orphic   Gold\nTablets ', { length: 900, breadth: 40 }, measure, 10, 60).lines).toEqual(['Orphic Gold Tablets']);
  });
});

describe('book pages', () => {
  it('counts which page a point of the flow falls on, gaps going to the nearer page', () => {
    const [w, gap] = [655, 90];
    expect(pageOf(0, w, gap)).toBe(0);
    expect(pageOf(654, w, gap)).toBe(0);
    expect(pageOf(w + 30, w, gap)).toBe(0);
    expect(pageOf(w + 60, w, gap)).toBe(1);
    expect(pageOf(w + gap, w, gap)).toBe(1);
    expect(pageOf(5 * (w + gap) + 10, w, gap)).toBe(5);
    expect(pageOf(-20, w, gap)).toBe(0);
  });
});

// A small Texts database in the shape the compiler writes.
const text = (id: string, extra: Record<string, unknown> = {}): Entry => ({ id, title: folderTitle(id), ...extra });
const textData = (version: number, collections?: unknown): GrimoireData => ({
  manifest: { title: 'T', defaultTheme: 'celestial' },
  database: {
    database_version: version,
    groups: {},
    ...(collections ? { collections: { texts: collections } } : {}),
    texts: {
      'corpus-hermeticum': {
        'i-poimandres': text('texts/corpus-hermeticum/i-poimandres', { title: 'Poimandres', collection: 'texts/corpus-hermeticum' }),
        'ii-to-asclepius': text('texts/corpus-hermeticum/ii-to-asclepius', { title: 'To Asclepius', collection: 'texts/corpus-hermeticum' }),
        'xiv-lost': text('texts/corpus-hermeticum/xiv-lost', { title: 'Lost', collection: 'texts/corpus-hermeticum' }),
      },
      'orphic-gold-tablets': {
        hipponion: text('texts/orphic-gold-tablets/hipponion', { title: 'Hipponion Gold Tablet', collection: 'texts/orphic-gold-tablets' }),
      },
      pages: {
        'emerald-tablet': text('texts/emerald-tablet', { title: 'Emerald Tablet' }),
        'golden-verses': text('texts/golden-verses', { title: 'Golden Verses' }),
      },
    },
  },
  theme: 'celestial',
});
const v4 = {
  collections: [
    {
      id: 'texts/corpus-hermeticum', title: 'Corpus Hermeticum', summary: 'Teachings of Hermes', traditions: [{ name: 'Hermetic' }],
      fields: [{ label: 'Date', items: [{ name: '1st–3rd century CE' }] }, { nope: true }],
      intro: ['Seventeen treatises.'], image: { src: 'texts/images/ch.jpg', caption: 'The cover' },
      contents: [{ name: null, entries: [{ id: 'texts/corpus-hermeticum/ii-to-asclepius', note: 'treatise II' }, { id: 'texts/corpus-hermeticum/i-poimandres' }, { id: 'texts/gone' }] }],
      body: [{ heading: 'Treatises', level: 2, blocks: [{ type: 'paragraph', text: 'Numbered as in Nock.' }] }],
    },
    { id: 'texts/orphic-gold-tablets', contents: [{ name: 'Group B', entries: [{ id: 'texts/orphic-gold-tablets/hipponion' }] }] },
    'junk',
  ],
  standalone: ['texts/golden-verses', 'texts/missing'],
};

describe('text collections', () => {
  it('reads the collections in README order, keeping only texts that exist', () => {
    const { collections, standalone } = new Grimoire(textData(4, v4)).collections('texts');
    expect(collections.map((c) => c.title)).toEqual(['Corpus Hermeticum', 'Orphic Gold Tablets']);
    const ch = collections[0];
    expect(ch.contents[0].entries.slice(0, 2).map((e) => [e.entry.title, e.note])).toEqual([['To Asclepius', 'treatise II'], ['Poimandres', undefined]]);
    expect(ch.fields.map((f) => f.label)).toEqual(['Date']);
    expect(collections[1].contents[0].name).toBe('Group B');
    expect(standalone.map((e) => e.title)).toEqual(['Golden Verses', 'Emerald Tablet']);
  });

  it('puts a text the README missed at the end of its own collection, not on a book of its own', () => {
    const ch = new Grimoire(textData(4, v4)).collections('texts').collections[0];
    expect(ch.contents.map((g) => [g.name, g.entries.map((e) => e.entry.title)])).toEqual([[null, ['To Asclepius', 'Poimandres', 'Lost']]]);
    const tablets = new Grimoire(textData(4, { collections: [], standalone: [] })).collections('texts');
    expect(tablets.collections.map((c) => [c.id, c.title])).toEqual([
      ['texts/corpus-hermeticum', 'Corpus Hermeticum'], ['texts/orphic-gold-tablets', 'Orphic Gold Tablets'],
    ]);
    expect(tablets.standalone.map((e) => e.id)).toEqual(['texts/emerald-tablet', 'texts/golden-verses']);
  });

  it('builds the collections from the folders for a database older than version 4', () => {
    const { collections, standalone } = new Grimoire(textData(3)).collections('texts');
    expect(collections.map((c) => [c.title, c.contents[0].entries.length])).toEqual([['Corpus Hermeticum', 3], ['Orphic Gold Tablets', 1]]);
    expect(standalone.map((e) => e.title)).toEqual(['Emerald Tablet', 'Golden Verses']);
  });
});

const ctx = (over: Partial<PageContext> = {}): PageContext & { opened: string[] } => {
  const opened: string[] = [];
  return {
    doc: document,
    canOpen: (id) => id.startsWith('texts/'),
    open: (id) => { opened.push(id); },
    scrollTo: () => {},
    imageUrl: (src) => 'grim://grimoire/' + src,
    zoom: () => {},
    opened,
    ...over,
  };
};

describe('the book of a collection', () => {
  it('shows the header, contents with notes and the README sections, ending with the marker', () => {
    const c = ctx();
    const ch = new Grimoire(textData(4, v4)).collections('texts').collections[0];
    const book = buildCollection(c, ch);
    expect(book.querySelector('h1')!.textContent).toBe('Corpus Hermeticum');
    expect(book.querySelector('.tagline')!.textContent).toBe('Teachings of Hermes');
    expect(book.querySelector('.book-figure')).not.toBeNull();
    expect([...book.querySelectorAll('li.entry')].map((li) => [li.querySelector('.entry-title')!.textContent, li.querySelector('.entry-note')?.textContent])).toEqual([
      ['To Asclepius', 'treatise II'], ['Poimandres', undefined], ['Lost', undefined],
    ]);
    expect([...book.querySelectorAll('section > h2')].map((h) => h.textContent)).toEqual(['Contents', 'Treatises']);
    expect(book.lastElementChild!.className).toBe('book-end');
    (book.querySelector('li.entry a') as HTMLElement).click();
    expect(c.opened).toEqual(['texts/corpus-hermeticum/ii-to-asclepius']);
  });
});

// Pages in the shape of the real ones: a long prose text in parts, a short poem, a Coptic text.
const verse = (lines: [string, string][]) => ({ type: 'verse', lines: lines.map(([n, t]) => ({ n, text: t })) });
const poimandres = text('texts/corpus-hermeticum/i-poimandres', {
  title: 'Poimandres',
  subtitle: { original: 'Ἐννοίας μοί ποτε γενομένης', meanings: ['Once, when thought came to me'] },
  summary: 'Poimandres shows how the cosmos began',
  traditions: [{ name: 'Hermetic' }],
  language: [{ name: 'Ancient Greek' }, { name: 'prose' }],
  date: [{ name: 'late 1st century CE' }],
  sections: ['Contents', '1. The vision', '2. The Man', 'Notes', 'Sources'],
  sources: { translation: [{ text: 'Copenhaver, *Hermetica* (1992)' }], original_text: [{ text: 'Nock & Festugière I' }], related: [{ text: 'a modern study', modern: true }] },
  body: [
    { heading: 'Contents', level: 2, anchor: 'contents', blocks: [{ type: 'paragraph', text: 'Section numbers are Nock’s.' }] },
    { heading: '1. The vision', level: 2, anchor: '1-the-vision', range: '1–11', blocks: [{ type: 'paragraph', text: 'Once, when thought came to me…' }], original: { language: 'Greek', range: '1–11', blocks: [{ type: 'paragraph', text: 'Ἐννοίας μοί ποτε…' }] } },
    { heading: '2. The Man', level: 2, anchor: '2-the-man', range: '12–19', blocks: [{ type: 'paragraph', text: 'Mind, the father of all…' }], original: { language: 'Greek', range: '12–19', blocks: [{ type: 'paragraph', text: 'ὁ δὲ πάντων πατὴρ…' }] } },
    { heading: 'Notes', level: 2, anchor: 'notes', blocks: [{ type: 'list', ordered: false, items: ['a note'] }] },
    { heading: 'Sources', level: 2, anchor: 'sources', blocks: [] },
  ],
});
const hipponion = text('texts/orphic-gold-tablets/hipponion', {
  title: 'Hipponion Gold Tablet',
  language: [{ name: 'Ancient Greek' }],
  body: [{
    heading: 'Translation', level: 2, anchor: 'translation',
    blocks: [verse([['1', 'This is the work of Mnemosyne,'], ['2', 'going to the halls of Hades.'], ['', 'There is a spring']])],
    original: { language: 'Greek', blocks: [verse([['1', 'Μναμοσύνας τόδε ΕΡΙΟΝ'], ['2', 'εἰς Ἀΐδαο δόμος']])] },
  }],
});
const apocryphon = text('texts/nag-hammadi-library/apocryphon-of-john', {
  title: 'Apocryphon of John',
  language: [{ name: 'Coptic, translated from Greek' }],
  sections: ['1. The revelation', 'Sources'],
  sources: { original_text: [{ text: 'Waldstein & Wisse (1995)' }] },
  body: [
    { heading: '1. The revelation', level: 2, anchor: '1', range: '1.1–2.25', blocks: [{ type: 'paragraph', text: 'It happened one day…' }], original: { language: 'Coptic', range: '1.1–2.25', blocks: [{ type: 'paragraph', text: 'ⲁⲥϣⲱⲡⲉ' }] } },
    { heading: 'Sources', level: 2, anchor: 'sources', blocks: [] },
  ],
});

describe('the Texts page', () => {
  it('opens with the original words and their meaning, the summary and the facts', () => {
    const page = buildPage(ctx(), poimandres, texts);
    expect(page.querySelector('h1')!.textContent).toBe('Poimandres');
    expect(page.querySelector('.incipit .orig')!.textContent).toBe('Ἐννοίας μοί ποτε γενομένης');
    expect(page.querySelector('.incipit')!.textContent).toContain('Once, when thought came to me');
    expect(page.querySelector('.tagline')!.textContent).toBe('Poimandres shows how the cosmos began');
    expect(page.textContent).toContain('late 1st century CE');
  });

  it('lists the parts in Contents with their ranges, and each link scrolls to its part', () => {
    const scrolled: string[] = [];
    const page = buildPage(ctx({ scrollTo: (a) => scrolled.push(a) }), poimandres, texts);
    const items = [...page.querySelectorAll('ol.contents > li')];
    expect(items.map((li) => li.textContent)).toEqual(['1. The vision 1–11', '2. The Man 12–19']);
    (items[1].querySelector('a') as HTMLElement).click();
    expect(scrolled).toEqual(['2-the-man']);
    expect(page.querySelector('ol.contents')!.parentElement!.textContent).toContain('Section numbers are Nock’s.');
  });

  it('folds the Greek away under each part of a long prose text', () => {
    const page = buildPage(ctx(), poimandres, texts);
    const folds = [...page.querySelectorAll('details.original')];
    expect(folds).toHaveLength(2);
    expect(folds.every((d) => !d.hasAttribute('open'))).toBe(true);
    expect(folds[1].textContent).toContain('ὁ δὲ πάντων πατὴρ');
    expect(page.querySelector('.parallel')).toBeNull();
  });

  it('sets a short poem beside its Greek, line by line, carrying unnumbered lines on', () => {
    const page = buildPage(ctx(), hipponion, texts);
    const grid = page.querySelector('.parallel')!;
    expect(grid).not.toBeNull();
    expect(page.querySelector('details.original')).toBeNull();
    const cells = [...grid.querySelectorAll('span')].map((s) => s.textContent);
    expect(cells.slice(0, 3)).toEqual(['', 'English', 'Greek']);
    expect(cells.slice(3, 6)).toEqual(['1', 'This is the work of Mnemosyne,', 'Μναμοσύνας τόδε ΕΡΙΟΝ']);
    expect(cells.slice(6, 9)).toEqual(['2', 'going to the halls of Hades.There is a spring', 'εἰς Ἀΐδαο δόμος']);
  });

  const poem = (blocks: unknown[], orig: unknown[]) => text('texts/orphic-gold-tablets/poem', {
    title: 'Poem', language: [{ name: 'Ancient Greek' }],
    body: [{ heading: 'Translation', level: 2, anchor: 'translation', blocks, original: { language: 'Greek', blocks: orig } }],
  });
  const note = (t: string) => ({ type: 'note', text: t });

  it("keeps each side's notes under its own column of the poem", () => {
    const page = buildPage(ctx(), poem(
      [verse([['1', 'one'], ['2', 'two']]), note('Translated for this grimoire.')],
      [verse([['1', 'ἕν'], ['2', 'δύο']]), note('As printed by the editors.')],
    ), texts);
    const grid = page.querySelector('.parallel')!;
    const [en, gr] = [...grid.querySelectorAll('.aside')];
    expect(en.textContent).toBe('Translated for this grimoire.');
    expect(gr.classList.contains('orig')).toBe(true);
    expect(gr.textContent).toBe('As printed by the editors.');
    expect(page.querySelector('details.original')).toBeNull();
  });

  it('sets a saying in several stanzas beside its one original line, in order', () => {
    const page = buildPage(ctx(), poem(
      [verse([['32.19', 'Jesus said,']]), verse([['', 'When you come to know yourselves']])],
      [verse([['32.19', 'ⲡⲉϫⲉ ⲓ̅ⲥ̅']])],
    ), texts);
    const cells = [...page.querySelectorAll('.parallel > span')].map((s) => s.textContent);
    expect(cells.slice(3)).toEqual(['32.19', 'Jesus said,When you come to know yourselves', 'ⲡⲉϫⲉ ⲓ̅ⲥ̅']);
    expect(page.querySelector('.parallel .t .gap')).not.toBeNull();
  });

  it('pairs a poem that numbers no line line by line, when both sides have as many lines', () => {
    const page = buildPage(ctx(), poem(
      [verse([['', '27.11 Father of the All,'], ['', '27.12 of the Light']])],
      [verse([['', '27.11 ⲡⲓⲱⲧ ⲙ̄ⲡⲧⲏⲣϥ̄'], ['', '27.12 ⲙ̄ⲡⲟⲩⲟⲉⲓⲛ']])],
    ), texts);
    const cells = [...page.querySelectorAll('.parallel > span')].map((s) => s.textContent);
    expect(cells.slice(3)).toEqual(['', '27.11 Father of the All,', '27.11 ⲡⲓⲱⲧ ⲙ̄ⲡⲧⲏⲣϥ̄', '', '27.12 of the Light', '27.12 ⲙ̄ⲡⲟⲩⲟⲉⲓⲛ']);
  });

  it('sets the two apart, nothing dropped, when the lines do not match', () => {
    for (const orig of [
      [verse([['1', 'ἕν'], ['2', 'δύο'], ['3', 'τρία']])],
      [verse([['1', 'ἕν']]), note('between'), verse([['2', 'δύο']])],
      [verse([['2', 'δύο'], ['1', 'ἕν']])],
      [verse([['', 'ἕν'], ['', 'δύο'], ['', 'τρία']])],
    ]) {
      const page = buildPage(ctx(), poem([verse([['1', 'one'], ['2', 'two']]), note('mine')], orig), texts);
      expect(page.querySelector('.parallel')).toBeNull();
      const content = page.querySelector('.page-content section, section')!;
      const fold = content.querySelector('details.original')!;
      expect(fold.hasAttribute('open')).toBe(true);
      expect(content.textContent!.indexOf('mine')).toBeLessThan(content.textContent!.indexOf(fold.textContent!));
      const all = fold.textContent!;
      const expected = orig.flatMap((b) => ('lines' in b ? b.lines.map((l) => l.text) : [b.text]));
      const at = expected.map((t) => all.indexOf(t));
      expect(at.every((i) => i >= 0)).toBe(true);
      expect(at).toEqual([...at].sort((x, y) => x - y));
    }
  });

  it('names the original text after its language in Sources', () => {
    expect(originalLabel(poimandres)).toBe('Greek text');
    expect(originalLabel(apocryphon)).toBe('Coptic text');
    expect(originalLabel(text('texts/x'))).toBe('Original text');
    const page = buildPage(ctx(), apocryphon, texts);
    expect(page.querySelector('.citations')!.textContent).toContain('Coptic text');
    expect(page.querySelector('details.original')!.textContent).toContain('ⲁⲥϣⲱⲡⲉ');
  });

  it('marks modern sources with ✦', () => {
    const page = buildPage(ctx(), poimandres, texts);
    const related = [...page.querySelectorAll('.citations .row')].find((r) => r.textContent!.startsWith('Related'))!;
    expect(related.textContent).toContain('a modern study');
    expect(related.querySelector('.modern')!.textContent).toBe(' ✦');
  });
});

/** Gospel of Thomas in short: its Contents links a few places, not each saying. */
const saying = (n: number) => ({
  heading: `Saying ${n}`, level: 3, anchor: `saying-${n}`, blocks: [{ type: 'quote', text: `saying ${n}` }],
  original: { language: 'Coptic', blocks: [{ type: 'paragraph', text: `ⲡⲉϫⲉ ${n}` }] },
});
const thomas = text('texts/nag-hammadi-library/gospel-of-thomas', {
  title: 'The Gospel of Thomas',
  language: [{ name: 'Coptic, translated from Greek' }],
  sections: ['Contents', 'Prologue', 'Saying 1', 'Saying 2', 'Saying 3', 'Saying 4', 'Colophon'],
  body: [
    {
      heading: 'Contents', level: 3, anchor: 'contents', blocks: [{ type: 'note', text: 'Numbers are Codex II page.line.' }],
      links: [{ text: 'Prologue', anchor: 'prologue' }, { text: '1–2', anchor: 'saying-1' }, { text: '3–4', anchor: 'saying-3' }, { text: 'Colophon', anchor: 'colophon' }],
    },
    { ...saying(0), heading: 'Prologue', anchor: 'prologue' },
    saying(1), saying(2), saying(3), saying(4),
    { ...saying(5), heading: 'Colophon', anchor: 'colophon' },
  ],
});

describe("the open text's parts in the side list", () => {
  it('lists the parts the Contents lists, only for a layout with contents and a page that has them', () => {
    expect(pageParts(poimandres, texts)).toEqual([
      { anchor: '1-the-vision', heading: '1. The vision', range: '1–11' },
      { anchor: '2-the-man', heading: '2. The Man', range: '12–19' },
    ]);
    expect(pageParts(hipponion, texts)).toEqual([]); // no Contents section
    expect(pageParts(poimandres, { ...texts, contents: false })).toEqual([]);
  });

  it("follows the Contents' own links when the database keeps them (Gospel of Thomas)", () => {
    expect(pageParts(thomas, texts)).toEqual([
      { anchor: 'prologue', heading: 'Prologue', range: '' },
      { anchor: 'saying-1', heading: '1–2', range: '' },
      { anchor: 'saying-3', heading: '3–4', range: '' },
      { anchor: 'colophon', heading: 'Colophon', range: '' },
    ]);
    const page = buildPage(ctx(), thomas, texts);
    const links = [...page.querySelectorAll('ol.contents li')].map((li) => li.textContent);
    expect(links).toEqual(['Prologue', '1–2', '3–4', 'Colophon']);
    // Every saying is still on the page, each with its Coptic.
    expect(page.querySelectorAll('[data-anchor^="saying-"]')).toHaveLength(4);
    // Without links (an older database), every part after the Contents is listed, as before.
    const older = { ...thomas, body: (thomas.body as Record<string, unknown>[]).map(({ links: _, ...s }) => s) };
    expect(pageParts(older, texts)).toHaveLength(6);
  });

  it('keeps the full part headings when the links name each part', () => {
    const contents = { ...(poimandres.body as Record<string, unknown>[])[0], links: [{ text: 'The vision', anchor: '1-the-vision' }, { text: 'The Man', anchor: '2-the-man' }] };
    const linked = { ...poimandres, body: [contents, ...(poimandres.body as Record<string, unknown>[]).slice(1)] };
    expect(pageParts(linked, texts)).toEqual(pageParts(poimandres, texts));
    expect([...buildPage(ctx(), linked, texts).querySelectorAll('ol.contents li')].map((li) => li.textContent))
      .toEqual(['1. The vision 1–11', '2. The Man 12–19']);
  });

  it("keeps a link's own words when they are not its part's heading less the number", () => {
    const contents = { ...(poimandres.body as Record<string, unknown>[])[0], links: [{ text: 'Vision', anchor: '1-the-vision' }, { text: 'Man', anchor: '2-the-man' }] };
    const linked = { ...poimandres, body: [contents, ...(poimandres.body as Record<string, unknown>[]).slice(1)] };
    expect(pageParts(linked, texts).map((p) => p.heading)).toEqual(['Vision', 'Man']);
    expect(pageParts(linked, texts).map((p) => p.range)).toEqual(['1–11', '12–19']);
  });

  it('leaves out links to anchors that are not on the page, and falls back when none are left', () => {
    const withDead = (links: unknown[]) => ({ ...thomas, body: [{ ...(thomas.body as Record<string, unknown>[])[0], links }, ...(thomas.body as Record<string, unknown>[]).slice(1)] });
    const some = withDead([{ text: 'Prologue', anchor: 'prologue' }, { text: 'Lost', anchor: 'saying-999' }, { text: 'Colophon', anchor: 'colophon' }]);
    expect(pageParts(some, texts).map((p) => p.heading)).toEqual(['Prologue', 'Colophon']);
    expect([...buildPage(ctx(), some, texts).querySelectorAll('ol.contents li')].map((li) => li.textContent)).toEqual(['Prologue', 'Colophon']);
    expect(pageParts(withDead([{ text: 'Lost', anchor: 'nowhere' }]), texts)).toHaveLength(6);
  });

  it('shows them under the open text, jumps to each, and goes when another text opens', async () => {
    document.body.replaceChildren();
    const data = textData(4, v4);
    (data.database.texts as Record<string, Record<string, Entry>>)['corpus-hermeticum']['i-poimandres'] = poimandres;
    const grimoire = new Grimoire(data);
    const ch = grimoire.collections('texts').collections[0];
    const section = { kind: 'group' as const, name: ch.title, entries: ch.contents.flatMap((g) => g.entries.map((e) => e.entry)) };
    const reader = new Reader(document.body, grimoire, [section], { paper: 'p.png', category: 'Texts', layout: texts, play: () => {} }, {
      back: () => {}, pick: () => {}, path: () => {},
    });
    await reader.openDirect(section, 'texts/corpus-hermeticum/i-poimandres');
    const parts = () => [...document.querySelectorAll<HTMLElement>('.sheet .parts .part')];
    expect(parts().map((b) => b.textContent)).toEqual(['1. The vision1–11', '2. The Man12–19']);
    expect(document.querySelector('.sheet .parts')!.previousElementSibling!.getAttribute('data-id')).toBe('texts/corpus-hermeticum/i-poimandres');
    const target = document.querySelector<HTMLElement>('.page-scroll [data-anchor="2-the-man"]')!;
    let jumped = false;
    target.scrollIntoView = () => { jumped = true; };
    parts()[1].click();
    expect(jumped).toBe(true);
    expect(parts()[1].classList.contains('on')).toBe(true);
    await reader.turnTo('texts/corpus-hermeticum/ii-to-asclepius');
    expect(parts()).toHaveLength(0);
  });
});

describe('reading from the book', () => {
  const g = () => new Grimoire(textData(4, v4));

  it('opens a text straight onto its page, the list aside, with the path skipping a nameless list', async () => {
    document.body.replaceChildren();
    const grimoire = g();
    const loose = { kind: 'ungrouped' as const, name: 'Texts', entries: grimoire.collections('texts').standalone };
    const reader = new Reader(document.body, grimoire, [loose], { paper: 'p.png', category: 'Texts', layout: texts, play: () => {} }, {
      back: () => {}, pick: () => {}, path: () => {},
    });
    await reader.openDirect(loose, 'texts/golden-verses');
    expect(document.querySelector('.reader')!.classList.contains('direct')).toBe(true);
    expect(document.querySelector('.page-content h1')!.textContent).toBe('Golden Verses');
    expect(document.querySelector('.path')!.textContent).not.toContain('Texts›Texts');
    expect(reader.holds('texts/emerald-tablet')).toBe(true);
    expect(reader.holds('texts/corpus-hermeticum/i-poimandres')).toBe(false);
    await reader.closeDirect();
    expect((document.querySelector('.reader') as HTMLElement).hidden).toBe(true);
  });

  it('opens a link elsewhere with the list and path of where it leads, and Back puts back the page as it was', async () => {
    document.body.replaceChildren();
    const data = textData(4, v4);
    data.database.alchemy = { pages: { kykeon: text('alchemy/kykeon', { title: 'Kykeon' }) } };
    data.database.groups.alchemy = [{ name: 'Elixirs and Potions', entries: ['alchemy/kykeon'] }];
    const grimoire = new Grimoire(data);
    const found = grimoire.collections('texts').collections;
    const sectionOf = (i: number) => ({ kind: 'group' as const, name: found[i].title, entries: found[i].contents.flatMap((g) => g.entries.map((e) => e.entry)) });
    const [ch, ogt] = [sectionOf(0), sectionOf(1)];
    const place = (id: string) => (id.startsWith('alchemy/') ? { category: 'Alchemy', sections: grimoire.sections('alchemy', 'Alchemy') } : null);
    // Corpus Hermeticum's book is the one open beneath the reader.
    const reader = new Reader(document.body, grimoire, [ch, ogt], { paper: 'p.png', category: 'Texts', layout: texts, play: () => {}, place }, {
      back: () => {}, pick: () => {}, path: () => {}, step: (s) => s === ch,
    });
    const path = () => [...document.querySelectorAll('.path > *')].map((n) => n.textContent).join(' ');
    const steps = () => document.querySelectorAll('.path button').length;
    const listTitle = () => document.querySelector('.sheet h2')!.textContent;
    const marked = () => document.querySelector('.sheet .row.current')?.getAttribute('data-id');
    await reader.openDirect(ch, 'texts/corpus-hermeticum/i-poimandres');
    const nav = new Navigation();
    await nav.go('page', async () => {}, async () => {});
    const link = async (id: string) => {
      const from = reader.view;
      await nav.go('page', () => reader.turnTo(id), () => reader.restore(from));
      return from;
    };

    // Into another category: its own list, its own path, whose steps lead nowhere.
    const from = await link('alchemy/kykeon');
    expect(path()).toBe('Alchemy › Elixirs and Potions › Kykeon');
    expect(steps()).toBe(0);
    expect(listTitle()).toBe('Elixirs and Potions');
    expect(marked()).toBe('alchemy/kykeon');
    expect(document.querySelector('.side-tab')!.textContent).toBe('Alchemy');
    expect(reader.holds('alchemy/kykeon')).toBe(true);

    // Into another collection of this shelf: that collection's list and path. Only the shelf
    // is a step: that collection's book was never opened.
    await link('texts/orphic-gold-tablets/hipponion');
    expect(path()).toBe('Texts › Orphic Gold Tablets › Hipponion Gold Tablet');
    expect(steps()).toBe(1);
    expect(document.querySelector('.path button')!.textContent).toBe('Texts');
    expect(listTitle()).toBe('Orphic Gold Tablets');

    // Back, one link at a time, to the page as it was.
    await nav.back();
    expect(path()).toBe('Alchemy › Elixirs and Potions › Kykeon');
    await nav.back();
    expect(path()).toBe('Texts › Corpus Hermeticum › Poimandres');
    expect(steps()).toBe(2);
    expect(listTitle()).toBe('Corpus Hermeticum');
    expect(marked()).toBe('texts/corpus-hermeticum/i-poimandres');
    expect(document.querySelector('.side-tab')!.textContent).toBe('Texts');
    expect(reader.view).toEqual(from);
  });

  it('names another collection reached through All of Texts without a step back into it', async () => {
    document.body.replaceChildren();
    const grimoire = g();
    const found = grimoire.collections('texts').collections;
    const [ch, ogt] = found.slice(0, 2).map((c) => ({ kind: 'group' as const, name: c.title, entries: c.contents.flatMap((x) => x.entries.map((e) => e.entry)) }));
    const reader = new Reader(document.body, grimoire, [ch, ogt], { paper: 'p.png', category: 'Texts', layout: texts, play: () => {} }, {
      back: () => {}, pick: () => {}, path: () => {}, step: (s) => s === ch,
    });
    await reader.openDirect(ch, 'texts/corpus-hermeticum/i-poimandres');
    expect(document.querySelectorAll('.path button').length).toBe(2);
    (document.querySelector('.sheet .toggle') as HTMLElement).click(); // All of Texts
    expect(reader.holds('texts/orphic-gold-tablets/hipponion')).toBe(true); // a turn in place, not a link
    await reader.turnTo('texts/orphic-gold-tablets/hipponion');
    expect([...document.querySelectorAll('.path > *')].map((n) => n.textContent).join(' ')).toBe('Texts › Orphic Gold Tablets › Hipponion Gold Tablet');
    expect([...document.querySelectorAll('.path button')].map((b) => b.textContent)).toEqual(['Texts']);
    await reader.turnTo('texts/corpus-hermeticum/ii-to-asclepius');
    expect(document.querySelectorAll('.path button').length).toBe(2);
  });

  it('opens a README link to another collection with that list, and sends the arrow keys the way a click goes', async () => {
    document.body.replaceChildren();
    const grimoire = g();
    const found = grimoire.collections('texts').collections;
    const [ch, ogt] = found.slice(0, 2).map((c) => ({ kind: 'group' as const, name: c.title, entries: c.contents.flatMap((x) => x.entries.map((e) => e.entry)) }));
    const picked: string[] = [];
    const reader = new Reader(document.body, grimoire, [ch, ogt], { paper: 'p.png', category: 'Texts', layout: texts, play: () => {} }, {
      back: () => {}, pick: (id) => picked.push(id), path: () => {}, step: (s) => s === ch,
    });
    // Opened from Corpus Hermeticum's book, on a link to a tablet.
    await reader.openDirect(ch, 'texts/orphic-gold-tablets/hipponion');
    expect(document.querySelector('.sheet h2')!.textContent).toBe('Orphic Gold Tablets');
    expect([...document.querySelectorAll('.path button')].map((b) => b.textContent)).toEqual(['Texts']);
    reader.pick('texts/corpus-hermeticum/i-poimandres');
    expect(picked).toEqual(['texts/corpus-hermeticum/i-poimandres']);
  });

  it('adds a level for a link out of the book, so Back returns to the page it left', async () => {
    const nav = new Navigation();
    const log: string[] = [];
    await nav.go('index', async () => {}, async () => { log.push('shelf'); });
    await nav.go('book', async () => {}, async () => { log.push('closed book'); });
    await nav.go('page', async () => {}, async () => { log.push('left Poimandres'); });
    await nav.go('page', async () => {}, async () => { log.push('back to Poimandres'); });
    expect([nav.depth, nav.depthOf('book'), nav.depthOf('page')]).toEqual([4, 1, 2]);
    expect(await nav.back()).toBe('done');
    expect(nav.here).toBe('page');
    // The room behind the page: back to the book, past every page at once.
    expect(await nav.backTo(Math.max(1, nav.depthOf('page')))).toBe(true);
    expect(nav.here).toBe('book');
    expect(log).toEqual(['back to Poimandres', 'left Poimandres']);
  });
});
