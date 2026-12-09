// The natal wheel, drawn in starlight over the sky: the sign band, the houses at their cusps,
// the four axes at their true longitudes, the bodies' glyphs (spread apart where they crowd,
// with ticks at their true degrees), and the aspect lines between true degrees. It draws itself
// in on arrival (rings, then signs, bodies and aspects), and under the pointer a body lights its
// aspects and a sign or house glows. Its look comes from the theme's chart (types.ts ChartDef);
// its geometry from wheel.ts. With no chart, it is the bare sign band, the empty house ring and
// the theme's empty-wheel line: no axes and no houses are made up.
import { BlurFilter, Container, Graphics, Text } from 'pixi.js';
import type { ChartDef } from '../types';
import type { NatalChart } from './natal';
import { angleAt, aspectLines, axes, bodyLabel, cuspLines, houseSegments, pickBody, segmentAt, spreadGlyphs, wallClearance, wheelAngle, wheelPoint, type AspectLine } from './wheel';

/** A whole part of the wheel lit at once: the sign band and its glyphs, the bodies, or the houses. */
export type ChartGroup = 'signs' | 'bodies' | 'houses';

/** What the pointer is over on the wheel. */
export type ChartHit =
  | { kind: 'body'; id: string; label: string; at: [number, number]; angle: boolean }
  | { kind: 'sign'; index: number; name: string }
  | { kind: 'house'; index: number }
  | null;

interface BodyMark { id: string; label: string; at: [number, number]; view: Container; level: number; angle: boolean; glyph?: Text; glow?: Text; tick?: [number, number][] }
interface GlowMark { text: Text; glow: Text; level: number }
interface AspectMark { line: AspectLine; view: Graphics; from: [number, number]; to: [number, number]; color: string }

const rad = (a: number) => (a * Math.PI) / 180;

export class ChartView {
  /** In the sky's pixels, with the wheel's centre at the origin. */
  readonly root = new Container();
  private rings = new Container();
  private ringMask = new Graphics();
  private signGlyphs: Text[] = [];
  /** Each sign glyph and house numeral with its hover glow, by index (0 = Aries / house I). */
  private signGlows: GlowMark[] = [];
  private numerals: GlowMark[] = [];
  private bodies: BodyMark[] = [];
  private aspects: AspectMark[] = [];
  private aspectLayer = new Container();
  private glowLayer = new Graphics();
  /** The parts a group dims or lights as one: the sign glyphs, the bodies, the house numerals and lines. */
  private signLayer = new Container();
  private bodyLayer = new Container();
  private numeralLayer = new Container();
  private houseLines: Container | null = null;
  /** The band's and the houses' lines drawn again over themselves, as added light, while their group is lit. */
  private bandLit: Container | null = null;
  private houseLit: Container | null = null;
  private groupGlow = new Graphics();
  private hovered: ChartHit = null;
  private glowLevel = 0;
  private group: ChartGroup | null = null;
  /** The group lit now or last (kept while it fades out), and how far it is lit. */
  private groupShown: ChartGroup | null = null;
  private groupLevel = 0;
  private drawn = 0; // ms of the draw-in shown so far
  private readonly asc: number | null;
  private readonly total: number;

  constructor(private def: ChartDef, private chart: NatalChart | null, private resolution = 2) {
    this.asc = chart ? chart.ascendant.longitude : null;
    const d = def.drawIn;
    this.total = d.rings + d.signs + d.bodies + d.aspects;
    this.root.position.set(def.center[0], def.center[1]);
    this.build();
    this.setDrawIn(0);
  }

  private r(share: number): number { return this.def.radius * share; }
  private at(lon: number, share: number): [number, number] { return wheelPoint(0, 0, this.r(share), wheelAngle(lon, this.asc)); }

