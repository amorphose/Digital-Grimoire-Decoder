// The Texts page, following the text's markdown page: the picture on the right; the title,
// the opening words in the original with their meaning, the summary, the tradition and the
// short facts on the left; then the contents, the text part by part with its original under
// each part (or beside it, line for line, for a short poem), the notes and the sources.
import type { Layout } from './layout';

export const texts: Layout = {
  header: { incipit: 'subtitle', summary: 'summary' },
  contents: true,
  facts: [
    ['Also called', 'also_called'],
    ['Date', 'date'],
    ['Language', 'language'],
    ['Genre', 'genre'],
    ['Part of', 'part_of'],
    ['Themes', 'themes'],
  ],
  sections: {
    Sources: {
      part: 'citations',
      field: 'sources',
      rows: [
        ['Translation', 'translation'],
        ['*', 'original_text'],
        ['Fragments', 'fragments'],
        ['First published', 'first_published'],
        ['Other translations', 'other_translations'],
        ['Related', 'related'],
      ],
    },
  },
};
