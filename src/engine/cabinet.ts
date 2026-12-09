// A cabinet index: an apothecary cabinet that rises over the softened room with one drawer for
// each of the category's sections, its name on the drawer's card. A drawer slides part way out
// under the pointer (or the arrow keys) and back when left; clicked, it pulls all the way out
// and the section's list rises from it. Back sinks the list into the drawer it came from, and
// the drawer slides shut. Drawers no section uses stay shut, with blank cards, and do nothing.
//
// The cabinet is always in one of four states (waiting, opening, open, closing), and only a
// waiting one takes a drawer. Its motion (CabinetMotion) is plain numbers on its own clock, so
// it can be tested without drawing; the Cabinet draws it. The art and every measurement come
// from the theme (indexes/<id>/index.json); nothing here knows which category it shows.
import { Application, Assets, Container, Sprite, Texture } from 'pixi.js';
import type { CabinetDef, CabinetLabelDef, ChestPlace, ThemeDef } from './types';
import type { IndexSection } from './grimoire';
import { AlphaHitMask } from './hit';
import type { ThemeAudio } from './audio';
import { softDot } from './textures';
import { fitName } from './cardbox';
import { pointCursor } from './cursor';

export type CabinetState = 'waiting' | 'opening' | 'open' | 'closing';
export type Rect = [number, number, number, number];

/**
 * What a drawer click or a Back does in each state: a waiting cabinet opens the drawer or is
 * left; an open one closes (its reader's own steps come first: page, then list); while a
 * drawer opens or closes a Back waits for the move to end, and a click is ignored.
 */
export function cabinetInput(state: CabinetState, input: 'pick' | 'back'): 'open' | 'leave' | 'close' | 'queue' | 'ignore' {
  if (state === 'waiting') return input === 'pick' ? 'open' : 'leave';
  if (state === 'open') return input === 'back' ? 'close' : 'ignore';
  return input === 'back' ? 'queue' : 'ignore';
}

/**
 * Which drawer each section gets: rows fill left to right, top to bottom; a last row of one
 * sits in the middle, any other last row starts at the left like the rows above it. Only as
 * many sections as there are drawers get one. Returns the drawer index for each section.
 */
export function cabinetSlots(count: number, columns: number, drawers: number): number[] {
  const n = Math.max(0, Math.min(count, drawers));
  const cols = Math.max(1, columns);
  const out: number[] = [];
  const full = Math.floor(n / cols) * cols;
  for (let i = 0; i < full; i++) out.push(i);
  const rest = n - full;
  if (rest === 1) out.push(full + Math.floor((cols - 1) / 2));
  else for (let i = 0; i < rest; i++) out.push(full + i);
  return out.filter((d) => d < drawers);
}

/**
 * The sections that get a drawer: every named group, or the one fallback section of a category
 * whose README names no groups. Pages the README misses (the unnamed section after the groups)
 * get none; they are in every drawer's "all" view.
 */
export function drawerSections(sections: IndexSection[]): IndexSection[] {
  return sections.filter((s) => s.kind !== 'ungrouped' && s.entries.length > 0);
}

/** How a label is drawn: its size, and its lines (one, or two for a long name). */
export interface LabelText { lines: string[]; shortened: boolean }
export interface LabelFit { size: number; texts: Map<string, LabelText> }

/**
 * The words for every drawer's card, measured with the real font (`measure` gives a text's
 * width at a size). One size for all: the largest at which every name fits on one line inside
 * the card's margin, no taller than `maxHeight` of it. Below `minSize`, the size stops at the
 * minimum and a name still too wide goes to two lines (broken at a space, as evenly as it can);
 * failing that it is shortened with an ellipsis. Only the card is ever shortened.
 */
