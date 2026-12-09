// The theme's sound: background tracks playing together, volume groups and the listener's levels,
// mute, the duck, the room's ambience fading out and back for the flight to the sky, the flight
// sounds, the sky's music, the saved settings and the theme's audio data.
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SkyDef, ThemeDef } from '../src/engine/types';

// A stand-in for Howler 2.2: each Howl holds sounds by id, each with its own volume, place in the
// file and state. play() starts a new sound, play(id) resumes a paused one where it was. Listeners
// work as Howler's do: once() goes when its own event fires for its sound, off() removes one.
const made: FakeHowl[] = [];
const howler = { muted: false };
interface FakeSound { id: number; vol: number; pos: number; state: 'playing' | 'paused' | 'stopped' }
interface Listener { ev: string; fn: () => void; id: number; once: boolean }
class FakeHowl {
  opts: { src: string[]; loop?: boolean; volume?: number };
  sounds = new Map<number, FakeSound>();
  listeners: Listener[] = [];
  next = 1;
  constructor(opts: { src: string[]; loop?: boolean; volume?: number }) {
    this.opts = opts;
    made.push(this);
  }
  play(id?: number): number {
    if (id !== undefined && this.sounds.has(id)) { this.sounds.get(id)!.state = 'playing'; return id; }
    const n = this.next++;
    this.sounds.set(n, { id: n, vol: this.opts.volume ?? 1, pos: 0, state: 'playing' });
    return n;
  }
  pause(id: number): void { this.sounds.get(id)!.state = 'paused'; }
  stop(id: number): void { const s = this.sounds.get(id)!; s.state = 'stopped'; s.pos = 0; this.emit('stop', id); }
  volume(v?: number, id?: number): number {
    if (v === undefined) return this.opts.volume ?? 1;
    if (id !== undefined) this.sounds.get(id)!.vol = v;
    return v;
  }
  rate(): void {}
  once(ev: string, fn: () => void, id: number): void { this.listeners.push({ ev, fn, id, once: true }); }
  off(ev: string, fn: () => void, id: number): void {
    const i = this.listeners.findIndex((l) => l.ev === ev && l.fn === fn && l.id === id);
    if (i >= 0) this.listeners.splice(i, 1);
  }
  emit(ev: string, id: number): void {
    for (const l of this.listeners.filter((x) => x.ev === ev && x.id === id)) {
      if (l.once) this.listeners.splice(this.listeners.indexOf(l), 1);
      l.fn();
    }
  }
  /** For the tests: the sound plays to its end. */
  finish(id: number): void { this.sounds.get(id)!.state = 'stopped'; this.emit('end', id); }
  count(ev: string): number { return this.listeners.filter((l) => l.ev === ev).length; }
  /** For the tests: plays on for a while (a paused or stopped sound doesn't move). */
  advance(ms: number): void { for (const s of this.sounds.values()) if (s.state === 'playing') s.pos += ms; }
  get file(): string { return this.opts.src[0]; }
  get only(): FakeSound { return [...this.sounds.values()].at(-1)!; }
}
vi.mock('howler', () => ({
  Howl: FakeHowl,
  Howler: { mute: (m: boolean) => { howler.muted = m; } },
}));

const { ThemeAudio, DuckTarget, Fade, cleanLevels, DEFAULT_LEVELS } = await import('../src/engine/audio');
const { FlightAudio, SKIP_FADE_MS, SKIP_RESTORE_MS } = await import('../src/engine/flightsound');

const celestial = resolve(__dirname, '../themes/celestial');
const theme = JSON.parse(readFileSync(resolve(celestial, 'theme.json'), 'utf8')) as ThemeDef;
const skyDef = JSON.parse(readFileSync(resolve(celestial, 'indexes/astrology/index.json'), 'utf8')) as SkyDef;
const spells = JSON.parse(readFileSync(resolve(celestial, 'indexes/spells/index.json'), 'utf8')) as { sounds: Record<string, string> };

