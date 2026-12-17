/**
 * launchKick.ts - the view's small kick at each launch (owner, 2026-12-17: "a
 * slight screen shake or recoil on each launch"). Pure: the launches noted
 * (store/useSwarm.ts launchOne), the tunables and the time give the view's
 * tilt; scene/LaunchKick.tsx lays it over the camera for the frame only.
 *
 * Each missile is a quick kick up and a touch toward the launcher it left
 * from, rising over KICK_RISE_MS and dying away over `kickDecayMs`. The kicks
 * add up, then are eased under KICK_CAP_DEG, so at 20 a second the view sits a
 * fraction of a degree up with a small beat in it, never a blur. Reduced
 * motion: none (the scene leaves it out).
 */

export interface KickTuning {
  /** One launch's kick, degrees. */
  kickDeg: number
  /** How fast a kick dies away, ms (its time constant). */
  kickDecayMs: number
}

export const KICK_TUNING: Readonly<KickTuning> = { kickDeg: 0.2, kickDecayMs: 80 }
/** The most the kicks together ever tilt the view, degrees (the sideways part, half of it). */
export const KICK_CAP_DEG = 0.5
/** How long one kick takes to reach its height, ms. */
export const KICK_RISE_MS = 14
/** The sideways share of a kick, toward the launcher's side. */
export const KICK_SIDE = 0.35
/** The launches remembered: more than can still be felt at 20 a second. */
const KEPT = 24

const DEG = Math.PI / 180

/** The launches noted: when (performance.now) and from which side (1 right, -1 left). */
export class KickLog {
  readonly at = new Float64Array(KEPT).fill(-1e12)
  readonly side = new Int8Array(KEPT)
  private next = 0
  note(now: number, side: 1 | -1): void {
    this.at[this.next] = now
    this.side[this.next] = side
    this.next = (this.next + 1) % KEPT
  }
  clear(): void { this.at.fill(-1e12); this.next = 0 }
}

export interface Kick { pitch: number; yaw: number; live: boolean }

/** One kick's shape `age` ms after its launch, 0 to 1. */
export function kickShape(age: number, decayMs: number): number {
  if (age < 0) return 0
  return (1 - Math.exp(-age / KICK_RISE_MS)) * Math.exp(-age / Math.max(1, decayMs))
}

/** The view's tilt at `now`, radians: up (pitch) and toward the launchers (yaw); `live` while any kick still shows. */
export function kickAt(log: KickLog, now: number, t: Readonly<KickTuning> = KICK_TUNING, out: Kick = { pitch: 0, yaw: 0, live: false }): Kick {
  let up = 0, side = 0
  const span = 6 * Math.max(1, t.kickDecayMs)
  for (let i = 0; i < log.at.length; i++) {
    const age = now - log.at[i]
    if (age < 0 || age > span) continue
    const k = kickShape(age, t.kickDecayMs)
    up += k
    side += k * log.side[i]
  }
  const a = t.kickDeg * DEG, cap = KICK_CAP_DEG * DEG
  out.pitch = cap * Math.tanh((a * up) / cap)
  out.yaw = 0.5 * cap * Math.tanh((a * KICK_SIDE * side) / (0.5 * cap))
  out.live = up > 1e-3
  return out
}
