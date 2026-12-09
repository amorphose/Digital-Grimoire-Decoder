import 'pixi.js/unsafe-eval';
import { Application } from 'pixi.js';
import type { ThemeDef, SceneObjectDef, IndexDef, CardBoxDef, ShelfDef, ScrollDef, OrbDef, CasesDef, ChestDef, CabinetDef, SkyDef, SkyObjectDef } from './engine/types';
import { SceneView } from './engine/scene';
import { makeTitle, type TitleWriter } from './engine/title';
import { ThemeAudio, DuckTarget, cleanLevels } from './engine/audio';
import { FlightAudio } from './engine/flightsound';
import { LevelSaver, VolumePanel } from './volume';
import { Grimoire, systemSections, type Collection, type IndexSection, type System } from './engine/grimoire';
import { placeOf as placeIn, shelfSections, subcategoryCategories, systemCategories as findSystemCategories } from './engine/place';
import { Navigation } from './engine/navigation';
import { CardBox } from './engine/cardbox';
import { Shelf, type ShelfItem } from './engine/shelf';
import { PopBook } from './engine/popbook';
import { Scroll } from './engine/scroll';
import { buildTable } from './engine/scrolltable';
import { buildGrid, buildRow, rowCount } from './engine/scrollgrid';
import { SideScroll } from './engine/sidescroll';
import { buildJournal } from './engine/reader/journal';
import { Orb } from './engine/orb';
import { Cases } from './engine/cases';
import { BackQueue, Chest } from './engine/chest';
import { Cabinet } from './engine/cabinet';
import { buildReadme } from './engine/reader/readme';
import { buildCollection } from './engine/reader/contents';
import { Reader, type Place } from './engine/reader/frame';
import { categoryStyles, styleOf } from './engine/reader/style';
import { allNotes, matchNotes, signRulers } from './engine/chart/notes';
import { layoutOf } from './engine/layouts';
import { plain } from './engine/layouts/layout';
import { Sky } from './engine/sky';
import { findChart } from './engine/chart/natal';
import { wheelPage } from './engine/chart/pages';
import { FlightSkip, flightPose, homeCam, pushAmount, windowStars, zoomProgress, type Cam } from './engine/flight';
import { bridge } from './bridge';
import { glyphFamilies, registerFonts } from './engine/fonts';
import { cartoucheLinks, type CartoucheLink } from './engine/cartouche';
import { categoryOf } from './engine/reader/links';
import { cleanCursors, Cursors } from './engine/cursor';

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const smooth = (a: number, b: number, k: number) => { const t = Math.min(1, Math.max(0, (k - a) / (b - a))); return t * t * (3 - 2 * t); };

function animate(ms: number, fn: (k: number) => void): Promise<void> {
  return new Promise((res) => {
    const t0 = performance.now();
    const step = (now: number) => {
      const k = Math.min(1, (now - t0) / ms);
      fn(k);
      if (k < 1) requestAnimationFrame(step); else res();
    };
    requestAnimationFrame(step);
  });
}

async function loadFonts(theme: ThemeDef, themeBase: string): Promise<void> {
  await Promise.all(theme.font.files.map(async (f) => {
    const face = new FontFace(theme.font.family, `url(${themeBase}${f.url})`, { weight: String(f.weight) });
    document.fonts.add(await face.load());
  }));
  const root = document.documentElement.style;
  root.setProperty('--font', `'${theme.font.family}', serif`);
  // The book face for reading. Each file covers part of the alphabet (Latin, Greek, ...) and is
  // only read from disk when a page uses a letter in it.
  if (theme.bodyFont) {
    for (const f of theme.bodyFont.files) {
      document.fonts.add(new FontFace(theme.bodyFont.family, `url(${themeBase}${f.url})`, {
        weight: String(f.weight), style: f.style ?? 'normal', ...(f.unicodeRange ? { unicodeRange: f.unicodeRange } : {}),
      }));
    }
    root.setProperty('--body-font', `'${theme.bodyFont.family}', Georgia, serif`);
  }
  // Shared families, such as the astrology glyphs: there from the start, so a page opened by a
  // link from any category has them, not only once the scene that draws with them has loaded.
  registerFonts(theme.fonts ?? [], themeBase);
  // Symbols on a page (a sign's ♌ by its title) come from those families first; each covers
  // only its own symbols, so every other letter falls through to the heading face. A family
  // for whole pages (a journal's hand) says `glyphFallback: false` and is left out.
  const shared = glyphFamilies(theme.fonts ?? []);
  root.setProperty('--glyph-font', [...shared, `'${theme.font.family}'`, 'serif'].join(', '));
  if (theme.reader) {
    const r = theme.reader;
    root.setProperty('--ink', r.ink);
    root.setProperty('--ink-soft', r.soft);
    root.setProperty('--gold', r.gold);
    root.setProperty('--link', r.link);
    root.setProperty('--rule', r.rule);
    // A full address: a relative one in a custom property would resolve against the stylesheet.
    root.setProperty('--page-paper', `url("${new URL(themeBase + r.paper, location.href).href}")`);
    root.setProperty('--page-slice', r.paperSlice.join(' '));
  }
  root.setProperty('--accent', theme.colors.accent);
  root.setProperty('--text', theme.colors.text);
}

/** An index object, loaded the first time its object is clicked. */
type OpenIndex =
  | { kind: 'cardBox'; box: CardBox; reader: Reader }
  | { kind: 'shelf'; def: ShelfDef; shelf: Shelf; book: PopBook; reader: Reader; sections: Map<string, IndexSection>; loose: IndexSection }
  | { kind: 'scroll'; def: ScrollDef; scroll: Scroll; reader: Reader }
  | { kind: 'orb'; def: OrbDef; base: string; orb: Orb; systems: System[]; made: Map<string, Promise<OpenSystem>> }
  | { kind: 'cases'; def: CasesDef; cases: Cases; reader: Reader | null }
  | { kind: 'chest'; def: ChestDef; chest: Chest; reader: Reader | null; section: IndexSection }
  | { kind: 'cabinet'; def: CabinetDef; cabinet: Cabinet; reader: Reader | null }
  | { kind: 'sky'; def: SkyDef; sky: Sky };

/** One system of an orb, made the first time its point is chosen and kept: its scroll or its book, and its reader. */
type OpenSystem =
  | { kind: 'scroll'; system: System; scroll: Scroll; reader: Reader; sections: IndexSection[] }
  | { kind: 'book'; system: System; book: PopBook; reader: Reader; sections: IndexSection[] };

