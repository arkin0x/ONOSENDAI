/**
 * seatGun.ts - the chain gun firing, the Brawler's gatling and any kind's whose WEAPON has FIRE (TRIARCH's CHAIN GUN
 * is this very code, owner 2027-01-02) (owner, 2026-12-28; the numbers are lib/ships/gatling.ts): while FIRE is
 * held from a seat whose WEAPON has it (store/useSeatWeapon.ts), the barrels spin up over two seconds, then rounds
 * leave at GATLING_RATE along the aim (the flight line: scene/TerrainLayer.tsx keeps the eye and the look in such a
 * seat), each within a very tight spread, as far as GATLING_RANGE. A block struck takes rounds; once it has taken enough
 * (roundsFor: its gibson's hardness and its kind) it comes LOOSE whole, floating as a missile's or a Quarry Charge's
 * loose block does (store/useSwarm.ts strikeCells: the same record, the same drop, carried when picked up). None is
 * ever destroyed. A block someone else placed resists, as it does a missile (useTerrain.ts strikeResists).
 *
 * The loosened blocks are written together, a batch every STRIKE_COALESCE_MS as the missiles' are, and held back while
 * WALK is FLUID_PAUSE_AT events ahead of the chain (store/walkAhead.ts), so the chain is never outrun.
 *
 * Every round spends one of the ship's rounds (useTerrain.ts spendRounds: a preview's test rounds first). As they run
 * out an Ammo Can in the bag opens by itself into AMMO_CAN_ROUNDS more (lib/ships/ammoCan.ts), heard as canLoaded. The
 * gun then stops for GUN_RELOAD_S while the can feeds, its fire loop cut and no round leaving, so the reload is noticed
 * (owner, 2026-12-29, round 11: "the automatic reload worked well but the sound was missable"; no round is lost, they
 * only wait). With none left and no can, the barrels only turn, heard as the dry spin (gatlingSound.ts gunDry).
 */

import { padBlockAt, withPadBlocks } from '../lib/ships/workPad'
import { GATLING_RANGE, GATLING_RATE, GATLING_TRACER_S, HitTally, coilDir, coilHalfAngle, muzzleOf, roundsFor } from '../lib/ships/gatling'
import { gunFx, noteTracer, seatGun, turnGun } from '../lib/ships/seatWeapon'
import { GUN_LEVEL, GUN_RELOAD_S, RELOAD_LOAD_AT_S, blockBreak, gunDry, gunHit, gunHold, gunReload, gunRound, preloadGunSounds } from '../lib/ships/sound/gatlingSound'
import { terrainCursor } from '../lib/terrain/terrainCursor'
import { aimTest, raycast } from '../lib/terrain/raycast'
import { kAt } from '../lib/terrain/generate'
import { UNKNOWN_KIND, blockKind, kindId } from '../lib/terrain/blocks'
import { burstBlock, burstColour, gunBursts } from '../lib/ships/brawler/blockBurst'
import { STRIKE_COALESCE_MS } from '../lib/swarm/swarmRules'
import { FLUID_PAUSE_AT } from '../lib/fluidWalk'
import { strikeGate, strikeResists, terrainSession, useTerrain, type TerrainSession } from './useTerrain'
import { strikeCells } from './useSwarm'
import { seatHas, useSeatGun } from './useSeatWeapon'
import { useShip } from './useShip'
import { eventsAhead } from './walkAhead'
import { ammoCansHeld, roundsHeld } from '../lib/terrain/terrainDb'
import { canLoaded } from '../lib/ships/sound/ammoCanSound'

/** How often the gun is looked at while held or still turning, ms. */
const TICK_MS = 33
/**
 * Where the rounds leave from, from the eye, cells: the seated kind's own chain gun (lib/ships/gatling.ts muzzleOf: the
 * Brawler's barrels under its nose, TRIARCH's keel housing under its chin).
 */
const muzzle = (): { ahead: number; down: number; right: number } => muzzleOf(useShip.getState().seated)

const tally = new HitTally()
let owed = 0, last = 0, barrel = 0
/** The rounds out and no can, FIRE held: the dry spin plays. Until when (performance.now) a reload holds the rounds back. */
let dry = false, reloadUntil = 0
/** Whether FIRE taken hold of now has nothing to fire: no round and no can. */
const emptyNow = (): boolean => { const inv = useTerrain.getState().inventory; return roundsHeld(inv) <= 0 && ammoCansHeld(inv) <= 0 }
/** The gun as heard and held back now (for tests): run dry, and whether a reload holds the rounds back. */
export const gunState = (now: number = performance.now()): { dry: boolean; reloading: boolean } => ({ dry, reloading: now < reloadUntil })
/** Blocks broken loose in this look. */
let broke = 0
let timer: ReturnType<typeof setInterval> | null = null
let pending: Array<[number, number, number]> = []
/** The cells in `pending`, "x,y,z": broken loose already, so a round passes through them until the batch is written. */
const pendingKeys = new Set<string>()
let pendingField: TerrainSession | null = null
let flushAt = 0
let rand = 0x9e3779b9
const next = (): number => { rand ^= rand << 13; rand ^= rand >>> 17; rand ^= rand << 5; return ((rand >>> 0) % 100000) / 100000 }
const dir = [0, 0, 0], from = [0, 0, 0], to = [0, 0, 0], rgb = [0, 0, 0], up = [0, 0, 0]

