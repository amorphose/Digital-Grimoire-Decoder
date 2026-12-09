// The sound of the flight to the sky and back. Going up, the flight's sound starts as the push
// through the window begins, and the room's ambience fades out over that same push, so the one
// crosses into the other; coming back, the ambience waits, then fades in over the push back in
// through the window. The crossings take the flight's own push times, never a number of their own.
import type { SoundHandle } from './audio';

/** A skipped flight's sound fades out this fast. */
export const SKIP_FADE_MS = 200;
/** After a skipped flight home, the room's ambience comes back over this long. */
export const SKIP_RESTORE_MS = 300;

export interface FlightAudioHost {
  start(name: string | undefined): SoundHandle | null;
  fadeOutAmbience(ms: number): void;
  resumeAmbience(ms: number): void;
}

export class FlightAudio {
  private sound: SoundHandle | null = null;

  constructor(private audio: FlightAudioHost) {}

  /** The flight up begins: its sound plays, and the ambience fades out over the push (`crossMs`). */
  up(name: string | undefined, crossMs: number): void {
    this.cut();
    this.sound = this.audio.start(name);
    this.audio.fadeOutAmbience(crossMs);
  }

  /** The flight up has landed (or been skipped to its end): a skip cuts the rest of its sound. */
  arrived(skipped: boolean): void {
    if (!skipped) return;
    this.cut();
    this.audio.fadeOutAmbience(SKIP_FADE_MS);
  }

  /** The flight back begins: whatever is left of the flight up is cut, and its own sound plays. */
  back(name: string | undefined): void {
    this.cut();
    this.sound = this.audio.start(name);
  }

  /** Back in through the window: the ambience fades back in over the push (`crossMs`). */
  reenter(crossMs: number): void {
    this.audio.resumeAmbience(crossMs);
  }

  /**
   * Home again, however the flight ended: a skip cuts the rest of its sound, and the ambience is
   * brought back if it isn't already on its way (taking over a fade under way where it is).
   */
  home(skipped: boolean): void {
    if (skipped) this.cut();
    this.audio.resumeAmbience(SKIP_RESTORE_MS);
  }

  /** Cuts whatever flight sound is still playing. */
  cut(): void {
    this.sound?.stop(SKIP_FADE_MS);
    this.sound = null;
  }
}