/** A theme's audio on a clock the test moves by hand; nothing runs on its own. */
function rig(t: ThemeDef = theme) {
  let now = 0;
  const audio = new ThemeAudio(t, '', { now: () => now, schedule: () => {} });
  const at = (ms: number) => { now = ms; audio.update(); };
  const howl = (file: string) => made.find((h) => h.file === file)!;
  return { audio, at, howl, get now() { return now; } };
}
const AMB = 'audio/ambience.ogg';
const MUSIC = 'music/celestial-ambient.ogg';
const UP = 'audio/flight-up.ogg';
const BACK = 'audio/flight-back.ogg';

beforeEach(() => { made.length = 0; howler.muted = false; });

describe('the theme\'s audio data', () => {
  it('Celestial lists its ambience and its music, each file present, its volume between 0 and 1 and its group', () => {
    expect(theme.audio.music.map((t) => [t.file, t.group])).toEqual([[AMB, 'ambience'], [MUSIC, 'music']]);
    for (const t of theme.audio.music) {
      expect(existsSync(resolve(celestial, t.file))).toBe(true);
      expect(t.volume).toBeGreaterThan(0);
      expect(t.volume).toBeLessThanOrEqual(1);
    }
  });

  it('every named sound\'s file is present; the flight sounds are ambience at the room\'s level', () => {
    for (const d of Object.values(theme.audio.sounds)) {
      const file = typeof d === 'string' ? d : d.file;
      expect(existsSync(resolve(celestial, file)), file).toBe(true);
    }
    const room = theme.audio.music.find((t) => t.group === 'ambience')!.volume;
    expect(theme.audio.sounds['flight-up']).toEqual({ file: UP, group: 'ambience', volume: room });
    expect(theme.audio.sounds['flight-back']).toEqual({ file: BACK, group: 'ambience', volume: room });
  });

  it('the sky names its flight sounds, and they are the theme\'s', () => {
    expect(skyDef.sounds.flyUp).toBe('flight-up');
    expect(skyDef.sounds.flyBack).toBe('flight-back');
    expect(theme.audio.sounds[skyDef.sounds.flyUp!]).toBeDefined();
    expect(theme.audio.sounds[skyDef.sounds.flyBack!]).toBeDefined();
    // No crossfade time of its own: the crossings are the flight's push times.
    expect(skyDef.flight).not.toHaveProperty('crossfadeMs');
  });

  it('a spell case clicks as every other category does; its hover stays the paper flip', () => {
    expect(spells.sounds.click).toBe('click');
    expect(spells.sounds.hover).toBe('page');
  });
});

describe('background tracks', () => {
  it('loops every track and starts them all together, each fading up to its own volume', () => {
    const r = rig();
    const tracks = made.filter((h) => h.opts.loop);
    expect(tracks.map((h) => h.file)).toEqual(theme.audio.music.map((t) => t.file));
    r.audio.startMusic(3500);
    tracks.forEach((h) => { expect(h.sounds.size).toBe(1); expect(h.only.vol).toBe(0); });
    r.at(1750);
    tracks.forEach((h, i) => expect(h.only.vol).toBeCloseTo(theme.audio.music[i].volume / 2));
    r.at(3500);
    tracks.forEach((h, i) => expect(h.only.vol).toBeCloseTo(theme.audio.music[i].volume));
  });

  it('turns every track down together and back up, keeping the balance between them', () => {
    const r = rig();
    const tracks = made.filter((h) => h.opts.loop);
    r.audio.startMusic(0);
    r.audio.duckMusic(0.5, 1400);
    r.at(1400);
    tracks.forEach((h, i) => expect(h.only.vol).toBeCloseTo(theme.audio.music[i].volume * 0.5));
    r.audio.duckMusic(1, 1400);
    r.at(2800);
    tracks.forEach((h, i) => expect(h.only.vol).toBeCloseTo(theme.audio.music[i].volume));
  });

  it('a duck taken over mid-way carries on from where it was, never jumping', () => {
    const r = rig();
    r.audio.startMusic(0);
    r.audio.duckMusic(0.5, 1000);
    r.at(500);
    const mid = r.howl(MUSIC).only.vol;
    expect(mid).toBeCloseTo(0.75);
    r.audio.duckMusic(1, 1000);
    expect(r.howl(MUSIC).only.vol).toBeCloseTo(mid);
  });

  it('a theme with no tracks plays nothing and ducks and crosses without error', () => {
    const r = rig({ ...theme, audio: { ...theme.audio, music: [] } });
    expect(() => {
      r.audio.startMusic(1000); r.audio.duckMusic(0.5, 1400); r.audio.fadeOutAmbience(1600); r.audio.resumeAmbience(1360); r.at(5000);
    }).not.toThrow();
    expect(made.filter((h) => h.opts.loop)).toHaveLength(0);
  });

  it('a background track with no group is music: a flight never fades it', () => {
    const r = rig({ ...theme, audio: { ...theme.audio, music: [{ file: 'audio/old.ogg', volume: 0.8 }] } });
    r.audio.startMusic(0);
    r.audio.fadeOutAmbience(1600);
    r.at(2000);
    expect(r.howl('audio/old.ogg').only).toMatchObject({ vol: 0.8, state: 'playing' });
    r.audio.setLevel('music', 0.5);
    expect(r.howl('audio/old.ogg').only.vol).toBeCloseTo(0.4);
  });
});

