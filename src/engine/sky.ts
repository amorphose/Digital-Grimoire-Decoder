// The sky index: where the flight out of the home window ends. It holds the vista while the
// camera rises (lifted out of the home scene), and over the sky it draws the natal chart, the
// sky's twinkles, and the things in the sky that light up under the pointer: the bright star
// and the telescope's constellation. Their labels are starlight lettering, with no plaque.
// Under the chart, two buttons raise the stone tablets (the aspects, the report), and a click on
// a body's glyph raises its card; one overlay at a time (overlay.ts), with the sky blocked
// underneath while any of it runs. Under the moon, the starlight cartouche (cartouche.ts) holds
// the chart's birth details and the links into the category's folders: a link under the pointer
// lights its part of the chart, and pressed it opens the reader (main.ts) over the sky, which
// waits beneath it, blocked, as it does under a tablet. The look and every position come from the theme
// (indexes/<id>/index.json); nothing here names a body, a sign or a category.
import { Application, Container, Graphics, Sprite } from 'pixi.js';
import type { SkyDef, SkyObjectDef } from './types';
import { OverlayHost, Preparing } from './overlay';
import { aspectsTablet, reportTablet, type TabletDeps } from './tablet';
import { bodyCard, cardable, cardOrder, type CardEntry } from './bodycard';
import { carvedChartDef } from './chart/carved';
import { gridCells } from './chart/grid';
import { chartPoints, nameKey, reportOrder, type ChartNotes } from './chart/notes';
import { signPosition } from './chart/natal';
import { PLAIN, type ReaderStyle } from './reader/style';
import type { ThemeAudio } from './audio';
import { fitScene } from './fit';
import { createEffect, type Effect } from './effects';
import { softDot, sparkle } from './textures';
import { ChartView, type ChartHit } from './chart/view';
import type { NatalChart } from './chart/natal';
import type { Vista } from './vista';
import { skyObjectAt } from './skyhit';
import { registerFonts } from './fonts';
import { Cartouche, linkLight, parseArt, type CartoucheArt, type CartoucheLink } from './cartouche';
import type { NoteLinks } from './tablet';
import { pointCursor } from './cursor';

interface LiveObject {
  def: SkyObjectDef;
  view: Container;
  level: number;
  target: number;
  label: HTMLDivElement;
  draw(level: number, t: number): void;
}

/** What the sky needs beyond its own definition for its tablets and cards (main.ts). */
export interface SkyExtras {
  /** Where the buttons and the overlays go (HTML over the canvas, under the Back button). */
  host: HTMLElement;
  /** The chart's notes, matched (chart/notes.ts); null with no chart. */
  notes: ChartNotes | null;
  /** The reader look for a look name of the theme's (bodyCard.looks), or null for none such. */
  look: (name: string) => ReaderStyle | null;
  /** The cartouche's links (from the grimoire's folders), its type faces, and what a link does. */
  cartouche?: { links: CartoucheLink[]; fonts: { plaque: string; links: string }; open(link: CartoucheLink, from: HTMLElement): void };
  /** Where a link in a note (the report, a card) leads; carved when not given. */
  noteLinks?: NoteLinks;
  /** The page a sign or house of the wheel opens (null for none), and opening it. */
  wheel?: { pageOf(hit: ChartHit): string | null; open(id: string): void };
  /**
   * An object that opens something (its `opens`): whether it can now (its folder has a README
   * to show), and opening it. One that can't keeps its hover and takes no click.
   */
  objects?: { canOpen(od: SkyObjectDef): boolean; open(od: SkyObjectDef): void };
}

interface SkyButton { el: HTMLButtonElement; at: [number, number]; ready: boolean }

