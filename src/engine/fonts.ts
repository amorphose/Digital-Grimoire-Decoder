// Font families a theme shares across its scenes and pages (theme.json `fonts`). Each file is
// registered for its characters only; the browser reads it the first time one of them is drawn,
// so registering costs nothing until a glyph is used. A family registered twice is not doubled.
import type { FontFileDef } from './types';

const registered = new Set<string>();

export function registerFonts(fonts: readonly { family: string; files: readonly FontFileDef[] }[], themeBase: string, doc: Document = document): void {
  for (const f of fonts) {
    if (!f || typeof f.family !== 'string' || !Array.isArray(f.files)) continue;
    for (const file of f.files) {
      if (!file || typeof file.url !== 'string') continue;
      const key = `${f.family}|${themeBase}${file.url}|${file.unicodeRange ?? ''}`;
      if (registered.has(key)) continue;
      registered.add(key);
      try {
        doc.fonts.add(new FontFace(f.family, `url(${themeBase}${file.url})`, file.unicodeRange ? { unicodeRange: file.unicodeRange } : {}));
      } catch (err) {
        console.warn(`[fonts] ${f.family}: ${file.url} could not be registered:`, err);
      }
    }
  }
}

/**
 * The shared families a page's symbols are looked up in first (a sign's ♌ by its title), as
 * CSS family names: every family but those for whole pages (`glyphFallback: false`, such as a
 * journal's hand), which cover every letter and would take the title's words too.
 */
export function glyphFamilies(fonts: readonly { family: string; glyphFallback?: boolean }[]): string[] {
  return [...new Set(fonts.filter((f) => f && typeof f.family === 'string' && f.glyphFallback !== false).map((f) => f.family))].map((f) => `'${f}'`);
}

/** For tests: forget what was registered. */
export function resetFontRegistry(): void { registered.clear(); }
