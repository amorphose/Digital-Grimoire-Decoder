// A chest index: one chest that rises over the softened room and waits, closed, hopping and
// rattling now and then as if something inside wants out, with light breathing along the seam
// under its lid. Clicked, it rattles once more and opens in a burst of light (the closed
// picture swaps for the open one at the burst's peak), then settles low while the category's
// whole list rises from it; Back sinks the list and closes it again under a smaller flash.
//
// The chest is always in one of four states (closed, opening, open, closing) and only a closed
// one can be picked. Its motion (ChestMotion) is plain numbers on its own clock, so it can be
// tested without drawing; the Chest draws it. The art and every measurement come from the
// theme (indexes/<id>/index.json); nothing here knows which category it shows.
import { Application, Assets, Color, Container, Sprite, Texture } from 'pixi.js';
import { GlowFilter } from 'pixi-filters';
import type { ChestDef, ChestPlace, ThemeDef } from './types';
import { AlphaHitMask } from './hit';
import type { ThemeAudio } from './audio';
import { softDot } from './textures';
import { pointCursor } from './cursor';

export type ChestState = 'closed' | 'opening' | 'open' | 'closing';

/**
 * What a click on the chest or a Back does in each state: a closed chest opens or is left; an
 * open one closes (its reader's own steps come first: page, then list); while it is opening
 * or closing a Back waits for the move to end, and a click is ignored.
 */
export function chestInput(state: ChestState, input: 'pick' | 'back'): 'open' | 'leave' | 'close' | 'queue' | 'ignore' {
  if (state === 'closed') return input === 'pick' ? 'open' : 'leave';
  if (state === 'open') return input === 'back' ? 'close' : 'ignore';
  return input === 'back' ? 'queue' : 'ignore';
}

/**
 * A Back pressed while the chest opens or closes waits for that move to end (one at most,
 * however often it is pressed), then runs, so the chest and its list never get out of step.
 * A Back pressed during any other transition is dropped, as everywhere else in the app.
 */
export class BackQueue {
  private moving = false;
  private queued = false;

  constructor(private busy: () => boolean, private back: () => void) {}

  /** Runs a move of the chest's, holding any Back pressed meanwhile. */
  async during(move: () => Promise<void>): Promise<void> {
    this.moving = true;
    try { await move(); } finally { this.moving = false; }
  }

  /** A Back while a transition runs: kept if the chest is moving, else dropped. */
  press(): void {
    if (this.moving) this.queued = true;
  }

  /** Once the transition is over, runs the Back that waited for it (if any). */
  flush(): void {
    if (this.queued && !this.moving && !this.busy()) { this.queued = false; this.back(); }
  }

  /** Whether a Back is waiting. */
  get waiting(): boolean {
    return this.queued;
  }
}

/**
 * What a click does while the chest is on screen: on the chest, it opens one that can open
 * and is otherwise ignored (an empty chest, or one opening or closing); on the room around it,
 * it goes back, as Back does, whatever state the chest is in and whether or not it has pages.
 */
export function chestTap(pickable: boolean, onChest: boolean): 'open' | 'room' | 'ignore' {
  if (onChest) return pickable ? 'open' : 'ignore';
  return 'room';
}

/**
 * The shape a click is tested against: the picture showing now. The open chest's raised lid
 * stands where the closed picture is empty, so a click on it while the chest opens or closes
 * must count as the chest, not as the room.
 */
export function shownMask<T>(shown: 'closed' | 'open', masks: { closed: T; open: T }): T {
  return masks[shown];
}

type Idle = ChestDef['idle'];

/** Seconds until the next hop or rattle: somewhere in the theme's range, `hover` times sooner while hovered. */
export function idleGap(r: number, idle: Idle, hovered: boolean): number {
  const [a, b] = idle.every;
  const gap = a + (b - a) * Math.min(1, Math.max(0, r));
  return hovered ? gap / Math.max(1, idle.hover) : gap;
}

export interface Pose { dx: number; dy: number; angle: number }
const STILL: Pose = Object.freeze({ dx: 0, dy: 0, angle: 0 });

/**
 * The chest's pose `t` seconds into a hop or a rattle, in art pixels and degrees about its
 * feet; still before it starts and after it ends. `strength` scales it (the last rattle before
 * opening is bigger).
 */
