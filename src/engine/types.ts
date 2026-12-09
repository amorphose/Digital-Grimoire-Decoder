// Shapes of the theme data the engine reads. Nothing here is specific to one theme.

export interface Rect { x: number; y: number; w: number; h: number }

/** A font file and the characters it covers (all when no range is given). */
export interface FontFileDef { url: string; unicodeRange?: string }

export interface ThemeDef {
  id: string;
  name: string;
  colors: { accent: string; glow: string; text: string; plaque: string; shadow: string };
  font: { family: string; files: { weight: number; url: string }[] };
  /**
   * More font families, registered at startup with the theme's faces, each file read only when
   * a character in its range is used (e.g. the astrology glyphs, for the chart and its pages).
   */
  fonts?: { family: string; files: FontFileDef[]; glyphFallback?: boolean }[];
  /** The book face pages are read in; each file may cover only part of the alphabet. */
  bodyFont?: { family: string; files: { weight: number; style?: 'normal' | 'italic'; url: string; unicodeRange?: string }[] };
  /** How pages look: the parchment (an image stretched by its edges) and the inks. */
  reader?: { paper: string; paperSlice: number[]; ink: string; soft: string; gold: string; link: string; rule: string };
  /**
   * Other looks a category's reader can wear instead of the parchment (an index names one
   * with `look`): its own paper and inks, set on that reader alone.
   */
  looks?: Record<string, LookDef>;
  hover: { glowColor: string; glowStrength: number; brighten: number };
  surround: { top: string; bottom: string; stars: string; starCount: number };
  audio: {
    /** Looping tracks that play together from arrival, each at its own volume (0 to 1). */
    music: MusicTrack[];
    /**
     * The named sounds: a file (a sound effect at `soundVolume`), or a file with its own `group`
     * and `volume` (the flight sounds are ambience, at the room's level).
     */
    sounds: Record<string, string | SoundDecl>;
    soundVolume: number;
  };
  /** The theme's own cursors (cursor.ts): checked on the way in; without them the system's show. */
  cursors?: unknown;
  startScene: string;
}

/**
 * A reader look. The paper is drawn by its edges as the parchment is: `paperSlice` cuts its
 * corners, which keep their painted shape, and its edges repeat along the sides. `fill` is a
 * texture tiled under the page, `edge` and `sheetEdge` how wide the page's and the list's
 * edges are drawn, in pixels. `colors` sets the reader's CSS custom properties by name,
 * without the leading dashes (ink, ink-soft, gold, link, page-color, line-rgb, ...); a name
 * the look leaves out keeps the parchment's.
 */
export interface LookDef {
  paper?: string;
  paperSlice?: number[];
  fill?: string;
  fillSize?: number;
  edge?: number;
  sheetEdge?: number;
  colors?: Record<string, string>;
}

/**
 * How an index's reader lists and dresses its entries, for any kind of index: `look` names one
 * of the theme's looks, and `list: "pictures"` shows each entry as its picture and name,
 * `perRow` to a row (2 when not set), instead of one row each. `frames: false` shows the
 * pictures whole, as cut-outs on the page, instead of cropped into a shared frame.
 */
export interface ReaderStyleDef {
  look?: string;
  list?: 'rows' | 'pictures';
  perRow?: number;
  frames?: boolean;
  /**
   * For an index that reads its folders apart (`subcategories`): changes for one folder's
   * reader, by folder name, over the index's own (Astrology's houses show their pictures whole).
   */
  folders?: Record<string, Omit<ReaderStyleDef, 'folders'>>;
}

/** One looping background track: music, or ambience such as a crackling fire. */
/** A looping background track. `group` is "music" (the default) or "ambience" (the room: faded out for a flight). */
export interface MusicTrack { file: string; volume: number; group?: 'music' | 'ambience' | 'effects' }

/** A sound with its own volume group and volume. */
export interface SoundDecl { file: string; group?: 'music' | 'ambience' | 'effects'; volume?: number }

export interface SceneObjectDef {
  id: string;
  category: string;
  label: string;
  image: string;
  x: number;
  y: number;
  sounds?: { hover?: string; click?: string };
  action?: SceneAction;
  /** Smoke that fills the scene while this object is hovered. */
  haze?: HazeDef;
  /** How strong its hover outline is, as a share of the theme's (1 when not set). */
  outline?: number;
  /**
   * Lights that come up while it is hovered (glow effects, in the scene's pixels), such as
   * eyes that kindle: they fade in over about half a second, live while the pointer stays,
   * and fade out when it leaves.
   */
  hoverLights?: EffectDef[];
  /**
   * Where the camera pushes in when it is clicked, in the scene's pixels: the object's own
   * centre when not set. For an object whose index belongs over another part of the room.
   */
  focus?: [number, number];
}