  private text(s: string, size: number, color: string, family = this.def.font.family): Text {
    // Padding: a glyph reaching past its font's line box (Quivira's ♅ hangs below it) is never cut off.
    const t = new Text({ text: s, style: { fontFamily: [family, 'serif'], fontSize: size, fill: color, padding: Math.ceil(size * 0.3) }, resolution: this.resolution });
    t.anchor.set(0.5);
    return t;
  }

  /**
   * Lines drawn by `draw`, with the theme's soft halos under them: `draw` is called once for the
   * line itself and once per halo, and `st(width, alpha)` gives the stroke for that pass.
   */
  private glowLines(draw: (g: Graphics, st: (width: number, alpha: number) => { color: string; width: number; alpha: number }) => void): Container {
    const L = this.def.line;
    const c = new Container();
    for (const halo of L.glow ?? []) {
      const g = new Graphics();
      g.blendMode = 'add';
      draw(g, (w, a) => ({ color: L.color, width: w * halo.width, alpha: halo.alpha * (a / L.alpha) }));
      c.addChild(g);
    }
    const core = new Graphics();
    draw(core, (w, a) => ({ color: L.color, width: w, alpha: a }));
    c.addChild(core);
    return c;
  }

  /** Lines drawn again as added light over themselves, unseen until their group is lit (its alpha). */
  private litCopy(draw: (g: Graphics, st: (width: number, alpha: number) => { color: string; width: number; alpha: number }) => void): Container {
    const c = this.glowLines(draw);
    for (const child of c.children) child.blendMode = 'add';
    c.alpha = 0;
    c.visible = false;
    return c;
  }

  /** A glyph's glow: the same glyph in its color, thickened and blurred, shown under it while hovered. */
  private glowText(s: string, size: number, color: string, family?: string): Text {
    const blur = size * (this.def.hoverGlyph?.glow ?? 0.25);
    const t = this.text(s, size, color, family);
    t.style.stroke = { color, width: size * 0.14, join: 'round' };
    t.style.padding = Math.ceil(blur * 2);
    t.filters = [new BlurFilter({ strength: blur, quality: 3 })];
    t.blendMode = 'add';
    t.alpha = 0;
    t.visible = false;
    return t;
  }

