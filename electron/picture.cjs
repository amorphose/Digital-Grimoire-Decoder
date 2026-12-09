// Reads a picture's size from its first bytes, without decoding it: a small file can still
// unpack to an enormous bitmap, so the .grim reader refuses pictures past a size. PNG, JPEG,
// WebP and GIF are read; anything else, or a header that doesn't hold together, gives null.

const u16be = (b, i) => b.readUInt16BE(i);
const u16le = (b, i) => b.readUInt16LE(i);
const u32be = (b, i) => b.readUInt32BE(i);
const has = (b, i, n) => i >= 0 && i + n <= b.length;
const sized = (width, height) => (width > 0 && height > 0 ? { width, height } : null);

function png(b) {
  // Signature, then the IHDR chunk first: its width and height. An animated PNG's frames must
  // fit inside these, and the browser refuses one whose frames don't.
  if (!has(b, 0, 24) || b[0] !== 0x89 || b.toString('latin1', 1, 4) !== 'PNG' || b.toString('latin1', 12, 16) !== 'IHDR') return null;
  return sized(u32be(b, 16), u32be(b, 20));
}

// Start-of-frame markers, which hold the size: C0-CF except C4 (tables), C8 (reserved), CC (arithmetic tables).
const SOF = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);
function jpeg(b) {
  if (!has(b, 0, 4) || b[0] !== 0xff || b[1] !== 0xd8) return null;
  let i = 2;
  while (has(b, i, 2)) {
    if (b[i] !== 0xff) return null;
    let marker = b[i + 1];
    while (marker === 0xff && has(b, i + 1, 2)) { i += 1; marker = b[i + 1]; } // fill bytes
    i += 2;
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue; // no length
    if (marker === 0xd9 || marker === 0xda) return null; // end, or image data before any size
    if (!has(b, i, 2)) return null;
    const length = u16be(b, i);
    if (length < 2 || !has(b, i, length)) return null;
    if (SOF.has(marker)) return length >= 7 ? sized(u16be(b, i + 5), u16be(b, i + 3)) : null;
    i += length;
  }
  return null;
}

function webp(b) {
  if (!has(b, 0, 30) || b.toString('latin1', 0, 4) !== 'RIFF' || b.toString('latin1', 8, 12) !== 'WEBP') return null;
  const chunk = b.toString('latin1', 12, 16);
  if (chunk === 'VP8 ') {
    if (b[23] !== 0x9d || b[24] !== 0x01 || b[25] !== 0x2a) return null;
    return sized(u16le(b, 26) & 0x3fff, u16le(b, 28) & 0x3fff);
  }
  if (chunk === 'VP8L') {
    if (b[20] !== 0x2f) return null;
    const bits = b.readUInt32LE(21);
    return sized((bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1);
  }
  if (chunk === 'VP8X') {
    // The canvas: an animated WebP's frames are drawn inside it.
    return sized(b.readUIntLE(24, 3) + 1, b.readUIntLE(27, 3) + 1);
  }
  return null;
}

function gif(b) {
  // The logical screen, and every frame: a frame may claim to be larger than the screen, so the
  // largest of them all is the size. The whole file is walked, so a broken one gives null.
  const sig = has(b, 0, 13) ? b.toString('latin1', 0, 6) : '';
  if (sig !== 'GIF87a' && sig !== 'GIF89a') return null;
  let width = u16le(b, 6);
  let height = u16le(b, 8);
  let i = 13;
  if (b[10] & 0x80) i += 3 * (2 << (b[10] & 7)); // global colour table
  const skipBlocks = () => {
    while (has(b, i, 1)) {
      const n = b[i];
      i += 1 + n;
      if (n === 0) return true;
    }
    return false;
  };
  while (has(b, i, 1)) {
    const kind = b[i];
    if (kind === 0x3b) return sized(width, height); // trailer
    if (kind === 0x21) { // extension: label, then data blocks
      i += 2;
      if (!skipBlocks()) return null;
    } else if (kind === 0x2c) { // a frame
      if (!has(b, i, 10)) return null;
      width = Math.max(width, u16le(b, i + 1) + u16le(b, i + 5));
      height = Math.max(height, u16le(b, i + 3) + u16le(b, i + 7));
      const packed = b[i + 9];
      i += 10;
      if (packed & 0x80) i += 3 * (2 << (packed & 7)); // local colour table
      i += 1; // LZW code size
      if (!skipBlocks()) return null;
    } else return null;
  }
  return null; // no trailer: cut short
}

const READERS = { 'image/png': png, 'image/jpeg': jpeg, 'image/webp': webp, 'image/gif': gif };

/** A raster picture's size in pixels, or null when it can't be read. SVG is not measured. */
function pictureSize(type, data) {
  const read = READERS[type];
  if (!read) return null;
  try { return read(data); } catch { return null; }
}

module.exports = { pictureSize };
