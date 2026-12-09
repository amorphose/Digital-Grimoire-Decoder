// Opens a .grim (a plain ZIP), checks it, and reads entries out of it on request.
// The file is only ever read: never written, moved or unpacked to disk.
const fs = require('node:fs');
const zlib = require('node:zlib');
const yauzl = require('yauzl');
const { pictureSize } = require('./picture.cjs');

const LIMITS = {
  file: 2 * 1024 ** 3, // the .grim itself, on disk
  files: 20000,
  total: 2 * 1024 ** 3, // everything, unpacked
  entry: 64 * 1024 ** 2, // any one file, unpacked
  pictureSide: 8192, // a picture's width or height, in pixels
  pictureArea: 40e6, // a picture's pixels
};
const SCHEMA_VERSION = 1; // the bundle layout this app understands
// Top-level database keys that aren't categories (collections arrived in database version 4,
// whole READMEs in 6).
const NOT_CATEGORIES = ['database_version', 'generated_at', 'groups', 'collections', 'readmes'];
// The database versions this app reads: 3 brought README groups, 4 added text collections,
// 5 added variants to README groups (pages listed under another page, as Rituals' epithet hymns),
// 6 added whole READMEs (Tarot, Numerology and their Divination README).
const OLDEST_DATABASE = 3;
const NEWEST_DATABASE = 6;
// SVG too, for drawings such as a spell's characters: the pages only ever show one in an <img>,
// where nothing in it can run, and main.cjs serves every picture with a policy that allows none.
const IMAGE_TYPES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', svg: 'image/svg+xml' };

/** A problem with the file itself, worded for the person who chose it. */
class GrimError extends Error {}

/**
 * Opens the file once and checks its size on that same handle before anything in it is read;
 * the archive is then read through that handle. Once the ZIP is open, closing it closes the
 * file; on every way out before that, the file is closed here.
 */
function openZip(file) {
  return new Promise((resolve, reject) => {
    fs.open(file, 'r', (err, fd) => {
      if (err) return reject(new GrimError('This file could not be read.'));
      const refuse = (message) => fs.close(fd, () => reject(new GrimError(message)));
      fs.fstat(fd, (err, stats) => {
        if (err) return refuse('This file could not be read.');
        if (stats.size > LIMITS.file) return refuse('This .grim is too large to open.');
        yauzl.fromFd(fd, { lazyEntries: true, autoClose: false, validateEntrySizes: true, strictFileNames: true }, (err, zip) => {
          if (err) return refuse('This file is not a .grim grimoire.');
          resolve(zip);
        });
      });
    });
  });
}

// A ZIP entry made on a Unix system keeps its file type in the top of its attributes.
const S_IFMT = 0o170000;
const S_IFLNK = 0o120000;

/** Reads the archive's table of contents and refuses anything outside the limits. */
function listEntries(zip) {
  return new Promise((resolve, reject) => {
    const entries = new Map();
    const names = new Set(); // every record, folders included
    let total = 0;
    const fail = (message) => { zip.close(); reject(new GrimError(message)); };
    // yauzl itself refuses unsafe names (absolute, "..", backslashes) with an error.
    zip.on('error', (err) => fail(/absolute path|relative path|invalid characters/.test(String(err?.message))
      ? 'This .grim contains a file with an unsafe name.'
      : 'This .grim is damaged and cannot be read.'));
    zip.on('entry', (entry) => {
      const name = entry.fileName;
      if (/(^|\/)\.\.(\/|$)/.test(name) || name.includes('\\') || /^[a-zA-Z]:/.test(name) || name.startsWith('/')) {
        return fail('This .grim contains a file with an unsafe name.');
      }
      // A link to another file is never followed (nothing is unpacked), but a grimoire has no
      // use for one, so a .grim holding one is refused rather than read as plain bytes.
      if (((entry.externalFileAttributes >>> 16) & S_IFMT) === S_IFLNK) {
        return fail('This .grim contains a link to another file, which a grimoire cannot hold.');
      }
      if (names.has(name)) return fail('This .grim contains the same file twice.');
      names.add(name);
      if (names.size > LIMITS.files) return fail('This .grim holds too many files.');
      if (entry.uncompressedSize > LIMITS.entry) return fail('This .grim contains a file that is too large.');
      total += entry.uncompressedSize;
      if (total > LIMITS.total) return fail('This .grim is too large to open.');
      if (!name.endsWith('/')) entries.set(name, entry);
      zip.readEntry();
    });
    zip.on('end', () => resolve(entries));
    zip.readEntry();
  });
}

