// Counting the pages of a book whose text is laid out in page-sized columns. Pure.

/**
 * The page (from 0) that a point `left` px into the flow falls on, when columns are `width`
 * wide with `gap` between them. A point in a gap counts with the nearer page.
 */
export function pageOf(left: number, width: number, gap: number): number {
  return Math.max(0, Math.floor((left + gap / 2) / (width + gap)));
}