export function fitLabels(names: string[], card: [number, number], label: CabinetLabelDef, measure: (text: string, size: number) => number): LabelFit {
  const [cw, ch] = card;
  const pad = ch * label.pad;
  const w = Math.max(1, cw - 2 * pad), h = Math.max(1, ch - 2 * pad);
  const max = Math.max(1, h * label.maxHeight);
  const min = Math.min(max, Math.max(4, ch * label.minSize));
  const one = (n: string, s: number) => measure(n, s) <= w;
  let size = max;
  while (size > min && !names.every((n) => one(n, size))) size -= 0.25;
  size = Math.max(size, min);
  const texts = new Map<string, LabelText>();
  for (const name of names) {
    if (one(name, size)) { texts.set(name, { lines: [name], shortened: false }); continue; }
    // Two lines, when both fit across and stacked inside the margin.
    let best: string[] | null = null;
    let bestWidth = Infinity;
    if (2 * size * 1.08 <= h) {
      const words = name.split(' ');
      for (let i = 1; i < words.length; i++) {
        const a = words.slice(0, i).join(' '), b = words.slice(i).join(' ');
        const wa = measure(a, size), wb = measure(b, size);
        if (wa <= w && wb <= w && Math.max(wa, wb) < bestWidth) { best = [a, b]; bestWidth = Math.max(wa, wb); }
      }
    }
    if (best) texts.set(name, { lines: best, shortened: false });
    else texts.set(name, { lines: [fitName({ measureText: (t: string) => ({ width: measure(t, size) }) as TextMetrics }, name, w)], shortened: true });
  }
  return { size, texts };
}

/**
 * Where a drawer is drawn `out` of the way out (0 shut, 1 all the way): its front, which drops
 * and grows, and the open top shown between its place's top edge and the front's top.
 */
export function drawerShape(place: Rect, out: number, slide: CabinetDef['slide']): { front: Rect; inside: Rect | null; drawn: Rect } {
  const [x, y, w, h] = place;
  const a = Math.min(1, Math.max(0, out));
  const s = 1 + slide.grow * a;
  const W = w * s, H = h * s;
  const fx = x + (w - W) / 2;
  const fy = y + slide.drop * a - (H - h);
  const top = Math.min(y, fy);
  const inside: Rect | null = fy - y > 0.5 ? [fx, y, W, fy - y] : null;
  return { front: [fx, fy, W, H], inside, drawn: [Math.min(x, fx), top, Math.max(w, W), fy + H - top] };
}

const inRect = (r: Rect, px: number, py: number) => px >= r[0] && px < r[0] + r[2] && py >= r[1] && py < r[1] + r[3];

/**
 * The drawer under a point (cabinet pixels), or null. Hover follows each drawer's place, the
 * rectangle it shuts into, which never moves, so a drawer can't slide away from the pointer
 * and back. In order: (1) the hovered drawer keeps the hover while the point is on its place
 * or on what is drawn of it; (2) a drawer that is out, drawn over its neighbour, takes the
 * point where it is drawn, the one drawn on top first; (3) the drawer whose place it is.
 * Drawers that can't be picked (blank ones) never are. The rails between places pick nothing.
 * This is the hover; a click takes what is seen (clickDrawer).
 */
export function pickDrawer(px: number, py: number, places: Rect[], outs: number[], usable: (i: number) => boolean, hovered: number | null, slide: CabinetDef['slide']): number | null {
  if (hovered !== null && usable(hovered) && (inRect(places[hovered], px, py) || inRect(drawerShape(places[hovered], outs[hovered] ?? 0, slide).drawn, px, py))) return hovered;
  for (const i of drawOrder(outs).reverse()) {
    if ((outs[i] ?? 0) > 0.02 && usable(i) && inRect(drawerShape(places[i], outs[i], slide).drawn, px, py)) return i;
  }
  for (let i = 0; i < places.length; i++) if (usable(i) && inRect(places[i], px, py)) return i;
  return null;
}

/**
 * The drawer a click lands on: the one seen there, whatever is hovered. Hover keeps its drawer
 * steady (pickDrawer's first rule), but while one drawer slides back as another is chosen (by
 * the keyboard, say), the one drawn on top at the point is the one clicked: the drawn drawers
 * top first, then the places.
 */
export function clickDrawer(px: number, py: number, places: Rect[], outs: number[], usable: (i: number) => boolean, slide: CabinetDef['slide']): number | null {
  return pickDrawer(px, py, places, outs, usable, null, slide);
}

/** The order drawers are drawn in: the furthest out last, on top (ties keep their places' order). */
export function drawOrder(outs: number[]): number[] {
  return outs.map((o, i) => [o, i] as const).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(([, i]) => i);
}

