// The Spells page, following the spell's markdown page: the title and tradition, then who it
// calls on, what kind of spell it is, when and what for; then Materials, and the rest of the
// page (Equipment, Method, the Invocation and any names or characters, with their Greek or
// Coptic, Notes) section by section, as prose. Spell pages have no picture.
import type { Layout } from './layout';

export const spells: Layout = {
  facts: [
    ['Called on', 'called_on'],
    ['Type', 'type'],
    ['Timing', 'timing'],
    ['Purpose', 'purpose'],
  ],
  sections: {
    Materials: { part: 'named', field: 'materials' },
    'Key sources': { part: 'sources', field: 'key_sources' },
  },
};
