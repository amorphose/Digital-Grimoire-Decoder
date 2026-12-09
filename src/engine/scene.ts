import { Application, Assets, Container, Sprite, Graphics, FillGradient, Texture, ColorMatrixFilter, BlurFilter } from 'pixi.js';
import { GlowFilter } from 'pixi-filters';
import type { SceneDef, SceneObjectDef, ThemeDef } from './types';
import { fitScene, type View } from './fit';
import { AlphaHitMask } from './hit';
import { createEffect, type Effect } from './effects';
import { advanceHaze, createHaze, hazeTiming, type Haze, type HazeState, type HazeTiming } from './haze';
import { sparkle } from './textures';
import { createSwirl, swirlSettings, type Swirl } from './swirl';
import type { ThemeAudio } from './audio';
import { Vista } from './vista';
import { pointCursor } from './cursor';

/** An object's hover outline strength, as a share of the theme's: never below 0, 1 when not set. */
export function outlineOf(def: Pick<SceneObjectDef, 'outline'>): number {
  return typeof def.outline === 'number' && Number.isFinite(def.outline) ? Math.max(0, def.outline) : 1;
}

/** Where the camera pushes in on an object: its `focus` when set, else its centre. */
export function focusOf(def: Pick<SceneObjectDef, 'focus'>, center: [number, number]): [number, number] {
  const f = def.focus;
  return Array.isArray(f) && f.length >= 2 && Number.isFinite(f[0]) && Number.isFinite(f[1]) ? [f[0], f[1]] : center;
}

/**
 * Whether an object's hover lights are lit: while it is hovered and the scene takes the
 * pointer, and, once it has been clicked, all the while the scene is away (its index open).
 */
export function hoverLightsOn(hovered: boolean, interactive: boolean, chosen: boolean): boolean {
  return interactive ? hovered : chosen;
}

/**
 * How far an object's hover lights have come up after dt seconds: up over about half a
 * second while `on` (hovered, and the scene taking the pointer), down a little faster after.
 */
export function stepHoverLight(level: number, dt: number, on: boolean): number {
  const want = on ? 1 : 0;
  const next = level + (want - level) * Math.min(1, Math.max(0, dt) * (on ? 5 : 6));
  return !on && next < 0.005 ? 0 : next;
}

interface LiveObject {
  def: SceneObjectDef;
  sprite: Sprite;
  mask: AlphaHitMask;
  glow: GlowFilter;
  bright: ColorMatrixFilter;
  level: number; // 0..1 hover amount, eased
  target: number;
  /** Its hover lights, in their own layer, and how far they have come up (0..1). */
  lights?: { view: Container; effects: Effect[]; level: number };
  label: HTMLDivElement;
  haze?: { haze: Haze; timing: HazeTiming; state: HazeState; then: (() => void) | null };
}

export interface SceneEvents {
  /** An object with an action was clicked. What happens next is up to the caller. */
  onAction(obj: SceneObjectDef): void;
  /** The pointer has just come onto the scene's title book (not called again while it stays). */
  onBookEnter?(): void;
}

