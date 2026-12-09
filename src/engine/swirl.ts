import { Assets, Container, Geometry, Mesh, Shader, Texture } from 'pixi.js';
import type { EffectDef } from './types';

// A swirl: part of the painting flows slowly around a centre, as clouds drifting around a ring
// and gently churning. Where it moves comes from a mask painted for the scene (white moves,
// black stays still, soft between), and what moves comes from a plate: the same painting with
// whatever must stay still (gold, stars, a moon) painted out, so nothing fixed is ever dragged
// along. The moving plate is laid over the untouched painting through the mask. Themes set it
// in scene.json; nothing here knows which scene it belongs to.

/** A swirl's settings with every default filled in. */
export interface SwirlSettings {
  plate: string;
  mask: string;
  /** Where the plate and the mask sit, in scene pixels: x, y, width, height. */
  rect: [number, number, number, number];
  /** What it turns around, in scene pixels. */
  center: [number, number];
  /** How far (scene pixels) the flow carries the clouds before each layer starts over. */
  strength: number;
  /** Seconds a layer takes to run its course; the two layers cross over every half. */
  period: number;
  /** How much the clouds churn on their way around (0 = a clean turn). */
  churn: number;
  /** 1 turns clockwise on screen, -1 the other way. */
  direction: 1 | -1;
}

export const SWIRL_DEFAULTS = { strength: 16, period: 7, churn: 0.6, direction: 1 as const };

const pair = (v: unknown): [number, number] | null => (Array.isArray(v) && v.length >= 2 && v.slice(0, 2).every((n) => Number.isFinite(n)) ? [v[0], v[1]] : null);

/**
 * A swirl's settings from its scene.json entry, or null when it can't run: turned off
 * (`"enabled": false`), or missing its plate, mask or region.
 */
export function swirlSettings(def: EffectDef): SwirlSettings | null {
  if (def.enabled === false) return null;
  const rect = Array.isArray(def.rect) && def.rect.length === 4 && def.rect.every((n) => Number.isFinite(n) && n >= 0) ? def.rect as [number, number, number, number] : null;
  if (typeof def.plate !== 'string' || typeof def.mask !== 'string' || !rect || rect[2] <= 0 || rect[3] <= 0) return null;
  const num = (k: string, f: number) => (typeof def[k] === 'number' && Number.isFinite(def[k]) ? def[k] as number : f);
  return {
    plate: def.plate,
    mask: def.mask,
    rect,
    center: pair(def.center) ?? [rect[0] + rect[2] / 2, rect[1] + rect[3] / 2],
    strength: Math.max(0, Math.min(64, num('strength', SWIRL_DEFAULTS.strength))),
    period: Math.max(1, num('period', SWIRL_DEFAULTS.period)),
    churn: Math.max(0, Math.min(2, num('churn', SWIRL_DEFAULTS.churn))),
    direction: def.direction === -1 ? -1 : 1,
  };
}

/**
 * The swirl's own clock: it runs on real elapsed time, so the motion is the same at any frame
 * rate, and a long gap between frames (the window hidden, a reader open) counts as one short
 * step, so it never jumps when it comes back. It stands still while paused.
 */
export function stepClock(clock: number, dt: number, paused: boolean, maxStep = 0.05): number {
  if (paused || !(dt > 0)) return clock;
  return clock + Math.min(dt, maxStep);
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

const FRAGMENT = `
precision highp float;
in vec2 vUV;
out vec4 finalColor;
uniform sampler2D uPlate;
uniform sampler2D uMask;
uniform float uTime;
uniform float uStrength;
uniform float uPeriod;
uniform float uChurn;
uniform float uDirection;
uniform vec2 uSize;
uniform vec2 uCenter;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { v += a * noise(p); p = p * 2.03 + vec2(17.0, 9.0); a *= 0.5; }
  return v;
}

void main() {
  vec2 p = vUV * uSize;
  float a = texture(uMask, vUV).r;
  if (a <= 0.002) { finalColor = vec4(0.0); return; }
  // The way the clouds flow here: around the centre, bent by a slowly changing churn.
  vec2 d = p - uCenter;
  vec2 around = uDirection * vec2(-d.y, d.x) / max(length(d), 1.0);
  vec2 q = p / 90.0;
  float slow = uTime * 0.025;
  vec2 churn = vec2(fbm(q + vec2(slow, 0.0)), fbm(q + vec2(5.2, 1.3) - vec2(0.0, slow))) - 0.5;
  vec2 flow = around + uChurn * churn * 2.0;
  // Two layers carried along the flow, each starting over as the other is at its clearest,
  // so the drift goes on for ever and is never carried further than half the strength.
  float ph = uTime / uPeriod;
  float f1 = fract(ph), f2 = fract(ph + 0.5);
  vec3 c1 = texture(uPlate, (p - flow * uStrength * (f1 - 0.5)) / uSize).rgb;
  vec3 c2 = texture(uPlate, (p - flow * uStrength * (f2 - 0.5)) / uSize).rgb;
  vec3 col = mix(c1, c2, abs(1.0 - 2.0 * f1));
  finalColor = vec4(col * a, a);
}`;

export interface Swirl {
  view: Container;
  /** Moves it on by dt seconds, unless paused. */
  update(dt: number, paused: boolean): void;
  /** Its clock, in seconds of motion. */
  readonly time: number;
}

/** Loads a swirl's plate and mask (paths relative to the scene's folder) and builds it. */
export async function createSwirl(s: SwirlSettings, base: string): Promise<Swirl> {
  const [plate, mask] = await Promise.all([Assets.load(base + s.plate) as Promise<Texture>, Assets.load(base + s.mask) as Promise<Texture>]);
  const [x, y, w, h] = s.rect;
  const geometry = new Geometry({
    attributes: { aPosition: [0, 0, w, 0, w, h, 0, h], aUV: [0, 0, 1, 0, 1, 1, 0, 1] },
    indexBuffer: [0, 1, 2, 0, 2, 3],
  });
  const uniforms = {
    uTime: { value: 0, type: 'f32' },
    uStrength: { value: s.strength, type: 'f32' },
    uPeriod: { value: s.period, type: 'f32' },
    uChurn: { value: s.churn, type: 'f32' },
    uDirection: { value: s.direction, type: 'f32' },
    uSize: { value: [w, h], type: 'vec2<f32>' },
    uCenter: { value: [s.center[0] - x, s.center[1] - y], type: 'vec2<f32>' },
  };
  const shader = Shader.from({
    gl: { vertex: VERTEX, fragment: FRAGMENT },
    resources: { swirlUniforms: uniforms, uPlate: plate.source, uMask: mask.source },
  });
  const mesh = new Mesh({ geometry, shader });
  mesh.position.set(x, y);
  const live = (shader.resources.swirlUniforms as { uniforms: { uTime: number } }).uniforms;
  const view = new Container();
  view.eventMode = 'none';
  view.addChild(mesh);
  let clock = 0;
  return {
    view,
    get time() { return clock; },
    update(dt, paused) {
      clock = stepClock(clock, dt, paused);
      live.uTime = clock;
    },
  };
}