export class Sky {
  readonly root = new Container();
  /** Holds the vista during the flight, over a fill of the surround's color for any bands. */
  private flight = new Container();
  private flightFill = new Graphics();
  /** In the sky's pixels, fitted to the screen as the flight's end view. */
  private overlay = new Container();
  private effects: Effect[] = [];
  readonly chart: ChartView;
  private objects: LiveObject[] = [];
  private hoveredObject: LiveObject | null = null;
  private chartLabel: HTMLDivElement;
  private emptyLabel: HTMLDivElement | null = null;
  private chartHit: ChartHit = null;
  private time = 0;
  private drawing = false;
  private drawMs = 0;
  private _interactive = false;
  private show = 0;
  private readonly onLeave = () => { this.pointer = null; this.clearHover(); };
  /**
   * The window loses focus: everything lit goes out, the cartouche's own pointer and keyboard
   * links too, so nothing lights again by itself (a link the keyboard is still on lights again
   * when the window gets the focus back and the link its focus event).
   */
  private readonly onBlur = () => { this.onLeave(); this.cartouche?.resetInput(); };
  /** The tablets and the body card: one at a time. */
  readonly overlays: OverlayHost;
  private buttons: SkyButton[] = [];
  private buttonsEl: HTMLDivElement;
  /** The report's small chart, carved, as a picture (made once, on first need). */
  private chartImage: Promise<string | null> | null = null;
  /** A tablet waiting on its picture: nothing else opens meanwhile. */
  /** The report while its small chart is made: Esc, Back and leaving cancel it. */
  private preparing = new Preparing();
  /** Where the pointer was last over the canvas, to light what's under it again when an overlay closes. */
  private pointer: [number, number] | null = null;
  /** The cartouche, if the theme has one and its art could be read. */
  readonly cartouche: Cartouche | null = null;
  private cartMs = -1; // ms of its trace, from the start of the chart's draw-in (-1: not begun)
  /** The cartouche link lit now (under the pointer, else the keyboard's): its part of the chart is lit. */
  private linkHover: CartoucheLink | null = null;
  /** Focus is going back to a cartouche link as the reader closes: it lights with no sound. */
  private refocusing = false;
  /** The reader is open over the sky: the sky and any tablet or card wait beneath it. */
  private readerOn = false;
  /** Darkens the sky under the side scroll or the journal (setCover). */
  private coverDim = new Graphics();

  private constructor(private app: Application, readonly def: SkyDef, private audio: ThemeAudio, private natal: NatalChart | null, private labelsEl: HTMLElement, surround: string, private themeBase: string, private extras: SkyExtras | null, art: CartoucheArt | null = null) {
    const chart = natal;
    this.flightFill.rect(0, 0, 1, 1).fill({ color: surround });
    this.flight.addChild(this.flightFill);
    this.flight.visible = false;
    this.coverDim.rect(0, 0, 1, 1).fill({ color: 0x02040c });
    this.coverDim.alpha = 0;
    this.coverDim.visible = false;
    this.root.addChild(this.flight, this.overlay, this.coverDim);
    for (const ed of def.effects ?? []) {
      const fx = createEffect(ed);
      if (!fx) continue;
      this.overlay.addChild(fx.view);
      this.effects.push(fx);
    }
    this.chart = new ChartView(def.chart, chart);
    this.overlay.addChild(this.chart.root);
    for (const od of def.objects) this.objects.push(this.buildObject(od));
    this.chartLabel = this.makeLabel('', 'chart-label');
    if (!chart) {
      this.emptyLabel = this.makeLabel(def.chart.emptyLabel, 'chart-label');
    }
    const style = document.documentElement.style;
    style.setProperty('--sky-label', def.labelStyle.color);
    style.setProperty('--sky-glow', def.labelStyle.glow);
    this.overlays = new OverlayHost(extras?.host ?? document.body, (on) => this.block(on));
    this.buttonsEl = document.createElement('div');
    this.buttonsEl.className = 'sky-buttons';
    this.buildButtons();
    if (def.cartouche && art && extras?.cartouche) {
      const c = def.cartouche, x = extras.cartouche;
      this.cartouche = new Cartouche(c, {
        doc: document, host: extras.host, art, links: x.links, birth: chart?.birth ?? null,
        line: def.chart.line, fonts: x.fonts,
        hover: (link) => this.onLinkHover(link),
        pick: (link, el) => this.onLinkPick(link, el),
      });
      const s = c.width / art.size[0];
      this.cartouche.view.scale.set(s);
      this.cartouche.view.position.set(c.at[0] - (art.size[0] * s) / 2, c.at[1] - (art.size[1] * s) / 2);
      this.overlay.addChild(this.cartouche.view);
    }
    this.overlay.alpha = 0;
    this.overlay.visible = false;
    this.layout();
    app.renderer.on('resize', () => this.layout());
    app.stage.on('pointermove', (e) => { this.pointer = [e.global.x, e.global.y]; this.onMove(e.global.x, e.global.y); });
    app.stage.on('pointertap', (e) => this.onTap(e.global.x, e.global.y));
    app.canvas.addEventListener('pointerleave', this.onLeave);
    window.addEventListener('blur', this.onBlur);
    app.ticker.add((tk) => this.tick(tk.deltaMS / 1000));
  }

