// Which thing in the sky is under the pointer: pure, so it is tested without drawing.
import type { SkyObjectDef } from './types';

/** The convex hull of some points, counter-clockwise (screen y down makes it clockwise on screen). */
export function hull(points: readonly [number, number][]): [number, number][] {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cross = (o: number[], a: number[], b: number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: [number, number][] = [], upper: [number, number][] = [];
  for (const q of p) { while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop(); lower.push(q); }
  for (const q of [...p].reverse()) { while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop(); upper.push(q); }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

/** Whether a point is inside a convex outline, or within `margin` of it. */
export function nearHull(h: readonly [number, number][], x: number, y: number, margin: number): boolean {
  if (!h.length) return false;
  let inside = h.length >= 3;
  let best = Infinity;
  for (let i = 0; i < h.length; i++) {
    const [ax, ay] = h[i], [bx, by] = h[(i + 1) % h.length];
    if (h.length >= 3 && (bx - ax) * (y - ay) - (by - ay) * (x - ax) < 0) inside = false;
    const dx = bx - ax, dy = by - ay, len = dx * dx + dy * dy;
    const t = len ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len)) : 0;
    best = Math.min(best, Math.hypot(x - (ax + t * dx), y - (ay + t * dy)));
  }
  return inside || best <= margin;
}

/** The sky object under a point in the sky's pixels, or null. Lines name only the constellation's own stars. */
export function skyObjectAt(objects: readonly SkyObjectDef[], x: number, y: number): SkyObjectDef | null {
  for (const o of objects) {
    if (o.kind === 'star' && Math.hypot(x - o.at[0], y - o.at[1]) <= o.hit) return o;
    if (o.kind === 'constellation') {
      const pts = Object.values(o.stars).map(([sx, sy]) => [sx, sy] as [number, number]);
      if (nearHull(hull(pts), x, y, o.margin)) return o;
    }
  }
  return null;
}
