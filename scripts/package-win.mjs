// Packages the built app (dist/ + electron/) as a portable Windows x64 folder in out/.
// Run through `npm run package:win`, which builds first. Unsigned: Windows SmartScreen
// will warn on first launch until the app is signed.
import { packager } from '@electron/packager';
import { flipFuses, getCurrentFuseWire, FuseVersion, FuseV1Options, FuseState } from '@electron/fuses';
import { listPackage } from '@electron/asar';
import { NtExecutable, NtExecutableResource, Resource } from 'resedit';
import { copyFileSync, readdirSync, readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'));
const electronVersion = JSON.parse(readFileSync(resolve(root, 'node_modules/electron/package.json'), 'utf8')).version;

// Everything the pages need is bundled into dist/. The main process also needs the
// runtime dependencies (only the .grim reader, yauzl): prune keeps those and drops every
// build-only package, so node_modules holds nothing else. Its dot entries (npm's .bin and
// lock copy, and the build tools' caches) are left out too.
const keep = [/^\/package\.json$/, /^\/dist(\/|$)/, /^\/electron(\/|$)/, /^\/node_modules(\/|$)/];
const skip = [/^\/node_modules\/\.[^/]+/];

const paths = await packager({
  dir: root,
  out: resolve(root, 'out'),
  name: pkg.productName,
  executableName: 'Digital Grimoire',
  platform: 'win32',
  arch: 'x64',
  electronVersion,
  appVersion: pkg.version,
  overwrite: true,
  asar: true,
  prune: true,
  ignore: (p) => p !== '' && (!keep.some((re) => re.test(p)) || skip.some((re) => re.test(p))),
  appCopyright: '© 2026 S. R. Bianchini',
  icon: resolve(root, 'icon/icon.ico'),
  win32metadata: {
    CompanyName: 'amorphose',
    ProductName: pkg.productName,
    FileDescription: 'Digital Grimoire — Decoder',
  },
});

// Fuses are switches baked into the .exe. The app only ever runs its own code from its own
// archive: it can't be started as plain Node, take Node options or a debugger from the command
// line, or load an app from anywhere but app.asar, and it refuses to start if app.asar no longer
// matches the fingerprint the packager wrote into the .exe. Every fuse is set, so a new one in a
// later Electron stops the build until it's decided here.
const fuses = {
  [FuseV1Options.RunAsNode]: false,
  [FuseV1Options.EnableCookieEncryption]: true,
  [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
  [FuseV1Options.EnableNodeCliInspectArguments]: false,
  [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: true,
  [FuseV1Options.OnlyLoadAppFromAsar]: true,
  [FuseV1Options.LoadBrowserProcessSpecificV8Snapshot]: false,
  [FuseV1Options.GrantFileProtocolExtraPrivileges]: false,
  [FuseV1Options.WasmTrapHandlers]: true,
};
for (const out of paths) {
  const exe = resolve(out, 'Digital Grimoire.exe');
  await flipFuses(exe, { version: FuseVersion.V1, strictlyRequireAllFuses: true, ...fuses });
  // Read them back from the .exe itself: a build whose fuses aren't exactly these is stopped.
  const wire = await getCurrentFuseWire(exe);
  for (const [option, on] of Object.entries(fuses)) {
    if (wire[option] !== (on ? FuseState.ENABLE : FuseState.DISABLE)) {
      throw new Error(`Fuse ${FuseV1Options[option]} is not ${on ? 'on' : 'off'} in ${exe}`);
    }
  }
}

// The version, read back from the .exe's details and from the built launcher: both must be
// package.json's.
for (const out of paths) {
  const exe = resolve(out, 'Digital Grimoire.exe');
  const res = NtExecutableResource.from(NtExecutable.from(readFileSync(exe)));
  const [info] = Resource.VersionInfo.fromEntries(res.entries);
  const strings = info.getStringValues(info.getAllLanguagesForStringValues()[0]);
  const fixed = info.fixedInfo;
  const fileVersion = [fixed.fileVersionMS >>> 16, fixed.fileVersionMS & 0xffff, fixed.fileVersionLS >>> 16].join('.');
  if (strings.FileVersion !== pkg.version || strings.ProductVersion !== pkg.version || fileVersion !== pkg.version) {
    throw new Error(`${exe} says version ${strings.FileVersion} / ${strings.ProductVersion} / ${fileVersion}, not ${pkg.version}`);
  }
}
const assets = resolve(root, 'dist', 'assets');
const launcher = readdirSync(assets).filter((f) => /^launcher-.*\.js$/.test(f));
const quoted = new RegExp("([\"'`])" + pkg.version.replace(/\./g, '\\.') + '\\1');
if (launcher.length !== 1 || !quoted.test(readFileSync(resolve(assets, launcher[0]), 'utf8'))) {
  throw new Error(`The built launcher doesn't carry version ${pkg.version}`);
}

// The app's icon, read back from the .exe: every size in icon/icon.ico must be there, so Windows
// has a sharp one at any display scaling (the taskbar, the window and File Explorer all use it).
const ICON_SIZES = [16, 20, 24, 32, 40, 48, 64, 256];
for (const out of paths) {
  const exe = resolve(out, 'Digital Grimoire.exe');
  const res = NtExecutableResource.from(NtExecutable.from(readFileSync(exe)));
  const groups = Resource.IconGroupEntry.fromEntries(res.entries);
  const sizes = groups.flatMap((g) => g.icons.map((i) => i.width || 256)).sort((a, b) => a - b);
  if (groups.length !== 1 || sizes.join() !== ICON_SIZES.join()) {
    throw new Error(`The icon in ${exe} has sizes ${sizes.join(', ') || 'none'}, not ${ICON_SIZES.join(', ')}`);
  }
}

// What went into the app's archive, read back from it and checked on its own (not with the
// list above): only package.json, dist/, electron/ and node_modules/, and no .grim. Anything
// else (the tests and their grimoires, the sources, the scripts) stops the build.
const shipped = /^\/(package\.json|(dist|electron|node_modules)(\/.*)?)$/;
for (const out of paths) {
  const archive = resolve(out, 'resources', 'app.asar');
  const stray = listPackage(archive, {}).map((p) => p.replace(/\\/g, '/'))
    .filter((p) => !shipped.test(p) || /\.grim$/i.test(p));
  if (stray.length) throw new Error(`${archive} holds files that aren't the app's: ${stray.slice(0, 5).join(', ')}`);
}

// The decoder's license and third-party notices go beside the .exe, outside the app's archive,
// so anyone who has the app can open them. Electron's own LICENSE and LICENSES.chromium.html
// are already there.
const notices = ['LICENSE.md', 'THIRD-PARTY-NOTICES.md'];
for (const out of paths) for (const file of notices) copyFileSync(resolve(root, file), resolve(out, file));

console.log('Packaged:', paths.join(', '));
