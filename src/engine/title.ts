import { Color, Container, Geometry, Graphics, Mesh, Shader, Sprite, Texture } from 'pixi.js';
import type { TitleDef } from './types';
import type { SoundHandle, ThemeAudio } from './audio';
import { softDot, sparkle } from './textures';
import { fitScale, fontChars, penAt, penPath, TitleClock, titleText, type PenPath, type TitleTiming } from './titlepath';

// The grimoire's title, written in light above the home scene's book. A hand (a font, never
// shown as text) gives the letters' shapes; a pen of light writes them in the order a pen
// would, they hold, glowing, with motes drifting off them, and break into sparks that drift
// up the beam. prepareTitle() works everything out once; a TitleWriter plays it as often as
// it is asked (never twice at once), stops it early, and lets it go for good.

/** The title's settings with every default filled in. */
export interface TitleSettings {
  font: { file: string; family: string };
  box: [number, number, number, number];
  maxLength: number;
  resolution: number;
  padding: number;
  timing: TitleTiming;
  colors: { core: string; gold: string; amber: string; moon: string };
  light: { core: number; ink: number; near: number; middle: number; wide: number; moon: number };
  glow: { near: number; middle: number; wide: number };
  motes: { count: number; rate: number; size: number; rise: number };
  stars: { count: number; size: number };
  wisps: { count: number; height: number };
  sway: number;
  pen: number;
  beam: [number, number, number] | null;
  sounds: { write?: string; dissolve?: string };
}

const num = (v: unknown, f: number, min = 0) => (typeof v === 'number' && Number.isFinite(v) && v >= min ? v : f);
const str = (v: unknown, f: string) => (typeof v === 'string' && v ? v : f);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const pair = (v: unknown): v is number[] => Array.isArray(v) && v.every((n) => typeof n === 'number' && Number.isFinite(n));

/** A scene's title settings, checked: null when it has none, or no usable font or box (then home simply has no title). */
export function titleSettings(def: TitleDef | undefined | null): TitleSettings | null {
  if (!def || typeof def !== 'object') return null;
  const f = obj(def.font);
  if (typeof f.file !== 'string' || !f.file || typeof f.family !== 'string' || !f.family) return null;
  if (!pair(def.box) || def.box.length !== 4 || def.box[2] <= 0 || def.box[3] <= 0) return null;
  const t = obj(def.timing), c = obj(def.colors), l = obj(def.light), g = obj(def.glow), m = obj(def.motes);
  const st = obj(def.stars), w = obj(def.wisps), snd = obj(def.sounds);
  return {
    font: { file: f.file, family: f.family },
    box: [def.box[0], def.box[1], def.box[2], def.box[3]],
    maxLength: Math.floor(num(def.maxLength, 18, 1)),
    resolution: Math.min(4, num(def.resolution, 3, 1)),
    padding: num(def.padding, 48),
    timing: { write: num(t.write, 2.6, 0.1), hold: num(t.hold, 26, 0), dissolve: num(t.dissolve, 1.9, 0.1) },
    colors: { core: str(c.core, '#fff5dc'), gold: str(c.gold, '#ffb34d'), amber: str(c.amber, '#ff801f'), moon: str(c.moon, '#8cadff') },
    light: { core: num(l.core, 1.8), ink: num(l.ink, 0.9), near: num(l.near, 0.9), middle: num(l.middle, 0.75), wide: num(l.wide, 0.45), moon: num(l.moon, 0.12) },
    glow: { near: num(g.near, 1.5, 0.1), middle: num(g.middle, 5, 0.1), wide: num(g.wide, 16, 0.1) },
    motes: { count: Math.floor(num(m.count, 700)), rate: num(m.rate, 160), size: num(m.size, 2.2), rise: num(m.rise, 14) },
    stars: { count: Math.floor(num(st.count, 5)), size: num(st.size, 7) },
    wisps: { count: Math.floor(num(w.count, 5)), height: num(w.height, 60) },
    sway: num(def.sway, 1.4),
    pen: num(def.pen, 16),
    beam: pair(def.beam) && def.beam.length === 3 ? [def.beam[0], def.beam[1], def.beam[2]] : null,
    sounds: { write: typeof snd.write === 'string' ? snd.write : undefined, dissolve: typeof snd.dissolve === 'string' ? snd.dissolve : undefined },
  };
}

