// A small TrueType reader for the tests: it fills a title's letters from the theme's own font
// file (its glyf outlines, advance widths and cmap), so the pen-path tests run on real
// letterforms with nothing derived from the font kept in the repository. No kerning or
// shaping: the app's canvas does those, and the tests only need real shapes.

interface Font { v: DataView; upm: number; longLoca: boolean; loca: number; glyf: number; hmtx: number; metrics: number; map: Map<number, number> }

function tables(v: DataView): Map<string, number> {
  const out = new Map<string, number>();
  const n = v.getUint16(4);
  for (let i = 0; i < n; i++) {
    const rec = 12 + i * 16;
    const tag = String.fromCharCode(v.getUint8(rec), v.getUint8(rec + 1), v.getUint8(rec + 2), v.getUint8(rec + 3));
    out.set(tag, v.getUint32(rec + 8));
  }
  return out;
}

function cmap(v: DataView, at: number): Map<number, number> {
  const map = new Map<number, number>();
  const n = v.getUint16(at + 2);
  for (let i = 0; i < n; i++) {
    const rec = at + 4 + i * 8;
    const sub = at + v.getUint32(rec + 4);
    if (v.getUint16(rec) !== 3 || v.getUint16(rec + 2) !== 1 || v.getUint16(sub) !== 4) continue;
    const segs = v.getUint16(sub + 6) / 2;
    const ends = sub + 14, starts = ends + segs * 2 + 2, deltas = starts + segs * 2, ranges = deltas + segs * 2;
    for (let s = 0; s < segs; s++) {
      const end = v.getUint16(ends + s * 2), start = v.getUint16(starts + s * 2);
      const delta = v.getInt16(deltas + s * 2), rangeAt = ranges + s * 2, range = v.getUint16(rangeAt);
      for (let c = start; c <= end && c !== 0xffff; c++) {
        let g = range === 0 ? (c + delta) & 0xffff : v.getUint16(rangeAt + range + (c - start) * 2);
        if (range !== 0 && g !== 0) g = (g + delta) & 0xffff;
        if (g) map.set(c, g);
      }
    }
  }
  return map;
}

export function readFont(buf: Uint8Array): Font {
  const v = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const t = tables(v);
  const head = t.get('head')!;
  return {
    v, upm: v.getUint16(head + 18), longLoca: v.getInt16(head + 50) === 1,
    loca: t.get('loca')!, glyf: t.get('glyf')!, hmtx: t.get('hmtx')!,
    metrics: v.getUint16(t.get('hhea')! + 34), map: cmap(v, t.get('cmap')!),
  };
}

type Pt = [number, number];