async function start(): Promise<void> {
  const api = bridge();
  const data = await api.get();
  if (!data) throw new Error('No grimoire is open.');
  const grimoire = new Grimoire(data);
  const themeBase = `./themes/${grimoire.theme}/`;

  const theme: ThemeDef = await (await fetch(themeBase + 'theme.json')).json();
  await loadFonts(theme, themeBase);
  // The theme's cursors: the room's set from the start; a sky wears its own from the window on.
  const cursorsDef = cleanCursors(theme.cursors);
  if (cursorsDef.problem) console.warn(`[cursors] the theme's cursors are left out: ${cursorsDef.problem}.`);
  // Absolute: a url() in a custom property is read against the stylesheet that uses it, not the page.
  const cursors = new Cursors(document, cursorsDef.def, new URL(themeBase, location.href).href);

  const app = new Application();
  await app.init({ resizeTo: window, background: '#000000', antialias: true, autoDensity: true, resolution: Math.min(window.devicePixelRatio || 1, 2) });
  document.getElementById('stage')!.appendChild(app.canvas);

  const audio = new ThemeAudio(theme, themeBase);
  // The listener's own levels, kept between sessions in the app's settings (checked on the way in).
  audio.setLevels(cleanLevels(await api.audioLevels().catch(() => null)));
  const flightAudio = new FlightAudio(audio);
  const fade = document.getElementById('fade')!;
  const card = document.getElementById('card')!;
  const cardTitle = card.querySelector('.card-title')!;
  const cardBack = card.querySelector('.card-back') as HTMLButtonElement;
  const indexBack = document.getElementById('index-back') as HTMLButtonElement;
  const labelsEl = document.getElementById('labels')!;
  const readerHost = document.getElementById('reader-host')!;
  const bookHost = document.getElementById('book-host')!;
  const scrollHost = document.getElementById('scroll-host')!;
  const skyHost = document.getElementById('sky-host')!;
  const nav = new Navigation();
  const indexes = new Map<string, Promise<OpenIndex>>();
  const indexFiles = new Map<string, Promise<(Partial<IndexDef> & { kind?: string }) | null>>();
  const ZOOM = 2.4;
  let activeBox: CardBox | null = null; // the index on screen, for the arrow keys
  let activeShelf: Shelf | null = null;
  let activeBook: PopBook | null = null;
  let activeScroll: Scroll | null = null;
  let activeOrb: Orb | null = null;
  let activeCases: Cases | null = null;
  let activeChest: Chest | null = null;
  let activeCabinet: Cabinet | null = null;
  let activeSky: Sky | null = null; // the sky shown and taking input: Esc and Back close its tablet or card first
  let activeSide: SideScroll | null = null; // the side scroll open over the sky, for the arrow keys
  // A flight out of the window or back: a click or Esc while it runs jumps it to its end.
  const flightSkip = new FlightSkip();
  // In the sky, the music drops as it does in the other categories only while something is open
  // over it (a tablet, a card, the reader, a README, the side scroll or the journal), and comes
  // back once the last of them closes. One level, however many are open.
  const skyDuck = new DuckTarget((level) => audio.duckMusic(level, 1400));
  app.ticker.add(() => {
    if (activeSky) skyDuck.set(activeSky.overlays.active || nav.depth > 1 ? 0.6 : 1);
  });
  // A Back pressed while the chest or a cabinet drawer opens or closes waits for that move, then runs.
  const chestBack = new BackQueue(() => nav.busy, () => { void back(); });
  const runQueued = () => chestBack.flush();
  /** The book in use (the arrow keys turn it), the only one that takes input; null for none. */
  const useBook = (book: PopBook | null) => {
    if (activeBook && activeBook !== book) activeBook.interactive = false;
    activeBook = book;
    if (book) book.interactive = true;
  };

  // The grimoire's title, written in light over home: once on the first arrival, and again each
  // time the pointer comes onto the book (never while a run is going). Worked out while home
  // fades up; a theme without one, a title its hand can't write, or any failure leaves it out.
  let title: TitleWriter | null = null;
  let titleArrival = true; // the first arrival's run is still owed (until home is left or it plays)
  let closing = false;
  const scene = await SceneView.load(app, theme, themeBase, theme.startScene, audio, {
    onAction(obj) { act(obj).catch((err) => console.error('[grimoire]', err)); },
    onBookEnter() { if (scene.interactive) title?.play(); },
  }, labelsEl);
  app.stage.addChild(scene.root);
  const titleReady = makeTitle(scene.titleDef ?? undefined, data.manifest.title, themeBase, audio).then((made) => {
    // Too late: the window is closing. What was made goes at once and never plays.
    if (closing) { made?.writer.destroy(); return null; }
    if (made) {
      scene.titleLayer.addChild(made.writer.view);
      title = made.writer;
    }
    return title;
  });
  app.ticker.add((tk) => title?.update(tk.elapsedMS / 1000)); // real time: the title caps its own motes' step
  window.addEventListener('pagehide', () => { closing = true; title?.destroy(); title = null; });

  // The categories whose theme index is an orb: only their pages are listed by system when a
  // link from elsewhere opens one. Read once, from each index.json, before anything can open.
  const systemCategories = await findSystemCategories(scene.objectDefs, indexKind);
  // How each category's reader looks and lists, from its index.json: read once, so a link into
  // a category brings its look before its own index has ever opened.
  const styles = await categoryStyles(scene.objectDefs, (id) => readIndex(id), theme, themeBase, location.href);
  // The categories whose folders are read apart (Astrology's index says so), with the names
  // its cartouche gives them: a link from anywhere into one of their pages lists that folder.
  const subcategories = await subcategoryCategories(scene.objectDefs, async (id) => {
    const d = (await readIndex(id)) as Partial<SkyDef> | null;
    if (!d) return null;
    const labels: Record<string, string> = {};
    for (const l of Array.isArray(d.cartouche?.links?.list) ? d.cartouche!.links.list : []) {
      if (l && typeof l.category === 'string' && typeof l.label === 'string') labels[l.category] = l.label;
    }
    return { subcategories: d.subcategories, labels };
  });

  /** Pushes the camera in on an object (k = 0..1 drives anything else alongside). */
  const pushIn = (obj: SceneObjectDef, ms: number, also: (k: number) => void) => {
    const [fx, fy] = scene.objectFocus(obj.id);
    return animate(ms, (k) => { scene.setCamera(ease(k), fx, fy, ZOOM); also(k); });
  };
  const pullOut = (obj: SceneObjectDef, ms: number, also: (k: number) => void) => {
    const [fx, fy] = scene.objectFocus(obj.id);
    return animate(ms, (k) => { scene.setCamera(ease(1 - k), fx, fy, ZOOM); also(k); });
  };
  const leaveHome = () => {
    scene.interactive = false;
    scene.clearHover();
    // The title fades as home is left, and the first arrival's run is no longer owed.
    titleArrival = false;
    title?.stop(300);
  };

  /** A short line at the foot of the screen, for a few seconds. */
  const notice = document.createElement('div');
  notice.className = 'notice';
  labelsEl.appendChild(notice);
  let noticeTimer = 0;
  const showNotice = (text: string) => {
    notice.textContent = text;
    notice.classList.add('on');
    clearTimeout(noticeTimer);
    noticeTimer = window.setTimeout(() => notice.classList.remove('on'), 4000);
  };

  function loadIndex(obj: SceneObjectDef, id: string): Promise<OpenIndex> {
    if (!indexes.has(id)) {
      indexes.set(id, (async () => {
        const base = `${themeBase}indexes/${id}/`;
        const def: IndexDef = await (await fetch(base + 'index.json')).json();
        if (def.kind === 'cardBox') return loadCardBox(obj, def, base);
        if (def.kind === 'shelf') return loadShelf(obj, def, base);
        if (def.kind === 'scroll') return loadScroll(obj, def, base);
        if (def.kind === 'orb') return loadOrb(obj, def, base);
        if (def.kind === 'cases') return loadCases(obj, def, base);
        if (def.kind === 'chest') return loadChest(obj, def, base);
        if (def.kind === 'cabinet') return loadCabinet(obj, def, base);
        if (def.kind === 'sky') return loadSky(obj, def, base);
        throw new Error(`Unknown index kind: ${String((def as { kind: unknown }).kind)}`);
      })());
    }
    return indexes.get(id)!;
  }

  /**
   * Where an entry lives, for a link from another category's page (engine/place.ts). Only a
   * category whose theme index is an orb lists its pages by system.
   */
  const placeOf = (id: string): Place | null => placeIn(grimoire, id, {
    label: (category) => scene.labelOf(category),
    hasSystems: (category) => systemCategories.has(category),
    style: (category) => styles.get(category),
    hasSubcategories: (category) => subcategories.has(category),
    folderLabel: (folder) => subcategories.get(categoryOf(folder))?.get(folder) ?? null,
  });

  async function loadCardBox(obj: SceneObjectDef, def: CardBoxDef, base: string): Promise<OpenIndex> {
    const sections = grimoire.sections(obj.category, def.fallbackLabel);
    const reader = new Reader(readerHost, grimoire, sections, {
      paper: base + def.paper,
      category: obj.label,
      layout: layoutOf(obj.category) ?? plain,
      style: styles.get(obj.category),
      play: () => audio.play(def.sounds.turn ?? def.sounds.hover, 0),
      place: placeOf,
    }, {
      back: () => { void back(); },
      pick: (id) => { void openEntry(reader, id); },
      path: (to) => { void nav.backTo(to === 'index' ? 1 : 2); },
    });
    const box = await CardBox.load(app, def, base, theme, audio, sections, {
      onPick(section) {
        void nav.go('list', async () => {
          box.interactive = false;
          box.clearHover();
          indexBack.classList.remove('on');
          await reader.openList(section);
        }, async () => {
          await reader.closeList();
          box.interactive = true;
          indexBack.classList.add('on');
        });
      },
    }, labelsEl);
    app.stage.addChild(box.root);
    return { kind: 'cardBox', box, reader };
  }

  /**
   * The scroll and its reader. A rite opens straight from the scroll, with the whole category
   * in the side list; Back returns to the scroll, still read as far down as it was.
   */
  async function loadScroll(obj: SceneObjectDef, def: ScrollDef, base: string): Promise<OpenIndex> {
    const sections = grimoire.sections(obj.category, def.fallbackLabel);
    // The scroll first: if its art fails to load, nothing has been put on the page yet.
    const scroll = await Scroll.load(scrollHost, def, base, buildTable(document, sections, def.columns, {
      pick(id) {
        if (nav.here !== 'index' || nav.busy || !scroll.interactive) return;
        audio.play(def.sounds.click ?? 'click', 0);
        const section = sections.find((s) => s.entries.some((e) => e.id === id)) ?? sections[0];
        void nav.go('page', async () => {
          activeScroll = null;
          scroll.interactive = false;
          indexBack.classList.remove('on');
          void animate(400, (k) => scroll.setDim(k));
          openReader = reader;
          await reader.openDirect(section, id, true);
        }, async () => {
          await reader.closeDirect();
          openReader = null;
          await animate(350, (k) => scroll.setDim(1 - k));
          scroll.interactive = true;
          activeScroll = scroll;
          indexBack.classList.add('on');
        });
      },
    }));
    const reader = new Reader(readerHost, grimoire, sections, {
      paper: base + def.paper,
      category: obj.label,
      layout: layoutOf(obj.category) ?? plain,
      style: styles.get(obj.category),
      play: () => audio.play(def.sounds.turn ?? 'page', 0),
      place: placeOf,
    }, {
      back: () => { void back(); },
      pick: (id) => { void openEntry(reader, id); },
      // The path's first step is the scroll; a group is not a level of its own here.
      path: () => { void nav.backTo(nav.depthOf('index') + 1); },
      room: () => { void nav.backTo(nav.depthOf('index') + 1); },
      step: () => false,
    });
    return { kind: 'scroll', def, scroll, reader };
  }

  /**
   * The scroll cases and their reader. A spell opens straight from its case, with the whole
   * category in the side list; Back returns to the cases as they were. A category with no pages
   * shows its empty label instead, and has no reader.
   */
  async function loadCases(obj: SceneObjectDef, def: CasesDef, base: string): Promise<OpenIndex> {
    const sections = grimoire.sections(obj.category, def.fallbackLabel);
    const items = sections.flatMap((s) => s.entries).map((e) => ({ id: e.id, title: e.title }));
    // The cases first: if their art fails to load, nothing has been put on the page yet.
    const cases = await Cases.load(scrollHost, def, base, items, {
      hover() { audio.play(def.sounds.hover ?? 'hover', 0); },
      pick(id) {
        if (nav.here !== 'index' || nav.busy || !cases.interactive || !reader) return;
        const open = reader;
        audio.play(def.sounds.click ?? 'page', 0);
        const section = sections.find((s) => s.entries.some((e) => e.id === id)) ?? sections[0];
        void nav.go('page', async () => {
          activeCases = null;
          cases.interactive = false;
          indexBack.classList.remove('on');
          void animate(400, (k) => cases.setDim(k));
          openReader = open;
          await open.openDirect(section, id, true);
        }, async () => {
          await open.closeDirect();
          openReader = null;
          await animate(350, (k) => cases.setDim(1 - k));
          cases.interactive = true;
          activeCases = cases;
          indexBack.classList.add('on');
        });
      },
    });
    const reader = items.length ? new Reader(readerHost, grimoire, sections, {
      paper: base + def.paper,
      category: obj.label,
      layout: layoutOf(obj.category) ?? plain,
      style: styles.get(obj.category),
      play: () => audio.play(def.sounds.turn ?? 'page', 0),
      place: placeOf,
    }, {
      back: () => { void back(); },
      pick: (id) => { void openEntry(reader!, id); },
      // The path's first step is the cases.
      path: () => { void nav.backTo(nav.depthOf('index') + 1); },
      room: () => { void nav.backTo(nav.depthOf('index') + 1); },
      step: () => false,
    }) : null;
    return { kind: 'cases', def, cases, reader };
  }

  /**
   * The chest and its reader. Clicked, the chest opens and its category's list rises from it;
   * a page opens beside the list, as in a card box. Back from the list sinks it and closes the
   * chest. A category with no pages shows its empty label instead, and has no reader.
   */
  async function loadChest(obj: SceneObjectDef, def: ChestDef, base: string): Promise<OpenIndex> {
    const sections = grimoire.sections(obj.category, def.fallbackLabel);
    const count = sections.reduce((n, s) => n + s.entries.length, 0);
    const section = sections[0] ?? { kind: 'ungrouped', name: def.fallbackLabel, entries: [] };
    const reader = count ? new Reader(readerHost, grimoire, sections, {
      paper: base + def.paper,
      category: obj.label,
      layout: layoutOf(obj.category) ?? plain,
      style: styles.get(obj.category),
      play: () => audio.play(def.sounds.turn ?? 'page', 0),
      place: placeOf,
    }, {
      back: () => { void back(); },
      pick: (id) => { void openEntry(reader!, id); },
      path: (to) => { void nav.backTo(to === 'index' ? nav.depthOf('index') + 1 : nav.depthOf('list') + 1).then(runQueued); },
      // The room around the reader closes it back to the chest, one step at a time (page,
      // then list and chest); while the chest moves, it waits like Back.
      room: () => { if (nav.busy) { chestBack.press(); return; } void nav.backTo(nav.depthOf('index') + 1).then(runQueued); },
      // The path's first step is the open chest; its one section is not a level of its own.
      step: () => false,
    }) : null;
    const chest: Chest = await Chest.load(app, def, base, theme, audio, count, {
      onPick() {
        if (nav.here !== 'index' || nav.busy || !reader) return;
        const open = reader;
        audio.play(def.sounds.click ?? 'click', 0);
        void nav.go('list', async () => {
          await chestBack.during(async () => {
            activeChest = null;
            indexBack.classList.remove('on');
            await chest.open();
            await open.openList(section);
          });
        }, async () => {
          await chestBack.during(async () => {
            await open.closeList();
            await chest.close();
            activeChest = chest;
            indexBack.classList.add('on');
          });
        }).then(runQueued);
      },
      // The room around the chest goes back as Back does: home from a waiting chest (empty or
      // not), and while the chest opens or closes it waits for the move (back() queues it).
      onRoom() {
        if (nav.busy || nav.here === 'index') void back();
      },
    }, labelsEl);
    app.stage.addChild(chest.root);
    return { kind: 'chest', def, chest, reader, section };
  }

  /**
   * The cabinet and its reader. A drawer clicked pulls out and its section's list rises from
   * it; a page opens beside the list, as in a card box. Back from the list sinks it into the
   * drawer it came from (whatever the list shows by then) and the drawer slides shut. A
   * category with no pages shows the empty label instead, and has no reader.
   */
  async function loadCabinet(obj: SceneObjectDef, def: CabinetDef, base: string): Promise<OpenIndex> {
    const sections = grimoire.sections(obj.category, def.fallbackLabel);
    const count = sections.reduce((n, s) => n + s.entries.length, 0);
    const reader = count ? new Reader(readerHost, grimoire, sections, {
      paper: base + def.paper,
      category: obj.label,
      layout: layoutOf(obj.category) ?? plain,
      style: styles.get(obj.category),
      play: () => audio.play(def.sounds.turn ?? 'page', 0),
      place: placeOf,
    }, {
      back: () => { void back(); },
      pick: (id) => { void openEntry(reader!, id); },
      path: (to) => { void nav.backTo(to === 'index' ? nav.depthOf('index') + 1 : nav.depthOf('list') + 1).then(runQueued); },
      // The room around the reader closes it back to the cabinet, one step at a time (page,
      // then list and drawer); while a drawer moves, it waits like Back.
      room: () => { if (nav.busy) { chestBack.press(); return; } void nav.backTo(nav.depthOf('index') + 1).then(runQueued); },
    }) : null;
    const cabinet: Cabinet = await Cabinet.load(app, def, base, theme, audio, sections, {
      onPick(section, drawer) {
        if (nav.here !== 'index' || nav.busy || !reader) return;
        const open = reader;
        audio.play(def.sounds.click ?? 'click', 0);
        void nav.go('list', async () => {
          await chestBack.during(async () => {
            activeCabinet = null;
            indexBack.classList.remove('on');
            await cabinet.open(drawer);
            open.riseFrom(cabinet.drawerPoint(drawer));
            await open.openList(section);
          });
        }, async () => {
          await chestBack.during(async () => {
            // Into the drawer it came out of, whichever section the list shows now.
            const from = cabinet.motion.openDrawer;
            open.riseFrom(from !== null ? cabinet.drawerPoint(from) : null);
            await open.closeList();
            open.riseFrom(null);
            await cabinet.close();
            activeCabinet = cabinet;
            indexBack.classList.add('on');
          });
        }).then(runQueued);
      },
      // The room around the cabinet goes back as Back does: home from a waiting cabinet.
      onRoom() {
        if (nav.busy || nav.here === 'index') void back();
      },
    }, labelsEl);
    app.stage.addChild(cabinet.root);
    return { kind: 'cabinet', def, cabinet, reader };
  }

  /** The bookshelf, its grimoire and its reader. The reader's list shows one collection at a time. */
  async function loadShelf(obj: SceneObjectDef, def: ShelfDef, base: string): Promise<OpenIndex> {
    const found = grimoire.collections(obj.category);
    const { sections, loose, all } = shelfSections(found, obj.label);
    const reader = new Reader(readerHost, grimoire, all, {
      paper: base + def.paper,
      category: obj.label,
      layout: layoutOf(obj.category) ?? plain,
      style: styles.get(obj.category),
      play: () => audio.play(def.sounds.turn ?? 'page', 0),
      place: placeOf,
    }, {
      back: () => { void back(); },
      pick: (id) => { void openEntry(reader, id); },
      // The path's first step is the shelf; its second the open book.
      path: (to) => { void nav.backTo(to === 'index' ? nav.depthOf('index') + 1 : nav.depthOf('book') + 1); },
      // The room around the reader: back to where the first page was opened from.
      room: () => { void nav.backTo(Math.max(1, nav.depthOf('page'))); },
      // Only the open book's collection is a level beneath the reader.
      step: (section) => !!bookFor && sections.get(bookFor.id) === section,
    });
    const book = await PopBook.load(app, def.book, base, bookHost, {
      turn: (dir) => { void nav.replace('book', async () => { await book.turnPage(dir); }); },
      turned: () => audio.play(def.sounds.turn ?? 'page', 0),
    });
    const shelf = await Shelf.load(app, def, base, theme, audio, found, {
      onPick(item) { void openShelfItem(item); },
    }, labelsEl);
    app.stage.addChild(shelf.root, book.root);
    const opened: OpenIndex = { kind: 'shelf', def, shelf, book, reader, sections, loose };
    behind.set(reader, bookFollows);
    let bookFor: Collection | null = null; // the collection the open book holds

    /**
     * The open book behind the page follows it: it fades away while the page is from outside
     * its collection, and comes back with a page from inside it, however the page was reached
     * (a link, the list, the arrows, or Back).
     */
    async function bookFollows(id: string): Promise<void> {
      if (!bookFor || nav.depthOf('book') < 0) return;
      const from = book.awayNow, to = sections.get(bookFor.id)?.entries.some((e) => e.id === id) ? 0 : 1;
      if (from !== to) await animate(350, (k) => book.setAway(from + (to - from) * k));
    }

    async function openShelfItem(item: ShelfItem): Promise<void> {
      if (item.kind === 'standalone') {
        // A text on its own skips the book: its page comes straight up over the shelf.
        await nav.go('page', async () => {
          shelf.interactive = false;
          shelf.clearHover();
          indexBack.classList.remove('on');
          void animate(500, (k) => shelf.setSoften(smooth(0, 1, k)));
          openReader = reader;
          await reader.openDirect(loose, item.entry.id);
        }, async () => {
          await reader.closeDirect();
          openReader = null;
          await animate(400, (k) => shelf.setSoften(1 - k));
          shelf.interactive = true;
          indexBack.classList.add('on');
        });
        return;
      }
      await openCollection(item.collection);
    }

    async function openCollection(c: Collection): Promise<void> {
      await nav.go('book', async () => {
        shelf.interactive = false;
        shelf.clearHover();
        indexBack.classList.remove('on');
        bookFor = c;
        await book.fill(buildCollection(bookContext(c), c));
        audio.play(def.sounds.open ?? 'box', 0);
        await Promise.all([animate(700, (k) => shelf.setSoften(smooth(0, 1, k))), book.slide(900, true)]);
        await animate(600, () => {}); // a moment to see the cover before it opens
        audio.play(def.sounds.turn ?? 'page', 0);
        await book.open(1700);
        useBook(book);
        indexBack.classList.add('on');
      }, async () => {
        useBook(null);
        bookFor = null;
        indexBack.classList.remove('on');
        audio.play(def.sounds.close ?? 'back', 0);
        await book.close(800);
        await Promise.all([book.slide(600, false), animate(600, (k) => shelf.setSoften(1 - k))]);
        shelf.interactive = true;
        indexBack.classList.add('on');
      });
    }

    /** What the book's pages can do: open a text in the reader, show a picture large. */
    function bookContext(c: Collection) {
      return {
        doc: document,
        canOpen: (id: string) => !!grimoire.entry(id) && !!layoutOf(id),
        open: (id: string) => { void openFromBook(c, id); },
        scrollTo: () => {},
        imageUrl: (src: string) => grimoire.imageUrl(src),
        zoom: (src: string, alt: string, caption: unknown) => showZoom(src, alt, caption),
      };
    }

    async function openFromBook(c: Collection, id: string): Promise<void> {
      if (nav.here !== 'book') return;
      // The list opens on the book's collection; a page from elsewhere (a link in the README)
      // brings its own list, and the book fades behind it.
      await nav.go('page', async () => {
        useBook(null);
        indexBack.classList.remove('on');
        void animate(400, (k) => book.setDim(k));
        openReader = reader;
        await Promise.all([reader.openDirect(sections.get(c.id) ?? loose, id), bookFollows(id)]);
      }, async () => {
        await reader.closeDirect();
        openReader = null;
        book.setAway(0);
        await animate(350, (k) => book.setDim(1 - k));
        useBook(book);
        indexBack.classList.add('on');
      });
    }

    return opened;
  }

  /**
   * The orb and its systems. Nothing about any system is known here: they come from the
   * category's README (Grimoire.systems), and each opens on the scroll or in the book by its
   * own README's shape. A system's scroll or book and its reader are made the first time its
   * point is chosen, and kept.
   */
  async function loadOrb(obj: SceneObjectDef, def: OrbDef, base: string): Promise<OpenIndex> {
    const systems = grimoire.systems(obj.category);
    const made = new Map<string, Promise<OpenSystem>>();
    let opened: Extract<OpenIndex, { kind: 'orb' }> | null = null;
    const orb = await Orb.load(app, def, base, audio, systems.map((s) => s.title), {
      onPick(i) { if (opened) openSystem(opened, i).catch((err) => console.error('[grimoire]', err)); },
    }, labelsEl);
    app.stage.addChild(orb.root);
    opened = { kind: 'orb', def, base, orb, systems, made };
    return opened;
  }

  /** A system's scroll or book and its reader, made once. A failure is forgotten, so the next choice tries again. */
  function systemOf(o: Extract<OpenIndex, { kind: 'orb' }>, system: System): Promise<OpenSystem> {
    if (!o.made.has(system.id)) {
      const making = makeSystem(o, system);
      making.catch(() => o.made.delete(system.id));
      o.made.set(system.id, making);
    }
    return o.made.get(system.id)!;
  }

  async function makeSystem(o: Extract<OpenIndex, { kind: 'orb' }>, system: System): Promise<OpenSystem> {
    const { def, base } = o;
    const sections = systemSections(system);
    const sectionFor = (id: string) => sections.find((s) => s.entries.some((e) => e.id === id)) ?? sections[0];
    const reader = new Reader(readerHost, grimoire, sections, {
      paper: base + def.paper,
      category: system.title,
      layout: layoutOf(system.id) ?? plain,
      play: () => audio.play(def.sounds.turn ?? 'page', 0),
      place: placeOf,
    }, {
      back: () => { void back(); },
      pick: (id) => { void openEntry(reader, id); },
      // The path's first step is the system's scroll or book, one level above the orb.
      path: () => { void nav.backTo(nav.depthOf('index') + 2); },
      room: () => { void nav.backTo(nav.depthOf('index') + 2); },
      step: () => false,
    });
    const ctx = {
      doc: document,
      canOpen: (id: string) => !!grimoire.entry(id) && !!layoutOf(id),
      open: (id: string) => { void openFromSystem(id); },
      scrollTo: () => {},
      imageUrl: (src: string) => grimoire.imageUrl(src),
      zoom: (src: string, alt: string, caption: unknown) => showZoom(src, alt, caption),
    };

    /** A page opened from the system's scroll or book: it comes up over it, which dims; Back returns to it as it was. */
    async function openFromSystem(id: string): Promise<void> {
      const level = system.shape;
      if (nav.here !== level || nav.busy) return;
      const made = await systemOf(o, system);
      if (made.kind === 'scroll' && !made.scroll.interactive) return;
      if (made.kind === 'book' && activeBook !== made.book) return;
      audio.play(def.sounds.click ?? 'click', 0);
      const dim = (k: number) => (made.kind === 'scroll' ? made.scroll.setDim(k) : made.book.setDim(k));
      await nav.go('page', async () => {
        if (made.kind === 'scroll') { activeScroll = null; made.scroll.interactive = false; } else useBook(null);
        indexBack.classList.remove('on');
        void animate(400, (k) => dim(k));
        openReader = reader;
        await reader.openDirect(sectionFor(id), id, sections.length > 1);
      }, async () => {
        await reader.closeDirect();
        openReader = null;
        await animate(350, (k) => dim(1 - k));
        if (made.kind === 'scroll') { made.scroll.interactive = true; activeScroll = made.scroll; } else useBook(made.book);
        indexBack.classList.add('on');
      });
    }

    if (system.shape === 'scroll' && system.readme) {
      const scroll = await Scroll.load(scrollHost, def.scroll, base, buildGrid(ctx, system.readme, { pick: (id) => { void openFromSystem(id); } }));
      return { kind: 'scroll', system, scroll, reader, sections };
    }
    const book: PopBook = await PopBook.load(app, def.book, base, bookHost, {
      turn: (dir) => { void nav.replace('book', async () => { await book.turnPage(dir); }); },
      turned: () => audio.play(def.sounds.turn ?? 'page', 0),
    });
    app.stage.addChild(book.root);
    await book.fill(buildReadme(ctx, system));
    return { kind: 'book', system, book, reader, sections };
  }

  /**
   * A point chosen: the orb stops taking input and softens, and the system's scroll rises and
   * unrolls, or its book rises closed and opens. Back rolls the scroll up or closes the book,
   * and the orb takes input again only once it has gone.
   */
  async function openSystem(o: Extract<OpenIndex, { kind: 'orb' }>, i: number): Promise<void> {
    const system = o.systems[i];
    if (!system || nav.here !== 'index' || nav.busy || !o.orb.interactive) return;
    const { def, orb } = o;
    let made: OpenSystem | null = null;
    await nav.go(system.shape, async () => {
      orb.interactive = false;
      activeOrb = null;
      indexBack.classList.remove('on');
      try {
        made = await systemOf(o, system);
      } catch (err) {
        showNotice(`${system.title} could not be opened.`);
        orb.interactive = true;
        orb.resume();
        activeOrb = orb;
        indexBack.classList.add('on');
        throw err;
      }
      if (made.kind === 'scroll') {
        const { scroll } = made;
        scroll.setOpen(0);
        scroll.setShown(0);
        scroll.setDim(0);
        scroll.toTop();
        scroll.layout();
        audio.play(def.sounds.open ?? 'box', 0);
        await animate(900, (k) => { scroll.setRise(ease(k)); orb.setSoften(smooth(0, 1, k)); });
        await animate(350, () => {}); // a moment to see it rolled before it opens
        audio.play(def.sounds.turn ?? 'page', 0);
        await animate(1300, (k) => scroll.setOpen(k));
        await animate(300, (k) => scroll.setShown(k));
        scroll.interactive = true;
        activeScroll = scroll;
      } else {
        const { book } = made;
        book.setDim(0);
        book.setAway(0);
        audio.play(def.sounds.open ?? 'box', 0);
        await Promise.all([animate(700, (k) => orb.setSoften(smooth(0, 1, k))), book.slide(900, true)]);
        await animate(600, () => {}); // a moment to see the cover before it opens
        audio.play(def.sounds.turn ?? 'page', 0);
        await book.open(1700);
        useBook(book);
      }
      indexBack.classList.add('on');
    }, async () => {
      const m = made!;
      indexBack.classList.remove('on');
      audio.play(def.sounds.close ?? 'back', 0);
      if (m.kind === 'scroll') {
        const { scroll } = m;
        activeScroll = null;
        scroll.interactive = false;
        await animate(200, (k) => scroll.setShown(1 - k));
        await animate(900, (k) => scroll.setOpen(1 - k));
        await animate(550, (k) => { scroll.setRise(ease(1 - k)); orb.setSoften(1 - smooth(0, 1, k)); });
        scroll.toTop();
      } else {
        const { book } = m;
        useBook(null);
        await book.close(800);
        await Promise.all([book.slide(600, false), animate(600, (k) => orb.setSoften(1 - k))]);
      }
      orb.setSoften(0);
      orb.interactive = true;
      orb.resume(); // the point just closed stays chosen, for the keys
      activeOrb = orb;
      indexBack.classList.add('on');
    });
  }

  /** A picture from the book's pages, shown large; any click or Esc closes it. */
  const zoomEl = document.createElement('div');
  zoomEl.className = 'zoom';
  zoomEl.hidden = true;
  zoomEl.style.pointerEvents = 'auto';
  document.body.appendChild(zoomEl);
  const closeBookZoom = () => { zoomEl.classList.remove('on'); zoomEl.hidden = true; zoomEl.replaceChildren(); };
  zoomEl.addEventListener('click', closeBookZoom);
  function showZoom(src: string, alt: string, caption: unknown): void {
    const img = document.createElement('img');
    img.alt = alt;
    img.src = grimoire.imageUrl(src);
    zoomEl.replaceChildren(img);
    if (typeof caption === 'string' && caption) {
      const p = document.createElement('p');
      p.textContent = caption.replace(/[*_]/g, '');
      zoomEl.appendChild(p);
    }
    zoomEl.hidden = false;
    requestAnimationFrame(() => zoomEl.classList.add('on'));
  }

  /**
   * Opens an entry: from the list it opens the page, one level deeper; from a page it turns
   * that page, so Esc still goes straight back to the list.
   */
  let openReader: Reader | null = null;
  /** What sits behind each reader and follows its page (the shelf's open book), if anything. */
  const behind = new Map<Reader, (id: string) => Promise<void>>();
  /**
   * The one way the page on show changes, once a reader is open: a click in the list, a link
   * on the page and the arrow keys all come here (through the reader's `pick`), and Back
   * undoes what this did. Whatever sits behind the reader follows the page each way.
   */
  async function openEntry(reader: Reader, id: string): Promise<void> {
    const follow = (to: string | null) => (to ? behind.get(reader)?.(to) : undefined);
    if (nav.here === 'list') {
      await nav.go('page', async () => { openReader = reader; await reader.openPage(id); }, async () => { await reader.closePage(); openReader = null; });
    } else if (nav.here === 'page' && id !== reader.open) {
      // Within the list's own entries the page turns in place, so Back still leads out of the
      // reader; a link anywhere else is a step of its own, with the list and path of where it
      // leads, and Back returns to this page as it was: its list, its path, its place on it.
      // Whatever sits behind the reader (the open book) follows the page each way.
      if (reader.holds(id)) await nav.replace('page', async () => { await Promise.all([reader.turnTo(id), follow(id)]); });
      else {
        const from = reader.view;
        await nav.go('page',
          async () => { await Promise.all([reader.turnTo(id), follow(id)]); },
          async () => { await Promise.all([reader.restore(from), follow(from.id)]); });
      }
    }
  }

  /**
   * The sky and its chart. The chart is the one the theme names, checked before anything is
   * drawn: a missing or unsound chart gives the empty wheel, and the reason goes to the log.
   */
  async function loadSky(obj: SceneObjectDef, def: SkyDef, base: string): Promise<OpenIndex> {
    const found = findChart(grimoire.categoryData(def.chart.source.category), def.chart.source);
    if (!found.chart) console.info(`[sky] no natal chart drawn: ${found.reason}.`);
    else if (found.dropped.length) console.info(`[sky] left off the chart: ${found.dropped.join('; ')}.`);
    // The notes the tablets and the body cards show, matched to the chart's points once.
    const data = grimoire.categoryData(def.chart.source.category);
    const notes = found.chart ? matchNotes(found.chart, allNotes(data), signRulers(data), def.chart.signs.map((s) => s.name)) : null;
    if (notes?.log.length) console.info(`[sky] notes left out or unchecked:\n  ${notes.log.join('\n  ')}`);
    const look = (name: string) => (theme.looks?.[name] ? styleOf({ look: name }, theme, themeBase, location.href) : null);
    // The cartouche's links: the theme's, then any other folder with pages that nothing else in
    // the sky claims (its objects, the chart's own folder); only folders whose pages can open.
    let links: CartoucheLink[] = [];
    if (def.cartouche) {
      const claimed = new Set<string>([...def.objects.map((o) => o.category), def.chart.source.folder]);
      const canOpen = (folder: string) => { const first = grimoire.entries(folder)[0]; return !!first && !!layoutOf(first.id); };
      const found2 = cartoucheLinks(def.cartouche.links.list, obj.category, grimoire.subcategories(obj.category), claimed, canOpen, def.cartouche.links.max);
      if (found2.skipped.length) console.info(`[sky] cartouche links left out: ${found2.skipped.join('; ')}.`);
      links = found2.links;
    }
    let made: Sky | null = null;
    const sky = await Sky.load(app, def, base, themeBase, audio, found.chart, labelsEl, theme.surround.top, {
      host: skyHost, notes, look,
      cartouche: {
        links,
        fonts: { plaque: theme.bodyFont?.family ?? theme.font.family, links: theme.font.family },
        open: (link, from) => { if (made) void openSkyFolder(made, obj.category, link, from); },
      },
      noteLinks: {
        canOpen: (id) => !!grimoire.entry(id) && !!layoutOf(id),
        open: (id, anchor, from) => { if (made) void openSkyPage(made, id, anchor, from); },
      },
      // A sign or a house on the wheel opens its page, like a link, with its folder's list beside it.
      wheel: {
        pageOf: (hit) => {
          const id = wheelPage(hit, def.chart, (folder) => grimoire.entries(folder));
          return id && layoutOf(id) ? id : null;
        },
        open: (id) => { if (made) void openSkyPage(made, id, undefined, null, true); },
      },
      // The bright star's scroll and the telescope's journal: each opens its folder's README.
      objects: {
        canOpen: (od) => heldDef(def, od) !== null && rowCount(grimoire.readme(`${obj.category}/${od.category}`)) > 0,
        open: (od) => { if (made) openSkyObject(made, def, base, `${obj.category}/${od.category}`, od).catch((err) => console.error('[grimoire]', err)); },
      },
    });
    made = sky;
    app.stage.addChild(sky.root);
    return { kind: 'sky', def, sky };
  }

  /**
   * The reader over the sky, one for each place it opens on (a folder, or another category a
   * note links to), made the first time and kept. It wears its place's look; links on its
   * pages lead on as in any reader. `skyBase` is how deep the steps were when it opened, so the
   * path and the room around it close it back to the sky (and any tablet or card beneath).
   */
  const skyReaders = new Map<string, Reader>();
  let skyBase = 0;
  let skyFromList = false;
  /** The reader for one folder of the sky's category, kept by the folder's path. */
  function skyReader(folder: string, place: Place): Reader {
    const kept = skyReaders.get(folder);
    if (kept) return kept;
    const reader: Reader = new Reader(readerHost, grimoire, place.sections, {
      paper: themeBase + (theme.reader?.paper ?? ''),
      category: place.category,
      layout: plain,
      style: place.style,
      play: () => audio.play('page', 0),
      place: placeOf,
    }, {
      back: () => { void back(); },
      pick: (id) => { void openEntry(reader, id); },
      path: (to) => { void nav.backTo(to === 'index' || !skyFromList ? skyBase : skyBase + 1); },
      room: () => { void nav.backTo(skyBase); },
      // The list is a level of its own only when the reader opened on it (a cartouche link).
      step: () => skyFromList,
    });
    skyReaders.set(folder, reader);
    return reader;
  }

  /** A cartouche link: the reader opens over the sky on the folder's README list, in the category's look. */
  async function openSkyFolder(sky: Sky, category: string, link: CartoucheLink, from: HTMLElement): Promise<void> {
    if (nav.here !== 'index' || nav.busy || sky.reading || activeSky !== sky) return;
    const sections = grimoire.sections(link.id, link.label);
    const section = sections[0];
    if (!section) return;
    const reader = skyReader(link.id, { category: scene.labelOf(category) ?? link.label, sections, style: styles.get(link.id) ?? styles.get(category) });
    await nav.go('list', async () => {
      skyBase = nav.depth;
      skyFromList = true;
      sky.setReader(true);
      indexBack.classList.remove('on');
      await reader.openList(section);
    }, async () => {
      await reader.closeList();
      sky.setReader(false, from);
      indexBack.classList.add('on');
    });
  }

  /**
   * A link in a note on the report or a card: the reader opens straight on that page over the
   * sky, with its folder's list beside it; the tablet or card waits beneath, as it was, and
   * Back (or the room around the reader) returns to it. From the natal wheel (`quiet`), the
   * sky has already played its chime: the page then opens with no sound of its own.
   */
  async function openSkyPage(sky: Sky, id: string, anchor: string | undefined, from: HTMLElement | null, quiet = false): Promise<void> {
    if (nav.here !== 'index' || nav.busy || sky.reading || activeSky !== sky) return;
    const place = placeOf(id);
    const section = place?.sections.find((s) => s.entries.some((e) => e.id === id));
    if (!place || !section) return;
    const reader = skyReader(id.split('/').slice(0, 2).join('/'), place);
    if (!quiet) audio.play('click', 0);
    await nav.go('page', async () => {
      skyBase = nav.depth;
      skyFromList = false;
      sky.setReader(true);
      indexBack.classList.remove('on');
      openReader = reader;
      await reader.openDirect(section, id, place.sections.length > 1, { anchor, silent: quiet });
    }, async () => {
      await reader.closeDirect();
      openReader = null;
      sky.setReader(false, from);
      indexBack.classList.add('on');
    });
  }

  /** What a sky object opens, if the sky's index defines it: the side scroll or the journal. */
  function heldDef(def: SkyDef, od: SkyObjectDef): 'sideScroll' | 'journal' | null {
    if (od.opens === 'sideScroll' && def.sideScroll) return 'sideScroll';
    if (od.opens === 'journal' && def.journal) return 'journal';
    return null;
  }

  /**
   * The side scroll or journal a sky object opens, one for each folder, made the first time and
   * kept (a failure is forgotten, so the next click tries again).
   */
  type Held = { kind: 'sideScroll'; folder: string; scroll: SideScroll } | { kind: 'journal'; folder: string; book: PopBook };
  const held = new Map<string, Promise<Held>>();
  function heldOf(def: SkyDef, base: string, folder: string, kind: 'sideScroll' | 'journal'): Promise<Held> {
    if (!held.has(folder)) {
      const making = makeHeld(def, base, folder, kind);
      making.catch(() => held.delete(folder));
      held.set(folder, making);
    }
    return held.get(folder)!;
  }

  async function makeHeld(def: SkyDef, base: string, folder: string, kind: 'sideScroll' | 'journal'): Promise<Held> {
    const readme = grimoire.readme(folder);
    if (!readme) throw new Error(`${folder} has no README`);
    let made: Held | null = null;
    const ctx = {
      doc: document,
      canOpen: (id: string) => !!grimoire.entry(id) && !!layoutOf(id),
      open: (id: string) => { if (made) void openHeldPage(made, id); },
      scrollTo: () => {},
      imageUrl: (src: string) => grimoire.imageUrl(src),
      zoom: (src: string, alt: string, caption: unknown) => showZoom(src, alt, caption),
    };
    if (kind === 'sideScroll') {
      const scroll = await SideScroll.load(scrollHost, def.sideScroll!, base, buildRow(ctx, readme, { pick: (id) => ctx.open(id) }));
      made = { kind, folder, scroll };
      return made;
    }
    const jd = def.journal!;
    const book: PopBook = await PopBook.load(app, jd, base, bookHost, {
      turn: (dir) => { void nav.replace('book', async () => { await book.turnPage(dir); }); },
      turned: () => audio.play(jd.sounds?.turn ?? 'page', 0),
    });
    app.stage.addChild(book.root); // over the sky
    await book.fill(buildJournal(ctx, { id: folder, title: readme.title, readme, cover: null, entries: grimoire.entries(folder), shape: 'book' }));
    made = { kind, folder, book };
    return made;
  }

  /**
   * A sky object clicked: the bright star's scroll rises over the darkened sky, closed, and its
   * rollers part; the telescope's journal rises closed and its cover opens to the left, where
   * it stays beside the first page. Back closes either, and the sky takes input again once it
   * has gone.
   */
  async function openSkyObject(sky: Sky, def: SkyDef, base: string, folder: string, od: SkyObjectDef): Promise<void> {
    const kind = heldDef(def, od);
    if (!kind || nav.here !== 'index' || nav.busy || sky.reading || activeSky !== sky) return;
    let h: Held | null = null;
    const fail = (err: unknown) => {
      showNotice(`${od.label} could not be opened.`);
      sky.setCover(0);
      sky.setReader(false);
      indexBack.classList.add('on');
      throw err;
    };
    if (kind === 'sideScroll') {
      const sd = def.sideScroll!;
      const riseMs = sd.riseMs ?? 520, openMs = sd.openMs ?? 900;
      await nav.go('scroll', async () => {
        sky.setReader(true);
        indexBack.classList.remove('on');
        try { h = await heldOf(def, base, folder, kind); } catch (err) { fail(err); }
        const { scroll } = h as Extract<Held, { kind: 'sideScroll' }>;
        scroll.setOpen(0);
        scroll.setShown(0);
        scroll.setDim(0);
        scroll.toStart();
        scroll.layout();
        audio.play(sd.sounds?.open ?? 'box', 0);
        await animate(riseMs, (k) => { scroll.setRise(ease(k)); sky.setCover(smooth(0, 1, k)); });
        await animate(250, () => {}); // a moment to see it closed before it opens
        audio.play(sd.sounds?.turn ?? 'page', 0);
        await animate(openMs, (k) => scroll.setOpen(k));
        await animate(300, (k) => scroll.setShown(k));
        scroll.interactive = true;
        activeSide = scroll;
        indexBack.classList.add('on');
      }, async () => {
        const { scroll } = h as Extract<Held, { kind: 'sideScroll' }>;
        activeSide = null;
        scroll.interactive = false;
        indexBack.classList.remove('on');
        audio.play(sd.sounds?.close ?? 'back', 0);
        await animate(200, (k) => scroll.setShown(1 - k));
        await animate(openMs * 0.8, (k) => scroll.setOpen(1 - k));
        await animate(riseMs, (k) => { scroll.setRise(ease(1 - k)); sky.setCover(1 - smooth(0, 1, k)); });
        scroll.toStart();
        sky.setCover(0);
        sky.setReader(false);
        indexBack.classList.add('on');
      });
      return;
    }
    const jd = def.journal!;
    await nav.go('book', async () => {
      sky.setReader(true);
      indexBack.classList.remove('on');
      try { h = await heldOf(def, base, folder, kind); } catch (err) { fail(err); }
      const { book } = h as Extract<Held, { kind: 'journal' }>;
      book.setDim(0);
      book.setAway(0);
      audio.play(jd.sounds?.open ?? 'box', 0);
      await Promise.all([animate(700, (k) => sky.setCover(smooth(0, 1, k))), book.slide(900, true)]);
      await animate(600, () => {}); // a moment to see the cover before it opens
      audio.play(jd.sounds?.turn ?? 'page', 0);
      await book.open(1700);
      useBook(book);
      indexBack.classList.add('on');
    }, async () => {
      const { book } = h as Extract<Held, { kind: 'journal' }>;
      useBook(null);
      indexBack.classList.remove('on');
      audio.play(jd.sounds?.close ?? 'back', 0);
      await book.close(800);
      await Promise.all([book.slide(600, false), animate(600, (k) => sky.setCover(1 - k))]);
      sky.setCover(0);
      sky.setReader(false);
      indexBack.classList.add('on');
    });
  }

  /**
   * A page from the side scroll or the journal: it opens in the reader over it, which dims,
   * with its folder's list beside it and in its folder's look. Back returns to the scroll or
   * the journal as it was (the row scrolled as far, the journal on the same spread). Behind the
   * reader the journal follows the page, as the Texts book does: away while the page is from
   * outside its folder.
   */
  async function openHeldPage(h: Held, id: string): Promise<void> {
    const level = h.kind === 'sideScroll' ? 'scroll' : 'book';
    if (nav.here !== level || nav.busy) return;
    if (h.kind === 'sideScroll' && !h.scroll.interactive) return;
    if (h.kind === 'journal' && activeBook !== h.book) return;
    const place = placeOf(id);
    const section = place?.sections.find((s) => s.entries.some((e) => e.id === id));
    if (!place || !section) return;
    const reader = skyReader(id.split('/').slice(0, 2).join('/'), place);
    const dim = (k: number) => (h.kind === 'sideScroll' ? h.scroll.setDim(k) : h.book.setDim(k));
    const follow = h.kind === 'journal' ? journalFollows(h.book, h.folder) : null;
    audio.play('click', 0);
    await nav.go('page', async () => {
      skyBase = nav.depth;
      skyFromList = false;
      if (h.kind === 'sideScroll') { activeSide = null; h.scroll.interactive = false; } else useBook(null);
      indexBack.classList.remove('on');
      if (follow) behind.set(reader, follow);
      void animate(400, (k) => dim(k));
      openReader = reader;
      await reader.openDirect(section, id, place.sections.length > 1);
    }, async () => {
      await reader.closeDirect();
      openReader = null;
      if (follow && behind.get(reader) === follow) behind.delete(reader);
      if (h.kind === 'journal') h.book.setAway(0);
      await animate(350, (k) => dim(1 - k));
      if (h.kind === 'sideScroll') { h.scroll.interactive = true; activeSide = h.scroll; } else useBook(h.book);
      indexBack.classList.add('on');
    });
  }

  /** The journal behind the reader: it fades away while the page is from outside its folder, and comes back with one from inside. */
  function journalFollows(book: PopBook, folder: string): (id: string) => Promise<void> {
    return async (id) => {
      if (nav.depthOf('book') < 0) return;
      const from = book.awayNow, to = id.startsWith(folder + '/') ? 0 : 1;
      if (from !== to) await animate(350, (k) => book.setAway(from + (to - from) * k));
    };
  }

  /**
   * Runs a flight's step over `ms`, or straight to its end once the flight is skipped (a click
   * or Esc). `fn` gets the share done, 0 to 1.
   */
  function flightStep(ms: number, fn: (k: number) => void): Promise<void> {
    return new Promise((res) => {
      const t0 = performance.now();
      const step = (now: number) => {
        const k = flightSkip.skipping ? 1 : Math.min(1, (now - t0) / Math.max(1, ms));
        fn(k);
        if (k < 1) requestAnimationFrame(step); else res();
      };
      requestAnimationFrame(step);
    });
  }

  /**
   * The sky: the camera pushes through the window (the stone frame slides past, the window's
   * own stars fade), and at the moment the opening covers the screen the vista is lifted out
   * with the very view the push-in shows, and the camera rises and widens to the sky, each
   * layer sliding by its depth and the moon gliding to its place. Then the chart draws itself
   * in. Back flies the same way down and out. A click or Esc during either flight jumps to its
   * end. A sky in a scene with no vista fades in instead; one whose vista couldn't load doesn't open.
   */
  async function enterSky(obj: SceneObjectDef, id: string): Promise<void> {
    const index = loadIndex(obj, id);
    index.catch(() => {});
    const screen = (): [number, number] => [app.screen.width, app.screen.height];
    const vdef = scene.vistaDef;
    const opening = vdef?.opening ?? [0, 0, 1, 1];
    const fx = opening[0] + opening[2] / 2, fy = opening[1] + opening[3] / 2;
    const zoomNow = (def: SkyDef) => scene.coverZoom(opening[2], opening[3]) * (def.flight.through ?? 1.08);
    const sizes = (def: SkyDef) => ({ push: def.flight.pushMs ?? 1600, rise: def.flight.riseMs ?? 3400, back: def.flight.back ?? 0.85 });
    // The hand-off camera on the screen as it is now: where the push-in ends, seen from the
    // vista. Worked out afresh every frame of a flight (and on any resize while in the sky), so a
    // resize or a switch to full screen keeps the vista exactly where the room expects it.
    const handoff = (def: SkyDef): Cam => {
      scene.setCamera(1, fx, fy, zoomNow(def));
      return homeCam(scene.worldTransform(), vdef!, screen());
    };
    // The push-in to the opening, or back out of it: t = 0 at home, 1 at the hand-off.
    const push = (def: SkyDef, vista: { setStars(a: number): void }, from: number, to: number, ms: number) => flightStep(ms, (k) => {
      const t = from + (to - from) * k;
      const zoom = zoomNow(def);
      const p = pushAmount(t, zoom);
      scene.setCamera(p, fx, fy, zoom);
      vista.setStars(windowStars(zoomProgress(1 + (zoom - 1) * p, zoom), def.flight.starsFade));
    });
    await nav.go('index', async () => {
      leaveHome();
      // The sky's own view keeps the music at the room's volume: it drops only under what opens over it.
      let sky: Sky, def: SkyDef;
      const vista = await scene.vistaReady;
      // A theme with a view through the window flies through it: if that view couldn't load, the
      // window keeps its old view and the sky doesn't open.
      if (vdef && !vista) {
        showNotice(`${obj.label} could not be opened.`);
        audio.duckMusic(1, 1400);
        scene.interactive = true;
        throw new Error('the view through the window did not load');
      }
      try {
        const opened = await index;
        if (opened.kind !== 'sky') throw new Error('not a sky');
        sky = opened.sky; def = opened.def;
        sky.reset(); // a cached sky starts undrawn, so last visit's chart never shows on the way up
      } catch (err) {
        indexes.delete(id);
        showNotice(`${obj.label} could not be opened.`);
        audio.duckMusic(1, 1400);
        scene.interactive = true;
        throw err;
      }
      // The flight's sound, and the room's ambience fading out over the push through the window.
      flightAudio.up(def.sounds.flyUp, vista && vdef ? sizes(def).push : 1500);
      flightSkip.begin();
      try {
        if (vista && vdef) {
          const { push: pushMs, rise } = sizes(def);
          await push(def, vista, 0, 1, pushMs);
          // The hand-off: the vista leaves the room with exactly the view the push-in shows.
          // Through the window, the cursor is the sky's.
          sky.holdVista(vista);
          cursors.use(def.cursor);
          // Posed at once, before any frame is drawn: lifted out of the room, the vista would
          // otherwise keep its small place in the window for a frame.
          vista.setPose(flightPose(vdef, def.flight, 0, screen(), handoff(def)), screen());
          scene.root.visible = false;
          vista.setStars(0);
          await flightStep(rise, (k) => {
            vista.setPose(flightPose(vdef, def.flight, k, screen(), handoff(def)), screen());
            sky.setShow(Math.min(1, Math.max(0, (k - 0.6) / 0.4)));
          });
          // Arrived: the painting follows any resize, as the chart over it does.
          sky.onLayout = () => vista.setPose(flightPose(vdef, def.flight, 1, screen(), handoff(def)), screen());
          sky.onLayout();
        } else {
          await pushIn(obj, 1500, (k) => { fade.style.opacity = String(Math.max(0, (k - 0.55) / 0.45)); });
          scene.root.visible = false;
          cursors.use(def.cursor);
          sky.setShow(1);
          await flightStep(700, (k) => { fade.style.opacity = String(1 - k); });
        }
      } finally {
        flightAudio.arrived(flightSkip.skipping);
        flightSkip.end();
      }
      skyDuck.reset(1);
      sky.setShow(1);
      sky.drawIn();
      sky.interactive = true;
      activeSky = sky;
      indexBack.hidden = false;
      requestAnimationFrame(() => indexBack.classList.add('on'));
    }, async () => {
      const opened = await index;
      if (opened.kind !== 'sky') return;
      const { sky, def } = opened;
      const vista = await scene.vistaReady;
      activeSky = null;
      sky.interactive = false;
      sky.stopDrawIn();
      sky.onLayout = null; // the flight back poses the vista itself, every frame
      indexBack.classList.remove('on');
      audio.play(def.sounds.back ?? 'back', 0);
      flightAudio.back(def.sounds.flyBack);
      flightSkip.begin();
      try {
        const { push: pushMs, rise, back: b } = sizes(def);
        if (vista && vdef) {
          // Down to where the push-in ends on the screen as it is at each frame.
          await flightStep(rise * b, (k) => {
            vista.setPose(flightPose(vdef, def.flight, 1 - k, screen(), handoff(def)), screen());
            sky.setShow(1 - Math.min(1, k / 0.25));
          });
          // Back under the painting, in its place, with the same view as it left; the room's cursor again.
          scene.attachVista(vista);
          cursors.room();
          vista.setStars(0);
          sky.holdVista(null);
          sky.setShow(0);
          scene.root.visible = true;
          indexBack.hidden = true;
          audio.duckMusic(1, 1400);
          // In through the window: the room's ambience fades back in over the push.
          flightAudio.reenter(pushMs * b);
          await push(def, vista, 1, 0, pushMs * b);
        } else {
          await flightStep(400, (k) => { fade.style.opacity = String(k); });
          sky.setShow(0);
          scene.root.visible = true;
          cursors.room();
          indexBack.hidden = true;
          audio.duckMusic(1, 1400);
          flightAudio.reenter(1300);
          await pullOut(obj, 1300, (k) => { fade.style.opacity = String(Math.max(0, 1 - k / 0.45)); });
        }
      } finally {
        flightAudio.home(flightSkip.skipping);
        flightSkip.end();
        // However it ended, home is whole and live again, with the room's cursor.
        cursors.room();
        sky.setShow(0);
        sky.holdVista(null);
        if (vista) scene.attachVista(vista);
        scene.root.visible = true;
        fade.style.opacity = '0';
        scene.setCamera(0, fx, fy, 1);
        indexBack.hidden = true;
        scene.interactive = true;
      }
    });
  }

  async function act(obj: SceneObjectDef): Promise<void> {
    const action = obj.action;
    if (!action || nav.busy || nav.depth > 0) return;
    if (action.type === 'enter') {
      await nav.go('chamber', async () => {
        leaveHome();
        audio.duckMusic(0.5, 1400);
        await pushIn(obj, 1500, (k) => { fade.style.opacity = String(Math.max(0, (k - 0.55) / 0.45)); });
        cardTitle.textContent = obj.label;
        card.hidden = false;
        requestAnimationFrame(() => card.classList.add('on'));
      }, async () => {
        audio.play('back', 0);
        card.classList.remove('on');
        await animate(400, () => {});
        card.hidden = true;
        audio.duckMusic(1, 1400);
        await pullOut(obj, 1300, (k) => { fade.style.opacity = String(Math.max(0, 1 - k / 0.45)); });
        scene.interactive = true;
      });
    } else if (action.type === 'index') {
      const def = await indexKind(action.index);
      if (def === 'shelf') await enterShelf(obj, action.index);
      else if (def === 'scroll') await enterScroll(obj, action.index);
      else if (def === 'orb') await enterOrb(obj, action.index);
      else if (def === 'cases') await enterCases(obj, action.index);
      else if (def === 'chest') await enterChest(obj, action.index);
      else if (def === 'cabinet') await enterCabinet(obj, action.index);
      else if (def === 'sky') await enterSky(obj, action.index);
      else await enterBox(obj, action.index);
    }
  }

  /** An index's index.json, read once; null when it can't be read. */
  function readIndex(id: string): Promise<(Partial<IndexDef> & { kind?: string }) | null> {
    if (!indexFiles.has(id)) {
      indexFiles.set(id, (async () => {
        try { return await (await fetch(`${themeBase}indexes/${id}/index.json`)).json() as Partial<IndexDef>; } catch { return null; }
      })());
    }
    return indexFiles.get(id)!;
  }

  /** Which kind of index an id is, from its index.json. */
  async function indexKind(id: string): Promise<'cardBox' | 'shelf' | 'scroll' | 'orb' | 'cases' | 'chest' | 'cabinet' | 'sky'> {
    const kind = (await readIndex(id))?.kind;
    return kind === 'shelf' || kind === 'scroll' || kind === 'orb' || kind === 'cases' || kind === 'chest' || kind === 'cabinet' || kind === 'sky' ? kind : 'cardBox';
  }

  async function enterBox(obj: SceneObjectDef, id: string): Promise<void> {
    await nav.go('index', async () => {
      leaveHome();
      audio.duckMusic(0.6, 1400);
      const index = loadIndex(obj, id); // loads while the camera moves
      index.catch(() => {}); // a failure is handled below, once the camera arrives
      await pushIn(obj, 1500, (k) => scene.setSoften(smooth(0.3, 1, k)));
      let box: CardBox;
      try {
        const opened = await index;
        if (opened.kind !== 'cardBox') throw new Error('not a card box');
        box = opened.box;
      } catch (err) {
        // Back to the room as it was, so the other objects still work; the next click tries again.
        indexes.delete(id);
        showNotice(`${obj.label} could not be opened.`);
        audio.duckMusic(1, 1400);
        await pullOut(obj, 1300, (k) => scene.setSoften(1 - smooth(0, 0.7, k)));
        scene.setSoften(0);
        scene.interactive = true;
        throw err;
      }
      box.sound('open');
      await animate(900, (k) => box.setRise(ease(k)));
      box.interactive = true;
      activeBox = box;
      indexBack.hidden = false;
      requestAnimationFrame(() => indexBack.classList.add('on'));
    }, async () => {
      const opened = await loadIndex(obj, id);
      if (opened.kind !== 'cardBox') return;
      const { box } = opened;
      activeBox = null;
      box.interactive = false;
      box.clearHover();
      indexBack.classList.remove('on');
      box.sound('close');
      await animate(600, (k) => box.setRise(ease(1 - k)));
      indexBack.hidden = true;
      audio.duckMusic(1, 1400);
      await pullOut(obj, 1300, (k) => scene.setSoften(1 - smooth(0, 0.7, k)));
      scene.setSoften(0);
      scene.interactive = true;
    });
  }

  /**
   * The camera pushes in on the object, the rolled scroll rises over the softened room, holds a
   * moment, and unrolls downward; the table comes up on the parchment once it is open. Back
   * rolls it up again (to the top, as it was) and the camera pulls out.
   */
  async function enterScroll(obj: SceneObjectDef, id: string): Promise<void> {
    await nav.go('index', async () => {
      leaveHome();
      audio.duckMusic(0.6, 1400);
      const index = loadIndex(obj, id); // loads while the camera moves
      index.catch(() => {});
      await pushIn(obj, 1500, (k) => scene.setSoften(smooth(0.3, 1, k)));
      let scroll: Scroll, def: ScrollDef;
      try {
        const opened = await index;
        if (opened.kind !== 'scroll') throw new Error('not a scroll');
        ({ scroll, def } = opened);
      } catch (err) {
        indexes.delete(id);
        showNotice(`${obj.label} could not be opened.`);
        audio.duckMusic(1, 1400);
        await pullOut(obj, 1300, (k) => scene.setSoften(1 - smooth(0, 0.7, k)));
        scene.setSoften(0);
        scene.interactive = true;
        throw err;
      }
      scroll.setOpen(0);
      scroll.setShown(0);
      scroll.toTop();
      scroll.layout();
      audio.play(def.sounds.open ?? 'box', 0);
      await animate(900, (k) => scroll.setRise(ease(k)));
      await animate(350, () => {}); // a moment to see it rolled before it opens
      audio.play(def.sounds.turn ?? 'page', 0);
      await animate(1300, (k) => scroll.setOpen(k));
      await animate(300, (k) => scroll.setShown(k));
      scroll.interactive = true;
      activeScroll = scroll;
      indexBack.hidden = false;
      requestAnimationFrame(() => indexBack.classList.add('on'));
    }, async () => {
      const opened = await loadIndex(obj, id);
      if (opened.kind !== 'scroll') return;
      const { scroll, def } = opened;
      activeScroll = null;
      scroll.interactive = false;
      indexBack.classList.remove('on');
      audio.play(def.sounds.close ?? 'back', 0);
      await animate(200, (k) => scroll.setShown(1 - k));
      await animate(900, (k) => scroll.setOpen(1 - k));
      await animate(550, (k) => scroll.setRise(ease(1 - k)));
      indexBack.hidden = true;
      audio.duckMusic(1, 1400);
      await pullOut(obj, 1300, (k) => scene.setSoften(1 - smooth(0, 0.7, k)));
      scene.setSoften(0);
      scene.interactive = true;
    });
  }

  /**
   * The camera pushes in on the object and the cases rise over the softened room, one after
   * another from below. Back sinks them, and the camera pulls out.
   */
  async function enterCases(obj: SceneObjectDef, id: string): Promise<void> {
    await nav.go('index', async () => {
      leaveHome();
      audio.duckMusic(0.6, 1400);
      const index = loadIndex(obj, id); // loads while the camera moves
      index.catch(() => {});
      await pushIn(obj, 1500, (k) => scene.setSoften(smooth(0.3, 1, k)));
      let cases: Cases, def: CasesDef;
      try {
        const opened = await index;
        if (opened.kind !== 'cases') throw new Error('not scroll cases');
        ({ cases, def } = opened);
      } catch (err) {
        indexes.delete(id);
        showNotice(`${obj.label} could not be opened.`);
        audio.duckMusic(1, 1400);
        await pullOut(obj, 1300, (k) => scene.setSoften(1 - smooth(0, 0.7, k)));
        scene.setSoften(0);
        scene.interactive = true;
        throw err;
      }
      cases.toTop();
      cases.layout();
      audio.play(def.sounds.open ?? 'box', 0);
      await animate(cases.riseMs, (k) => cases.setRise(k));
      cases.interactive = true;
      activeCases = cases;
      indexBack.hidden = false;
      requestAnimationFrame(() => indexBack.classList.add('on'));
    }, async () => {
      const opened = await loadIndex(obj, id);
      if (opened.kind !== 'cases') return;
      const { cases, def } = opened;
      activeCases = null;
      cases.interactive = false;
      indexBack.classList.remove('on');
      audio.play(def.sounds.close ?? 'back', 0);
      await animate(650, (k) => cases.setRise(1 - k));
      indexBack.hidden = true;
      audio.duckMusic(1, 1400);
      await pullOut(obj, 1300, (k) => scene.setSoften(1 - smooth(0, 0.7, k)));
      scene.setSoften(0);
      scene.interactive = true;
    });
  }

  /**
   * The camera pushes in on the object and the closed chest rises over the softened room, where
   * it waits to be opened. Back sinks it, and the camera pulls out.
   */
  async function enterChest(obj: SceneObjectDef, id: string): Promise<void> {
    await nav.go('index', async () => {
      leaveHome();
      audio.duckMusic(0.6, 1400);
      const index = loadIndex(obj, id); // loads while the camera moves
      index.catch(() => {});
      await pushIn(obj, 1500, (k) => scene.setSoften(smooth(0.3, 1, k)));
      let chest: Chest, def: ChestDef;
      try {
        const opened = await index;
        if (opened.kind !== 'chest') throw new Error('not a chest');
        ({ chest, def } = opened);
      } catch (err) {
        indexes.delete(id);
        showNotice(`${obj.label} could not be opened.`);
        audio.duckMusic(1, 1400);
        await pullOut(obj, 1300, (k) => scene.setSoften(1 - smooth(0, 0.7, k)));
        scene.setSoften(0);
        scene.interactive = true;
        throw err;
      }
      chest.reset();
      audio.play(def.sounds.rise ?? 'box', 0);
      await animate(chest.riseMs, (k) => chest.setRise(ease(k)));
      chest.interactive = true;
      activeChest = chest;
      indexBack.hidden = false;
      requestAnimationFrame(() => indexBack.classList.add('on'));
    }, async () => {
      const opened = await loadIndex(obj, id);
      if (opened.kind !== 'chest') return;
      const { chest, def } = opened;
      activeChest = null;
      chest.interactive = false;
      indexBack.classList.remove('on');
      audio.play(def.sounds.close ?? 'back', 0);
      await animate(650, (k) => chest.setRise(ease(1 - k)));
      chest.reset(); // nothing of it left running while it is away
      indexBack.hidden = true;
      audio.duckMusic(1, 1400);
      await pullOut(obj, 1300, (k) => scene.setSoften(1 - smooth(0, 0.7, k)));
      scene.setSoften(0);
      scene.interactive = true;
    });
  }

  /**
   * The camera pushes in on the object and the cabinet rises over the softened room, where it
   * waits for a drawer to be chosen. Back sinks it, and the camera pulls out.
   */
  async function enterCabinet(obj: SceneObjectDef, id: string): Promise<void> {
    await nav.go('index', async () => {
      leaveHome();
      audio.duckMusic(0.6, 1400);
      const index = loadIndex(obj, id); // loads while the camera moves
      index.catch(() => {});
      await pushIn(obj, 1500, (k) => scene.setSoften(smooth(0.3, 1, k)));
      let cabinet: Cabinet, def: CabinetDef;
      try {
        const opened = await index;
        if (opened.kind !== 'cabinet') throw new Error('not a cabinet');
        ({ cabinet, def } = opened);
      } catch (err) {
        indexes.delete(id);
        showNotice(`${obj.label} could not be opened.`);
        audio.duckMusic(1, 1400);
        await pullOut(obj, 1300, (k) => scene.setSoften(1 - smooth(0, 0.7, k)));
        scene.setSoften(0);
        scene.interactive = true;
        throw err;
      }
      cabinet.reset();
      audio.play(def.sounds.rise ?? 'box', 0);
      await animate(cabinet.riseMs, (k) => cabinet.setRise(ease(k)));
      cabinet.interactive = true;
      activeCabinet = cabinet;
      indexBack.hidden = false;
      requestAnimationFrame(() => indexBack.classList.add('on'));
    }, async () => {
      const opened = await loadIndex(obj, id);
      if (opened.kind !== 'cabinet') return;
      const { cabinet, def } = opened;
      activeCabinet = null;
      cabinet.interactive = false;
      indexBack.classList.remove('on');
      audio.play(def.sounds.close ?? 'back', 0);
      await animate(650, (k) => cabinet.setRise(ease(1 - k)));
      cabinet.reset(); // nothing of it left running while it is away
      indexBack.hidden = true;
      audio.duckMusic(1, 1400);
      await pullOut(obj, 1300, (k) => scene.setSoften(1 - smooth(0, 0.7, k)));
      scene.setSoften(0);
      scene.interactive = true;
    });
  }

  /**
   * The camera walks up to the shelf until the home painting shows exactly the plate's part of
   * it, then the close-up painting fades in over it, so the change can't be seen.
   */
  async function enterShelf(obj: SceneObjectDef, id: string): Promise<void> {
    const index = loadIndex(obj, id);
    index.catch(() => {});
    const camera = async (k0: number, k1: number, ms: number) => {
      const opened = await index;
      if (opened.kind !== 'shelf') return;
      const [hx, hy, hw, hh] = opened.def.plate.home;
      await animate(ms, (k) => scene.setCamera(ease(k0 + (k1 - k0) * k), hx + hw / 2, hy + hh / 2, scene.coverZoom(hw, hh)));
    };
    await nav.go('index', async () => {
      leaveHome();
      audio.duckMusic(0.6, 1400);
      let opened: OpenIndex;
      try {
        opened = await index;
        if (opened.kind !== 'shelf') throw new Error('not a shelf');
      } catch (err) {
        indexes.delete(id);
        showNotice(`${obj.label} could not be opened.`);
        audio.duckMusic(1, 1400);
        scene.interactive = true;
        throw err;
      }
      await camera(0, 1, 1700);
      const { shelf } = opened;
      shelf.layout();
      await animate(450, (k) => shelf.setShow(smooth(0, 1, k)));
      scene.root.visible = false;
      shelf.interactive = true;
      activeShelf = shelf;
      indexBack.hidden = false;
      requestAnimationFrame(() => indexBack.classList.add('on'));
    }, async () => {
      const opened = await index;
      if (opened.kind !== 'shelf') return;
      const { shelf } = opened;
      activeShelf = null;
      shelf.interactive = false;
      shelf.clearHover();
      indexBack.classList.remove('on');
      audio.play('back', 0);
      scene.root.visible = true;
      await animate(400, (k) => shelf.setShow(1 - smooth(0, 1, k)));
      indexBack.hidden = true;
      audio.duckMusic(1, 1400);
      await camera(1, 0, 1400);
      scene.interactive = true;
    });
  }

  /**
   * The orb: the room's smoke is held at full while the camera walks in on the orb, until the
   * home painting shows exactly the close-up's part of it; then the close-up fades in over it,
   * so the change can't be seen. Back fades the home painting in again, still at full smoke,
   * pulls out, and only then lets the smoke clear. The hold is always let go: on the way back,
   * and if the orb fails to open.
   */
  async function enterOrb(obj: SceneObjectDef, id: string): Promise<void> {
    const index = loadIndex(obj, id);
    index.catch(() => {});
    const camera = async (k0: number, k1: number, ms: number) => {
      const opened = await index;
      if (opened.kind !== 'orb') return;
      const [hx, hy, hw, hh] = opened.def.plate.home;
      await animate(ms, (k) => scene.setCamera(ease(k0 + (k1 - k0) * k), hx + hw / 2, hy + hh / 2, scene.coverZoom(hw, hh)));
    };
    await nav.go('index', async () => {
      scene.holdHaze(obj.id, true);
      leaveHome();
      audio.duckMusic(0.6, 1400);
      let ok = false;
      try {
        const opened = await index;
        if (opened.kind !== 'orb') throw new Error('not an orb');
        await camera(0, 1, 1700);
        const { orb } = opened;
        orb.layout();
        await animate(450, (k) => orb.setShow(smooth(0, 1, k)));
        scene.root.visible = false;
        orb.interactive = true;
        activeOrb = orb;
        indexBack.hidden = false;
        requestAnimationFrame(() => indexBack.classList.add('on'));
        ok = true;
      } catch (err) {
        indexes.delete(id);
        showNotice(`${obj.label} could not be opened.`);
        audio.duckMusic(1, 1400);
        scene.root.visible = true;
        scene.setCamera(0, 0, 0, 1);
        scene.interactive = true;
        throw err;
      } finally {
        if (!ok) scene.holdHaze(obj.id, false);
      }
    }, async () => {
      try {
        const opened = await index;
        if (opened.kind !== 'orb') return;
        const { orb } = opened;
        activeOrb = null;
        orb.forget();
        orb.interactive = false;
        indexBack.classList.remove('on');
        audio.play('back', 0);
        scene.root.visible = true;
        await animate(400, (k) => orb.setShow(1 - smooth(0, 1, k)));
        indexBack.hidden = true;
        audio.duckMusic(1, 1400);
        await camera(1, 0, 1400);
        scene.interactive = true;
      } finally {
        scene.holdHaze(obj.id, false);
      }
    });
  }

  // Any sound levels still waiting to be kept are kept first.
  const quit = () => { levelSaver.flush(); api.quit(); };
  /** Back one level; at the home scene, quit. Waits out any transition that is running. */
  async function back(): Promise<void> {
    // During a flight, Back (and Esc) skips it to its end instead, and is never queued.
    if (flightSkip.press()) return;
    // A tablet or a body card over the sky: Esc and Back close it, and only it.
    if (activeSky?.escape()) return;
    if (nav.busy) { chestBack.press(); return; }
    // The open book on a later spread goes back to its first spread before it closes.
    if (nav.here === 'book' && activeBook && activeBook.spread > 0) {
      const book = activeBook;
      await nav.replace('book', async () => { await book.toFirst(); });
      return;
    }
    if ((await nav.back()) === 'home') quit();
    runQueued();
  }

  cardBack.addEventListener('click', () => { void back(); });
  // A click anywhere during a flight skips it.
  app.stage.on('pointertap', () => { flightSkip.press(); });
  indexBack.addEventListener('click', () => { void back(); });

  // Controls
  // The ♫ button opens the sound menu; M mutes and unmutes everything, as the menu's switch does.
  const soundButton = document.getElementById('mute')!;
  const levelSaver = new LevelSaver(() => audio.levels, (l) => api.saveAudioLevels(l), (l) => api.saveAudioLevelsNow(l));
  const saveLevels = () => levelSaver.schedule();
  // Closed any other way (the system's own close, Alt+F4): kept before the page goes.
  window.addEventListener('beforeunload', () => levelSaver.flush());
  const setMute = (m: boolean) => {
    audio.setMuted(m);
    soundButton.classList.toggle('off', m);
    soundPanel.setMuted(m);
  };
  const soundPanel = new VolumePanel(document, soundButton, audio.levels, {
    level: (group, v) => audio.setLevel(group, v),
    mute: (m) => setMute(m),
    preview: () => audio.preview(),
    changed: saveLevels,
  });
  soundPanel.mount(document.body);
  soundButton.classList.toggle('off', audio.muted);
  const toggleMute = () => { setMute(!audio.muted); saveLevels(); };
  soundButton.addEventListener('click', () => soundPanel.toggle());
  document.getElementById('exit')!.addEventListener('click', () => { if (!nav.busy) quit(); });
  window.addEventListener('keydown', (e) => {
    // The sound menu takes every key while it is open: Esc closes it and only it, M still mutes,
    // and the rest work its sliders and switch, never anything underneath.
    if (soundPanel.isOpen) {
      if (e.key === 'Escape') { if (!e.repeat) soundPanel.close(); }
      else if (e.key === 'm' || e.key === 'M') toggleMute();
      else if (e.key === 'F11') { e.preventDefault(); api.toggleFullscreen(); }
      return;
    }
    // A picture shown large takes every key first: Esc closes it, and nothing moves underneath.
    if (openReader?.zoomed) {
      if (e.key === 'Escape') { if (!e.repeat) openReader.closeZoom(); }
      else if (e.key === 'm' || e.key === 'M') toggleMute();
      else if (e.key === 'F11') { e.preventDefault(); api.toggleFullscreen(); }
      else e.preventDefault();
      return;
    }
    // A picture from the book's pages, shown large: Esc closes it.
    if (!zoomEl.hidden) {
      if (e.key === 'Escape' && !e.repeat) closeBookZoom();
      else if (e.key !== 'F11') e.preventDefault();
      if (e.key !== 'F11') return;
    }
    // The open book: the arrows turn its pages; Esc goes back to the first spread, then closes it.
    if (nav.here === 'book' && activeBook) {
      const book = activeBook;
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'PageUp' || e.key === 'PageDown') {
        e.preventDefault();
        void nav.replace('book', async () => { await book.turnPage(e.key === 'ArrowLeft' || e.key === 'PageUp' ? -1 : 1); });
        return;
      }
      if (e.key === 'Escape') {
        if (!e.repeat) void back(); // the first spread, then closed, like the Back button
        return;
      }
    }
    // The orb: the arrows and Tab move between its lit points, and Enter opens one.
    if (nav.here === 'index' && activeOrb) {
      const orb = activeOrb;
      if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Tab'].includes(e.key)) {
        e.preventDefault();
        orb.step(e.key === 'ArrowLeft' || e.key === 'ArrowUp' || (e.key === 'Tab' && e.shiftKey) ? -1 : 1);
        return;
      }
      if (e.key === 'Enter') { e.preventDefault(); if (!e.repeat) orb.enter(); return; }
    }
    // The side scroll: the arrows, Page Up/Down, Home and End move along its row.
    if (nav.here === 'scroll' && activeSide) {
      const step: Record<string, -3 | -2 | -1 | 1 | 2 | 3> = { ArrowLeft: -1, ArrowRight: 1, PageUp: -2, PageDown: 2, Home: -3, End: 3 };
      if (e.key in step) { e.preventDefault(); activeSide.scroll(step[e.key]); return; }
    }
    // The shelf: the arrows scroll its row of books, when it has more than it shows.
    if (nav.here === 'index' && activeShelf && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
      activeShelf.scroll(e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 1);
      return;
    }
    // The scroll cases: the arrows, Page Up/Down, Home and End move down the column.
    if (nav.here === 'index' && activeCases) {
      const step: Record<string, number> = { ArrowUp: -1, ArrowDown: 1, PageUp: -2, PageDown: 2, Home: -3, End: 3 };
      if (e.key in step) { e.preventDefault(); activeCases.scroll(step[e.key]); return; }
    }
    // The waiting cabinet: the arrows choose a drawer (it slides out as under the pointer), and
    // Enter or Space opens it, as a click does.
    if (nav.here === 'index' && activeCabinet) {
      const arrows: Record<string, 'left' | 'right' | 'up' | 'down'> = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };
      if (e.key in arrows) { e.preventDefault(); activeCabinet.step(arrows[e.key]); return; }
      const onButton = e.target instanceof Element && !!e.target.closest('button');
      if ((e.key === 'Enter' || e.key === ' ') && !onButton) { e.preventDefault(); if (!e.repeat) activeCabinet.press(); return; }
    }
    // The waiting chest: Enter or Space opens it, as a click does.
    if (nav.here === 'index' && activeChest && (e.key === 'Enter' || e.key === ' ')) {
      const onButton = e.target instanceof Element && !!e.target.closest('button');
      if (!onButton) { e.preventDefault(); if (!e.repeat) activeChest.press(); return; }
    }
    // The open scroll: the arrows, Page Up/Down, Space, Home and End move down its table.
    if ((nav.here === 'index' || nav.here === 'scroll') && activeScroll) {
      const scroll = activeScroll;
      const onButton = e.target instanceof Element && !!e.target.closest('button');
      const step: Record<string, -3 | -2 | -1 | 1 | 2 | 3> = { ArrowUp: -1, ArrowDown: 1, PageUp: -2, PageDown: 2, Home: -3, End: 3 };
      if (e.key in step) { e.preventDefault(); scroll.scroll(step[e.key]); return; }
      if (e.key === ' ' && !onButton) { e.preventDefault(); scroll.scroll(e.shiftKey ? -2 : 2); return; }
    }
    // Space and Enter on a button or link press it, as usual; no shortcut takes them over.
    const onControl = e.target instanceof Element && !!e.target.closest('button, a, summary, input, select, textarea');
    if (e.key === 'Escape') {
      if (!e.repeat) void back();
    } else if (nav.here === 'page' && openReader) {
      // On a page: left and right turn to the neighboring entries; the rest scroll the page.
      const reader = openReader;
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        const id = reader.neighbor(e.key === 'ArrowLeft' ? -1 : 1);
        if (id && !e.repeat) reader.pick(id); // the same way as a click in the list
      } else if (e.key === 'PageDown' || (e.key === ' ' && !e.shiftKey && !onControl)) { e.preventDefault(); reader.scrollPage(1); }
      else if (e.key === 'PageUp' || (e.key === ' ' && e.shiftKey && !onControl)) { e.preventDefault(); reader.scrollPage(-1); }
      else if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); reader.scrollPage(e.key === 'Home' ? -2 : 2); }
      else if (e.key === 'm' || e.key === 'M') toggleMute();
      else if (e.key === 'F11') { e.preventDefault(); api.toggleFullscreen(); }
      // Up and down arrows scroll the page natively, since it has the focus.
    } else if (e.key === 'ArrowDown' || e.key === 'PageDown') activeBox?.scroll(1);
    else if (e.key === 'ArrowUp' || e.key === 'PageUp') activeBox?.scroll(-1);
    else if (e.key === 'm' || e.key === 'M') toggleMute();
    else if (e.key === 'F11') { e.preventDefault(); api.toggleFullscreen(); }
  });

  // Arrival: fade up from black with the music.
  audio.startMusic(3500);
  void animate(2200, (k) => { fade.style.opacity = String(1 - ease(k)); }).then(async () => {
    // The title writes itself once home has faded up, if home is still showing when it is ready.
    const writer = await titleReady;
    if (writer && titleArrival && scene.interactive) writer.play();
    titleArrival = false;
  });
}

start().catch((err) => {
  console.error(err);
  const pre = document.createElement('pre');
  pre.style.cssText = 'color:#e7c47a;padding:24px;font:14px monospace;white-space:pre-wrap';
  pre.textContent = `The grimoire could not open.\n\n${String(err?.message ?? err)}`;
  document.body.replaceChildren(pre);
});
