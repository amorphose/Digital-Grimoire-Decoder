// A natal chart as the decoder draws it, found in the grimoire's data and checked before
// anything is drawn. The database's chart is `unknown` until it passes: a missing, older,
// newer or damaged chart gives either a clean chart or a reason, never a throw. Which chart,
// and where it lives, come from the theme.

export interface ChartBody {
  id: string;
  name: string;
  longitude: number;
  /** Degrees and minutes within the sign, as the label shows them. */
  degree: number;
  minute: number;
  retrograde: boolean;
  source: string | null;
  /** The sign the chart puts it in, as the chart names it (null when the chart doesn't say). */
  sign: string | null;
  /** Other names it goes by (`also_called`), e.g. "Rising" for the Ascendant: never more than the chart lists. */
  alsoCalled: string[];
}

export interface ChartAspect {
  a: string;
  b: string;
  aspect: string;
  source: string | null;
  /** How far from exact, in degrees, when the chart gives it. */
  orb: number | null;
}

export interface NatalChart {
  version: number;
  bodies: ChartBody[];
  /** The Ascendant and the Midheaven, as bodies the axes are drawn from. */
  ascendant: ChartBody;
  midheaven: ChartBody;
  /** The 12 house cusps, house I first. */
  cusps: number[];
  /** The sign on each cusp as the chart names it, house I first (null where the chart doesn't say). */
  cuspSigns: (string | null)[];
  aspects: ChartAspect[];
  /** When and where, as far as the chart says it: each part checked alone, absent when missing or malformed. */
  birth?: ChartBirth;
}

/** A chart's birth details: a real calendar date (YYYY-MM-DD), a 24-hour local time (HH:MM), a place. */
export interface ChartBirth { date?: string; time?: string; place?: string }

/** Where the theme looks for the chart: a category, the folder in it, and the chart's id. */
export interface ChartSource {
  category: string;
  folder: string;
  id: string;
}

export type ChartResult = { chart: NatalChart; dropped: string[] } | { chart: null; reason: string };

/** The chart versions this decoder was written for. Another version is read only if it passes the same checks. */
export const SUPPORTED_VERSIONS = [1];

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const isLon = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v < 360;
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null);

/**
 * Degrees and minutes within the sign for a longitude, carried properly: a minute that rounds
 * to 60 becomes the next degree, and 30° becomes 0° of the next sign.
 */
export function signPosition(longitude: number): { sign: number; degree: number; minute: number } {
  let total = Math.round((((longitude % 360) + 360) % 360) * 60); // whole minutes of arc
  if (total >= 360 * 60) total -= 360 * 60;
  const sign = Math.floor(total / 1800);
  const inSign = total - sign * 1800;
  return { sign, degree: Math.floor(inSign / 60), minute: inSign % 60 };
}

/**
 * A body's degree and minute: the database's own when they agree with its longitude (within
 * two minutes of arc), else computed from the longitude.
 */
function position(raw: Record<string, unknown>, longitude: number): { degree: number; minute: number } {
  const calc = signPosition(longitude);
  const d = raw.degree, m = raw.minute;
  if (typeof d === 'number' && typeof m === 'number' && Number.isInteger(d) && Number.isInteger(m) && d >= 0 && d < 30 && m >= 0 && m < 60) {
    const given = calc.sign * 30 + d + m / 60;
    let diff = Math.abs(given - longitude);
    diff = Math.min(diff, 360 - diff);
    if (diff <= 2 / 60) return { degree: d, minute: m };
  }
  return { degree: calc.degree, minute: calc.minute };
}

function body(raw: unknown): ChartBody | null {
  if (!isObj(raw)) return null;
  const id = str(raw.id);
  if (!id || !isLon(raw.longitude)) return null;
  const longitude = raw.longitude;
  return {
    id,
    name: str(raw.name) ?? id,
    longitude,
    ...position(raw, longitude),
    retrograde: raw.retrograde === true,
    source: str(raw.source),
    sign: str(raw.sign),
    // Only strings, each once; anything else in the list is ignored.
    alsoCalled: Array.isArray(raw.also_called) ? [...new Set(raw.also_called.map(str).filter((n): n is string => !!n))] : [],
  };
}

/** How far apart two longitudes are, the short way round, in degrees. */
const apart = (a: number, b: number) => { const d = Math.abs(a - b) % 360; return Math.min(d, 360 - d); };