/**
 * The drawer the arrow keys move to from `from` among the used ones (`used`, drawer indexes in
 * reading order): left and right go back and forth through them; up and down go to the
 * nearest one in the row above or below. With none chosen yet, any arrow chooses the first.
 */
export function stepDrawer(from: number | null, key: 'left' | 'right' | 'up' | 'down', used: number[], columns: number): number | null {
  if (!used.length) return null;
  if (from === null || !used.includes(from)) return used[0];
  const i = used.indexOf(from);
  if (key === 'left') return used[Math.max(0, i - 1)];
  if (key === 'right') return used[Math.min(used.length - 1, i + 1)];
  const row = Math.floor(from / columns), col = from % columns;
  const rows = used.map((d) => Math.floor(d / columns));
  const target = key === 'up' ? Math.max(-1, ...rows.filter((r) => r < row)) : Math.min(Infinity, ...rows.filter((r) => r > row));
  if (!Number.isFinite(target) || target < 0) return from;
  const there = used.filter((d) => Math.floor(d / columns) === target);
  return there.reduce((a, b) => (Math.abs((b % columns) - col) < Math.abs((a % columns) - col) ? b : a));
}

/** Where the cabinet stands for a screen: its scale, and the screen point of its bottom centre. */
export function cabinetPlacement(screen: { w: number; h: number }, size: [number, number], place: ChestPlace): { scale: number; x: number; y: number } {
  const scale = Math.min((screen.w * place.width) / size[0], (screen.h * place.height) / size[1]);
  return { scale, x: screen.w / 2, y: screen.h * place.bottom };
}

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

interface Tween { elapsed: number; ms: number; fn: (k: number) => void; done: () => void }

/** What the Cabinet draws each frame. */
export interface CabinetFrame {
  /** How far out each drawer is, 0 to 1. */
  outs: number[];
  /** How much the cabinet is dimmed behind its open list, 0 to 1. */
  dim: number;
}

/**
 * The cabinet's states and drawers on its own clock, with no drawing: the hover (only while it
 * waits on screen), and the timed pull and push of the drawer that opens. `tick` moves it on
 * and returns what to draw.
 */
export class CabinetMotion {
  state: CabinetState = 'waiting';
  /** Whether a drawer may be hovered and opened: true while the cabinet waits on screen. */
  active = false;
  private outs: number[];
  private hovered: number | null = null;
  private opened: number | null = null;
  private dimLevel = 0;
  private tweens: Tween[] = [];
  private held: number | null = null; // the drawer a timed move drives (the others follow the hover)
  private generation = 0; // a reset ends any move under way, so its later steps never start

  /** `used`: the drawers a section has (the others never move). */
  constructor(private def: Pick<CabinetDef, 'slide' | 'opening'>, drawers: number, private used: ReadonlySet<number>) {
    this.outs = new Array(drawers).fill(0);
  }

  get pending(): number {
    return this.tweens.length;
  }

  get hovering(): number | null {
    return this.hovered;
  }

  /** The drawer pulled out for the open list (kept until it has shut again). */
  get openDrawer(): number | null {
    return this.opened;
  }

  /** Whether a drawer can be hovered or opened now. */
  canPick(i: number | null): boolean {
    return i !== null && this.active && this.state === 'waiting' && this.used.has(i);
  }

  setHovered(i: number | null): void {
    this.hovered = this.canPick(i) ? i : null;
  }

  private run(ms: number, fn: (k: number) => void): Promise<void> {
    return new Promise((done) => {
      fn(0);
      this.tweens.push({ elapsed: 0, ms: Math.max(1, ms), fn, done });
    });
  }

  /** Pulls drawer `i` all the way out. Resolves once it is out. */
  async open(i: number): Promise<void> {
    if (this.state !== 'waiting' || !this.used.has(i)) return;
    const gen = this.generation;
    this.state = 'opening';
    this.opened = i;
    this.hovered = null;
    this.held = i;
    const from = this.outs[i];
    await this.run(this.def.opening.pullMs, (k) => { this.outs[i] = from + (1 - from) * ease(k); this.dimLevel = ease(k); });
    if (gen !== this.generation) return;
    this.outs[i] = 1;
    this.dimLevel = 1;
    this.state = 'open';
  }