export function idlePose(kind: 'hop' | 'rattle', t: number, idle: Idle, strength = 1, ms?: number): Pose {
  const dur = (ms ?? (kind === 'hop' ? idle.hopMs : idle.rattleMs)) / 1000;
  if (!(t > 0) || t >= dur) return STILL;
  const u = t / dur;
  if (kind === 'hop') {
    // Up and down once, with a small wobble as it lands.
    return { dx: 0, dy: -idle.hop * strength * 4 * u * (1 - u), angle: idle.rattle * 0.35 * strength * Math.sin(2 * Math.PI * 2 * u) * (1 - u) };
  }
  // A quick shake that swells and dies away, the lid knocking up a little with it.
  const env = Math.sin(Math.PI * u);
  const w = 2 * Math.PI * 6 * u;
  return {
    dx: idle.hop * 0.12 * strength * Math.sin(w + 1) * env,
    dy: -idle.hop * 0.1 * strength * Math.abs(Math.sin(w / 2)) * env,
    angle: idle.rattle * strength * Math.sin(w) * env,
  };
}

/** The burst's brightness `k` of the way through it (0 to 1): up to full at `swapAt`, then fading to nothing. */
export function burstLevel(k: number, swapAt: number): number {
  if (!(k > 0) || k >= 1) return 0;
  if (k < swapAt) { const u = k / swapAt; return u * u * (3 - 2 * u); }
  const u = (k - swapAt) / (1 - swapAt);
  return (1 - u) * (1 - u);
}

/** The seam's light: breathing slowly, brighter while hovered (0 to 1). */
export function seamGlow(time: number, hover: number, period: number): number {
  const breath = 0.5 + 0.5 * Math.sin((2 * Math.PI * time) / Math.max(0.1, period));
  return Math.min(1, 0.45 + 0.25 * breath + 0.3 * Math.min(1, Math.max(0, hover)));
}

/** The open chest's glow, pulsing gently (0.7 to 1). */
export function openPulse(time: number, period: number): number {
  return 0.85 + 0.15 * Math.sin((2 * Math.PI * time) / Math.max(0.1, period));
}

/**
 * Where the chest stands for a screen: its scale, and the screen point its anchor (its feet)
 * goes to, centred across.
 */
export function chestPlacement(screen: { w: number; h: number }, size: [number, number], place: ChestPlace): { scale: number; x: number; y: number } {
  const scale = Math.min((screen.w * place.width) / size[0], (screen.h * place.height) / size[1]);
  return { scale, x: screen.w / 2, y: screen.h * place.bottom };
}

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

interface Tween { elapsed: number; ms: number; fn: (k: number) => void; done: () => void }
interface Event { kind: 'hop' | 'rattle'; t: number; strength: number; ms?: number }

/** What the Chest draws each frame. */
export interface ChestFrame extends Pose {
  /** 0 = waiting in the middle, 1 = settled low (eased). */
  place: number;
  /** Which picture shows. */
  shown: 'closed' | 'open';
  /** The burst's brightness, 0 to 1. */
  flash: number;
  /** The seam's light (closed) and the open glow (open), 0 to 1. */
  seam: number;
  pulse: number;
  /** The hover outline's strength, 0 to 1. */
  hover: number;
}

/**
 * The chest's states and motion on its own clock, with no drawing: the idle hops and
 * rattles (only while it is closed, waiting and has pages), the hover, and the timed steps of
 * opening and closing. `tick` moves it on and returns what to draw.
 */
export class ChestMotion {
  state: ChestState = 'closed';
  /** Whether it may hop and be hovered: true while it waits on screen. */
  active = false;
  private hovered = false;
  private hoverLevel = 0;
  private place = 0;
  private shown: 'closed' | 'open' = 'closed';
  private flash = 0;
  private openness = 0; // how far the open glow has come up
  private time = 0;
  private event: Event | null = null;
  private nextIn: number;
  private tweens: Tween[] = [];
  private generation = 0; // a reset ends any move under way, so its later steps never start
  /** Idle hops and rattles started so far (for the tests). */
  started = 0;

  constructor(private def: Pick<ChestDef, 'idle' | 'opening' | 'closing' | 'light'>, private count: number, private rand: () => number = Math.random) {
    this.nextIn = idleGap(rand(), def.idle, false);
  }

  /** Steps still running (none once a move has finished or the chest was reset). */
  get pending(): number {
    return this.tweens.length;
  }

  get hovering(): boolean {
    return this.hovered;
  }

  /** Whether a click can open it now. */
  get pickable(): boolean {
    return this.active && this.state === 'closed' && this.count > 0;
  }

  setHovered(on: boolean): void {
    on = on && this.pickable;
    if (on === this.hovered) return;
    this.hovered = on;
    // Hovered, the next hop comes sooner, never later.
    if (on) this.nextIn = Math.min(this.nextIn, idleGap(this.rand(), this.def.idle, true));
  }