/** Loads a title's hand under its family name and reads which characters it draws. Throws when it can't. */
export async function loadHand(s: TitleSettings, themeBase: string): Promise<Set<number>> {
  const res = await fetch(themeBase + s.font.file);
  if (!res.ok) throw new Error(`the title's hand (${s.font.file}) could not load`);
  const buf = await res.arrayBuffer();
  const face = new FontFace(s.font.family, buf.slice(0));
  await face.load();
  document.fonts.add(face);
  return fontChars(buf);
}

/** Everything worked out for one title, in its own texture pixels (resolution × scene pixels). */
export interface PreparedTitle {
  text: string;
  /** Texture size, and where its top-left sits in the scene (scene pixels). */
  w: number;
  h: number;
  x: number;
  y: number;
  /** Texture pixels per scene pixel. */
  res: number;
  path: PenPath;
  /** The light's maps (see the shader): ink, pen time, dissolve noise; core, near and middle glow; wide glow. */
  maps: [HTMLCanvasElement, HTMLCanvasElement, HTMLCanvasElement];
  /** Where motes come from: ink pixels (texture pixels) with their pen time and dissolve noise. */
  sources: { x: Float32Array; y: Float32Array; t: Float32Array; n: Float32Array };
}

/** Smooth value noise over a w × h grid, two octaves, cells `cell` pixels wide, spread evenly over 0..1. */
function valueNoise(w: number, h: number, cell: number): Float32Array {
  const out = new Float32Array(w * h);
  let amp = 1, total = 0;
  for (let octave = 0; octave < 2; octave++) {
    const gw = Math.ceil(w / cell) + 2, gh = Math.ceil(h / cell) + 2;
    const grid = new Float32Array(gw * gh).map(() => Math.random());
    for (let y = 0; y < h; y++) {
      const gy = y / cell, iy = Math.floor(gy), fy = gy - iy, sy = fy * fy * (3 - 2 * fy);
      for (let x = 0; x < w; x++) {
        const gx = x / cell, ix = Math.floor(gx), fx = gx - ix, sx = fx * fx * (3 - 2 * fx);
        const a = grid[iy * gw + ix], b = grid[iy * gw + ix + 1], c = grid[(iy + 1) * gw + ix], d = grid[(iy + 1) * gw + ix + 1];
        out[y * w + x] += amp * (a + (b - a) * sx + (c - a + (d - c - b + a) * sx) * sy);
      }
    }
    total += amp;
    amp *= 0.5;
    cell /= 2.3;
  }
  // Spread evenly over 0..1 (by rank), so a dissolve that moves its threshold steadily from 0
  // to 1 eats the letters away at an even pace from start to finish.
  const bins = new Uint32Array(1024);
  for (let i = 0; i < out.length; i++) bins[Math.min(1023, Math.floor((out[i] / total) * 1024))]++;
  const cdf = new Float32Array(1024);
  let run = 0;
  for (let b = 0; b < 1024; b++) { run += bins[b]; cdf[b] = run / out.length; }
  for (let i = 0; i < out.length; i++) out[i] = cdf[Math.min(1023, Math.floor((out[i] / total) * 1024))];
  return out;
}

/** A canvas of the ink's coverage blurred by `r` texture pixels (the glow), read back as 0..1. */
function blurred(ink: HTMLCanvasElement, r: number): Uint8ClampedArray {
  const c = document.createElement('canvas');
  c.width = ink.width; c.height = ink.height;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.filter = `blur(${r}px)`;
  ctx.drawImage(ink, 0, 0);
  return ctx.getImageData(0, 0, c.width, c.height).data;
}

