// The orb index: a close-up of part of the home painting, with a point of light in the orb for
// each of the category's systems, in its README's order. A hovered point flares and shows the
// system's name; a click (or Enter) opens it. The plate is shown and softened as the shelf's
// is, the theme's effects light it, and a thin smoke can drift over it. The art and every
// measurement come from the theme (indexes/<id>/index.json); nothing here knows which systems
// there are.
import { Application, Assets, BlurFilter, ColorMatrixFilter, Container, Sprite, Texture } from 'pixi.js';
import type { OrbDef } from './types';
import type { ThemeAudio } from './audio';
import { createEffect, type Effect } from './effects';
import { createHaze, type Haze } from './haze';
import { softDot, sparkle } from './textures';
import { pointCursor } from './cursor';

export interface OrbEvents {
  /** A point was chosen: the index of its system. */
  onPick(i: number): void;
}

interface Point {
  x: number;
  y: number;
  title: string;
  glow: Sprite;
  spark: Sprite;
  level: number; // 0..1 hover, eased
  target: number;
  phase: number;
}

/**
 * Which point the arrow keys or Tab move to from `from` (-1 when none is chosen): the next or
 * previous lit point, around the ends.
 */
export function stepPoint(from: number, dir: -1 | 1, count: number): number {
  if (count <= 0) return -1;
  if (from < 0) return dir > 0 ? 0 : count - 1;
  return (from + dir + count) % count;
}

/** The lit point under a spot on the plate, within `hit` plate pixels: the nearest, or -1. */
export function pointAt(points: [number, number][], x: number, y: number, hit: number): number {
  let best = -1, bestD = hit * hit;
  points.forEach(([px, py], i) => {
    const d = (px - x) ** 2 + (py - y) ** 2;
    if (d <= bestD) { best = i; bestD = d; }
  });
  return best;
}

/**
 * The systems' points: the theme's positions in order, one per system. A theme's points are
 * its ceiling, so systems past the last point get none, and are returned as `left`.
 */
export function assignPoints(titles: string[], at: [number, number][]): { lit: { title: string; at: [number, number] }[]; left: string[] } {
  return { lit: titles.slice(0, at.length).map((title, i) => ({ title, at: at[i] })), left: titles.slice(at.length) };
}

export class Orb {
  readonly root = new Container();
  private holder = new Container(); // in plate pixels
  private points: Point[] = [];
  private hovered = -1;
  private chosen = -1; // the point last opened, chosen again on the way back to the orb
  private label: HTMLDivElement;
  private effects: Effect[] = [];
  private haze: Haze | null = null;
  private softBlur = new BlurFilter({ strength: 0, quality: 4 });
  private softDim = new ColorMatrixFilter();
  private time = 0;
  private _interactive = false;

  private constructor(private app: Application, private def: OrbDef, private audio: ThemeAudio, private events: OrbEvents, labelsEl: HTMLElement) {
    this.label = document.createElement('div');
    this.label.className = 'label orb-label';
    labelsEl.appendChild(this.label);
  }

  /**
   * The plate with one lit point per title, in order. A theme's points are its ceiling: titles
   * past the last point get none (and a warning), and spare points draw nothing.
   */
  static async load(app: Application, def: OrbDef, base: string, audio: ThemeAudio, titles: string[], events: OrbEvents, labelsEl: HTMLElement): Promise<Orb> {
    const plate = await Assets.load(base + def.plate.image) as Texture;
    const orb = new Orb(app, def, audio, events, labelsEl);
    orb.build(plate, titles);
    return orb;
  }

  private build(plateTex: Texture, titles: string[]): void {
    const { def } = this;
    const plate = new Sprite(plateTex);
    plate.width = def.plate.size[0];
    plate.height = def.plate.size[1];
    const back = new Container(), lights = new Container(), front = new Container();
    for (const ed of def.effects ?? []) {
      const fx = createEffect(ed);
      if (!fx) continue;
      (ed.layer === 'front' ? front : back).addChild(fx.view);
      this.effects.push(fx);
    }
    this.holder.addChild(plate, back);
    if (def.haze) {
      this.haze = createHaze(def.haze, def.plate.size);
      this.haze.level = 1;
      this.holder.addChild(this.haze.view);
    }
    this.holder.addChild(lights, front);
    this.root.addChild(this.holder);

    const { lit, left } = assignPoints(titles, def.points.at);
    if (left.length) console.warn(`[orb] ${titles.length} systems but only ${def.points.at.length} points: ${left.join(', ')} get none.`);
    const { radius, color, intensity } = def.points;
    lit.forEach(({ title, at: [x, y] }, i) => {
      const glow = new Sprite(softDot());
      glow.anchor.set(0.5);
      glow.position.set(x, y);
      glow.tint = color;
      glow.blendMode = 'add';
      glow.alpha = intensity;
      glow.width = glow.height = radius * 2;
      const spark = new Sprite(sparkle());
      spark.anchor.set(0.5);
      spark.position.set(x, y);
      spark.tint = color;
      spark.blendMode = 'add';
      lights.addChild(glow, spark);
      this.points.push({ x, y, title, glow, spark, level: 0, target: 0, phase: i * 1.7 });
    });

    this.layout();
    this.app.renderer.on('resize', () => this.layout());
    const stage = this.app.stage;
    stage.on('pointermove', (e) => this.onMove(e.global.x, e.global.y));
    stage.on('pointertap', (e) => this.onTap(e.global.x, e.global.y));
    this.app.ticker.add((tk) => this.tick(tk.deltaMS / 1000));
    this.root.visible = false;
    this.root.alpha = 0;
  }

  /** How many points are lit. */
  get count(): number {
    return this.points.length;
  }

