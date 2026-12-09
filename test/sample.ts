// The sample grimoire the tests run on (test/sample-grimoire/): 25 pages, a made-up natal chart
// for "Alex", and the database the grimoire's compiler builds from them (sample-grimoire/build.py).
// Every test that checks the decoder against real compiled pages reads it from here, so the
// tests run the same anywhere: in this repo, in the decoder's own repo and in its build.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/** The sample grimoire's folder. */
export const SAMPLE_DIR = resolve(__dirname, 'sample-grimoire');

/** Its compiled database.json. */
export const SAMPLE_DB = resolve(SAMPLE_DIR, 'database.json');

/** The compiled database, freshly parsed (callers may change their copy). */
export const sampleDatabase = (): Record<string, unknown> =>
  JSON.parse(readFileSync(SAMPLE_DB, 'utf8')) as Record<string, unknown>;

/** A page of the sample by its path in the database (e.g. entities/pages/hermes.md). */
export const samplePage = (path: string): string => resolve(SAMPLE_DIR, path);