/**
 * Works a title out once: measures its ink in the hand, scales it to the box, draws it with
 * room round it, finds the pen's path and every pixel's pen time, and bakes the light's maps.
 * Null when the hand draws nothing for it.
 */
export function prepareTitle(text: string, s: TitleSettings): PreparedTitle | null {
  const res = s.resolution;
  const M = 200;
  const font = (px: number) => `${px}px "${s.font.family}"`;
  // 1. The ink's real bounds, measured large: flourishes reach far past the letters' boxes.
  const m = document.createElement('canvas');
  const mctx = m.getContext('2d', { willReadFrequently: true })!;
  mctx.font = font(M);
  const adv = mctx.measureText(text).width;
  m.width = Math.ceil(adv + 4 * M);
  m.height = 5 * M;
  mctx.font = font(M);
  mctx.fillStyle = '#fff';
  mctx.textBaseline = 'alphabetic';
  mctx.fillText(text, 2 * M, 3 * M);
  const md = mctx.getImageData(0, 0, m.width, m.height).data;
  let x0 = m.width, y0 = m.height, x1 = -1, y1 = -1;
  for (let y = 0; y < m.height; y++) for (let x = 0; x < m.width; x++) {
    if (md[(y * m.width + x) * 4 + 3] < 8) continue;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  if (x1 < 0) return null;
  const [bx, by, bw, bh] = s.box;
  const scale = fitScale({ w: x1 - x0 + 1, h: y1 - y0 + 1 }, { w: bw, h: bh });
  if (!(scale > 0)) return null;
  // 2. The title at its size, centred in the box, with room round it (all in texture pixels).
  const k = scale * res;
  const inkW = (x1 - x0 + 1) * k, inkH = (y1 - y0 + 1) * k;
  const pad = Math.ceil(s.padding * res);
  const w = Math.ceil(inkW) + 2 * pad, h = Math.ceil(inkH) + 2 * pad;
  const ink = document.createElement('canvas');
  ink.width = w; ink.height = h;
  const ictx = ink.getContext('2d', { willReadFrequently: true })!;
  ictx.font = font(M * k);
  ictx.fillStyle = '#fff';
  ictx.textBaseline = 'alphabetic';
  ictx.fillText(text, pad - (x0 - 2 * M) * k, pad - (y0 - 3 * M) * k);
  const cover = ictx.getImageData(0, 0, w, h).data;
  const n = w * h;
  const inkA = new Uint8Array(n), on = new Uint8Array(n);
  for (let i = 0; i < n; i++) { inkA[i] = cover[i * 4 + 3]; on[i] = inkA[i] >= 128 ? 1 : 0; }
  // 3. The pen's path and its times; the noise the title dissolves along.
  const path = penPath(on, w, h, { spur: Math.round(3 * res), minStroke: Math.round(4 * res) });
  const noise = valueNoise(w, h, 7 * res);
  // 4. The maps. Their alpha stays full, so nothing is premultiplied away on the way to the card.
  const near = blurred(ink, s.glow.near * res), middle = blurred(ink, s.glow.middle * res), wide = blurred(ink, s.glow.wide * res);
  const maps = [0, 1, 2].map(() => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }) as [HTMLCanvasElement, HTMLCanvasElement, HTMLCanvasElement];
  const a = new ImageData(w, h), b = new ImageData(w, h), c = new ImageData(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, o = i * 4;
    // The core: ink with ink all round it (one texture pixel in), the white-hot middle of a stroke.
    let core = inkA[i];
    if (core) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const xx = x + dx, yy = y + dy;
      core = Math.min(core, xx < 0 || yy < 0 || xx >= w || yy >= h ? 0 : inkA[yy * w + xx]);
    }
    a.data[o] = inkA[i];
    a.data[o + 1] = Math.round(Math.max(0, path.times[i]) * 255);
    a.data[o + 2] = Math.round(noise[i] * 255);
    a.data[o + 3] = 255;
    b.data[o] = core;
    b.data[o + 1] = near[o + 3];
    b.data[o + 2] = middle[o + 3];
    b.data[o + 3] = 255;
    c.data[o] = wide[o + 3];
    c.data[o + 3] = 255;
  }
  maps[0].getContext('2d')!.putImageData(a, 0, 0);
  maps[1].getContext('2d')!.putImageData(b, 0, 0);
  maps[2].getContext('2d')!.putImageData(c, 0, 0);
  // 5. Where motes may come from: a sample of the ink.
  const inked: number[] = [];
  for (let i = 0; i < n; i++) if (on[i]) inked.push(i);
  const take = Math.min(inked.length, 8000);
  const sx = new Float32Array(take), sy = new Float32Array(take), st = new Float32Array(take), sn = new Float32Array(take);
  for (let j = 0; j < take; j++) {
    const i = inked[Math.floor((j / take) * inked.length)];
    sx[j] = i % w; sy[j] = Math.floor(i / w); st[j] = Math.max(0, path.times[i]); sn[j] = noise[i];
  }
  const ox = bx + (bw - inkW / res) / 2 - pad / res;
  const oy = by + (bh - inkH / res) / 2 - pad / res;
  return { text, w, h, x: ox, y: oy, res, path, maps, sources: { x: sx, y: sy, t: st, n: sn } };
}

