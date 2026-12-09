// Where the dividers and cards of a card box stand, front to back. Pure arithmetic on the
// theme's measurements, with no drawing, so it can be tested on its own.
import type { CardBoxDef } from './types';

export interface PlanItem {
  key: string;
  kind: 'divider' | 'card';
  si: number; // the section's index
  variant: number; // which divider or card painting
  jitter: number;
  tilt: number;
}

export interface Placed extends PlanItem {
  depth: number; // how far behind the front it stands, in box pixels
  scale: number;
}

export interface StackGeometry {
  stack: CardBoxDef['stack'];
  dividers: Pick<CardBoxDef['dividers'][number], 'bodyTop' | 'tab'>[];
  dividerHeights: number[]; // each divider painting's full height, in its own pixels
  divW: number; // a divider painting's width, in its own pixels
}

/** The depth the cards can fill, in box pixels. */
export const depthOf = (st: CardBoxDef['stack']): number => st.frontBottom - st.backBottom;

/**
 * The most plain cards one section shows. A huge group fills the box at the tightest
 * spacing and no further; its list still holds every entry.
 */
export const maxCards = (st: CardBoxDef['stack']): number => Math.max(1, Math.floor(depthOf(st) / st.minGap));

/**
 * Every item, front to back: each section's divider, then one card per entry, up to
 * maxCards. Each keeps its own small tilt and offset wherever it stands, so scrolling never
 * reshuffles them.
 */
export function planStack(entryCounts: number[], st: CardBoxDef['stack'], dividerKinds: number, cardKinds: number): PlanItem[] {
  const plan: PlanItem[] = [];
  const cap = maxCards(st);
  let cardCount = 0, n = 0;
  const mark = (i: number) => ({ jitter: (((i * 13) % 5) - 2) * (st.jitter / 2), tilt: (((i * 37) % 7) - 3) * st.tilt });
  entryCounts.forEach((count, si) => {
    plan.push({ key: `d${si}`, kind: 'divider', si, variant: si % dividerKinds, ...mark(n++) });
    for (let j = 0; j < Math.min(count, cap); j++) {
      plan.push({ key: `c${si}.${j}`, kind: 'card', si, variant: cardCount++ % cardKinds, ...mark(n++) });
    }
  });
  return plan;
}

/**
 * Places the stack, front to back. Every divider's tab must show in full: a divider whose
 * tab overlaps an earlier one's from side to side stands far enough behind it. Cards share
 * what room is left. Sections that don't fit even at the tightest spacing are left off the
 * back; scrolling brings them forward. Nothing ever stands deeper than the box.
 */
export function layoutStack(plan: PlanItem[], g: StackGeometry): Placed[] {
  const st = g.stack;
  const depthMax = depthOf(st);
  const baseScale = st.cardWidth / g.divW;
  const scaleAt = (d: number) => baseScale * (1 - (1 - st.backScale) * Math.min(1, d / depthMax));
  const divH = (v: number) => g.dividerHeights[v];
  const tabRange = (v: number, s: number, jitter: number): [number, number] => {
    const [a, b] = g.dividers[v].tab;
    return [st.centerX + jitter + (a - g.divW / 2) * s, st.centerX + jitter + (b - g.divW / 2) * s];
  };

  const attempt = (gap: number, items: PlanItem[]) => {
    const depth: number[] = [];
    const dividers: { i: number; d: number }[] = [];
    let sectionStart = 0, sectionCards = 0, last = -gap;
    items.forEach((p, i) => {
      let d = i === 0 ? 0 : last + gap;
      if (p.kind === 'divider') {
        if (i > 0) d = Math.max(d, sectionStart + (sectionCards + 1) * gap);
        // Every divider in front whose tab overlaps this one's from side to side must stand
        // low enough that this tab shows in full above it.
        for (const fr of dividers) {
          const sf = scaleAt(fr.d), vf = items[fr.i].variant;
          const [a0, a1] = tabRange(vf, sf, items[fr.i].jitter);
          for (let k = 0; k < 3; k++) {
            const s = scaleAt(d);
            const [b0, b1] = tabRange(p.variant, s, p.jitter);
            if (b1 < a0 - 4 || b0 > a1 + 4) break;
            const need = fr.d + divH(vf) * sf - divH(p.variant) * s + g.dividers[p.variant].bodyTop * s + 3;
            if (d >= need) break;
            d = need;
          }
        }
        dividers.push({ i, d });
        sectionStart = d;
        sectionCards = 0;
      } else {
        sectionCards++;
      }
      depth.push(d);
      last = d;
    });
    // Spread each section's cards evenly between its divider and the next.
    for (let i = 0; i < items.length; i++) {
      if (items[i].kind !== 'divider') continue;
      let j = i + 1;
      while (j < items.length && items[j].kind === 'card') j++;
      const n = j - i - 1;
      if (!n || j >= items.length) continue;
      const step = (depth[j] - depth[i]) / (n + 1);
      for (let k = 1; k <= n; k++) depth[i + k] = depth[i] + step * k;
    }
    return depth;
  };

  let items = plan;
  const total = (gap: number) => { const d = attempt(gap, items); return d.length ? d[d.length - 1] : 0; };
  while (total(st.minGap) > depthMax) {
    const lastDivider = items.map((p) => p.kind).lastIndexOf('divider');
    if (lastDivider <= 0) break;
    items = items.slice(0, lastDivider);
  }
  let lo = st.minGap, hi = st.maxGap;
  if (total(hi) <= depthMax) lo = hi;
  else for (let k = 0; k < 24; k++) { const mid = (lo + hi) / 2; if (total(mid) <= depthMax) lo = mid; else hi = mid; }
  const depth = attempt(lo, items).map((d) => Math.min(d, depthMax));
  return items.map((p, i) => ({ ...p, depth: depth[i], scale: scaleAt(depth[i]) }));
}
