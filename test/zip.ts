// Writes small ZIP files for the tests: stored (uncompressed) or deflated, with names, contents
// and records chosen freely, including names and records a real tool would refuse to write.
import { crc32, deflateRawSync } from 'node:zlib';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** How one entry is written: deflated, a Unix file type (e.g. 0o120777 for a link), or false records. */
export interface EntryOptions {
  deflate?: boolean;
  unixMode?: number;
  crc?: number; // the CRC-32 to record instead of the true one
  size?: number; // the unpacked size to record instead of the true one
}

export function makeZip(files: [string, string | Buffer, EntryOptions?][]): Buffer {
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [name, content, opts = {}] of files) {
    const data = Buffer.isBuffer(content) ? content : Buffer.from(content);
    const stored = opts.deflate ? deflateRawSync(data) : data;
    const method = opts.deflate ? 8 : 0;
    const nameBuf = Buffer.from(name);
    const crc = opts.crc ?? crc32(data);
    const size = opts.size ?? data.length;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // names are UTF-8
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(stored.length, 18);
    local.writeUInt32LE(size, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    parts.push(local, nameBuf, stored);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(opts.unixMode === undefined ? 20 : (3 << 8) | 20, 4); // made by Unix when it has a mode
    entry.writeUInt16LE(20, 6);
    entry.writeUInt16LE(0x0800, 8);
    entry.writeUInt16LE(method, 10);
    entry.writeUInt32LE(crc, 16);
    entry.writeUInt32LE(stored.length, 20);
    entry.writeUInt32LE(size, 24);
    entry.writeUInt16LE(nameBuf.length, 28);
    if (opts.unixMode !== undefined) entry.writeUInt32LE((opts.unixMode << 16) >>> 0, 38);
    entry.writeUInt32LE(offset, 42);
    central.push(entry, nameBuf);
    offset += 30 + nameBuf.length + stored.length;
  }
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, dir, end]);
}

const dir = mkdtempSync(join(tmpdir(), 'grim-test-'));
let n = 0;

/** Writes a ZIP to a temporary file and returns its path. */
export function zipFile(files: [string, string | Buffer, EntryOptions?][]): string {
  const file = join(dir, `t${n++}.grim`);
  writeFileSync(file, makeZip(files));
  return file;
}