/**
 * House systems whose cusps fall on the angles: the 1st cusp on the Ascendant and, for the
 * quadrant systems, the 10th on the Midheaven. Any other system (or none named) isn't checked.
 */
const CUSPS_ON_ANGLES: Record<string, { mc: boolean }> = {
  placidus: { mc: true }, koch: { mc: true }, regiomontanus: { mc: true }, campanus: { mc: true },
  porphyry: { mc: true }, alcabitius: { mc: true }, topocentric: { mc: true }, equal: { mc: false },
};
/** How far a cusp may sit from its angle (the data is rounded to minutes; this allows for more). */
const ANGLE_TOLERANCE = 0.5;
/** The smallest house the decoder takes as real, in degrees: a narrower one is a duplicated cusp. */
const MIN_HOUSE = 0.01;

/**
 * Checks the 12 cusps go once round the zodiac in order: every house runs forward from its cusp
 * to the next, none empty, and together they make exactly one turn. Null when sound, else why not.
 */
export function cuspProblem(cusps: number[]): string | null {
  let total = 0;
  for (let i = 0; i < 12; i++) {
    const span = (((cusps[(i + 1) % 12] - cusps[i]) % 360) + 360) % 360;
    if (span < MIN_HOUSE) return `house ${i + 1} has no width (its cusp repeats the next)`;
    total += span;
  }
  if (Math.abs(total - 360) > 1e-6) return 'the house cusps are out of order (they go round the zodiac more than once)';
  return null;
}

/**
 * Checks a chart from the database. The house cusps (in order once round, none repeated, on
 * the angles where the house system puts them there) and both angles must be sound, and the
 * bodies a list, or there is no chart. A body with no sound longitude is dropped, and so is any
 * aspect whose ends aren't both drawn bodies or angles, or whose kind is not in `kinds` (when
 * given); aspects that aren't a list are all dropped, with the reason.
 */
export function validateChart(raw: unknown, kinds?: readonly string[]): ChartResult {
  if (!isObj(raw)) return { chart: null, reason: 'the chart is not an object' };
  const version = raw.chart_version;
  if (typeof version !== 'number' || !Number.isFinite(version)) return { chart: null, reason: 'the chart has no chart_version' };
  const unsupported = !SUPPORTED_VERSIONS.includes(version);
  const fail = (why: string): ChartResult => ({ chart: null, reason: unsupported ? `unsupported chart version ${version} (${why})` : why });

  const angles = Array.isArray(raw.angles) ? raw.angles.map(body) : [];
  const ascendant = angles.find((a) => a?.id === 'ascendant') ?? null;
  const midheaven = angles.find((a) => a?.id === 'midheaven') ?? null;
  if (!ascendant || !midheaven) return fail('the Ascendant or the Midheaven is missing or not a longitude');

  if (!Array.isArray(raw.houses) || raw.houses.length !== 12) return fail('the chart does not have 12 house cusps');
  const byHouse = new Map<number, number>();
  const signOf = new Map<number, string | null>();
  for (const h of raw.houses) {
    if (!isObj(h) || typeof h.house !== 'number' || !isLon(h.longitude)) return fail('a house cusp is not a longitude');
    byHouse.set(h.house, h.longitude);
    signOf.set(h.house, str(h.sign));
  }
  const cusps: number[] = [];
  const cuspSigns: (string | null)[] = [];
  for (let i = 1; i <= 12; i++) {
    const c = byHouse.get(i);
    if (c === undefined) return fail(`house ${i} is missing`);
    cusps.push(c);
    cuspSigns.push(signOf.get(i) ?? null);
  }
  const order = cuspProblem(cusps);
  if (order) return fail(order);
  // Where the chart names a house system whose cusps fall on the angles, they must.
  const system = isObj(raw.system) ? str(raw.system.house_system)?.toLowerCase() ?? null : null;
  const onAngles = system ? CUSPS_ON_ANGLES[system] : undefined;
  if (onAngles) {
    if (apart(cusps[0], ascendant.longitude) > ANGLE_TOLERANCE) return fail(`the 1st house cusp is not on the Ascendant (${system})`);
    if (onAngles.mc && apart(cusps[9], midheaven.longitude) > ANGLE_TOLERANCE) return fail(`the 10th house cusp is not on the Midheaven (${system})`);
  }
  // Bodies and aspects must be lists when they are there at all.
  if (raw.bodies !== undefined && !Array.isArray(raw.bodies)) return fail('the bodies are not a list');

  const dropped: string[] = [];
  const bodies: ChartBody[] = [];
  const seen = new Set<string>(['ascendant', 'midheaven']);
  for (const r of Array.isArray(raw.bodies) ? raw.bodies : []) {
    const b = body(r);
    const label = isObj(r) && typeof r.id === 'string' ? r.id : '(a body)';
    if (!b) { dropped.push(`${label}: no longitude`); continue; }
    if (seen.has(b.id)) { dropped.push(`${b.id}: listed twice`); continue; }
    seen.add(b.id);
    bodies.push(b);
  }

  const aspects: ChartAspect[] = [];
  if (raw.aspects !== undefined && !Array.isArray(raw.aspects)) dropped.push('the aspects are not a list: none drawn');
  for (const r of Array.isArray(raw.aspects) ? raw.aspects : []) {
    if (!isObj(r)) continue;
    const a = str(r.a), b = str(r.b), kind = str(r.aspect);
    if (!a || !b || !kind) { dropped.push('an aspect with no ends or kind'); continue; }
    if (!seen.has(a) || !seen.has(b)) { dropped.push(`${a}–${b}: an end is not on the chart`); continue; }
    if (kinds && !kinds.includes(kind)) { dropped.push(`${a}–${b}: no color for ${kind}`); continue; }
    const orb = typeof r.orb === 'number' && Number.isFinite(r.orb) && r.orb >= 0 ? r.orb : null;
    aspects.push({ a, b, aspect: kind, source: str(r.source), orb });
  }
  const birth = readBirth(raw.birth, dropped);
  return { chart: { version, bodies, ascendant, midheaven, cusps, cuspSigns, aspects, ...(birth ? { birth } : {}) }, dropped };
}