describe('groups, levels and mute', () => {
  it('a sound named by its file alone is a sound effect at the theme\'s sound volume', () => {
    const r = rig();
    r.audio.setLevel('effects', 0.5);
    r.audio.play('click', 0);
    expect(r.howl('audio/click.ogg').only.vol).toBeCloseTo(theme.audio.soundVolume * 0.5);
    r.audio.setLevel('music', 0); r.audio.setLevel('ambience', 0);
    r.audio.play('hover', 0);
    expect(r.howl('audio/hover.ogg').only.vol).toBeCloseTo(theme.audio.soundVolume * 0.5);
  });

  it('a slider scales its own group only', () => {
    const r = rig();
    r.audio.startMusic(0);
    r.audio.setLevel('music', 0.25);
    expect(r.howl(MUSIC).only.vol).toBeCloseTo(0.25);
    expect(r.howl(AMB).only.vol).toBeCloseTo(0.45);
    r.audio.setLevel('ambience', 0.5);
    expect(r.howl(AMB).only.vol).toBeCloseTo(0.225);
    expect(r.howl(MUSIC).only.vol).toBeCloseTo(0.25);
  });

  it('mute silences everything without stopping, pausing or rewinding anything, and keeps the levels', () => {
    const r = rig();
    r.audio.startMusic(0);
    r.audio.setLevel('music', 0.6);
    r.howl(MUSIC).advance(30_000);
    r.audio.setMuted(true);
    expect(howler.muted).toBe(true);
    r.howl(MUSIC).advance(5_000);
    expect(r.howl(MUSIC).only).toMatchObject({ state: 'playing', pos: 35_000 });
    expect(r.howl(AMB).only.state).toBe('playing');
    expect(r.audio.levels).toEqual({ music: 0.6, ambience: 1, effects: 1, muted: true });
    r.audio.setMuted(false);
    expect(howler.muted).toBe(false);
    expect(r.howl(MUSIC).only).toMatchObject({ state: 'playing', pos: 35_000 });
    expect(r.howl(MUSIC).only.vol).toBeCloseTo(0.6);
  });

  it('a sound effect already ringing follows the effects slider until it ends, then is let go', () => {
    const r = rig();
    r.audio.play('click', 0);
    const ringing = r.howl('audio/click.ogg').only;
    expect(ringing.vol).toBeCloseTo(theme.audio.soundVolume);
    r.audio.setLevel('effects', 0);
    expect(ringing.vol).toBe(0);
    r.audio.setLevel('effects', 0.5);
    expect(ringing.vol).toBeCloseTo(theme.audio.soundVolume * 0.5);
    r.howl('audio/click.ogg').finish(ringing.id);
    r.audio.setLevel('effects', 1);
    expect(ringing.vol).toBeCloseTo(theme.audio.soundVolume * 0.5); // ended: no longer followed
    // Every sound that ends is let go: a hundred chimes leave nothing behind, no listener either.
    const hover = r.howl('audio/hover.ogg');
    for (let i = 0; i < 100; i++) { r.audio.play('hover', 0); hover.finish(hover.only.id); }
    expect((r.audio as unknown as { playing: Set<unknown> }).playing.size).toBe(0);
    expect([hover.count('end'), hover.count('stop')]).toEqual([0, 0]);
    expect([r.howl('audio/click.ogg').count('end'), r.howl('audio/click.ogg').count('stop')]).toEqual([0, 0]);
  });

  it('a sound cut short leaves no listener behind either', () => {
    const f = flight();
    for (let i = 0; i < 20; i++) {
      f.fa.up('flight-up', f.push);
      f.at(i * 1000 + 100);
      f.fa.cut();
      f.at(i * 1000 + 100 + SKIP_FADE_MS);
    }
    const up = f.howl(UP);
    expect([...up.sounds.values()].every((s) => s.state === 'stopped')).toBe(true);
    expect([up.count('end'), up.count('stop')]).toEqual([0, 0]);
    expect((f.audio as unknown as { playing: Set<unknown> }).playing.size).toBe(0);
  });

  it('the preview chime plays at the effects level, and never while muted', () => {
    const r = rig();
    r.audio.setLevel('effects', 0.4);
    r.audio.preview();
    expect(r.howl('audio/hover.ogg').sounds.size).toBe(1);
    expect(r.howl('audio/hover.ogg').only.vol).toBeCloseTo(theme.audio.soundVolume * 0.4);
    r.audio.setMuted(true);
    r.audio.preview();
    expect(r.howl('audio/hover.ogg').sounds.size).toBe(1);
  });

  it('saved levels are checked: missing or invalid levels are 100%, mute only when true', () => {
    expect(cleanLevels(null)).toEqual(DEFAULT_LEVELS);
    expect(cleanLevels('loud')).toEqual(DEFAULT_LEVELS);
    expect(cleanLevels({ music: 0.3 })).toEqual({ music: 0.3, ambience: 1, effects: 1, muted: false });
    expect(cleanLevels({ music: -1, ambience: 2, effects: NaN, muted: 'yes' })).toEqual(DEFAULT_LEVELS);
    expect(cleanLevels({ music: '0.5', ambience: 0, effects: 1, muted: true })).toEqual({ music: 1, ambience: 0, effects: 1, muted: true });
  });

  it('setting saved levels on arrival applies them, mute included', () => {
    const r = rig();
    r.audio.setLevels({ music: 0.5, ambience: 0.2, effects: 0.7, muted: true });
    expect(howler.muted).toBe(true);
    r.audio.startMusic(0);
    expect(r.howl(MUSIC).only.vol).toBeCloseTo(0.5);
    expect(r.howl(AMB).only.vol).toBeCloseTo(0.45 * 0.2);
  });
});