const VERTEX = `
in vec2 aPosition;
in vec2 aUV;
out vec2 vUV;
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
void main() {
  mat3 mvp = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
  gl_Position = vec4((mvp * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
  vUV = aUV;
}`;

// The light, from the maps: the ink appears where the pen has been (write), holds with its
// energy flowing (hold), and breaks up along the noise with a hot edge (dissolve). The letters
// sway as a slow ripple runs through them. Light is added to the scene, toned so it never clips harshly.
const FRAGMENT = `
precision highp float;
in vec2 vUV;
out vec4 finalColor;
uniform sampler2D uA;
uniform sampler2D uB;
uniform sampler2D uC;
uniform float uPhase;
uniform float uProgress;
uniform float uTime;
uniform float uAlpha;
uniform float uSway;
uniform vec2 uSize;
uniform vec3 uCore;
uniform vec3 uGold;
uniform vec3 uAmber;
uniform vec3 uMoon;
uniform vec4 uLight;
uniform vec2 uLight2;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}

void main() {
  vec2 p = vUV * uSize;
  float wave = uSize.y;
  p.y += uSway * (0.6 * sin(p.x / (wave * 0.9) + uTime * 0.9) + 0.4 * sin(p.x / (wave * 0.37) - uTime * 1.3));
  p.x += uSway * 0.3 * sin(p.y / (wave * 0.5) + uTime * 0.7);
  vec2 uv = p / uSize;
  vec4 a = texture(uA, uv);
  vec4 b = texture(uB, uv);
  float wide = texture(uC, uv).r;
  float ink = a.r, T = a.g, n = a.b, core = b.r, near = b.g, middle = b.b;
  float vis = 1.0, fresh = 0.0;
  if (uPhase < 0.5) {
    float edge = 0.012;
    vis = clamp((uProgress - T) / edge + 1.0, 0.0, 1.0) * step(T, uProgress + edge);
    fresh = clamp(1.0 - (uProgress - T) / 0.08, 0.0, 1.0) * step(T, uProgress);
  } else if (uPhase > 1.5) {
    float thr = uProgress * 1.1 - 0.08;
    vis = clamp((n - thr) / 0.08, 0.0, 1.0);
    fresh = clamp(1.0 - abs(n - thr) / 0.05, 0.0, 1.0) * (1.0 - uProgress * 0.5);
  }
  float flow = 0.55 + 0.45 * noise(p / (uSize.y * 0.06) + vec2(uTime * 0.6, -uTime * 0.35));
  vec3 L = core * vis * uCore * uLight.x
    + ink * vis * flow * uGold * uLight.y
    + ink * fresh * uCore * 0.8
    + near * vis * uGold * uLight.z
    + middle * vis * uAmber * uLight.w
    + wide * vis * (uAmber * uLight2.x + uMoon * uLight2.y);
  vec3 col = (1.0 - exp(-L * 1.15)) * uAlpha;
  finalColor = vec4(col, max(col.r, max(col.g, col.b)));
}`;

