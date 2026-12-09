import { Container, Sprite, Texture, Color } from 'pixi.js';
import type { EffectDef } from './types';
import { softDot, sparkle, puff, beam } from './textures';

// Reusable effect library. Themes place and tune these through scene.json;
// no effect knows which theme it belongs to.

export interface Effect {
  view: Container;
  update(dt: number, time: number): void;
}

type Num = (key: string, fallback: number) => number;

const rand = (a: number, b: number) => a + Math.random() * (b - a);

function reader(def: EffectDef): { num: Num; str: (k: string, f: string) => string; arr: (k: string, f: string[]) => string[] } {
  return {
    num: (k, f) => (typeof def[k] === 'number' ? (def[k] as number) : f),
    str: (k, f) => (typeof def[k] === 'string' ? (def[k] as string) : f),
    arr: (k, f) => (Array.isArray(def[k]) ? (def[k] as string[]) : f),
  };
}

/** Smooth pseudo-random flicker in 0..1 built from layered sines. */
function flickerAt(t: number, seed: number): number {
  return (
    0.5 +
    0.25 * Math.sin(t * 7.1 + seed) +
    0.15 * Math.sin(t * 13.7 + seed * 2.3) +
    0.1 * Math.sin(t * 23.3 + seed * 4.1)
  );
}

// ---------- glow: a pulsing pool of light ----------
// `flicker` is a flame's quick unsteadiness; `breathe` (0 to 1) a slow, even swell over
// `period` seconds, as of a light that lives rather than burns. `aspect` is its height over
// its width (1, round, when not set), and `blend: "normal"` lays its colour over what is
// beneath instead of adding light, so a coloured light still reads as its colour on a pale
// surface, where added light washes to white.
function glow(def: EffectDef): Effect {
  const { num, str } = reader(def);
  const s = new Sprite(softDot());
  s.anchor.set(0.5);
  s.position.set(def.x, def.y);
  const r = num('radius', 60);
  const aspect = Math.max(0.1, Math.min(10, num('aspect', 1)));
  const size = (k: number) => { s.width = r * 2 * k; s.height = r * 2 * k * aspect; };
  size(1);
  s.tint = new Color(str('color', '#ffcc88'));
  s.blendMode = def.blend === 'normal' ? 'normal' : 'add';
  const base = num('intensity', 0.5);
  const flick = num('flicker', 0.2);
  const breathe = Math.min(1, Math.max(0, num('breathe', 0)));
  const period = Math.max(0.5, num('period', 3));
  const seed = Math.random() * 100;
  // Lights given the same `phase` breathe together; without one, each keeps its own time.
  const phase = num('phase', seed);
  return {
    view: s,
    update(_dt, t) {
      const f = flickerAt(t, seed);
      const b = 1 - breathe * 0.5 * (1 - Math.sin((t / period) * Math.PI * 2 + phase));
      s.alpha = base * (1 - flick + flick * f) * b;
      size(1 + flick * 0.08 * (f - 0.5));
    },
  };
}

// ---------- particle core shared by flame, smoke, particles ----------
interface P { s: Sprite; age: number; life: number; vx: number; vy: number; size0: number; size1: number; a: number; rot: number }