describe('the fade', () => {
  it('runs on an S-curve from where it is, and ends exactly on its target', () => {
    const f = new Fade(1);
    f.set(0, 1000, 0);
    expect(f.value(0)).toBe(1);
    expect(f.value(500)).toBeCloseTo(0.5);
    expect(f.value(250)).toBeGreaterThan(0.75);
    expect(f.value(1000)).toBe(0);
    expect(f.running(999)).toBe(true);
    expect(f.running(1000)).toBe(false);
  });
});

/** The room and the flight, as the app drives them, with the Celestial flight's own times. */
function flight() {
  const r = rig();
  const fa = new FlightAudio(r.audio);
  const push = skyDef.flight.pushMs ?? 1600;
  const back = skyDef.flight.back ?? 0.85;
  const rise = skyDef.flight.riseMs ?? 3400;
  r.audio.startMusic(0);
  return { ...r, fa, push, rise, back };
}

describe('the flight to the sky', () => {
  it('takes its crossings from the flight: 1.6 s up, about 1.36 s back', () => {
    const f = flight();
    expect(f.push).toBe(1600);
    expect(f.push * f.back).toBeCloseTo(1360);
  });

  it('going up, the room fades out over the push and pauses; the flight sound plays at the room\'s level; the music is untouched', () => {
    const f = flight();
    f.fa.up(skyDef.sounds.flyUp, f.push);
    const up = f.howl(UP).only;
    expect(up.state).toBe('playing');
    expect(up.vol).toBeCloseTo(0.45);
    f.at(800);
    expect(f.howl(AMB).only.vol).toBeCloseTo(0.45 / 2);
    expect(f.howl(AMB).only.state).toBe('playing');
    f.at(1600);
    expect(f.howl(AMB).only).toMatchObject({ vol: 0, state: 'paused' });
    // The flight sound is in the same group as the room, and its fade never touched it.
    expect(f.howl(UP).only).toMatchObject({ vol: 0.45, state: 'playing' });
    expect(f.howl(MUSIC).only).toMatchObject({ vol: 1, state: 'playing' });
  });

  it('coming back, the room waits, then resumes where it paused and fades in over the window re-entry', () => {
    const f = flight();
    f.howl(AMB).advance(12_000);
    f.fa.up('flight-up', f.push);
    f.at(1600);
    f.fa.arrived(false);
    f.howl(AMB).advance(60_000); // paused: doesn't move
    const t0 = 20_000;
    f.at(t0);
    f.fa.back('flight-back');
    expect(f.howl(BACK).only.state).toBe('playing');
    f.at(t0 + f.rise * f.back);
    expect(f.howl(AMB).only.state).toBe('paused');
    f.fa.reenter(f.push * f.back);
    expect(f.howl(AMB).only).toMatchObject({ state: 'playing', pos: 12_000, vol: 0 });
    f.at(t0 + f.rise * f.back + 680);
    expect(f.howl(AMB).only.vol).toBeCloseTo(0.45 / 2);
    f.at(t0 + (f.rise + f.push) * f.back);
    f.fa.home(false);
    expect(f.howl(AMB).only.vol).toBeCloseTo(0.45);
    f.at(t0 + 10_000);
    expect(f.howl(AMB).only).toMatchObject({ vol: 0.45, state: 'playing' });
  });

  it('a skipped ascent cuts the rest of the flight sound over 0.2 s, and the room is simply off', () => {
    const f = flight();
    f.fa.up('flight-up', f.push);
    f.at(400);
    f.fa.arrived(true);
    f.at(400 + SKIP_FADE_MS / 2);
    expect(f.howl(UP).only.state).toBe('playing');
    f.at(400 + SKIP_FADE_MS);
    expect(f.howl(UP).only.state).toBe('stopped');
    expect(f.howl(AMB).only).toMatchObject({ vol: 0, state: 'paused' });
  });

  it('a skipped descent cuts the flight sound and brings the room in over 0.3 s', () => {
    const f = flight();
    f.fa.up('flight-up', f.push);
    f.at(5000);
    f.fa.arrived(false);
    f.fa.back('flight-back');
    f.at(5500);
    f.fa.home(true);
    expect(f.howl(AMB).only.state).toBe('playing');
    f.at(5500 + SKIP_FADE_MS);
    expect(f.howl(BACK).only.state).toBe('stopped');
    f.at(5500 + SKIP_RESTORE_MS);
    expect(f.howl(AMB).only.vol).toBeCloseTo(0.45);
  });

  it('turning back right after arriving cleans up the flight up\'s sound; nothing of it reaches home', () => {
    const f = flight();
    f.fa.up('flight-up', f.push);
    f.at(2000);
    f.fa.back('flight-back');
    f.at(2000 + SKIP_FADE_MS);
    expect(f.howl(UP).only.state).toBe('stopped');
    expect(f.howl(BACK).only.state).toBe('playing');
    f.fa.reenter(1360);
    f.at(10_000);
    f.fa.home(false);
    // The room's pause from the flight up can't come back and silence it.
    f.at(20_000);
    expect(f.howl(AMB).only).toMatchObject({ state: 'playing', vol: 0.45 });
  });

  it('going back before the room has faded out stops it pausing, and brings it back from where it was', () => {
    const f = flight();
    f.fa.up('flight-up', f.push);
    f.at(800);
    f.fa.back('flight-back');
    f.fa.reenter(1000);
    expect(f.howl(AMB).only.vol).toBeCloseTo(0.225);
    f.at(1800);
    f.at(5000);
    expect(f.howl(AMB).only).toMatchObject({ state: 'playing', vol: 0.45 });
  });

  it('muting during the ascent silences it, and the flight and its crossing carry on', () => {
    const f = flight();
    f.fa.up('flight-up', f.push);
    f.at(400);
    f.audio.setMuted(true);
    f.at(1600);
    expect(f.howl(AMB).only.state).toBe('paused');
    expect(f.howl(UP).only.state).toBe('playing');
    // Unmuted in the sky: the music is heard, the fire stays silent.
    f.audio.setMuted(false);
    expect(f.howl(MUSIC).only).toMatchObject({ state: 'playing', vol: 1 });
    expect(f.howl(AMB).only).toMatchObject({ state: 'paused', vol: 0 });
  });

  it('unmuted back home, the music and the fire are heard', () => {
    const f = flight();
    f.audio.setMuted(true);
    f.fa.up('flight-up', f.push);
    f.at(5000);
    f.fa.back('flight-back');
    f.fa.reenter(1360);
    f.at(7000);
    f.fa.home(false);
    f.at(8000);
    f.audio.setMuted(false);
    expect(f.howl(MUSIC).only.vol).toBe(1);
    expect(f.howl(AMB).only).toMatchObject({ state: 'playing', vol: 0.45 });
  });

  it('moving the Ambience slider during a crossing leaves the crossing where it was', () => {
    const f = flight();
    f.fa.up('flight-up', f.push);
    f.at(800);
    f.audio.setLevel('ambience', 0.5);
    expect(f.howl(AMB).only.vol).toBeCloseTo(0.45 * 0.5 * 0.5);
    expect(f.howl(UP).only.vol).toBeCloseTo(0.45 * 0.5);
    f.at(1200);
    expect(f.howl(AMB).only.vol).toBeCloseTo(0.45 * 0.5 * (1 - (1 - Math.cos(Math.PI * 0.75)) / 2));
    f.at(1600);
    expect(f.howl(AMB).only).toMatchObject({ vol: 0, state: 'paused' });
  });

  it('with Ambience at 0%, neither the fire nor the flight sounds are heard', () => {
    const f = flight();
    f.audio.setLevel('ambience', 0);
    expect(f.howl(AMB).only.vol).toBe(0);
    f.fa.up('flight-up', f.push);
    f.at(800);
    expect(f.howl(UP).only.vol).toBe(0);
    f.fa.back('flight-back');
    expect(f.howl(BACK).only.vol).toBe(0);
    expect(f.howl(MUSIC).only.vol).toBe(1);
  });

  it('a theme without flight sounds flies in silence, the room still crossing', () => {
    const r = rig();
    const fa = new FlightAudio(r.audio);
    r.audio.startMusic(0);
    expect(() => fa.up(undefined, 1600)).not.toThrow();
    r.at(1600);
    expect(r.howl(AMB).only.state).toBe('paused');
    expect(() => { fa.back('no-such-sound'); fa.reenter(1360); fa.home(true); }).not.toThrow();
    r.at(5000);
    expect(r.howl(AMB).only).toMatchObject({ state: 'playing', vol: 0.45 });
  });

  it('a flight sound that ends on its own is let go', () => {
    const f = flight();
    f.fa.up('flight-up', f.push);
    const s = f.howl(UP).only;
    f.howl(UP).finish(s.id);
    f.audio.setLevel('ambience', 0.5);
    expect(s.vol).toBeCloseTo(0.45); // no longer followed
  });
});

