/**
 * useSwarm.ts - the swarm pod's LAUNCH, wired to the app (DESIGN-2026-12-16
 * §1.2 to §1.5 and §2; lib/swarm/swarmRules.ts has the rules, swarmFlight.ts
 * the paths, scene/SwarmFx.tsx draws them, lib/swarm/swarmSound.ts sounds them).
 *
 * With the pod's slot chosen, SMASH reads LAUNCH (terrain/TerrainView.tsx) and
 * holding it (or F, SMASH's key) runs:
 *
 *   idle      nothing held;
 *   spinning  the hold bar fills over LAUNCH_SPINUP_MS (terrain/smashHold.ts,
 *             the same bar as SMASH's) while the whine rises; letting go
 *             empties it with nothing spent;
 *   firing    still held once it is full: a missile every LAUNCH_EVERY_MS,
 *             exactly, strictly alternating right and left, each spending one.
 *             Letting go, or the last missile, ends it, and the next hold
 *             spins up from zero.
 *
 * Each missile locks its aim at launch: the block under the reticle along the
 * look, as far as LAUNCH_RANGE; with none there it does not launch and nothing
 * is spent (the pod stays spun up). Its aim point is scattered round that
 * block (swarmRules.ts scatterOffset, MISSILE_SCATTER), and it strikes the
 * first block on the ray from the eye through that point; with none it bursts
 * in the air, spent, writing nothing. At its flight time it strikes: if its
 * cell is already gone it flies on through the open space, up to FLY_ON_CELLS
 * (flyOnNow on a preview), to the next block, drawn as a short straight dash
 * (swarmFlight.ts setDash, DASH_MAX_S at most),
 * else bursts. A strike is planned as it lands (its blast, salvage once a missile, the cells strikes still waiting
 * for the batch will take counted as gone) and written through
 * store/useTerrain.ts strike, strikes within STRIKE_COALESCE_MS sharing one
 * write; its loose blocks float as Quarry Charge drops (store/useQuarry.ts).
 *
 * Under the preview grant (lib/swarm/swarmGrant.ts) a strike is kept on the device (a reload keeps the craters), and
 * nothing counts in MINING (store/useTerrain.ts strike); nothing of a preview that held the grant is ever published.
 *
 * The tour writes nothing (store/tourBuilds.ts): there missiles fly and burst,
 * nothing is spent and nothing written. A missile launched in another field or
 * as another identity than the one on screen when it lands bursts, writing
 * nothing.
 *
 * The flights live in a fixed pool (`swarmPool`), written only at a launch;
 * the scene reads it into one small data texture. Nothing here runs per frame.
 */

import { swarmDrawn } from '../lib/swarm/swarmDrawn'
import { create } from 'zustand'
import { useTerrain, terrainSession, missilesInHand, salvageTierNow, strikeGate, strikeResists, podInHand, type TerrainSession } from './useTerrain'
import { useCyberspace } from './useCyberspace'
import { dropRows, takeBackTaken, useQuarry } from './useQuarry'
import { noteMining } from './miningStats'
import { tourBuildsNothing } from './tourBuilds'
import { cancelSmashHold as cancelHold, startSmashHold, useSmashHold } from '../terrain/smashHold'
import { eyeMotion, terrainCursor } from '../lib/terrain/terrainCursor'
import { shipDrive } from '../lib/ships/drive'
import { raycast, aimTest } from '../lib/terrain/raycast'
import { solid as isSolid } from '../lib/terrain/blocks'
import { makeDrop, type Drop } from '../lib/terrain/quarry'
import { LAUNCH_EVERY_MS, LAUNCH_RANGE, LAUNCH_SPINUP_MS, STRIKE_COALESCE_MS, STRIKE_SALT, missileSeed, planStrike, scatterOffset, seeded, type StrikePlan } from '../lib/swarm/swarmRules'
import { noteFired, noteLanded, startVolley } from '../lib/swarm/swarmStats'
import { PATH_FLOATS, arrival, dashTime, frameOf, impactOf, launcherAt, planFlight, setDash, settle, type Vec3 } from '../lib/swarm/swarmFlight'
import { SALVAGE_SHARES } from '../lib/salvage/salvage'
import { salvageGranted } from '../lib/salvage/salvageGrant'
import { fireEveryNow, flyOnNow, panelTimingNow, salvageNow, scatterNow, tuningNow } from '../lib/swarm/swarmTuning'
import { profileNow, useSwarmProfile, type SwarmProfileId } from '../lib/swarm/swarmProfiles'
import { swarmGranted } from '../lib/swarm/swarmGrant'
import { prefersReducedMotion } from '../hooks/useReducedMotion'
import * as sound from '../lib/swarm/swarmSound'
import { COVER_CLOSE_MS } from '../lib/swarm/panelMotion'
import { KickLog } from '../lib/swarm/launchKick'
import { shipLook, shipLooks } from '../lib/ships/flight'
import { seatPodReady, setLaunchingProbe } from './useSeatWeapon'
import { useShip } from './useShip'