/**
 * A hover haze: smoke rolls in from the scene's edges while its object is hovered, thickens
 * for `rise` seconds and holds, and clears over `fall` seconds once the pointer leaves. A click
 * hurries it to full over `rush` seconds before the object's action runs. The object itself
 * stays in front of the smoke (`keep`, 0 to 1), and `lights` (glow effects) shine through it.
 */
export interface HazeDef {
  color?: string;
  /** The color in the smoke's folds. */
  deep?: string;
  /** How opaque the smoke is at its thickest (0 to 1). */
  density?: number;
  rise?: number;
  fall?: number;
  rush?: number;
  /** The edges it rolls in from: any of top, bottom, left, right. */
  from?: ('top' | 'bottom' | 'left' | 'right')[];
  /** How far each edge's front reaches at full, as a share of the scene (0.5 meets in the middle). */
  reach?: number;
  /** How fast the smoke drifts (1 = normal). */
  drift?: number;
  /**
   * How opaque the smoke grows while it is held at full (0 to 1), as the camera walks in on its
   * object to a close-up with thicker smoke painted in. The same as `density` when not set.
   */
  hold?: number;
  /** How much the hovered object stays in front of the smoke (0 to 1). A haze with no object to keep (an index's drifting haze) ignores it. */
  keep?: number;
  lights?: EffectDef[];
}

/**
 * What clicking an object does.
 * - enter: push in on it and show the placeholder card (until its category has an index).
 * - index: push in on it and raise the theme's index object for its category.
 */
export type SceneAction =
  | { type: 'enter'; target: string }
  | { type: 'index'; index: string };

/**
 * A card box index (themes/<theme>/indexes/<id>/index.json). Measurements are in the
 * pixels of the art they describe: the box's for box and stack, each divider's own for
 * its tab and plate.
 */
export interface CardBoxDef extends ReaderStyleDef {
  kind: 'cardBox';
  box: { back: string; front: string; frontTop: number };
  dividers: { image: string; bodyTop: number; tab: [number, number]; plate: [number, number, number, number] }[];
  cards: string[];
  stack: {
    centerX: number;
    cardWidth: number;
    frontBottom: number;
    backBottom: number;
    backScale: number;
    maxGap: number;
    minGap: number;
    tilt: number;
    jitter: number;
  };
  label: { color: string; weight: number; fill: number; maxHeight: number; minSize: number };
  fallbackLabel: string;
  paper: string;
  sounds: { open?: string; close?: string; hover?: string; click?: string; turn?: string };
}

/** Where a slot's art sits on the plate and where its title goes, in plate pixels. */
export interface ShelfSlotDef {
  image: string;
  at: [number, number];
  size: [number, number];
  shadow: { image: string; at: [number, number] };
  /**
   * The blank panel the title is set in, in the image's own pixels. `run` is the way the
   * words run: down the spine of an upright book, or across a scroll or a book lying flat.
   */
  /**
   * The blank panel the title fits in, whether it runs down the spine or across it, its ink
   * (gold leaf, bronze leaf, blind-stamped or written), and its face: the display face, or the reading face
   * in italic (`script`).
   */
  title: { rect: [number, number, number, number]; run: 'down' | 'across'; ink: 'gilt' | 'bronze' | 'blind' | 'ink'; face?: 'display' | 'script' };
}

/** The grimoire that rises from the shelf: three paintings and where its pages are. */
export interface BookDef {
  closed: string;
  open: string;
  inside: string;
  /** x of the spine's edge in the closed painting, where the cover turns. */
  hinge: number;
  /** The two page areas inside the ruled borders, in the open painting's pixels: x, y, w, h. */
  pages: [[number, number, number, number], [number, number, number, number]];
  /** Share of the screen height the book stands. */
  height: number;
  /** The reading size on the pages, in the open painting's pixels. */
  fontSize: number;
  /**
   * A journal's opening: the inside of the cover stays on the left of the first spread, with
   * page 1 on the right; the first turn covers it, and turning back to the start shows it again.
   */
  keepInside?: boolean;
  /** The pages' own face (a family of the theme's `fonts`), e.g. a hand for a journal. */
  font?: string;
  /** Room between words in that face, in em. */
  wordSpacing?: number;
}

