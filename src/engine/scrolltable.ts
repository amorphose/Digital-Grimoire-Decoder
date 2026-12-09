// The table a scroll index shows: the category's entries by README group, one row per page
// with its variants on a small line under its name, and the columns the theme names. Built
// from the same sections the reader lists (Grimoire.sections), so the two always agree.
// Everything from the grimoire is set as text, never as markup.
import type { Entry, IndexRow, IndexSection } from './grimoire';
import { rowsOf, variantLabel } from './grimoire';

export interface ScrollColumn {
  field: string;
  /** Gather the page's variants' values into its row (first appearance, no repeats). */
  merge?: boolean;
}

export interface TableEvents {
  pick(id: string): void;
}

/** One value as the names it holds: a list of {name} items, or plain text. */
export function names(value: unknown): string[] {
  if (typeof value === 'string') return value.trim() ? [value.trim()] : [];
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const item of value) {
    if (typeof item === 'string' && item.trim()) out.push(item.trim());
    else if (item && typeof item === 'object' && typeof (item as { name?: unknown }).name === 'string') {
      const n = (item as { name: string }).name.trim();
      if (n) out.push(n);
    }
  }
  return out;
}

/**
 * What a row shows in one column. A merged column gathers the page's own values, then each
 * variant's in README order, keeping the first of any repeat.
 */
export function cellItems(row: IndexRow, column: ScrollColumn): string[] {
  if (!column.merge || !row.variants.length) return names(row.entry[column.field]);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const n of [row.entry, ...row.variants].flatMap((e) => names(e[column.field]))) {
    const key = n.toLowerCase();
    if (!seen.has(key)) { seen.add(key); out.push(n); }
  }
  return out;
}

/** The table, ready to set on the parchment. */
export function buildTable(doc: Document, sections: IndexSection[], columns: ScrollColumn[], events: TableEvents): HTMLTableElement {
  const table = doc.createElement('table');
  table.className = 'scroll-table';
  const link = (entry: Entry, text: string, cls: string) => {
    const b = doc.createElement('button');
    b.type = 'button';
    b.className = cls;
    b.dataset.id = entry.id;
    b.textContent = text;
    b.addEventListener('click', () => events.pick(entry.id));
    return b;
  };
  for (const section of sections) {
    const body = table.createTBody();
    // A named group gets its row; the entries in no group sit under a plain gold rule; a
    // category with no README groups is one plain list.
    if (section.kind !== 'fallback') {
      const tr = body.insertRow();
      tr.className = section.name ? 'group' : 'group rule';
      const td = tr.insertCell();
      td.colSpan = columns.length;
      if (section.name) td.textContent = section.name;
      else td.appendChild(doc.createElement('span'));
    }
    for (const row of rowsOf(section)) {
      const tr = body.insertRow();
      tr.className = 'entry';
      columns.forEach((c, i) => {
        const td = tr.insertCell();
        if (i === 0) {
          td.appendChild(link(row.entry, row.entry.title, 'rite'));
          if (row.variants.length) {
            const sub = doc.createElement('div');
            sub.className = 'variants';
            row.variants.forEach((v, j) => {
              if (j) sub.appendChild(doc.createTextNode(' · '));
              sub.appendChild(link(v, variantLabel(row.entry.title, v.title), 'variant'));
            });
            td.appendChild(sub);
          }
          return;
        }
        td.textContent = cellItems(row, c).join(' · ');
      });
    }
  }
  return table;
}