const rgb = (hex: string): [number, number, number] => { const c = new Color(hex); return [c.red, c.green, c.blue]; };

interface Mote { s: Sprite; x: number; y: number; vx: number; vy: number; age: number; life: number; size: number; peak: number }
interface Wisp { x: number; y: number; age: number; life: number; amp: number; ph: number }

/**
 * Plays a prepared title in its own layer of the scene (scene pixels). `play()` starts a run
 * only when none is going; `stop(ms)` fades one out early; `destroy()` frees everything.
 */
export class TitleWriter {
  readonly view = new Container();
  private mesh: Mesh<Geometry, Shader>;
  private live: Record<string, number | number[]>;
  private textures: Texture[] = [];
  private clock: TitleClock;
  private motes: Mote[] = [];
  private free: Mote[] = [];
  private moteLayer = new Container();
  private stars: { s: Sprite; at: number; n: number; size: number; ph: number }[] = [];
  private pen = new Container();
  private penStar: Sprite;
  private penHalo: Sprite;
  private wisps: Wisp[] = [];
  private wispLines = new Graphics();
  private time = 0;
  private emit = 0;
  private handles: SoundHandle[] = [];
  private gone = false;

  constructor(private t: PreparedTitle, private s: TitleSettings, private audio: ThemeAudio | null) {
    this.view.eventMode = 'none';
    this.view.visible = false;
    const [ca, cb, cc] = t.maps.map((c) => Texture.from(c));
    this.textures.push(ca, cb, cc);
    const sw = t.w / t.res, sh = t.h / t.res;
    const geometry = new Geometry({
      attributes: { aPosition: [0, 0, sw, 0, sw, sh, 0, sh], aUV: [0, 0, 1, 0, 1, 1, 0, 1] },
      indexBuffer: [0, 1, 2, 0, 2, 3],
    });
    const uniforms = {
      uPhase: { value: 0, type: 'f32' },
      uProgress: { value: 0, type: 'f32' },
      uTime: { value: 0, type: 'f32' },
      uAlpha: { value: 0, type: 'f32' },
      uSway: { value: s.sway * t.res, type: 'f32' },
      uSize: { value: [t.w, t.h], type: 'vec2<f32>' },
      uCore: { value: rgb(s.colors.core), type: 'vec3<f32>' },
      uGold: { value: rgb(s.colors.gold), type: 'vec3<f32>' },
      uAmber: { value: rgb(s.colors.amber), type: 'vec3<f32>' },
      uMoon: { value: rgb(s.colors.moon), type: 'vec3<f32>' },
      uLight: { value: [s.light.core, s.light.ink, s.light.near, s.light.middle], type: 'vec4<f32>' },
      uLight2: { value: [s.light.wide, s.light.moon], type: 'vec2<f32>' },
    };
    const shader = Shader.from({
      gl: { vertex: VERTEX, fragment: FRAGMENT },
      resources: { titleUniforms: uniforms, uA: ca.source, uB: cb.source, uC: cc.source },
    });
    this.mesh = new Mesh({ geometry, shader });
    this.mesh.blendMode = 'add';
    this.mesh.position.set(t.x, t.y);
    this.live = (shader.resources.titleUniforms as { uniforms: Record<string, number | number[]> }).uniforms;
    this.clock = new TitleClock(s.timing);

    this.moteLayer.position.set(t.x, t.y);
    this.wispLines.position.set(t.x, t.y);
    this.wispLines.blendMode = 'add';
    this.penHalo = new Sprite(softDot());
    this.penStar = new Sprite(sparkle());
    for (const sp of [this.penHalo, this.penStar]) { sp.anchor.set(0.5); sp.blendMode = 'add'; }
    this.penHalo.tint = new Color(s.colors.gold);
    this.penHalo.width = this.penHalo.height = s.pen * 2.6;
    this.penStar.tint = new Color(s.colors.core);
    this.penStar.width = this.penStar.height = s.pen;
    this.pen.addChild(this.penHalo, this.penStar);
    this.pen.position.set(t.x, t.y);
    this.view.addChild(this.wispLines, this.mesh, this.moteLayer, this.pen);

    // Stars on the flourishes' ends: the ones furthest apart, each lit once the pen has passed it.
    const ends = [...t.path.ends];
    const picked: number[] = [];
    const cx = t.w / 2, cy = t.h / 2;
    ends.sort((p, q) => Math.hypot((q % t.w) - cx, Math.floor(q / t.w) - cy) - Math.hypot((p % t.w) - cx, Math.floor(p / t.w) - cy));
    for (const e of ends) {
      if (picked.length >= s.stars.count) break;
      const far = picked.every((p) => Math.hypot((p % t.w) - (e % t.w), Math.floor(p / t.w) - Math.floor(e / t.w)) > t.w / (s.stars.count + 1));
      if (far) picked.push(e);
    }
    for (const e of picked) {
      const sp = new Sprite(sparkle());
      sp.anchor.set(0.5);
      sp.blendMode = 'add';
      sp.tint = new Color(s.colors.core);
      sp.position.set(t.x + (e % t.w) / t.res, t.y + Math.floor(e / t.w) / t.res);
      sp.alpha = 0;
      this.view.addChild(sp);
      this.stars.push({ s: sp, at: Math.max(0, t.path.times[e]), n: 0.5, size: s.stars.size * (0.75 + Math.random() * 0.6), ph: Math.random() * 6 });
    }
    for (let i = 0; i < s.motes.count; i++) {
      const sp = new Sprite(softDot());
      sp.anchor.set(0.5);
      sp.blendMode = 'add';
      sp.visible = false;
      this.moteLayer.addChild(sp);
      this.free.push({ s: sp, x: 0, y: 0, vx: 0, vy: 0, age: 0, life: 1, size: 1, peak: 1 });
    }
  }