  /** Pushes the open drawer back in. Resolves once it has shut. */
  async close(): Promise<void> {
    if (this.state !== 'open' || this.opened === null) return;
    const gen = this.generation;
    const i = this.opened;
    this.state = 'closing';
    await this.run(this.def.opening.pullMs, (k) => { this.outs[i] = 1 - ease(k); this.dimLevel = 1 - ease(k); });
    if (gen !== this.generation) return;
    this.outs[i] = 0;
    this.dimLevel = 0;
    this.held = null;
    this.opened = null;
    this.state = 'waiting';
  }

  /** Shut and waiting, at once: nothing left running, every drawer in, no hover. */
  reset(): void {
    this.generation++;
    const running = this.tweens;
    this.tweens = [];
    for (const t of running) { t.fn(1); t.done(); }
    this.state = 'waiting';
    this.active = false;
    this.hovered = null;
    this.opened = null;
    this.held = null;
    this.outs.fill(0);
    this.dimLevel = 0;
  }

  tick(dt: number): CabinetFrame {
    dt = Math.min(Math.max(0, dt), 0.05); // never a jump after a pause
    const tw = this.tweens[0];
    if (tw) {
      tw.elapsed += dt * 1000;
      const k = Math.min(1, tw.elapsed / tw.ms);
      tw.fn(k);
      if (k >= 1) { this.tweens.shift(); tw.done(); }
    }
    // Every other drawer follows the hover: out part way while hovered, back in when left.
    const follow = 1 - Math.exp(-this.def.slide.rate * dt);
    const hover = Math.min(1, Math.max(0, this.def.slide.hover));
    for (let i = 0; i < this.outs.length; i++) {
      if (i === this.held) continue;
      const target = this.hovered === i && this.canPick(i) ? hover : 0;
      let o = this.outs[i] + (target - this.outs[i]) * follow;
      if (Math.abs(o - target) < 0.001) o = target;
      this.outs[i] = Math.min(1, Math.max(0, o));
    }
    return { outs: [...this.outs], dim: this.dimLevel };
  }
}

export interface CabinetEvents {
  /** A used drawer was clicked (or chosen with Enter) while the cabinet waited. */
  onPick(section: IndexSection, drawer: number): void;
  /** The room around the cabinet was clicked while it was on screen. */
  onRoom(): void;
}

/**
 * The drawers as buttons a screen reader can name and the keyboard can reach, one for each
 * used drawer, each named with its section's whole name (the card may show it shortened).
 * They are not seen: the painted drawers are. Focusing one chooses its drawer, as hovering
 * does; pressing it opens the drawer.
 */
export function drawerControls(label: string, drawers: { drawer: number; name: string }[], on: { choose(drawer: number): void; press(drawer: number): void }): HTMLElement {
  const group = document.createElement('div');
  group.className = 'cabinet-controls';
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', label);
  for (const { drawer, name } of drawers) {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.drawer = String(drawer);
    b.setAttribute('aria-label', name);
    b.textContent = name;
    b.addEventListener('focus', () => on.choose(drawer));
    b.addEventListener('click', () => on.press(drawer));
    group.appendChild(b);
  }
  return group;
}

const LABEL_SCALE = 2; // card words are drawn at twice the art's size, so they stay sharp

export class Cabinet {
  readonly root = new Container();
  readonly motion: CabinetMotion;
  /** The section each drawer holds (null for a blank drawer). */
  readonly sectionAt: (IndexSection | null)[];
  private holder = new Container(); // in the cabinet picture's own pixels
  private body!: Sprite;
  private drawers: { box: Container; front: Sprite; inside: Sprite; shadow: Sprite }[] = [];
  private mask!: AlphaHitMask;
  private size: [number, number] = [1, 1];
  private rise = 0;
  private empty: HTMLDivElement | null = null;
  private caption: HTMLDivElement;
  private controls: HTMLElement;
  private wasHovered: number | null = null;
  private outs: number[];
  /** The label each drawer's card shows, and whether it had to be shortened (for the tests). */
  labels: (LabelText | null)[] = [];