/** Whether a point lies inside a polygon (even-odd rule); a polygon of fewer than 3 corners holds nothing. */
export function inPolygon(x: number, y: number, poly: readonly (readonly [number, number])[]): boolean {
  if (!Array.isArray(poly) || poly.length < 3) return false;
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** A themed, interactive scene: background, objects, effects, surround, camera. */
export class SceneView {
  readonly root = new Container();
  private surround = new Container();
  private world = new Container();
  private back = new Container();
  private objectsLayer = new Container();
  private lightsLayer = new Container();
  private front = new Container();
  /** The title's own layer, over the room's effects and under any smoke (title.ts draws into it). */
  readonly titleLayer = new Container();
  /** The title's book: whether the pointer is on it, and its soft lights. */
  private book: { hit: [number, number][]; on: boolean; lights: { view: Container; effects: Effect[]; level: number } | null } | null = null;
  private hazes = new Container();
  private effects: Effect[] = [];
  private swirls: Swirl[] = [];
  private softness = 0; // how far the room is softened behind an index (0 = not at all)
  private objects: LiveObject[] = [];
  private hovered: LiveObject | null = null;
  private view!: View;
  private camera = { p: 0, fx: 0, fy: 0, zoom: 1 };
  private surroundStars: { s: Sprite; ph: number; f: number }[] = [];
  private edgeMask: Sprite | null = null;
  private softBlur = new BlurFilter({ strength: 0, quality: 4 });
  private softDim = new ColorMatrixFilter();
  interactive = true;
  /**
   * The object last clicked: its hover lights stay lit while the scene is away (the camera's
   * walk in, its index open, the walk back out), and go out once home takes the pointer again.
   */
  private chosen: LiveObject | null = null;
  private wasInteractive = true;
  private bg!: Sprite;
  private vistaView: Vista | null = null;
  /**
   * The view behind the painting, once its pictures have loaded: null when the scene has none
   * or it couldn't load (its fallback stays in the opening then). It loads while home fades up.
   */
  vistaReady: Promise<Vista | null> = Promise.resolve(null);

  private constructor(
    private app: Application,
    private theme: ThemeDef,
    private scene: SceneDef,
    private base: string,
    private audio: ThemeAudio,
    private events: SceneEvents,
    private labelsEl: HTMLElement,
  ) {}

  /** The scene's title settings, when it has any (title.ts checks them). */
  get titleDef(): SceneDef['title'] | null {
    return this.scene.title ?? null;
  }

  /** The scene's objects, as the theme defines them. */
  get objectDefs(): readonly SceneObjectDef[] {
    return this.scene.objects;
  }

  /** The name the scene gives a category's object, e.g. "Alchemy". */
  labelOf(category: string): string | null {
    return this.scene.objects.find((o) => o.category === category)?.label ?? null;
  }

  static async load(app: Application, theme: ThemeDef, themeBase: string, sceneId: string, audio: ThemeAudio, events: SceneEvents, labelsEl: HTMLElement): Promise<SceneView> {
    const sceneBase = `${themeBase}scenes/${sceneId}/`;
    const def: SceneDef = await (await fetch(sceneBase + 'scene.json')).json();
    const v = new SceneView(app, theme, def, sceneBase, audio, events, labelsEl);
    await v.build();
    return v;
  }

  private async build(): Promise<void> {
    const { scene, base, theme } = this;
    this.root.addChild(this.surround, this.world);
    this.world.addChild(this.back, this.objectsLayer, this.lightsLayer, this.front, this.titleLayer, this.hazes);
    this.titleLayer.eventMode = 'none';

    const [bgTex, fallback] = await Promise.all([
      Assets.load(base + scene.background) as Promise<Texture>,
      scene.vista ? this.loadFallback(scene.vista) : Promise.resolve(null),
    ]);
    const bg = new Sprite(bgTex);
    this.world.addChildAt(bg, 0);
    this.bg = bg;
    if (fallback) this.world.addChildAt(fallback, 0);

    for (const od of scene.objects) {
      const url = base + od.image;
      const [tex, mask] = await Promise.all([Assets.load(url) as Promise<Texture>, AlphaHitMask.fromUrl(url)]);
      const sprite = new Sprite(tex);
      sprite.position.set(od.x, od.y);
      const glow = new GlowFilter({ distance: 18, outerStrength: 0, innerStrength: 0, color: theme.hover.glowColor, quality: 0.25 });
      const bright = new ColorMatrixFilter();
      sprite.filters = [];
      this.objectsLayer.addChild(sprite);
      const label = document.createElement('div');
      label.className = 'label';
      label.textContent = od.label;
      this.labelsEl.appendChild(label);
      const live: LiveObject = { def: od, sprite, mask, glow, bright, level: 0, target: 0, label };
      const lights = (od.hoverLights ?? []).map((d) => createEffect(d)).filter((fx): fx is Effect => !!fx);
      if (lights.length) {
        const view = new Container();
        view.alpha = 0;
        view.visible = false;
        for (const fx of lights) view.addChild(fx.view);
        this.lightsLayer.addChild(view);
        live.lights = { view, effects: lights, level: 0 };
      }
      if (od.haze) {
        const haze = createHaze(od.haze, scene.size, { texture: tex, x: od.x, y: od.y });
        this.hazes.addChild(haze.view);
        live.haze = { haze, timing: hazeTiming(od.haze), state: { level: 0, rushing: false }, then: null };
      }
      this.objects.push(live);
    }

    const bookDef = scene.title?.book;
    if (bookDef && Array.isArray(bookDef.hit) && bookDef.hit.length >= 3) {
      const effects = (Array.isArray(bookDef.lights) ? bookDef.lights : []).map((d) => createEffect(d)).filter((fx): fx is Effect => !!fx);
      let lights: { view: Container; effects: Effect[]; level: number } | null = null;
      if (effects.length) {
        const view = new Container();
        view.alpha = 0;
        view.visible = false;
        view.eventMode = 'none';
        for (const fx of effects) view.addChild(fx.view);
        this.lightsLayer.addChild(view);
        lights = { view, effects, level: 0 };
      }
      this.book = { hit: bookDef.hit, on: false, lights };
    }

    for (const ed of scene.effects) {
      if (ed.type === 'swirl') {
        // Under every other effect, straight over the painting. One that can't load leaves the painting still.
        const settings = swirlSettings(ed);
        if (!settings) continue;
        try {
          const swirl = await createSwirl(settings, base);
          this.back.addChildAt(swirl.view, 0);
          this.swirls.push(swirl);
        } catch (err) { console.warn('[scene] a swirl could not load:', err); }
        continue;
      }
      const fx = createEffect(ed);
      if (!fx) continue;
      (ed.layer === 'back' ? this.back : this.front).addChild(fx.view);
      this.effects.push(fx);
    }

    this.buildSurround();
    this.layout();
    this.app.renderer.on('resize', () => this.layout());

    const stage = this.app.stage;
    stage.eventMode = 'static';
    stage.hitArea = this.app.screen;
    stage.on('pointermove', (e) => this.onMove(e.global.x, e.global.y));
    stage.on('pointertap', (e) => this.onTap(e.global.x, e.global.y));
    // The pointer leaving the window, or the window losing focus (Alt+Tab), ends the hover;
    // Pixi sends no pointermove then, so the smoke would otherwise stay.
    const leave = () => { if (this.interactive) this.clearHover(); };
    this.app.canvas.addEventListener('pointerleave', leave);
    window.addEventListener('blur', leave);
    this.app.ticker.add((tk) => this.tick(tk.deltaMS / 1000));
    // The vista's big pictures load only once the room is ready, so the room opens as fast as before.
    if (scene.vista) this.vistaReady = this.loadVista(scene.vista, fallback);
  }

  /**
   * The opening's old view, under the painting from the first frame, so the opening never shows
   * a hole. The vista covers it once it has loaded; null when the theme has none or it can't load.
   */
  private async loadFallback(def: NonNullable<SceneDef['vista']>): Promise<Sprite | null> {
    if (!def.fallback) return null;
    try {
      const fallback = new Sprite(await Assets.load(this.base + def.fallback.image) as Texture);
      fallback.position.set(def.fallback.at[0], def.fallback.at[1]);
      return fallback;
    } catch (err) {
      console.warn('[scene] the window\'s fallback view could not load:', err);
      return null;
    }
  }

  /** The view behind the painting, over the fallback once every picture has loaded. One that can't load leaves the fallback. */
  private async loadVista(def: NonNullable<SceneDef['vista']>, fallback: Sprite | null): Promise<Vista | null> {
    try {
      const v = await Vista.load(def, this.base);
      this.vistaView = v;
      this.attachVista(v);
      if (fallback) fallback.visible = false;
      return v;
    } catch (err) {
      console.warn('[scene] the view through the window could not load:', err);
      return null;
    }
  }

  /** Puts the vista back in its place under the painting (after a flight has lifted it out). */
  attachVista(v: Vista): void {
    v.root.removeFromParent();
    this.world.addChildAt(v.root, this.world.getChildIndex(this.bg));
    v.placeHome();
  }

  /** The vista's definition, when the scene has one. */
  get vistaDef(): SceneDef['vista'] | null {
    return this.scene.vista ?? null;
  }

  /** The world's transform now: screen = (x, y) + scale × scene pixels. */
  worldTransform(): { scale: number; x: number; y: number } {
    return { scale: this.world.scale.x, x: this.world.x, y: this.world.y };
  }

  private buildSurround(): void {
    const { theme } = this;
    const g = new Graphics();
    this.surround.addChild(g);
    for (let i = 0; i < theme.surround.starCount; i++) {
      const s = new Sprite(sparkle());
      s.anchor.set(0.5);
      s.tint = theme.surround.stars;
      s.blendMode = 'add';
      this.surround.addChild(s);
      this.surroundStars.push({ s, ph: Math.random() * 10, f: 0.2 + Math.random() * 0.8 });
    }
  }

  private layout(): void {
    const sw = this.app.screen.width, sh = this.app.screen.height;
    this.view = fitScene(sw, sh, this.scene.size, this.scene.core);
    // surround: gradient + scattered stars over the whole screen (seen only in bands)
    const g = this.surround.children[0] as Graphics;
    const grad = new FillGradient({ type: 'linear', start: { x: 0, y: 0 }, end: { x: 0, y: 1 }, colorStops: [
      { offset: 0, color: this.theme.surround.top }, { offset: 1, color: this.theme.surround.bottom }] });
    g.clear().rect(0, 0, sw, sh).fill(grad);
    for (const st of this.surroundStars) {
      st.s.position.set(Math.random() * sw, Math.random() * sh);
      const sz = 3 + Math.random() * 7;
      st.s.width = st.s.height = sz;
    }
    this.applyEdgeMask();
    this.applyCamera();
  }

  /** Feathers the scene's edges into the surround when bands are visible. */
  private applyEdgeMask(): void {
    if (this.edgeMask) { this.world.mask = null; this.edgeMask.destroy(); this.edgeMask = null; }
    if (!this.view.bands) return;
    const [W, H] = this.scene.size;
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const ctx = c.getContext('2d')!;
    const f = Math.round(Math.min(W, H) * 0.06);
    ctx.fillStyle = '#fff';
    ctx.filter = `blur(${f / 2}px)`;
    ctx.fillRect(f, f, W - 2 * f, H - 2 * f);
    this.edgeMask = new Sprite(Texture.from(c));
    this.world.addChild(this.edgeMask);
    this.world.mask = this.edgeMask;
  }

  /**
   * The feathered edge masks the world only while the camera is near its resting view. Pushed
   * far in (the flight through the window), the edges are long off screen, and a mask that
   * size would need a texture larger than the graphics card can make.
   */
  private useEdgeMask(z: number): void {
    const m = this.edgeMask;
    if (!m) return;
    const want = z < 3;
    if (want === (this.world.mask === m)) return;
    if (want) { this.world.addChild(m); this.world.mask = m; }
    else { this.world.mask = null; this.world.removeChild(m); }
  }

  private applyCamera(): void {
    const { scale, x, y } = this.view;
    const { p, fx, fy, zoom } = this.camera;
    const sw = this.app.screen.width, sh = this.app.screen.height;
    const z = 1 + (zoom - 1) * p;
    const restX = x + fx * scale, restY = y + fy * scale;
    const sx = restX + (sw / 2 - restX) * p;
    const sy = restY + (sh / 2 - restY) * p;
    // Never past the painting's edges: near an edge, the object ends up off center instead.
    const [W, H] = this.scene.size;
    const edge = (v: number, room: number, size: number) => (size >= room ? Math.min(0, Math.max(room - size, v)) : v);
    this.world.scale.set(scale * z);
    this.useEdgeMask(z);
    this.world.position.set(edge(sx - fx * scale * z, sw, W * scale * z), edge(sy - fy * scale * z, sh, H * scale * z));
  }

  /** p: 0 = resting view, 1 = fully pushed in on (fx, fy) by `zoom`. */
  setCamera(p: number, fx: number, fy: number, zoom: number): void {
    this.camera = { p, fx, fy, zoom };
    this.applyCamera();
  }

  /** The zoom at which a rect of the scene (w × h scene pixels) just covers the screen. */
  coverZoom(w: number, h: number): number {
    return Math.max(this.app.screen.width / w, this.app.screen.height / h) / this.view.scale;
  }

  /** 0 = sharp, 1 = blurred and dimmed behind an index or a page. */
  setSoften(k: number): void {
    this.softness = k;
    const root = this.root;
    if (k <= 0.001) {
      if (root.filters && (root.filters as unknown[]).length) root.filters = [];
      return;
    }
    if (!root.filters || !(root.filters as unknown[]).length) root.filters = [this.softBlur, this.softDim];
    this.softBlur.strength = 9 * k;
    this.softDim.brightness(1 - 0.42 * k, false);
  }

  private toScene(gx: number, gy: number): [number, number] {
    const s = this.world.scale.x;
    return [(gx - this.world.x) / s, (gy - this.world.y) / s];
  }

  private pick(gx: number, gy: number): LiveObject | null {
    const [x, y] = this.toScene(gx, gy);
    for (let i = this.objects.length - 1; i >= 0; i--) {
      const o = this.objects[i];
      if (o.mask.hit(x - o.def.x, y - o.def.y)) return o;
    }
    return null;
  }

  private onMove(gx: number, gy: number): void {
    if (!this.interactive) return;
    const o = this.pick(gx, gy);
    // The title's book, under every object: no outline, label, sound or cursor, only its soft lights.
    if (this.book) {
      const [x, y] = this.toScene(gx, gy);
      const on = !o && inPolygon(x, y, this.book.hit);
      if (on && !this.book.on) this.events.onBookEnter?.();
      this.book.on = on;
    }
    if (o === this.hovered) return;
    if (this.hovered) this.hovered.target = 0;
    this.hovered = o;
    if (o) {
      o.target = 1;
      this.audio.play(o.def.sounds?.hover ?? 'hover');
    }
    pointCursor(!!o);
  }

  private onTap(gx: number, gy: number): void {
    if (!this.interactive) return;
    const o = this.pick(gx, gy);
    if (!o) return;
    if (o.haze && o.haze.state.level < 1) {
      // The smoke finishes rolling in first, quickly, and then the click goes ahead.
      if (o.haze.state.rushing) return;
      o.haze.state.rushing = true;
      this.audio.play(o.def.sounds?.click ?? 'click', 0);
      o.haze.then = () => this.act(o, false);
      return;
    }
    this.act(o, true);
  }

  private act(o: LiveObject, sound: boolean): void {
    if (o.def.action) {
      this.chosen = o;
      if (sound) this.audio.play(o.def.sounds?.click ?? 'click', 0);
      this.events.onAction(o.def);
    } else {
      // Not yet travelable: a brief flare so the click still feels acknowledged.
      o.level = Math.min(1.6, o.level + 0.6);
      this.audio.play(o.def.sounds?.hover ?? 'hover', 0);
    }
  }

  clearHover(): void {
    if (this.hovered) this.hovered.target = 0;
    this.hovered = null;
    if (this.book) this.book.on = false;
    pointCursor(false);
  }

  /**
   * Keeps an object's haze at full (on), whatever the pointer does, or lets it go (off): it
   * then clears as after a hover. For the camera's walk in on the object and back out.
   */
  holdHaze(id: string, on: boolean): void {
    const o = this.objects.find((x) => x.def.id === id);
    if (o?.haze) o.haze.state.hold = on;
  }

  objectCenter(id: string): [number, number] {
    const o = this.objects.find((x) => x.def.id === id)!;
    return [o.def.x + o.sprite.width / 2, o.def.y + o.sprite.height / 2];
  }

  /** Where the camera pushes in on an object (its `focus`, else its centre). */
  objectFocus(id: string): [number, number] {
    const o = this.objects.find((x) => x.def.id === id)!;
    return focusOf(o.def, this.objectCenter(id));
  }

  private time = 0;
  private tick(dt: number): void {
    dt = Math.min(dt, 0.05);
    this.time += dt;
    // Home again: the clicked object's lights go back to following the pointer.
    if (this.interactive && !this.wasInteractive) this.chosen = null;
    this.wasInteractive = this.interactive;
    for (const fx of this.effects) fx.update(dt, this.time);
    if (this.vistaView?.root.parent === this.world) this.vistaView.update(dt, this.time);
    // The clouds hold still while an index is open: the room is out of focus behind it anyway.
    for (const sw of this.swirls) sw.update(dt, this.softness > 0.001);
    for (const st of this.surroundStars) {
      const v = Math.max(0, Math.sin(this.time * st.f + st.ph));
      st.s.alpha = 0.15 + 0.85 * v * v;
    }
    if (this.book?.lights) {
      const l = this.book.lights;
      l.level = stepHoverLight(l.level, dt, this.book.on && this.interactive);
      l.view.visible = l.level > 0;
      if (l.view.visible) {
        l.view.alpha = l.level;
        for (const fx of l.effects) fx.update(dt, this.time);
      }
    }
    const h = this.theme.hover;
    const s = this.world.scale.x;
    for (const o of this.objects) {
      if (o.haze) {
        const ready = advanceHaze(o.haze.state, dt, o.target === 1, this.interactive, o.haze.timing);
        o.haze.haze.level = o.haze.state.level;
        o.haze.haze.thick = o.haze.state.thick ?? 0;
        o.haze.haze.update(dt, this.time);
        // Once the rush is over, its click is spent: it goes ahead if the smoke reached full,
        // and is dropped if the scene was left some other way first.
        const then = o.haze.then;
        if (!o.haze.state.rushing) o.haze.then = null;
        if (ready) then?.();
      }
      o.level += (o.target - o.level) * Math.min(1, dt * 9);
      if (o.level < 0.01 && o.target === 0) {
        if (o.sprite.filters && (o.sprite.filters as unknown[]).length) o.sprite.filters = [];
        o.level = 0;
      } else {
        if (!(o.sprite.filters as unknown[]).length) o.sprite.filters = [o.bright, o.glow];
        const pulse = 1 + 0.12 * Math.sin(this.time * 3);
        o.glow.outerStrength = h.glowStrength * outlineOf(o.def) * Math.min(1.4, o.level) * pulse;
        o.bright.brightness(1 + (h.brighten - 1) * Math.min(1, o.level), false);
      }
      if (o.lights) {
        const l = o.lights;
        l.level = stepHoverLight(l.level, dt, hoverLightsOn(o.target === 1, this.interactive, o === this.chosen));
        l.view.visible = l.level > 0;
        if (l.view.visible) {
          l.view.alpha = l.level;
          for (const fx of l.effects) fx.update(dt, this.time);
        }
      }
      // label under the object, in screen space
      const on = o.target === 1 && this.interactive;
      o.label.classList.toggle('on', on);
      if (on || o.level > 0.01) {
        const cx = this.world.x + (o.def.x + o.sprite.width / 2) * s;
        const by = this.world.y + (o.def.y + o.sprite.height) * s;
        o.label.style.left = `${cx}px`;
        o.label.style.top = `${Math.min(by + 10, this.app.screen.height - 60)}px`;
      }
    }
  }
}