  private build(): void {
    const { def, chart } = this;
    const L = def.line, R = def.rings;
    // The rings, traced in under a sweeping mask.
    // The band's faint dark tint, so its glyphs read against the stars.
    const tint = new Graphics();
    tint.circle(0, 0, this.r(1)).fill({ color: L.band, alpha: L.bandAlpha });
    tint.circle(0, 0, this.r(R.band)).cut();
    // The sign band's lines: its two circles, the sign dividers and the degree ticks.
    const band = (g: Graphics, st: (width: number, alpha: number) => { color: string; width: number; alpha: number }) => {
      g.circle(0, 0, this.r(1)).stroke(st(L.width, L.alpha));
      g.circle(0, 0, this.r(R.band)).stroke(st(L.width, L.alpha));
      for (let i = 0; i < 12; i++) {
        const [x1, y1] = this.at(i * 30, R.band), [x2, y2] = this.at(i * 30, 1);
        g.moveTo(x1, y1).lineTo(x2, y2);
      }
      g.stroke(st(L.width, L.alpha));
      for (let d = 0; d < 360; d++) {
        const [x1, y1] = this.at(d, R.band), [x2, y2] = this.at(d, R.band - (d % 5 === 0 ? 0.018 : 0.009));
        g.moveTo(x1, y1).lineTo(x2, y2);
      }
      g.stroke(st(L.width * 0.6, L.alpha * 0.7));
    };
    const g = this.glowLines((g, st) => {
      band(g, st);
      g.circle(0, 0, this.r(R.ticks)).stroke(st(L.width, L.alpha * 0.6));
      g.circle(0, 0, this.r(R.inner)).stroke(st(L.width, L.alpha));
    });
    this.bandLit = this.litCopy(band);
    this.rings.addChild(tint, g, this.bandLit);

    if (chart) {
      // Houses at their cusps, except where an axis already marks one; the four axes heavier, at their true longitudes, through the band.
      const ax = axes(chart);
      const houses = (h: Graphics, st: (width: number, alpha: number) => { color: string; width: number; alpha: number }) => {
        for (const c of cuspLines(chart.cusps, [ax.ac, ax.dc, ax.mc, ax.ic])) {
          const [x1, y1] = this.at(c, R.inner), [x2, y2] = this.at(c, R.band);
          h.moveTo(x1, y1).lineTo(x2, y2);
        }
        h.stroke(st(L.width, L.alpha * 0.55));
        for (const lon of [ax.ac, ax.dc, ax.mc, ax.ic]) {
          const [x1, y1] = this.at(lon, R.inner), [x2, y2] = this.at(lon, 1);
          h.moveTo(x1, y1).lineTo(x2, y2);
        }
        h.stroke(st(L.axis, L.alpha));
      };
      const h = this.glowLines(houses);
      this.houseLines = h;
      this.houseLit = this.litCopy(houses);
      this.rings.addChild(h, this.houseLit, this.numeralLayer);
      for (const seg of houseSegments(chart.cusps)) {
        const numeral = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'][seg.house - 1];
        const at = this.at(seg.mid, R.numerals);
        const glow = this.glowText(numeral, this.r(def.numeralSize), L.color, 'EB Garamond');
        const t = this.text(numeral, this.r(def.numeralSize), L.color, 'EB Garamond');
        t.alpha = 0.7;
        glow.position.set(...at);
        t.position.set(...at);
        this.numeralLayer.addChild(glow, t);
        this.numerals[seg.house - 1] = { text: t, glow, level: 0 };
      }
      const labels: [string, number, number][] = [[def.axes.ac, ax.ac, -5], [def.axes.dc, ax.dc, -5], [def.axes.mc, ax.mc, 5], [def.axes.ic, ax.ic, 5]];
      for (const [s, lon, off] of labels) {
        const t = this.text(s, this.r(def.numeralSize * 0.95), L.color, 'serif');
        t.style.fontFamily = ['Cinzel', 'serif'];
        t.position.set(...this.at(lon + off, (R.band + R.ticks) / 2));
        this.rings.addChild(t);
      }
    }
    this.ringMask = new Graphics();
    this.groupGlow.alpha = 0;
    this.root.addChild(this.glowLayer, this.groupGlow, this.rings, this.ringMask);
    this.rings.mask = this.ringMask;

    // The sign glyphs in the band, in their elements' colors.
    def.signs.forEach((s, i) => {
      const color = def.elements[s.element] ?? L.color;
      const at = this.at(i * 30 + 15, (1 + R.band) / 2);
      const glow = this.glowText(s.glyph, this.r(def.signSize), color);
      const t = this.text(s.glyph, this.r(def.signSize), color);
      glow.position.set(...at);
      t.position.set(...at);
      this.signGlyphs.push(t);
      this.signGlows.push({ text: t, glow, level: 0 });
      this.signLayer.addChild(glow, t);
    });
    this.root.addChild(this.signLayer, this.aspectLayer, this.bodyLayer);
    // The whole band's soft light, for the signs lit as one.
    this.groupGlow.circle(0, 0, this.r(1)).fill({ color: def.segmentGlow.color, alpha: 1 });
    this.groupGlow.circle(0, 0, this.r(R.band)).cut();
    if (!chart) return; // the empty wheel's line is the sky's label (sky.ts)

    // Aspect lines between true degrees on the inner circle, each its own line so it can light alone.
    for (const line of aspectLines(chart, def.aspects)) {
      const color = def.aspects.colors[line.aspect];
      if (!color) continue;
      const view = new Graphics();
      view.blendMode = 'add';
      this.aspectLayer.addChild(view);
      this.aspects.push({ line, view, from: this.at(line.from, R.inner), to: this.at(line.to, R.inner), color });
    }

    // Bodies: a tick at the true degree, a short lead to the glyph where it was spread, the ℞.
    const all = chart.bodies;
    const ax = axes(chart);
    const walls = [ax.ac, ax.dc, ax.mc, ax.ic].map((l) => wheelAngle(l, this.asc));
    const trueA = all.map((b) => wheelAngle(b.longitude, this.asc));
    const shown = spreadGlyphs(trueA, walls, def.minGap, wallClearance);
    const ink = def.glyphColor ?? L.color;
    all.forEach((b, i) => {
      const mark = new Container();
      let glyphText: Text | undefined, glowText: Text | undefined;
      const glyph = def.glyphs[b.id];
      const gp = wheelPoint(0, 0, this.r(R.glyphs), shown[i]);
      if (glyph) {
        const t = this.text(glyph, this.r(def.glyphSize), ink);
        t.position.set(...gp);
        mark.addChild(t);
        const glow = this.glowText(glyph, this.r(def.glyphSize), ink);
        glow.position.set(...gp);
        mark.addChildAt(glow, 0);
        glyphText = t; glowText = glow;
      } else {
        // A body the theme has no glyph for: a small star, never a missing-glyph box.
        const dot = new Graphics().circle(gp[0], gp[1], this.r(0.012)).fill({ color: ink, alpha: 0.95 });
        mark.addChild(dot);
      }
      if (b.retrograde) {
        const t = this.text(def.retrograde, this.r(def.glyphSize * 0.45), ink);
        t.alpha = 0.75;
        t.position.set(...wheelPoint(0, 0, this.r(R.retrograde), shown[i]));
        mark.addChild(t);
      }
      this.bodyLayer.addChild(mark);
      // Its tick at the true degree and the lead out to the glyph, picked as the glyph is.
      const tick: [number, number][] = [
        wheelPoint(0, 0, this.r(R.ticks), trueA[i]),
        wheelPoint(0, 0, this.r(R.ticks - 0.022), trueA[i]),
        wheelPoint(0, 0, this.r(R.ticks - 0.032), shown[i]),
      ];
      this.bodies.push({ id: b.id, label: bodyLabel(b), at: gp, view: mark, level: 0, angle: false, glyph: glyphText, glow: glowText, tick });
    });
    const ticks = this.glowLines((g, st) => {
      all.forEach((_, i) => {
        const [t1x, t1y] = wheelPoint(0, 0, this.r(R.ticks), trueA[i]);
        const [t2x, t2y] = wheelPoint(0, 0, this.r(R.ticks - 0.022), trueA[i]);
        const [t3x, t3y] = wheelPoint(0, 0, this.r(R.ticks - 0.032), shown[i]);
        g.moveTo(t1x, t1y).lineTo(t2x, t2y).lineTo(t3x, t3y);
      });
      g.stroke(st(L.width, L.alpha));
    });
    this.rings.addChild(ticks);
    // The Ascendant and Midheaven are picked by their axis labels.
    for (const [b, lon, off] of [[chart.ascendant, ax.ac, -5], [chart.midheaven, ax.mc, 5]] as const) {
      this.bodies.push({ id: b.id, label: bodyLabel(b), at: this.at(lon + off, (R.band + R.ticks) / 2), view: new Container(), level: 0, angle: true });
    }
  }

