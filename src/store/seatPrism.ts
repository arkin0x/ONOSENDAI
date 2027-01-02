/**
 * seatPrism.ts - TRIARCH's dual PRISM laser firing (owner's ruling, onosendai/ships/SHIP-CAPABILITIES.md ship 5; the
 * numbers are lib/ships/triarch/prism.ts): while LASER is held from a seat whose WEAPON has it, ten rays leave the two
 * emitters on the bow flanks, PRISM_RATE pulses a second, the first the moment it is pressed (a tap is one pulse of the
 * wide fan). Held, the fans close over PRISM_FOCUS_S on one point ahead (what is aimed at, else PRISM_FOCUS_G) and each
 * ray's damage rises; let go, it is the wide fan again.
 *
 * What a ray does to a block is the chain gun's own rule and the chain gun's own code (store/seatGun.ts): its damage
 * counts toward the block as rounds do (lib/ships/gatling.ts roundsFor, HitTally), and once it has taken enough it
 * comes LOOSE whole (store/useSwarm.ts strikeCells, the same record), never destroyed. The same blocks take nothing:
 * a WORK PAD's, one past the ring you publish from or in a chunk you cannot build in (useTerrain.ts strikeGate), and
 * one someone else placed (strikeResists). The loosened are written in batches, held back while the walk is ahead of
 * the chain, exactly as the gun's are. It spends nothing: the cores never run out.
 *
 * A ray that crosses another person before it ends is noted (prismFx.struck) and drawn (scene/PrismFx.tsx): a hit you
 * can see. Nothing is sent and nothing happens to them: there is no damage between players in the protocol, and none is
 * made up here.
 */

import { create } from 'zustand'
import { padBlockAt, withPadBlocks } from '../lib/ships/workPad'
import { HitTally, roundsFor } from '../lib/ships/gatling'
import { PRISM_FOCUS_G, PRISM_NEAREST_G, PRISM_RANGE, PRISM_RATE, prismAt, prismColour, prismDir, prismFx, prismYaw, type PrismAt } from '../lib/ships/triarch/prism'
import { TRIARCH_EYE, TRIARCH_PRISM } from '../lib/ships/triarch/look'
import { prismHold, prismPulseSound } from '../lib/ships/sound/prismSound'
import { blockBreak } from '../lib/ships/sound/gatlingSound'
import { terrainCursor } from '../lib/terrain/terrainCursor'
import { aimTest, raycast } from '../lib/terrain/raycast'
import { kAt } from '../lib/terrain/generate'
import { UNKNOWN_KIND, blockKind, kindId } from '../lib/terrain/blocks'
import { burstBlock, burstColour, gunBursts } from '../lib/ships/brawler/blockBurst'
import { STRIKE_COALESCE_MS } from '../lib/swarm/swarmRules'
import { FLUID_PAUSE_AT } from '../lib/fluidWalk'
import { offsetOf, strikeGate, strikeResists, terrainSession, type TerrainSession } from './useTerrain'
import { strikeCells } from './useSwarm'
import { seatHas, setLasingProbe } from './useSeatWeapon'
import { useShip } from './useShip'
import { usePresence } from './usePresence'
import { eventsAhead } from './walkAhead'

/** How often the laser is looked at while held, ms. */
const TICK_MS = 33
/** How near a ray must pass a person to cross them, gibsons. */
export const PRISM_PERSON_G = 1.2

/** When LASER was taken hold of (performance.now), or null. */
export const usePrism = create<{ since: number | null }>(() => ({ since: null }))

const tally = new HitTally()
let timer: ReturnType<typeof setInterval> | null = null
let owed = 0, last = 0
let pending: Array<[number, number, number]> = []
const pendingKeys = new Set<string>()
let pendingField: TerrainSession | null = null
let flushAt = 0
const at: PrismAt = prismAt(0)
const up = [0, 0, 0], right = [0, 0, 0], meet = [0, 0, 0], dir = [0, 0, 0], rgb = [0, 0, 0], col = [0, 0, 0]
const from: [number, number, number] = [0, 0, 0]
/** The people a ray may cross, in the field's cells, found once a pulse. */
const people: Array<{ at: [number, number, number]; who: string }> = []

function kOfCell(s: TerrainSession, c: readonly number[]): number {
  const o = s.world.origin
  return kAt(o.x + BigInt(c[0]), o.y + BigInt(c[1]), o.z + BigInt(c[2]), s.plane)
}