/** The cell's absolute gibson, for its K. */
function kOfCell(s: TerrainSession, c: readonly number[]): number {
  const o = s.world.origin
  return kAt(o.x + BigInt(c[0]), o.y + BigInt(c[1]), o.z + BigInt(c[2]), s.plane)
}

/**
 * What a round meets: the pad's blocks over the field's, and nothing where a block it broke loose waits for its batch
 * (pendingKeys), so rounds are not spent on a block already loose and its burst and sound do not play again.
 */
function roundReader(s: TerrainSession): (x: number, y: number, z: number) => number {
  const read = withPadBlocks(s)
  if (!pendingKeys.size || pendingField !== s) return read
  return (x, y, z) => (pendingKeys.has(`${x},${y},${z}`) ? 0 : read(x, y, z))
}

/** The aim as it stands: how far the block under it is, and whether it resists (for the reticle). */
function aimNow(s: TerrainSession, eye: readonly number[], look: readonly number[]): void {
  const hit = raycast([eye[0], eye[1], eye[2]], [look[0], look[1], look[2]], GATLING_RANGE, aimTest(roundReader(s)))
  gunFx.aim.distance = hit ? hit.distance : null
  gunFx.aim.resists = !!hit && (padBlockAt(s, ...hit.cell) > 0 || strikeResists(hit.cell, s))
}

/**
 * One round, now, along the aim. Whether it struck a block.
 *
 * Its reach is GATLING_RANGE (64), not the reach rule (useTerrain.ts cellInReach): the gatling, like missiles, may
 * strike past it (coordinator's ruling, 2026-12-29, in line with the owner's ULTRASURVEY ruling; ships/SHIP-CAPABILITIES.md).
 * Building, mining and normal surveys keep the reach rule; what it can strike is still bounded by strikeGate and strikeResists.
 */
function fireOne(s: TerrainSession, eye: readonly number[], look: readonly number[], now: number): boolean {
  // The barrels fire in turn, each round toward its barrel's corner of the hexagon round the aim (the coil: gatling.ts).
  coilDir(look, barrel, coilHalfAngle(gunFx.aim.distance), next, dir)
  barrel = (barrel + 1) % 6
  // Up, square to the look: the barrels sit below the eye.
  const ux = -look[1] * look[0], uy = 1 - look[1] * look[1], uz = -look[1] * look[2]
  const ul = Math.hypot(ux, uy, uz) || 1
  up[0] = ux / ul; up[1] = uy / ul; up[2] = uz / ul
  const m = muzzle()
  for (let a = 0; a < 3; a++) from[a] = eye[a] + 0.5 + look[a] * m.ahead - up[a] * m.down
  if (m.right !== 0) {
    // To the right: the look across the up (a gun off the pilot's own line, TRIARCH's from the left seat).
    from[0] += (look[1] * up[2] - look[2] * up[1]) * m.right
    from[1] += (look[2] * up[0] - look[0] * up[2]) * m.right
    from[2] += (look[0] * up[1] - look[1] * up[0]) * m.right
  }
  // A ship's WORK PAD's blocks stop a round and resist it (lib/ships/workPad.ts): MINE takes them back, nothing else.
  const read = roundReader(s)
  const hit = raycast([eye[0], eye[1], eye[2]], [dir[0], dir[1], dir[2]], GATLING_RANGE, aimTest(read))
  const reach = hit ? hit.distance : GATLING_RANGE
  for (let a = 0; a < 3; a++) to[a] = eye[a] + 0.5 + dir[a] * reach
  noteTracer(from, to, !!hit, now, hit ? hit.normal : undefined)
  gunRound()
  if (!hit) return false
  gunHit(hit.distance, now)
  const c = hit.cell
  // Out of the ring you publish from, in a chunk you cannot build in, or someone else's block: it takes nothing.
  if (padBlockAt(s, c[0], c[1], c[2]) > 0 || strikeGate(s)(c) || strikeResists(c, s)) return true
  const id = s.world.blockCs(c[0], c[1], c[2])
  if (tally.hit(`${c[0]},${c[1]},${c[2]}`, roundsFor(id, kOfCell(s, c)))) {
    // It breaks loose: a burst of small pieces in its colour where it stood (lib/ships/brawler/blockBurst.ts), as its
    // tracer gets there (GATLING_TRACER_S), in step with the strike's sparks.
    burstBlock(gunBursts, [c[0] + 0.5, c[1] + 0.5, c[2] + 0.5], burstColour((blockKind(kindId(id)) ?? UNKNOWN_KIND).color, rgb), now + GATLING_TRACER_S * 1000)
    // And its sound: the confirmation that it came loose (owner, 2026-12-29, approved; rate-limited there).
    broke++
    if (pendingField !== s) { pending = []; pendingKeys.clear(); pendingField = s }
    pending.push([c[0], c[1], c[2]])
    pendingKeys.add(`${c[0]},${c[1]},${c[2]}`)
  }
  return true
}

