// What the preload script exposes to the pages (electron/preload.cjs).
import type { GrimoireData } from './engine/grimoire';

export interface FileInfo {
  name: string;
  title?: string;
  version?: string | null;
  defaultTheme?: string;
  error?: string;
}

export interface Bridge {
  init(): Promise<{ themes: { id: string; name: string }[]; last: FileInfo | null } | null>;
  choose(): Promise<FileInfo | null>;
  open(theme: string): Promise<{ ok?: true; error?: string }>;
  cancel(): void;
  get(): Promise<GrimoireData | null>;
  quit(): void;
  toggleFullscreen(): void;
  /** The sound menu's saved levels (unchecked: the page checks them). */
  audioLevels(): Promise<unknown>;
  saveAudioLevels(levels: { music: number; ambience: number; effects: number; muted: boolean }): void;
  /** The same, kept before it returns: for the moment the app closes. */
  saveAudioLevelsNow(levels: { music: number; ambience: number; effects: number; muted: boolean }): void;
}

declare global {
  interface Window { grimoire?: Bridge }
}

export function bridge(): Bridge {
  if (!window.grimoire) throw new Error('The grimoire opens only inside the desktop app (npm start).');
  return window.grimoire;
}