  /** Builds the sky, once the chart's glyph font has loaded (Pixi draws text at once, so it must be ready). */
  static async load(app: Application, def: SkyDef, base: string, themeBase: string, audio: ThemeAudio, chart: NatalChart | null, labelsEl: HTMLElement, surround: string, extras: SkyExtras | null = null): Promise<Sky> {
    // The cartouche's art: a sky without it (none in the theme, or unreadable) simply has no cartouche.
    let art: CartoucheArt | null = null;
    if (def.cartouche && extras?.cartouche) {
      try {
        const res = await fetch(base + def.cartouche.art);
        if (!res.ok) throw new Error(`${res.status}`);
        art = parseArt(await res.text());
        if (art.problems.length) console.info(`[sky] the cartouche's art: ${art.problems.join('; ')}.`);
        if (!art.paths.length) art = null;
        const f = extras.cartouche.fonts;
        await Promise.all([document.fonts.load(`600 16px "${f.plaque}"`), document.fonts.load(`700 16px "${f.links}"`)]).catch(() => {});
      } catch (err) {
        console.warn('[sky] the cartouche could not be drawn:', err);
        art = null;
      }
    }
    const f = def.chart.font;
    // The family is the theme's (registered at startup); files named here are added as well.
    if (f.files?.length) registerFonts([{ family: f.family, files: f.files }], themeBase);
    const aspectGlyphs = Object.values(def.tablets?.aspectKinds ?? {}).map((k) => k.glyph);
    const chars = [...def.chart.signs.map((s) => s.glyph), ...Object.values(def.chart.glyphs), def.chart.retrograde, ...aspectGlyphs].join('');
    await document.fonts.load(`32px "${f.family}"`, chars);
    return new Sky(app, def, audio, chart, labelsEl, surround, themeBase, extras, art);
  }

  private makeLabel(text: string, extra = ''): HTMLDivElement {
    const el = document.createElement('div');
    el.className = `label sky-label ${extra}`.trim();
    el.textContent = text;
    el.style.fontSize = `${this.def.labelStyle.size}px`;
    this.labelsEl.appendChild(el);
    return el;
  }

  private buildObject(od: SkyObjectDef): LiveObject {
    const view = new Container();
    this.overlay.addChild(view);
    const label = this.makeLabel(od.label);
    if (od.kind === 'star') {
      const glow = new Sprite(softDot());
      glow.anchor.set(0.5); glow.blendMode = 'add'; glow.tint = od.glow.color; glow.position.set(...od.at);
      const rays = new Sprite(sparkle());
      rays.anchor.set(0.5); rays.blendMode = 'add'; rays.tint = od.rays.color; rays.position.set(...od.at);
      view.addChild(glow, rays);
      return {
        def: od, view, level: 0, target: 0, label,
        draw(k, t) {
          view.visible = k > 0.003;
          if (!view.visible) return;
          const breath = 1 + 0.06 * Math.sin(t * 2.1);
          glow.width = glow.height = od.glow.radius * 2 * (0.7 + 0.3 * k) * breath;
          glow.alpha = od.glow.intensity * k;
          rays.width = rays.height = od.rays.size * (0.45 + 0.55 * k) * breath;
          rays.alpha = od.rays.intensity * k;
          rays.rotation = 0.04 * Math.sin(t * 0.5);
        },
      };
    }
    const lines = new Graphics();
    lines.blendMode = 'add';
    const names = Object.keys(od.stars);
    for (const [a, b] of od.lines) {
      const p = od.stars[a], q = od.stars[b];
      if (!p || !q) continue; // a line naming a star the constellation doesn't have
      lines.moveTo(p[0], p[1]).lineTo(q[0], q[1]);
    }
    lines.stroke({ color: od.color, width: 2.2, alpha: 1 });
    view.addChild(lines);
    const stars = names.map((n, i) => {
      const [x, y, size] = od.stars[n];
      const halo = new Sprite(softDot());
      halo.anchor.set(0.5); halo.blendMode = 'add'; halo.tint = od.color; halo.position.set(x, y);
      const core = new Sprite(softDot());
      core.anchor.set(0.5); core.blendMode = 'add'; core.position.set(x, y);
      view.addChild(halo, core);
      return { halo, core, size, ph: i * 1.37 };
    });
    return {
      def: od, view, level: 0, target: 0, label,
      draw(k, t) {
        lines.alpha = od.rest.line + (od.hover.line - od.rest.line) * k;
        for (const s of stars) {
          const tw = 0.85 + 0.15 * Math.sin(t * 1.7 + s.ph);
          const swell = 1 + (od.hover.swell - 1) * k;
          s.halo.width = s.halo.height = s.size * 7 * swell;
          s.halo.alpha = (od.rest.star + (od.hover.star - od.rest.star) * k) * 0.55 * tw;
          s.core.width = s.core.height = s.size * 2.4 * swell;
          s.core.alpha = Math.min(1, (od.rest.star + (od.hover.star - od.rest.star) * k) * tw + 0.15);
        }
      },
    };
  }

