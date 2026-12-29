/**
 * splay.ts - the Brawler's launchers flip up while LAUNCH is held (owner, 2026-12-29, round 9: "the swarm pods could
 * flip up and back about 100deg and launch the missiles slightly-backward-up and outward from the sides of the cockpit.
 * that would match the profile of the launch that the swarm pod kinda has when using it in first person"). Held (the
 * warm-up and the barrage, store/useSwarm.ts), each launcher turns up and back about FLIP.pitch round a hinge at its
 * mount on the cockpit's side, and leans out by FLIP.out, so its tubes point up, a little back and outward; let go, it
 * comes back to rest, its cyan rings in sight again. Eased both ways over SPLAY_MS, from wherever it is, so a hold let
 * go half way turns back from there. From the seat and from outside alike (model.ts launcherMatrix): a missile leaves
 * along the tube as it points at that moment (launch.ts brawlerLaunch), and flies the swarm pod's own peel-back sweep
 * out of it before it turns for its target (lib/swarm/swarmFlight.ts planFlight, lead 'sweep').
 *
 * (Round 8 swung them out a little, about parallel with the nose; round 9 replaced that with the flip.)
 *
 * Pure: no store, no three. Its own clock is the caller's (performance.now, ms).
 */

/** One flip, up or back down, ms (owner: about 0.3 to 0.4 s). */
export const SPLAY_MS = 350

/**
 * The flip, the right launcher's (the left is its mirror): flipped, its nose (the tubes' way) stands `pitch` degrees up
 * from the ship's nose, past straight up so a little back, leaned `out` degrees outward; it turns round `hinge`, a
 * point of its own frame (ship units) at its inner side, low and toward its back, where it meets the cockpit.
 */
export const FLIP = { pitch: 100, out: 22, hinge: [-0.42, -0.34, 0.95] } as const

/** The flip's state: its progress (0 at rest, 1 flipped) at `at` and which way it is going since. */
export const launcherSplay = { from: 0, at: 0, out: false }

const clamp01 = (x: number): number => (Number.isFinite(x) ? Math.min(1, Math.max(0, x)) : 0)

/** The flip's progress at `now`, 0 to 1 (linear in time). */
function progress(now: number): number {
  const s = launcherSplay
  const d = (Number.isFinite(now) ? now - s.at : 0) / SPLAY_MS
  return clamp01(s.from + (s.out ? d : -d))
}

/** LAUNCH held (true) or let go (false) at `now`: the launchers flip that way from where they are. */
export function holdSplay(out: boolean, now: number): void {
  if (out === launcherSplay.out) return
  launcherSplay.from = progress(now)
  launcherSplay.at = Number.isFinite(now) ? now : 0
  launcherSplay.out = out
}

/** How far the launchers are flipped at `now`, 0 at rest to 1 flipped, eased in and out. */
export function splayAt(now: number): number {
  const p = progress(now)
  return p * p * (3 - 2 * p)
}

/** At rest, for tests and a new ship. */
export function resetSplay(): void { launcherSplay.from = 0; launcherSplay.at = 0; launcherSplay.out = false }
