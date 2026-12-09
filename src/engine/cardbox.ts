// A card box index: an open box with one divider per section and one plain card per entry
// standing inside it, built live from the grimoire. The art and its measurements come from
// the theme (indexes/<id>/index.json); nothing here knows which category it shows.
import { Application, Assets, Container, Sprite, Texture } from 'pixi.js';
import { GlowFilter } from 'pixi-filters';
import type { CardBoxDef, ThemeDef } from './types';
import type { IndexSection } from './grimoire';
import { AlphaHitMask } from './hit';
import type { ThemeAudio } from './audio';
import { layoutStack, planStack, type PlanItem } from './stack';
import { pointCursor } from './cursor';

const LABEL_SCALE = 2; // tab labels are drawn at twice the art's size, so they stay sharp
const CARD_HEIGHT = 0.9; // plain cards stand this share of a divider's body height
const LIFT = 12; // how far a hovered divider rises, in box pixels

interface Art {
  img: HTMLImageElement;
  texture: Texture;
  shadow: Texture;
  mask: AlphaHitMask;
}

interface Pose { x: number; y: number; s: number; a: number }

interface Item {
  key: string;
  kind: 'divider' | 'card';
  section: IndexSection;
  si: number;
  view: Container; // holds the shadow and the sprite; rotated and placed
  sprite: Sprite;
  mask: AlphaHitMask;
  maskScale: number; // texture pixels per mask pixel
  baseY: number;
  lift: number;
  target: number;
  glow?: GlowFilter;
  from: Pose;
  to: Pose;
  t: number; // 0..1 through its current move
}

export interface CardBoxEvents {
  onPick(section: IndexSection): void;
}

async function loadImage(url: string): Promise<HTMLImageElement> {
  const img = new Image();
  img.src = url;
  await img.decode();
  return img;
}

/** A soft drop shadow of an image's shape. */
function shadowOf(img: HTMLImageElement, blur: number): Texture {
  const pad = blur * 3;
  const c = document.createElement('canvas');
  c.width = img.naturalWidth + pad * 2;
  c.height = img.naturalHeight + pad * 2;
  const ctx = c.getContext('2d')!;
  ctx.filter = `blur(${blur}px)`;
  ctx.drawImage(img, pad, pad);
  ctx.filter = 'none';
  ctx.globalCompositeOperation = 'source-in';
  ctx.fillStyle = 'rgba(0,0,0,0.5)';
  ctx.fillRect(0, 0, c.width, c.height);
  return Texture.from(c);
}

/** Chooses one label size for every tab: the largest that fits the longest name. */
function labelSize(names: string[], plate: [number, number, number, number], def: CardBoxDef, family: string): number {
  const ctx = document.createElement('canvas').getContext('2d')!;
  const [, , w, h] = plate;
  const fits = (size: number) => names.every((n) => {
    ctx.font = `${def.label.weight} ${size}px '${family}'`;
    const m = ctx.measureText(n);
    return m.width <= w * def.label.fill && m.actualBoundingBoxAscent + m.actualBoundingBoxDescent <= h * def.label.maxHeight;
  });
  let size = Math.floor(h);
  const min = Math.max(6, h * def.label.minSize);
  while (size > min && !fits(size)) size -= 0.5;
  return Math.max(size, min);
}

/** Shortens a name with an ellipsis until it fits the plate. */
export function fitName(ctx: Pick<CanvasRenderingContext2D, 'measureText'>, name: string, width: number): string {
  if (ctx.measureText(name).width <= width) return name;
  let s = name;
  while (s.length > 1 && ctx.measureText(s + '…').width > width) s = s.slice(0, -1);
  return s.trimEnd() + '…';
}

/** A divider with its name drawn on the tab's plate. A section with no name gets a blank tab. */
function dividerTexture(img: HTMLImageElement, plate: [number, number, number, number], name: string | null, size: number, def: CardBoxDef, family: string): Texture {
  const c = document.createElement('canvas');
  c.width = img.naturalWidth * LABEL_SCALE;
  c.height = img.naturalHeight * LABEL_SCALE;
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, c.width, c.height);
  if (name) {
    const [x, y, w, h] = plate.map((v) => v * LABEL_SCALE);
    ctx.font = `${def.label.weight} ${size * LABEL_SCALE}px '${family}'`;
    ctx.fillStyle = def.label.color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    const text = fitName(ctx, name, w * def.label.fill);
    const m = ctx.measureText(text);
    const mid = y + h / 2 + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2;
    ctx.fillText(text, x + w / 2, mid);
  }
  return Texture.from(c);
}

