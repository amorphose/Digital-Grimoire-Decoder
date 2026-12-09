// The Entities page, following the entity's markdown page: the picture on the right; the
// name, the original name with its meaning, the summary, the traditions and the short facts on
// the left; then each section in the page's own order. Correspondences shows whatever rows the
// page has, with the line on what ✦ marks under them; Notes is the page's own prose.
import type { Layout } from './layout';

export const entities: Layout = {
  header: { incipit: 'subtitle', summary: 'summary' },
  facts: [
    ['Also called', 'also_called'],
    ['Domains', 'domains'],
    ['Family', 'family'],
  ],
  sections: {
    Epithets: { part: 'epithets', field: 'epithets' },
    Correspondences: { part: 'labeled', field: 'correspondences', rows: 'all', footnote: 'correspondences_footnote' },
    'Sacred places': { part: 'list', field: 'sacred_places' },
    'Related figures': { part: 'named', field: 'related_figures' },
    'Invoked in': { part: 'items', field: 'invoked_in' },
    'Referenced in': { part: 'items', field: 'referenced_in' },
    'Key sources': { part: 'sources', field: 'key_sources' },
  },
};