  private constructor(private app: Application, private def: CabinetDef, private base: string, private theme: ThemeDef, private audio: ThemeAudio, sections: IndexSection[], private events: CabinetEvents, labelsEl: HTMLElement) {
    const places = def.drawers;
    this.sectionAt = places.map(() => null);
    const own = drawerSections(sections);
    const slots = cabinetSlots(own.length, def.columns, places.length);
    slots.forEach((d, i) => { this.sectionAt[d] = own[i]; });
    const used = new Set(slots);
    this.motion = new CabinetMotion(def, places.length, used);
    this.outs = places.map(() => 0);
    this.caption = document.createElement('div');
    this.caption.className = 'label cabinet-label';
    labelsEl.appendChild(this.caption);
    this.controls = drawerControls(def.fallbackLabel, slots.map((d) => ({ drawer: d, name: this.nameOf(this.sectionAt[d]!) })), {
      choose: (d) => this.choose(d),
      press: (d) => { if (this.root.visible && this.rise >= 0.999) this.pick(d); },
    });
    this.controls.hidden = true;
    labelsEl.appendChild(this.controls);
    if (!used.size) {
      this.empty = document.createElement('div');
      this.empty.className = 'chest-empty';
      this.empty.textContent = def.emptyLabel;
      this.empty.style.opacity = '0';
      labelsEl.appendChild(this.empty);
    }
  }

  static async load(app: Application, def: CabinetDef, base: string, theme: ThemeDef, audio: ThemeAudio, sections: IndexSection[], events: CabinetEvents, labelsEl: HTMLElement): Promise<Cabinet> {
    const cabinet = new Cabinet(app, def, base, theme, audio, sections, events, labelsEl);
    await cabinet.build();
    return cabinet;
  }

  /** The drawers a section has, in reading order. */
  get used(): number[] {
    return this.sectionAt.flatMap((s, i) => (s && s.entries.length ? [i] : []));
  }

  private async build(): Promise<void> {
    const { def } = this;
    const family = this.theme.font.family;
    // The card words are measured with the real font, so it must be ready first.
    await Promise.resolve(document.fonts?.load?.(`${def.label.weight} 20px '${family}'`)).catch(() => undefined);
    const [body, inside, mask, drawerImg] = await Promise.all([
      Assets.load(this.base + def.cabinet) as Promise<Texture>,
      Assets.load(this.base + def.inside) as Promise<Texture>,
      AlphaHitMask.fromUrl(this.base + def.cabinet),
      loadImage(this.base + def.drawer),
    ]);
    this.mask = mask;
    this.size = [body.width, body.height];
    this.body = new Sprite(body);
    this.holder.addChild(this.body);

    // One size for every card, measured on the drawer picture's card.
    const ctx = document.createElement('canvas').getContext('2d')!;
    const measure = (t: string, s: number) => { ctx.font = `${def.label.weight} ${s}px '${family}'`; return ctx.measureText(t).width; };
    const names = [...new Set(this.sectionAt.flatMap((s) => (s ? [this.nameOf(s)] : [])))];
    const fit = fitLabels(names, [def.card[2], def.card[3]], def.label, measure);
    const blank = Texture.from(drawerImg);
    for (let i = 0; i < def.drawers.length; i++) {
      const section = this.sectionAt[i];
      const text = section ? fit.texts.get(this.nameOf(section)) ?? null : null;
      this.labels.push(text);
      const front = new Sprite(text ? labeledDrawer(drawerImg, def.card, text, fit.size, def.label, family) : blank);
      const ins = new Sprite(inside);
      ins.visible = false;
      const shadow = new Sprite(softDot());
      shadow.tint = 0x000000;
      shadow.anchor.set(0.5, 0);
      shadow.alpha = 0;
      const box = new Container();
      box.addChild(shadow, ins, front);
      this.drawers.push({ box, front, inside: ins, shadow });
      this.holder.addChild(box);
    }
    this.root.addChild(this.holder);
    this.root.visible = false;
    this.layout(this.outs);

    const stage = this.app.stage;
    stage.on('pointermove', (e) => this.onMove(e.global.x, e.global.y));
    stage.on('pointertap', (e) => this.onTap(e.global.x, e.global.y));
    // Added once, here: the cabinet is built once and kept, so going in and out of it again
    // never adds another handler or another tick.
    this.app.ticker.add((tk) => this.tick(tk.deltaMS / 1000));
  }

