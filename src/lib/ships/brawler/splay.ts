/**
 * splay.ts - the Brawler's launchers swing outward while LAUNCH is held (owner, 2026-12-29: "angle the swarm pod
 * launchers when you hold the button and it's warming up for launch. We tilt them outward so that we get a more normal
 * launch trajectory. Then when you let go of launch they angle back inward to the resting position"). Held (the
 * warm-up and the barrage, store/useSwarm.ts), both launchers turn about their mounts to SPLAY's angles, about parallel
 * with the ship's nose; let go, they come back to rest. Eased both ways over SPLAY_MS, from wherever they are, so a
 * hold let go half way turns back from there. From the seat and from outside alike (model.ts launcherMatrix): a
 * missile leaves along the tube as it points at that moment (launch.ts brawlerLaunch), and its leaving is drawn
 * through the launcher as it was when it left (scene/SwarmFx.tsx, the path's splay).
 *
 * Pure: no store, no three. Its own clock is the caller's (performance.now, ms).
 */

/** One swing, out or back, ms. */
export const SPLAY_MS = 400

/**
 * Where the launchers point when swung out, degrees, as the model's toe (in, + ) and tilt (nose up, +): a hair outward
 * of the nose, and the nose lifted to at most SPLAY.tilt down (the seat's launchers rest well nose down; outside they
 * rest nearly level and keep that).
 */
export const SPLAY = { toe: -3, tilt: -12 } as const

/** The swing's state: its progress (0 at rest, 1 out) at `at` and which way it is going since. */
export const launcherSplay = { from: 0, at: 0, out: false }

const clamp01 = (x: number): number => (Number.isFinite(x) ? Math.min(1, Math.max(0, x)) : 0)

/** The swing's progress at `now`, 0 to 1 (linear in time). */
function progress(now: number): number {
  const s = launcherSplay
  const d = (Number.isFinite(now) ? now - s.at : 0) / SPLAY_MS
  return clamp01(s.from + (s.out ? d : -d))
}

/** LAUNCH held (true) or let go (false) at `now`: the launchers swing that way from where they are. */
export function holdSplay(out: boolean, now: number): void {
  if (out === launcherSplay.out) return
  launcherSplay.from = progress(now)
  launcherSplay.at = Number.isFinite(now) ? now : 0
  launcherSplay.out = out
}

/** How far the launchers are swung out at `now`, 0 at rest to 1 out, eased in and out. */
export function splayAt(now: number): number {
  const p = progress(now)
  return p * p * (3 - 2 * p)
}

/** At rest, for tests and a new ship. */
export function resetSplay(): void { launcherSplay.from = 0; launcherSplay.at = 0; launcherSplay.out = false }
