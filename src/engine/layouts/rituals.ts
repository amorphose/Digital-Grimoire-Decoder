// The Rituals page, following the rite's markdown page: the title and tradition, then who it
// is offered to, what kind of rite it is, when and what for; then Materials, and the rest of
// the page (Equipment, Preparation, Method, the Hymn with its Greek, Notes) section by section.
// Ritual pages have no picture.
import type { Layout } from './layout';

export const rituals: Layout = {
  facts: [
    ['Offered to', 'offered_to'],
    ['Type', 'type'],
    ['Timing', 'timing'],
    ['Purpose', 'purpose'],
  ],
  sections: {
    Materials: { part: 'named', field: 'materials' },
    'Key sources': { part: 'sources', field: 'key_sources' },
  },
};
