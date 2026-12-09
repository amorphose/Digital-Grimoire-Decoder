// The Tarot page, following the card's markdown page: the picture on the right with its
// caption; the title, tradition and the card's facts on the left (its number, its Golden Dawn
// title, its meanings upright and reversed); then its Correspondences, Key sources and Notes.
import type { Layout } from './layout';

export const tarot: Layout = {
  facts: [
    ['Number', 'number'],
    ['Title', 'golden_dawn_title'],
    ['Upright', 'upright'],
    ['Reversed', 'reversed'],
    ['Also called', 'also_called'],
  ],
  sections: {
    Correspondences: { part: 'labeled', field: 'correspondences', rows: [['Astrology', 'astrology'], ['Element', 'element'], ['Symbols', 'symbols']] },
    'Key sources': { part: 'sources', field: 'key_sources' },
  },
};
