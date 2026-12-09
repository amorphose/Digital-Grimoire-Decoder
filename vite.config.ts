import { defineConfig } from 'vite';
import { cpSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// Two pages: index.html is the grimoire window and launcher.html the small window that
// opens first. Themes live in ./themes and are copied beside the built app, so they stay
// plain folders the engine reads at run time rather than code bundled into it.
// The app's version, from package.json, written into the pages when they are built (src/version.ts).
const { version } = JSON.parse(readFileSync(resolve(__dirname, 'package.json'), 'utf8'));

export default defineConfig({
  base: './',
  define: { __APP_VERSION__: JSON.stringify(version) },
  publicDir: false,
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2022',
    assetsInlineLimit: 0,
    rollupOptions: {
      input: { index: resolve(__dirname, 'index.html'), launcher: resolve(__dirname, 'launcher.html') },
    },
  },
  plugins: [
    {
      name: 'copy-themes',
      closeBundle() {
        cpSync(resolve(__dirname, 'themes'), resolve(__dirname, 'dist/themes'), { recursive: true });
      },
    },
  ],
});
