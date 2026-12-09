// The Astrology pages, one layout for each of its folders, each following its markdown page:
// the picture on the right; the title with its symbol, the original name and its meaning, the
// one-line summary and the short facts on the left; then the page's sections in its own order.
// Sections a layout doesn't name (Lore, Notes) come from the page's prose.
import type { Layout } from './layout';

const header = { incipit: 'subtitle', summary: 'summary', glyph: 'glyph' };
// Signs and houses set their pictures at 30% of the page, as their markdown pages do.
const narrow = 0.3;

/** A sign: its facts, then Correspondences, Decans as a table, Stars as one line, Key sources. */
export const signs: Layout = {
  header: { ...header, picture: narrow },
  facts: [
    ["Sun's dates", 'sun_dates'],
    ['Modality', 'modality'],
    ['Polarity', 'polarity'],
    ['Ruler', 'ruler'],
    ['Modern ruler', 'modern_ruler'],
    ['Detriment', 'detriment'],
    ['Keywords', 'keywords'],
  ],
  sections: {
    Correspondences: { part: 'labeled', field: 'correspondences', rows: 'all' },
    Decans: {
      part: 'table',
      field: 'decans',
      columns: [
        { heading: '', key: 'position' },
        { heading: 'Degrees', key: 'start_degree', to: 'end_degree', unit: '°' },
        { heading: 'Ruler', key: 'ruler' },
        { heading: 'Modern ruler', key: 'modern_ruler' },
        { heading: 'Tarot', key: 'tarot' },
      ],
    },
    Stars: { part: 'glossed', field: 'stars' },
    'Key sources': { part: 'sources', field: 'key_sources' },
  },
};

/** A planet: its names, cycle, nature and dignities, then Correspondences and Key sources. */
export const planets: Layout = {
  header,
  facts: [
    ['Also called', 'also_called'],
    ['Cycle', 'cycle'],
    ['Nature', 'nature'],
    ['Sect', 'sect'],
    ['Joy', 'joy'],
    ['Rules', 'rules'],
    ['Exaltation', 'exaltation'],
    ['Detriment', 'detriment'],
    ['Fall', 'fall'],
    ['Keywords', 'keywords'],
  ],
  sections: {
    Correspondences: { part: 'labeled', field: 'correspondences', rows: 'all' },
    'Key sources': { part: 'sources', field: 'key_sources' },
  },
};

/** A house: its other names, angularity, joy and natural sign, then Key sources. */
export const houses: Layout = {
  header: { incipit: 'subtitle', summary: 'summary', picture: narrow },
  facts: [
    ['Also called', 'also_called'],
    ['Angularity', 'angularity'],
    ['Joy', 'joy'],
    ['Natural sign', 'natural_sign'],
    ['Keywords', 'keywords'],
  ],
  sections: {
    'Key sources': { part: 'sources', field: 'key_sources' },
  },
};

/** A fixed star: its names, place, brightness and nature, then Correspondences and Key sources. */
export const fixedStars: Layout = {
  header,
  facts: [
    ['Also called', 'also_called'],
    ['Constellation', 'constellation'],
    ['Position', 'position'],
    ['Brightness', 'brightness'],
    ['Nature', 'nature'],
    ['Keywords', 'keywords'],
  ],
  sections: {
    Correspondences: { part: 'labeled', field: 'correspondences', rows: 'all' },
    'Key sources': { part: 'sources', field: 'key_sources' },
  },
};

/**
 * An observation: the bodies seen, then each viewing as a row of a table (its date written
 * out), then the photos, side by side with their captions. Its picture is set at 30%.
 */
export const observations: Layout = {
  header: { summary: 'summary', picture: narrow },
  facts: [['Bodies', 'bodies']],
  sections: {
    Viewings: {
      part: 'table',
      field: 'viewings',
      columns: [
        { heading: 'Date', key: 'date', format: 'date' },
        { heading: 'Time', key: 'time' },
        { heading: 'In the sky', key: 'in_the_sky' },
        { heading: 'Seen from', key: 'seen_from' },
      ],
    },
    Gallery: { part: 'gallery', field: 'gallery' },
  },
};
