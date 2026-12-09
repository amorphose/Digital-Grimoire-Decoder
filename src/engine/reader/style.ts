// How a category's reader looks and lists, from its index's `look`, `list` and `perRow` and
// the theme's looks. A look is a set of CSS custom properties put on one reader's own element,
// never on the document, so another reader keeps its parchment; a link into the category
// brings its look with it (place.ts), and the way back takes it off again.
import type { LookDef, ReaderStyleDef, ThemeDef } from '../types';

export interface ReaderStyle {
  /** CSS custom properties by full name (`--ink`), none for the parchment. */
  vars: Record<string, string>;
  /** Pictures to a row in the list, or 0 for one row per entry. */
  columns: number;
  /** Whether a picture list shows its pictures whole, with no frame (`frames: false`). */
  bare?: boolean;
}

/** The parchment, listed a row per entry: what every reader wears unless its index says otherwise. */
export const PLAIN: ReaderStyle = Object.freeze({ vars: Object.freeze({}) as Record<string, string>, columns: 0 });

// A look's own names only: letters, digits and dashes, so a theme can't reach past the properties.
const NAME = /^[a-z][a-z0-9-]*$/;
const SAFE = /^[^;{}<>]*$/;

/** A look's properties, with its pictures as full addresses (a relative one would resolve against the stylesheet). */
export function lookVars(look: LookDef, themeBase: string, href: string): Record<string, string> {
  const url = (p: string) => `url("${new URL(themeBase + p, href).href}")`;
  const vars: Record<string, string> = {};
  for (const [k, v] of Object.entries(look.colors ?? {})) {
    if (NAME.test(k) && typeof v === 'string' && SAFE.test(v)) vars[`--${k}`] = v;
  }
  if (look.paper) vars['--look-paper'] = url(look.paper);
  if (look.paperSlice?.length) vars['--page-slice'] = look.paperSlice.map(Number).join(' ');
  if (look.fill) {
    vars['--page-fill'] = url(look.fill);
    vars['--page-fill-size'] = look.fillSize ? `${look.fillSize}px ${look.fillSize}px` : 'auto';
  }
  if (look.edge) vars['--page-edge'] = `${look.edge}px`;
  if (look.sheetEdge) vars['--sheet-edge'] = `${look.sheetEdge}px`;
  return vars;
}

/** The style an index asks for. A look the theme doesn't have is the parchment. */
export function styleOf(def: ReaderStyleDef | null | undefined, theme: Pick<ThemeDef, 'looks'>, themeBase: string, href: string): ReaderStyle {
  const look = def?.look ? theme.looks?.[def.look] : undefined;
  const n = Number(def?.perRow ?? 2);
  const columns = def?.list === 'pictures' ? Math.max(1, Math.min(6, Number.isFinite(n) ? Math.round(n) : 2)) : 0;
  if (!look && !columns) return PLAIN;
  const style: ReaderStyle = { vars: look ? lookVars(look, themeBase, href) : {}, columns };
  if (columns && def?.frames === false) style.bare = true;
  return style;
}

/**
 * Puts a style on an element, taking off what it wore before (`worn`, returned by the last
 * call). Returns what it wears now.
 */
export function dress(el: HTMLElement, style: ReaderStyle, worn: readonly string[]): string[] {
  for (const k of worn) el.style.removeProperty(k);
  const names = Object.keys(style.vars);
  for (const k of names) el.style.setProperty(k, style.vars[k]);
  el.classList.toggle('looked', names.length > 0);
  return names;
}

/**
 * Each category's style, from the scene's objects and a way to read an index's definition
 * (main.ts reads each index.json once). An object without an index, or whose index can't be
 * read, keeps the parchment. An index's `folders` give a folder its own style, kept by the
 * folder's path ("astrology/houses").
 */
export async function categoryStyles(
  objects: readonly { category: string; action?: { type: string; index?: string } }[],
  read: (index: string) => Promise<ReaderStyleDef | null>,
  theme: Pick<ThemeDef, 'looks'>, themeBase: string, href: string,
): Promise<Map<string, ReaderStyle>> {
  const out = new Map<string, ReaderStyle>();
  await Promise.all(objects.map(async (o) => {
    const index = o.action?.type === 'index' ? o.action.index : undefined;
    if (!index) return;
    try {
      const def = await read(index);
      const style = styleOf(def, theme, themeBase, href);
      if (style !== PLAIN) out.set(o.category, style);
      // A folder's own changes, kept by its path ("astrology/houses"), over the index's style.
      const folders = def?.folders;
      if (folders && typeof folders === 'object' && !Array.isArray(folders)) {
        for (const [folder, over] of Object.entries(folders)) {
          if (!over || typeof over !== 'object' || Array.isArray(over)) continue;
          const { folders: _nested, ...rest } = def;
          void _nested;
          out.set(`${o.category}/${folder}`, styleOf({ ...rest, ...over }, theme, themeBase, href));
        }
      }
    } catch { /* the parchment */ }
  }));
  return out;
}