describe('the sky\'s music', () => {
  /** The duck level the app asks for in the sky, from what is open over it. */
  const wanted = (overlay: boolean, depth: number) => (overlay || depth > 1 ? 0.6 : 1);

  it('is full in the bare sky, drops to 60% under anything open over it, and comes back when the last closes', () => {
    const asked: number[] = [];
    const duck = new DuckTarget((l) => asked.push(l));
    duck.set(wanted(false, 1)); // the bare sky
    expect(asked).toEqual([]);
    duck.set(wanted(true, 1)); // a placement card
    duck.set(wanted(true, 2)); // a reader opened from the card
    duck.set(wanted(true, 1)); // the reader closed, the card still up
    expect(asked).toEqual([0.6]); // once, never 36%
    duck.set(wanted(false, 1));
    expect(asked).toEqual([0.6, 1]);
    for (const depth of [2, 3]) duck.set(wanted(false, depth)); // a README, then a page from it
    duck.set(wanted(false, 1));
    expect(asked).toEqual([0.6, 1, 0.6, 1]);
  });

  it('a reset forgets the level without asking for a change', () => {
    const asked: number[] = [];
    const duck = new DuckTarget((l) => asked.push(l));
    duck.set(0.6);
    duck.reset(1);
    duck.set(1);
    expect(asked).toEqual([0.6]);
    expect(duck.current).toBe(1);
  });
});
