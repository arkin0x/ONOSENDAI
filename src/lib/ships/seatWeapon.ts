/**
 * seatWeapon.ts - what a ship's WEAPON shows and turns, for any kind with one (shipDef.ts ShipKind weapon; the
 * controls are store/useSeatWeapon.ts): your swarm pod as the ship's launchers carry it, and the gatling's barrels.
 * A few numbers written by the stores and read by the ship's cockpit, display and model; nothing kept.
 */

/** What the seat's launchers show: a pod of yours docked, its missiles, its Salvage tier, and how many left each side. */
export const seatPod = { docked: false, missiles: 0, salvage: 0, left: 0, right: 0 }

/** A missile left the `side` launcher: counted for its lamps, its rings and the display. */
export function noteSeatLaunch(side: 1 | -1): void {
  if (side > 0) seatPod.right++; else seatPod.left++
}

/** How long the gatling's barrels take to come up to speed, ms (owner, 2026-12-28: "a 2 second spin-up"). */
export const GUN_SPINUP_MS = 2000
/** How long they take to run down once let go, ms. */
export const GUN_SPINDOWN_MS = 1400
/** The barrels' turns a second at full speed. */
export const GUN_TURNS = 9

/**
 * The gatling's barrels: `held` while FIRE is, `speed` 0 to 1, `angle` radians, `at` the clock of the last turn (ms).
 * Slice 1 only turns them: nothing is loosened yet.
 */
export const seatGun = { held: false, speed: 0, angle: 0, at: 0 }

/**
 * The barrels at `now` (ms): up to speed over GUN_SPINUP_MS while held, down over GUN_SPINDOWN_MS once let go, eased so
 * a heavy cluster is slow to start. Whoever draws them calls it, as often as it likes: the time is its own.
 */
export function turnGun(now: number): void {
  const g = seatGun
  const dt = g.at > 0 && Number.isFinite(now) ? Math.min(250, Math.max(0, now - g.at)) : 0
  if (Number.isFinite(now)) g.at = now
  g.speed = g.held ? Math.min(1, g.speed + dt / GUN_SPINUP_MS) : Math.max(0, g.speed - dt / GUN_SPINDOWN_MS)
  g.angle = (g.angle + (dt / 1000) * GUN_TURNS * Math.PI * 2 * g.speed * g.speed) % (Math.PI * 2)
}
