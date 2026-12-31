/**
 * ignition.ts - the start on getting on (owner, 2026-12-31: "when you first get on the bike, the key turns and the
 * button is pressed and lights up and the bike roars to life"), for a kind with one (shipDef.ts ShipKind ignition):
 * from the moment you sit in, the key turns over `keyS`, the button goes in at `pressAt` for `pressS` and lights, and
 * the engine runs from `runAt` (seconds). The throttle may be moved all the while; ACCEL waits for the engine. Every
 * time you get on.
 */

export interface IgnitionDef { keyS: number; pressAt: number; pressS: number; runAt: number }

/** When the last start began (performance.now ms), and its kind's timings; none outside a seat that has one. */
/** `hold`: a moment of the start to show still, in seconds (for pictures of it); null in play. */
export const ignition: { since: number; def: IgnitionDef | null; hold: number | null } = { since: Number.NEGATIVE_INFINITY, def: null, hold: null }

const now = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now())

export function ignite(def: IgnitionDef | undefined, at: number = now()): void {
  ignition.def = def ?? null
  ignition.since = def ? at : Number.NEGATIVE_INFINITY
}

/** Seconds since the start began; Infinity with none. */
export function ignitionS(at: number = now()): number {
  if (!ignition.def) return Number.POSITIVE_INFINITY
  return ignition.hold ?? Math.max(0, (at - ignition.since) / 1000)
}

/** Whether the engine runs: always for a kind with no start. */
export function engineRunning(at: number = now()): boolean {
  return !ignition.def || ignitionS(at) >= ignition.def.runAt
}

/** Where the start stands at `t` seconds: the key's turn 0 to 1 (eased), the button's travel in 0 to 1, its light 0 to 1. */
export function ignitionPose(t: number, d: IgnitionDef): { key: number; press: number; lit: number } {
  const s = (x: number): number => { const c = Math.min(1, Math.max(0, x)); return c * c * (3 - 2 * c) }
  const key = s(t / d.keyS)
  // In and held a little in: all the way at pressAt + pressS / 2, back to a third by pressAt + pressS.
  const u = (t - d.pressAt) / d.pressS
  const press = u <= 0 ? 0 : u < 0.5 ? s(u * 2) : 1 - 0.67 * s((u - 0.5) * 2)
  const lit = s((t - d.pressAt - d.pressS * 0.3) / 0.15)
  return { key, press, lit }
}