/** Every launch's moment and side, for the view's kick (scene/LaunchKick.tsx; owner, 2026-12-17). */
export const launchKicks = new KickLog()

export type SwarmPhase = 'idle' | 'spinning' | 'firing'

export interface SwarmState {
  phase: SwarmPhase
  /** When the spin-up began (performance.now), or null. */
  since: number | null
  /** When the barrage began firing (performance.now), or null. */
  firingAt: number | null
  /** Missiles launched this barrage. */
  launched: number
  /** When the last missile left (performance.now): the held panel's button flashes on it (terrain/HeldLaunchPanel.tsx). */
  lastLaunchAt: number | null
}

export const useSwarm = create<SwarmState>(() => ({ phase: 'idle', since: null, firingAt: null, launched: 0, lastLaunchAt: null }))

/* ---- the pool the scene draws from ---- */

/**
 * The most flights the pool holds, smoke tails included. At 20 a second with flights of up to FLIGHT_MAX_S (2 s), up
 * to 40 are in the air at once: both sizes hold that, so a missile still flying never gives its slot up. A desktop
 * holds every smoke tail too, the longest flight's included (2 s + SLOT_CLEAR_MS, 68 at 20 a second); a phone, at the
 * longest ranges, cuts short only the oldest smoke, a slot whose missile landed first.
 */
export const POOL_PHONE = 48
export const POOL_DESKTOP = 72
/** From a missile's hit until its smoke has cleared (scene/SwarmFx.tsx AFTER_S), ms. */
export const SLOT_CLEAR_MS = 1400

/** One flight's bookkeeping beside its packed path. */
interface Flight {
  live: boolean
  /** performance.now at launch and at the strike. */
  at: number
  hitAt: number
  /** The cell it strikes (cs offsets), or null for a burst in the air. */
  cell: [number, number, number] | null
  seed: number
  field: TerrainSession | null
  me: string
  timer: ReturnType<typeof setTimeout> | null
}

/** The clock the scene and the paths share, s since this module loaded (small numbers, exact in a float). */
export const SWARM_EPOCH = typeof performance !== 'undefined' ? performance.now() : 0
export const swarmClock = (now: number = performance.now()): number => (now - SWARM_EPOCH) / 1000

export const swarmPool = {
  size: POOL_DESKTOP,
  paths: new Float32Array(POOL_DESKTOP * PATH_FLOATS),
  /** Each slot's blocks cleared, 0 to 31: its impact flash's size (scene/SwarmFx.tsx flashRadius). Guessed at launch, set as it lands. */
  cleared: new Float32Array(POOL_DESKTOP),
  flights: Array.from({ length: POOL_DESKTOP }, (): Flight => ({ live: false, at: 0, hitAt: 0, cell: null, seed: 0, field: null, me: '', timer: null })),
  next: 0,
  /** Bumped at every write: the scene uploads the texture again only then. */
  version: 0,
  /** Flights that took a slot whose missile was still flying (never, sized as the pool is): the probe reads it. */
  cut: 0,
  /** The most missiles in the air at once since the last reset (the probe's). */
  peak: 0,
}

/** The pool's size for this device (the scene sets it once: phone or desktop). */
export function setPoolSize(n: number): void {
  swarmPool.size = Math.max(1, Math.min(POOL_DESKTOP, Math.floor(n)))
}

/* ---- impacts, as the scene draws them: flashes and debris ---- */

/** The impact the scene shows for a strike: where, the blocks that broke, when. Read by scene/SwarmFx.tsx. */
export interface SwarmImpact { at: Vec3; blocks: Array<{ at: [number, number, number]; id: number }>; t: number; burst: boolean }
export const swarmImpacts = { list: [] as SwarmImpact[], version: 0 }

function noteImpact(i: SwarmImpact): void {
  swarmImpacts.list.push(i)
  if (swarmImpacts.list.length > 32) swarmImpacts.list.splice(0, swarmImpacts.list.length - 32)
  swarmImpacts.version++
}

/* ---- the hold ---- */

let fireTimer: ReturnType<typeof setTimeout> | null = null
/** The toggle's moment in the hold (lib/swarm/panelMotion.ts PanelTiming switchAtMs): its click and the warm-up. */
let switchTimer: ReturnType<typeof setTimeout> | null = null
/** The lid landing shut after a let-go (COVER_CLOSE_MS): its click then, never as it starts to close (owner, 2026-12-17). */
let closeTimer: ReturnType<typeof setTimeout> | null = null
/** This barrage's start, for the seeds; the side the next missile leaves from. */
let barrage = 0
/**
 * The barrage's beat grid: beat n falls at gridAt + n x gridEvery. Set when it begins firing, and laid again from the
 * beat just fired when the profile's beat changes mid-volley (lib/swarm/swarmProfiles.ts: FOCUS fires every 150 ms).
 */