/** A glyph's outline as closed polylines (quadratic curves flattened), in font units, y up. */
function outline(f: Font, g: number, depth = 0): Pt[][] {
  const { v } = f;
  const off = (i: number) => f.longLoca ? v.getUint32(f.loca + i * 4) : v.getUint16(f.loca + i * 2) * 2;
  const start = off(g), end = off(g + 1);
  if (end <= start) return [];
  let p = f.glyf + start;
  const contours = v.getInt16(p);
  p += 10;
  if (contours < 0) {
    // A composite: its parts, each moved by its offset (scales are not needed by this font).
    if (depth > 4) return [];
    const out: Pt[][] = [];
    for (let more = true; more;) {
      const flags = v.getUint16(p), glyph = v.getUint16(p + 2);
      p += 4;
      let dx: number, dy: number;
      if (flags & 1) { dx = v.getInt16(p); dy = v.getInt16(p + 2); p += 4; } else { dx = v.getInt8(p); dy = v.getInt8(p + 1); p += 2; }
      if (flags & 8) p += 2; else if (flags & 0x40) p += 4; else if (flags & 0x80) p += 8;
      for (const c of outline(f, glyph, depth + 1)) out.push(c.map(([x, y]) => [x + dx, y + dy] as Pt));
      more = (flags & 0x20) !== 0;
    }
    return out;
  }
  const ends: number[] = [];
  for (let i = 0; i < contours; i++) ends.push(v.getUint16(p + i * 2));
  p += contours * 2;
  p += 2 + v.getUint16(p);
  const n = contours ? ends[contours - 1] + 1 : 0;
  const flags: number[] = [];
  while (flags.length < n) {
    const fl = v.getUint8(p++);
    flags.push(fl);
    if (fl & 8) { const r = v.getUint8(p++); for (let k = 0; k < r; k++) flags.push(fl); }
  }
  const coord = (short: number, same: number): number[] => {
    const out: number[] = [];
    let c = 0;
    for (const fl of flags) {
      if (fl & short) { const d = v.getUint8(p++); c += fl & same ? d : -d; } else if (!(fl & same)) { c += v.getInt16(p); p += 2; }
      out.push(c);
    }
    return out;
  };
  const xs = coord(2, 16), ys = coord(4, 32);
  const out: Pt[][] = [];
  let first = 0;
  for (const last of ends) {
    const pts = [];
    for (let i = first; i <= last; i++) pts.push({ x: xs[i], y: ys[i], on: (flags[i] & 1) === 1 });
    first = last + 1;
    if (!pts.length) continue;
    // Start on an on-curve point (or the middle of two off-curve ones).
    let s = pts.findIndex((q) => q.on);
    if (s < 0) { pts.unshift({ x: (pts[0].x + pts[pts.length - 1].x) / 2, y: (pts[0].y + pts[pts.length - 1].y) / 2, on: true }); s = 0; }
    const ring = [...pts.slice(s), ...pts.slice(0, s)];
    const poly: Pt[] = [[ring[0].x, ring[0].y]];
    let ctrl: { x: number; y: number } | null = null;
    const quad = (a: Pt, c: { x: number; y: number }, b: Pt) => {
      for (let k = 1; k <= 8; k++) {
        const t = k / 8, u = 1 - t;
        poly.push([u * u * a[0] + 2 * u * t * c.x + t * t * b[0], u * u * a[1] + 2 * u * t * c.y + t * t * b[1]]);
      }
    };
    for (let i = 1; i <= ring.length; i++) {
      const q = ring[i % ring.length];
      const prev = poly[poly.length - 1];
      if (q.on) {
        if (ctrl) quad(prev, ctrl, [q.x, q.y]); else poly.push([q.x, q.y]);
        ctrl = null;
      } else if (ctrl) {
        const mid: Pt = [(ctrl.x + q.x) / 2, (ctrl.y + q.y) / 2];
        quad(prev, ctrl, mid);
        ctrl = q;
      } else ctrl = q;
    }
    out.push(poly);
  }
  return out;
}

const advance = (f: Font, g: number) => f.v.getUint16(f.hmtx + Math.min(g, f.metrics - 1) * 4);

/** The polylines of a line of text at `size` px, in pixels, y down, baseline at y 0. */
function shapes(f: Font, text: string, size: number): Pt[][] {
  const k = size / f.upm;
  const out: Pt[][] = [];
  let pen = 0;
  for (const ch of text) {
    const g = f.map.get(ch.codePointAt(0)!) ?? 0;
    for (const c of outline(f, g)) out.push(c.map(([x, y]) => [(pen + x) * k, -y * k] as Pt));
    pen += advance(f, g);
  }
  return out;
}