  /** The draw-in at `ms` milliseconds: rings sweep round from the Ascendant, then signs, bodies and aspects come in. */
  setDrawIn(ms: number): void {
    this.drawn = Math.max(0, Math.min(this.total, ms));
    const d = this.def.drawIn;
    const part = (from: number, len: number) => Math.min(1, Math.max(0, (this.drawn - from) / Math.max(1, len)));
    const ring = part(0, d.rings), signs = part(d.rings * 0.6, d.signs), bodies = part(d.rings + d.signs * 0.6, d.bodies);
    const aspects = part(d.rings + d.signs + d.bodies * 0.7, d.aspects);
    // The sweep: a pie from the left (where the Ascendant is) round counter-clockwise.
    const m = this.ringMask.clear();
    this.rings.visible = ring > 0.002; // (a pie with no area makes no geometry to mask with)
    if (ring >= 1 || !this.rings.visible) { this.rings.mask = null; this.ringMask.visible = false; }
    else {
      this.rings.mask = this.ringMask;
      this.ringMask.visible = true;
      const R = this.r(1.05);
      m.moveTo(0, 0);
      const steps = Math.max(2, Math.ceil(64 * ring));
      for (let i = 0; i <= steps; i++) {
        const a = rad(180 + 360 * ring * (i / steps));
        m.lineTo(R * Math.cos(a), -R * Math.sin(a));
      }
      m.closePath().fill({ color: 0xffffff });
    }
    this.signGlyphs.forEach((t, i) => { t.alpha = Math.min(1, Math.max(0, signs * 12 - i * 0.8)); });
    const nb = this.bodies.length;
    this.bodies.forEach((b, i) => { b.view.alpha = Math.min(1, Math.max(0, bodies * (nb + 2) - i)); });
    this.aspects.forEach((a, i) => this.drawAspect(a, Math.min(1, Math.max(0, aspects * 1.6 - (i / Math.max(1, this.aspects.length)) * 0.6))));
  }

