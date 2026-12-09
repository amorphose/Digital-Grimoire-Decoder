import { describe, it, expect } from 'vitest';
import { stepHaze, advanceHaze, hazeEdges, hazeTiming, HAZE_DEFAULTS, type HazeState } from '../src/engine/haze';

const timing = { rise: 6, fall: 2, rush: 1 };

describe('the hover haze', () => {
  it('thickens over rise seconds while held, then holds at full', () => {
    let level = 0;
    for (let i = 0; i < 30; i++) level = stepHaze(level, 0.1, true, false, timing);
    expect(level).toBeCloseTo(0.5);
    for (let i = 0; i < 100; i++) level = stepHaze(level, 0.1, true, false, timing);
    expect(level).toBe(1);
  });

  it('clears over fall seconds once the pointer leaves', () => {
    let level = 1;
    for (let i = 0; i < 10; i++) level = stepHaze(level, 0.1, false, false, timing);
    expect(level).toBeCloseTo(0.5);
    for (let i = 0; i < 20; i++) level = stepHaze(level, 0.1, false, false, timing);
    expect(level).toBe(0);
  });

  it('hurries to full over rush seconds after a click, even if the pointer has left', () => {
    let level = 0.2;
    for (let i = 0; i < 5; i++) level = stepHaze(level, 0.1, false, true, timing);
    expect(level).toBeCloseTo(0.7);
    for (let i = 0; i < 5; i++) level = stepHaze(level, 0.1, false, true, timing);
    expect(level).toBe(1);
  });

  it('never rushes slower than it rises', () => {
    expect(stepHaze(0, 0.5, true, true, { rise: 0.5, fall: 2, rush: 3 })).toBe(1);
  });

  it('reads its edges and timing from the theme, with defaults', () => {
    expect(hazeEdges(['bottom', 'top'])).toEqual([1, 1, 0, 0]);
    expect(hazeEdges(['left', 'right', 'top', 'bottom'])).toEqual([1, 1, 1, 1]);
    expect(hazeEdges(undefined)).toEqual([1, 1, 0, 0]);
    expect(hazeTiming({})).toEqual({ rise: HAZE_DEFAULTS.rise, fall: HAZE_DEFAULTS.fall, rush: HAZE_DEFAULTS.rush });
    expect(hazeTiming({ rise: 4, rush: 0.5 })).toEqual({ rise: 4, fall: 2, rush: 0.5 });
  });
  it('lets a click go ahead once, when the rush reaches full, even after the pointer leaves', () => {
    const s: HazeState = { level: 0.5, rushing: true };
    const ready: boolean[] = [];
    for (let i = 0; i < 8; i++) ready.push(advanceHaze(s, 0.25, false, true, timing));
    expect(ready.filter(Boolean)).toHaveLength(1);
    expect(ready.indexOf(true)).toBe(1);
    expect(s.rushing).toBe(false);
    // With the pointer gone, it then clears as usual: 6 frames of 0.25 s over a 2 s fall.
    expect(s.level).toBeCloseTo(0.25);
  });

  it('drops a pending rush, so its click never goes ahead, once the scene stops taking input', () => {
    const s: HazeState = { level: 0.3, rushing: true };
    let ready = advanceHaze(s, 0.1, true, true, timing);
    expect(ready).toBe(false);
    // Home is left some other way before the smoke is full.
    for (let i = 0; i < 40; i++) ready = ready || advanceHaze(s, 0.1, true, false, timing);
    expect(ready).toBe(false);
    expect(s).toEqual({ level: 0, rushing: false });
  });
});
