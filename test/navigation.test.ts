// Navigation: one transition at a time, and Back one level at a time.
import { describe, expect, it } from 'vitest';
import { Navigation } from '../src/engine/navigation';

const later = () => {
  let done!: () => void;
  const promise = new Promise<void>((r) => { done = r; });
  return { promise, done };
};

describe('Navigation', () => {
  it('goes in and comes back out, level by level', async () => {
    const nav = new Navigation();
    const log: string[] = [];
    expect(nav.here).toBe('home');
    await nav.go('index', async () => { log.push('in index'); }, async () => { log.push('out index'); });
    await nav.go('list', async () => { log.push('in list'); }, async () => { log.push('out list'); });
    expect([nav.here, nav.depth]).toEqual(['list', 2]);
    expect(await nav.back()).toBe('done');
    expect(await nav.back()).toBe('done');
    expect(await nav.back()).toBe('home');
    expect(log).toEqual(['in index', 'in list', 'out list', 'out index']);
  });

  it('ignores steps and Back while a transition runs', async () => {
    const nav = new Navigation();
    const gate = later();
    const going = nav.go('index', () => gate.promise, async () => {});
    expect(nav.busy).toBe(true);
    expect(await nav.go('other', async () => {}, async () => {})).toBe(false);
    expect(await nav.back()).toBe('busy'); // a held Esc never quits mid-transition
    gate.done();
    expect(await going).toBe(true);
    expect([nav.busy, nav.depth]).toEqual([false, 1]);
  });

  it('records no step when a transition fails, and frees the lock', async () => {
    const nav = new Navigation();
    await expect(nav.go('index', async () => { throw new Error('art failed'); }, async () => {})).rejects.toThrow('art failed');
    expect([nav.busy, nav.depth, nav.here]).toEqual([false, 0, 'home']);
    expect(await nav.go('index', async () => {}, async () => {})).toBe(true);
  });

  it('turns a page without adding a level, so Esc still goes straight back', async () => {
    const nav = new Navigation();
    const log: string[] = [];
    await nav.go('index', async () => {}, async () => { log.push('out index'); });
    await nav.go('list', async () => {}, async () => { log.push('out list'); });
    await nav.go('page', async () => { log.push('open a'); }, async () => { log.push('close page'); });
    for (const id of ['b', 'c', 'd']) expect(await nav.replace('page', async () => { log.push(`turn ${id}`); })).toBe(true);
    expect([nav.here, nav.depth]).toEqual(['page', 3]);
    await nav.back();
    expect([nav.here, nav.depth]).toEqual(['list', 2]);
    expect(log).toEqual(['open a', 'turn b', 'turn c', 'turn d', 'close page']);
  });

  it('only turns the step that is open, and never mid-transition', async () => {
    const nav = new Navigation();
    expect(await nav.replace('page', async () => {})).toBe(false);
    await nav.go('list', async () => {}, async () => {});
    expect(await nav.replace('page', async () => {})).toBe(false);
    await nav.go('page', async () => {}, async () => {});
    const gate = later();
    const turning = nav.replace('page', () => gate.promise);
    expect(await nav.replace('page', async () => {})).toBe(false);
    expect(await nav.back()).toBe('busy');
    gate.done();
    expect(await turning).toBe(true);
  });

  it('goes back several levels in order for the path, as one transition', async () => {
    const nav = new Navigation();
    const log: string[] = [];
    for (const name of ['index', 'list', 'page']) await nav.go(name, async () => {}, async () => { log.push(`out ${name}`); });
    const going = nav.backTo(1);
    expect(nav.busy).toBe(true);
    expect(await nav.go('other', async () => {}, async () => {})).toBe(false);
    expect(await going).toBe(true);
    expect([nav.here, nav.depth]).toEqual(['index', 1]);
    expect(log).toEqual(['out page', 'out list']);
    expect(await nav.backTo(5)).toBe(true); // already shallower: nothing to do
    expect(nav.depth).toBe(1);
  });
});