  private run(ms: number, fn: (k: number) => void): Promise<void> {
    return new Promise((done) => {
      fn(0);
      this.tweens.push({ elapsed: 0, ms: Math.max(1, ms), fn, done });
    });
  }

  /** Rattles once more, bursts open (the pictures swap at the peak) and settles low. */
  async open(): Promise<void> {
    if (this.state !== 'closed' || this.count === 0) return;
    const { opening } = this.def;
    const gen = this.generation;
    this.state = 'opening';
    this.hovered = false;
    this.event = { kind: 'rattle', t: 0, strength: opening.rattle, ms: opening.rattleMs };
    await this.run(opening.rattleMs, () => {});
    if (gen !== this.generation) return;
    this.event = null;
    await this.run(opening.burstMs, (k) => {
      this.flash = burstLevel(k, opening.swapAt);
      if (k >= opening.swapAt) { this.shown = 'open'; this.openness = 1; }
    });
    if (gen !== this.generation) return;
    this.shown = 'open';
    this.openness = 1;
    this.flash = 0;
    await this.run(opening.settleMs, (k) => { this.place = ease(k); });
    if (gen !== this.generation) return;
    this.place = 1;
    this.state = 'open';
  }

  /** Rises back to the middle, and closes under a smaller flash. */
  async close(): Promise<void> {
    if (this.state !== 'open') return;
    const { closing } = this.def;
    const gen = this.generation;
    this.state = 'closing';
    await this.run(closing.riseMs, (k) => { this.place = 1 - ease(k); });
    if (gen !== this.generation) return;
    this.place = 0;
    await this.run(closing.flashMs, (k) => {
      this.flash = closing.flash * burstLevel(k, 0.4);
      if (k >= 0.4) { this.shown = 'closed'; this.openness = 0; }
    });
    if (gen !== this.generation) return;
    this.shown = 'closed';
    this.openness = 0;
    this.flash = 0;
    this.state = 'closed';
    this.nextIn = idleGap(this.rand(), this.def.idle, this.hovered);
  }

  /**
   * Back to closed and waiting, at once: nothing left running, no hop under way, no hover.
   * Any move still running ends on the spot, its later steps never starting, so whatever
   * waits for it goes on.
   */
  reset(): void {
    this.generation++;
    const running = this.tweens;
    this.tweens = [];
    for (const t of running) { t.fn(1); t.done(); }
    this.state = 'closed';
    this.active = false;
    this.hovered = false;
    this.hoverLevel = 0;
    this.event = null;
    this.place = 0;
    this.shown = 'closed';
    this.flash = 0;
    this.openness = 0;
    this.nextIn = idleGap(this.rand(), this.def.idle, false);
  }

  tick(dt: number): ChestFrame {
    dt = Math.min(Math.max(0, dt), 0.05); // never a jump after a pause
    this.time += dt;
    const { idle, light } = this.def;

    // The timed steps, one at a time, in order.
    const tw = this.tweens[0];
    if (tw) {
      tw.elapsed += dt * 1000;
      const k = Math.min(1, tw.elapsed / tw.ms);
      tw.fn(k);
      if (k >= 1) { this.tweens.shift(); tw.done(); }
    }

    // Idle hops and rattles, only while it waits.
    if (this.state === 'closed' && this.active && this.count > 0) {
      if (this.event) {
        this.event.t += dt;
        const ms = this.event.ms ?? (this.event.kind === 'hop' ? idle.hopMs : idle.rattleMs);
        if (this.event.t * 1000 >= ms) {
          this.event = null;
          this.nextIn = idleGap(this.rand(), idle, this.hovered);
        }
      } else {
        this.nextIn -= dt;
        if (this.nextIn <= 0) {
          this.event = { kind: this.rand() < 0.5 ? 'hop' : 'rattle', t: 0, strength: this.hovered ? 1.35 : 1 };
          this.started++;
        }
      }
    } else if (this.event && this.state !== 'opening') this.event = null;
    if (this.event && this.state === 'opening') this.event.t += dt;

    const target = this.hovered && this.pickable ? 1 : 0;
    this.hoverLevel += (target - this.hoverLevel) * Math.min(1, dt * 8);
    if (this.hoverLevel < 0.002 && !target) this.hoverLevel = 0;

    const pose = this.event ? idlePose(this.event.kind, this.event.t, idle, this.event.strength, this.event.ms) : STILL;
    return {
      ...pose,
      place: this.place,
      shown: this.shown,
      flash: this.flash,
      seam: this.shown === 'closed' && this.count > 0 ? light.seam * seamGlow(this.time, this.hoverLevel, light.period) : 0,
      pulse: this.shown === 'open' ? light.pulse * this.openness * openPulse(this.time, light.period) : 0,
      hover: this.hoverLevel,
    };
  }
}