  private nameOf(section: IndexSection): string {
    return section.name ?? this.def.fallbackLabel;
  }

  get interactive(): boolean {
    return this.motion.active;
  }

  set interactive(on: boolean) {
    this.motion.active = on;
    if (!on) this.clearHover();
  }

  get state(): CabinetState {
    return this.motion.state;
  }

  readonly riseMs = 900;

  /** 0 = below the screen, 1 = in place. */
  setRise(k: number): void {
    this.rise = k;
    this.root.visible = k > 0.001;
    if (this.empty) {
      this.empty.style.opacity = String(Math.min(1, k * 1.6));
      this.empty.style.transform = `translate(-50%, calc(-100% + ${(1 - k) * 40}px))`;
    }
    if (!this.root.visible) this.draw(this.motion.tick(0));
  }

  /** A screen point in the cabinet picture's pixels. */
  private local(gx: number, gy: number): { x: number; y: number } {
    return this.holder.toLocal({ x: gx, y: gy });
  }

  /** The drawer under a screen point, by the picking rule (pickDrawer). */
  drawerAt(gx: number, gy: number): number | null {
    if (!this.root.visible) return null;
    const p = this.local(gx, gy);
    return pickDrawer(p.x, p.y, this.def.drawers, this.outs, (i) => this.motion.canPick(i), this.motion.hovering, this.def.slide);
  }

  /** The screen point at the middle of a drawer's front, where its list rises from. */
  drawerPoint(i: number): { x: number; y: number } {
    const [x, y, w, h] = drawerShape(this.def.drawers[i], this.outs[i] ?? 0, this.def.slide).front;
    const p = this.holder.toGlobal({ x: x + w / 2, y: y + h / 2 });
    return { x: p.x, y: p.y };
  }

  private onMove(gx: number, gy: number): void {
    if (!this.motion.active || !this.root.visible) return;
    this.choose(this.drawerAt(gx, gy));
  }

  /** Hovers a drawer (or none): it slides out, its full name shows above the cabinet. */
  choose(i: number | null): void {
    this.motion.setHovered(i);
    const on = this.motion.hovering;
    if (on === this.wasHovered) return;
    this.wasHovered = on;
    if (on !== null) this.audio.play(this.def.sounds.hover ?? 'hover');
    pointCursor(on !== null);
    const section = on !== null ? this.sectionAt[on] : null;
    this.caption.textContent = section ? this.nameOf(section) : '';
    this.caption.classList.toggle('on', !!section);
  }

  /** The drawer the keyboard or pointer has chosen. */
  get chosen(): number | null {
    return this.motion.hovering;
  }

  /** Moves the choice with an arrow key. */
  step(key: 'left' | 'right' | 'up' | 'down'): void {
    if (!this.motion.active) return;
    this.choose(stepDrawer(this.motion.hovering, key, this.used, this.def.columns));
    // With a drawer's button focused, the focus follows the choice.
    if (this.controls.contains(document.activeElement)) {
      this.controls.querySelector<HTMLButtonElement>(`button[data-drawer="${this.motion.hovering}"]`)?.focus();
    }
  }

  private onTap(gx: number, gy: number): void {
    if (!this.motion.active || !this.root.visible || this.rise < 0.999) return;
    // The drawer seen under the pointer, not the one hovered: they differ while one slides back.
    const p0 = this.local(gx, gy);
    const i = clickDrawer(p0.x, p0.y, this.def.drawers, this.outs, (d) => this.motion.canPick(d), this.def.slide);
    if (i !== null) { this.pick(i); return; }
    const p = this.local(gx, gy);
    if (!this.mask.hit(p.x, p.y)) this.events.onRoom(); // on the cabinet's own wood, nothing
  }

  private pick(i: number): void {
    const section = this.sectionAt[i];
    if (section && this.motion.canPick(i)) this.events.onPick(section, i);
  }

  /** Opens the chosen drawer from the keyboard, as a click on it would. */
  press(): void {
    if (this.root.visible && this.rise >= 0.999 && this.motion.hovering !== null) this.pick(this.motion.hovering);
  }

