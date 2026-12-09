// The bookshelf index: a close-up of the home painting's shelf with one book per collection
// and per standalone text, each title set on its spine. Which book holds what comes from
// slots.ts; the art and every measurement come from the theme (indexes/<id>/index.json).
import { Application, Assets, BlurFilter, ColorMatrixFilter, Container, Sprite, Texture } from 'pixi.js';
import { GlowFilter } from 'pixi-filters';
import type { ShelfDef, ShelfSlotDef, ThemeDef } from './types';
import type { Collection, Entry } from './grimoire';
import { AlphaHitMask } from './hit';
import type { ThemeAudio } from './audio';
import { allocate, type Placed } from './slots';
import { fitTitle } from './spines';
import { createEffect, type Effect } from './effects';
import { pointCursor } from './cursor';

const LIFT = 10; // how far a hovered book rises, in plate pixels

/** What a book holds. */
export type ShelfItem = { kind: 'collection'; collection: Collection } | { kind: 'standalone'; entry: Entry };

export interface ShelfEvents {
  onPick(item: ShelfItem): void;
}

interface Book {
  placed: Placed<ShelfItem> | null; // null: decoration
  title: string;
  view: Container;
  sprite: Sprite;
  mask: AlphaHitMask;
  baseX: number;
  baseY: number;
  inRow: boolean;
  lift: number;
  target: number;
  glow: GlowFilter;
}

async function loadImage(url: string): Promise<HTMLImageElement> {
  const img = new Image();
  img.src = url;
  await img.decode();
  return img;
}

export const titleOf = (item: ShelfItem): string => (item.kind === 'collection' ? item.collection.title : item.entry.title);

export class Shelf {
  readonly root = new Container();
  private holder = new Container(); // in plate pixels
  private rowLayer = new Container();
  private rowMask: Sprite | null = null;
  private books: Book[] = [];
  private hovered: Book | null = null;
  private label: HTMLDivElement;
  private arrows: [HTMLDivElement, HTMLDivElement];
  private offset = 0; // how far the row has scrolled, in plate pixels
  private offsetTarget = 0;
  private stops: number[] = [0];
  /** The shelf's top, in plate px: the name of a hovered book sits on the ledge below it. */
  private floor = 0;
  private lastScroll = 0;
  private soft = 0;
  private softBlur = new BlurFilter({ strength: 0, quality: 4 });
  private softDim = new ColorMatrixFilter();
  interactive = false;

  private constructor(
    private app: Application,
    private def: ShelfDef,
    private base: string,
    private theme: ThemeDef,
    private audio: ThemeAudio,
    private events: ShelfEvents,
    labelsEl: HTMLElement,
  ) {
    this.label = document.createElement('div');
    this.label.className = 'label shelf-label';
    const arrow = (cls: string, dir: number) => {
      const a = document.createElement('div');
      a.className = `shelf-more ${cls}`;
      a.addEventListener('click', () => this.scroll(dir));
      labelsEl.appendChild(a);
      return a;
    };
    this.arrows = [arrow('left', -1), arrow('right', 1)];
    labelsEl.appendChild(this.label); // over the arrows
  }

  static async load(app: Application, def: ShelfDef, base: string, theme: ThemeDef, audio: ThemeAudio,
    contents: { collections: Collection[]; standalone: Entry[] }, events: ShelfEvents, labelsEl: HTMLElement): Promise<Shelf> {
    const shelf = new Shelf(app, def, base, theme, audio, events, labelsEl);
    await shelf.build(contents);
    return shelf;
  }

