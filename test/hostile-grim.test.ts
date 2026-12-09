// Hostile .grim files: archives and databases made to break the reader, kept apart from the
// sample grimoire (which stays a good grimoire). Each is refused with a sentence for a person,
// or opens with the bad part left out; none throws anything else, and none leaves a file open.
import { createRequire } from 'node:module';
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { makeZip, zipFile, type EntryOptions } from './zip';
import { gif, jpeg, png, webp } from './pictures';
import { SAMPLE_DIR } from './sample';

const req = createRequire(import.meta.url);
const grim = req('../electron/grim.cjs');
const { pictureSize } = req('../electron/picture.cjs');
const saved = { ...grim.LIMITS };
afterEach(() => { Object.assign(grim.LIMITS, saved); vi.restoreAllMocks(); });

const manifest = { schemaVersion: 1, title: 'Test Grimoire', defaultTheme: 'celestial', database: { file: 'database.json', format: 'json', version: 3 } };
const manifest5 = { ...manifest, database: { ...manifest.database, version: 5 } };
const entry = (id: string, extra = {}) => ({ id, title: id.split('/').pop(), ...extra });
const database = (extra: Record<string, unknown> = {}) => ({ database_version: 3, alchemy: { a: entry('alchemy/a') }, groups: {}, ...extra });
type File = [string, string | Buffer, EntryOptions?];
const bundle = (more: File[] = [], db: unknown = database(), dbOpts?: EntryOptions): string =>
  zipFile([['manifest.json', JSON.stringify(manifest)], ['database.json', JSON.stringify(db), dbOpts], ...more]);

async function refusal(file: string): Promise<string> {
  try {
    (await grim.open(file)).close();
  } catch (err) {
    expect(err).toBeInstanceOf(grim.GrimError);
    return (err as Error).message;
  }
  throw new Error('expected the .grim to be refused');
}

/** Opens a bundle, returns what image() gives for one name and the warnings it logged. */
async function picture(file: string, name: string) {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const g = await grim.open(file);
  try {
    return { image: await g.image(name), warnings: warn.mock.calls.map((c) => c.join(' ')) };
  } finally {
    g.close();
  }
}

describe('the .grim file itself', () => {
  it('is measured before anything in it is read: an oversized file is refused for its size, even when it is not a ZIP', async () => {
    const file = join(mkdtempSync(join(tmpdir(), 'grim-hostile-')), 'big.grim');
    writeFileSync(file, Buffer.alloc(5000, 7));
    grim.LIMITS.file = 4096;
    expect(await refusal(file)).toBe('This .grim is too large to open.');
    await expect(grim.peek(file)).rejects.toThrow('This .grim is too large to open.');
    Object.assign(grim.LIMITS, saved);
    expect(await refusal(file)).toBe('This file is not a .grim grimoire.');
  });

  it('keeps the 2 GB cap by default', () => {
    expect(grim.LIMITS.file).toBe(2 * 1024 ** 3);
  });

  it('refuses a file that is gone or cut short', async () => {
    expect(await refusal(join(tmpdir(), 'no-such-grimoire.grim'))).toBe('This file could not be read.');
    const whole = makeZip([['manifest.json', JSON.stringify(manifest)], ['database.json', JSON.stringify(database())]]);
    const file = join(mkdtempSync(join(tmpdir(), 'grim-hostile-')), 'cut.grim');
    writeFileSync(file, whole.subarray(0, Math.floor(whole.length / 2)));
    expect(await refusal(file)).toBe('This file is not a .grim grimoire.');
  });
});

