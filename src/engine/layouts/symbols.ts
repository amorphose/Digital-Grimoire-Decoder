// The Symbols page, following the symbol's markdown page: the picture on the right; the name,
// the traditions and the short facts (Also called, Type, Meaning) on the left; then
// Correspondences with whatever rows the page has, where it appears in the grimoire, Key
// sources, and the page's own Notes as prose. Each section shows only when the page has it.
import type { Layout } from './layout';

export const symbols: Layout = {
  facts: [
    ['Also called', 'also_called'],
    ['Type', 'type'],
    ['Meaning', 'meaning'],
  ],
  sections: {
    Correspondences: { part: 'labeled', field: 'correspondences', rows: 'all' },
    'Appears in': { part: 'named', field: 'appears_in' },
    'Key sources': { part: 'sources', field: 'key_sources' },
  },
};