  private async build(contents: { collections: Collection[]; standalone: Entry[] }): Promise<void> {
    const { def } = this;
    const plate = new Sprite(await Assets.load(this.base + def.plate.image) as Texture);
    plate.width = def.plate.size[0];
    plate.height = def.plate.size[1];
    this.root.addChild(this.holder);
    // Effects on the 'back' layer light the wall behind the books; 'front' ones sit over everything.
    const back = new Container(), front = new Container();
    for (const ed of def.effects ?? []) {
      const fx = createEffect(ed);
      if (!fx) continue;
      (ed.layer === 'back' ? back : front).addChild(fx.view);
      this.effects.push(fx);
    }
    this.holder.addChild(plate, back, this.rowLayer);

    const items: ShelfItem[] = contents.collections.map((collection) => ({ kind: 'collection', collection }));
    const loose: ShelfItem[] = contents.standalone.map((entry) => ({ kind: 'standalone', entry }));
    const alloc = allocate(items, loose, def);
    const bySlot = new Map(alloc.placed.filter((p) => !p.extra).map((p) => [p.slot, p]));

    const images = new Map<string, HTMLImageElement>();
    const masks = new Map<string, AlphaHitMask>();
    const shadows = new Map<string, Texture>();
    await Promise.all(Object.entries(def.slots).map(async ([id, s]) => {
      const [img, mask, shadow] = await Promise.all([
        loadImage(this.base + s.image), AlphaHitMask.fromUrl(this.base + s.image), Assets.load(this.base + s.shadow.image) as Promise<Texture>,
      ]);
      images.set(id, img);
      masks.set(id, mask);
      shadows.set(id, shadow);
    }));
    await this.loadFonts(alloc.placed.map((p) => titleOf(p.item)));

    const make = (slotId: string, placed: Placed<ShelfItem> | null, x: number, y: number, inRow: boolean): Book => {
      const s = def.slots[slotId];
      const title = placed ? titleOf(placed.item) : '';
      const tex = placed ? Texture.from(this.drawTitle(images.get(slotId)!, s, title)) : Texture.from(images.get(slotId)!);
      const view = new Container();
      const shadow = new Sprite(shadows.get(slotId)!);
      shadow.position.set(s.shadow.at[0] - s.at[0], s.shadow.at[1] - s.at[1]);
      const sprite = new Sprite(tex);
      sprite.width = s.size[0];
      sprite.height = s.size[1];
      view.addChild(shadow, sprite);
      view.position.set(x, y);
      const glow = new GlowFilter({ distance: 14, outerStrength: 0, innerStrength: 0, color: this.theme.hover.glowColor, quality: 0.25 });
      const book: Book = { placed, title, view, sprite, mask: masks.get(slotId)!, baseX: x, baseY: y, inRow, lift: 0, target: 0, glow };
      this.books.push(book);
      return book;
    };

    // The upright row, then the new books at its end, then what lies in front of it.
    let right = 0;
    for (const id of def.row) {
      const s = def.slots[id];
      const b = make(id, bySlot.get(id) ?? null, s.at[0], s.at[1], true);
      this.rowLayer.addChild(b.view);
      right = s.at[0] + s.size[0];
    }
    const floor = Math.max(...def.row.map((id) => def.slots[id].at[1] + def.slots[id].size[1]));
    this.floor = floor;
    for (const p of alloc.placed.filter((q) => q.extra)) {
      const s = def.slots[p.art];
      const x = right + def.rowGap;
      const b = make(p.art, p, x, floor - s.size[1], true);
      this.rowLayer.addChild(b.view);
      right = x + s.size[0];
    }
    for (const id of def.layers.filter((l) => !def.row.includes(l))) {
      const s = def.slots[id];
      const b = make(id, bySlot.get(id) ?? null, s.at[0], s.at[1], false);
      this.holder.addChild(b.view);
    }
    this.holder.addChild(front);

    // The row scrolls only when it runs past its window: one stop per book's left edge.
    const [clipL, clipR] = def.rowClip;
    const maxOffset = Math.max(0, right - clipR);
    if (maxOffset > 0) {
      const lefts = this.books.filter((b) => b.inRow).map((b) => b.baseX - this.books.find((x) => x.inRow)!.baseX);
      this.stops = [...new Set([...lefts.filter((l) => l < maxOffset), maxOffset])].sort((a, b) => a - b);
      this.rowMask = new Sprite(Texture.from(this.rowMaskCanvas(clipL, clipR)));
      this.holder.addChild(this.rowMask);
      this.rowLayer.mask = this.rowMask;
    }

    this.layout();
    this.app.renderer.on('resize', () => this.layout());
    const stage = this.app.stage;
    stage.on('pointermove', (e) => this.onMove(e.global.x, e.global.y));
    stage.on('pointertap', (e) => this.onTap(e.global.x, e.global.y));
    stage.on('wheel', (e) => {
      if (Math.abs(e.deltaY) > 0.5 || Math.abs(e.deltaX) > 0.5) this.scroll(Math.sign(Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY));
    });
    this.app.ticker.add((tk) => this.tick(tk.deltaMS / 1000));
    this.root.visible = false;
    this.root.alpha = 0;
  }

  /** True when the row holds more books than it shows. */
  get scrolls(): boolean {
    return this.stops.length > 1;
  }

  /** The books that hold something, for tests and the keys. */
  get titles(): string[] {
    return this.books.filter((b) => b.placed).map((b) => b.title);
  }

  private async loadFonts(titles: string[]): Promise<void> {
    const text = titles.join(' ') || 'A';
    const faces = [`600 40px '${this.theme.font.family}'`];
    if (this.theme.bodyFont) faces.push(`600 40px '${this.theme.bodyFont.family}'`, `italic 600 40px '${this.theme.bodyFont.family}'`);
    await Promise.all(faces.map((f) => document.fonts.load(f, text).catch(() => [])));
  }