describe('links and names', () => {
  it('refuses a link to another file, even one named like a picture', async () => {
    const link = bundle([['alchemy/images/a.png', '../../../../etc/passwd', { unixMode: 0o120777 }]]);
    expect(await refusal(link)).toBe('This .grim contains a link to another file, which a grimoire cannot hold.');
    await expect(grim.peek(link)).rejects.toThrow('link to another file');
  });

  it('opens ordinary files made on Unix', async () => {
    const g = await grim.open(bundle([['alchemy/images/a.png', png(10, 10), { unixMode: 0o100644 }], ['alchemy/images/', '', { unixMode: 0o040755 }]]));
    expect((await g.image('alchemy/images/a.png')).type).toBe('image/png');
    g.close();
  });

  it('takes encoded and odd names as plain names, never as a way out of the archive', async () => {
    // These are legal ZIP names: stored as written, never decoded or resolved against a folder.
    const names = ['%2e%2e/a.png', '..%2fa.png', '%2E%2E%5Ca.png', 'grim:/a.png', 'images//a.png'];
    const g = await grim.open(bundle(names.map((n) => [n, png(4, 4)] as File)));
    for (const n of names) expect((await g.image(n))?.type, n).toBe('image/png');
    // Reaching another entry by a path that isn't its exact name finds nothing.
    for (const n of ['../a.png', 'images/a.png', '/images//a.png', 'images/../images//a.png', 'manifest.json', 'database.json', '']) {
      expect(await g.image(n), n).toBeNull();
    }
    g.close();
  });

  it('refuses names that leave the archive, however they are written', async () => {
    for (const name of ['../a.png', 'a/../../a.png', '/a.png', 'C:/a.png', 'C:a.png', 'a\\..\\b.png', '..']) {
      expect(await refusal(bundle([[name, 'x']])), name).toBe('This .grim contains a file with an unsafe name.');
    }
  });
});

describe('sizes the archive states', () => {
  it('cuts a file off at its stated size when more is packed in, and refuses it as damaged', async () => {
    // Deflated: 50,000 bytes inside, claiming 100.
    expect(await refusal(bundle([], database(), { deflate: true, size: 100 }))).toMatch(/damaged/);
    const { image, warnings } = await picture(bundle([['alchemy/images/a.png', Buffer.concat([png(4, 4), Buffer.alloc(50000)]), { deflate: true, size: 64 }]]), 'alchemy/images/a.png');
    expect(image).toBeNull();
    expect(warnings.join('\n')).toMatch(/a\.png is not shown/);
  });

  it('never reads more than the per-file limit, whatever the archive claims', async () => {
    grim.LIMITS.entry = 1000;
    // Claims 900 bytes (within the limit) but holds 5,000: refused before the extra is kept.
    const { image } = await picture(bundle([['alchemy/images/a.png', Buffer.concat([png(4, 4), Buffer.alloc(5000)]), { deflate: true, size: 900 }]]), 'alchemy/images/a.png');
    expect(image).toBeNull();
    // Claims more than the limit: refused when the archive is opened.
    expect(await refusal(bundle([['alchemy/images/b.png', 'x', { deflate: true, size: 2000 }]]))).toBe('This .grim contains a file that is too large.');
  });
});

describe('checksums', () => {
  it('refuses a manifest or database whose bytes no longer match their CRC-32', async () => {
    const m = JSON.stringify(manifest);
    const badManifest = zipFile([['manifest.json', m, { crc: 12345 }], ['database.json', JSON.stringify(database())]]);
    expect(await refusal(badManifest)).toBe("This .grim's manifest.json is damaged.");
    expect(await refusal(bundle([], database(), { crc: 12345 }))).toBe("This .grim's database.json is damaged.");
  });

  it('catches a changed byte in a stored file, which the ZIP format alone would not', async () => {
    const good = png(10, 10);
    const file = makeZip([['manifest.json', JSON.stringify(manifest)], ['database.json', JSON.stringify(database())], ['alchemy/images/a.png', good]]);
    const at = file.indexOf(good) + 30; // a byte inside the picture's data
    file[at] ^= 0xff;
    const path = join(mkdtempSync(join(tmpdir(), 'grim-hostile-')), 'flipped.grim');
    writeFileSync(path, file);
    const { image, warnings } = await picture(path, 'alchemy/images/a.png');
    expect(image).toBeNull(); // the page shows its emblem
    expect(warnings.join('\n')).toContain("alchemy/images/a.png is not shown: This .grim's alchemy/images/a.png is damaged.");
  });

  it('catches a changed byte in a deflated file, as damage either way', async () => {
    const data = Buffer.concat([png(10, 10), Buffer.from('a picture body '.repeat(200))]);
    const file = makeZip([['manifest.json', JSON.stringify(manifest)], ['database.json', JSON.stringify(database())], ['alchemy/images/a.png', data, { deflate: true }]]);
    const start = file.lastIndexOf(Buffer.from('alchemy/images/a.png')) ; // the central record's name
    const local = file.indexOf(Buffer.from('alchemy/images/a.png'));
    expect(local).toBeLessThan(start);
    for (const offset of [5, 20, 60]) {
      const copy = Buffer.from(file);
      copy[local + 'alchemy/images/a.png'.length + offset] ^= 0x10;
      const path = join(mkdtempSync(join(tmpdir(), 'grim-hostile-')), 'flipped.grim');
      writeFileSync(path, copy);
      expect((await picture(path, 'alchemy/images/a.png')).image, String(offset)).toBeNull();
    }
  });

  it('leaves the rest of the grimoire open after a damaged picture', async () => {
    const file = bundle([['alchemy/images/bad.png', png(4, 4), { crc: 1 }], ['alchemy/images/good.png', png(4, 4)]]);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const g = await grim.open(file);
    expect(await g.image('alchemy/images/bad.png')).toBeNull();
    expect((await g.image('alchemy/images/good.png')).type).toBe('image/png');
    expect(g.database.alchemy.a.title).toBe('a');
    g.close();
  });
});

