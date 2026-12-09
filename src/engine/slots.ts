// Which book on the shelf holds which collection or standalone text. Pure: no drawing here.
//
// Three passes, and over all of them one rule: no new book is made while a slot that could
// take the item is still free.
//   1. Preferred slots, in the theme's order. A standalone text passes over a shared slot
//      (an upright book) when the collections still need it and a slot of its own is free.
//   2. Any free slot that takes the item, in the theme's fallback order, then row order.
//   3. New books at the end of the upright row, collections first, reusing the row's art
//      in sequence (1 to 7, then around again).

export type SlotKind = 'collection' | 'standalone';

export interface SlotRules {
  /** The upright books, left to right. */
  row: string[];
  accepts: { collections: string[]; standalone: string[] };
  order: { collections: string[]; standalone: string[] };
  fallback: { collections: string[]; standalone: string[] };
}

export interface Placed<T> {
  item: T;
  kind: SlotKind;
  /** The slot it holds, or for a new book its key, e.g. "+3". */
  slot: string;
  /** Whose art the book uses: the slot itself, or for a new book one of the row's. */
  art: string;
  /** 0 for an original slot; 1, 2, ... for new books, in row order. */
  extra: number;
}

export interface Allocation<T> {
  placed: Placed<T>[];
  /** Original slots nobody holds: decoration only. */
  free: string[];
  /** How many new books the row needs. */
  extras: number;
}

export function allocate<T>(collections: T[], standalone: T[], rules: SlotRules): Allocation<T> {
  const taken = new Map<string, Placed<T>>();
  const takesC = new Set(rules.accepts.collections);
  const takesS = new Set(rules.accepts.standalone);
  const shared = [...takesC].filter((s) => takesS.has(s));
  const ownC = [...takesC].filter((s) => !takesS.has(s));
  const ownS = [...takesS].filter((s) => !takesC.has(s));

  // How many shared slots the collections will need once their own slots are full.
  const neededByC = Math.min(shared.length, Math.max(0, collections.length - ownC.length));
  const sharedForS = shared.length - neededByC;
  let sharedUsedByS = 0;

  const restC = [...collections];
  const restS = [...standalone];
  const put = (item: T, kind: SlotKind, slot: string) => {
    taken.set(slot, { item, kind, slot, art: slot, extra: 0 });
    if (kind === 'standalone' && shared.includes(slot)) sharedUsedByS++;
  };
  const free = (slot: string) => !taken.has(slot);

  // 1. Preferred slots.
  for (const slot of rules.order.collections) {
    if (!restC.length) break;
    if (takesC.has(slot) && free(slot)) put(restC.shift()!, 'collection', slot);
  }
  for (const slot of rules.order.standalone) {
    if (!restS.length) break;
    if (!takesS.has(slot) || !free(slot)) continue;
    // Leave a shared book for the collections when a slot of the standalones' own is still free.
    const ownFree = ownS.some((s) => free(s) && rules.order.standalone.includes(s));
    if (shared.includes(slot) && sharedUsedByS >= sharedForS && ownFree) continue;
    put(restS.shift()!, 'standalone', slot);
  }

  // 2. Any compatible free slot.
  const tryFree = (rest: T[], kind: SlotKind, takes: Set<string>, fallback: string[]) => {
    const order = [...fallback, ...rules.row, ...takes];
    for (const slot of order) {
      if (!rest.length) return;
      if (takes.has(slot) && free(slot)) put(rest.shift()!, kind, slot);
    }
  };
  tryFree(restC, 'collection', takesC, rules.fallback.collections);
  tryFree(restS, 'standalone', takesS, rules.fallback.standalone);

  // 3. New books at the end of the row.
  const placed: Placed<T>[] = [];
  const order = [...rules.order.collections, ...rules.order.standalone, ...rules.row];
  const seen = new Set<string>();
  for (const slot of [...order, ...taken.keys()]) {
    if (seen.has(slot)) continue;
    seen.add(slot);
    const p = taken.get(slot);
    if (p) placed.push(p);
  }
  let extra = 0;
  for (const [rest, kind] of [[restC, 'collection'], [restS, 'standalone']] as const) {
    for (const item of rest) {
      const art = rules.row[extra % rules.row.length];
      extra++;
      placed.push({ item, kind, slot: `+${extra}`, art, extra });
    }
  }
  const all = new Set([...takesC, ...takesS, ...rules.row]);
  return { placed, free: [...all].filter((s) => !taken.has(s)), extras: extra };
}
