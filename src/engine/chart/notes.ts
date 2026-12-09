// The placement notes that belong to a natal chart's points. The sign pages hold notes such as
// "Sun in Cancer" (tagged by the compiler `placement: {body, sign}`), the house pages notes such
// as "Saturn Ruling the 7th" (`placement: {body, rules}`), and notes about another person carry
// `person` (synastry). A note finds its point by name: the point's own name or one it is
// `also_called`, ignoring case and spacing. Nothing here names a body, a sign or a house: what
// matches what comes from the data alone. Pure, so it is tested without drawing anything.
import type { ChartBody, NatalChart } from './natal';

/** One placement note, as the reader would show it. */
export interface PlacementNote {
  /** The page it is on (e.g. astrology/signs/cancer) and its anchor there. */
  page: string;
  anchor: string;
  heading: string;
  blocks: unknown[];
  body: string;
  sign: string | null;
  rules: number | null;
  person: string | null;
}

/** Every note matched to the chart, and what was left out and why. */
export interface ChartNotes {
  /** Each point's sign note, by point id. */
  sign: Map<string, PlacementNote>;
  /** Each point's house notes, by point id, in house order. */
  houses: Map<string, PlacementNote[]>;
  /** Notes about another person, in the chart's body order. */
  synastry: PlacementNote[];
  /** One line for each note left out, and each note kept unchecked, for the log. */
  log: string[];
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null);

/** A name as it is compared: case and spacing don't count. */
export const nameKey = (s: string): string => s.trim().replace(/\s+/g, ' ').toLowerCase();

/** The chart's points: its bodies, then the Ascendant and the Midheaven. */
export function chartPoints(chart: NatalChart): ChartBody[] {
  return [...chart.bodies, chart.ascendant, chart.midheaven];
}

/** A point's names: its own and every other it is called. */
export function pointNames(p: ChartBody): string[] {
  return [p.name, ...p.alsoCalled].map(nameKey);
}

/** Every placement note on one page, wherever it sits in the page's sections. */
function notesOn(pageId: string, page: unknown): PlacementNote[] {
  const out: PlacementNote[] = [];
  const walk = (v: unknown, depth: number) => {
    if (depth > 8) return;
    if (Array.isArray(v)) { for (const x of v) walk(x, depth + 1); return; }
    if (!isObj(v)) return;
    const pl = v.placement;
    if (isObj(pl) && str(pl.body)) {
      const rules = typeof pl.rules === 'number' && Number.isInteger(pl.rules) && pl.rules >= 1 && pl.rules <= 12 ? pl.rules : null;
      out.push({
        page: pageId,
        anchor: str(v.anchor) ?? '',
        heading: str(v.heading) ?? '',
        blocks: Array.isArray(v.blocks) ? v.blocks : [],
        body: str(pl.body)!,
        sign: str(pl.sign),
        rules,
        person: str(pl.person),
      });
      return;
    }
    for (const k of ['body', 'sections', 'subsections']) if (k in v) walk(v[k], depth + 1);
  };
  walk(page, 0);
  return out;
}

/** Every placement note in a category's folders (signs, houses, ...), page by page. */
export function allNotes(categoryData: unknown): PlacementNote[] {
  const out: PlacementNote[] = [];
  if (!isObj(categoryData)) return out;
  for (const [folder, pages] of Object.entries(categoryData)) {
    if (!isObj(pages)) continue;
    for (const [id, page] of Object.entries(pages)) {
      if (!isObj(page)) continue;
      const pageId = str(page.id) ?? `${folder}/${id}`;
      out.push(...notesOn(pageId, page));
    }
  }
  return out;
}

/**
 * The rulers a sign's page names (its `ruler` field), by the sign's name, from every page in the
 * category that has a title and a ruler list. A sign with no page or no rulers isn't in the map.
 */
export function signRulers(categoryData: unknown): Map<string, string[]> {
  const out = new Map<string, string[]>();
  if (!isObj(categoryData)) return out;
  for (const pages of Object.values(categoryData)) {
    if (!isObj(pages)) continue;
    for (const page of Object.values(pages)) {
      if (!isObj(page) || !Array.isArray(page.ruler)) continue;
      const title = str(page.title);
      if (!title) continue;
      const names = page.ruler.map((r) => (isObj(r) ? str(r.name) : str(r))).filter((n): n is string => !!n).map(nameKey);
      if (names.length) out.set(nameKey(title), names);
    }
  }
  return out;
}

/** The sign a point is in: the chart's own word for it, or else from its longitude and `signNames`. */
function pointSign(p: ChartBody, signNames: readonly string[]): string | null {
  if (p.sign) return p.sign;
  const name = signNames[Math.floor((((p.longitude % 360) + 360) % 360) / 30)];
  return name ?? null;
}

/**
 * Matches the notes to the chart's points.
 * - A note matches the point whose name (or other name) is its body. A note matching no point,
 *   or more than one, is left out.
 * - A sign note must name the sign the chart puts its point in. Two sign notes for one point:
 *   neither is used.
 * - A house note must be for a house its point rules in this chart: the sign on that house's
 *   cusp, by the sign's page, names the point among its rulers. When the sign's page names no
 *   rulers it can't be checked, and the note is kept. Two notes for one point and house: neither.
 * - Notes with a `person` are another person's (synastry): never matched to the chart, kept in
 *   the chart's body order by name, sign notes before house notes.
 * `signNames` (the twelve from Aries) is only used for a point whose sign the chart doesn't give.
 */