export class CardBox {
  readonly root = new Container();
  private holder = new Container(); // in the box art's own pixels
  private stackLayer = new Container();
  private items: Item[] = [];
  private frontMask!: AlphaHitMask;
  private frontSprite!: Sprite;
  private boxSize: [number, number] = [0, 0];
  private hovered: Item | null = null;
  private label: HTMLDivElement;
  private rest = { x: 0, y: 0, scale: 1 };
  private rise = 0;
  /** How many sections fit in the box; the rest are still in the full list. */
  shown = 0;
  interactive = false;

  private constructor(
    private app: Application,
    private def: CardBoxDef,
    private base: string,
    private theme: ThemeDef,
    private audio: ThemeAudio,
    private sections: IndexSection[],
    private events: CardBoxEvents,
    labelsEl: HTMLElement,
  ) {
    this.label = document.createElement('div');
    this.label.className = 'label';
    labelsEl.appendChild(this.label);
  }

  static async load(app: Application, def: CardBoxDef, base: string, theme: ThemeDef, audio: ThemeAudio, sections: IndexSection[], events: CardBoxEvents, labelsEl: HTMLElement): Promise<CardBox> {
    const box = new CardBox(app, def, base, theme, audio, sections, events, labelsEl);
    await box.build();
    return box;
  }

  private async art(file: string): Promise<Art> {
    const url = this.base + file;
    const [img, texture, mask] = await Promise.all([loadImage(url), Assets.load(url) as Promise<Texture>, AlphaHitMask.fromUrl(url)]);
    return { img, texture, mask, shadow: shadowOf(img, 7) };
  }

  private async build(): Promise<void> {
    const { def } = this;
    const [back, front] = await Promise.all([Assets.load(this.base + def.box.back) as Promise<Texture>, Assets.load(this.base + def.box.front) as Promise<Texture>]);
    this.frontMask = await AlphaHitMask.fromUrl(this.base + def.box.front);
    this.boxSize = [back.width, back.height];
    this.dividerArt = await Promise.all(def.dividers.map((d) => this.art(d.image)));
    this.cardArt = await Promise.all(def.cards.map((c) => this.art(c)));
    this.dividerHeights = this.dividerArt.map((d) => d.img.naturalHeight);
    this.divW = this.dividerArt[0].img.naturalWidth;

    this.root.addChild(this.holder);
    this.stackLayer.sortableChildren = true;
    this.holder.addChild(new Sprite(back), this.stackLayer);
    this.frontSprite = new Sprite(front);
    this.frontSprite.y = def.box.frontTop;
    this.holder.addChild(this.frontSprite);

    // One label size for every tab, measured on the first divider's plate.
    const family = this.theme.font.family;
    const names = this.sections.map((s) => s.name).filter((n): n is string => !!n);
    const size = names.length ? labelSize(names, def.dividers[0].plate, def, family) : 12;
    this.sectionTextures = this.sections.map((section, i) => {
      const v = i % def.dividers.length;
      return dividerTexture(this.dividerArt[v].img, def.dividers[v].plate, section.name, size, def, family);
    });

    this.plan = planStack(this.sections.map((s) => s.entries.length), def.stack, def.dividers.length, this.cardArt.length);
    // The furthest the box can scroll: the first start from which the last section shows.
    while (this.maxStart < this.sections.length - 1 && this.layoutFrom(this.maxStart).last < this.sections.length - 1) this.maxStart++;

    this.more = document.createElement('div');
    this.more.className = 'box-more';
    this.more.textContent = 'Scroll to turn the dividers';
    this.label.parentElement!.appendChild(this.more);

    this.relayout(0, false);
    this.layout();
    this.app.renderer.on('resize', () => this.layout());
    const stage = this.app.stage;
    stage.on('pointermove', (e) => this.onMove(e.global.x, e.global.y));
    stage.on('pointertap', (e) => this.onTap(e.global.x, e.global.y));
    stage.on('wheel', (e) => { if (Math.abs(e.deltaY) > 0.5) this.scroll(Math.sign(e.deltaY)); });
    this.app.ticker.add((tk) => this.tick(tk.deltaMS / 1000));
    this.root.visible = false;
  }

  private dividerArt: Art[] = [];
  private cardArt: Art[] = [];
  private divW = 1;
  private sectionTextures: Texture[] = [];
  private plan: PlanItem[] = [];
  private live = new Map<string, Item>();
  private leaving: Item[] = [];
  private start = 0;
  private maxStart = 0;
  private lastScroll = 0;
  private more!: HTMLDivElement;

  private get baseScale(): number {
    return this.def.stack.cardWidth / this.divW;
  }

  /** The stack as it stands when `start` is the front section. */
  private layoutFrom(start: number) {
    const items = this.plan.filter((p) => p.si >= start);
    const placed = this.layoutStack(items);
    return { items: placed, last: placed.length ? placed[placed.length - 1].si : start };
  }

