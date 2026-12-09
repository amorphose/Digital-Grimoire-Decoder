import { Container, Geometry, Mesh, Shader, Texture, Color } from 'pixi.js';
import type { HazeDef, EffectDef } from './types';
import { createEffect, type Effect } from './effects';

// A hover haze: smoke that fills the whole scene while one object is hovered, thickening
// the longer the pointer stays, and clearing when it leaves. Themes set it on an object in
// scene.json; nothing here knows which object or theme it belongs to.

/** How the haze's level moves: its settings with every default filled in. */
export interface HazeTiming { rise: number; fall: number; rush: number }

export const HAZE_DEFAULTS = {
  color: '#7d55c7',
  deep: '#22123a',
  density: 0.9,
  rise: 6,
  fall: 2,
  rush: 1,
  from: ['bottom', 'top'] as const,
  reach: 0.62,
  drift: 1,
  keep: 1,
};

/** The haze's level after dt seconds: it climbs to 1 over `rise` seconds while held (over
 * `rush` seconds once a click asks it to hurry), and falls to 0 over `fall` seconds after. */
export function stepHaze(level: number, dt: number, held: boolean, rushing: boolean, t: HazeTiming): number {
  if (held || rushing) {
    const seconds = rushing ? Math.min(t.rush, t.rise) : t.rise;
    return Math.min(1, level + (seconds > 0 ? dt / seconds : 1));
  }
  return Math.max(0, level - (t.fall > 0 ? dt / t.fall : 1));
}

/**
 * A haze's moving parts between frames. `hold` keeps it at full whatever the pointer does, as
 * while the camera walks in on its object and the room behind is still the smoke.
 */
export interface HazeState { level: number; rushing: boolean; hold?: boolean; thick?: number }

/**
 * One frame of a haze. `hovered` is whether its object is under the pointer, `interactive`
 * whether the scene takes input. A rush that a click started keeps going after the pointer
 * leaves, but is dropped if the scene stops taking input (it was left some other way), so
 * the click never goes ahead later. A held haze climbs to full as quickly as a rush and stays
 * there; released, it clears as after a hover. Returns true on the frame a rush reaches full:
 * the moment for the click to go ahead.
 */
export function advanceHaze(s: HazeState, dt: number, hovered: boolean, interactive: boolean, t: HazeTiming): boolean {
  if (!interactive) s.rushing = false;
  const held = !!s.hold;
  s.level = stepHaze(s.level, dt, (hovered && interactive) || held, s.rushing || held, t);
  // How far a held haze has thickened toward its `hold` opacity: in as quickly as a rush, out
  // as the smoke clears.
  if (held) s.thick = Math.min(1, (s.thick ?? 0) + (t.rush > 0 ? dt / t.rush : 1));
  else if (s.thick !== undefined) s.thick = Math.max(0, s.thick - (t.fall > 0 ? dt / t.fall : 1));
  if (s.rushing && s.level >= 1) { s.rushing = false; return true; }
  return false;
}

export function hazeTiming(def: HazeDef): HazeTiming {
  return { rise: def.rise ?? HAZE_DEFAULTS.rise, fall: def.fall ?? HAZE_DEFAULTS.fall, rush: def.rush ?? HAZE_DEFAULTS.rush };
}

/** Which edges the smoke rolls in from, as weights for (top, bottom, left, right). */
export function hazeEdges(from: readonly string[] | undefined): [number, number, number, number] {
  const list = from ?? HAZE_DEFAULTS.from;
  return [list.includes('top') ? 1 : 0, list.includes('bottom') ? 1 : 0, list.includes('left') ? 1 : 0, list.includes('right') ? 1 : 0];
}

/**
 * What the smoke keeps clear: how much (0 to 1) of the kept object's art, and where it sits
 * (x, y, w, h in scene pixels). With no object, nothing is kept.
 */
export function keepOf(def: HazeDef, keep?: { texture: { width: number; height: number }; x: number; y: number }): { amount: number; rect: [number, number, number, number] } {
  if (!keep) return { amount: 0, rect: [0, 0, 1, 1] };
  return { amount: def.keep ?? HAZE_DEFAULTS.keep, rect: [keep.x, keep.y, keep.texture.width, keep.texture.height] };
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
uniform sampler2D uKeepTexture;
uniform float uTime;
uniform float uLevel;
uniform float uDensity;
uniform float uHold;
uniform float uThick;
uniform float uReach;
uniform float uDrift;
uniform float uKeep;
uniform vec2 uSize;
uniform vec3 uSmoke;
uniform vec3 uDeep;
uniform vec4 uEdges;
uniform vec4 uKeepRect;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++) { v += a * noise(p); p = p * 2.03 + vec2(17.0, 9.0); a *= 0.5; }
  return v;
}