class Grimoire {
  constructor(file, zip, entries) {
    this.file = file;
    this.zip = zip;
    this.entries = entries;
    this.manifest = null;
    this.database = null;
  }

  has(name) {
    return this.entries.has(name);
  }

  /**
   * The whole of one entry, never more than the per-file limit, checked against the CRC-32 the
   * archive records for it (the ZIP library itself doesn't check it). A mismatch is refused as
   * damage: this catches any change to an entry's bytes that alters its checksum, nothing more.
   */
  read(name) {
    const entry = this.entries.get(name);
    if (!entry) return Promise.reject(new GrimError(`This .grim is missing ${name}.`));
    return new Promise((resolve, reject) => {
      this.zip.openReadStream(entry, (err, stream) => {
        if (err) return reject(new GrimError('This .grim is damaged and cannot be read.'));
        const chunks = [];
        let size = 0;
        let crc = 0;
        stream.on('data', (chunk) => {
          size += chunk.length;
          if (size > LIMITS.entry) { stream.destroy(); reject(new GrimError('This .grim contains a file that is too large.')); return; }
          crc = zlib.crc32(chunk, crc);
          chunks.push(chunk);
        });
        stream.on('error', () => reject(new GrimError('This .grim is damaged and cannot be read.')));
        stream.on('end', () => {
          if (crc >>> 0 !== entry.crc32 >>> 0) reject(new GrimError(`This .grim's ${name} is damaged.`));
          else resolve(Buffer.concat(chunks));
        });
      });
    });
  }

  async readJson(name) {
    const buffer = await this.read(name);
    try {
      return JSON.parse(buffer.toString('utf8'));
    } catch {
      throw new GrimError(`This .grim's ${name} is damaged.`);
    }
  }

  /**
   * An image by its path in the bundle, with its type, or null when it isn't an image in the
   * bundle, or is one that won't be shown: a damaged one, a picture whose size can't be read
   * from its header, or one past the size limits (a small file can unpack to a huge bitmap).
   * The page then shows its emblem, as for a missing picture. An SVG is drawn at the size it is
   * shown, so it isn't measured.
   */
  async image(name) {
    const ext = name.split('.').pop().toLowerCase();
    const type = IMAGE_TYPES[ext];
    if (!type || !this.has(name)) return null;
    let data;
    try {
      data = await this.read(name);
    } catch (err) {
      console.warn('[grim]', `${name} is not shown: ${err.message}`);
      return null;
    }
    if (type !== 'image/svg+xml') {
      const size = pictureSize(type, data);
      if (!size) {
        console.warn('[grim]', `${name} is not shown: its size can't be read`);
        return null;
      }
      if (size.width > LIMITS.pictureSide || size.height > LIMITS.pictureSide || size.width * size.height > LIMITS.pictureArea) {
        console.warn('[grim]', `${name} is not shown: at ${size.width} x ${size.height} it is too large`);
        return null;
      }
    }
    return { type, data };
  }

  close() {
    try { this.zip.close(); } catch { /* already closed */ }
  }
}

