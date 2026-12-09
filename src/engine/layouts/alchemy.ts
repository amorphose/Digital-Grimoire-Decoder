// The Alchemy page, following the recipe's markdown page: the picture on the right, the
// title, tradition and short facts on the left, then each section in the recipe's own order.
import type { Layout } from './layout';

export const alchemy: Layout = {
  facts: [
    ['Also called', 'also_called'],
    ['Made from', 'made_from'],
    ['Type', 'type'],
    ['Uses', 'uses'],
  ],
  sections: {
    Correspondences: { part: 'labeled', field: 'correspondences', rows: [['Element', 'element'], ['Astrology', 'astrology'], ['Attributed to', 'attributed_to']] },
    Materials: { part: 'named', field: 'materials' },
    Operations: { part: 'named', field: 'operations' },
    'Key sources': { part: 'sources', field: 'key_sources' },
  },
};