  /** The names on the lit points, in order. */
  get titles(): string[] {
    return this.points.map((p) => p.title);
  }

  get interactive(): boolean {
    return this._interactive;
  }

  /** Off while a system or a page is open over the orb: then no point can be hovered or chosen. */
  set interactive(on: boolean) {
    this._interactive = on;
    if (!on) this.clearHover();
  }

  /** Covers the screen with the plate, centered, as the home scene's camera lands on it. */
  layout(): void {
    const sw = this.app.screen.width, sh = this.app.screen.height;
    const [W, H] = this.def.plate.size;
    const scale = Math.max(sw / W, sh / H);
    this.holder.scale.set(scale);
    this.holder.position.set((sw - W * scale) / 2, (sh - H * scale) / 2);
  }

  /** 0 = hidden, 1 = shown over the home scene. */
  setShow(k: number): void {
    this.root.alpha = k;
    this.root.visible = k > 0.001;
  }

  /** 0 = sharp, 1 = blurred and dimmed behind a scroll or a book. */
  setSoften(k: number): void {
    if (k <= 0.001) { if (this.root.filters && (this.root.filters as unknown[]).length) this.root.filters = []; return; }
    if (!this.root.filters || !(this.root.filters as unknown[]).length) this.root.filters = [this.softBlur, this.softDim];
    this.softBlur.strength = 9 * k;
    this.softDim.brightness(1 - 0.42 * k, false);
  }

  private pick(gx: number, gy: number): number {
    const p = this.holder.toLocal({ x: gx, y: gy });
    return pointAt(this.points.map((q) => [q.x, q.y]), p.x, p.y, this.def.points.hit);
  }

  private hover(i: number, sound: boolean): void {
    if (i === this.hovered) return;
    if (this.hovered >= 0) this.points[this.hovered].target = 0;
    this.hovered = i;
    const p = this.points[i];
    if (p) {
      p.target = 1;
      if (sound) this.audio.play(this.def.sounds.hover ?? 'hover');
      this.label.textContent = p.title;
    }
    this.label.classList.toggle('on', !!p);
  }

  private onMove(gx: number, gy: number): void {
    if (!this._interactive || !this.root.visible) return;
    const i = this.pick(gx, gy);
    if (i === this.hovered) return;
    this.hover(i, true);
    pointCursor(i >= 0);
  }

  private onTap(gx: number, gy: number): void {
    if (!this._interactive || !this.root.visible) return;
    const i = this.pick(gx, gy);
    if (i >= 0) this.choose(i);
  }

  private choose(i: number): void {
    this.chosen = i;
    this.audio.play(this.def.sounds.click ?? 'click', 0);
    this.events.onPick(i);
  }

  /** The arrow keys and Tab: on to the next lit point (1) or back (-1). */
  step(dir: -1 | 1): void {
    if (!this._interactive) return;
    this.hover(stepPoint(this.hovered, dir, this.points.length), true);
  }

  /** Enter: opens the point chosen with the keys (or under the pointer). */
  enter(): void {
    if (this._interactive && this.hovered >= 0) this.choose(this.hovered);
  }

  /**
   * Back at the orb from a system: its point is chosen again (flared, named, and where the
   * arrow keys and Enter go on from), quietly. The pointer moving off it lets it go as usual.
   */
  resume(): void {
    if (this._interactive && this.chosen >= 0 && this.chosen < this.points.length) this.hover(this.chosen, false);
  }

  /** Leaving the orb for the room: the next visit starts with no point chosen. */
  forget(): void {
    this.chosen = -1;
    this.clearHover();
  }

  clearHover(): void {
    if (this.hovered >= 0) this.points[this.hovered].target = 0;
    this.hovered = -1;
    this.label.classList.remove('on');
    pointCursor(false);
  }

  private tick(dt: number): void {
    if (!this.root.visible) return;
    dt = Math.min(dt, 0.05);
    this.time += dt;
    for (const fx of this.effects) fx.update(dt, this.time);
    this.haze?.update(dt, this.time);
    const { radius, intensity, flare } = this.def.points;
    for (const p of this.points) {
      p.level += (p.target - p.level) * Math.min(1, dt * 9);
      if (p.level < 0.005) p.level = 0;
      // A slow breath, a faint twinkle, and a flare while hovered.
      const breath = 0.85 + 0.15 * Math.sin(this.time * 1.3 + p.phase);
      const tw = Math.max(0, Math.sin(this.time * 0.9 + p.phase * 2.3));
      const grow = 1 + (flare - 1) * p.level;
      p.glow.width = p.glow.height = radius * 2 * grow * (0.96 + 0.04 * breath);
      p.glow.alpha = Math.min(1, intensity * breath * (1 + 0.4 * p.level));
      p.spark.width = p.spark.height = radius * (0.9 + 0.5 * tw * tw) * grow;
      p.spark.alpha = Math.min(1, 0.35 + 0.45 * tw * tw + 0.5 * p.level);
      p.spark.rotation = this.time * 0.15 + p.phase;
    }
    if (this.hovered >= 0 && this.label.classList.contains('on')) this.placeLabel(this.points[this.hovered]);
  }

  /** Puts the name just under the hovered point, kept on screen. */
  private placeLabel(p: Point): void {
    const s = this.holder.scale.x;
    const half = this.label.offsetWidth / 2;
    const sw = this.app.screen.width;
    const x = Math.min(sw - half - 12, Math.max(half + 12, this.holder.x + p.x * s));
    this.label.style.left = `${x}px`;
    this.label.style.top = `${this.holder.y + (p.y + this.def.points.hit) * s + 8}px`;
  }
}