  clearHover(): void {
    this.motion.setHovered(null);
    if (this.wasHovered !== null) pointCursor(false);
    this.wasHovered = null;
    this.caption.classList.remove('on');
  }

  /** Pulls drawer `i` out. Resolves once it is out. */
  open(i: number): Promise<void> {
    this.clearHover();
    this.audio.play(this.def.sounds.open ?? 'box', 0);
    return this.motion.open(i);
  }

  /** Pushes the open drawer back in. */
  close(): Promise<void> {
    this.audio.play(this.def.sounds.close ?? 'back', 0);
    return this.motion.close();
  }

  reset(): void {
    this.clearHover();
    this.motion.reset();
    this.draw(this.motion.tick(0));
  }

  private tick(dt: number): void {
    // The buttons are there only while a drawer can be chosen: not while one is open or moving.
    const reachable = this.root.visible && this.motion.active && this.motion.state === 'waiting';
    if (this.controls.hidden === reachable) this.controls.hidden = !reachable;
    if (!this.root.visible) return;
    this.draw(this.motion.tick(dt));
  }

  private draw(f: CabinetFrame): void {
    const sw = this.app.screen.width, sh = this.app.screen.height;
    const a = cabinetPlacement({ w: sw, h: sh }, this.size, this.def.place);
    this.holder.scale.set(a.scale);
    this.holder.position.set(a.x - (this.size[0] / 2) * a.scale, a.y - this.size[1] * a.scale + (1 - this.rise) * sh * 0.75);
    this.root.alpha = Math.min(1, this.rise * 1.6);
    const top = a.y - this.size[1] * a.scale;
    if (this.empty) this.empty.style.top = `${top - 12}px`;
    this.caption.style.left = `${sw / 2}px`;
    this.caption.style.top = `${Math.max(12, top - 56)}px`;
    const g = Math.round(255 * (1 - this.def.opening.dim * f.dim));
    this.holder.tint = (g << 16) | (g << 8) | g;
    this.outs = f.outs;
    this.layout(f.outs);
  }

  private layout(outs: number[]): void {
    const order = drawOrder(outs);
    order.forEach((i, z) => {
      const d = this.drawers[i];
      if (!d) return;
      const shape = drawerShape(this.def.drawers[i], outs[i], this.def.slide);
      const [fx, fy, fw, fh] = shape.front;
      d.front.position.set(fx, fy);
      d.front.width = fw; d.front.height = fh;
      d.inside.visible = !!shape.inside;
      if (shape.inside) { const [ix, iy, iw, ih] = shape.inside; d.inside.position.set(ix, iy); d.inside.width = iw; d.inside.height = ih; }
      // A soft shadow on what the drawer hangs over, darker the further out it is.
      d.shadow.alpha = this.def.slide.shadow * Math.min(1, outs[i] * 1.5);
      d.shadow.position.set(fx + fw / 2, fy + fh - fh * 0.12);
      d.shadow.width = fw * 1.1; d.shadow.height = fh * 0.45;
      this.holder.setChildIndex(d.box, Math.min(this.holder.children.length - 1, z + 1));
    });
  }
}

function loadImage(url: string): Promise<HTMLImageElement> {
  const img = new Image();
  img.src = url;
  return img.decode().then(() => img);
}

/** A drawer front with its section's name on the card, at twice the art's size. */
function labeledDrawer(img: HTMLImageElement, card: Rect, text: LabelText, size: number, label: CabinetLabelDef, family: string): Texture {
  const c = document.createElement('canvas');
  c.width = img.naturalWidth * LABEL_SCALE;
  c.height = img.naturalHeight * LABEL_SCALE;
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, c.width, c.height);
  const [x, y, w, h] = card.map((v) => v * LABEL_SCALE);
  ctx.font = `${label.weight} ${size * LABEL_SCALE}px '${family}'`;
  ctx.fillStyle = label.color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const lh = size * LABEL_SCALE * 1.08;
  const y0 = y + h / 2 - ((text.lines.length - 1) * lh) / 2;
  text.lines.forEach((line, i) => ctx.fillText(line, x + w / 2, y0 + i * lh));
  return Texture.from(c);
}