/**
 * A bookshelf index (themes/<theme>/indexes/<id>/index.json). The plate is a close-up of part
 * of the home painting (`home`: x, y, w, h in the home scene's pixels); every slot is measured
 * on the plate.
 */
export interface ShelfDef extends ReaderStyleDef {
  kind: 'shelf';
  plate: { image: string; size: [number, number]; home: [number, number, number, number] };
  slots: Record<string, ShelfSlotDef>;
  /** Draw order, back to front. */
  layers: string[];
  /** The upright books, left to right: the row that scrolls when it overflows. */
  row: string[];
  /** The plate x range the scrolling row shows in, and the gap between its books. */
  rowClip: [number, number];
  rowGap: number;
  /** Height of the scroll arrows, in plate px: on the shelf's front edge. */
  moreY?: number;
  /** Which slots take collections, which take standalone texts. */
  accepts: { collections: string[]; standalone: string[] };
  /** Preferred slots in order, then the free slots tried before any new book is made. */
  order: { collections: string[]; standalone: string[] };
  fallback: { collections: string[]; standalone: string[] };
  title: { color: string; minSize: number; maxSize: number };
  book: BookDef;
  paper: string;
  sounds: { open?: string; close?: string; hover?: string; click?: string; turn?: string };
  /** Living light on the plate, in plate pixels, from the same library as a scene's effects. */
  effects?: EffectDef[];
}

/**
 * A scroll's art and measurements: a rolled scroll rises, and unrolls downward to show what it
 * carries. Every image shares one frame width, and every measurement is in those pixels.
 */
export interface ScrollArt {
  /** The rolled scroll, in the same frame as the rollers. */
  rolled: { image: string; band: [number, number] };
  /** The top roller: where its roll's bands run (y top, bottom), and where its flap is cut. */
  top: { image: string; band: [number, number]; cut: number };
  /** The bottom roller: its roll's bands, and how many rows at its top fade in over the strip. */
  bottom: { image: string; band: [number, number]; feather: number };
  /** The parchment strip, which repeats downward. */
  strip: { image: string; height: number };
  /** The frame's width, and the written area: its left and right edges inside the gold borders. */
  width: number;
  text: [number, number];
  /** Reading size of what is written on it, in frame pixels. */
  fontSize: number;
}

/**
 * A scroll index (themes/<theme>/indexes/<id>/index.json): the scroll unrolls to show a table
 * of the category's entries by README group.
 */
export interface ScrollDef extends ScrollArt, ReaderStyleDef {
  kind: 'scroll';
  /** The table's columns, with no heading line: the entry field each shows; `merge` gathers a page's variants' values in. */
  columns: { field: string; merge?: boolean }[];
  /** Shown for a fallback section (no README groups) instead of a group row: nothing. */
  fallbackLabel: string;
  paper: string;
  sounds: { open?: string; close?: string; hover?: string; click?: string; turn?: string };
}

/**
 * An orb index (themes/<theme>/indexes/<id>/index.json): a close-up of part of the home painting
 * (`plate.home`: x, y, w, h in the home scene's pixels) with points of light, one for each of the
 * category's systems in its README's order. A system opens on the scroll when its README's index
 * is a grid, and in the book otherwise. Points, effects and haze are in plate pixels.
 */
export interface OrbDef extends ReaderStyleDef {
  kind: 'orb';
  plate: { image: string; size: [number, number]; home: [number, number, number, number] };
  points: {
    /** Where the points are, in the order systems take them. Spare points stay dark. */
    at: [number, number][];
    /** The glow's radius, and how far from a point the pointer still picks it. */
    radius: number;
    hit: number;
    color: string;
    intensity: number;
    /** How much brighter and larger a hovered point glows. */
    flare: number;
  };
  effects?: EffectDef[];
  /** A thin smoke drifting over the plate at a fixed level; null or absent for none. */
  haze?: HazeDef | null;
  scroll: ScrollArt;
  book: BookDef;
  paper: string;
  sounds: { open?: string; close?: string; hover?: string; click?: string; turn?: string };
}

/** One metal of the scroll cases: its four pieces, and the ink and light edge its names are engraved with. */
export interface CaseMetal {
  id: string;
  body: string;
  lid: string;
  pin: string;
  mouth: string;
  ink: string;
  shine: string;
}

/**
 * A scroll-case index (themes/<theme>/indexes/<id>/index.json): one metal case per page, lying
 * on its side in a column, its page's name engraved on its plate. Hovered, its lid swings up on
 * its hinge and the scroll slides out. Every piece shares one frame (`frame`), and every
 * measurement is in its pixels; the column is laid out by the closed case's bounds (`body`),
 * since the frame keeps room around it for the lid and the scroll.
 */