export interface ChestEvents {
  /** The chest was clicked while it could open. */
  onPick(): void;
  /** The room around it was clicked while it was on screen (waiting, opening or closing). */
  onRoom(): void;
}

export class Chest {
  readonly root = new Container();
  readonly motion: ChestMotion;
  private holder = new Container(); // in the art's own pixels, its pivot at the anchor
  private closedSprite!: Sprite;
  private openSprite!: Sprite;
  private flashSprite!: Sprite;
  private seamLight!: Sprite;
  private mouthLight!: Sprite;
  private bloom!: Sprite;
  private glow!: GlowFilter;
  private masks!: { closed: AlphaHitMask; open: AlphaHitMask };
  private size: [number, number] = [1, 1];
  private rise = 0;
  private empty: HTMLDivElement | null = null;
  private wasHovered = false;
  private outlined = false;

  private constructor(private app: Application, private def: ChestDef, private base: string, private theme: ThemeDef, private audio: ThemeAudio, count: number, private events: ChestEvents, labelsEl: HTMLElement) {
    this.motion = new ChestMotion(def, count);
    if (!count) {
      this.empty = document.createElement('div');
      this.empty.className = 'chest-empty';
      this.empty.textContent = def.emptyLabel;
      this.empty.style.opacity = '0';
      labelsEl.appendChild(this.empty);
    }
  }

  static async load(app: Application, def: ChestDef, base: string, theme: ThemeDef, audio: ThemeAudio, count: number, events: ChestEvents, labelsEl: HTMLElement): Promise<Chest> {
    const chest = new Chest(app, def, base, theme, audio, count, events, labelsEl);
    await chest.build();
    return chest;
  }

  private async build(): Promise<void> {
    const { def } = this;
    const [closed, open, closedMask, openMask] = await Promise.all([
      Assets.load(this.base + def.closed) as Promise<Texture>,
      Assets.load(this.base + def.open) as Promise<Texture>,
      AlphaHitMask.fromUrl(this.base + def.closed),
      AlphaHitMask.fromUrl(this.base + def.open),
    ]);
    this.masks = { closed: closedMask, open: openMask };
    this.size = [closed.width, closed.height];
    this.closedSprite = new Sprite(closed);
    this.openSprite = new Sprite(open);
    this.openSprite.visible = false;
    // The burst brightens the chest itself: the same picture again, added on top.
    this.flashSprite = new Sprite(closed);
    this.flashSprite.blendMode = 'add';
    this.flashSprite.alpha = 0;
    const color = new Color(def.light.color).toNumber();
    const glowAt = (s: Sprite, x: number, y: number, w: number, h: number) => {
      s.anchor.set(0.5); s.blendMode = 'add'; s.position.set(x, y); s.width = w; s.height = h; s.alpha = 0;
    };
    const [sl, sy, sr] = def.seam;
    this.seamLight = new Sprite(softDot());
    this.seamLight.tint = color;
    glowAt(this.seamLight, (sl + sr) / 2, sy, (sr - sl) * 1.1, 96);
    const [mx, my] = def.mouth;
    this.mouthLight = new Sprite(softDot());
    this.mouthLight.tint = color;
    glowAt(this.mouthLight, mx, my - 110, (sr - sl) * 0.95, 420);
    this.bloom = new Sprite(softDot());
    this.bloom.tint = new Color(def.light.burst).toNumber();
    const b = this.size[0] * def.light.bloom;
    glowAt(this.bloom, mx, my, b, b * 0.8);
    this.glow = new GlowFilter({ distance: 16, outerStrength: 0, innerStrength: 0, color: this.theme.hover.glowColor, quality: 0.25 });

    this.holder.pivot.set(def.anchor[0], def.anchor[1]);
    this.holder.addChild(this.mouthLight, this.closedSprite, this.openSprite, this.seamLight, this.flashSprite, this.bloom);
    this.root.addChild(this.holder);
    this.root.visible = false;

    const stage = this.app.stage;
    stage.on('pointermove', (e) => this.onMove(e.global.x, e.global.y));
    stage.on('pointertap', (e) => this.onTap(e.global.x, e.global.y));
    // Added once, here: the chest is built once and kept, so going in and out of it again
    // never adds another handler or another tick.
    this.app.ticker.add((tk) => this.tick(tk.deltaMS / 1000));
  }