let gridAt = 0
let gridEvery = LAUNCH_EVERY_MS
/** When the beat just fired fell. */
let beatAt = 0
let side: 1 | -1 = 1

/**
 * The profile a volley fires with: a seat whose WEAPON launches fires with its ship's own (shipDef.ts ShipKind
 * swarmProfile; the Brawler's always SCATTER), the pod in hand with the item's (lib/swarm/swarmProfiles.ts profileNow).
 */
export function volleyProfile(): SwarmProfileId {
  if (podInHand()) return profileNow()
  return (seatPodReady() ? useShip.getState().seated?.swarmProfile : undefined) ?? profileNow()
}

/** Every kind's launchers told LAUNCH is held or let go (whoever is seated: a hold let go after you stand up still ends). */
function heldLaunchers(on: boolean, now: number): void {
  for (const l of shipLooks()) l.launchFrom?.held?.(on, now)
}

/** Hold LAUNCH: the spin-up, then the barrage while still held. A hold already under way goes on. */
export function holdLaunch(now: number = performance.now()): void {
  // The pod in hand, or a seat whose WEAPON launches, with a pod of yours: the ship's launchers fire it (store/useSeatWeapon.ts).
  if (!podInHand() && !seatPodReady()) return
  if (useSwarm.getState().phase !== 'idle' || useSmashHold.getState().since !== null) return
  useSwarm.setState({ phase: 'spinning', since: now, firingAt: null, launched: 0 })
  // A ship's launchers do what they do while it is held, and undo it when let go (flight.ts ShipLook launchFrom.held).
  heldLaunchers(true, now)
  // Held again while the lid was still coming down: it opens again from there, and never lands, so no click.
  if (closeTimer !== null) { clearTimeout(closeTimer); closeTimer = null }
  // The held panel's timeline (owner, 2026-12-17): the lid flips open now; at switchAtMs the toggle clicks on and the
  // pod warms up; the salvo at the spin-up's end, as ever.
  const timing = panelTimingNow()
  // The whine steps aside for the warm-up recording (from the toggle to its end), then climbs into the salvo.
  sound.spinStart(LAUNCH_SPINUP_MS, timing.switchAtMs)
  sound.coverOpen(timing.lidOpenMs)
  sound.preloadWarmUp()
  if (switchTimer !== null) clearTimeout(switchTimer)
  switchTimer = setTimeout(() => {
    switchTimer = null
    const st = useSwarm.getState()
    if (st.phase !== 'spinning' || st.since !== now) return
    sound.armClick()
    sound.warmUp()
  }, Math.max(0, timing.switchAtMs - (performance.now() - now)))
  const target = terrainCursor.hit?.cell ?? [0, 0, 0]
  startSmashHold(target, LAUNCH_SPINUP_MS, false, () => {
    sound.spinStop(false)
    // Over by now at the owner's timing; under a tuned one it gives way to the launches.
    sound.warmUpStop(0.15)
    beginFiring()
    // No swing: the pod is not a hammer.
    return false
  }, now)
}

/** Let go of LAUNCH (or the pod put away, the window left): the spin-up empties, the barrage ends, nothing more is spent. */
export function releaseLaunch(): void {
  const st = useSwarm.getState()
  if (st.phase === 'idle') return
  if (st.phase === 'spinning') { cancelHold(); sound.spinStop(true) }
  stopFiring()
}

function stopFiring(): void {
  if (fireTimer !== null) { clearTimeout(fireTimer); fireTimer = null }
  if (switchTimer !== null) { clearTimeout(switchTimer); switchTimer = null }
  sound.warmUpStop()
  const was = useSwarm.getState().phase
  useSwarm.setState({ phase: 'idle', since: null, firingAt: null })
  heldLaunchers(false, performance.now())
  // The click when the lid lands shut, at the end of its close (lib/swarm/panelMotion.ts COVER_CLOSE_MS), not as it starts.
  if (was !== 'idle') {
    if (closeTimer !== null) clearTimeout(closeTimer)
    closeTimer = setTimeout(() => { closeTimer = null; sound.coverClose() }, COVER_CLOSE_MS)
  }
}

function beginFiring(now: number = performance.now()): void {
  barrage = Math.floor(now)
  side = 1
  startVolley()
  useSwarm.setState({ phase: 'firing', since: null, firingAt: now, launched: 0 })
  gridAt = now
  gridEvery = fireEveryNow(volleyProfile())
  tick(0)
}

