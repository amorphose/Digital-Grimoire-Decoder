// Where you are in the grimoire, and the way back from each step. One transition runs at a
// time: while one is running, every other step and every Back waits its turn by being
// ignored, so a quick or held Esc can never skip a level, quit early or leave a scene half
// drawn.

interface Step {
  name: string;
  back: () => Promise<void>;
}

export class Navigation {
  private steps: Step[] = [];
  private running = false;

  /** True while a transition is running. */
  get busy(): boolean {
    return this.running;
  }

  /** How many steps in from the home scene you are. */
  get depth(): number {
    return this.steps.length;
  }

  /** How many steps lie below the first step with this name, or -1 when there is none. */
  depthOf(name: string): number {
    return this.steps.findIndex((s) => s.name === name);
  }

  get here(): string {
    return this.steps.at(-1)?.name ?? 'home';
  }

  /**
   * Runs a transition into a new step. `back` is how to undo it later. Returns false when
   * another transition is already running.
   */
  async go(name: string, run: () => Promise<void>, back: () => Promise<void>): Promise<boolean> {
    if (this.running) return false;
    this.running = true;
    try {
      await run();
      this.steps.push({ name, back });
      return true;
    } finally {
      this.running = false;
    }
  }

  /**
   * Runs a transition that changes what the current step shows without adding a level, such
   * as turning to another page: Back still undoes the step as a whole. Returns false when
   * another transition is running or there is no step to change.
   */
  async replace(name: string, run: () => Promise<void>): Promise<boolean> {
    if (this.running || this.here !== name) return false;
    this.running = true;
    try {
      await run();
      return true;
    } finally {
      this.running = false;
    }
  }

  /**
   * Steps back until only `depth` steps remain, one level at a time and as one transition,
   * so nothing else can start halfway. Returns false when a transition is already running.
   */
  async backTo(depth: number): Promise<boolean> {
    if (this.running) return false;
    this.running = true;
    try {
      while (this.steps.length > Math.max(0, depth)) {
        await this.steps.at(-1)!.back();
        this.steps.pop();
      }
      return true;
    } finally {
      this.running = false;
    }
  }

  /** Steps back one level. Returns 'home' when already at the home scene. */
  async back(): Promise<'done' | 'busy' | 'home'> {
    if (this.running) return 'busy';
    const step = this.steps.at(-1);
    if (!step) return 'home';
    this.running = true;
    try {
      await step.back();
      this.steps.pop();
      return 'done';
    } finally {
      this.running = false;
    }
  }
}