export interface CasesDef extends ReaderStyleDef {
  kind: 'cases';
  frame: [number, number];
  body: [number, number, number, number];
  /** The order the metals take down the column. */
  metals: CaseMetal[];
  /** The lid's pivot. */
  hinge: [number, number];
  /** How far the lid opens, in degrees, and how long it takes. */
  lid: { open: number; ms: number };
  /** The blank plate's inner area, where the name is engraved. */
  nameplate: [number, number, number, number];
  label: { minSize: number; maxSize: number; lines: number };
  /**
   * The scroll inside: its picture and the size it is drawn at, how far it slides out past
   * the mouth, how far below the mouth's middle it rests, the mouth's right edge and middle,
   * how far open the lid must be (0 to 1) before it starts out, and how long it takes.
   */
  scroll: { image: string; scale: number; peek: number; drop: number; mouthRight: number; centerY: number; after: number; ms: number };
  /**
   * A case's width as a share of the screen's; the gap between cases as a share of a case's
   * height; the margins above and below the column, as shares of the screen's height; and the
   * beat between cases as they rise, in milliseconds.
   */
  column: { width: number; gap: number; top: number; bottom: number; stagger: number };
  fallbackLabel: string;
  /** Shown in place of the cases when the category has no pages. */
  emptyLabel: string;
  paper: string;
  sounds: { open?: string; close?: string; hover?: string; click?: string; turn?: string };
}

/** Where the chest stands on screen: no wider or taller than these shares of the screen, its feet this far down it. */
export interface ChestPlace { width: number; height: number; bottom: number }

/**
 * A chest that waits closed, hopping now and then, and opens on a click to the category's
 * whole list (chest.ts). Both pictures share one canvas, so the box stays put when the closed
 * picture is swapped for the open one under the flash; every position is in their pixels.
 */
export interface ChestDef extends ReaderStyleDef {
  kind: 'chest';
  closed: string;
  open: string;
  /** The bottom centre of the box, where its feet stand: the point it is placed, hops and rocks by. */
  anchor: [number, number];
  /** The seam under the closed lid: left end, height, right end. */
  seam: [number, number, number];
  /** Where the light rises from in the open chest. */
  mouth: [number, number];
  /** Waiting to be opened, in the middle; and settled low while its list is open. */
  waiting: ChestPlace;
  settled: ChestPlace;
  /**
   * The idle hops and rattles: seconds between them (a random time in the range), how many
   * times more often while hovered, how high a hop goes and how far a rattle rocks (art pixels
   * and degrees), and how long each lasts.
   */
  idle: { every: [number, number]; hover: number; hop: number; rattle: number; hopMs: number; rattleMs: number };
  /** Opening: the last big rattle, the burst (the pictures swap at its peak, `swapAt` of the way through), the settle. */
  opening: { rattleMs: number; rattle: number; burstMs: number; swapAt: number; settleMs: number };
  /** Closing: rising back to the middle, then a smaller flash (`flash` of the burst's strength) that swaps back. */
  closing: { riseMs: number; flashMs: number; flash: number };
  /**
   * Its light: the seam's and the open chest's colour, the burst's colour, the seam's and the
   * open glow's strength, the glow's breathing period in seconds, and the burst's size as a
   * share of the chest's width.
   */
  light: { color: string; burst: string; seam: number; pulse: number; period: number; bloom: number };
  fallbackLabel: string;
  /** Shown in place of the chest's hopping when the category has no pages. */
  emptyLabel: string;
  paper: string;
  /** `rise` as it comes up; `open` as its lid bursts open and `close` as it closes and as it sinks away. */
  sounds: { rise?: string; open?: string; close?: string; hover?: string; click?: string; turn?: string };
}

/**
 * The words on a drawer's card: colour and weight; `pad`, the margin kept clear inside the
 * card on every side, as a share of its height; `maxHeight`, the tallest a one-line label may
 * be, as a share of the space inside the margin; `minSize`, the smallest it may get, as a share
 * of the card's height (a longer name then takes two lines, then an ellipsis).
 */
export interface CabinetLabelDef { color: string; weight: number; pad: number; maxHeight: number; minSize: number }

/**
 * A cabinet of drawers, one for each of the category's sections, that slide out under the
 * pointer and open its list (cabinet.ts). The cabinet picture has every drawer's place empty;
 * one drawer picture is drawn into each place, with the section's name on its card. Every
 * position is in the cabinet picture's pixels, except `card`, in the drawer picture's.
 */
