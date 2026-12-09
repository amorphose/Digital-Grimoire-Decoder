// Where a link points. The compiler writes links between pages in two ways: a field item's
// `ref` ("materials/barley") and a prose link's address ("grimoire:alchemy/kykeon", maybe with
// "#section"). Links within a page stay "#anchor"; anything else is a web address, which the
// reader shows as text and never opens.

export type LinkTarget =
  | { kind: 'entry'; id: string; anchor?: string }
  | { kind: 'anchor'; anchor: string }
  | { kind: 'web'; url: string }
  | { kind: 'none' };

const ID = /^[a-z0-9][a-z0-9._-]*(?:\/[a-z0-9][a-z0-9._-]*)+$/i;

/** A field item's ref, checked, or none. */
export function refTarget(ref: unknown): LinkTarget {
  return typeof ref === 'string' && ID.test(ref) ? { kind: 'entry', id: ref } : { kind: 'none' };
}

/** A prose link's address. */
export function hrefTarget(href: unknown): LinkTarget {
  if (typeof href !== 'string') return { kind: 'none' };
  const h = href.trim();
  if (h.startsWith('grimoire:')) {
    const [id, anchor] = h.slice('grimoire:'.length).split('#', 2);
    if (!ID.test(id)) return { kind: 'none' };
    return anchor ? { kind: 'entry', id, anchor } : { kind: 'entry', id };
  }
  if (h.startsWith('#')) return h.length > 1 ? { kind: 'anchor', anchor: h.slice(1) } : { kind: 'none' };
  if (/^https?:\/\/[^\s]+$/i.test(h)) return { kind: 'web', url: h };
  return { kind: 'none' };
}

/** The category an entry id belongs to: its first part. */
export function categoryOf(id: string): string {
  return id.split('/', 1)[0];
}