/**
 * The profile switched while firing (lib/swarm/swarmProfiles.ts, a chip or the wheel): the beat changes at once, the
 * grid laid again from the beat just fired at the new beat, so the next missile leaves one new beat after the last.
 */
function rebeat(): void {
  const st = useSwarm.getState()
  if (st.phase !== 'firing' || fireTimer === null) return
  const every = fireEveryNow(volleyProfile())
  if (every === gridEvery) return
  gridAt = beatAt; gridEvery = every
  const now = performance.now()
  const beat = nextBeat(gridAt, 0, now, gridEvery)
  clearTimeout(fireTimer)
  fireTimer = setTimeout(() => tick(beat.n), Math.max(0, beat.at - now))
}

/**
 * The beat after beat `n` of a barrage that began firing at `firingAt`: `n + 1`, at firingAt + (n + 1) × `every`
 * (the profile's beat, LAUNCH_EVERY_MS for SCATTER), unless that time has gone by (a hitch: a busy frame, a tab in the
 * background), when it is the first beat still to come. The beats missed are skipped, never fired late in a burst
 * (review of #1301, M1).
 */
export function nextBeat(firingAt: number, n: number, now: number, every: number = LAUNCH_EVERY_MS): { n: number; at: number } {
  let next = n + 1
  if (firingAt + next * every <= now) next = Math.floor((now - firingAt) / every) + 1
  return { n: next, at: firingAt + next * every }
}

/** One beat of the barrage, the `n`th since it began firing: a launch, then the next beat on the grid (nextBeat). */
function tick(n: number): void {
  fireTimer = null
  const st = useSwarm.getState()
  if (st.phase !== 'firing' || st.firingAt === null) return
  beatAt = gridAt + n * gridEvery
  // Out of missiles (none to begin with, or the last one gone): the barrage ends; the button never flashes.
  if (missilesInHand() <= 0 && !tourBuildsNothing()) { stopFiring(); return }
  launchOne()
  if (useSwarm.getState().phase !== 'firing') return
  if (missilesInHand() <= 0 && !tourBuildsNothing()) { stopFiring(); return }
  const now = performance.now()
  // The profile's beat changed in a way rebeat did not see (its numbers tuned on a preview): laid again from this beat.
  const every = fireEveryNow(volleyProfile())
  if (every !== gridEvery) { gridAt = beatAt; gridEvery = every; n = 0 }
  const beat = nextBeat(gridAt, n, now, gridEvery)
  fireTimer = setTimeout(() => tick(beat.n), Math.max(0, beat.at - now))
}

/* ---- one missile ---- */

const eyeD: Vec3 = [0, 0, 0]
const p0: Vec3 = [0, 0, 0]
/** The way a ship's launch leaves (flight.ts ShipLook launchFrom): its tube's. */
const leadDir: Vec3 = [0, 0, -1]
const p3: Vec3 = [0, 0, 0]
const off = [0, 0, 0]

/** The face's centre a ray met, in the drawn frame (a cell spans d to d + 1), nudged up to 0.3 cell in the face's plane. */
function faceCentre(cell: readonly number[], normal: readonly number[], rand: () => number, out: Vec3): Vec3 {
  for (let a = 0; a < 3; a++) out[a] = cell[a] + 0.5 + normal[a] * 0.5 + (normal[a] === 0 ? (rand() * 2 - 1) * 0.3 : 0)
  return out
}

/**
 * What a launch aims at: the reticle's block along the look, as far as the drawn ring; null with none there, and then
 * nothing launches and nothing is spent, a held LAUNCH spun up and firing nothing. The pod in hand's and a seat's LAUNCH
 * alike (owner, 2026-12-28: "swarm pod stops firing when you aim at nothing, but keeps firing and wasting missiles in
 * the brawler. id like it to behave the same"; in place of the same day's launch into open space from a seat).
 */
export function launchTarget(eye: readonly number[], look: readonly number[], read: (x: number, y: number, z: number) => number): ReturnType<typeof raycast> {
  return raycast([eye[0], eye[1], eye[2]], [look[0], look[1], look[2]], LAUNCH_RANGE, aimTest(read))
}

/**
 * Launch one missile now, if there is something to aim at. Returns whether it left. Exported for tests: the barrage
 * calls it on its beat.
 */