export interface CabinetDef extends ReaderStyleDef {
  kind: 'cabinet';
  cabinet: string;
  drawer: string;
  /** The open top of a pulled-out drawer (its walls and inside), shown above its front. */
  inside: string;
  /** Every drawer's place (x, y, width, height), row by row: as many drawers as it shows, at most. */
  drawers: [number, number, number, number][];
  /** Drawers to a row. */
  columns: number;
  /** The blank card on the drawer's front (x, y, width, height). */
  card: [number, number, number, number];
  /** Where the cabinet stands on screen (as the chest). */
  place: ChestPlace;
  /**
   * A drawer sliding out: at full stretch its front drops `drop` pixels and grows by `grow` of
   * its size; hovered it comes `hover` of the way, opened all the way; `rate` is how quickly it
   * follows (per second); `shadow` darkens what it hangs over.
   */
  slide: { drop: number; grow: number; hover: number; rate: number; shadow: number };
  /** Opening: the drawer pulls out in `pullMs`; while the list is open the cabinet dims by `dim`. */
  opening: { pullMs: number; dim: number };
  label: CabinetLabelDef;
  fallbackLabel: string;
  /** Shown above the cabinet when the category has no pages. */
  emptyLabel: string;
  paper: string;
  /** `rise` as it comes up; `hover` as a drawer slides out; `open` as one is pulled; `close` as it shuts and as the cabinet sinks away. */
  sounds: { rise?: string; open?: string; close?: string; hover?: string; click?: string; turn?: string };
}

/** The flight from the home scene's window up into the sky (sky.ts, vista.ts). Positions are in the vista's pixels. */
export interface FlightDef {
  /**
   * The view the flight ends on, fitted to the screen as a scene is: `size` is the vista's area
   * from its top-left corner that may show, `core` the part always shown (the sky's 16:9 middle).
   */
  view: { size: [number, number]; core: Rect };
  /** How fast each vista layer slides as the camera rises, by layer id (1 when not named: the sky). */
  depths?: Record<string, number>;
  /** Where the moon ends up, and how big: its centre and width. */
  moon?: { at: [number, number]; size: number };
  /** How far past just covering the screen the push through the window goes (1.08 when not set). */
  through?: number;
  /** The push through the window and the rise into the sky, in milliseconds; Back takes `back` of each. */
  pushMs?: number;
  riseMs?: number;
  back?: number;
  /** Over which part of the push (0 to 1) the window's own stars fade out. */
  starsFade?: [number, number];
}

/** The natal chart's look and where its data is (sky.ts, chart/). Sizes are shares of `radius`. */
export interface ChartDef {
  /** Where the chart is: a category's folder, and the chart's id there. */
  source: { category: string; folder: string; id: string };
  /**
   * The pages a click on the wheel opens, from folders of the chart's category: a sign's page
   * found by its title (the sign's name in `signs`), a house's by a number field (`field`, 1 to 12).
   * Without it, or with no such page, the sign or house only lights.
   */
  pages?: { signs?: { folder: string }; houses?: { folder: string; field: string } };
  center: [number, number];
  radius: number;
  /** Radii as shares of `radius`: the sign band's inner edge, the tick ring, the glyphs, the ℞, the house numerals, the inner circle where aspect lines end. */
  rings: { band: number; ticks: number; glyphs: number; retrograde: number; numerals: number; inner: number };
  /**
   * The glyph font, by family. Its files are the theme's (theme.json `fonts`, registered at
   * startup, so pages opened from anywhere have the glyphs); files given here are added too.
   */
  font: { family: string; files?: FontFileDef[] };
  /** The twelve signs from 0° Aries: name, glyph and element. */
  signs: { name: string; glyph: string; element: string }[];
  elements: Record<string, string>;
  /** Body and angle id → glyph. A body with no glyph is drawn as a small star. */
  glyphs: Record<string, string>;
  retrograde: string;
  /** The four axis labels, drawn just inside the sign band. */
  axes: { ac: string; dc: string; mc: string; ic: string };
  /** Aspect colors by kind; the kinds to leave out; the sources to draw (every source when not set). */
  aspects: { colors: Record<string, string>; skip?: string[]; sources?: string[]; width: number; rest: number; lit: number; dim: number };
  /**
   * Lines: color, widths (px at the chart's size), and how bright at rest. `glow`: soft halos
   * drawn under every line, each `width` times the line's width at `alpha` (none when not set).
   */
  line: { color: string; width: number; axis: number; alpha: number; band: string; bandAlpha: number; glow?: { width: number; alpha: number }[] };
  /** The bodies' glyphs, their ℞ and the star for a body with no glyph (the line color when not set). */
  glyphColor?: string;
  /** A hovered glyph (body, sign or house numeral): how much it grows, and its glow in its own color. */
  hoverGlyph?: { grow: number; glow: number; alpha: number };
  /** Glyph sizes as shares of `radius`, and the spread's smallest gap in degrees. */
  glyphSize: number;
  signSize: number;
  numeralSize: number;
  minGap: number;
  /** The glow on a hovered sign or house. */
  segmentGlow: { color: string; alpha: number };
  /**
   * A whole group lit at once (a cartouche link hovered): what is outside it dims to `dim`, its
   * lines brighten by `boost` (added light, 0 to 1), and its glyphs glow, growing by `grow`.
   */
  group?: { dim: number; boost: number; grow: number };
  emptyLabel: string;
  /** The draw-in, in milliseconds: rings, signs, bodies, aspects. */
  drawIn: { rings: number; signs: number; bodies: number; aspects: number };
}

