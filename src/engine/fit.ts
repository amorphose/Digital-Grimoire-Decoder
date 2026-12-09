import type { Rect } from './types';

export interface View {
  scale: number;
  x: number;
  y: number;
  /** true when the scene does not cover the screen and the surround shows */
  bands: boolean;
}

/** Share of each side of the core that may be trimmed before bands appear. */
const TRIM = 0.02;

/**
 * Fits a scene to the screen.
 * - Covers the screen whenever that keeps the core (the original painting) fully visible,
 *   centring on the core and only trimming the extended margins.
 * - Otherwise (ultrawide or unusually tall screens) shows the scene at the largest size that
 *   keeps the core whole, centred on the core; the leftover bands show the theme's surround.
 */
export function fitScene(sw: number, sh: number, size: [number, number], core: Rect): View {
  const [W, H] = size;
  const cx = core.x + core.w / 2;
  const cy = core.y + core.h / 2;

  const cover = Math.max(sw / W, sh / H);
  let x = clamp(sw / 2 - cx * cover, sw - W * cover, 0);
  let y = clamp(sh / 2 - cy * cover, sh - H * cover, 0);
  // A sliver of the core may be trimmed (TRIM of each side) rather than showing bands,
  // so screens that are almost the painting's own shape still fill edge to edge.
  const tx = core.w * TRIM * cover + 0.5, ty = core.h * TRIM * cover + 0.5;
  const coreVisible =
    core.x * cover + x >= -tx &&
    (core.x + core.w) * cover + x <= sw + tx &&
    core.y * cover + y >= -ty &&
    (core.y + core.h) * cover + y <= sh + ty;
  if (coreVisible) return { scale: cover, x, y, bands: false };

  const s = Math.min(sw / core.w, sh / core.h);
  x = sw / 2 - cx * s;
  y = sh / 2 - cy * s;
  // Use any extended art that fits instead of showing bands needlessly.
  if (W * s >= sw) x = clamp(x, sw - W * s, 0);
  if (H * s >= sh) y = clamp(y, sh - H * s, 0);
  const bands = W * s < sw - 1 || H * s < sh - 1;
  return { scale: s, x, y, bands };
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}