describe('picture sizes', () => {
  it('reads each format\'s size from its header', () => {
    expect(pictureSize('image/png', png(900, 1687))).toEqual({ width: 900, height: 1687 });
    for (const marker of [0xc0, 0xc1, 0xc2, 0xcf]) expect(pictureSize('image/jpeg', jpeg(3072, 2048, marker))).toEqual({ width: 3072, height: 2048 });
    for (const kind of ['VP8 ', 'VP8L', 'VP8X'] as const) expect(pictureSize('image/webp', webp(2048, 3072, kind)), kind).toEqual({ width: 2048, height: 3072 });
    expect(pictureSize('image/gif', gif(100, 50))).toEqual({ width: 100, height: 50 });
  });

  it('measures an animated GIF by its largest frame, which may claim more than its screen', () => {
    expect(pictureSize('image/gif', gif(10, 10, [[0, 0, 10, 10], [0, 0, 10, 10], [60000, 0, 5000, 20]]))).toEqual({ width: 65000, height: 20 });
  });

  it('gives no size for a header that does not hold together', () => {
    const bad: [string, Buffer][] = [
      ['image/png', Buffer.from('png-bytes')],
      ['image/png', png(0, 10)],
      ['image/png', png(10, 10).subarray(0, 20)],
      ['image/jpeg', Buffer.from([0xff, 0xd8, 0xff, 0xda, 0x00, 0x02])], // image data before any size
      ['image/jpeg', Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0xff, 0xff])], // a segment longer than the file
      ['image/jpeg', jpeg(10, 10).subarray(0, 30)],
      ['image/webp', webp(10, 10).subarray(0, 20)],
      ['image/webp', Buffer.concat([Buffer.from('RIFF\0\0\0\0WEBPXXXX'), Buffer.alloc(30)])],
      ['image/gif', gif(10, 10, [[0, 0, 10, 10]], false)], // no trailer
      ['image/gif', Buffer.from('GIF89a')],
      ['image/bmp', png(10, 10)],
    ];
    for (const [type, data] of bad) expect(pictureSize(type, data), `${type} ${data.length}`).toBeNull();
  });

  it('reads every raster picture in the theme and the sample grimoire, all within the limits', () => {
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const d of readdirSync(dir, { withFileTypes: true })) {
        const p = join(dir, d.name);
        if (d.isDirectory()) walk(p);
        else if (/\.(png|jpe?g|webp|gif)$/i.test(d.name)) files.push(p);
      }
    };
    walk(resolve(__dirname, '../themes'));
    walk(SAMPLE_DIR);
    expect(files.length).toBeGreaterThan(100);
    const types: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' };
    for (const f of files) {
      const size = pictureSize(types[f.split('.').pop()!.toLowerCase()], readFileSync(f));
      expect(size, f).not.toBeNull();
      expect(size!.width <= 8192 && size!.height <= 8192 && size!.width * size!.height <= 40e6, f).toBe(true);
    }
  });

  it('shows pictures up to 8192 pixels on a side and 40 megapixels, and none past either', async () => {
    const cases: [string, Buffer, boolean][] = [
      ['a.png', png(8192, 4882), true], // 39.99 megapixels
      ['b.png', png(8193, 10), false],
      ['c.jpg', jpeg(10, 8193), false],
      ['d.webp', webp(6400, 6400), false], // 40.96 megapixels
      ['e.gif', gif(100, 100, [[0, 0, 100, 100], [9000, 0, 10, 10]]), false],
      ['f.png', Buffer.from('not a picture'), false],
      ['g.svg', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="100000" height="100000"/>'), true], // drawn at its shown size
    ];
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const g = await grim.open(bundle(cases.map(([n, d]) => [`alchemy/images/${n}`, d] as File)));
    for (const [n, , shown] of cases) expect((await g.image(`alchemy/images/${n}`)) !== null, n).toBe(shown);
    g.close();
  });
});