/** Something in the sky that lights up under the pointer (sky.ts). Positions are in the view's pixels. */
export type SkyObjectDef =
  | {
    id: string; category: string; label: string; kind: 'star';
    at: [number, number]; hit: number;
    /** The glow and the four-pointed rays laid over the painted star while hovered. */
    glow: { radius: number; color: string; intensity: number };
    rays: { size: number; color: string; intensity: number };
    labelAt: [number, number];
    /** What a click opens: the folder's README on the side scroll, or in the journal. */
    opens?: SkyOpens;
  }
  | {
    id: string; category: string; label: string; kind: 'constellation';
    stars: Record<string, [number, number, number]>; // x, y, size
    lines: [string, string][];
    color: string;
    /** How bright the lines and stars are at rest and hovered (0 to 1), and how much the stars swell. */
    rest: { line: number; star: number };
    hover: { line: number; star: number; swell: number };
    /** How far around the stars the pointer still picks it. */
    margin: number;
    labelAt: [number, number];
    opens?: SkyOpens;
  };

/** What a sky object opens on a click: its folder's README on the side scroll or in the journal. */
export type SkyOpens = 'sideScroll' | 'journal';

/**
 * The slim scroll that opens from the sides (sidescroll.ts). Its three paintings are as tall
 * as `height`; every measure is in their pixels. `band` is the parchment's rows; `under` how far
 * the strip runs under each roller; `inset` how wide each roller is up to where its parchment
 * shows; `minSheet` the least strip it opens to (under the rollers included); `maxWidth` the
 * most of the screen the whole scroll may take. The row: `pad` on each side, `row` its top
 * from the band's, `picture` and `gap` its cards; `title` the title's place from the
 * parchment's corner. `scale` is the art's size at 1920×1080.
 */
export interface SideScrollDef {
  left: string; right: string; strip: string;
  height: number;
  band: [number, number];
  under: number;
  inset: [number, number];
  scale: number;
  minSheet: number;
  maxWidth: number;
  pad: number;
  title: [number, number];
  row: number;
  fontSize: number;
  picture: number;
  gap: number;
  riseMs?: number;
  openMs?: number;
  sounds?: { open?: string; turn?: string; close?: string; click?: string };
}

/** The journal a sky object opens: a book (popbook.ts), with its sounds. */
export interface JournalDef extends BookDef {
  sounds?: { open?: string; turn?: string; close?: string; click?: string };
}

/**
 * The sky (themes/<theme>/indexes/<id>/index.json): the flight out of the home scene's window
 * into the sky, the natal chart drawn there, and the things in the sky that light up. Every
 * position is in the vista's pixels (the end sky's own).
 */