export function launchOne(now: number = performance.now()): boolean {
  const s = terrainSession
  const eye = terrainCursor.eye, look = terrainCursor.look
  if (!s || !eye || !look) return false
  const read = (i: number, j: number, k: number): number => s.world.blockCs(i, j, k)
  // The one rule for the pod in hand and a seat's LAUNCH alike (launchTarget): nothing to aim at, nothing leaves.
  const hit = launchTarget(eye, look, read)
  if (!hit) return false
  // From a seat whose WEAPON launches: out of the ship's own launchers, along the flight line (flight.ts ShipLook launchFrom).
  const seated = seatPodReady() ? useShip.getState().seated : null
  const ship = seated ? shipLook(seated.id).launchFrom ?? null : null
  const touring = tourBuildsNothing()
  if (!touring && !useTerrain.getState().spendMissile()) return false
  const st = useSwarm.getState()
  const index = st.launched
  const seed = missileSeed(barrage, index)
  const rand = seeded(seed ^ 0x5bd1e995)
  const frame = frameOf(look)
  for (let a = 0; a < 3; a++) eyeD[a] = eye[a] + 0.5
  // The aim: the reticle's face, then scattered round it in the plane square to the look.
  const centre: Vec3 = faceCentre(hit.cell, hit.normal, rand, [0, 0, 0])
  scatterOffset(rand, scatterNow(volleyProfile()) * (ship?.scatter ?? 1), frame.R, frame.V, off)
  const aim: Vec3 = [centre[0] + off[0], centre[1] + off[1], centre[2] + off[2]]
  const dir = [aim[0] - eyeD[0], aim[1] - eyeD[1], aim[2] - eyeD[2]]
  const along = Math.hypot(dir[0], dir[1], dir[2])
  const struck = along > 1e-3 ? raycast([eye[0], eye[1], eye[2]], dir as Vec3, along + LAUNCH_RANGE, aimTest(read)) : hit
  let cell: [number, number, number] | null = null
  if (struck) {
    cell = [struck.cell[0], struck.cell[1], struck.cell[2]]
    faceCentre(struck.cell, struck.normal, rand, p3)
  } else { p3[0] = aim[0]; p3[1] = aim[1]; p3[2] = aim[2] }
  const from = side
  side = side === 1 ? -1 : 1
  if (ship) ship.at(eyeD, frame, from, index, p0, leadDir)
  else launcherAt(eyeD, frame, from, p0)
  // From the seat (not from behind the ship): the missile keeps the ship's own motion as it leaves, and the cockpit's
  // launcher it left is where it is drawn first (scene/SwarmFx.tsx, the seat's pass).
  const fromSeat = !!ship && !shipDrive.outsideAim
  // A slot for it: never one whose missile is still flying (freeSlot).
  const slot = freeSlot(now)
  swarmPool.next = (slot + 1) % swarmPool.size
  let flying = 1
  for (const g of swarmPool.flights) if (g.timer !== null) flying++
  if (flying > swarmPool.peak) swarmPool.peak = flying
  const f = swarmPool.flights[slot]
  // A missile still flying whose slot is taken (never, sized as the pool is) never lands: counted as clearing nothing.
  if (f.timer !== null) { clearTimeout(f.timer); noteLanded(0, 'other') }
  const tf = planFlight(swarmPool.paths, slot * PATH_FLOATS, { p0, p3, frame, side: from, launchS: swarmClock(now), seed, reduced: prefersReducedMotion(), tuning: tuningNow(volleyProfile()), lead: ship ? ship.lead : undefined, leadDir: ship ? leadDir : undefined, carry: fromSeat ? eyeMotion.vel : undefined })
  ship?.fired?.(from, index)
  f.live = true
  f.at = now
  f.hitAt = now + tf * 1000
  f.cell = cell
  f.seed = seed
  // Its impact flash sized for the blocks it would clear as things stand: set again as it lands (arrive).
  swarmPool.cleared[slot] = cell && !touring ? planAt(cell, seed, s).cells.length : 0
  f.field = s
  f.me = useCyberspace.getState().identity.pubkey
  f.timer = setTimeout(() => { f.timer = null; arrive(slot) }, tf * 1000)
  swarmPool.version++
  useSwarm.setState({ launched: index + 1, lastLaunchAt: now })
  launchKicks.note(now, from)
  // A preview's missiles count for nothing in MINING (review of #1301).
  if (!touring && !swarmGranted()) noteMining({ type: 'missile' }, s.owner)
  noteFired(volleyProfile())
  // Panned to the side of the screen it leaves from (round 9, owner: "swarm sound pan may be mirrored"): a ship's
  // launcher `from` is the one drawn on that side; the pod's stands along the frame's R, which points to the screen's
  // left where the field is drawn mirrored (lib/swarm/swarmDrawn.ts hand).
  const heard: 1 | -1 = ship ? from : from * swarmDrawn.hand > 0 ? 1 : -1
  sound.launch(heard)
  // One hiss for every RUSH_EVERY missiles (five a second): twenty would only be noise.
  if (index % sound.RUSH_EVERY === 0) sound.flight(heard, panOf(p3, eyeD, frame), tf)
  return true
}

/**
 * The slot the next flight takes, looking round from `swarmPool.next`: the first whose smoke has cleared, else the one
 * that landed first (the oldest smoke, cut short), else, never with the pool sized as it is, the one landing soonest.
 */