function checkManifest(manifest) {
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) throw new GrimError("This .grim's manifest is damaged.");
  if (manifest.schemaVersion !== SCHEMA_VERSION) {
    throw new GrimError(manifest.schemaVersion > SCHEMA_VERSION
      ? 'This .grim was made by a newer grimoire. Update the app to open it.'
      : 'This .grim is too old to open. Run Package grimoire again.');
  }
  const db = manifest.database;
  if (!db || db.file !== 'database.json' || typeof db.version !== 'number') throw new GrimError("This .grim's manifest is damaged.");
  if (db.version > NEWEST_DATABASE) throw new GrimError('This .grim was made by a newer grimoire. Update the app to open it.');
  if (db.version < OLDEST_DATABASE) throw new GrimError('This .grim was made before README groups. Run Package grimoire again.');
  for (const key of ['title', 'defaultTheme']) {
    if (typeof manifest[key] !== 'string') throw new GrimError("This .grim's manifest is damaged.");
  }
}

const isObject = (v) => v && typeof v === 'object' && !Array.isArray(v);

/**
 * A value from the database, for a log note: text as it is (shortened), anything else by its
 * kind. A value from the file is never turned into text any other way, since an object can
 * carry a broken toString.
 */
function shown(v) {
  if (typeof v === 'string') return v.length > 80 ? `${v.slice(0, 80)}…` : v;
  if (v === null) return 'null';
  if (Array.isArray(v)) return 'a list';
  return typeof v === 'object' ? 'an object' : `${typeof v} ${String(v)}`;
}

/** Keeps an entry's picture only when its path is text; a caption or alt that isn't text is dropped. */
function checkImage(entry, notes) {
  if (entry.image === undefined) return;
  if (!isObject(entry.image) || typeof entry.image.src !== 'string' || !entry.image.src) {
    notes.push(`${entry.id} has a picture that isn't a path, so it shows the emblem`);
    delete entry.image;
    return;
  }
  for (const key of ['alt', 'caption']) {
    if (entry.image[key] !== undefined && typeof entry.image[key] !== 'string') delete entry.image[key];
  }
}

/**
 * A group's variants (database 5): {page id: [variant id, ...]}. Kept only where the page and
 * each variant are in the group's own entries; a variant may sit under one page only. Anything
 * else is dropped with a note, and its pages stay plain entries of the group.
 */
function checkVariants(g, entries, category, notes) {
  if (g.variants === undefined) return null;
  if (!isObject(g.variants)) {
    notes.push(`group ${shown(g.name)} in ${shown(category)} has variants that aren't a list of pages, so they show as plain entries`);
    return null;
  }
  const inGroup = new Set(entries);
  const taken = new Set();
  const out = new Map(); // made into an object at the end, so no page id can name an inherited key
  for (const [parent, list] of Object.entries(g.variants)) {
    if (!inGroup.has(parent) || !Array.isArray(list)) {
      notes.push(`group ${shown(g.name)} in ${shown(category)} lists variants under ${shown(parent)}, which is not in the group`);
      continue;
    }
    const kept = list.filter((id) => {
      if (typeof id !== 'string' || !inGroup.has(id) || id === parent || taken.has(id)) {
        notes.push(`group ${shown(g.name)} in ${shown(category)} lists ${shown(id)} as a variant of ${shown(parent)}, which it can't be`);
        return false;
      }
      taken.add(id);
      return true;
    });
    if (kept.length) out.set(parent, kept);
  }
  return out.size ? Object.fromEntries(out) : null;
}

/**
 * Checks the database's shape. Every entry needs a string title and an id no other entry
 * has. A picture that isn't a path is dropped, so the page shows the emblem instead. Group
 * entries that name no page, or a page an earlier group already holds, are dropped. Returns
 * notes for the log.
 */