describe('required parts of the database', () => {
  it('refuses an entry whose id is not text, wherever it sits', async () => {
    for (const id of [{ nested: 'x' }, 5, null, ['alchemy/a']]) {
      expect(await refusal(bundle([], database({ alchemy: { a: { id, title: 'A' } } }))), JSON.stringify(id)).toBe("This .grim's database is damaged.");
      expect(await refusal(bundle([], database({ alchemy: { folder: { a: { id, title: 'A' } } } }))), JSON.stringify(id)).toBe("This .grim's database is damaged.");
    }
  });

  it('refuses a database that is not an object, or a category that is not one', async () => {
    for (const db of [[], 'text', 7, null]) expect(await refusal(bundle([], db)), JSON.stringify(db)).toBe("This .grim's database is damaged.");
    expect(await refusal(bundle([], database({ alchemy: ['alchemy/a'] })))).toBe("This .grim's database is damaged.");
    expect(await refusal(bundle([], database({ alchemy: { a: entry('alchemy/a', { title: { text: 'A' } }) } })))).toBe("This .grim's database is damaged.");
  });

  it('opens a large but sound grimoire quickly: 5,000 entries and a 100,000-character title', async () => {
    const many: Record<string, unknown> = {};
    for (let i = 0; i < 5000; i++) many[`e${i}`] = entry(`alchemy/e${i}`, { notes: 'x'.repeat(200) });
    many.long = entry('alchemy/long', { title: 'T'.repeat(100000) });
    const started = Date.now();
    const g = await grim.open(bundle([], database({ alchemy: many }), { deflate: true }));
    expect(Object.keys(g.database.alchemy)).toHaveLength(5001);
    g.close();
    expect(Date.now() - started).toBeLessThan(5000);
  });

  // Found in review: a plain-object lookup let "constructor" pass as a category, and a log note
  // turned a value with a broken toString into text. Both stopped a readable grimoire opening.
  it('drops groups for categories it lacks, even ones named like built-in properties', async () => {
    const reserved = ['constructor', 'toString', 'hasOwnProperty', 'valueOf', '__proto__', 'isPrototypeOf'];
    const groups = `{${reserved.map((k) => `"${k}": [{"name": "x", "entries": ["alchemy/a"]}]`).join(', ')}, "alchemy": [{"name": "Elixirs", "entries": ["alchemy/a"]}]}`;
    const text = `{"database_version": 3, "alchemy": {"a": {"id": "alchemy/a", "title": "a"}}, "groups": ${groups}}`;
    const file = zipFile([['manifest.json', JSON.stringify(manifest)], ['database.json', text]]);
    const g = await grim.open(file);
    expect(Object.keys(g.database.groups)).toEqual(['alchemy']);
    expect(Object.getPrototypeOf(g.database.groups)).toBe(Object.prototype);
    g.close();
  });

  it('keeps groups and variants of categories and pages named like built-in properties, as plain keys', async () => {
    const text = '{"database_version": 5, "__proto__": {"x": {"id": "__proto__/x", "title": "x"}, "y": {"id": "__proto__/y", "title": "y"}},'
      + ' "constructor": {"c": {"id": "constructor", "title": "c"}},'
      + ' "groups": {"__proto__": [{"name": "g", "entries": ["__proto__/x", "__proto__/y"], "variants": {"__proto__/x": ["__proto__/y"]}}],'
      + ' "constructor": [{"name": "h", "entries": ["constructor"]}]}}';
    const file = zipFile([['manifest.json', JSON.stringify(manifest5)], ['database.json', text]]);
    const g = await grim.open(file);
    expect(Object.getPrototypeOf(g.database.groups)).toBe(Object.prototype);
    expect(Object.keys(g.database.groups)).toEqual(['__proto__', 'constructor']);
    expect(g.database.groups['__proto__']).toEqual([{ name: 'g', entries: ['__proto__/x', '__proto__/y'], variants: { '__proto__/x': ['__proto__/y'] } }]);
    g.close();
  });

  it('logs a value it drops by its kind, never by turning it into text', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const broken = { toString: 1, valueOf: 1 };
    const db = database({
      database_version: 5,
      alchemy: { a: entry('alchemy/a'), b: entry('alchemy/b') },
      groups: { alchemy: [{ name: 'Elixirs', entries: ['alchemy/a', broken, 7, null, ['x'], 'x'.repeat(500), 'alchemy/b'], variants: { 'alchemy/a': [broken, 'alchemy/b'], 'alchemy/zz': broken } }] },
    });
    const g = await grim.open(zipFile([['manifest.json', JSON.stringify(manifest5)], ['database.json', JSON.stringify(db)]]));
    expect(g.database.groups.alchemy).toEqual([{ name: 'Elixirs', entries: ['alchemy/a', 'alchemy/b'], variants: { 'alchemy/a': ['alchemy/b'] } }]);
    const notes = warn.mock.calls.map((c) => c.join(' '));
    expect(notes).toEqual(expect.arrayContaining([
      '[grim] group Elixirs in alchemy lists an object, which is not in the database',
      '[grim] group Elixirs in alchemy lists number 7, which is not in the database',
      '[grim] group Elixirs in alchemy lists null, which is not in the database',
      '[grim] group Elixirs in alchemy lists a list, which is not in the database',
      `[grim] group Elixirs in alchemy lists ${'x'.repeat(80)}…, which is not in the database`,
      "[grim] group Elixirs in alchemy lists an object as a variant of alchemy/a, which it can't be",
      '[grim] group Elixirs in alchemy lists variants under alchemy/zz, which is not in the group',
    ]));
    g.close();
  });

  it('opens a good grimoire right after refusing a bad one', async () => {
    expect(await refusal(bundle([['x.png', 'x', { unixMode: 0o120777 }]]))).toMatch(/link/);
    expect(await refusal(bundle([], database(), { crc: 9 }))).toMatch(/damaged/);
    const g = await grim.open(bundle());
    expect(g.manifest.title).toBe('Test Grimoire');
    g.close();
  });
});