  /** Whether the draw-in has finished. */
  get complete(): boolean { return this.drawn >= this.total; }
  get duration(): number { return this.total; }

  private drawAspect(a: AspectMark, k: number): void {
    const v = a.view.clear();
    if (k <= 0) return;
    const [x1, y1] = a.from, [x2, y2] = a.to;
    const x = x1 + (x2 - x1) * k, y = y1 + (y2 - y1) * k;
    const w = this.def.aspects.width;
    v.moveTo(x1, y1).lineTo(x, y).stroke({ color: a.color, width: w * 4, alpha: 0.18 });
    v.moveTo(x1, y1).lineTo(x, y).stroke({ color: a.color, width: w, alpha: 0.9 });
  }

  /** What is under a point in the sky's pixels. */
  hit(x: number, y: number): ChartHit {
    const lx = x - this.def.center[0], ly = y - this.def.center[1];
    const d = Math.hypot(lx, ly) / this.def.radius;
    const R = this.def.rings;
    if (this.complete || this.drawn > 0) {
      // In order: a glyph (the nearest), then a tick at a body's true degree with its lead (the
      // nearest), then the sign or house under the point.
      const i = pickBody(this.bodies.map((b) => b.at), this.bodies.map((b) => b.tick ?? []), lx, ly, this.r(this.def.glyphSize * 0.75), this.r(0.014));
      if (i >= 0) { const b = this.bodies[i]; return { kind: 'body', id: b.id, label: b.label, at: b.at, angle: b.angle }; }
    }
    const lon = this.lonAt(lx, ly);
    if (d >= R.band && d <= 1) {
      const index = Math.floor(lon / 30) % 12;
      return { kind: 'sign', index, name: this.def.signs[index]?.name ?? '' };
    }
    if (this.chart && d >= R.inner && d < R.band) {
      const index = segmentAt(this.chart.cusps, lon);
      if (index >= 0) return { kind: 'house', index };
    }
    return null;
  }

  /** The longitude at a point (chart-local). */
  private lonAt(lx: number, ly: number): number {
    const a = angleAt(0, 0, lx, ly);
    return (((a - 180 + (this.asc ?? 0)) % 360) + 360) % 360;
  }

  /**
   * Where a body's hover label goes, in the sky's pixels: just above its glyph; for an angle
   * (picked by its axis label), outside the wheel along its axis, clear of the band.
   */
  labelPlace(h: Extract<ChartHit, { kind: 'body' }>): [number, number] {
    const [cx, cy] = this.def.center, [x, y] = h.at;
    if (h.angle) {
      const d = Math.hypot(x, y) || 1, r = this.r(1.1);
      return [cx + (x / d) * r, cy + (y / d) * r];
    }
    return [cx + x, cy + y - this.r(this.def.glyphSize) * 1.05];
  }

