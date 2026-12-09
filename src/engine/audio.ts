import { Howl, Howler } from 'howler';
import type { ThemeDef } from './types';

/**
 * The three kinds of sound the volume menu sets apart. A theme says which one each of its sounds
 * belongs to; the groups themselves are the app's, the same in every theme.
 */
export const SOUND_GROUPS = ['music', 'ambience', 'effects'] as const;
export type SoundGroup = (typeof SOUND_GROUPS)[number];

/** The listener's own settings: a level (0 to 1) for each group, and the global mute. */
export interface AudioLevels { music: number; ambience: number; effects: number; muted: boolean }

export const DEFAULT_LEVELS: Readonly<AudioLevels> = { music: 1, ambience: 1, effects: 1, muted: false };

/** Saved settings, checked: a level that is missing or not a number from 0 to 1 is 100%, and mute is off unless it is true. */
export function cleanLevels(raw: unknown): AudioLevels {
  const o = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const level = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1 ? v : 1);
  return { music: level(o.music), ambience: level(o.ambience), effects: level(o.effects), muted: o.muted === true };
}

const isGroup = (g: unknown): g is SoundGroup => typeof g === 'string' && (SOUND_GROUPS as readonly string[]).includes(g);

/** A smooth fade (an S-curve, so neither end clicks) whose value can be read at any moment. */
export class Fade {
  private from: number;
  private to: number;
  private t0 = 0;
  private ms = 0;

  constructor(value: number) { this.from = this.to = value; }

  value(now: number): number {
    if (this.ms <= 0 || now >= this.t0 + this.ms) return this.to;
    const k = Math.max(0, (now - this.t0) / this.ms);
    return this.from + (this.to - this.from) * (1 - Math.cos(Math.PI * k)) / 2;
  }

  /** Moves to `to` over `ms`, from wherever it is now, so a fade taken over mid-way never jumps. */
  set(to: number, ms: number, now: number): void {
    this.from = this.value(now);
    this.to = to;
    this.t0 = now;
    this.ms = Math.max(0, ms);
  }

  /** Jumps straight to a value. */
  jump(v: number): void { this.from = this.to = v; this.ms = 0; }

  get target(): number { return this.to; }
  running(now: number): boolean { return this.ms > 0 && now < this.t0 + this.ms; }
}

interface Track { howl: Howl; id: number | null; base: number; group: SoundGroup; fade: Fade; paused: boolean; pauseWhenSilent: boolean }
interface Sound { howl: Howl; base: number; group: SoundGroup }
interface Playing { sound: Sound; id: number; fade: Fade; stopping: boolean }

/** A sound that plays on (a flight's), which can be cut short. */
export interface SoundHandle { stop(fadeMs: number): void }

export interface AudioOptions {
  /** The clock (performance.now by default). */
  now?: () => number;
  /** How the next volume update is scheduled while a fade runs (about every frame by default). */
  schedule?: (fn: () => void) => void;
}

/**
 * The theme's sound. Every sound's playing volume is worked out the same way:
 *   its base (the theme's volume for it) x its group's level (the listener's slider)
 *   x its scene fade (a duck, a fade in or out: per track or sound) x mute,
 * each kept apart, so a slider moved during a fade never disturbs the fade, and fading one track
 * out never touches another in the same group. Mute silences everything without stopping it.
 */
export class ThemeAudio {
  private tracks: Track[];
  private sounds = new Map<string, Sound>();
  private last = new Map<string, number>();
  private playing = new Set<Playing>();
  private lv: AudioLevels = { ...DEFAULT_LEVELS };
  /** The duck: every background track turned down together while an index or page is open. */
  private duck = new Fade(1);
  private now: () => number;
  private schedule: (fn: () => void) => void;
  private ticking = false;

  constructor(theme: ThemeDef, base: string, opts: AudioOptions = {}) {
    this.now = opts.now ?? (() => performance.now());
    this.schedule = opts.schedule ?? ((fn) => { setTimeout(fn, 16); });
    this.tracks = theme.audio.music.map((t) => ({
      howl: new Howl({ src: [base + t.file], loop: true, volume: 0, html5: false }),
      id: null,
      base: t.volume,
      // A background track with no group is music.
      group: isGroup(t.group) ? t.group : 'music',
      fade: new Fade(0),
      paused: false,
      pauseWhenSilent: false,
    }));
    for (const [name, decl] of Object.entries(theme.audio.sounds)) {
      // A sound named by its file alone is a sound effect, at the theme's sound volume.
      const d = typeof decl === 'string' ? { file: decl } : decl;
      if (!d || typeof d.file !== 'string') continue;
      const vol = typeof d.volume === 'number' ? d.volume : theme.audio.soundVolume;
      this.sounds.set(name, { howl: new Howl({ src: [base + d.file], volume: vol }), base: vol, group: isGroup(d.group) ? d.group : 'effects' });
    }
  }

  /** Starts every track at once and fades each up to its own volume. */
  startMusic(fadeMs = 3000): void {
    const now = this.now();
    for (const t of this.tracks) {
      t.id = t.howl.play();
      t.fade.jump(0);
      t.fade.set(1, fadeMs, now);
    }
    this.update();
  }

