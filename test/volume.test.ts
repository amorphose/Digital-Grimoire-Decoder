// @vitest-environment happy-dom
// The sound menu: its sliders and switch showing the levels, a slider moving its group at once,
// the preview chime once a change settles (never while dragging), mute keeping the sliders, and
// opening and closing.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LevelSaver, VolumePanel, percent, type VolumeEvents } from '../src/volume';
import { DEFAULT_LEVELS, type SoundGroup } from '../src/engine/audio';

function make(levels = { ...DEFAULT_LEVELS }) {
  document.body.innerHTML = '<div id="controls"><button id="mute" type="button">♫</button></div><button id="under" type="button">Underneath</button>';
  const button = document.getElementById('mute')!;
  const calls: { level: [SoundGroup, number][]; mute: boolean[]; preview: number; changed: number } = { level: [], mute: [], preview: 0, changed: 0 };
  const events: VolumeEvents = {
    level: (g, v) => calls.level.push([g, v]),
    mute: (m) => calls.mute.push(m),
    preview: () => { calls.preview++; },
    changed: () => { calls.changed++; },
  };
  const panel = new VolumePanel(document, button, levels, events);
  panel.mount(document.body);
  button.addEventListener('click', () => panel.toggle());
  const slider = (g: SoundGroup) => document.getElementById(`sp-${g}`) as HTMLInputElement;
  const valueOf = (g: SoundGroup) => slider(g).closest('.sp-row')!.querySelector('.sp-value')!.textContent;
  const muteBox = () => panel.el.querySelector('.sp-mute input') as HTMLInputElement;
  return { panel, button, calls, slider, valueOf, muteBox };
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe('the sound menu', () => {
  it('has Music, Ambience and Sound effects sliders, each with its percentage, and a mute switch', () => {
    const m = make({ music: 0.5, ambience: 1, effects: 0.25, muted: false });
    const names = [...m.panel.el.querySelectorAll('.sp-label')].map((l) => l.textContent?.trim());
    expect(names).toEqual(['♪Music', '≋Ambience', '✧Sound effects']);
    expect(m.slider('music').value).toBe('50');
    expect(m.valueOf('music')).toBe('50%');
    expect(m.valueOf('ambience')).toBe('100%');
    expect(m.valueOf('effects')).toBe('25%');
    expect(m.muteBox().checked).toBe(false);
    expect(m.panel.el.querySelector('.sp-mute')!.textContent).toBe('Mute all audio');
    expect(m.panel.el.getAttribute('role')).toBe('dialog');
  });

  it('shows whole percents, kept between 0 and 100', () => {
    expect(percent(0.456)).toBe('46%');
    expect(percent(-1)).toBe('0%');
    expect(percent(3)).toBe('100%');
  });

  it('opens and closes from the ♫ button, its × and the backdrop', () => {
    const m = make();
    expect(m.panel.isOpen).toBe(false);
    m.button.click();
    expect(m.panel.isOpen).toBe(true);
    expect(m.button.getAttribute('aria-expanded')).toBe('true');
    expect(document.activeElement).toBe(m.slider('music'));
    m.button.click();
    expect(m.panel.isOpen).toBe(false);
    expect(document.activeElement).toBe(m.button);
    m.panel.open();
    (m.panel.el.querySelector('.sp-close') as HTMLButtonElement).click();
    expect(m.panel.isOpen).toBe(false);
    m.panel.open();
    document.getElementById('sound-backdrop')!.dispatchEvent(new Event('pointerdown', { bubbles: true, cancelable: true }));
    expect(m.panel.isOpen).toBe(false);
    expect(document.getElementById('sound-backdrop')!.hidden).toBe(true);
  });

  it('a slider moves its own group at once, while it is dragged, and asks for the level to be kept', () => {
    const m = make();
    const s = m.slider('ambience');
    s.value = '40';
    s.dispatchEvent(new Event('input'));
    expect(m.calls.level).toEqual([['ambience', 0.4]]);
    expect(m.valueOf('ambience')).toBe('40%');
    expect(m.calls.changed).toBe(1);
  });

  it('the sound effects slider chimes once a change settles, never while dragging', () => {
    const m = make();
    const s = m.slider('effects');
    for (const v of ['90', '70', '50', '30']) { s.value = v; s.dispatchEvent(new Event('input')); }
    vi.advanceTimersByTime(1000);
    expect(m.calls.preview).toBe(0); // dragging: input only
    s.dispatchEvent(new Event('change')); // let go
    vi.advanceTimersByTime(300);
    expect(m.calls.preview).toBe(1);
    // Arrow keys: a change with each press, one chime after they pause.
    for (let i = 0; i < 5; i++) { s.dispatchEvent(new Event('change')); vi.advanceTimersByTime(100); }
    expect(m.calls.preview).toBe(1);
    vi.advanceTimersByTime(300);
    expect(m.calls.preview).toBe(2);
  });

  it('the music and ambience sliders never chime', () => {
    const m = make();
    for (const g of ['music', 'ambience'] as const) m.slider(g).dispatchEvent(new Event('change'));
    vi.advanceTimersByTime(1000);
    expect(m.calls.preview).toBe(0);
  });

  it('closing cancels a chime still waiting', () => {
    const m = make();
    m.panel.open();
    m.slider('effects').dispatchEvent(new Event('change'));
    m.panel.close();
    vi.advanceTimersByTime(1000);
    expect(m.calls.preview).toBe(0);
  });

  it('the switch mutes and unmutes; muting keeps every slider where it was', () => {
    const m = make({ music: 0.3, ambience: 0.6, effects: 0.9, muted: false });
    m.muteBox().checked = true;
    m.muteBox().dispatchEvent(new Event('change'));
    expect(m.calls.mute).toEqual([true]);
    m.panel.setMuted(true);
    expect(m.panel.el.classList.contains('muted')).toBe(true);
    expect([m.slider('music').value, m.slider('ambience').value, m.slider('effects').value]).toEqual(['30', '60', '90']);
    m.panel.setMuted(false); // M pressed: the switch follows
    expect(m.muteBox().checked).toBe(false);
  });

  it('starts from saved levels with mute on', () => {
    const m = make({ music: 1, ambience: 0, effects: 0.5, muted: true });
    expect(m.muteBox().checked).toBe(true);
    expect(m.valueOf('ambience')).toBe('0%');
  });
});

describe('the sound menu keeps the keyboard', () => {
  const press = (key: string, shiftKey = false) => {
    const e = new KeyboardEvent('keydown', { key, shiftKey, bubbles: true, cancelable: true });
    (document.activeElement ?? document.body).dispatchEvent(e);
    return e;
  };
  const focused = () => (document.activeElement as HTMLElement).id || (document.activeElement as HTMLElement).className || (document.activeElement as HTMLElement).tagName;

  it('Tab goes round its own controls and never out of it', () => {
    const m = make();
    m.panel.open();
    const seen: string[] = [focused()];
    for (let i = 0; i < 5; i++) { expect(press('Tab').defaultPrevented).toBe(true); seen.push(focused()); }
    expect(seen).toEqual(['sp-music', 'sp-ambience', 'sp-effects', 'INPUT', 'sp-close', 'sp-music']);
    expect(m.panel.el.contains(document.activeElement)).toBe(true);
  });

  it('Shift+Tab goes round the other way', () => {
    const m = make();
    m.panel.open();
    press('Tab', true);
    expect(focused()).toBe('sp-close');
    press('Tab', true);
    expect(m.muteBox()).toBe(document.activeElement);
  });

  it('focus that lands underneath while it is open comes straight back; closed, it goes to the ♫ button', () => {
    const m = make();
    m.panel.open();
    const under = document.getElementById('under') as HTMLButtonElement;
    let pressed = 0;
    under.addEventListener('click', () => { pressed++; });
    under.focus();
    expect(document.activeElement).toBe(m.slider('music'));
    press('Enter');
    expect(pressed).toBe(0);
    m.panel.close();
    expect(document.activeElement).toBe(m.button);
    under.focus();
    expect(document.activeElement).toBe(under); // closed: nothing held
  });
});

describe('keeping the levels', () => {
  it('saves once changes pause, not on every step', () => {
    const saved: unknown[] = []; const now: unknown[] = [];
    let level = 0.5;
    const k = new LevelSaver(() => ({ music: level, ambience: 1, effects: 1, muted: false }), (l) => saved.push(l), (l) => now.push(l));
    for (const v of [0.4, 0.3, 0.2]) { level = v; k.schedule(); vi.advanceTimersByTime(100); }
    expect(saved).toEqual([]);
    vi.advanceTimersByTime(400);
    expect(saved).toEqual([{ music: 0.2, ambience: 1, effects: 1, muted: false }]);
    expect(now).toEqual([]);
    expect(k.pending).toBe(false);
  });

  it('a change still waiting is saved at once, and waited for, when the app closes; once only', () => {
    const saved: unknown[] = []; const now: unknown[] = [];
    const k = new LevelSaver(() => ({ music: 1, ambience: 1, effects: 1, muted: true }), (l) => saved.push(l), (l) => now.push(l));
    k.schedule();
    expect(k.pending).toBe(true);
    k.flush();
    expect(now).toEqual([{ music: 1, ambience: 1, effects: 1, muted: true }]);
    vi.advanceTimersByTime(1000);
    expect(saved).toEqual([]);
    k.flush();
    expect(now).toHaveLength(1);
  });

  it('nothing waiting: closing saves nothing', () => {
    const now: unknown[] = [];
    const k = new LevelSaver(() => ({ ...DEFAULT_LEVELS }), () => {}, (l) => now.push(l));
    k.flush();
    expect(now).toEqual([]);
  });
});