  /** Whether the chest can be clicked now. */
  get interactive(): boolean {
    return this.motion.active;
  }

  set interactive(on: boolean) {
    this.motion.active = on;
    if (!on) this.clearHover();
  }

  get state(): ChestState {
    return this.motion.state;
  }

  /** How long rising and sinking take. */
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

  /** Whether a point on screen is on the painted shape of the picture showing (not its transparent margin). */
  private pick(gx: number, gy: number): boolean {
    if (!this.root.visible) return false;
    const p = this.holder.toLocal({ x: gx, y: gy });
    return shownMask(this.openSprite.visible ? 'open' : 'closed', this.masks).hit(p.x, p.y);
  }

  private onMove(gx: number, gy: number): void {
    if (!this.motion.pickable || !this.root.visible) return;
    const on = this.pick(gx, gy);
    this.motion.setHovered(on);
    if (on !== this.wasHovered) {
      this.wasHovered = on;
      if (on) this.audio.play(this.def.sounds.hover ?? 'hover');
      pointCursor(on);
    }
  }

  private onTap(gx: number, gy: number): void {
    // On screen and risen; empty or not, opening or closing (the room still goes back).
    if (!this.motion.active || !this.root.visible || this.rise < 0.999) return;
    const act = chestTap(this.motion.pickable, this.pick(gx, gy));
    if (act === 'open') this.events.onPick();
    else if (act === 'room') this.events.onRoom();
  }

  /** Opens it from the keyboard, as a click on it would. */
  press(): void {
    if (this.motion.pickable && this.root.visible && this.rise >= 0.999) this.events.onPick();
  }

  clearHover(): void {
    this.motion.setHovered(false);
    if (this.wasHovered) pointCursor(false);
    this.wasHovered = false;
  }

  sound(which: 'open' | 'close'): void {
    this.audio.play(this.def.sounds[which] ?? (which === 'open' ? 'box' : 'back'), 0);
  }

  /** Opens it: the sound, the last rattle, the burst and the settle. Resolves once it has settled. */
  open(): Promise<void> {
    this.clearHover();
    this.sound('open');
    return this.motion.open();
  }

  /** Closes it again, rising back to the middle first. */
  close(): Promise<void> {
    this.sound('close');
    return this.motion.close();
  }

  /** Back to closed and still, nothing left running: on leaving the scene. */
  reset(): void {
    this.clearHover();
    this.motion.reset();
    this.draw(this.motion.tick(0));
  }

  private tick(dt: number): void {
    if (!this.root.visible) return;
    this.draw(this.motion.tick(dt));
  }

  private draw(f: ChestFrame): void {
    const sw = this.app.screen.width, sh = this.app.screen.height;
    const screen = { w: sw, h: sh };
    const a = chestPlacement(screen, this.size, this.def.waiting);
    const b = chestPlacement(screen, this.size, this.def.settled);
    // An empty chest's words stand above its lid, over the room, where they read as a title.
    if (this.empty) this.empty.style.top = `${a.y - (this.def.anchor[1] + 40) * a.scale}px`;
    const k = f.place;
    const scale = a.scale + (b.scale - a.scale) * k;
    this.holder.scale.set(scale);
    this.holder.position.set(a.x + (b.x - a.x) * k + f.dx * scale, a.y + (b.y - a.y) * k + f.dy * scale + (1 - this.rise) * sh * 0.75);
    this.holder.angle = f.angle;
    this.root.alpha = Math.min(1, this.rise * 1.6);

    const open = f.shown === 'open';
    this.closedSprite.visible = !open;
    this.openSprite.visible = open;
    this.flashSprite.texture = open ? this.openSprite.texture : this.closedSprite.texture;
    this.flashSprite.alpha = f.flash * 0.85;
    this.bloom.alpha = f.flash;
    const grow = this.bloomScale * (0.75 + 0.5 * f.flash);
    this.bloom.scale.set(grow, grow * 0.8);
    this.seamLight.alpha = f.seam;
    this.mouthLight.alpha = f.pulse;
    const on = f.hover > 0.01 && !open;
    if (on !== this.outlined) { this.closedSprite.filters = on ? [this.glow] : []; this.outlined = on; }
    this.glow.outerStrength = 2.4 * f.hover;
  }

  private get bloomScale(): number {
    const tex = this.bloom.texture;
    return (this.size[0] * this.def.light.bloom) / tex.width;
  }
}