// Linux shows a process's open files in /proc; elsewhere this is skipped (it runs in CI and in
// every Linux checkout).
describe.skipIf(!existsSync('/proc/self/fd'))('open files', () => {
  it('closes the .grim on every way out: refused, peeked, opened and closed', async () => {
    const open = () => readdirSync('/proc/self/fd').length;
    const notZip = join(mkdtempSync(join(tmpdir(), 'grim-hostile-')), 'text.grim');
    writeFileSync(notZip, 'just text');
    const cases = [
      bundle([['x.png', 'x', { unixMode: 0o120777 }]]), // refused while listing
      bundle([['../x.png', 'x']]),
      bundle([], database(), { crc: 1 }), // refused while reading
      bundle([], { nope: true }),
      zipFile([['manifest.json', '{']]),
      notZip, // refused by the ZIP reader
    ];
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await grim.open(bundle()).then((g: { close(): void }) => g.close()); // warm up
    await new Promise((r) => setTimeout(r, 50));
    const before = open();
    for (let round = 0; round < 5; round++) {
      for (const file of cases) await grim.open(file).then((g: { close(): void }) => g.close(), () => {});
      grim.LIMITS.file = 10;
      await grim.open(bundle()).catch(() => {}); // refused for its size
      Object.assign(grim.LIMITS, saved);
      await grim.peek(bundle());
      const g = await grim.open(bundle([['alchemy/images/a.png', png(2, 2)]]));
      await g.image('alchemy/images/a.png');
      g.close();
    }
    await new Promise((r) => setTimeout(r, 100)); // closes finish asynchronously
    expect(open()).toBe(before);
  });
});
