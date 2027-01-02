/**
 * seatWeapon.ts - what a ship's WEAPON shows and turns, for any kind with one (shipDef.ts ShipKind weapon; the
 * controls are store/useSeatWeapon.ts): your swarm pod as the ship's launchers carry it, and the gatling's barrels.
 * A few numbers written by the stores and read by the ship's cockpit, display and model; nothing kept.
 */

/** What the seat's launchers show: a pod of yours docked, its missiles, its Salvage tier, how many left each side; and the gatling's rounds (null without FIRE). */
export const seatPod = { docked: false, missiles: 0, salvage: 0, left: 0, right: 0, rounds: null as number | null }

/** The last launch from each launcher: which tube (0 to 6) and when (performance.now, ms), for its muzzle flash. */
export const seatShot = { right: { tube: 0, at: -Infinity }, left: { tube: 0, at: -Infinity } }

/** A missile left the `side` launcher (from its `tube`): counted for its lamps, its rings and the display, and flashed at its mouth. */
export function noteSeatLaunch(side: 1 | -1, tube = 0, now: number = performance.now()): void {
  if (side > 0) seatPod.right++; else seatPod.left++
  const shot = side > 0 ? seatShot.right : seatShot.left
  shot.tube = tube; shot.at = now
}

/** How long a tube's muzzle flash lasts, ms. */
export const MUZZLE_FLASH_MS = 110

/** A launcher's muzzle flash at `now`: 0 to 1, bright as a missile leaves, gone in MUZZLE_FLASH_MS. */
export function muzzleFlash(side: 1 | -1, now: number): number {
  const a = now - (side > 0 ? seatShot.right : seatShot.left).at
  return Number.isFinite(a) && a >= 0 && a < MUZZLE_FLASH_MS ? 1 - a / MUZZLE_FLASH_MS : 0
}

/** How long the gatling's barrels take to come up to speed, ms (owner, 2026-12-28: "a 2 second spin-up"). */
export const GUN_SPINUP_MS = 2000
/** How long they take to run down once let go, ms. */
export const GUN_SPINDOWN_MS = 1400
/** The barrels' turns a second at full speed. */
export const GUN_TURNS = 9

/**
 * The gatling's barrels: `held` while FIRE is, `speed` 0 to 1, `angle` radians, `at` the clock of the last turn (ms).
 * It fires once they are up to speed (store/seatGun.ts).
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

/** How many tracers fly at once at most (scene/GatlingFx.tsx). */
export const GUN_TRACERS = 32

/** One round seen: from the muzzle `from` to where it went `to` (the TERRAIN field's frame, cells), when (ms), whether it struck a block, and the face it struck (its outward normal, for the sparks and the ricochets). */
export interface GunTracer { from: [number, number, number]; to: [number, number, number]; at: number; hit: boolean; normal: [number, number, number] }

/**
 * What the gatling shows, written by store/seatGun.ts and read by the scene (scene/GatlingFx.tsx) and the seat's
 * display (brawler/hud.ts, the reticle): its tracers, a ring of them; and the aim: how far the block under it is
 * (gibsons, null with none in range), whether that block resists (someone else's), when a round last struck (ms).
 */
export const gunFx = {
  tracers: Array.from({ length: GUN_TRACERS }, (): GunTracer => ({ from: [0, 0, 0], to: [0, 0, 0], at: -Infinity, hit: false, normal: [0, 1, 0] })),
  next: 0,
  aim: { distance: null as number | null, resists: false, hitAt: -Infinity, firedAt: -Infinity },
}

/** A round fired at `now` (ms) from `from` to `to`; `hit` it struck a block there, on the face whose outward normal is `normal`. */
export function noteTracer(from: readonly number[], to: readonly number[], hit: boolean, now: number, normal: readonly number[] = [0, 1, 0]): void {
  const t = gunFx.tracers[gunFx.next]
  gunFx.next = (gunFx.next + 1) % GUN_TRACERS
  for (let a = 0; a < 3; a++) { t.from[a] = from[a]; t.to[a] = to[a]; t.normal[a] = Number.isFinite(normal[a]) ? normal[a] : 0 }
  t.at = now; t.hit = hit
  gunFx.aim.firedAt = now
  if (hit) gunFx.aim.hitAt = now
}

/** For tests. */
export function resetGunFxForTest(): void {
  for (const t of gunFx.tracers) t.at = -Infinity
  gunFx.next = 0
  Object.assign(gunFx.aim, { distance: null, resists: false, hitAt: -Infinity, firedAt: -Infinity })
}

/** The gatling's muzzle flash at `now` (ms), 0 to 1: bright as a round leaves, gone in 60 ms. */
export function gunFlash(now: number): number {
  const a = now - gunFx.aim.firedAt
  return Number.isFinite(a) && a >= 0 && a < 60 ? 1 - a / 60 : 0
}

/** How far ahead the aim is taken to fall with nothing under it, cells: where a whole-screen display's reticle stands. */
export const SEAT_AIM_AHEAD = 38
/**
 * Where the seat's aim falls on the screen, CSS pixels (scene/SeatMarks.tsx writes it each frame for a kind whose own
 * display draws the reticle: lib/ships/flight.ts ShipLook screenHudWhole), and when (performance.now, ms). From the
 * seat it is the middle of the screen; from behind, where the ship's nose points.
 */
export const seatAimScreen = { on: false, x: 0, y: 0, at: -Infinity }