function particleEffect(opts: {
  texture: Texture;
  blend: 'add' | 'normal';
  rate: number; // per second; 0 = fixed population
  fixed?: number;
  spawn: (p: P, warm: boolean) => void;
  tick: (p: P, k: number, dt: number, t: number) => void;
  prewarm?: number;
}): Effect {
  const view = new Container();
  const pool: P[] = [];
  const live: P[] = [];
  let acc = 0;
  const make = (): P => {
    const p = pool.pop() ?? { s: new Sprite(opts.texture), age: 0, life: 1, vx: 0, vy: 0, size0: 1, size1: 1, a: 1, rot: 0 };
    p.s.anchor.set(0.5);
    p.s.blendMode = opts.blend;
    p.age = 0;
    view.addChild(p.s);
    live.push(p);
    return p;
  };
  const step = (dt: number, t: number) => {
    if (opts.rate > 0) {
      acc += opts.rate * dt;
      while (acc >= 1) { acc -= 1; opts.spawn(make(), false); }
    }
    for (let i = live.length - 1; i >= 0; i--) {
      const p = live[i];
      p.age += dt;
      const k = p.age / p.life;
      if (k >= 1 && opts.rate > 0) {
        view.removeChild(p.s);
        live.splice(i, 1);
        pool.push(p);
        continue;
      }
      opts.tick(p, k, dt, t);
    }
  };
  if (opts.fixed) for (let i = 0; i < opts.fixed; i++) opts.spawn(make(), true);
  // Pre-run so effects are already established on the first frame.
  for (let i = 0; i < (opts.prewarm ?? 0) * 30; i++) step(1 / 30, i / 30);
  return { view, update: step };
}

function lerpColor(stops: Color[], k: number): number {
  const n = stops.length - 1;
  const i = Math.min(n - 1, Math.floor(k * n));
  const f = k * n - i;
  const a = stops[i].toRgb(), b = stops[i + 1].toRgb();
  return new Color({ r: (a.r + (b.r - a.r) * f) * 255, g: (a.g + (b.g - a.g) * f) * 255, b: (a.b + (b.b - a.b) * f) * 255 }).toNumber();
}

// ---------- flame: rising, shrinking, colour-shifting additive particles ----------
function flame(def: EffectDef): Effect {
  const { num, arr } = reader(def);
  const w = num('width', 10), h = num('height', 30), size = num('size', 10);
  const stops = arr('colors', ['#fff6d8', '#ffb347', '#e04a10']).map((c) => new Color(c));
  const life = Math.max(0.25, h / 90);
  const alpha = num('alpha', 0.75);
  return particleEffect({
    texture: softDot(), blend: 'add', rate: num('rate', 40), prewarm: 1,
    spawn: (p) => {
      p.s.x = def.x + rand(-w / 2, w / 2) * (0.6 + 0.4 * Math.random());
      p.s.y = def.y;
      p.life = life * rand(0.6, 1.1);
      // drift toward the centre line as it rises, so the fire tapers into tongues
      p.vx = (def.x - p.s.x) * rand(0.6, 1.0) / p.life + rand(-3, 3);
      p.vy = -h / p.life * rand(0.7, 1.15);
      p.size0 = size * rand(0.7, 1.2); p.size1 = size * 0.12;
      p.a = alpha * rand(0.6, 1);
    },
    tick: (p, k, dt, t) => {
      p.s.x += (p.vx + Math.sin(t * 6 + p.size0) * 6) * dt;
      p.s.y += p.vy * dt;
      p.s.width = p.s.height = p.size0 + (p.size1 - p.size0) * k;
      p.s.tint = lerpColor(stops, k);
      p.s.alpha = p.a * Math.sin(Math.PI * Math.min(1, k * 1.4 + 0.08));
    },
  });
}

// ---------- smoke: slow, growing, drifting puffs ----------
function smoke(def: EffectDef): Effect {
  const { num, str } = reader(def);
  const w = num('width', 40), h = num('height', 200), size = num('size', 40);
  const tint = new Color(str('color', '#888888')).toNumber();
  const alpha = num('alpha', 0.25), wind = num('wind', 6);
  return particleEffect({
    texture: puff(), blend: 'normal', rate: num('rate', 6), prewarm: 8,
    spawn: (p) => {
      p.s.x = def.x + rand(-w / 2, w / 2);
      p.s.y = def.y;
      p.life = rand(4, 6.5);
      p.vx = wind * rand(0.3, 1); p.vy = -h / p.life;
      p.size0 = size * rand(0.5, 0.8); p.size1 = size * rand(1.8, 2.6);
      p.a = alpha * rand(0.6, 1); p.rot = rand(-0.3, 0.3);
      p.s.tint = tint; p.s.rotation = rand(0, 6.28);
    },
    tick: (p, k, dt, t) => {
      p.s.x += (p.vx + Math.sin(t * 0.7 + p.size0) * 5) * dt;
      p.s.y += p.vy * dt;
      p.s.rotation += p.rot * dt;
      p.s.width = p.s.height = p.size0 + (p.size1 - p.size0) * k;
      p.s.alpha = p.a * Math.sin(Math.PI * k);
    },
  });
}