function checkDatabase(manifest, database) {
  if (!isObject(database)) throw new GrimError("This .grim's database is damaged.");
  if (database.database_version !== manifest.database.version) {
    throw new GrimError("This .grim's manifest and database disagree about their version. Run Package grimoire again.");
  }
  const notes = [];
  const categories = Object.keys(database).filter((k) => !NOT_CATEGORIES.includes(k));
  // A category holds entries (objects with an id and a title), folders of entries, and
  // other data such as a natal chart, which this version doesn't read yet.
  const entriesOf = (node, depth, out) => {
    if (depth > 8) return out;
    for (const value of Object.values(node)) {
      if (!isObject(value)) continue;
      // Anything with an id is an entry, and an entry's id must be text.
      if (Object.hasOwn(value, 'id') && typeof value.id !== 'string') throw new GrimError("This .grim's database is damaged.");
      if (typeof value.id === 'string') {
        if (typeof value.title !== 'string') throw new GrimError("This .grim's database is damaged.");
        checkImage(value, notes);
        out.push(value);
      } else entriesOf(value, depth + 1, out);
    }
    return out;
  };
  // Maps, not plain objects: a category named "constructor" or "__proto__" is only ever a name.
  const ids = new Map();
  const everyId = new Set();
  for (const category of categories) {
    if (!isObject(database[category])) throw new GrimError("This .grim's database is damaged.");
    const known = new Set();
    ids.set(category, known);
    for (const entry of entriesOf(database[category], 0, [])) {
      if (everyId.has(entry.id)) throw new GrimError(`This .grim's database is damaged: two pages share the id ${shown(entry.id)}.`);
      everyId.add(entry.id);
      known.add(entry.id);
    }
  }
  const given = isObject(database.groups) ? database.groups : {};
  const groups = new Map();
  for (const [category, list] of Object.entries(given)) {
    // Groups for a category the database doesn't have, or that aren't a list, are left out.
    if (!Array.isArray(list) || !ids.has(category)) continue;
    const known = ids.get(category);
    const placed = new Set(); // like the compiler, a page belongs to the first group that lists it
    groups.set(category, list
      .filter((g) => isObject(g) && typeof g.name === 'string' && Array.isArray(g.entries))
      .map((g) => {
        const entries = g.entries.filter((id) => {
          if (typeof id !== 'string' || !known.has(id)) {
            notes.push(`group ${shown(g.name)} in ${shown(category)} lists ${shown(id)}, which is not in the database`);
            return false;
          }
          if (placed.has(id)) {
            notes.push(`group ${shown(g.name)} in ${shown(category)} lists ${shown(id)}, which an earlier group already holds`);
            return false;
          }
          placed.add(id);
          return true;
        });
        const variants = checkVariants(g, entries, category, notes);
        return variants ? { name: g.name, entries, variants } : { name: g.name, entries };
      }));
  }
  database.groups = Object.fromEntries(groups);
  return notes;
}

/** Opens and checks only the manifest: quick enough for the launcher. */
async function peek(file) {
  const zip = await openZip(file);
  const grim = new Grimoire(file, zip, await listEntries(zip));
  try {
    if (!grim.has('manifest.json')) throw new GrimError('This file is not a .grim grimoire.');
    const manifest = await grim.readJson('manifest.json');
    checkManifest(manifest);
    return manifest;
  } finally {
    grim.close();
  }
}

/** Opens a .grim fully: manifest and database checked, entries ready to read. */
async function open(file) {
  const zip = await openZip(file);
  const grim = new Grimoire(file, zip, await listEntries(zip));
  try {
    if (!grim.has('manifest.json')) throw new GrimError('This file is not a .grim grimoire.');
    grim.manifest = await grim.readJson('manifest.json');
    checkManifest(grim.manifest);
    if (!grim.has('database.json')) throw new GrimError('This .grim has no database.');
    grim.database = await grim.readJson('database.json');
    for (const note of checkDatabase(grim.manifest, grim.database)) console.warn('[grim]', note);
    return grim;
  } catch (err) {
    grim.close();
    throw err;
  }
}

module.exports = { open, peek, checkManifest, checkDatabase, GrimError, LIMITS };
