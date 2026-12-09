// The flight's math, kept apart from drawing so it is tested without Pixi: the cameras at
// each end (the push-in's last view, and the sky's view fitted to the screen), the path
// between them, each layer's slide by its depth, the moon's glide, the push-in's even zoom, the
// window stars' fade, and the one skip a flight takes.
import type { FlightDef, Rect, VistaDef } from './types';
import { fitScene } from './fit';

/** A vista camera: the vista point at the middle of the screen, and screen pixels per vista pixel. */
export interface Cam { cx: number; cy: number; s: number }

/** Where a vista layer, the moon and the window's stars are for one moment of the flight. */
export interface FlightPose {
  cam: Cam;
  /** Each layer's slide from its place at home, in vista pixels, by layer id. */
  shift: Record<string, [number, number]>;
  moon: { x: number; y: number; size: number } | null;
}

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

/** The vista camera that shows what a scene's world transform shows: the hand-off from the push-in. */
export function homeCam(world: { scale: number; x: number; y: number }, vista: Pick<VistaDef, 'at' | 'scale'>, screen: [number, number]): Cam {
  const s = world.scale * vista.scale;
  return {
    s,
    cx: (screen[0] / 2 - world.x - world.scale * vista.at[0]) / s,
    cy: (screen[1] / 2 - world.y - world.scale * vista.at[1]) / s,
  };
}

/** The vista camera of the sky's view, fitted to the screen as a scene is. */
export function endCam(view: FlightDef['view'], screen: [number, number]): Cam {
  const v = fitScene(screen[0], screen[1], view.size, view.core);
  return { s: v.scale, cx: (screen[0] / 2 - v.x) / v.scale, cy: (screen[1] / 2 - v.y) / v.scale };
}

/** The camera between two, `e` of the way (0 to 1): the centre moves evenly, the scale geometrically. */
export function camBetween(a: Cam, b: Cam, e: number): Cam {
  return { cx: lerp(a.cx, b.cx, e), cy: lerp(a.cy, b.cy, e), s: Math.exp(lerp(Math.log(a.s), Math.log(b.s), e)) };
}

/** The container transform that shows a camera on a screen: its position and scale. */
export function camTransform(c: Cam, screen: [number, number]): { x: number; y: number; scale: number } {
  return { x: screen[0] / 2 - c.cx * c.s, y: screen[1] / 2 - c.cy * c.s, scale: c.s };
}

/** The rectangle of the vista a camera shows on a screen. */
export function camRect(c: Cam, screen: [number, number]): Rect {
  const w = screen[0] / c.s, h = screen[1] / c.s;
  return { x: c.cx - w / 2, y: c.cy - h / 2, w, h };
}

/** Eases in only: starts gently and arrives still moving (the push-in, which runs straight on into the rise). */
export function easeIn(t: number): number {
  const k = Math.min(1, Math.max(0, t));
  return 1 - Math.cos((k * Math.PI) / 2);
}

/** Eases out only: leaves already moving and settles gently (the rise, taking over from the push-in). */
export function easeOut(t: number): number {
  const k = Math.min(1, Math.max(0, t));
  return 1 - Math.pow(1 - k, 3);
}

/**
 * The flight's pose at k (0 = the hand-off from the push-in, 1 = the sky's view), from the
 * hand-off camera `start`. A layer of depth d slides (d - 1) times as far as the camera moves,
 * the other way, so nearer layers fall away faster; the moon glides from its window place to
 * its place in the sky. Computed afresh from the screen every frame, so a resize keeps the path.
 */
export function flightPose(vista: VistaDef, flight: FlightDef, k: number, screen: [number, number], start: Cam): FlightPose {
  // The rise leaves moving, as the push-in arrives, so the camera never lingers at the hand-off.
  const e = easeOut(k);
  const end = endCam(flight.view, screen);
  const cam = camBetween(start, end, e);
  const shift: Record<string, [number, number]> = {};
  for (const l of vista.layers) {
    const d = flight.depths?.[l.id] ?? 1;
    shift[l.id] = [(d - 1) * (start.cx - cam.cx), (d - 1) * (start.cy - cam.cy)];
  }
  let moon: FlightPose['moon'] = null;
  if (vista.moon) {
    const to = flight.moon ?? { at: vista.moon.at, size: vista.moon.size };
    moon = {
      x: lerp(vista.moon.at[0], to.at[0], e),
      y: lerp(vista.moon.at[1], to.at[1], e),
      size: Math.exp(lerp(Math.log(vista.moon.size), Math.log(to.size), e)),
    };
  }
  return { cam, shift, moon };
}

/** How far the push-in has come (0 to 1) when the camera's zoom is `z` of `zoom`, measured as the eye does: by doublings. */
export function zoomProgress(z: number, zoom: number): number {
  return zoom <= 1 ? 1 : Math.min(1, Math.max(0, Math.log(Math.max(1, z)) / Math.log(zoom)));
}

/**
 * The scene camera's push-in amount (its p) for t of the push (0 to 1): a zoom that grows evenly
 * to the eye, starting gently and still moving at the hand-off.
 */
export function pushAmount(t: number, zoom: number): number {
  if (zoom <= 1) return easeIn(t);
  return (Math.pow(zoom, easeIn(t)) - 1) / (zoom - 1);
}

/** How bright the window's own stars are at push progress q (0 to 1), fading over `fade`. */
export function windowStars(q: number, fade: [number, number] = [0.25, 0.7]): number {
  const t = Math.min(1, Math.max(0, (q - fade[0]) / Math.max(1e-6, fade[1] - fade[0])));
  return 1 - t * t * (3 - 2 * t);
}

/**
 * The skip of a running flight: a click or Esc while a flight runs jumps it to its end, once;
 * further presses during that flight are taken and ignored, never queued as a Back.
 */
export class FlightSkip {
  private running = false;
  private skipped = false;
  private settleUntil = -Infinity;

  /**
   * `grace`: after a skipped flight lands, presses are swallowed until there has been a pause of
   * this long between them, so Esc pressed over and over to skip can't run on into a Back (or
   * quit the app at home).
   */
  constructor(private now: () => number = () => performance.now(), private grace = 500) {}

  begin(): void { this.running = true; this.skipped = false; this.settleUntil = -Infinity; }
  end(): void {
    if (this.running && this.skipped) this.settleUntil = this.now() + this.grace;
    this.running = false;
    this.skipped = false;
  }

  /** True when the press is taken: by a running flight (it skips the first time), or by the pause after a skipped one. */
  press(): boolean {
    if (!this.running) {
      const now = this.now();
      if (now >= this.settleUntil) return false;
      this.settleUntil = now + this.grace; // still pressing: wait for a pause
      return true;
    }
    this.skipped = true;
    return true;
  }

  get active(): boolean { return this.running; }
  get skipping(): boolean { return this.running && this.skipped; }
}
