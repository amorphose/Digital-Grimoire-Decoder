// Fitting a title to a book's blank panel. Pure apart from the measuring, which is passed in,
// so the rules can be tested without a canvas.
//
// A title takes the largest size that fits on one line. Below the smallest size it breaks onto
// two lines at the space nearest the middle and is fitted again. A title that still can't fit
// at the smallest size is cut with an ellipsis; the full title shows on hover.

export interface TitleFit {
  size: number;
  lines: string[];
  cut: boolean;
}

export interface FitBox {
  /** Room along the line: the spine's length for a title running down it. */
  length: number;
  /** Room across the line: the spine's width. */
  breadth: number;
}

/** Width of `text` set at `size`. */
export type Measure = (text: string, size: number) => number;

/** Line height as a share of the size, and the cap height that must fit the breadth. */
const LINE = 1.12;
const BODY = 0.78;

export function fitTitle(title: string, box: FitBox, measure: Measure, minSize: number, maxSize: number): TitleFit {
  const text = title.trim().replace(/\s+/g, ' ');
  const oneLineMax = Math.min(maxSize, box.breadth / BODY);
  const largest = (lines: string[], cap: number) => {
    let size = cap;
    while (size > minSize && lines.some((l) => measure(l, size) > box.length)) size = Math.max(minSize, size * 0.94);
    return size;
  };

  if (oneLineMax >= minSize) {
    const size = largest([text], oneLineMax);
    if (measure(text, size) <= box.length) return { size, lines: [text], cut: false };
  }

  // Two lines, broken at the space nearest the middle.
  const twoLineMax = Math.min(maxSize, box.breadth / (BODY + LINE));
  const spaces = [...text.matchAll(/ /g)].map((m) => m.index!);
  if (spaces.length && twoLineMax >= minSize) {
    const at = spaces.reduce((best, i) => (Math.abs(i - text.length / 2) < Math.abs(best - text.length / 2) ? i : best));
    const lines = [text.slice(0, at), text.slice(at + 1)];
    const size = largest(lines, twoLineMax);
    if (lines.every((l) => measure(l, size) <= box.length)) return { size, lines, cut: false };
  }

  // One line at the smallest size, cut to fit.
  const size = Math.max(minSize, Math.min(oneLineMax, minSize));
  let cut = text;
  while (cut.length > 1 && measure(cut + '…', size) > box.length) cut = cut.slice(0, -1);
  return { size, lines: [cut.trimEnd() + '…'], cut: true };
}