  private makeItem(p: PlanItem): Item {
    const { def } = this;
    const view = new Container();
    let sprite: Sprite, maskScale: number, art: Art;
    const base = this.baseScale;
    if (p.kind === 'divider') {
      art = this.dividerArt[p.variant];
      sprite = new Sprite(this.sectionTextures[p.si]);
      sprite.scale.set(base / LABEL_SCALE);
      maskScale = LABEL_SCALE;
    } else {
      art = this.cardArt[p.variant];
      sprite = new Sprite(art.texture);
      const body = (this.dividerHeights[0] - def.dividers[0].bodyTop) * CARD_HEIGHT;
      sprite.scale.set((base * this.divW) / art.img.naturalWidth, (base * body) / art.img.naturalHeight);
      maskScale = 1;
    }
    const shadow = new Sprite(art.shadow);
    const sx = sprite.scale.x * maskScale, sy = sprite.scale.y * maskScale; // the shadow is at art size
    shadow.scale.set(sx, sy);
    shadow.position.set(-21 * sx + 3, -21 * sy + 8);
    view.addChild(shadow, sprite);
    // Pivot at the bottom center, so the tilt turns about where the card stands.
    view.pivot.set(sprite.width / 2, sprite.height);
    view.angle = p.tilt;
    this.stackLayer.addChild(view);
    const item: Item = {
      key: p.key, kind: p.kind, section: this.sections[p.si], si: p.si, view, sprite, mask: art.mask, maskScale,
      baseY: 0, lift: 0, target: 0,
      from: { x: 0, y: 0, s: 1, a: 0 }, to: { x: 0, y: 0, s: 1, a: 1 }, t: 1,
    };
    if (p.kind === 'divider') item.glow = new GlowFilter({ distance: 14, outerStrength: 0, innerStrength: 0, color: this.theme.hover.glowColor, quality: 0.25 });
    return item;
  }

  /**
   * Places the window of sections from `start`. dir 1 = scrolled forward (the front sections
   * drop away), -1 = back (they rise into place again), 0 = no movement.
   */
  private relayout(dir: number, animate: boolean): void {
    const st = this.def.stack;
    const placed = this.layoutFrom(this.start).items;
    const keep = new Set(placed.map((p) => p.key));
    const DROP = 170;
    for (const [key, it] of this.live) {
      if (keep.has(key)) continue;
      this.live.delete(key);
      const v = it.view;
      it.from = { x: v.x, y: it.baseY, s: v.scale.x, a: v.alpha };
      it.to = it.si < this.start ? { x: v.x, y: it.baseY + DROP, s: v.scale.x * 1.04, a: 0 } : { x: v.x, y: it.baseY - 24, s: v.scale.x, a: 0 };
      it.t = 0;
      if (it.si < this.start) v.zIndex = 1;
      this.leaving.push(it);
    }
    this.items = placed.map((p, order) => {
      let it = this.live.get(p.key);
      const x = st.centerX + p.jitter, y = st.frontBottom - p.depth, s = p.scale / this.baseScale;
      if (!it) {
        it = this.makeItem(p);
        this.live.set(p.key, it);
        // A section scrolled back into the front rises from below; others fade in at the back.
        const fromFront = dir < 0 && p.si < this.start + 1;
        it.view.position.set(x, fromFront ? y + DROP : y - 24);
        it.view.scale.set(s);
        it.view.alpha = 0;
        it.baseY = it.view.y;
      }
      const v = it.view;
      it.from = { x: v.x, y: it.baseY, s: v.scale.x, a: v.alpha };
      it.to = { x, y, s, a: 1 };
      it.t = animate ? 0 : 1;
      v.zIndex = -order;
      return it;
    });
    if (!animate) for (const it of this.items) this.step(it, 0);
    this.shown = new Set(placed.map((p) => p.si)).size;
  }

  /** Turns the dividers: 1 = forward, -1 = back. */
  scroll(dir: number): void {
    if (!this.interactive) return;
    const now = performance.now();
    if (now - this.lastScroll < 260) return;
    const next = Math.min(this.maxStart, Math.max(0, this.start + dir));
    if (next === this.start) return;
    this.lastScroll = now;
    this.start = next;
    this.clearHover();
    this.audio.play(this.def.sounds.hover ?? 'hover', 0);
    this.relayout(dir, true);
  }