  get running(): boolean { return this.clock.running; }

  /** Starts a run, with its sound; false (and nothing at all happens) when one is already going or it was let go. */
  play(): boolean {
    if (this.gone || !this.clock.play()) return false;
    // A sound still ringing from the last run (one started just before a stall) goes first.
    for (const h of this.handles) h.stop(150);
    this.handles = [];
    this.view.visible = true;
    this.time = 0;
    this.emit = 0;
    for (const m of this.motes) this.release(m);
    this.motes.length = 0;
    this.wisps.length = 0;
    return true;
  }

  /** Fades a run out over `ms` (with its sounds); nothing when none is going. */
  stop(ms: number): void {
    if (!this.clock.running) return;
    this.clock.stop(ms);
    for (const h of this.handles) h.stop(ms);
    this.handles = [];
    if (ms <= 0) this.finish();
  }

  /** Lets everything go for good: its textures, shader, sprites and sounds. */
  destroy(): void {
    if (this.gone) return;
    this.gone = true;
    for (const h of this.handles) h.stop(0);
    this.handles = [];
    // The maps are unbound from the shader before they go, so nothing is left holding them.
    const shader = this.mesh.shader;
    if (shader) for (const k of ['uA', 'uB', 'uC']) shader.resources[k] = Texture.EMPTY.source;
    this.view.destroy({ children: true });
    shader?.destroy();
    for (const tx of this.textures) tx.destroy(true);
    this.textures = [];
  }

  private finish(): void {
    this.view.visible = false;
    for (const m of this.motes) this.release(m);
    this.motes.length = 0;
    this.wisps.length = 0;
    this.wispLines.clear();
  }

  private release(m: Mote): void {
    m.s.visible = false;
    this.free.push(m);
  }

  private spawn(x: number, y: number, vx: number, vy: number, life: number, size: number, peak: number, tint: string): void {
    const m = this.free.pop();
    if (!m) return;
    Object.assign(m, { x, y, vx, vy, age: 0, life, size, peak });
    m.s.tint = new Color(tint);
    m.s.visible = true;
    this.motes.push(m);
  }