  /** The face a title is set in: the display face, or the reading face in italic. */
  private font(s: ShelfSlotDef, size: number): string {
    const display = `'${this.theme.font.family}'`;
    const body = this.theme.bodyFont ? `'${this.theme.bodyFont.family}'` : 'serif';
    return s.title.face === 'script' ? `italic 600 ${size}px ${body}, serif` : `600 ${size}px ${display}, ${body}, serif`;
  }

  /** The book's own painting with its title set in the blank panel. */
  private drawTitle(img: HTMLImageElement, s: ShelfSlotDef, title: string): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(img, 0, 0);
    const [x, y, w, h] = s.title.rect;
    const down = s.title.run === 'down';
    const spacing = s.title.face === 'script' ? '0px' : '0.08em';
    const measure = (text: string, size: number) => {
      ctx.font = this.font(s, size);
      ctx.letterSpacing = spacing;
      return ctx.measureText(text).width;
    };
    const box = down ? { length: h, breadth: w } : { length: w, breadth: h };
    const fit = fitTitle(title, box, measure, this.def.title.minSize, this.def.title.maxSize);
    ctx.save();
    ctx.translate(x + w / 2, y + h / 2);
    if (down) ctx.rotate(Math.PI / 2); // reads top to bottom, the letters' tops toward the right
    ctx.font = this.font(s, fit.size);
    ctx.letterSpacing = spacing;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const lead = fit.size * 1.12;
    fit.lines.forEach((line, i) => {
      const ly = (i - (fit.lines.length - 1) / 2) * lead;
      this.ink(ctx, s.title.ink, line, ly, fit.size);
    });
    ctx.restore();
    return c;
  }

  /** Sets one line in gold or bronze leaf, blind-stamped into the leather, or in ink on the parchment. */
  private ink(ctx: CanvasRenderingContext2D, ink: ShelfSlotDef['title']['ink'], line: string, y: number, size: number): void {
    const d = Math.max(1, size * 0.04);
    if (ink === 'gilt' || ink === 'bronze') {
      ctx.fillStyle = 'rgba(18, 8, 2, 0.75)'; // the stamp's shadow
      ctx.fillText(line, d, y + d);
      const g = ctx.createLinearGradient(0, y - size / 2, 0, y + size / 2);
      const [hi, mid, lo] = ink === 'gilt' ? ['#f6e1a0', this.def.title.color, '#8a5b22'] : ['#e0a978', '#9c5a2c', '#4e2610'];
      g.addColorStop(0, hi);
      g.addColorStop(0.45, mid);
      g.addColorStop(1, lo);
      ctx.fillStyle = g;
      ctx.fillText(line, 0, y);
    } else if (ink === 'blind') {
      ctx.fillStyle = 'rgba(255, 226, 172, 0.34)'; // light catching the stamp's lower edge
      ctx.fillText(line, 0, y + d);
      ctx.fillStyle = 'rgba(16, 6, 0, 0.45)'; // the shadow under its upper edge
      ctx.fillText(line, 0, y - d * 0.6);
      ctx.fillStyle = 'rgba(44, 20, 4, 0.84)';
      ctx.fillText(line, 0, y);
    } else {
      ctx.globalCompositeOperation = 'multiply';
      ctx.fillStyle = 'rgba(70, 40, 18, 0.9)';
      ctx.fillText(line, 0, y);
      ctx.globalCompositeOperation = 'source-over';
    }
  }

  /** The row's window: solid between the clip edges, feathered at both ends. */
  private rowMaskCanvas(l: number, r: number): HTMLCanvasElement {
    const [W, H] = this.def.plate.size;
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const ctx = c.getContext('2d')!;
    const f = 60;
    const g = ctx.createLinearGradient(l, 0, r, 0);
    g.addColorStop(0, 'rgba(255,255,255,0)');
    g.addColorStop(f / (r - l), '#fff');
    g.addColorStop(1 - f / (r - l), '#fff');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(l, 0, r - l, H);
    return c;
  }

  /** Covers the screen with the plate, centered, as the home scene's camera lands on it. */
  layout(): void {
    const sw = this.app.screen.width, sh = this.app.screen.height;
    const [W, H] = this.def.plate.size;
    const scale = Math.max(sw / W, sh / H);
    this.holder.scale.set(scale);
    this.holder.position.set((sw - W * scale) / 2, (sh - H * scale) / 2);
    const [l, r] = this.def.rowClip;
    const y = this.holder.y + (this.def.moreY ?? this.def.plate.size[1] * 0.73) * scale;
    this.arrows[0].style.left = `${this.holder.x + l * scale}px`;
    this.arrows[1].style.left = `${this.holder.x + r * scale}px`;
    for (const a of this.arrows) a.style.top = `${y}px`;
  }

  /** 0 = hidden, 1 = shown over the home scene. */
  setShow(k: number): void {
    this.root.alpha = k;
    this.root.visible = k > 0.001;
  }

  /** 0 = sharp, 1 = blurred and dimmed behind the book. */
  setSoften(k: number): void {
    this.soft = k;
    if (k <= 0.001) { if (this.root.filters && (this.root.filters as unknown[]).length) this.root.filters = []; return; }
    if (!this.root.filters || !(this.root.filters as unknown[]).length) this.root.filters = [this.softBlur, this.softDim];
    this.softBlur.strength = 9 * k;
    this.softDim.brightness(1 - 0.42 * k, false);
  }

  /** Scrolls the row one book: 1 = on, -1 = back. Only when it overflows. */
  scroll(dir: number): void {
    if (!this.interactive || !this.scrolls) return;
    const now = performance.now();
    if (now - this.lastScroll < 220) return;
    const i = this.stops.findIndex((s) => s >= this.offsetTarget - 0.5);
    const next = this.stops[Math.min(this.stops.length - 1, Math.max(0, i + dir))];
    if (next === this.offsetTarget) return;
    this.lastScroll = now;
    this.offsetTarget = next;
    this.clearHover();
    this.audio.play(this.def.sounds.hover ?? 'hover', 0);
  }

  private pick(gx: number, gy: number): Book | null {
    const p = { x: gx, y: gy };
    const local = this.holder.toLocal(p);
    const [l, r] = this.def.rowClip;
    // Front to back: what lies in front of the row first, then the row's books.
    for (let i = this.books.length - 1; i >= 0; i--) {
      const b = this.books[i];
      if (b.inRow && this.rowMask && (local.x < l || local.x > r)) continue;
      const q = b.sprite.toLocal(p);
      const tex = b.sprite.texture;
      if (b.mask.hit(q.x * (b.mask.width / tex.width), q.y * (b.mask.height / tex.height))) return b.placed ? b : null;
    }
    return null;
  }

  private onMove(gx: number, gy: number): void {
    if (!this.interactive) return;
    const b = this.pick(gx, gy);
    if (b === this.hovered) return;
    if (this.hovered) this.hovered.target = 0;
    this.hovered = b;
    if (b) {
      b.target = 1;
      this.audio.play(this.def.sounds.hover ?? 'hover');
      this.label.textContent = b.title;
    }
    this.label.classList.toggle('on', !!b);
    pointCursor(!!b);
  }

  private onTap(gx: number, gy: number): void {
    if (!this.interactive) return;
    const b = this.pick(gx, gy);
    if (!b?.placed) return;
    this.audio.play(this.def.sounds.click ?? 'click', 0);
    this.events.onPick(b.placed.item);
  }

  clearHover(): void {
    if (this.hovered) this.hovered.target = 0;
    this.hovered = null;
    this.label.classList.remove('on');
    pointCursor(false);
  }

  private time = 0;
  private effects: Effect[] = [];
  private tick(dt: number): void {
    const on = this.root.visible;
    this.arrows[0].classList.toggle('on', on && this.interactive && this.scrolls && this.offsetTarget > 0.5);
    this.arrows[1].classList.toggle('on', on && this.interactive && this.scrolls && this.offsetTarget < this.stops[this.stops.length - 1] - 0.5);
    if (!on) return;
    dt = Math.min(dt, 0.05);
    this.time += dt;
    for (const fx of this.effects) fx.update(dt, this.time);
    this.offset += (this.offsetTarget - this.offset) * Math.min(1, dt * 9);
    if (Math.abs(this.offset - this.offsetTarget) < 0.3) this.offset = this.offsetTarget;
    this.rowLayer.x = -this.offset;
    for (const b of this.books) {
      b.lift += (b.target - b.lift) * Math.min(1, dt * 10);
      if (b.lift < 0.01 && b.target === 0) {
        b.lift = 0;
        if (b.sprite.filters && (b.sprite.filters as unknown[]).length) b.sprite.filters = [];
      } else {
        if (!b.sprite.filters || !(b.sprite.filters as unknown[]).length) b.sprite.filters = [b.glow];
        b.glow.outerStrength = 2.2 * b.lift * (1 + 0.12 * Math.sin(this.time * 3));
      }
      b.view.y = b.baseY - LIFT * (b.inRow ? 1 : 0.6) * b.lift;
    }
    if (this.hovered && this.label.classList.contains('on')) this.placeLabel(this.hovered);
  }

  /** Puts the name on the ledge right under the hovered book, kept on screen. */
  private placeLabel(b: Book): void {
    const box = b.sprite.getBounds();
    const half = this.label.offsetWidth / 2;
    const sw = this.app.screen.width;
    const x = Math.min(sw - half - 12, Math.max(half + 12, box.x + box.width / 2));
    this.label.style.left = `${x}px`;
    this.label.style.top = `${this.holder.y + (this.floor + 16) * this.holder.scale.y}px`;
  }
}
