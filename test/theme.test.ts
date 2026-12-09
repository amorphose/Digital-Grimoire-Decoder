// The Celestial theme's settings: the shelf's candle.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { EffectDef, SceneDef, ShelfDef } from '../src/engine/types';

const dir = resolve(__dirname, '../themes/celestial');
const json = <T>(file: string): T => JSON.parse(readFileSync(resolve(dir, file), 'utf8')) as T;
const home = json<SceneDef>('scenes/home/scene.json');
const shelf = json<ShelfDef>('indexes/texts/index.json');

describe("the shelf's candle", () => {
  // The close-up shows part of the home painting (plate.home, in home pixels) at the plate's size.
  const [hx, hy, hw] = shelf.plate.home;
  const k = shelf.plate.size[0] / hw;
  const toPlate = (e: EffectDef) => ({ x: (e.x - hx) * k, y: (e.y - hy) * k });
  const inView = home.effects.filter((e) => e.x >= hx && e.x <= hx + hw && e.y >= hy && e.y <= hy + shelf.plate.home[3]);

  it('burns where the home scene draws the same candle, scaled to the close-up', () => {
    expect(inView.map((e) => e.type).sort()).toEqual(['flame', 'glow']);
    for (const e of inView) {
      const mine = shelf.effects!.find((m) => m.type === e.type)!;
      const at = toPlate(e);
      expect(Math.abs(mine.x - at.x)).toBeLessThan(4);
      expect(Math.abs(mine.y - at.y)).toBeLessThan(4);
      expect(mine.colors ?? mine.color).toEqual(e.colors ?? e.color);
    }
    const flame = shelf.effects!.find((m) => m.type === 'flame')!;
    const homeFlame = inView.find((e) => e.type === 'flame')!;
    for (const key of ['width', 'height', 'size'] as const) {
      expect(Math.abs((flame[key] as number) - (homeFlame[key] as number) * k)).toBeLessThan(1);
    }
    expect(flame.rate).toBe(homeFlame.rate);
  });
});