  /**
   * The buttons under the chart, each only where it has something to raise: aspects needs a
   * chart with aspects to carve, the report a chart with at least one matched note.
   */
  private buildButtons(): void {
    const t = this.def.tablets;
    if (!t || !this.extras || !this.natal) return;
    const chart = this.natal;
    const grid = gridCells(chart, t.aspects.sources);
    if (grid.conflicts.length) console.info(`[sky] pairs with disagreeing aspects (the first by source is carved):\n  ${grid.conflicts.join('\n  ')}`);
    const hasAspects = grid.cells.some((c) => c.shown);
    const hasReport = !!this.extras.notes && reportOrder(chart, this.extras.notes, t.report.lead).length > 0;
    for (const b of this.def.buttons ?? []) {
      if (b.opens === 'aspects' ? !hasAspects : !hasReport) continue;
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'sky-button';
      el.textContent = b.label;
      el.tabIndex = -1;
      el.addEventListener('click', () => this.openTablet(b.opens, el));
      this.buttonsEl.appendChild(el);
      this.buttons.push({ el, at: b.at, ready: false });
    }
    if (this.buttons.length) this.extras.host.appendChild(this.buttonsEl);
  }

  /** Shows the buttons once the chart has drawn in and the sky takes input; hides them otherwise. */
  private showButtons(on: boolean): void {
    for (const b of this.buttons) {
      if (b.ready === on) continue;
      b.ready = on;
      b.el.classList.toggle('on', on);
      b.el.tabIndex = on ? 0 : -1;
      if (!on && document.activeElement === b.el) b.el.blur();
    }
  }

  /** The sky underneath an overlay: no hover, no clicks, no buttons, while any of it runs. */
  private block(on: boolean): void {
    this.buttonsEl.classList.toggle('blocked', on);
    for (const b of this.buttons) b.el.disabled = on;
    if (on) { this.clearHover(); this.cartouche?.setEnabled(false); return; }
    // Closed: light whatever the pointer is over now, cursor included.
    if (this.pointer) this.onMove(...this.pointer);
  }

  /** Whether the sky takes clicks and hover now. */
  private get live(): boolean {
    return this._interactive && this.overlay.visible && !this.overlays.active && !this.preparing.active && !this.readerOn;
  }

  /**
   * The reader opens over the sky (on) or has closed (off). While it is open the sky, its
   * cartouche and any tablet or card beneath wait, taking nothing; closed, focus goes back to
   * `back` (the link that opened it), and whatever the pointer is over lights again.
   */
  setReader(on: boolean, back: HTMLElement | null = null): void {
    if (this.readerOn === on) return;
    this.readerOn = on;
    this.buttonsEl.classList.toggle('blocked', on || this.overlays.active);
    for (const b of this.buttons) b.el.disabled = on || this.overlays.active;
    if (on) {
      this.clearHover();
      this.cartouche?.setEnabled(false);
      if (this.overlays.active) this.overlays.suspend(true);
      return;
    }
    if (this.overlays.active) this.overlays.suspend(false, back);
    else if (back && back.isConnected) {
      // The cartouche link that opened the reader takes focus again: its links take input
      // again first (on the next frame would be too late; a disabled button can't be focused).
      this.cartouche?.setEnabled(this.cartoucheLive);
      this.refocusing = true;
      try { back.focus({ preventScroll: true }); } catch { /* gone */ } finally { this.refocusing = false; }
    }
    if (this.pointer && this.live) this.onMove(...this.pointer);
  }