export function freeSlot(now: number = performance.now()): number {
  const n = swarmPool.size
  let landed = -1, soonest = -1
  for (let k = 0; k < n; k++) {
    const i = (swarmPool.next + k) % n
    const f = swarmPool.flights[i]
    if (!f.live || (f.timer === null && now >= f.hitAt + SLOT_CLEAR_MS)) return i
    if (f.timer === null && (landed < 0 || f.hitAt < swarmPool.flights[landed].hitAt)) landed = i
    if (soonest < 0 || f.hitAt < swarmPool.flights[soonest].hitAt) soonest = i
  }
  if (landed >= 0) return landed
  swarmPool.cut++
  return soonest
}

/**
 * Where a point sits left to right of the screen, -1 to 1, for the sounds: along the frame's R, turned round where the
 * field is drawn mirrored (R then points to the screen's left: lib/swarm/swarmDrawn.ts hand).
 */
export function panOf(p: readonly number[], eye: readonly number[], f: ReturnType<typeof frameOf>, hand: 1 | -1 = swarmDrawn.hand): number {
  const d = [p[0] - eye[0], p[1] - eye[1], p[2] - eye[2]]
  const l = Math.hypot(d[0], d[1], d[2]) || 1
  return Math.max(-1, Math.min(1, (hand * (d[0] * f.R[0] + d[1] * f.R[1] + d[2] * f.R[2])) / l))
}

const arrivalDir = [0, 0, 0]

/**
 * Where a missile flies on to from `from` (the drawn frame: a cell spans d to d + 1) along `dir`, through the open space
 * (the cells strikes waiting for the batch will take counted as gone), within `reach` cells: the first block it meets,
 * a protected one included (where it bursts), and how far that is; or null.
 */
export function flyOn(read: (x: number, y: number, z: number) => number, from: readonly number[], dir: readonly number[], reach: number): { cell: [number, number, number]; distance: number } | null {
  if (!(reach > 0)) return null
  const on = raycast([from[0] - 0.5, from[1] - 0.5, from[2] - 0.5], [dir[0], dir[1], dir[2]], reach, aimTest(read, true))
  return on ? { cell: [on.cell[0], on.cell[1], on.cell[2]], distance: on.distance } : null
}

/**
 * A missile arrives at the end of its curve. Its cell still there: it strikes now. Gone (to an earlier missile, or one
 * waiting for the batch): it flies on (flyOn, up to flyOnNow cells) and strikes there at the end of a short dash, the
 * path drawn on to it (swarmFlight.ts setDash); nothing that far: a burst in the air.
 */
function arrive(slot: number): void {
  const f = swarmPool.flights[slot]
  const at = slot * PATH_FLOATS
  const point: Vec3 = [swarmPool.paths[at + 12], swarmPool.paths[at + 13], swarmPool.paths[at + 14]]
  const s = terrainSession
  const same = !!s && f.field === s && f.me === useCyberspace.getState().identity.pubkey
  let cell = f.cell
  if (same && cell && readLeft(s)(cell[0], cell[1], cell[2]) <= 0) {
    arrival(swarmPool.paths, at, arrivalDir)
    const on = flyOn(readLeft(s), point, arrivalDir, flyOnNow())
    cell = on ? on.cell : null
    if (on && on.distance > 0) {
      // Drawn on to where it strikes, at the speed it arrives with, no longer than DASH_MAX_S; the strike at its end.
      const to = [point[0] + arrivalDir[0] * on.distance, point[1] + arrivalDir[1] * on.distance, point[2] + arrivalDir[2] * on.distance]
      // Said late (a timer, often a frame or more after the curve's end): the missile flew on meanwhile (swarmFlight.ts
      // posAt), and its dash picks up from where it is drawn now.
      const late = Math.max(0, (performance.now() - f.hitAt) / 1000)
      const ext = dashTime(swarmPool.paths, at, on.distance, undefined, late)
      setDash(swarmPool.paths, at, to, ext)
      swarmPool.version++
      f.hitAt += ext * 1000
      f.cell = cell
      f.timer = setTimeout(() => { f.timer = null; land(slot, flyOnNow() - on.distance) }, Math.max(0, ext - late) * 1000)
      return
    }
  }
  // It strikes at its curve's end: drawn no further (it flew on along its way while this was not known: swarmFlight.ts posAt).
  settle(swarmPool.paths, at)
  swarmPool.version++
  f.cell = cell
  land(slot, 0)
}