/** What a ray meets: the pad's blocks over the field's, and nothing where a block it broke loose waits for its batch. */
function rayReader(s: TerrainSession): (x: number, y: number, z: number) => number {
  const read = withPadBlocks(s)
  if (!pendingKeys.size || pendingField !== s) return read
  return (x, y, z) => (pendingKeys.has(`${x},${y},${z}`) ? 0 : read(x, y, z))
}

/** The ship's own starboard and up from the aim, as the chain gun takes them (level: the up square to the look). */
function frame(look: readonly number[]): void {
  const ux = -look[1] * look[0], uy = 1 - look[1] * look[1], uz = -look[1] * look[2]
  const ul = Math.hypot(ux, uy, uz) || 1
  up[0] = ux / ul; up[1] = uy / ul; up[2] = uz / ul
  right[0] = look[1] * up[2] - look[2] * up[1]
  right[1] = look[2] * up[0] - look[0] * up[2]
  right[2] = look[0] * up[1] - look[1] * up[0]
}

/** Everyone else in this field's plane, near enough to be crossed. */
function findPeople(s: TerrainSession, eye: readonly number[]): void {
  people.length = 0
  try {
    for (const p of Object.values(usePresence.getState().people)) {
      if (p.plane !== s.plane) continue
      const o = offsetOf(s, p.position)
      if (Math.hypot(o[0] - eye[0], o[1] - eye[1], o[2] - eye[2]) > PRISM_RANGE + 2) continue
      people.push({ at: [o[0], o[1], o[2]], who: p.pubkey })
    }
  } catch { /* nobody known */ }
}

/** The first person the ray from `o` along `d` passes within PRISM_PERSON_G of, before `reach`: how far along, or -1. */
function crossed(o: readonly number[], d: readonly number[], reach: number): { along: number; who: string } | null {
  let best: { along: number; who: string } | null = null
  for (const p of people) {
    const px = p.at[0] - o[0], py = p.at[1] - o[1], pz = p.at[2] - o[2]
    const along = px * d[0] + py * d[1] + pz * d[2]
    if (along < 0 || along > reach) continue
    const off = Math.hypot(px - d[0] * along, py - d[1] * along, pz - d[2] * along)
    if (off <= PRISM_PERSON_G && (!best || along < best.along)) best = { along, who: p.who }
  }
  return best
}

/**
 * Where the rays stand now, and with `strike` one pulse of them: each ray from its emitter toward the meeting point,
 * turned by its place in the fan; what it strikes takes its damage. How many blocks came loose.
 */
function cast(s: TerrainSession, eye: readonly number[], look: readonly number[], now: number, strike: boolean): number {
  frame(look)
  prismAt(prismFx.t, at)
  const read = rayReader(s)
  // The meeting point: what the aim is on, else PRISM_FOCUS_G ahead; never nearer than the bow.
  const aimed = raycast([eye[0], eye[1], eye[2]], [look[0], look[1], look[2]], PRISM_RANGE, aimTest(read))
  const far = Math.max(PRISM_NEAREST_G, aimed ? aimed.distance : PRISM_FOCUS_G)
  for (let a = 0; a < 3; a++) meet[a] = eye[a] + look[a] * far
  if (strike) findPeople(s, eye)
  const gate = strike ? strikeGate(s) : null
  let broke = 0, struck = false
  for (let n = 0; n < prismFx.rays.length; n++) {
    const side: 1 | -1 = n < 5 ? 1 : -1, i = (n % 5) - 2
    const ray = prismFx.rays[n]
    // The emitter, from the pilot's eye: to starboard or port, below, and behind the bridge (triarch/look.ts).
    const ox = side * TRIARCH_PRISM[0] - TRIARCH_EYE[0], oy = TRIARCH_PRISM[1] - TRIARCH_EYE[1], oz = -(TRIARCH_PRISM[2] - TRIARCH_EYE[2])
    for (let a = 0; a < 3; a++) from[a] = eye[a] + right[a] * ox + up[a] * oy + look[a] * oz
    prismDir(from, meet, prismYaw(side, i, at), up, dir)
    // Cast from open space: the emitter may stand in a block the hull has nosed into, and the ray still leaves it.
    const hit = raycast(from, [dir[0], dir[1], dir[2]], PRISM_RANGE, aimTest(read, true), 'skip')
    let reach = hit ? hit.distance : PRISM_RANGE
    const person = strike ? crossed(from, dir, reach) : null
    if (person) {
      reach = person.along
      prismFx.struck.when = now; prismFx.struck.who = person.who
      for (let a = 0; a < 3; a++) prismFx.struck.at[a] = from[a] + 0.5 + dir[a] * reach
    }
    for (let a = 0; a < 3; a++) { ray.from[a] = from[a] + 0.5; ray.to[a] = from[a] + 0.5 + dir[a] * reach }
    ray.hit = !!hit || !!person
    prismColour(side, i, at.white, col)
    ray.colour[0] = col[0]; ray.colour[1] = col[1]; ray.colour[2] = col[2]
    if (!strike || !hit || person || !gate) continue
    struck = true
    const c = hit.cell, key = `${c[0]},${c[1]},${c[2]}`
    // The chain gun's own refusals: a WORK PAD's block, out of the ring or a chunk you cannot build in, someone else's.
    if (pendingKeys.has(key) || padBlockAt(s, c[0], c[1], c[2]) > 0 || gate(c) || strikeResists(c, s)) continue
    const id = s.world.blockCs(c[0], c[1], c[2])
    if (tally.hit(key, roundsFor(id, kOfCell(s, c)), at.dmg)) {
      burstBlock(gunBursts, [c[0] + 0.5, c[1] + 0.5, c[2] + 0.5], burstColour((blockKind(kindId(id)) ?? UNKNOWN_KIND).color, rgb), now)
      broke++
      if (pendingField !== s) { pending = []; pendingKeys.clear(); pendingField = s }
      pending.push([c[0], c[1], c[2]])
      pendingKeys.add(key)
    }
  }
  if (strike) { prismFx.pulsedAt = now; if (struck) prismFx.hitAt = now }
  return broke
}