  /** Whether the reader is open over the sky. */
  get reading(): boolean { return this.readerOn; }

  /**
   * The cartouche link to light changed (under the pointer, else the keyboard's; null when
   * none): its part of the chart lights instead of the wheel's own hover (applied each frame).
   */
  private onLinkHover(link: CartoucheLink | null): void {
    if (link && !this.live) return;
    if (link === this.linkHover) return;
    this.linkHover = link;
    this.applyChartHover();
    if (link) {
      if (this.hoveredObject) { this.hoveredObject.target = 0; this.hoveredObject.label.classList.remove('on'); this.hoveredObject = null; }
      if (!this.refocusing) this.audio.play(this.def.sounds.hover ?? 'hover');
    }
  }

  /** Whether the cartouche's links may take input now (the sky's, besides their own fade). */
  private get cartoucheLive(): boolean {
    return this.live && this.show > 0.5 && this.chart.complete;
  }

  /**
   * What the pointer is over on the wheel, shown unless a cartouche link is lit (the link's
   * whole part outranks it); the wheel's hit is kept, so it lights again once the link goes.
   */
  private applyChartHover(): void {
    const hit = this.linkHover ? null : this.chartHit;
    this.chart.setHover(hit);
    this.chartLabel.classList.toggle('on', hit?.kind === 'body');
  }

  /** A cartouche link pressed: the reader opens on its folder (main.ts). */
  private onLinkPick(link: CartoucheLink, el: HTMLElement): void {
    if (!this.live || !this.extras?.cartouche) return;
    this.audio.play(this.def.sounds.open ?? 'click');
    this.extras.cartouche.open(link, el);
  }

  private tabletDeps(): TabletDeps | null {
    const t = this.def.tablets;
    if (!t || !this.natal || !this.extras) return null;
    return { doc: document, host: this.extras.host, themeBase: this.themeBase, def: t, chartDef: this.def.chart, chart: this.natal, close: () => { this.overlays.escape(); }, links: this.extras.noteLinks ?? null };
  }

  /** Raises a tablet, unless an overlay is already in its life (then nothing happens). */
  private async openTablet(kind: 'aspects' | 'report', opener: HTMLElement): Promise<void> {
    const deps = this.tabletDeps();
    if (!deps || !this.live) return;
    this.audio.play(this.def.sounds.open ?? 'click');
    if (kind === 'aspects') { this.overlays.open(() => aspectsTablet(deps), opener); return; }
    const notes = this.extras!.notes;
    if (!notes) return;
    this.clearHover();
    const ready = await this.preparing.run(() => this.carvedChart());
    if (!ready) { if (this.pointer && this._interactive) this.onMove(...this.pointer); return; } // Esc, Back or leaving cancelled it
    if (!this._interactive || this.overlays.active) return;
    this.overlays.open(() => reportTablet({ ...deps, notes, chartImage: ready.value }), opener);
  }

  /** The chart drawn once in the carving's look, as a picture for the report (null if it can't be drawn). */
  private carvedChart(): Promise<string | null> {
    const t = this.def.tablets;
    if (!t || !this.natal) return Promise.resolve(null);
    this.chartImage ??= (async () => {
      const view = new ChartView(carvedChartDef(this.def.chart, t), this.natal, 2);
      try {
        view.setDrawIn(view.duration);
        view.update(0);
        return await this.app.renderer.extract.base64({ target: view.root, resolution: 1 });
      } catch (err) {
        console.warn('[sky] the report chart could not be drawn:', err);
        return null;
      } finally {
        view.root.destroy({ children: true });
      }
    })();
    return this.chartImage;
  }

