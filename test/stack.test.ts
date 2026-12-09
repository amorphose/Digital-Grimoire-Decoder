// Card placement in the box, measured with the Celestial Alchemy box's real art and settings.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { depthOf, layoutStack, maxCards, planStack, type Placed, type StackGeometry } from '../src/engine/stack';
import type { CardBoxDef } from '../src/engine/types';

const dir = fileURLToPath(new URL('../themes/celestial/indexes/alchemy', import.meta.url));
const def: CardBoxDef = JSON.parse(readFileSync(resolve(dir, 'index.json'), 'utf8'));
/** A PNG's width and height, from its header. */
const size = (file: string) => { const b = readFileSync(resolve(dir, file)); return [b.readUInt32BE(16), b.readUInt32BE(20)]; };
const geometry: StackGeometry = {
  stack: def.stack,
  dividers: def.dividers,
  dividerHeights: def.dividers.map((d) => size(d.image)[1]),
  divW: size(def.dividers[0].image)[0],
};
const depthMax = depthOf(def.stack);

const place = (counts: number[], start = 0, g = geometry): Placed[] =>
  layoutStack(planStack(counts, g.stack, def.dividers.length, def.cards.length).filter((p) => p.si >= start), g);
const sectionsShown = (placed: Placed[]) => new Set(placed.map((p) => p.si)).size;

/** Every divider's tab shows in full above any divider in front whose tab it overlaps. */
function tabsClear(placed: Placed[], g = geometry): boolean {
  const st = g.stack;
  const dividers = placed.filter((p) => p.kind === 'divider');
  const range = (p: Placed) => {
    const [a, b] = g.dividers[p.variant].tab;
    return [st.centerX + p.jitter + (a - g.divW / 2) * p.scale, st.centerX + p.jitter + (b - g.divW / 2) * p.scale];
  };
  const top = (p: Placed) => st.frontBottom - p.depth - g.dividerHeights[p.variant] * p.scale; // the tab's top on screen
  const bodyTop = (p: Placed) => top(p) + g.dividers[p.variant].bodyTop * p.scale;
  for (let i = 0; i < dividers.length; i++) {
    for (let j = i + 1; j < dividers.length; j++) {
      const [a0, a1] = range(dividers[i]), [b0, b1] = range(dividers[j]);
      if (b1 < a0 - 4 || b0 > a1 + 4) continue;
      if (bodyTop(dividers[j]) > top(dividers[i]) - 2) return false;
    }
  }
  return true;
}

describe('the card stack', () => {
  it('fits the grimoire as it is now, every tab clear', () => {
    const placed = place([2, 2, 1, 3]);
    expect(sectionsShown(placed)).toBe(4);
    expect(placed).toHaveLength(4 + 8);
    expect(Math.max(...placed.map((p) => p.depth))).toBeLessThanOrEqual(depthMax);
    expect(tabsClear(placed)).toBe(true);
  });

  it('stands everything front to back, never deeper than the box', () => {
    for (const counts of [[1], [5, 5], [30], [3, 40, 2], [12, 12, 12, 12, 12, 12]]) {
      const depths = place(counts).map((p) => p.depth);
      expect(depths.every((d, i) => i === 0 || d >= depths[i - 1])).toBe(true);
      expect(Math.max(...depths)).toBeLessThanOrEqual(depthMax);
    }
  });

  it('keeps one huge group inside the box', () => {
    for (const n of [30, 100, 200, 1000]) {
      const placed = place([n]);
      expect(Math.max(...placed.map((p) => p.depth))).toBeLessThanOrEqual(depthMax);
      expect(placed.filter((p) => p.kind === 'card')).toHaveLength(Math.min(n, maxCards(def.stack)));
    }
  });

  it('keeps a huge group inside the box when it stands behind others too', () => {
    const placed = place([2, 500, 3]);
    expect(Math.max(...placed.map((p) => p.depth))).toBeLessThanOrEqual(depthMax);
    expect(tabsClear(placed)).toBe(true);
  });

  it('leaves sections off the back when they do not fit, and shows them when scrolled to', () => {
    const counts = [2, 2, 2, 2, 2, 2, 2, 2];
    const front = place(counts);
    expect(sectionsShown(front)).toBeLessThan(8);
    expect(tabsClear(front)).toBe(true);
    let start = 0;
    while (place(counts, start).at(-1)!.si < 7) start++;
    expect(start).toBeGreaterThan(0);
    expect(tabsClear(place(counts, start))).toBe(true);
  });

  it('always shows the front section, however many there are', () => {
    for (const counts of [[0], [0, 0, 0], Array(40).fill(3)]) {
      const placed = place(counts);
      expect(placed[0]).toMatchObject({ kind: 'divider', si: 0, depth: 0 });
    }
  });

  it('gives each item the same tilt and offset wherever it stands', () => {
    const plan = planStack([3, 3, 3], def.stack, 3, 2);
    const later = planStack([3, 3, 3], def.stack, 3, 2);
    expect(plan).toEqual(later);
    expect(new Set(plan.map((p) => p.key)).size).toBe(plan.length);
  });
});