  /** Lights what the pointer is over: a body's aspects, or a sign's or house's segment. */
  setHover(h: ChartHit): void {
    const same = JSON.stringify(h) === JSON.stringify(this.hovered);
    this.hovered = h;
    if (same) return;
    const g = this.glowLayer.clear();
    if (h && (h.kind === 'sign' || h.kind === 'house')) {
      const R = this.def.rings;
      let from: number, to: number, r0: number, r1: number;
      if (h.kind === 'sign') { from = h.index * 30; to = from + 30; r0 = R.band; r1 = 1; }
      else {
        const c = this.chart!.cusps; from = c[h.index]; to = c[(h.index + 1) % 12];
        if (to < from) to += 360;
        r0 = R.inner; r1 = R.band;
      }
      const pts: number[] = [];
      const n = 24;
      for (let i = 0; i <= n; i++) pts.push(...this.at(from + ((to - from) * i) / n, r1));
      for (let i = n; i >= 0; i--) pts.push(...this.at(from + ((to - from) * i) / n, r0));
      g.poly(pts).fill({ color: this.def.segmentGlow.color, alpha: 1 });
    }
  }

  /**
   * Lights a whole part of the wheel at once (a cartouche link under the pointer), or none.
   * The rest dims a little; a body's own hover is set aside meanwhile (the sky clears it).
   */
  setGroup(group: ChartGroup | null): void {
    this.group = group;
    if (group) this.groupShown = group;
  }

  /** The group lit now (null for none). */
  get litGroup(): ChartGroup | null { return this.group; }

  /** Eases the hover lights. */
  update(dt: number): void {
    const h = this.hovered;
    const G = this.def.group ?? { dim: 0.7, boost: 0.85, grow: 0 };
    this.groupLevel += ((this.group ? 1 : 0) - this.groupLevel) * Math.min(1, dt * 8);
    if (!this.group && this.groupLevel < 0.002) { this.groupLevel = 0; this.groupShown = null; }
    const gl = this.groupLevel, gs = this.groupShown;
    const dimmed = (part: ChartGroup) => (gs && gs !== part ? 1 - (1 - G.dim) * gl : 1);
    this.signLayer.alpha = dimmed('signs');
    this.bodyLayer.alpha = dimmed('bodies');
    this.numeralLayer.alpha = dimmed('houses');
    if (this.houseLines) this.houseLines.alpha = dimmed('houses');
    const light = (c: Container | null, on: boolean) => { if (!c) return; c.alpha = on ? G.boost * gl : 0; c.visible = c.alpha > 0.002; };
    light(this.bandLit, gs === 'signs');
    light(this.houseLit, gs === 'houses');
    this.groupGlow.alpha = gs === 'signs' ? this.def.segmentGlow.alpha * gl : 0;
    this.groupGlow.visible = this.groupGlow.alpha > 0.002;
    const seg = !!h && (h.kind === 'sign' || h.kind === 'house');
    this.glowLevel += ((seg ? 1 : 0) - this.glowLevel) * Math.min(1, dt * 8);
    this.glowLayer.alpha = this.def.segmentGlow.alpha * this.glowLevel;
    const lit = h && h.kind === 'body' ? h.id : null;
    const A = this.def.aspects;
    for (const a of this.aspects) {
      const base = lit === null ? A.rest : (a.line.a === lit || a.line.b === lit ? A.lit : A.dim);
      const want = gs ? base + (A.dim - base) * gl : base;
      a.view.alpha += (want - a.view.alpha) * Math.min(1, dt * 8);
    }
    const HG = this.def.hoverGlyph ?? { grow: 0.18, glow: 0.25, alpha: 0.9 };
    const ease = Math.min(1, dt * 9);
    // A glyph lit by its own hover grows; lit with its whole group, it only glows (`group.grow`).
    const groupOn = (part: ChartGroup) => (this.group === part ? 1 : 0);
    const growOf = (own: boolean) => (own ? HG.grow : G.grow);
    for (const b of this.bodies) {
      const own = b.id === lit;
      b.level += (Math.max(own ? 1 : 0, b.angle ? 0 : groupOn('bodies')) - b.level) * ease;
      const grow = growOf(own);
      b.glyph?.scale.set(1 + grow * b.level);
      if (b.glow) { b.glow.scale.set(1 + grow * b.level); b.glow.alpha = HG.alpha * b.level; b.glow.visible = b.level > 0.01; }
    }
    const glowTo = (m: GlowMark, own: boolean, part: ChartGroup) => {
      m.level += (Math.max(own ? 1 : 0, groupOn(part)) - m.level) * ease;
      const grow = growOf(own);
      m.text.scale.set(1 + grow * m.level);
      m.glow.scale.set(1 + grow * m.level);
      m.glow.alpha = HG.alpha * m.level;
      m.glow.visible = m.level > 0.01; // (no blur drawn while it is out)
    };
    this.signGlows.forEach((m, i) => glowTo(m, !!h && h.kind === 'sign' && h.index === i, 'signs'));
    this.numerals.forEach((m, i) => glowTo(m, !!h && h.kind === 'house' && h.index === i, 'houses'));
  }