  /**
   * Raises a body's card from its glyph, if its sign note has an "In my chart" part. Its arrows
   * turn through every body and angle that has one, clockwise round the wheel.
   */
  private openCard(hit: Extract<ChartHit, { kind: 'body' }>): void {
    const card = this.def.bodyCard;
    const extras = this.extras;
    if (!card || !extras || !cardable(extras.notes?.sign.get(hit.id))) return;
    const chart = this.def.chart;
    const points = this.natal ? chartPoints(this.natal) : [];
    const toScreen = (x: number, y: number): [number, number] => {
      const s = this.overlay.scale.x;
      return [this.overlay.x + x * s, this.overlay.y + y * s];
    };
    const centre = () => toScreen(chart.center[0], chart.center[1]);
    const entry = (h: Extract<ChartHit, { kind: 'body' }>): CardEntry | null => {
      const note = extras.notes?.sign.get(h.id);
      if (!cardable(note)) return null;
      const body = points.find((p) => p.id === h.id);
      const si = body?.sign ? chart.signs.findIndex((s) => nameKey(s.name) === nameKey(body.sign!)) : body ? signPosition(body.longitude).sign : -1;
      const sign = chart.signs[si];
      const lookName = sign ? card.looks[sign.element] : undefined;
      const axis = h.id === 'ascendant' ? chart.axes.ac : h.id === 'midheaven' ? chart.axes.mc : undefined;
      return {
        note,
        style: (lookName ? extras.look(lookName) : null) ?? PLAIN,
        mark: h.angle ? axis : chart.glyphs[h.id],
        label: h.angle,
        sign: sign?.glyph,
        glyph: () => {
          const [gx, gy] = h.angle ? this.chart.labelPlace(h) : [chart.center[0] + h.at[0], chart.center[1] + h.at[1]];
          return toScreen(gx, gy);
        },
      };
    };
    const hits = new Map(this.chart.bodyHits().map((h) => [h.id, h]));
    const order = cardOrder(points.filter((p) => hits.has(p.id)));
    const ids = order.filter((id) => cardable(extras.notes?.sign.get(id)));
    if (!ids.includes(hit.id)) ids.splice(0, 0, hit.id);
    const entries: CardEntry[] = [];
    for (const id of ids) { const e = entry(id === hit.id ? hit : hits.get(id)!); if (e) entries.push(e); }
    const start = ids.indexOf(hit.id);
    const open = this.def.sounds.open ?? 'click';
    this.audio.play(open);
    this.overlays.open(() => bodyCard({
      doc: document, host: extras.host, entries, start, width: card.width, maxHeight: card.maxHeight,
      glyphFont: chart.font.family, centre, close: () => { this.overlays.escape(); },
      turned: () => this.audio.play(open),
      links: extras.noteLinks ?? null,
    }), null);
  }

  private onTap(gx: number, gy: number): void {
    if (!this.live) return;
    const [x, y] = this.toSky(gx, gy);
    // An object opens what it names; one with nothing to open only lights.
    const od = skyObjectAt(this.def.objects, x, y);
    if (od) { if (this.opensNow(od)) { this.audio.play(this.def.sounds.open ?? 'click'); this.extras!.objects!.open(od); } return; }
    const hit = this.chart.hit(x, y);
    if (hit?.kind === 'body') { this.openCard(hit); return; }
    const page = this.pageAt(hit);
    if (page) { this.audio.play(this.def.sounds.open ?? 'click'); this.extras!.wheel!.open(page); }
  }

  /** Whether a click on an object opens something now. */
  private opensNow(od: SkyObjectDef): boolean {
    return !!od.opens && !!this.extras?.objects?.canOpen(od);
  }

  /**
   * The side scroll or the journal over the sky (0 none … 1 fully over it): the sky darkens,
   * and its buttons and cartouche fade away, since they sit above where both are drawn. The
   * sky takes no input meanwhile (main.ts holds it with setReader).
   */
  setCover(k: number): void {
    this.coverDim.alpha = 0.55 * k;
    this.coverDim.visible = k > 0.001;
    const host = this.extras?.host;
    if (host) {
      host.style.opacity = k > 0.001 ? String(1 - k) : '';
      host.style.visibility = k > 0.999 ? 'hidden' : '';
    }
  }