  /**
   * Moves the run on by `elapsed` real seconds. The run's parts and their sounds follow real
   * time at any frame rate; the motes, stars and wisps move by at most 0.05 s a frame, so a
   * slow frame never throws them across the scene.
   */
  update(elapsed: number): void {
    if (this.gone || !this.clock.running) return;
    const f = this.clock.advance(elapsed);
    const dt = Math.min(Math.max(elapsed, 0), 0.05);
    for (const b of f.began) {
      const name = b === 'write' ? this.s.sounds.write : this.s.sounds.dissolve;
      const h = this.audio?.start(name);
      if (h) this.handles.push(h);
    }
    if (f.ended) { this.finish(); return; } // its sounds play out; the next run stops any still going
    this.time += dt;
    const { t, s } = this;
    const res = t.res;
    const phase = f.phase === 'write' ? 0 : f.phase === 'hold' ? 1 : 2;
    const fadeIn = Math.min(1, this.time / 0.25);
    this.live.uPhase = phase;
    this.live.uProgress = f.k;
    this.live.uTime = this.time;
    this.live.uAlpha = f.alpha * fadeIn;

    // The pen of light, and the sparks it throws.
    const pen = phase === 0 ? penAt(t.path.strokes, f.k, s.timing.write) : null;
    this.pen.visible = !!pen && pen.alpha > 0.01;
    if (pen) {
      const px = (pen.pixel % t.w) / res, py = Math.floor(pen.pixel / t.w) / res;
      this.penStar.position.set(px, py);
      this.penHalo.position.set(px, py);
      this.penStar.alpha = pen.alpha * f.alpha;
      this.penHalo.alpha = 0.55 * pen.alpha * f.alpha;
      this.penStar.rotation = this.time * 0.8;
      if (Math.random() < dt * 60 * pen.alpha) {
        const a = Math.random() * Math.PI * 2, v = 10 + Math.random() * 30;
        this.spawn(px, py, Math.cos(a) * v, Math.sin(a) * v - 10, 0.35 + Math.random() * 0.4, s.motes.size * 0.8, 1, s.colors.core);
      }
    }

    // Motes: from the ink written so far, from all of it while it holds, from the breaking edge as it dissolves.
    const src = t.sources;
    const rate = phase === 2 ? s.motes.rate * 3 : s.motes.rate;
    this.emit += rate * dt * f.alpha;
    let tries = 0;
    while (this.emit >= 1 && tries++ < 400 && src.x.length) {
      const j = Math.floor(Math.random() * src.x.length);
      const thr = f.k * 1.1 - 0.08;
      if (phase === 0 && (src.t[j] > f.k || src.t[j] < f.k - 0.12)) continue;
      if (phase === 2 && Math.abs(src.n[j] - thr) > 0.06) continue;
      this.emit -= 1;
      const x = src.x[j] / res + (Math.random() - 0.5) * 3, y = src.y[j] / res + (Math.random() - 0.5) * 3;
      if (phase === 2) {
        const beamX = (s.beam ? s.beam[0] : t.x + t.w / res / 2) - t.x;
        this.spawn(x, y, (beamX - x) * 0.22 + (Math.random() - 0.5) * 8, -(20 + Math.random() * 28), 0.8 + Math.random() * 0.9, s.motes.size * (0.6 + Math.random() * 0.6), 1, Math.random() < 0.3 ? s.colors.core : s.colors.gold);
      } else {
        const rise = s.motes.rise * (0.4 + Math.random());
        this.spawn(x, y, (Math.random() - 0.5) * 6, -rise, 0.7 + Math.random() * 1.5, s.motes.size * (0.4 + Math.random() * 0.8), Math.random() ** 2 * 0.9 + 0.1, Math.random() < 0.25 ? s.colors.core : s.colors.gold);
      }
    }
    if (this.emit > 1) this.emit = 1;
    // A thread of motes climbing the beam to meet the first letters.
    if (s.beam && phase === 0 && f.k < 0.35 && Math.random() < dt * 40) {
      const [bx, from] = s.beam;
      this.spawn(bx - t.x + (Math.random() - 0.5) * 6, from - t.y, (Math.random() - 0.5) * 4, -(130 + Math.random() * 60), 1.1, s.motes.size, 0.9, s.colors.core);
    }
    for (let i = this.motes.length - 1; i >= 0; i--) {
      const m = this.motes[i];
      m.age += dt;
      if (m.age >= m.life) { this.release(m); this.motes.splice(i, 1); continue; }
      m.x += m.vx * dt; m.y += m.vy * dt;
      m.vx *= 1 - dt * 0.6;
      const k = m.age / m.life;
      m.s.position.set(m.x, m.y);
      m.s.width = m.s.height = m.size * 2;
      m.s.alpha = m.peak * Math.sin(Math.PI * k) * f.alpha;
    }

    // Stars on the flourish ends: they flare as the pen passes, twinkle, and go with the dissolve.
    for (const st of this.stars) {
      let a = 0;
      if (phase === 0) a = f.k >= st.at ? Math.min(1, (f.k - st.at) * 12) : 0;
      else if (phase === 1) a = 0.55 + 0.45 * Math.sin(this.time * 2.1 + st.ph);
      else a = Math.max(0, 1 - f.k * 1.6);
      st.s.alpha = a * f.alpha;
      st.s.width = st.s.height = st.size * (1 + 0.25 * Math.sin(this.time * 3 + st.ph));
      st.s.rotation = 0.15 * Math.sin(this.time * 0.7 + st.ph);
    }

    // Wisps rising from the letters while the title holds.
    const g = this.wispLines;
    g.clear();
    if (phase === 1 && this.wisps.length < s.wisps.count && Math.random() < dt * 1.2 && src.x.length) {
      let top = 0;
      for (let tries2 = 0; tries2 < 12; tries2++) { const j = Math.floor(Math.random() * src.x.length); if (!top || src.y[j] < src.y[top]) top = j; }
      this.wisps.push({ x: src.x[top] / res, y: src.y[top] / res, age: 0, life: 2.2 + Math.random(), amp: 3 + Math.random() * 5, ph: Math.random() * 6 });
    }
    for (let i = this.wisps.length - 1; i >= 0; i--) {
      const wsp = this.wisps[i];
      wsp.age += dt;
      if (wsp.age >= wsp.life) { this.wisps.splice(i, 1); continue; }
      const k = wsp.age / wsp.life;
      const len = s.wisps.height * Math.min(1, k * 1.6);
      const steps = 14;
      for (let q = 0; q <= steps; q++) {
        const u = q / steps;
        const yy = wsp.y - len * u;
        const xx = wsp.x + wsp.amp * Math.sin(u * 3 + wsp.ph + this.time * 1.4) * u;
        if (q === 0) g.moveTo(xx, yy); else g.lineTo(xx, yy);
      }
      g.stroke({ width: 0.8, color: s.colors.gold, alpha: 0.35 * Math.sin(Math.PI * k) * f.alpha });
    }
  }
}

/**
 * Everything home needs for its title: the settings, the hand, and the title worked out.
 * Null (and a single warning) when the scene has no title, the .grim's title isn't one the
 * hand can write, or anything fails on the way: then home simply has no title.
 */
export async function makeTitle(def: TitleDef | undefined, raw: unknown, themeBase: string, audio: ThemeAudio | null): Promise<{ writer: TitleWriter; settings: TitleSettings } | null> {
  const settings = titleSettings(def);
  if (!settings) return null;
  try {
    const chars = await loadHand(settings, themeBase);
    const text = titleText(raw, settings.maxLength, chars);
    if (!text) return null;
    const prepared = prepareTitle(text, settings);
    if (!prepared) return null;
    return { writer: new TitleWriter(prepared, settings, audio), settings };
  } catch (err) {
    console.warn('[title] the title could not be prepared:', err);
    return null;
  }
}