export function matchNotes(chart: NatalChart, notes: readonly PlacementNote[], rulers: ReadonlyMap<string, string[]>, signNames: readonly string[] = []): ChartNotes {
  const points = chartPoints(chart);
  const names = points.map(pointNames);
  const log: string[] = [];
  const pointOf = (n: PlacementNote): number[] => {
    const k = nameKey(n.body);
    return points.map((_, i) => i).filter((i) => names[i].includes(k));
  };
  const signCands = new Map<string, PlacementNote[]>();
  const houseCands = new Map<string, Map<number, PlacementNote[]>>();
  const synastry: PlacementNote[] = [];
  for (const n of notes) {
    if (n.person) { synastry.push(n); continue; }
    const at = pointOf(n);
    if (at.length === 0) { log.push(`"${n.heading}": no chart point is called ${n.body}`); continue; }
    if (at.length > 1) { log.push(`"${n.heading}": ${n.body} names ${at.length} chart points`); continue; }
    const p = points[at[0]];
    if (n.sign) {
      const s = pointSign(p, signNames);
      if (!s || nameKey(s) !== nameKey(n.sign)) { log.push(`"${n.heading}": the chart puts ${p.name} in ${s ?? 'no sign'}`); continue; }
      signCands.set(p.id, [...(signCands.get(p.id) ?? []), n]);
    } else if (n.rules !== null) {
      const cuspSign = chart.cuspSigns[n.rules - 1] ?? pointSign({ ...p, sign: null, longitude: chart.cusps[n.rules - 1] }, signNames);
      const r = cuspSign ? rulers.get(nameKey(cuspSign)) : undefined;
      if (!r) log.push(`"${n.heading}": kept unchecked (no rulers for ${cuspSign ?? 'the cusp'})`);
      else if (!r.some((x) => names[at[0]].includes(x))) { log.push(`"${n.heading}": ${p.name} doesn't rule house ${n.rules} (${cuspSign})`); continue; }
      const byHouse = houseCands.get(p.id) ?? new Map<number, PlacementNote[]>();
      byHouse.set(n.rules, [...(byHouse.get(n.rules) ?? []), n]);
      houseCands.set(p.id, byHouse);
    }
  }
  const sign = new Map<string, PlacementNote>();
  for (const [id, list] of signCands) {
    if (list.length === 1) sign.set(id, list[0]);
    else log.push(`${list.length} sign notes for ${id} (${list.map((n) => `"${n.heading}"`).join(', ')}): none used`);
  }
  const houses = new Map<string, PlacementNote[]>();
  for (const [id, byHouse] of houseCands) {
    const kept: PlacementNote[] = [];
    for (const [h, list] of [...byHouse].sort((a, b) => a[0] - b[0])) {
      if (list.length === 1) kept.push(list[0]);
      else log.push(`${list.length} notes for ${id} ruling house ${h}: none used`);
    }
    if (kept.length) houses.set(id, kept);
  }
  // Synastry: by the chart's body order (by name), sign notes before house notes, else as found.
  const order = (n: PlacementNote) => { const i = names.findIndex((ns) => ns.includes(nameKey(n.body))); return i < 0 ? points.length : i; };
  const kind = (n: PlacementNote) => (n.sign ? 0 : 1);
  const found = new Map(synastry.map((n, i) => [n, i]));
  synastry.sort((a, b) => order(a) - order(b) || kind(a) - kind(b) || (a.rules ?? 0) - (b.rules ?? 0) || found.get(a)! - found.get(b)!);
  return { sign, houses, synastry, log };
}

/** A note's "In my chart" part: the first fold the compiler marks `chart: true`, if it has one. */
export function chartPart(note: PlacementNote): { label: string; blocks: unknown[] } | null {
  for (const b of note.blocks) {
    if (isObj(b) && b.type === 'collapsible' && b.chart === true) {
      return { label: str(b.label) ?? '', blocks: Array.isArray(b.blocks) ? b.blocks : [] };
    }
  }
  return null;
}

/** One entry of the report: a note, in its place. */
export interface ReportEntry { point: string | null; note: PlacementNote }

/**
 * The report's notes in order: the `lead` points first (by chart id, any the chart lacks
 * skipped), then every other point in the chart's own order; each point's sign note, then its
 * house notes. Synastry is apart (ChartNotes.synastry).
 */
export function reportOrder(chart: NatalChart, notes: ChartNotes, lead: readonly string[] = []): ReportEntry[] {
  const points = chartPoints(chart).map((p) => p.id);
  const first = lead.filter((id) => points.includes(id));
  const ids = [...new Set([...first, ...points])];
  const out: ReportEntry[] = [];
  for (const id of ids) {
    const s = notes.sign.get(id);
    if (s) out.push({ point: id, note: s });
    for (const h of notes.houses.get(id) ?? []) out.push({ point: id, note: h });
  }
  return out;
}