  /** Whether a click there opens something: a body's card, or a sign's or house's page. */
  private clickable(hit: ChartHit): boolean {
    if (!hit) return false;
    if (hit.kind === 'body') return !!this.def.bodyCard && cardable(this.extras?.notes?.sign.get(hit.id));
    return !!this.pageAt(hit);
  }

  /**
   * The page a sign or a house on the wheel opens, once the chart has drawn in (as the
   * cartouche's links wait for it): mid draw-in, a segment not yet drawn opens nothing.
   */
  private pageAt(hit: ChartHit): string | null {
    if (!hit || hit.kind === 'body' || !this.chart.complete) return null;
    return this.extras?.wheel?.pageOf(hit) ?? null;
  }

  /**
   * Esc or Back while a tablet or card is in its life: it closes (an entrance first jumps to its
   * end), and this answers true so the key means nothing else. False when there is none.
   */
  escape(): boolean {
    // The reader over the sky goes first: it is a level of its own (main.ts), above any tablet or card.
    if (this.readerOn) return false;
    if (this.preparing.cancel()) return true; // the report was still being made: it never opens
    return this.overlays.escape();
  }

  /** Runs after each layout while the sky is shown: main uses it to keep the vista's pose in step. */
  onLayout: (() => void) | null = null;

  /** Fits the sky to the screen as the flight's end view. */
  layout(): void {
    const sw = this.app.screen.width, sh = this.app.screen.height;
    const v = fitScene(sw, sh, this.def.flight.view.size, this.def.flight.view.core);
    this.overlay.scale.set(v.scale);
    this.overlay.position.set(v.x, v.y);
    this.flightFill.width = sw;
    this.coverDim.width = sw;
    this.coverDim.height = sh;
    this.flightFill.height = sh;
    this.placeButtons();
    this.placeCartouche();
    this.onLayout?.();
  }

  /** The vista, lifted out of the home scene for the flight, or null to let it go. */
  holdVista(v: Vista | null): void {
    if (v) { this.flight.addChild(v.root); this.flight.visible = true; }
    else { for (const c of [...this.flight.children]) if (c !== this.flightFill) this.flight.removeChild(c); this.flight.visible = false; }
  }

  /** 0 = the chart and the sky's lights hidden, 1 = shown. */
  setShow(k: number): void {
    this.show = k;
    this.overlay.alpha = k;
    this.overlay.visible = k > 0.002;
    this.cartouche?.setVisible(k > 0.5);
    if (this.emptyLabel) this.emptyLabel.classList.toggle('on', k > 0.5 && this.chart.complete);
  }

  /**
   * Back to how the sky looks before its first visit: hidden, the chart undrawn and at rest, no
   * hover. Called before each flight out, so a cached sky never shows last visit's chart.
   */
  reset(): void {
    this.overlays.destroy();
    this.preparing.cancel();
    this.readerOn = false;
    this.setCover(0);
    this.drawing = false;
    this.drawMs = 0;
    this.clearHover();
    this.cartMs = -1;
    this.cartouche?.setTrace(0);
    this.cartouche?.setEnabled(false);
    this.chart.setDrawIn(0);
    this.chart.settle();
    for (const o of this.objects) { o.target = 0; o.level = 0; o.draw(0, this.time); }
    this.setShow(0);
  }

  /** Starts the chart's draw-in from the beginning. */
  drawIn(): void {
    this.drawMs = 0;
    this.drawing = true;
    this.cartMs = -1;
    this.cartouche?.setTrace(0);
    this.chart.setDrawIn(0);
    this.chart.settle();
  }

  /** Stops the draw-in where it is (on Back), so nothing keeps animating while the sky leaves. */
  stopDrawIn(): void {
    this.drawing = false;
  }

  get interactive(): boolean { return this._interactive; }
  set interactive(on: boolean) {
    this._interactive = on;
    if (!on) { this.clearHover(); this.showButtons(false); }
  }

  clearHover(): void {
    this.linkHover = null;
    this.chart.setGroup(null);
    this.cartouche?.markLit(null);
    if (this.hoveredObject) this.hoveredObject.target = 0;
    this.hoveredObject = null;
    for (const o of this.objects) o.label.classList.remove('on');
    this.chartHit = null;
    this.chart.setHover(null);
    this.chartLabel.classList.remove('on');
    pointCursor(false);
  }

