// One overlay at a time over a scene: a stone tablet or a body card in the sky. It owns the
// overlay's whole life (opening, open, closing) so that nothing underneath can be reached while
// any of it runs, a second overlay is never made, Esc and Back close it before they mean
// anything else, keyboard focus moves into it and back out, and tearing it down mid-animation
// leaves nothing behind. What the overlay looks like and how it moves is the piece's own.

/** What an overlay is: its element (already in the host), and how it comes and goes. */
export interface OverlayPiece {
  el: HTMLElement;
  /** Where keyboard focus goes when it opens. */
  focus: HTMLElement;
  /** Plays the entrance; resolves at its end (at once once `finish` is called). */
  enter(): Promise<void>;
  /** Jumps the entrance to its end. */
  finish(): void;
  /** Plays the exit; resolves at its end. */
  leave(): Promise<void>;
  /** Places it again for the screen as it is now. */
  layout?(): void;
  /** Removes everything it added: elements, listeners, timers. */
  dispose(): void;
}

export type OverlayState = 'none' | 'opening' | 'open' | 'closing';

const FOCUSABLE = 'a[href], [role="link"][tabindex], button:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';

export class OverlayHost {
  private piece: OverlayPiece | null = null;
  private _state: OverlayState = 'none';
  private opener: HTMLElement | null = null;
  private closing: Promise<void> | null = null;
  private wantClose = false;
  private _suspended = false;
  private readonly onResize = () => this.piece?.layout?.();
  private readonly onKey = (e: KeyboardEvent) => this.trapTab(e);

  /** `blocked` is told when the scene underneath must ignore the pointer (true) and when it may again (false). */
  constructor(readonly host: HTMLElement, private blocked: (on: boolean) => void) {}

  get state(): OverlayState { return this._state; }
  /** Whether an overlay is anywhere in its life: the scene underneath is blocked throughout. */
  get active(): boolean { return this._state !== 'none'; }

  /**
   * Opens an overlay made by `make`, unless one is already in its life (then nothing happens and
   * this answers false). `opener` gets the focus back when it closes.
   */
  open(make: () => OverlayPiece, opener: HTMLElement | null = null): boolean {
    if (this._state !== 'none') return false;
    this._state = 'opening';
    this.blocked(true);
    this.opener = opener;
    this.wantClose = false;
    let piece: OverlayPiece;
    try { piece = make(); } catch (err) {
      console.warn('[overlay] could not open:', err);
      this._state = 'none';
      this.blocked(false);
      return false;
    }
    this.piece = piece;
    window.addEventListener('resize', this.onResize);
    piece.el.addEventListener('keydown', this.onKey);
    void piece.enter().then(() => {
      if (this.piece !== piece || this._state !== 'opening') return;
      this._state = 'open';
      try { piece.focus.focus({ preventScroll: true }); } catch { /* gone */ }
      if (this.wantClose) void this.close();
    });
    // Focus moves in at once, so keys go to the overlay even while it rises.
    try { piece.focus.focus({ preventScroll: true }); } catch { /* not focusable yet */ }
    return true;
  }

  /**
   * Esc or Back while an overlay is in its life: closes it (an entrance first jumps to its end),
   * and answers true so nothing else acts on the key. During the exit it is simply swallowed.
   */
  escape(): boolean {
    if (this._state === 'none') return false;
    if (this._state === 'opening') { this.wantClose = true; this.piece?.finish(); return true; }
    if (this._state === 'open') void this.close();
    return true;
  }

  /** Closes the open overlay (no-op unless it is open). */
  close(): Promise<void> {
    if (this._state !== 'open' || !this.piece) return this.closing ?? Promise.resolve();
    const piece = this.piece;
    this._state = 'closing';
    this.closing = piece.leave().then(() => this.end(piece, true));
    return this.closing;
  }

  /**
   * Sets the overlay aside while something opens over it (the reader, from a link in it): it
   * stays where it is, exactly as it was (its scroll, its card), but takes no pointer, keys or
   * focus until it is resumed, when focus goes back to `back` (the link) if it is still there.
   */
  suspend(on: boolean, back: HTMLElement | null = null): void {
    this._suspended = on;
    const el = this.piece?.el;
    if (!el) return;
    el.inert = on;
    el.classList.toggle('suspended', on);
    if (on) { if (document.activeElement instanceof HTMLElement && el.contains(document.activeElement)) document.activeElement.blur(); return; }
    const to = back && back.isConnected && el.contains(back) ? back : this.piece!.focus;
    try { to.focus({ preventScroll: true }); } catch { /* gone */ }
  }

  /** Whether the overlay is set aside under something else. */
  get suspended(): boolean { return this._suspended && this._state !== 'none'; }

  /** Tears down whatever is there at once, mid-animation or not (the scene is going away). */
  destroy(): void {
    if (this.piece) this.end(this.piece, false);
  }

  private end(piece: OverlayPiece, restoreFocus: boolean): void {
    if (this.piece !== piece) return;
    window.removeEventListener('resize', this.onResize);
    piece.el.removeEventListener('keydown', this.onKey);
    try { piece.dispose(); } catch (err) { console.warn('[overlay] dispose failed:', err); }
    this.piece = null;
    this.closing = null;
    this._state = 'none';
    this._suspended = false;
    this.blocked(false);
    const back = this.opener;
    this.opener = null;
    if (restoreFocus) {
      if (back && back.isConnected) back.focus({ preventScroll: true });
      else if (document.activeElement instanceof HTMLElement && this.host.contains(document.activeElement)) document.activeElement.blur();
    }
  }

  /** Keeps Tab inside the overlay. */
  private trapTab(e: KeyboardEvent): void {
    if (e.key !== 'Tab' || !this.piece) return;
    const items = [...this.piece.el.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => x.offsetParent !== null || x === this.piece!.focus);
    const all = [this.piece.focus, ...items.filter((x) => x !== this.piece!.focus)];
    const i = all.indexOf(document.activeElement as HTMLElement);
    e.preventDefault();
    const next = all[(i + (e.shiftKey ? -1 : 1) + all.length) % all.length];
    next?.focus({ preventScroll: false });
  }
}

/**
 * An overlay being made ready before it can open (the report waits for its small chart). Each
 * request takes a token; cancelling (Esc, Back, leaving the sky) spends it, so work that ends
 * after it was cancelled answers `null` and opens nothing. Only the latest request counts.
 */
export class Preparing {
  private token = 0;
  private busy = false;

  /** Whether a request is waiting now. */
  get active(): boolean { return this.busy; }

  /** Runs `work`; answers its result wrapped, or null if it was cancelled (or overtaken) meanwhile. */
  async run<T>(work: () => Promise<T>): Promise<{ value: T } | null> {
    const mine = ++this.token;
    this.busy = true;
    try {
      const value = await work();
      return mine === this.token ? { value } : null;
    } finally {
      if (mine === this.token) this.busy = false;
    }
  }

  /** Cancels the waiting request; answers whether there was one. */
  cancel(): boolean {
    if (!this.busy) return false;
    this.token++;
    this.busy = false;
    return true;
  }
}
