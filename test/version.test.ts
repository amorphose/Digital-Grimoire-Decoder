// The app's version, one number everywhere: the launcher's (Vite's build-time constant, the same
// one the built pages get from vite.config.ts), package.json's, the lock file's and the newest
// entry in CHANGELOG.md. The packaging script checks the .exe's own details against it too.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { APP_VERSION } from '../src/version';

describe("the app's version", () => {
  it("is package.json's, written in at build time", () => {
    const { version } = JSON.parse(readFileSync(resolve(__dirname, '../package.json'), 'utf8'));
    expect(APP_VERSION).toBe(version);
    expect(APP_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it('is the same in the lock file and heads the changelog', () => {
    const lock = JSON.parse(readFileSync(resolve(__dirname, '../package-lock.json'), 'utf8'));
    expect(lock.version).toBe(APP_VERSION);
    expect(lock.packages[''].version).toBe(APP_VERSION);
    const changelog = readFileSync(resolve(__dirname, '../CHANGELOG.md'), 'utf8');
    expect(changelog.match(/^## (.+)$/m)?.[1]).toBe(APP_VERSION);
  });
});