  private toSky(gx: number, gy: number): [number, number] {
    const s = this.overlay.scale.x;
    return [(gx - this.overlay.x) / s, (gy - this.overlay.y) / s];
  }

  private onMove(gx: number, gy: number): void {
    if (!this.live) return;
    const [x, y] = this.toSky(gx, gy);
    const def = skyObjectAt(this.def.objects, x, y);
    const o = def ? this.objects.find((q) => q.def === def) ?? null : null;
    if (o !== this.hoveredObject) {
      if (this.hoveredObject) { this.hoveredObject.target = 0; this.hoveredObject.label.classList.remove('on'); }
      this.hoveredObject = o;
      if (o) { o.target = 1; o.label.classList.add('on'); this.audio.play(this.def.sounds.hover ?? 'hover'); }
    }
    // An object under the pointer takes it: it never also lights a chart body.
    const hit = o ? null : this.chart.hit(x, y);
    if (JSON.stringify(hit) !== JSON.stringify(this.chartHit)) {
      this.chartHit = hit;
      if (hit && hit.kind === 'body') this.chartLabel.textContent = hit.label;
      this.applyChartHover();
    }
    // Only a glyph whose card has something to show takes a click; the rest keep the arrow.
    pointCursor(o ? this.opensNow(o.def) : this.clickable(hit));
  }

  private placeButtons(): void {
    for (const b of this.buttons) this.place(b.el, b.at[0], b.at[1]);
  }

  private placeCartouche(): void {
    const c = this.cartouche;
    if (!c) return;
    const s = this.overlay.scale.x;
    c.layout([this.overlay.x + c.view.x * s, this.overlay.y + c.view.y * s], s);
  }

  private place(el: HTMLElement, x: number, y: number): void {
    const s = this.overlay.scale.x;
    el.style.left = `${this.overlay.x + x * s}px`;
    el.style.top = `${this.overlay.y + y * s}px`;
  }

  private tick(dt: number): void {
    if (!this.overlay.visible) return;
    dt = Math.min(dt, 0.05);
    this.time += dt;
    for (const fx of this.effects) fx.update(dt, this.time);
    if (this.drawing) {
      this.drawMs += dt * 1000;
      this.chart.setDrawIn(this.drawMs);
      if (this.chart.complete) { this.drawing = false; this.setShow(this.show); }
    }
    // The buttons come with the chart: once it has drawn in, while the sky takes input.
    this.showButtons(this._interactive && this.chart.complete && this.show > 0.5);
    // The cartouche traces in alongside the chart, from the start of its draw-in (and stops
    // with it, on Back), then breathes; its links take input once its words are shown and the
    // chart has drawn in, while the sky takes input.
    const cart = this.cartouche;
    if (cart) {
      if (this.drawing || this.chart.complete) {
        if (this.cartMs < 0) this.cartMs = 0;
        else if (!cart.complete) this.cartMs += dt * 1000;
        cart.setTrace(this.cartMs);
      }
      cart.breathe(this.time);
      cart.setEnabled(this.cartoucheLive);
    }
    // What the chart lights, by priority: nothing while the sky waits (a reader, tablet, card or
    // flight); a cartouche link's whole part (the pointer's link, else the keyboard's); else
    // what the pointer is over on the wheel.
    const lit = linkLight(this.live, !!cart?.enabled, cart?.active ?? null);
    if (lit.link !== this.linkHover) { this.linkHover = lit.link; this.applyChartHover(); }
    this.chart.setGroup(lit.group);
    cart?.markLit(lit.link);
    this.chart.update(dt);
    for (const o of this.objects) {
      o.level += (o.target - o.level) * Math.min(1, dt * 7);
      if (o.level < 0.002 && o.target === 0) o.level = 0;
      o.draw(o.level, this.time);
      if (o.label.classList.contains('on')) this.place(o.label, o.def.labelAt[0], o.def.labelAt[1]);
    }
    if (this.chartHit?.kind === 'body') this.place(this.chartLabel, ...this.chart.labelPlace(this.chartHit));
    if (this.emptyLabel) this.place(this.emptyLabel, this.def.chart.center[0], this.def.chart.center[1]);
  }
}
