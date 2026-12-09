// The Materials page, following the material's markdown page: the picture on the right; the
// name and the short facts (Also called, From, Type, Uses) on the left; then Correspondences
// with whatever rows the page has, who it is offered to (with each line), where it is used in
// the grimoire, Key sources, and the page's own Notes as prose. Each section shows only when
// the page has it.
import type { Layout } from './layout';

export const materials: Layout = {
  facts: [
    ['Also called', 'also_called'],
    ['From', 'from'],
    ['Type', 'type'],
    ['Uses', 'uses'],
  ],
  sections: {
    Correspondences: { part: 'labeled', field: 'correspondences', rows: 'all' },
    'Offered to': { part: 'named', field: 'offered_to' },
    'Used in': { part: 'items', field: 'used_in' },
    'Key sources': { part: 'sources', field: 'key_sources' },
  },
};