  /** Plays a named sound effect; ignores rapid repeats so sweeping the mouse doesn't stack chimes. */
  play(name: string | undefined, minGapMs = 120): void {
    if (!name) return;
    const s = this.sounds.get(name);
    if (!s) return;
    const now = this.now();
    if (now - (this.last.get(name) ?? -Infinity) < minGapMs) return;
    this.last.set(name, now);
    const id = s.howl.play();
    s.howl.volume(s.base * this.lv[s.group], id);
    // A slight random pitch keeps repeated sounds from feeling mechanical.
    s.howl.rate(0.96 + Math.random() * 0.08, id);
    // Followed until it ends, so a slider moved while it rings changes it at once.
    this.follow(s, id);
  }

  /** Keeps a playing sound's volume in step with its group until it ends; returns its record. */
  private follow(s: Sound, id: number): Playing {
    const p: Playing = { sound: s, id, fade: new Fade(1), stopping: false };
    this.playing.add(p);
    // Whichever comes first lets it go, and takes the other's listener with it: a once()
    // listener only goes when its own event fires, so the other would stay behind for good.
    const done = () => {
      this.playing.delete(p);
      s.howl.off?.('end', done, id);
      s.howl.off?.('stop', done, id);
    };
    s.howl.once?.('end', done, id);
    s.howl.once?.('stop', done, id);
    return p;
  }

  /**
   * Plays a named sound that lasts (a flight's), following its group's level for as long as it
   * plays; its handle cuts it short. Null when the theme has no such sound.
   */
  start(name: string | undefined): SoundHandle | null {
    const s = name ? this.sounds.get(name) : undefined;
    if (!s) return null;
    const id = s.howl.play();
    s.howl.volume(s.base * this.lv[s.group], id);
    const p = this.follow(s, id);
    return {
      stop: (ms) => {
        if (!this.playing.has(p) || p.stopping) return;
        p.stopping = true;
        p.fade.set(0, ms, this.now());
        this.update();
      },
    };
  }

  /** Turns every track down (or back up) to a share of its own volume, keeping the mix. */
  duckMusic(to: number, ms: number): void {
    this.duck.set(to, ms, this.now());
    this.update();
  }

  /** Fades out the theme's ambience tracks (the room), then pauses them where they are. */
  fadeOutAmbience(ms: number): void {
    const now = this.now();
    for (const t of this.tracks) {
      if (t.group !== 'ambience' || t.id === null) continue;
      t.pauseWhenSilent = true;
      t.fade.set(0, ms, now);
    }
    this.update();
  }

  /** Resumes the ambience tracks from where they paused and fades them back in. */
  resumeAmbience(ms: number): void {
    const now = this.now();
    for (const t of this.tracks) {
      if (t.group !== 'ambience' || t.id === null) continue;
      t.pauseWhenSilent = false;
      if (t.paused) {
        t.paused = false;
        t.fade.jump(0);
        t.howl.play(t.id);
      }
      t.fade.set(1, ms, now);
    }
    this.update();
  }

  get levels(): AudioLevels { return { ...this.lv }; }

  /** Sets every group's level and mute at once (the saved settings, on arrival). */
  setLevels(l: AudioLevels): void {
    this.lv = cleanLevels(l);
    Howler.mute(this.lv.muted);
    this.update();
  }

  /** One group's level, from its slider: sounds already playing follow it at once. */
  setLevel(group: SoundGroup, v: number): void {
    this.lv[group] = Math.min(1, Math.max(0, Number.isFinite(v) ? v : 1));
    this.update();
  }

  get muted(): boolean { return this.lv.muted; }

  /** Silences everything, or lets it be heard again; nothing stops, pauses or starts over. */
  setMuted(m: boolean): void {
    this.lv.muted = m;
    Howler.mute(m);
  }

  /** Plays one sound effect at its level, for the menu's slider; never while muted. */
  preview(): void {
    if (this.lv.muted) return;
    const name = this.sounds.has('hover') ? 'hover' : [...this.sounds].find(([, s]) => s.group === 'effects')?.[0];
    this.play(name, 0);
  }

  /** Brings every playing volume up to date; runs again while any fade is under way. */
  update(): void {
    const now = this.now();
    let more = false;
    const duck = this.duck.value(now);
    if (this.duck.running(now)) more = true;
    for (const t of this.tracks) {
      if (t.id === null) continue;
      const f = t.fade.value(now);
      if (t.fade.running(now)) more = true;
      else if (t.pauseWhenSilent && !t.paused && t.fade.target === 0) {
        t.howl.pause(t.id);
        t.paused = true;
      }
      t.howl.volume(t.base * this.lv[t.group] * duck * f, t.id);
    }
    for (const p of this.playing) {
      if (p.fade.running(now)) more = true;
      else if (p.stopping) {
        p.sound.howl.stop(p.id);
        this.playing.delete(p);
        continue;
      }
      p.sound.howl.volume(p.sound.base * this.lv[p.sound.group] * p.fade.value(now), p.id);
    }
    if (more && !this.ticking) {
      this.ticking = true;
      this.schedule(() => { this.ticking = false; this.update(); });
    }
  }
}

/**
 * Follows a wanted duck level and asks for a change only when it changes, so overlays opened one
 * over another never turn the music down twice: it is one level, not a product.
 */
export class DuckTarget {
  private level: number;
  constructor(private apply: (level: number) => void, start = 1) { this.level = start; }
  set(level: number): void {
    if (level === this.level) return;
    this.level = level;
    this.apply(level);
  }
  /** Forgets the level without asking for any change (it was set elsewhere). */
  reset(level: number): void { this.level = level; }
  get current(): number { return this.level; }
}
