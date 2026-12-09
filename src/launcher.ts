// The launcher: the small window that opens first. Choose a .grim, pick a theme, open it.
import { bridge, type FileInfo } from './bridge';
import { APP_VERSION } from './version';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const chooseBtn = $<HTMLButtonElement>('choose');
const fileName = $('file-name');
const fileInfo = $('file-info');
const themeSel = $<HTMLSelectElement>('theme');
const themeNote = $('theme-note');
const problem = $('problem');
const openBtn = $<HTMLButtonElement>('open');
const cancelBtn = $<HTMLButtonElement>('cancel');

$('app-version').textContent = `Decoder ${APP_VERSION}`;

const api = bridge();
let themes: { id: string; name: string }[] = [];
let busy = false;

function show(file: FileInfo | null): void {
  // Everything from the file is set as text, never as markup.
  fileName.textContent = file?.name ?? '';
  problem.textContent = file?.error ?? '';
  const ok = !!file && !file.error;
  fileInfo.textContent = ok ? `${file!.title}${file!.version ? ` · version ${file!.version}` : ''}` : '';
  openBtn.disabled = !ok;
  themeNote.textContent = '';
  if (ok && file!.defaultTheme) {
    const found = themes.find((t) => t.id === file!.defaultTheme);
    if (found) themeSel.value = found.id;
    else {
      themeSel.value = themes.some((t) => t.id === 'celestial') ? 'celestial' : themes[0]?.id ?? '';
      themeNote.textContent = `This grimoire's theme, ${file!.defaultTheme}, isn't in this version, so ${themeSel.selectedOptions[0]?.textContent ?? 'another'} is used.`;
    }
  }
}

async function start(): Promise<void> {
  const state = await api.init();
  themes = state?.themes ?? [];
  for (const t of themes) {
    const o = document.createElement('option');
    o.value = t.id;
    o.textContent = t.name;
    themeSel.appendChild(o);
  }
  show(state?.last ?? null);
}

chooseBtn.addEventListener('click', async () => {
  if (busy) return;
  busy = true;
  const file = await api.choose();
  if (file) show(file);
  busy = false;
});

openBtn.addEventListener('click', async () => {
  if (busy || openBtn.disabled) return;
  busy = true;
  openBtn.disabled = true;
  problem.textContent = '';
  openBtn.textContent = 'Opening';
  const result = await api.open(themeSel.value);
  if (result.error) {
    problem.textContent = result.error;
    openBtn.textContent = 'Open';
    openBtn.disabled = false;
  }
  busy = false;
});

cancelBtn.addEventListener('click', () => api.cancel());
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') api.cancel();
  else if (e.key === 'Enter' && !openBtn.disabled) openBtn.click();
});

start().catch((err) => { problem.textContent = String(err.message ?? err); });