  /** Advances one item's move; returns true when it has finished. */
  private step(it: Item, dt: number): boolean {
    it.t = Math.min(1, it.t + dt / 0.34);
    const k = it.t < 0.5 ? 4 * it.t ** 3 : 1 - (-2 * it.t + 2) ** 3 / 2;
    const v = it.view;
    v.x = it.from.x + (it.to.x - it.from.x) * k;
    it.baseY = it.from.y + (it.to.y - it.from.y) * k;
    v.scale.set(it.from.s + (it.to.s - it.from.s) * k);
    v.alpha = it.from.a + (it.to.a - it.from.a) * k;
    v.y = it.baseY - LIFT * it.lift;
    return it.t >= 1;
  }

  private layoutStack(plan: PlanItem[]) {
    return layoutStack(plan, { stack: this.def.stack, dividers: this.def.dividers, dividerHeights: this.dividerHeights, divW: this.divW });
  }

  private dividerHeights: number[] = []; // each divider image's full height, in its own pixels

  /** Sizes and places the box on screen: as large as fits, with room above for the name. */
  layout(): void {
    const sw = this.app.screen.width, sh = this.app.screen.height;
    const [bw, bh] = this.boxSize;
    const scale = Math.min((sh * 0.78) / bh, (sw * 0.9) / bw);
    this.rest = { scale, x: (sw - bw * scale) / 2, y: sh - bh * scale - sh * 0.1 };
    this.apply();
  }

  private apply(): void {
    const { scale, x, y } = this.rest;
    const sh = this.app.screen.height;
    const e = this.rise;
    this.holder.scale.set(scale);
    this.holder.position.set(x, y + (1 - e) * sh * 0.75);
    this.root.alpha = Math.min(1, e * 1.6);
  }

  /** 0 = below the screen, 1 = in place. */
  setRise(k: number): void {
    this.rise = k;
    this.root.visible = k > 0.001;
    this.apply();
  }

  /** The front-most thing under the pointer: a divider, or null for anything else. */
  private pick(gx: number, gy: number): Item | null {
    const p = { x: gx, y: gy };
    const f = this.frontSprite.toLocal(p);
    if (this.frontMask.hit(f.x, f.y)) return null;
    for (const item of this.items) {
      const l = item.sprite.toLocal(p);
      if (item.mask.hit(l.x / item.maskScale, l.y / item.maskScale)) return item.kind === 'divider' ? item : null;
    }
    return null;
  }

  private onMove(gx: number, gy: number): void {
    if (!this.interactive) return;
    const it = this.pick(gx, gy);
    if (it === this.hovered) return;
    if (this.hovered) this.hovered.target = 0;
    this.hovered = it;
    if (it) {
      it.target = 1;
      this.audio.play(this.def.sounds.hover ?? 'hover');
      this.label.textContent = it.section.name ?? '';
    }
    this.label.classList.toggle('on', !!it && !!it.section.name);
    pointCursor(!!it);
  }

  private onTap(gx: number, gy: number): void {
    if (!this.interactive) return;
    const it = this.pick(gx, gy);
    if (!it) return;
    this.audio.play(this.def.sounds.click ?? 'click', 0);
    this.events.onPick(it.section);
  }

  sound(which: 'open' | 'close'): void {
    this.audio.play(this.def.sounds[which], 0);
  }

  clearHover(): void {
    if (this.hovered) this.hovered.target = 0;
    this.hovered = null;
    this.label.classList.remove('on');
    this.more?.classList.remove('on');
    pointCursor(false);
  }

  private time = 0;
  private tick(dt: number): void {
    if (!this.root.visible) return;
    dt = Math.min(dt, 0.05);
    this.time += dt;
    for (const it of this.items) {
      if (it.kind === 'divider') {
        it.lift += (it.target - it.lift) * Math.min(1, dt * 10);
        if (it.lift < 0.01 && it.target === 0) {
          it.lift = 0;
          if (it.sprite.filters && (it.sprite.filters as unknown[]).length) it.sprite.filters = [];
        } else {
          if (!it.sprite.filters || !(it.sprite.filters as unknown[]).length) it.sprite.filters = [it.glow!];
          it.glow!.outerStrength = 2.2 * it.lift * (1 + 0.12 * Math.sin(this.time * 3));
        }
      }
      this.step(it, it.t < 1 ? dt : 0);
    }
    this.leaving = this.leaving.filter((it) => {
      if (!this.step(it, dt)) return true;
      it.view.destroy({ children: true });
      return false;
    });
    this.more.classList.toggle('on', this.interactive && this.maxStart > 0);
    // The full name sits above the box, centered.
    if (this.label.classList.contains('on')) {
      const top = this.holder.y + 40 * this.holder.scale.y;
      this.label.style.left = `${this.app.screen.width / 2}px`;
      this.label.style.top = `${Math.max(12, top - 64)}px`;
    }
  }
}