  /** Everything at rest straight away, for the first frame: no hover, no glow, aspects at their resting brightness. */
  settle(): void {
    this.setHover(null);
    this.setGroup(null);
    this.groupLevel = 0;
    this.groupShown = null;
    for (const a of this.aspects) a.view.alpha = this.def.aspects.rest;
    this.glowLevel = 0;
    this.glowLayer.alpha = 0;
    for (const b of this.bodies) b.level = 0;
    for (const m of [...this.signGlows, ...this.numerals]) m.level = 0;
    this.update(0);
  }

  get aspectCount(): number { return this.aspects.length; }
  get bodyCount(): number { return this.bodies.length; }

  /** What a group lights, for checks: the bodies' ids (angles never), the sign glyphs, the house numerals. */
  groupParts(group: ChartGroup): { bodies: string[]; signs: number; numerals: number; lines: boolean } {
    return {
      bodies: group === 'bodies' ? this.bodies.filter((b) => !b.angle).map((b) => b.id) : [],
      signs: group === 'signs' ? this.signGlows.length : 0,
      numerals: group === 'houses' ? this.numerals.filter(Boolean).length : 0,
      lines: group === 'signs' ? !!this.bandLit : group === 'houses' ? !!this.houseLit : false,
    };
  }

  /** How lit each part is now, for checks: the group's level, and the glow of each glyph by kind. */
  lightState(): { group: ChartGroup | null; level: number; signLayer: number; bodyLayer: number; numeralLayer: number; bodies: Record<string, number>; signs: number[]; numerals: number[]; bandLit: number; houseLit: number; aspectLayer: number; scales: Record<string, number> } {
    return {
      group: this.groupShown, level: this.groupLevel,
      signLayer: this.signLayer.alpha, bodyLayer: this.bodyLayer.alpha, numeralLayer: this.numeralLayer.alpha,
      bodies: Object.fromEntries(this.bodies.map((b) => [b.id, b.level])),
      signs: this.signGlows.map((m) => m.level), numerals: this.numerals.map((m) => m?.level ?? 0),
      bandLit: this.bandLit?.alpha ?? 0, houseLit: this.houseLit?.alpha ?? 0, aspectLayer: this.aspectLayer.alpha,
      scales: Object.fromEntries(this.bodies.filter((b) => b.glyph).map((b) => [b.id, b.glyph!.scale.x])),
    };
  }

  /** Every body and angle as a hit, as if picked: the body cards' arrows turn through them. */
  bodyHits(): Extract<ChartHit, { kind: 'body' }>[] {
    return this.bodies.map((b) => ({ kind: 'body', id: b.id, label: b.label, at: b.at, angle: b.angle }));
  }

  destroy(): void {
    this.root.destroy({ children: true });
  }
}