export interface SkyDef extends ReaderStyleDef {
  kind: 'sky';
  /** The theme's cursor set worn in the sky, from the window on (cursor.ts); none keeps the room's. */
  cursor?: string;
  flight: FlightDef;
  /** Living light over the sky once arrived, from the scene effects' library. */
  effects?: EffectDef[];
  chart: ChartDef;
  objects: SkyObjectDef[];
  /** Places kept empty for what comes later; nothing is drawn there. */
  reserved?: { id: string; rect: [number, number, number, number] }[];
  /** The lettering of the hover labels: starlight, with no plaque. */
  labelStyle: { size: number; color: string; glow: string };
  /** `flyUp` and `flyBack` play through the flight up and back; the room's ambience crosses over with them through the window. */
  sounds: { hover?: string; back?: string; open?: string; flyUp?: string; flyBack?: string };
  /** The buttons under the chart, by what they open, with their centres in the view's pixels. */
  buttons?: { opens: 'aspects' | 'report'; label: string; at: [number, number] }[];
  /** The stone tablets the buttons raise (tablet.ts). */
  tablets?: TabletsDef;
  /** The card a body's glyph opens: its reader look by the element of the body's sign, and its size. */
  bodyCard?: BodyCardDef;
  /**
   * Whether the category's folders are read apart: a link into one of its pages lists that
   * folder's pages, under the folder's name (place.ts).
   */
  subcategories?: boolean;
  /** The starlight cartouche: the birth details and the links into the category's folders (cartouche.ts). */
  cartouche?: CartoucheDef;
  /** The scroll an object opens with `opens: "sideScroll"`. */
  sideScroll?: SideScrollDef;
  /** The journal an object opens with `opens: "journal"`. */
  journal?: JournalDef;
}

/** A link on the cartouche: the folder it opens, its words, and what it lights on the chart while under the pointer. */
export interface CartoucheLinkDef { category: string; label: string; lights?: 'signs' | 'bodies' | 'houses' }

/**
 * The cartouche, drawn in the chart's starlight. `art` is its line art (an SVG beside the
 * index: stroked paths, sparkles and dots); `at` its centre and `width` its width, in the
 * view's pixels. Boxes are [x, y, w, h] in the art's own pixels; type sizes in the view's.
 */
export interface CartoucheDef {
  art: string;
  at: [number, number];
  width: number;
  line?: { width?: number; alpha?: number; starAlpha?: number; starHalo?: number; haloAlpha?: number };
  /** From the start of the chart's draw-in: a pause, the frame traced top down, then the plaque, then the words fade in. */
  trace: { delayMs: number; ms: number; plaqueMs: number; fadeMs: number };
  /** The slow breathing of its light: seconds per breath, and how deep (0 to 1). */
  pulse: { period: number; depth: number };
  /** The birth details: the box inside the plaque, the type, and how many parts of the place to show. */
  plaque: { box: [number, number, number, number]; size: number; lineHeight: number; minSize: number; placeParts: number };
  /** The links: their box, the most room between their centres, the type, the dashes, how many at most, and the theme's own, in order. */
  links: {
    box: [number, number, number, number];
    pitch: number;
    size: number;
    minSize: number;
    spacing: number;
    dash: { length: number; gap: number };
    max: number;
    list: CartoucheLinkDef[];
  };
}

/** The look of the carving on the tablets: the cut's ink, its edges, the stone, and how faded the pigment is (0 = plain stone, 1 = full color). */
export interface CarveDef {
  ink: string; light: string; dark: string; stone: string; pigment: number;
  /** The fill of the points' diamonds in the grid (the dark edge color when not set). */
  well?: string;
}

/** A tablet's art: the picture, its size, and the face (inside the border) where its content goes, in the art's pixels. */
export interface TabletArtDef { image: string; size: [number, number]; face: [number, number, number, number] }

/** An aspect kind on the tablets: its glyph and its name. */
export interface AspectKindDef { glyph: string; name: string }

export interface TabletsDef {
  /** The rise and the fall, in ms; the dust shimmer's number of motes (0 for none). */
  rise: { ms: number; fallMs: number; shimmer: number };
  carve: CarveDef;
  /** Body text and headings, in the art's pixels. */
  type: { body: number; heading: number; title: number };
  /** The aspect kinds the grids know, in the key's order. */
  aspectKinds: Record<string, AspectKindDef>;
  /** The grid's keys: the aspects key's title and note, the point groups (by chart id, at their places in grid units), and where the rest go. */
  keys: { aspects: string; note: string; groups: { title: string; ids: string[]; at: [number, number] }[]; other: { title: string; at: [number, number] } };
  aspects: TabletArtDef & { sources?: string[] };
  report: TabletArtDef & { lead: string[]; synastryTitle: string; chartShare: number; gridShare: number };
}

export interface BodyCardDef {
  /** Element → reader look (theme.json looks). */
  looks: Record<string, string>;
  /** Width in CSS pixels, and the most of the screen's height it may take before it scrolls. */
  width: number;
  maxHeight: number;
}

export type IndexDef = CardBoxDef | ShelfDef | ScrollDef | OrbDef | CasesDef | ChestDef | CabinetDef | SkyDef;

