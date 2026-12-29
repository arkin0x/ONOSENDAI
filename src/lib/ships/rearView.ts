/**
 * rearView.ts - the rear view, the same for every ship (owner, 2026-12-28): from VIEW behind the ship, flying backward
 * at FULL reverse speed swings the camera round in FRONT of the ship, looking back past it, so you see where you are
 * going and the ship's front; once you are no longer at full reverse it swings back behind. Written once here and in
 * scene/followCam.ts (FollowFrame swing), which turns the camera's arm about the pilot's up by half a turn times the
 * swing, so the arm's own cast keeps it out of walls as it always does. First person never swings: only VIEW behind
 * you asks (scene/Scene.tsx).
 *
 * The numbers are lib/followSettings.ts REAR_VIEW (coordinator's defaults: a 0.6 s eased swing, 0.4 s at full reverse
 * before it, 0.5 s after before it swings back). A kind's own distance in front, if it ever needs one: outside.ts
 * ShipOutsideLook rearShare.
 */

import { REAR_VIEW } from '../followSettings'
import type { ShipKind } from './shipDef'
import type { ShipFlight } from './flight'

/**
 * The fastest a kind backs, gibsons a second: a kind with an analog band backs on it, to its top (shipDef.ts analog:
 * the first step's speed); every other on its thrusters. Never more than the drive allows now (an empty tank: `cap`).
 */
export function reverseTop(kind: Pick<ShipKind, 'analog' | 'steps' | 'thrust'>, cap = Infinity): number {
  const top = kind.analog ? kind.steps[1] ?? 0 : kind.thrust
  return Math.max(0, Math.min(top, cap))
}

/** Whether the flight is at full reverse: back thrust held and backing at REAR_VIEW.share of the kind's top or more. */
export function atFullReverse(kind: Pick<ShipKind, 'analog' | 'steps' | 'thrust'>, f: Pick<ShipFlight, 'reverse' | 'forward'>, cap = Infinity): boolean {
  const top = reverseTop(kind, cap)
  return !!f.reverse && top > 0 && -(f.forward ?? 0) >= top * REAR_VIEW.share
}

/**
 * Whether the camera may swing at all: seated, VIEW behind you, and the ship free to fly. A ship held by its WORK PAD
 * (lib/ships/drive.ts frozen: it cannot thrust) never swings it; stood on the pad you are not seated, so neither.
 */
export function rearMaySwing(seated: boolean, behind: boolean, frozen: boolean): boolean {
  return seated && behind && !frozen
}

const smooth01 = (t: number): number => t * t * (3 - 2 * t)

/** The swing as it eases: 0 behind the ship, 1 in front of it. One a camera. */
export class RearSwing {
  /** How far along the swing is, 0 to 1, before easing. */
  private along = 0
  private toward = 0
  private held = 0
  private free = 0

  /**
   * A frame, `dt` seconds on: `full` whether the ship is at full reverse, `on` whether the camera may swing at all
   * (seated, VIEW behind you). Off, it is behind at once. Returns the swing, eased, 0 to 1.
   */
  frame(dt: number, full: boolean, on: boolean): number {
    if (!on) { this.reset(); return 0 }
    const t = Number.isFinite(dt) && dt > 0 ? dt : 0
    if (full) { this.held += t; this.free = 0; if (this.held >= REAR_VIEW.waitS) this.toward = 1 }
    else { this.free += t; this.held = 0; if (this.free >= REAR_VIEW.backS) this.toward = 0 }
    const step = t / REAR_VIEW.swingS
    this.along = this.toward > this.along ? Math.min(this.toward, this.along + step) : Math.max(this.toward, this.along - step)
    return smooth01(this.along)
  }

  /** The swing now, eased. */
  get share(): number { return smooth01(this.along) }

  reset(): void { this.along = 0; this.toward = 0; this.held = 0; this.free = 0 }
}

/** The one there is (scene/Scene.tsx). */
export const rearSwing = new RearSwing()
