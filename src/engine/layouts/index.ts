// The page layouts, by category, or by a folder inside one ("divination/tarot"). A page takes
// the layout of the longest id prefix that has one, matched at whole "/" parts only, so
// "divination/tarot/chariot" takes Tarot's and a later "divination/tarotx" never would. A link
// to a page with no layout stays plain text until its layout is added here.
import type { Layout } from './layout';
import { alchemy } from './alchemy';
import { entities } from './entities';
import { materials } from './materials';
import { rituals } from './rituals';
import { spells } from './spells';
import { symbols } from './symbols';
import { texts } from './texts';
import { tarot } from './tarot';
import { numerology } from './numerology';
import { signs, planets, houses, fixedStars, observations } from './astrology';

export const layouts: Record<string, Layout> = {
  alchemy,
  entities,
  materials,
  rituals,
  spells,
  symbols,
  texts,
  'divination/tarot': tarot,
  'divination/numerology': numerology,
  'astrology/signs': signs,
  'astrology/planets': planets,
  'astrology/houses': houses,
  'astrology/fixed-stars': fixedStars,
  'astrology/observations': observations,
};

/** The layout for an id: the longest prefix of it, in whole parts, that has one; or none. */
export function layoutOf(id: string, table: Record<string, Layout> = layouts): Layout | null {
  const parts = id.split('/');
  for (let n = parts.length; n > 0; n--) {
    const key = parts.slice(0, n).join('/');
    if (Object.prototype.hasOwnProperty.call(table, key)) return table[key];
  }
  return null;
}

export type { Layout } from './layout';