/** The blocks loosened since the last batch, written together; held back while the walk is too far ahead of the chain. */
function flush(now: number, force = false): void {
  if (!pending.length) return
  if (!force && now < flushAt) return
  const s = terrainSession
  if (!s || s !== pendingField) { pending = []; pendingKeys.clear(); pendingField = null; return }
  if (eventsAhead() >= FLUID_PAUSE_AT) return
  flushAt = now + STRIKE_COALESCE_MS
  const cells = pending.map((c) => ({ at: c, loose: true }))
  pending = []
  pendingKeys.clear()
  strikeCells(s, cells)
}

/** One look at the laser: its focus moved on, its rays stood where they point, pulses owed struck, the loosened written. Exported for tests. */
export function prismTick(now: number = performance.now()): void {
  const dt = last > 0 ? Math.min(0.25, Math.max(0, (now - last) / 1000)) : 0
  last = now
  const s = terrainSession, eye = terrainCursor.eye, look = terrainCursor.look
  if (prismFx.held && s && eye && look) {
    prismFx.t = Math.max(0, (now - prismFx.since) / 1000)
    owed += dt * PRISM_RATE
    const n = Math.floor(owed)
    owed -= n
    let broke = 0
    // Several pulses owed after a slow frame strike as one look; the rays stand where they point either way.
    if (n > 0) { for (let i = 0; i < n; i++) broke += cast(s, eye, look, now, true); prismPulseSound(prismFx.t) }
    else cast(s, eye, look, now, false)
    if (broke) blockBreak(broke, now)
  }
  flush(now)
  if (!prismFx.held && !pending.length) stop()
}

function start(): void {
  if (timer !== null) return
  last = 0
  timer = setInterval(() => prismTick(), TICK_MS)
}
function stop(): void {
  if (timer !== null) { clearInterval(timer); timer = null }
  owed = 0
}

/** Hold LASER: the first pulse leaves at once, the wide fan. Only from a seat whose WEAPON has it. */
export function holdPrism(now: number = performance.now()): void {
  if (!seatHas('laser') || usePrism.getState().since !== null) return
  prismFx.held = true; prismFx.since = now; prismFx.t = 0
  // The first pulse is owed now.
  owed = 1; last = 0
  usePrism.setState({ since: now })
  prismHold(true)
  start()
  prismTick(now)
}

/** Let LASER go: the fans are wide again the next time. */
export function releasePrism(now: number = performance.now()): void {
  if (usePrism.getState().since === null) { prismFx.held = false; return }
  prismFx.held = false; prismFx.letGoAt = now; prismFx.t = 0
  tally.clear()
  usePrism.setState({ since: null })
  prismHold(false)
  flush(now, true)
}

setLasingProbe(() => usePrism.getState().since !== null)

// Out of the seat (or into another ship), the laser lets go.
useShip.subscribe((s, prev) => { if (s.seated !== prev.seated) releasePrism() })

/** For tests: everything back to rest. */
export function resetSeatPrismForTest(): void {
  stop(); tally.clear(); pending = []; pendingKeys.clear(); pendingField = null; flushAt = 0; last = 0; owed = 0
  prismFx.held = false; prismFx.t = 0; prismFx.since = -Infinity
  usePrism.setState({ since: null })
}
