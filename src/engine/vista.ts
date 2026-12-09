// The view behind a scene's painting, seen through a cut-away part of it (the home window),
// and the flight into it. At home the vista sits in the scene under the painting, so it moves
// with the scene's camera as any part of the room does. For the flight it is lifted out and
// given a camera of its own: it rises and widens from what the push-in last showed to the
// sky's view, each layer sliding by its depth, the moon gliding to its place. The placement
// math is pure (flightPose and its helpers) and tested without drawing; nothing here knows
// what the layers show.
import { Assets, Container, Sprite, type Texture } from 'pixi.js';
import type { EffectDef, VistaDef } from './types';
import { createEffect, type Effect } from './effects';
import { camTransform, type FlightPose } from './flight';

const mipmapped = (url: string) => Assets.load({ src: url, data: { autoGenerateMipmaps: true } }) as Promise<Texture>;

/** The vista's pictures, in its own pixels; the scene places it, or the flight lifts it out. */
export class Vista {
  /** In vista pixels. */
  readonly root = new Container();
  private layers = new Map<string, { sprite: Sprite; at: [number, number] }>();
  private stars: Container | null = null;
  private twinkle: Effect | null = null;
  private moon: Sprite | null = null;
  private moonRatio = 1;

  private constructor(readonly def: VistaDef) {}

  /** Loads every picture; throws if any can't load, so the scene keeps its fallback instead. */
  static async load(def: VistaDef, base: string): Promise<Vista> {
    const v = new Vista(def);
    const [layers, stars, moon] = await Promise.all([
      Promise.all(def.layers.map((l) => mipmapped(base + l.image))),
      def.stars ? Assets.load(base + def.stars.image) as Promise<Texture> : Promise.resolve(null),
      def.moon ? mipmapped(base + def.moon.image) : Promise.resolve(null),
    ]);
    def.layers.forEach((l, i) => {
      const sprite = new Sprite(layers[i]);
      sprite.position.set(l.at[0], l.at[1]);
      v.root.addChild(sprite);
      v.layers.set(l.id, { sprite, at: l.at });
      if (def.stars && stars && def.stars.over === l.id) v.addStars(def.stars, stars);
      if (def.moon && moon && def.moon.over === l.id) v.addMoon(def.moon, moon);
    });
    // Over every layer when the layer they name isn't there.
    if (def.stars && stars && !v.stars) v.addStars(def.stars, stars);
    if (def.moon && moon && !v.moon) v.addMoon(def.moon, moon);
    v.placeHome();
    return v;
  }

  private addStars(sd: NonNullable<VistaDef['stars']>, tex: Texture): void {
    // In scene pixels, as the painting's own stars were.
    const c = new Container();
    c.scale.set(1 / this.def.scale);
    c.position.set(-this.def.at[0] / this.def.scale, -this.def.at[1] / this.def.scale);
    const sprite = new Sprite(tex);
    sprite.position.set(sd.at[0], sd.at[1]);
    c.addChild(sprite);
    if (sd.twinkle) {
      this.twinkle = createEffect(sd.twinkle as EffectDef);
      if (this.twinkle) c.addChild(this.twinkle.view);
    }
    this.root.addChild(c);
    this.stars = c;
  }

  private addMoon(md: NonNullable<VistaDef['moon']>, tex: Texture): void {
    const m = new Sprite(tex);
    m.anchor.set(0.5);
    this.moonRatio = tex.height / tex.width;
    this.root.addChild(m);
    this.moon = m;
  }

  /** Back in its place under the painting: every layer at rest, the moon at its window spot, the stars lit. */
  placeHome(): void {
    this.root.position.set(this.def.at[0], this.def.at[1]);
    this.root.scale.set(this.def.scale);
    for (const { sprite, at } of this.layers.values()) sprite.position.set(at[0], at[1]);
    if (this.moon && this.def.moon) this.placeMoon(this.def.moon.at[0], this.def.moon.at[1], this.def.moon.size);
    this.setStars(1);
  }

  private placeMoon(x: number, y: number, size: number): void {
    if (!this.moon) return;
    this.moon.position.set(x, y);
    this.moon.width = size;
    this.moon.height = size * this.moonRatio;
  }

  /** The window's own stars, 0 (gone) to 1. */
  setStars(alpha: number): void {
    if (!this.stars) return;
    this.stars.alpha = alpha;
    this.stars.visible = alpha > 0.002;
  }

  /** Shows a moment of the flight, with the vista on a screen of its own. */
  setPose(pose: FlightPose, screen: [number, number]): void {
    const t = camTransform(pose.cam, screen);
    this.root.position.set(t.x, t.y);
    this.root.scale.set(t.scale);
    for (const [id, { sprite, at }] of this.layers) {
      const [dx, dy] = pose.shift[id] ?? [0, 0];
      sprite.position.set(at[0] + dx, at[1] + dy);
    }
    if (pose.moon) this.placeMoon(pose.moon.x, pose.moon.y, pose.moon.size);
  }

  update(dt: number, t: number): void {
    if (this.stars?.visible) this.twinkle?.update(dt, t);
  }
}