// ---------- particles: drifting motes in a region (dust, embers, petals, snow) ----------
function particles(def: EffectDef): Effect {
  const { num, str } = reader(def);
  const W = num('width', 200), H = num('height', 200), size = num('size', 2);
  const speed = num('speed', 6), dir = (num('direction', -90) * Math.PI) / 180, alpha = num('alpha', 0.5);
  const tint = new Color(str('color', '#ffffff')).toNumber();
  return particleEffect({
    texture: softDot(), blend: 'add', rate: 0, fixed: num('count', 40),
    spawn: (p) => {
      p.s.x = def.x + Math.random() * W; p.s.y = def.y + Math.random() * H;
      p.vx = Math.cos(dir) * speed * rand(0.5, 1.5); p.vy = Math.sin(dir) * speed * rand(0.5, 1.5);
      p.size0 = size * rand(0.6, 1.6); p.a = alpha * rand(0.3, 1); p.life = rand(2, 5); p.rot = Math.random() * 10;
      p.s.tint = tint; p.s.width = p.s.height = p.size0 * 3;
    },
    tick: (p, _k, dt, t) => {
      p.s.x += (p.vx + Math.sin(t * 0.5 + p.rot) * speed * 0.4) * dt;
      p.s.y += p.vy * dt;
      if (p.s.x < def.x) p.s.x += W; if (p.s.x > def.x + W) p.s.x -= W;
      if (p.s.y < def.y) p.s.y += H; if (p.s.y > def.y + H) p.s.y -= H;
      p.s.alpha = p.a * (0.5 + 0.5 * Math.sin(t / p.life * 3 + p.rot));
    },
  });
}

/** A list of [x, y] points from an effect's data; points that aren't two numbers are left out. */
export function pointsOf(v: unknown): [number, number][] {
  if (!Array.isArray(v)) return [];
  return v.filter((p): p is [number, number] => Array.isArray(p) && p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]))
    .map((p) => [p[0], p[1]]);
}

/**
 * How bright each of n lights is at time t (0 to 1), each on its own slow, uneven rhythm: two
 * waves of unrelated lengths for each, its own pace, and starts spread around the cycle so no
 * two brighten together. Mostly a low glow, now and then a flare.
 */
export function pointRhythm(n: number, speed: number, seed = Math.random() * 1000): (i: number, t: number) => number {
  const lights = Array.from({ length: n }, (_, i) => {
    const r = (k: number) => { const x = Math.sin((seed + i * 12.9898 + k * 78.233) * 43758.5453); return x - Math.floor(x); };
    return { ph: (i / Math.max(1, n)) * Math.PI * 2 + r(1) * 0.6, f1: (0.23 + 0.17 * r(2)) * speed, f2: (0.37 + 0.21 * r(3)) * speed, ph2: r(4) * Math.PI * 2 };
  });
  return (i, t) => {
    const l = lights[i];
    if (!l) return 0;
    const a = 0.5 + 0.5 * Math.sin(t * l.f1 * Math.PI * 2 + l.ph);
    const b = 0.5 + 0.5 * Math.sin(t * l.f2 * Math.PI * 2 + l.ph2);
    const v = a * (0.55 + 0.45 * b);
    return v * v * v;
  };
}

