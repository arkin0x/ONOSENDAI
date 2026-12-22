/**
 * framePacer.ts: a fixed frame rate for the main view, evenly spaced, for the
 * 24/7 stream (lib/tv/broadcast BROADCAST_FPS; arkinox, 2026-12-19).
 *
 * The stream's page drew every frame its virtual display offered, 60 a second,
 * while the encoder keeps 30. Half the GPU's work was thrown away, and on the
 * streamer's integrated chip the page managed only about 25 new pictures a
 * second, fewer under load, so frames repeated unevenly and the stream looked
 * jumpy (stream measurement, 2026-12-19). Drawing exactly 30, one on every
 * other display frame, gives each captured frame a new picture for half the work.
 *
 * Frames are kept on a grid of 1/fps s: a display frame draws when it reaches
 * the next point on the grid, less a fifth of a frame of slack, so a 60 Hz
 * display's frame landing a little early is not skipped and a 30 fps cap on it
 * draws every other one. Each draw moves the grid on by one frame, so a display
 * whose rate does not divide evenly still averages the rate asked for. A tab
 * hidden for a while, or a frame that came late, does not leave the grid behind
 * to be caught up with frames close together: the grid starts again from the
 * frame drawn.
 *
 * No browser here, so a test can hold the rules. Scene/frameDriver.tsx applies them.
 */

/** How early a frame may land and still draw, as a share of the pacer's frame. */
const SLACK = 0.2

export class FramePacer {
  /** The pacer's frame, ms. */
  readonly frameMs: number
  private readonly slackMs: number
  private next = -Infinity

  /** `fps`: the most frames a second drawn. */
  constructor(fps: number) {
    this.frameMs = 1000 / fps
    this.slackMs = this.frameMs * SLACK
  }

  /** Whether to draw the display frame at `now` (ms, the display's clock). */
  shouldDraw(now: number): boolean {
    if (now < this.next - this.slackMs) return false
    const next = this.next + this.frameMs
    // Behind (the first frame, a hidden tab, a late frame): the grid starts again here, with no frames to catch up.
    this.next = next < now + this.frameMs - this.slackMs ? now + this.frameMs : next
    return true
  }
}