/** A missile strikes where it ends (its dash's end, or its curve's): planned now; `reach` more cells to fly on if its cell went meanwhile. */
function land(slot: number, reach: number): void {
  const f = swarmPool.flights[slot]
  const at = slot * PATH_FLOATS
  const point = impactOf(swarmPool.paths, at, [0, 0, 0]) as Vec3
  const s = terrainSession
  const same = !!s && f.field === s && f.me === useCyberspace.getState().identity.pubkey
  let cell = f.cell
  // Its cell taken during the dash (rare): on again, within what is left of the reach, its flash where it ends.
  if (same && cell && readLeft(s)(cell[0], cell[1], cell[2]) <= 0) {
    arrival(swarmPool.paths, at, arrivalDir)
    const on = flyOn(readLeft(s), point, arrivalDir, reach)
    cell = on ? on.cell : null
    if (on) { setDash(swarmPool.paths, at, [point[0] + arrivalDir[0] * on.distance, point[1] + arrivalDir[1] * on.distance, point[2] + arrivalDir[2] * on.distance], swarmPool.paths[at + 23]); swarmPool.version++; impactOf(swarmPool.paths, at, point) }
  }
  const burst = !same || !cell
  sound.impact(burst, impactPan(point))
  if (burst) {
    burstAt(slot, point)
    noteLanded(0, same ? 'empty' : 'other')
    return
  }
  const plan = planAt(cell!, f.seed, s!)
  // Its flash sized for what it clears; the cells it takes are gone for the strikes after it in the batch.
  swarmPool.cleared[slot] = plan.cells.length
  swarmPool.version++
  for (const c of plan.cells) claimed.add(cellKey(c.at))
  queueStrike(plan, point, f.field!, f.me)
}

/** A burst: nothing cleared, the smallest flash. */
function burstAt(slot: number, point: Vec3): void {
  if (swarmPool.cleared[slot] !== 0) { swarmPool.cleared[slot] = 0; swarmPool.version++ }
  noteImpact({ at: point, blocks: [], t: swarmClock(), burst: true })
}

/* ---- strikes, coalesced ---- */

/** The cells strikes waiting for the batch will take: gone already, for every strike planned after them. */
const claimed = new Set<string>()
const cellKey = (c: readonly number[]): string => `${c[0]},${c[1]},${c[2]}`

/** A field's blocks, the cells claimed by strikes waiting for the batch read as empty. */
function readLeft(s: TerrainSession): (x: number, y: number, z: number) => number {
  return (x, y, z) => (claimed.size && claimed.has(`${x},${y},${z}`) ? 0 : s.world.blockCs(x, y, z))
}

/** A missile's strike on `cell` as things stand: its blast, what may be written of it, salvage once (swarmRules planStrike). */
function planAt(cell: readonly [number, number, number], seed: number, s: TerrainSession): StrikePlan {
  return planStrike(cell, readLeft(s), isSolid, (c) => strikeResists(c, s), seeded(seed ^ STRIKE_SALT), { salvage: salvageNow(SALVAGE_SHARES[salvageTierNow('pod')]), blocked: strikeGate(s) })
}

function impactPan(p: readonly number[]): number {
  const eye = terrainCursor.eye, look = terrainCursor.look
  if (!eye || !look) return 0
  return panOf(p, [eye[0] + 0.5, eye[1] + 0.5, eye[2] + 0.5], frameOf(look))
}

/** Strikes waiting for the batch, each planned as it landed, with the field and the identity it was launched in. */
const queued: Array<{ plan: StrikePlan; point: Vec3; field: TerrainSession; me: string }> = []
let lastFlush = -Infinity
let flushTimer: ReturnType<typeof setTimeout> | null = null

function queueStrike(plan: StrikePlan, point: Vec3, field: TerrainSession, me: string): void {
  queued.push({ plan, point, field, me })
  if (flushTimer !== null) return
  const wait = lastFlush + STRIKE_COALESCE_MS - performance.now()
  if (wait <= 0) flushStrikes()
  else flushTimer = setTimeout(flushStrikes, wait)
}

/**
 * Every strike waiting, written in one batch, its drops made; each missile's blocks cleared counted (lib/swarm/
 * swarmStats.ts) from what was written. Exported for tests.
 */
export function flushStrikes(): void {
  flushTimer = null
  lastFlush = performance.now()
  claimed.clear()
  const s = terrainSession
  // A strike whose field or identity changed before the batch is written bursts, writing nothing (review of #1301).
  const me = useCyberspace.getState().identity.pubkey
  const all = queued.splice(0)
  const list = all.filter((q) => q.field === s && q.me === me)
  for (const q of all) if (q.field !== s || q.me !== me) { noteImpact({ at: q.point, blocks: [], t: swarmClock(), burst: true }); noteLanded(0, 'other') }
  if (!s || !list.length) return
  const cells: StrikePlan['cells'] = []
  for (const q of list) cells.push(...q.plan.cells)
  const taken = strikeCells(s, cells)
  const byCell = new Map<string, (typeof taken)[number]>()
  for (const t of taken) byCell.set(cellKey(t.at), t)
  const t0 = swarmClock()
  for (const q of list) {
    const blocks: SwarmImpact['blocks'] = []
    for (const c of q.plan.cells) { const t = byCell.get(cellKey(c.at)); if (t) blocks.push({ at: t.at, id: t.id }) }
    noteImpact({ at: q.point, blocks, t: t0, burst: q.plan.burst })
    noteLanded(blocks.length, blocks.length ? null : q.plan.why ?? 'other')
  }
}