/** Fills polylines (non-zero winding) at pixel centres into a w × h mask shifted by (ox, oy). */
function fill(polys: Pt[][], w: number, h: number, ox: number, oy: number): Uint8Array {
  const ink = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const sy = y + 0.5 - oy;
    const hits: { x: number; d: number }[] = [];
    for (const poly of polys) {
      for (let i = 0; i < poly.length; i++) {
        const [ax, ay] = poly[i], [bx, by] = poly[(i + 1) % poly.length];
        if ((ay <= sy) === (by <= sy)) continue;
        hits.push({ x: ax + ((sy - ay) / (by - ay)) * (bx - ax) + ox, d: by > ay ? 1 : -1 });
      }
    }
    hits.sort((a, b) => a.x - b.x);
    let wind = 0;
    for (let i = 0; i < hits.length - 1; i++) {
      wind += hits[i].d;
      if (!wind) continue;
      for (let x = Math.max(0, Math.ceil(hits[i].x - 0.5)); x < Math.min(w, hits[i + 1].x - 0.5); x++) ink[y * w + x] = 1;
    }
  }
  return ink;
}

function bounds(polys: Pt[][]): { x0: number; y0: number; x1: number; y1: number } {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of polys) for (const [x, y] of p) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  return { x0, y0, x1, y1 };
}

/**
 * A title's ink mask as the app sizes it: scaled until its ink touches the box's width or
 * height (`scale` as fitScale gives it, times the resolution), with `pad` pixels round it.
 */
export function titleMask(f: Font, text: string, fit: (ink: { w: number; h: number }) => number, pad = 8): { ink: Uint8Array; w: number; h: number; inkW: number; inkH: number } {
  const probe = bounds(shapes(f, text, 200));
  const k = fit({ w: probe.x1 - probe.x0, h: probe.y1 - probe.y0 });
  const polys = shapes(f, text, 200 * k);
  const b = bounds(polys);
  const w = Math.ceil(b.x1 - b.x0) + pad * 2, h = Math.ceil(b.y1 - b.y0) + pad * 2;
  return { ink: fill(polys, w, h, pad - b.x0, pad - b.y0), w, h, inkW: b.x1 - b.x0, inkH: b.y1 - b.y0 };
}

/**
 * The characters a WOFF2 font draws: its tables unpacked (one Brotli stream) and its cmap
 * read as fontChars reads a TrueType file's, wrapped in a one-table file of its own.
 */
export function woff2Chars(buf: Buffer, read: (b: ArrayBuffer) => Set<number>, unbrotli: (b: Buffer) => Buffer): Set<number> {
  if (buf.toString('latin1', 0, 4) !== 'wOF2') throw new Error('not a WOFF2 file');
  const n = buf.readUInt16BE(12);
  let p = 48;
  const base128 = () => { let v = 0; for (let k = 0; k < 5; k++) { const b = buf[p++]; v = v * 128 + (b & 0x7f); if (!(b & 0x80)) return v; } throw new Error('bad UIntBase128'); };
  let at = 0, cmap: [number, number] | null = null;
  for (let i = 0; i < n; i++) {
    const flags = buf[p++];
    const known = flags & 0x3f;
    let tag = '';
    if (known === 0x3f) { tag = buf.toString('latin1', p, p + 4); p += 4; }
    const version = flags >> 6;
    const isGlyf = known === 10 || known === 11 || tag === 'glyf' || tag === 'loca';
    const orig = base128();
    const length = (isGlyf ? version !== 3 : version !== 0) ? base128() : orig;
    if (known === 0 || tag === 'cmap') cmap = [at, length];
    at += length;
  }
  if (!cmap) return new Set();
  const data = unbrotli(buf.subarray(p, buf.readUInt32BE(20) + p));
  const table = data.subarray(cmap[0], cmap[0] + cmap[1]);
  const sfnt = Buffer.alloc(28 + table.length);
  sfnt.writeUInt32BE(0x00010000, 0);
  sfnt.writeUInt16BE(1, 4);
  sfnt.write('cmap', 12, 'latin1');
  sfnt.writeUInt32BE(28, 20);
  sfnt.writeUInt32BE(table.length, 24);
  table.copy(sfnt, 28);
  return read(sfnt.buffer.slice(sfnt.byteOffset, sfnt.byteOffset + sfnt.byteLength));
}
