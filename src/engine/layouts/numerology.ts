// The Numerology page, following the position's markdown page: the title and tradition, what
// it is also called, what it is found from and what it shows; then how to find it and the
// letter chart from the page's prose, what each number means in this position, Key sources and
// Notes.
import type { Layout } from './layout';

export const numerology: Layout = {
  facts: [
    ['Also called', 'also_called'],
    ['Found from', 'found_from'],
    ['Shows', 'shows'],
  ],
  sections: {
    'Reading the number': { part: 'pairs', field: 'readings', label: 'number', items: 'meanings' },
    'Key sources': { part: 'sources', field: 'key_sources' },
  },
};