export interface EffectDef {
  type: 'glow' | 'flame' | 'smoke' | 'twinkle' | 'particles' | 'shimmer' | 'swirl';
  layer: 'back' | 'front';
  x: number;
  y: number;
  [key: string]: unknown;
}

export interface SceneDef {
  id: string;
  size: [number, number];
  core: Rect;
  background: string;
  objects: SceneObjectDef[];
  effects: EffectDef[];
  /** A view behind the painting, seen through a cut-away part of it (a window), that the camera can fly into. */
  vista?: VistaDef;
  /** The grimoire's own title, written in light over the scene when home first opens and when its book is hovered (title.ts). */
  title?: TitleDef;
}

/**
 * The grimoire's title written in light (title.ts). A hand (a font, never shown as text: it only
 * gives the letters' shapes) writes the .grim's title inside `box`; the light's look, the run's
 * timing and its sounds are all here. A title the hand can't write (longer than `maxLength`, or
 * with a character its font lacks) is simply not written. Everything but `font` and `box` has
 * a default.
 */
export interface TitleDef {
  /** The hand: a TrueType or OpenType file (relative to the theme's folder) and the family name it is loaded under. */
  font: { file: string; family: string };
  /** The largest the title's ink may be, in scene pixels: x, y, width, height. A title grows until it touches the width or the height, centred in the box. */
  box: [number, number, number, number];
  /** The most characters (spaces count) a title may have and still be written. */
  maxLength?: number;
  /** Texture pixels per scene pixel: how finely the light is drawn. */
  resolution?: number;
  /** Room left round the ink for the glow, the motes and the sway, in scene pixels. */
  padding?: number;
  /** Seconds the pen writes, the title holds, and it dissolves. */
  timing?: { write?: number; hold?: number; dissolve?: number };
  /** The light's colors: the white-hot core, the gold of the ink, the amber glow and the faint moonlit fringe. */
  colors?: { core?: string; gold?: string; amber?: string; moon?: string };
  /** How strongly each part of the light shines (core, ink, close glow, middle glow, wide glow, moonlit fringe). */
  light?: { core?: number; ink?: number; near?: number; middle?: number; wide?: number; moon?: number };
  /** The glows' reach, in scene pixels (near, middle, wide). */
  glow?: { near?: number; middle?: number; wide?: number };
  /** The motes of light clinging to and drifting off the strokes. */
  motes?: { count?: number; rate?: number; size?: number; rise?: number };
  /** How many four-point stars flare on the flourishes' ends, and their size in scene pixels. */
  stars?: { count?: number; size?: number };
  /** Threads of light rising from the letters while the title holds. */
  wisps?: { count?: number; height?: number };
  /** How far (scene pixels) the letters sway as a slow ripple runs through them. */
  sway?: number;
  /** The pen of light's size, in scene pixels. */
  pen?: number;
  /** Where the motes that rise up the beam at the start come from and how high the beam is, in scene pixels: x, from y, to y. */
  beam?: [number, number, number];
  /** Sounds (theme sound names) as the writing begins and as the title begins to dissolve. */
  sounds?: { write?: string; dissolve?: string };
  /**
   * The book that brings the title back: a polygon in scene pixels. Entering it replays the
   * title (never while a run is going), and its `lights` (glow effects) come up softly while
   * the pointer stays: no outline, label, sound or click of its own.
   */
  book?: { hit: [number, number][]; lights?: EffectDef[] };
}

/** One picture of a vista, back to front: where its top-left sits, in the vista's pixels. */
export interface VistaLayerDef { id: string; image: string; at: [number, number] }

/**
 * The view behind a scene's painting (vista.ts). The vista has its own pixels: `at` is where
 * its top-left sits in the scene, `scale` how many scene pixels one vista pixel is.
 */
export interface VistaDef {
  at: [number, number];
  scale: number;
  size: [number, number];
  /** The cut-away part of the painting the camera pushes through, in scene pixels: x, y, w, h. */
  opening: [number, number, number, number];
  layers: VistaLayerDef[];
  /** What shows in the opening if the vista can't load (and while it loads), in scene pixels. */
  fallback?: { image: string; at: [number, number] };
  /** The scene's own stars in the opening, in scene pixels, drawn just over the layer `over`, with their twinkle. */
  stars?: { image: string; at: [number, number]; over: string; twinkle?: EffectDef };
  /** The moon: its centre and width at home, in vista pixels, drawn just over the layer `over`. */
  moon?: { image: string; at: [number, number]; size: number; over: string };
}
