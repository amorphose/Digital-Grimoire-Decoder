// The little markdown that lives inside the grimoire's text: *italics*, **bold**, [links](...)
// and <sup> markers, plus the &lt; &gt; escapes the compiler keeps. Anything else, including
// anything that looks like HTML, stays exactly as written. Parsing gives plain data; render()
// builds it from text nodes only, so nothing in a .grim can ever become markup or code.

export type Inline =
  | { t: 'text'; v: string }
  | { t: 'em' | 'strong' | 'sup'; c: Inline[] }
  | { t: 'link'; href: string; c: Inline[] };

const ENTITIES: Record<string, string> = { '&lt;': '<', '&gt;': '>', '&amp;': '&', '&quot;': '"', '&#39;': "'", '&nbsp;': ' ' };
const ESCAPABLE = new Set('\\`*_{}[]()#+-.!<>|~'.split(''));
const MAX_DEPTH = 12;

/**
 * Parses one piece of text. Never throws; anything it can't make sense of stays as text.
 * The work is bounded: a mark that can't close is never retried from the same place, and if a
 * text still takes too many steps (say, thousands of unclosed brackets in a damaged
 * transcription), the whole text is shown as written instead.
 */
export function parseInline(src: unknown): Inline[] {
  if (typeof src !== 'string' || !src) return [];
  try {
    return merge(new Parser(src).run(null, 0).nodes);
  } catch (err) {
    if (err instanceof TooMuchWork) return [{ t: 'text', v: decode(src) }];
    throw err;
  }
}

class TooMuchWork extends Error {}

interface Run { nodes: Inline[]; end: number; closed: boolean }

/** The escapes and entities alone, for text shown as written. */
function decode(s: string): string {
  return s.replace(/\\([\\`*_{}\[\]()#+\-.!<>|~])/g, '$1').replace(/&(?:lt|gt|amp|quot|#39|nbsp);/g, (m) => ENTITIES[m]);
}

/** The text with its formatting dropped, e.g. for an image's alt text or a tooltip. */
export function plainText(src: unknown): string {
  const flat = (nodes: Inline[]): string => nodes.map((n) => (n.t === 'text' ? n.v : flat(n.c))).join('');
  return flat(parseInline(src));
}

class Parser {
  private steps = 0;
  private readonly budget: number;
  /** What reading to each closing mark from each place gave, so no stretch is read twice. */
  private tried = new Map<string, Run | null>();

  constructor(private s: string) {
    this.budget = 20_000 + s.length * 40;
  }

  /** Tries to read up to `stop` from `at`: null when it can't close. Each place is tried once. */
  private attempt(stop: string, at: number, depth: number): Run | null {
    if (this.s.indexOf(stop, at) < 0) return null; // the closing mark appears nowhere after
    const key = `${stop}@${at}@${depth}`;
    if (this.tried.has(key)) return this.tried.get(key)!;
    const inner = this.run(stop, at, depth);
    const result = inner.closed ? inner : null;
    this.tried.set(key, result);
    return result;
  }

  /**
   * Reads from `at` until `stop` (or the end). closed is false when the end came first, so the
   * caller can treat its opening mark as plain text.
   */
  run(stop: string | null, at: number, depth = 0): Run {
    const s = this.s;
    const out: Inline[] = [];
    let i = at;
    const text = (v: string) => out.push({ t: 'text', v });
    while (i < s.length) {
      if (++this.steps > this.budget) throw new TooMuchWork();
      if (stop && s.startsWith(stop, i) && !(stop === '*' && s.startsWith('**', i) && this.closes('**', i + 2))) {
        return { nodes: out, end: i + stop.length, closed: true };
      }
      const ch = s[i];
      if (ch === '\\' && i + 1 < s.length && ESCAPABLE.has(s[i + 1])) { text(s[i + 1]); i += 2; continue; }
      if (ch === '&') {
        const m = /^&(?:lt|gt|amp|quot|#39|nbsp);/.exec(s.slice(i, i + 6));
        if (m) { text(ENTITIES[m[0]]); i += m[0].length; continue; }
      }
      if (depth < MAX_DEPTH) {
        if (s.startsWith('**', i)) {
          const inner = this.attempt('**', i + 2, depth + 1);
          if (inner && inner.nodes.length) { out.push({ t: 'strong', c: inner.nodes }); i = inner.end; continue; }
        } else if (ch === '*' && s[i + 1] !== ' ') {
          const inner = this.attempt('*', i + 1, depth + 1);
          if (inner && inner.nodes.length) { out.push({ t: 'em', c: inner.nodes }); i = inner.end; continue; }
        } else if (s.startsWith('<sup>', i)) {
          const inner = this.attempt('</sup>', i + 5, depth + 1);
          if (inner) { out.push({ t: 'sup', c: inner.nodes }); i = inner.end; continue; }
        } else if (ch === '[' && s.indexOf('](', i + 1) >= 0) {
          const label = this.attempt(']', i + 1, depth + 1);
          if (label && s[label.end] === '(') {
            const close = s.indexOf(')', label.end + 1);
            const href = close < 0 ? '' : s.slice(label.end + 1, close).trim();
            if (href && !/\s/.test(href)) { out.push({ t: 'link', href, c: label.nodes }); i = close + 1; continue; }
          }
        }
      }
      text(ch);
      i += 1;
    }
    return { nodes: out, end: i, closed: stop === null };
  }

  /** Whether `mark` appears again from `at` on, so a ** inside italics can open bold. */
  private closes(mark: string, at: number): boolean {
    return this.s.indexOf(mark, at) >= 0;
  }
}

/** Joins neighboring text runs, so the result is small and easy to compare. */
function merge(nodes: Inline[]): Inline[] {
  const out: Inline[] = [];
  for (const n of nodes) {
    const last = out.at(-1);
    if (n.t === 'text' && last?.t === 'text') last.v += n.v;
    else out.push(n.t === 'text' ? { ...n } : { ...n, c: merge(n.c) });
  }
  return out;
}
