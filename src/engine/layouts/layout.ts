// What a category's page layout says. The frame and the parts are shared; a layout only names
// which part draws each of its category's fields. Sections it doesn't name come from the
// entry's prose and are drawn by the shared block parts, so a layout never has to list them.

export type SectionPart =
  /**
   * Label and value rows from one object field, e.g. Correspondences: the rows named, or
   * (`'all'`) every row the field has, in its own order, each labelled from its key. A
   * `footnote` field's text follows the rows in small type.
   */
  | { part: 'labeled'; field: string; rows: [label: string, key: string][] | 'all'; footnote?: string }
  /** Name and description rows, e.g. Materials. */
  | { part: 'named'; field: string }
  /** A · list of items. */
  | { part: 'items'; field: string }
  /** One item a line, e.g. Sacred places. */
  | { part: 'list'; field: string }
  /**
   * Epithets: each one's words, its original beneath in the reading face, its source beside
   * it and its note under it (objects with `epithet`, `original`, `source` and `note`).
   */
  | { part: 'epithets'; field: string }
  /** Key sources, one a line. */
  | { part: 'sources'; field: string }
  /**
   * Label and citation rows from one object field, e.g. a text's Sources. A row labelled
   * "*" is the original text, named from the entry's language ("Greek text").
   */
  | { part: 'citations'; field: string; rows: [label: string, key: string][] }
  /**
   * A two-column table from a list field: each item's `label` on the left and its `items` on
   * the right, e.g. a numerology page's readings (the number, then what it means).
   */
  | { part: 'pairs'; field: string; label: string; items: string }
  /**
   * A table from a list of objects, one row each, as the markdown page draws it, e.g. a
   * sign's Decans: a column per entry of `columns`, the first one bold as the row's label.
   */
  | { part: 'table'; field: string; columns: TableColumn[] }
  /**
   * A · list of names, each with its meaning in quotes and its description after a comma,
   * e.g. a sign's Stars: "Regulus, “the little king”, the Lion's heart".
   */
  | { part: 'glossed'; field: string }
  /**
   * Photos side by side, wrapping onto new lines, each with its caption beneath (objects with
   * `src`, `alt` and `caption`), e.g. an observation's Gallery. A click shows a photo large.
   */
  | { part: 'gallery'; field: string };

/** One column of a `table` part. */
export interface TableColumn {
  /** Its heading; empty for the label column. */
  heading: string;
  /** The field shown: text, a number, a name with a page, or a list of them. */
  key: string;
  /** A second number field: the cell reads as a range, "key–to". */
  to?: string;
  /** Written after each number, e.g. "°". */
  unit?: string;
  /** `date`: a date written as yyyy-mm-dd shows as the page writes it ("October 6, 2026"). */
  format?: 'date';
}

export interface Layout {
  /** The header's short facts, as [label, field], in order. */
  facts: [label: string, field: string][];
  /** The field-backed sections, by their heading on the markdown page. */
  sections: Record<string, SectionPart>;
  /**
   * Header lines under the title: the opening words in the original with their meaning
   * (a `{original, meanings}` field), and the one-line summary. `glyph` names a field whose
   * symbol is written after the title, in the glyph font (a sign's ♌). `picture` is the
   * header picture's width, a share of the page's (0.3 for 30%), where the markdown page sets
   * one narrower than the usual 40%.
   */
  header?: { incipit?: string; summary?: string; glyph?: string; picture?: number };
  /** Fill the Contents section with links to the page's own parts. */
  contents?: boolean;
}

/** A plain layout for categories that have none: header picture and title, then the sections. */
export const plain: Layout = { facts: [], sections: { 'Key sources': { part: 'sources', field: 'key_sources' } } };