void main() {
  vec2 p = vUV * uSize;
  vec2 q = p / uSize.y;
  float t = uTime * uDrift;
  // Two layers of slowly drifting, folding smoke.
  vec2 warp = vec2(fbm(q * 2.2 + vec2(t * 0.020, -t * 0.012)), fbm(q * 2.2 + vec2(-t * 0.015, t * 0.018) + 4.7));
  float n = fbm(q * 3.0 + warp * 1.6 + vec2(t * 0.035, t * 0.010));
  float fine = fbm(q * 7.0 - warp * 2.0 + vec2(-t * 0.06, t * 0.03));

  // Each edge's front reaches further in as the level climbs; at full they overlap.
  // (1 - smoothstep(lo, hi, x) rather than smoothstep(hi, lo, x): GLSL leaves reversed edges undefined.)
  float reach = uLevel * uReach;
  float ragged = (n - 0.5) * 0.35 + (fine - 0.5) * 0.12;
  float soft = 0.16;
  float cover = 0.0;
  cover = max(cover, uEdges.x * (1.0 - smoothstep(reach - soft, reach + soft, vUV.y + ragged)));
  cover = max(cover, uEdges.y * (1.0 - smoothstep(reach - soft, reach + soft, 1.0 - vUV.y + ragged)));
  cover = max(cover, uEdges.z * (1.0 - smoothstep(reach - soft, reach + soft, vUV.x + ragged)));
  cover = max(cover, uEdges.w * (1.0 - smoothstep(reach - soft, reach + soft, 1.0 - vUV.x + ragged)));

  // Thick at full: the folds are nearly opaque, the thin streaks let a little through.
  float body = mix(0.72, 1.0, smoothstep(0.2, 0.8, n)) * mix(0.9, 1.04, fine);
  // Held, it thickens toward an even, nearly solid smoke (uHold) as the camera walks in.
  float a = clamp(cover * mix(body * uDensity, uHold, uThick) * smoothstep(0.0, 0.2, uLevel), 0.0, 1.0);

  // The hovered object stays in front of the smoke.
  vec2 k = (p - uKeepRect.xy) / uKeepRect.zw;
  if (k.x >= 0.0 && k.y >= 0.0 && k.x <= 1.0 && k.y <= 1.0) {
    a *= 1.0 - texture(uKeepTexture, k).a * uKeep;
  }

  // Dark folds, lighter billows, and thin bright wisps where the fine smoke ridges.
  float wisp = pow(1.0 - abs(2.0 * fine - 1.0), 6.0);
  float light = clamp(smoothstep(0.3, 0.85, n) * 0.85 + wisp * 0.35, 0.0, 1.0);
  vec3 col = mix(uDeep, uSmoke, light);
  finalColor = vec4(col * a, a);
}`;

export interface Haze {
  view: Container;
  level: number;
  /** 0 to 1: how far a held haze has thickened toward its `hold` opacity. */
  thick: number;
  update(dt: number, time: number): void;
}

/**
 * The haze for a scene of `size` (scene pixels). `keep` is the hovered object's art and where
 * it sits, so the object shows in front of the smoke; with none, nothing is cut out of it.
 * Lights (glow effects, such as a brazier shining through) are drawn over the smoke and
 * brighten with it.
 */
export function createHaze(def: HazeDef, size: [number, number], keep?: { texture: Texture; x: number; y: number }): Haze {
  const [W, H] = size;
  const geometry = new Geometry({
    attributes: { aPosition: [0, 0, W, 0, W, H, 0, H], aUV: [0, 0, 1, 0, 1, 1, 0, 1] },
    indexBuffer: [0, 1, 2, 0, 2, 3],
  });
  const rgb = (value: string) => { const c = new Color(value); return [c.red, c.green, c.blue]; };
  const kept = keepOf(def, keep);
  const uniforms = {
    uTime: { value: 0, type: 'f32' },
    uLevel: { value: 0, type: 'f32' },
    uDensity: { value: def.density ?? HAZE_DEFAULTS.density, type: 'f32' },
    uHold: { value: def.hold ?? def.density ?? HAZE_DEFAULTS.density, type: 'f32' },
    uThick: { value: 0, type: 'f32' },
    uReach: { value: def.reach ?? HAZE_DEFAULTS.reach, type: 'f32' },
    uDrift: { value: def.drift ?? HAZE_DEFAULTS.drift, type: 'f32' },
    uKeep: { value: kept.amount, type: 'f32' },
    uSize: { value: [W, H], type: 'vec2<f32>' },
    uSmoke: { value: rgb(def.color ?? HAZE_DEFAULTS.color), type: 'vec3<f32>' },
    uDeep: { value: rgb(def.deep ?? HAZE_DEFAULTS.deep), type: 'vec3<f32>' },
    uEdges: { value: hazeEdges(def.from), type: 'vec4<f32>' },
    uKeepRect: { value: kept.rect, type: 'vec4<f32>' },
  };
  const shader = Shader.from({
    gl: { vertex: VERTEX, fragment: FRAGMENT },
    resources: { hazeUniforms: uniforms, uKeepTexture: (keep?.texture ?? Texture.WHITE).source },
  });
  const mesh = new Mesh({ geometry, shader });
  // The live values: the shader keeps its own copy of the uniforms it was given.
  const live = (shader.resources.hazeUniforms as { uniforms: { uTime: number; uLevel: number; uThick: number } }).uniforms;

  const view = new Container();
  view.eventMode = 'none';
  view.addChild(mesh);
  const lights: { fx: Effect }[] = [];
  for (const light of def.lights ?? []) {
    const fx = createEffect({ ...light, layer: 'front' } as EffectDef);
    if (!fx) continue;
    view.addChild(fx.view);
    lights.push({ fx });
  }

  const haze: Haze = {
    view,
    level: 0,
    thick: 0,
    update(dt, time) {
      view.visible = haze.level > 0.001;
      if (!view.visible) return;
      live.uTime = time;
      live.uLevel = haze.level;
      live.uThick = haze.thick;
      for (const { fx } of lights) {
        fx.update(dt, time);
        fx.view.alpha *= haze.level;
      }
    },
  };
  return haze;
}
