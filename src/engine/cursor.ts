// The theme's own cursors: each set holds a picture for the plain pointer, one for something
// that takes a click, and one for the moment it is pressed. They are real system cursors (CSS
// `cursor` values on the page), so they never lag the hand. Which set shows follows the scene,
// never the thing under the pointer: the room's set everywhere in the room, a sky's own set
// in the sky, readers included. Set names are the theme's; the decoder knows none of them.
//
// The page reads three custom properties: `--cur-default`, `--cur-interact` and, while a button
// is held, `--cur-interact` turns to the pressed picture. ui.css builds those from the
// `--cur-set-*` values written here, with the system's own cursors as the fallback, so a theme
// with no cursors (or one whose value the page refuses) looks as it always did.

/** One set: the theme's picture files, from the theme's folder; each has an `@2x` copy beside it. */
export interface CursorSetDef { default: string; interact: string; pressed: string }

/** A theme's cursors: the pictures' size and shared click point (in 1x pixels), the sets, and the room's set. */
export interface CursorsDef {
  size: number;
  hotspot: [number, number];
  sets: Record<string, CursorSetDef>;
  room: string;
}

const PICTURES = ['default', 'interact', 'pressed'] as const;
type Picture = (typeof PICTURES)[number];
/** What each picture falls back to: the system cursor it stands in for. */
const SYSTEM: Record<Picture, string> = { default: 'default', interact: 'pointer', pressed: 'pointer' };

const isFile = (v: unknown): v is string => typeof v === 'string' && /\.png$/i.test(v) && !/["'()\\\s]/.test(v);

/**
 * The theme's `cursors` block, checked: null (no themed cursors) if it is missing or any part
 * is wrong, with the reason, so one bad set never shows half a theme. The click point must lie
 * inside the picture.
 */
export function cleanCursors(raw: unknown): { def: CursorsDef | null; problem: string | null } {
  if (raw === undefined || raw === null) return { def: null, problem: null };
  const fail = (problem: string) => ({ def: null, problem });
  if (typeof raw !== 'object') return fail('cursors is not an object');
  const o = raw as Record<string, unknown>;
  const size = o.size;
  if (typeof size !== 'number' || !Number.isInteger(size) || size < 8 || size > 128) return fail('size must be a whole number from 8 to 128');
  const h = o.hotspot;
  if (!Array.isArray(h) || h.length !== 2 || !h.every((n) => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n < size)) {
    return fail('hotspot must be two whole numbers inside the picture');
  }
  if (!o.sets || typeof o.sets !== 'object') return fail('sets is missing');
  // No prototype: a set named like one of Object's own ("constructor") is only ever a set.
  const sets: Record<string, CursorSetDef> = Object.create(null);
  for (const [id, s] of Object.entries(o.sets as Record<string, unknown>)) {
    const so = (s && typeof s === 'object' ? s : {}) as Record<string, unknown>;
    for (const p of PICTURES) if (!isFile(so[p])) return fail(`set "${id}" has no ${p} picture (a .png)`);
    sets[id] = { default: so.default as string, interact: so.interact as string, pressed: so.pressed as string };
  }
  if (!Object.keys(sets).length) return fail('sets is empty');
  if (typeof o.room !== 'string' || !Object.hasOwn(sets, o.room)) return fail('room must name one of the sets');
  return { def: { size, hotspot: [h[0], h[1]], sets, room: o.room }, problem: null };
}

/** A picture's high-DPI copy: `cursors/x.png` -> `cursors/x@2x.png`. */
export const twoX = (file: string): string => file.replace(/\.png$/i, '@2x.png');

/**
 * The CSS value of one picture: the 1x and 2x files (or the 1x file alone, `sharp` false), the
 * click point, and the system cursor if the picture can't load.
 */
export function cursorValue(base: string, file: string, hotspot: [number, number], fallback: string, sharp = true): string {
  const img = sharp ? `image-set(url("${base}${file}") 1x, url("${base}${twoX(file)}") 2x)` : `url("${base}${file}")`;
  return `${img} ${hotspot[0]} ${hotspot[1]}, ${fallback}`;
}

/**
 * Each picture's CSS value for a set: both copies if the page takes them, else the 1x pictures
 * alone, else the system cursors. A set never mixes the two kinds of value.
 */
export function setValues(def: CursorsDef, id: string, base: string, supports: (v: string) => boolean): Record<Picture, string> {
  const set = def.sets[id];
  for (const sharp of [true, false]) {
    const out = { ...SYSTEM };
    let ok = true;
    for (const p of PICTURES) {
      const v = cursorValue(base, set[p], def.hotspot, SYSTEM[p], sharp);
      if (!supports(v)) { ok = false; break; }
      out[p] = v;
    }
    if (ok) return out;
  }
  return { ...SYSTEM };
}

/** The set a scene wears: its own when the theme has it, else the room's. */
export function setFor(def: CursorsDef, wanted: string | undefined | null): string {
  return wanted && Object.hasOwn(def.sets, wanted) ? wanted : def.room;
}

/**
 * Something under the pointer takes a click (on) or nothing does (off). Every scene's hover
 * calls this; the page shows `--cur-interact` while it is on.
 */
export function pointCursor(on: boolean, doc: Document = document): void {
  if (on) doc.body.dataset.point = '';
  else delete doc.body.dataset.point;
}

/** The theme's cursors on the page: which set shows, and the pressed picture while a button is held. */
export class Cursors {
  private current: string | null = null;
  private readonly unhook: () => void;

  constructor(
    private readonly doc: Document,
    readonly def: CursorsDef | null,
    private readonly base: string,
    private readonly supports: (v: string) => boolean = (v) => CSS.supports('cursor', v),
  ) {
    const body = doc.body;
    const win = doc.defaultView!;
    const down = (e: PointerEvent) => { if (e.button === 0) body.classList.add('pressing'); };
    const up = (e: PointerEvent) => { if (e.button === 0) body.classList.remove('pressing'); };
    const release = () => body.classList.remove('pressing');
    win.addEventListener('pointerdown', down, true);
    win.addEventListener('pointerup', up, true);
    win.addEventListener('pointercancel', release, true);
    win.addEventListener('blur', release);
    this.unhook = () => {
      win.removeEventListener('pointerdown', down, true);
      win.removeEventListener('pointerup', up, true);
      win.removeEventListener('pointercancel', release, true);
      win.removeEventListener('blur', release);
    };
    if (def) this.use(def.room);
  }

  /** The set showing now (null with no themed cursors). */
  get set(): string | null { return this.current; }

  /** Shows a set: a name the theme lacks (or none) shows the room's. */
  use(wanted: string | null | undefined): void {
    if (!this.def) return;
    const id = setFor(this.def, wanted);
    if (id === this.current) return;
    this.current = id;
    const v = setValues(this.def, id, this.base, this.supports);
    const s = this.doc.documentElement.style;
    s.setProperty('--cur-set-default', v.default);
    s.setProperty('--cur-set-interact', v.interact);
    s.setProperty('--cur-set-pressed', v.pressed);
  }

  /** Back to the room's set. */
  room(): void { if (this.def) this.use(this.def.room); }

  destroy(): void {
    this.unhook();
    this.doc.body.classList.remove('pressing');
  }
}