/** The cells of a batch of strikes taken, and what comes loose floating. Exported for tests. */
export function strikeCells(s: TerrainSession, cells: StrikePlan['cells']): ReturnType<ReturnType<typeof useTerrain.getState>['strike']> {
  // What comes loose goes into storage with the holes, as a blast's drops do: worked out below, before storage asks for it.
  let rows: ReturnType<typeof dropRows> | undefined
  const taken = useTerrain.getState().strike(cells, (meta, at) => rows?.(meta, at))
  if (!taken.length) return taken
  // The preview grant's strikes, and the WALL's, count for nothing in MINING (review of #1301).
  const real = taken.filter((t) => !t.test && !t.grant).length
  if (real) noteMining({ type: 'strike', cells: real }, s.owner)
  const o = s.world.origin
  const now = Date.now()
  const salvaged = new Set(salvageGranted() ? [] : cells.filter((c) => c.salvaged).map((c) => cellKey(c.at)))
  const made: Drop[] = []
  const places: number[] = []
  for (const [i, t] of taken.entries()) {
    if (!t.loose || t.carry <= 0) continue
    const d = makeDrop(o.x + BigInt(t.at[0]), o.y + BigInt(t.at[1]), o.z + BigInt(t.at[2]), s.plane, t.carry, now)
    // A test drop (the WALL's) floats and carries nothing (lib/terrain/quarry.ts Drop.test). A grant strike's drop on
    // the ground is an ordinary one, carried when picked up (owner, 2026-12-17).
    if (t.test) d.test = true
    // Salvage's own, of ground nobody changed: it counts toward the next recipe once picked up (lib/salvage/salvage.ts).
    // A preview grant's counts for nothing, as in MINING.
    else if (!t.grant && t.natural && salvaged.has(cellKey(t.at))) d.salvaged = true
    made.push(d)
    places.push(i)
  }
  if (s.db) rows = dropRows(s.owner, made, places.map((p) => [p]))
  if (made.length) useQuarry.getState().addLoose(s.owner, made)
  takeBackTaken(s, taken, made, places)
  return taken
}

/** For tests: everything back to rest, the pool emptied. */
export function resetSwarmForTest(): void {
  for (const l of shipLooks()) l.launchFrom?.reset?.()
  if (fireTimer !== null) clearTimeout(fireTimer)
  fireTimer = null
  if (switchTimer !== null) clearTimeout(switchTimer)
  switchTimer = null
  if (closeTimer !== null) clearTimeout(closeTimer)
  closeTimer = null
  launchKicks.clear()
  if (flushTimer !== null) clearTimeout(flushTimer)
  flushTimer = null
  queued.length = 0
  claimed.clear()
  lastFlush = -Infinity
  for (const f of swarmPool.flights) { if (f.timer !== null) clearTimeout(f.timer); f.timer = null; f.live = false }
  swarmPool.next = 0
  swarmImpacts.list.length = 0
  side = 1
  useSwarm.setState({ phase: 'idle', since: null, firingAt: null, launched: 0, lastLaunchAt: null })
}

// The pod put down (another slot chosen) or TERRAIN left: the hold and the barrage end.
// WEAPON never folds back while LAUNCH is held from it (store/useSeatWeapon.ts foldWeaponOnTap).
setLaunchingProbe(() => useSwarm.getState().phase !== 'idle')

// A profile chosen while firing takes its beat at once (rebeat).
useSwarmProfile.subscribe((p, prev) => { if (p.active !== prev.active) rebeat() })

useTerrain.subscribe((t, prev) => {
  if (t.inventory === prev.inventory && t.active === prev.active) return
  if (useSwarm.getState().phase !== 'idle' && (!t.active || (!podInHand(t.inventory) && !seatPodReady(t.inventory)))) releaseLaunch()
})
// Out of a seat while its launchers fire: the barrage ends, unless the pod is in hand.
useShip.subscribe((s, prev) => {
  if (s.seated === prev.seated || useSwarm.getState().phase === 'idle') return
  if (!podInHand() && !seatPodReady()) releaseLaunch()
})

// Development only: the swarm, for browser probes (never in a production build).
if (import.meta.env.DEV && typeof window !== 'undefined') {
  (window as unknown as { __swarm?: unknown }).__swarm = { useSwarm, holdLaunch, releaseLaunch, launchOne, swarmPool, swarmImpacts }
}