/** The blocks loosened since the last batch, written together; held back while the walk is too far ahead of the chain. */
function flush(now: number, force = false): void {
  if (!pending.length) return
  if (!force && now < flushAt) return
  const s = terrainSession
  if (!s || s !== pendingField) { pending = []; pendingKeys.clear(); pendingField = null; return }
  if (eventsAhead() >= FLUID_PAUSE_AT) return
  flushAt = now + STRIKE_COALESCE_MS
  const cells = pending.map((at) => ({ at, loose: true }))
  pending = []
  pendingKeys.clear()
  strikeCells(s, cells)
}

/** One look at the gun: the barrels turned, rounds owed fired, the loosened written. Exported for tests. */
export function gunTick(now: number = performance.now()): void {
  const dt = last > 0 ? Math.min(0.25, Math.max(0, (now - last) / 1000)) : 0
  last = now
  turnGun(now)
  const s = terrainSession, eye = terrainCursor.eye, look = terrainCursor.look
  if (s && eye && look) aimNow(s, eye, look)
  else gunFx.aim.distance = null
  // A reload's break: no round leaves until the can has fed (the fire loop is cut as long).
  if (!seatGun.held || seatGun.speed < 1 || !s || !eye || !look || now < reloadUntil) owed = 0
  else {
    owed += dt * GATLING_RATE
    const n = Math.floor(owed)
    owed -= n
    const cans = n > 0 ? ammoCansHeld(useTerrain.getState().inventory) : 0
    const got = n > 0 ? useTerrain.getState().spendRounds(n) : 0
    // The rounds ran out and an Ammo Can opened in their place (useTerrain.ts spendRounds): the break, cut into the fire
    // loop, the load heard in it.
    if (n > 0 && ammoCansHeld(useTerrain.getState().inventory) < cans) {
      reloadUntil = now + GUN_RELOAD_S * 1000
      if (gunReload()) canLoaded({ delay: RELOAD_LOAD_AT_S, level: GUN_LEVEL }); else canLoaded()
    }
    // Nothing to fire: the dry spin; rounds again (a can made while held): the fire loop.
    if (n > 0 && (got === 0) !== dry) { dry = got === 0; gunDry(dry) }
    broke = 0
    for (let i = 0; i < got; i++) fireOne(s, eye, look, now)
    // Several broken loose in one look sound as one, a little louder.
    if (broke) blockBreak(broke, now)
  }
  flush(now)
  if (!seatGun.held && seatGun.speed <= 0 && !pending.length) stop()
}

function start(): void {
  if (timer !== null) return
  last = 0
  timer = setInterval(() => gunTick(), TICK_MS)
}
function stop(): void {
  if (timer !== null) { clearInterval(timer); timer = null }
  owed = 0
  dry = false; reloadUntil = 0
}

// FIRE taken hold of: the spin-up, then the fire loop, and the tick runs; let go, the spin-down and the tail, and the tick
// ends once the barrels stop.
useSeatGun.subscribe((g, prev) => {
  if ((g.since !== null) === (prev.since !== null)) return
  // Taken hold of with nothing to fire: the spin-up into the dry spin.
  const empty = g.since !== null && emptyNow()
  dry = empty
  if (g.since === null) reloadUntil = 0
  gunHold(g.since !== null, seatGun.speed, empty)
  if (g.since !== null) start()
  else flush(performance.now(), true)
})

// Sat in a seat with FIRE: the gun's sounds are fetched, so the first press is heard as recorded.
useShip.subscribe((s, prev) => { if (s.seated !== prev.seated && s.seated && seatHas('fire')) preloadGunSounds() })

/** For tests: everything back to rest. */
export function resetSeatGunForTest(): void {
  stop(); dry = false; reloadUntil = 0; tally.clear(); pending = []; pendingKeys.clear(); pendingField = null; flushAt = 0; last = 0; owed = 0; barrel = 0
}
