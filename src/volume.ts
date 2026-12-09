// The sound menu: the ♫ button opens a small panel with a slider for each kind of sound (music,
// ambience, sound effects) and a switch that mutes everything. Clicking outside it, the button
// again, its × or Esc closes it. The sliders scale each group; the mix within a group is the theme's.
import type { AudioLevels, SoundGroup } from './engine/audio';

export interface VolumeEvents {
  /** A slider moved: the group's new level, at once, while it is dragged. */
  level(group: SoundGroup, v: number): void;
  mute(m: boolean): void;
  /** The sound effects level settled (a drag let go, or keys paused): one chime to hear it by. */
  preview(): void;
  /** Something changed that should be kept. */
  changed(): void;
}

const ROWS: { group: SoundGroup; label: string; icon: string }[] = [
  { group: 'music', label: 'Music', icon: '♪' },
  { group: 'ambience', label: 'Ambience', icon: '≋' },
  { group: 'effects', label: 'Sound effects', icon: '✧' },
];

/** A level as the slider shows it: a whole percent. */
export const percent = (v: number): string => `${Math.round(Math.min(1, Math.max(0, v)) * 100)}%`;

export class VolumePanel {
  readonly el: HTMLElement;
  private backdrop: HTMLElement;
  private sliders = new Map<SoundGroup, { input: HTMLInputElement; value: HTMLElement }>();
  private muteInput: HTMLInputElement;
  private previewTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(doc: Document, private button: HTMLElement, levels: AudioLevels, private events: VolumeEvents, private previewDelay = 250) {
    this.backdrop = doc.createElement('div');
    this.backdrop.id = 'sound-backdrop';
    this.backdrop.hidden = true;
    this.backdrop.addEventListener('pointerdown', (e) => { e.preventDefault(); this.close(); });

    this.el = doc.createElement('div');
    this.el.id = 'sound-panel';
    this.el.setAttribute('role', 'dialog');
    this.el.setAttribute('aria-label', 'Sound');
    this.el.hidden = true;

    const head = doc.createElement('div');
    head.className = 'sp-head';
    const title = doc.createElement('span');
    title.className = 'sp-title';
    title.innerHTML = '<span class="sp-icon" aria-hidden="true">♫</span>Sound';
    const x = doc.createElement('button');
    x.type = 'button';
    x.className = 'sp-close';
    x.setAttribute('aria-label', 'Close');
    x.textContent = '✕';
    x.addEventListener('click', () => this.close());
    head.append(title, x);
    this.el.append(head, Object.assign(doc.createElement('hr'), { className: 'sp-rule' }));

    for (const row of ROWS) {
      const wrap = doc.createElement('div');
      wrap.className = 'sp-row';
      const top = doc.createElement('label');
      top.className = 'sp-label';
      const id = `sp-${row.group}`;
      top.htmlFor = id;
      top.innerHTML = `<span class="sp-icon" aria-hidden="true">${row.icon}</span>`;
      top.append(row.label);
      const value = doc.createElement('span');
      value.className = 'sp-value';
      const input = doc.createElement('input');
      input.type = 'range';
      input.id = id;
      input.min = '0';
      input.max = '100';
      input.step = '1';
      const line = doc.createElement('div');
      line.className = 'sp-line';
      line.append(top, value);
      wrap.append(line, input);
      this.el.append(wrap);
      this.sliders.set(row.group, { input, value });
      input.addEventListener('input', () => {
        const v = Number(input.value) / 100;
        value.textContent = percent(v);
        this.paint(input);
        this.events.level(row.group, v);
        this.events.changed();
      });
      // 'change' comes once a drag is let go, or with each key: the preview waits for a pause.
      if (row.group === 'effects') input.addEventListener('change', () => this.queuePreview());
    }

    this.el.append(Object.assign(doc.createElement('hr'), { className: 'sp-rule' }));
    const muteRow = doc.createElement('label');
    muteRow.className = 'sp-mute';
    this.muteInput = doc.createElement('input');
    this.muteInput.type = 'checkbox';
    this.muteInput.addEventListener('change', () => {
      this.events.mute(this.muteInput.checked);
      this.events.changed();
    });
    muteRow.append(this.muteInput, Object.assign(doc.createElement('span'), { textContent: 'Mute all audio' }));
    this.el.append(muteRow);

    // Tab and Shift+Tab go round the menu's own controls, never out of it while it is open, and
    // focus that lands anywhere else (nothing underneath can take it) comes straight back.
    this.el.addEventListener('keydown', (e) => {
      if (e.key !== 'Tab') return;
      e.preventDefault();
      const f = this.focusables();
      const i = f.indexOf(doc.activeElement as HTMLElement);
      f[(i + (e.shiftKey ? -1 : 1) + f.length) % f.length].focus();
    });
    doc.addEventListener('focusin', (e) => {
      if (this.isOpen && !this.el.contains(e.target as Node)) this.sliders.get('music')!.input.focus();
    });

    this.show(levels);
  }

  /** The menu's controls, in the order Tab takes them. */
  private focusables(): HTMLElement[] {
    return [...this.el.querySelectorAll<HTMLElement>('button, input')];
  }

  /** Shows these levels and mute on the sliders and switch (muting keeps the sliders where they are). */
  show(levels: AudioLevels): void {
    for (const [group, s] of this.sliders) {
      s.input.value = String(Math.round(levels[group] * 100));
      s.value.textContent = percent(levels[group]);
      this.paint(s.input);
    }
    this.setMuted(levels.muted);
  }

  setMuted(m: boolean): void {
    this.muteInput.checked = m;
    this.el.classList.toggle('muted', m);
  }

  get isOpen(): boolean { return !this.el.hidden; }

  open(): void {
    if (this.isOpen) return;
    this.backdrop.hidden = false;
    this.el.hidden = false;
    this.button.setAttribute('aria-expanded', 'true');
    this.sliders.get('music')!.input.focus();
  }

  close(): void {
    if (!this.isOpen) return;
    this.el.hidden = true;
    this.backdrop.hidden = true;
    this.button.setAttribute('aria-expanded', 'false');
    if (this.previewTimer) { clearTimeout(this.previewTimer); this.previewTimer = null; }
    this.button.focus();
  }

  toggle(): void { if (this.isOpen) this.close(); else this.open(); }

  /** Puts the panel and the backdrop behind it on the page. */
  mount(host: HTMLElement): void { host.append(this.backdrop, this.el); }

  private queuePreview(): void {
    if (this.previewTimer) clearTimeout(this.previewTimer);
    this.previewTimer = setTimeout(() => { this.previewTimer = null; this.events.preview(); }, this.previewDelay);
  }

  /** The filled part of the track, up to the thumb. */
  private paint(input: HTMLInputElement): void {
    input.style.setProperty('--fill', `${Number(input.value)}%`);
  }
}

/**
 * Keeps the sound levels: a change is saved once changes pause (not on every step of a drag), and
 * anything still waiting is saved at once, waiting for the write, when the app closes.
 */
export class LevelSaver {
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private read: () => AudioLevels,
    private save: (l: AudioLevels) => void,
    private saveNow: (l: AudioLevels) => void,
    private delay = 400,
  ) {}

  schedule(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => { this.timer = null; this.save(this.read()); }, this.delay);
  }

  /** Saves a waiting change now; nothing when none is waiting. */
  flush(): void {
    if (!this.timer) return;
    clearTimeout(this.timer);
    this.timer = null;
    this.saveNow(this.read());
  }

  get pending(): boolean { return this.timer !== null; }
}