/** Whether a YYYY-MM-DD string is a real calendar date (no 30 February, no 13th month). */
export function isCalendarDate(s: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1) return false;
  const days = [31, (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mo - 1];
  return d <= days;
}

/**
 * The birth details, each part on its own: one that is missing is left out, one that is
 * malformed is left out and noted. They never make the chart itself fail, and nothing is
 * filled in. Null when no part is usable.
 */
export function readBirth(raw: unknown, dropped: string[] = []): ChartBirth | null {
  if (raw === undefined || raw === null) return null;
  if (!isObj(raw)) { dropped.push('the birth details are not an object: none shown'); return null; }
  const out: ChartBirth = {};
  if (raw.date !== undefined) {
    if (typeof raw.date === 'string' && isCalendarDate(raw.date.trim())) out.date = raw.date.trim();
    else dropped.push(`the birth date ${JSON.stringify(raw.date)} is not a calendar date: left out`);
  }
  if (raw.time !== undefined) {
    const t = typeof raw.time === 'string' ? raw.time.trim() : '';
    if (/^([01]\d|2[0-3]):[0-5]\d$/.test(t)) out.time = t;
    else dropped.push(`the birth time ${JSON.stringify(raw.time)} is not HH:MM: left out`);
  }
  if (raw.place !== undefined) {
    if (typeof raw.place === 'string' && raw.place.trim()) out.place = raw.place.trim();
    else dropped.push('the birth place is empty or not text: left out');
  }
  return out.date || out.time || out.place ? out : null;
}

/**
 * Finds the chart the theme names in a category's data. When that id is missing and exactly one
 * chart there has `type: "natal"`, that one is taken; with none or several, there is no chart.
 */
export function findChart(categoryData: unknown, source: ChartSource, kinds?: readonly string[]): ChartResult {
  const folder = isObj(categoryData) ? categoryData[source.folder] : undefined;
  if (!isObj(folder)) return { chart: null, reason: `no ${source.folder} in ${source.category}` };
  let raw = folder[source.id];
  if (raw === undefined) {
    const natal = Object.values(folder).filter((c) => isObj(c) && c.type === 'natal');
    if (natal.length !== 1) return { chart: null, reason: natal.length ? `no ${source.id}, and ${natal.length} natal charts to choose from` : `no ${source.id} and no natal chart` };
    raw = natal[0];
  }
  return validateChart(raw, kinds);
}