// ---------- twinkle: stars that sparkle in place ----------
// Scattered in a circle or a rectangle, or (`points`) on the painting's own points of light,
// each brightening and throwing a four-pointed sparkle at its own slow, uneven rhythm.
function twinkle(def: EffectDef): Effect {
  const { num, str } = reader(def);
  const points = pointsOf(def.points);
  if (points.length) return twinklePoints(def, points);
  const view = new Container();
  const n = num('count', 20), size = num('size', 6), speed = num('speed', 1);
  const tint = new Color(str('color', '#ffffff')).toNumber();
  const circle = str('shape', 'rect') === 'circle';
  const R = num('radius', 50), W = num('width', 100), H = num('height', 100);
  const stars = Array.from({ length: n }, () => {
    const s = new Sprite(sparkle());
    s.anchor.set(0.5); s.blendMode = 'add'; s.tint = tint;
    if (circle) {
      const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * R;
      s.position.set(def.x + Math.cos(a) * r, def.y + Math.sin(a) * r);
    } else s.position.set(def.x + Math.random() * W, def.y + Math.random() * H);
    const sz = size * rand(0.5, 1.4);
    view.addChild(s);
    return { s, sz, ph: Math.random() * 10, f: rand(0.4, 1.3) * speed };
  });
  return {
    view,
    update(_dt, t) {
      for (const st of stars) {
        const v = Math.max(0, Math.sin(t * st.f + st.ph));
        const k = v * v * v;
        st.s.alpha = k;
        st.s.width = st.s.height = st.sz * (0.4 + 0.9 * k);
      }
    },
  };
}

function twinklePoints(def: EffectDef, points: [number, number][]): Effect {
  const { num, str } = reader(def);
  const view = new Container();
  const size = num('size', 40), speed = num('speed', 1), base = num('base', 0.15);
  // How bright the stars get at their peak (1 = full): below 1 for faint stars.
  const peak = Math.min(1, Math.max(0, num('peak', 1)));
  const tint = new Color(str('color', '#ffffff')).toNumber();
  const glowR = num('glow', size * 0.45);
  const lights = points.map(([x, y]) => {
    const halo = new Sprite(softDot());
    halo.anchor.set(0.5); halo.blendMode = 'add'; halo.tint = tint; halo.position.set(x, y);
    halo.width = halo.height = glowR * 2;
    const star = new Sprite(sparkle());
    star.anchor.set(0.5); star.blendMode = 'add'; star.tint = tint; star.position.set(x, y);
    view.addChild(halo, star);
    return { halo, star };
  });
  const rhythm = pointRhythm(points.length, speed);
  return {
    view,
    update(_dt, t) {
      lights.forEach(({ halo, star }, i) => {
        const k = rhythm(i, t);
        halo.alpha = (base + (1 - base) * 0.8 * k) * peak;
        star.alpha = k * peak;
        star.width = star.height = size * (0.35 + 0.85 * k);
        star.rotation = 0.06 * Math.sin(t * 0.3 + i);
      });
    },
  };
}

// ---------- shimmer: a breathing shaft of light ----------
function shimmer(def: EffectDef): Effect {
  const { num, str } = reader(def);
  const s = new Sprite(beam());
  s.anchor.set(0.5, 0);
  s.position.set(def.x, def.y);
  const w = num('width', 40);
  s.width = w; s.height = num('height', 300);
  s.tint = new Color(str('color', '#ffffff'));
  s.blendMode = 'add';
  const base = num('intensity', 0.3), speed = num('speed', 0.5);
  return {
    view: s,
    update(_dt, t) {
      s.alpha = base * (0.75 + 0.25 * Math.sin(t * speed * 2) + 0.08 * Math.sin(t * speed * 7.3));
      s.width = w * (1 + 0.06 * Math.sin(t * speed * 3.1));
    },
  };
}

// A swirl (swirl.ts) loads pictures of its own, so the scene builds it.
const registry: Partial<Record<EffectDef['type'], (d: EffectDef) => Effect>> = { glow, flame, smoke, particles, twinkle, shimmer };

export function createEffect(def: EffectDef): Effect | null {
  const make = registry[def.type];
  if (!make) { console.warn('Unknown effect type', def.type); return null; }
  return make(def);
}
