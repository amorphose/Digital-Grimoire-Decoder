// The page a sign or a house of the wheel opens, from the theme's `chart.pages`: a sign's page
// is the one in its folder titled with the sign's name; a house's, the one whose number field
// is the house's number. Pure, so it is the same in the app and the tests.
import type { ChartDef } from '../types';
import type { ChartHit } from './view';

/** A page that can be opened: its id, its title and its fields. */
export interface WheelEntry { id: string; title?: unknown; [field: string]: unknown }

export function wheelPage(
  hit: ChartHit,
  def: Pick<ChartDef, 'pages' | 'signs' | 'source'>,
  entries: (folder: string) => readonly WheelEntry[],
): string | null {
  if (!hit || hit.kind === 'body') return null;
  const key = (s: unknown) => (typeof s === 'string' ? s.trim().toLowerCase() : '');
  const folder = (name: string) => `${def.source.category}/${name}`;
  if (hit.kind === 'sign') {
    const p = def.pages?.signs;
    const name = key(def.signs[hit.index]?.name);
    if (!p || !name) return null;
    return entries(folder(p.folder)).find((e) => key(e.title) === name)?.id ?? null;
  }
  const p = def.pages?.houses;
  if (!p || !p.field) return null;
  const n = hit.index + 1;
  return entries(folder(p.folder)).find((e) => e[p.field] === n || (typeof e[p.field] === 'string' && Number(e[p.field]) === n))?.id ?? null;
}
