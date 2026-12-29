/**
 * swarmPod.test.ts - the swarm pod in play (DESIGN-2026-12-16 §1.2 to §1.5):
 * LAUNCH's 3 s spin-up, then a missile every 200 ms exactly, strictly right
 * then left, one spent each; letting go or the last missile stops it; with
 * nothing under the reticle nothing launches and nothing is spent; a missile
 * that finds no block bursts in the air and writes nothing; strikes write
 * through your own layer with no inventory and no mining credit, loose blocks
 * floating as drops, and destroyed cells never read as mined; the tour writes
 * nothing. Under the preview grant strikes and the wall are kept on the
 * device (a reload keeps them) and never published (the preview's hold), the
 * wall mints nothing, and `?swarm=0` undoes the grant's bar (review of #1301).
 * A grant strike on the ground is otherwise a real one: its loose blocks are
 * carried when picked up and read as mined (owner, 2026-12-17).
 */

import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
}

const relay = vi.hoisted(() => ({ published: [] as unknown[] }))
// Someone else's home (rule C), when a test says so: by default the app's own answer.
const homes = vi.hoisted(() => ({ others: null as null | ((key: string, not: readonly string[]) => boolean) }))
// Chunks someone else surveyed for you, when a test says so.
const shown = vi.hoisted(() => new Set<string>())
vi.mock('../terrainShare', async (orig) => {
  const real = await orig<typeof import('../terrainShare')>()
  return { ...real, surveyedForYou: (key: string) => shown.has(key) || real.surveyedForYou(key), othersHomeHere: (key: string, not: readonly string[] = []) => (homes.others ? homes.others(key, not) : real.othersHomeHere(key, not)) }
})
// The preview's host (lib/blueprint/devGrant.ts): a test has no location, which reads as production.
const host = vi.hoisted(() => ({ preview: true }))
vi.mock('../../lib/blueprint/devGrant', async (orig) => ({ ...(await orig<typeof import('../../lib/blueprint/devGrant')>()), previewHost: () => host.preview }))
// The panel's sounds watched (each still the real one): when the clicks play against the lid's motion.
vi.mock('../../lib/swarm/swarmSound', async (orig) => {
  const real = await orig<typeof import('../../lib/swarm/swarmSound')>()
  return { ...real, coverClose: vi.fn(real.coverClose), armClick: vi.fn(real.armClick), warmUp: vi.fn(real.warmUp) }
})
vi.mock('../../lib/relay', () => ({
  publishMany: vi.fn(async (events: unknown[]) => { relay.published.push(...events); return { ok: true } }),
  publish: vi.fn(async (e: unknown) => { relay.published.push(e); return { ok: true } }),
  query: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
}))

import { useCyberspace } from '../useCyberspace'
import { useWalk } from '../useWalk'
import { destroyedIn, flushSpends, forgetWallsForTest, grantedSwarm, sandboxed, setTerrainSession, strikeGate, strikeResists, terrainSession, useTerrain, salvageTierNow } from '../useTerrain'
import { SPEND_BATCH_MS, inventoryRecordFor, inventorySettled, setInventoryDeps } from '../inventorySync'
import { useQuarry } from '../useQuarry'
import { setTouring } from '../tourBuilds'
import { holdSmash } from '../../lib/blueprint/smashRun'
import { useShip } from '../useShip'
import { holdFire, releaseFire, resetSeatWeaponForTest } from '../useSeatWeapon'
import { resetSeatGunForTest } from '../seatGun'
import { useSmashHold } from '../../terrain/smashHold'
import { BRAWLER } from '../../lib/ships/shipDef'
import '../../lib/ships/looks'
import { GUN_SPINUP_MS } from '../../lib/ships/seatWeapon'
import { roundsFor } from '../../lib/ships/gatling'
import { kAt } from '../../lib/terrain/generate'
import { useFollowView } from '../followView'
import { POOL_DESKTOP, POOL_PHONE, SLOT_CLEAR_MS, flushStrikes, flyOn, freeSlot, holdLaunch, launchOne, nextBeat, releaseLaunch, resetSwarmForTest, swarmImpacts, swarmPool, useSwarm } from '../useSwarm'
import { FLIGHT_MAX_S } from '../../lib/swarm/swarmFlight'
import { COVER_CLOSE_MS, PANEL_TIMING, PanelMotion } from '../../lib/swarm/panelMotion'
import * as sound from '../../lib/swarm/swarmSound'
import { MISSILE_GIFT, holdsTypeOf } from '../../lib/blueprint/gameBlueprint'
import { makeDrop } from '../../lib/terrain/quarry'
import { miningRecordFor } from '../miningStats'
import { SURVEYED, openTerrainDb, POD_ID, emptyInventory, isPod, readDestroyedRow, readKept, withShip } from '../../lib/terrain/terrainDb'
import { chunkKey, chunkOf } from '../../lib/terrain/coords'
import { EMPTY } from '../../lib/terrain/blocks'
import { terrainCursor } from '../../lib/terrain/terrainCursor'
import { BLAST_SHAPE, LAUNCH_EVERY_MS, LAUNCH_SPINUP_MS, STRIKE_COALESCE_MS, planStrike, seeded } from '../../lib/swarm/swarmRules'
import { DASH_MAX_S, PATH_FLOATS } from '../../lib/swarm/swarmFlight'
import { salvageNow, useSwarmTuning } from '../../lib/swarm/swarmTuning'
import { SALVAGE_SHARES } from '../../lib/salvage/salvage'
import { PROFILE_KEY, SWARM_PROFILES, useSwarmProfile } from '../../lib/swarm/swarmProfiles'
import { flightTime } from '../../lib/swarm/swarmFlight'
import { perMissile, resetSwarmStats, useSwarmStats } from '../../lib/swarm/swarmStats'
import { scanSwarmLeftovers, setSwarmGrantForTest, swarmHeld } from '../../lib/swarm/swarmGrant'
import { cardFor } from '../../terrain/surveyCardState'
import { solid } from '../../lib/terrain/blocks'
import type { Position } from '../../lib/space'
import { AMMO_CAN_ROUNDS } from '../../lib/ships/ammoCan'

let run = 0
let A = ''
const HEAD = { x: 0x1234567890abcdef12350n, y: 0xfedcba0987654321fed90n, z: 0x0f0f0f0f0f0f0f0f0f0f0n }
const T = () => useTerrain.getState()
const settle = (ms = 30): Promise<void> => new Promise((r) => setTimeout(r, ms))

function as(pubkey: string, at: Position = HEAD): void {
  useCyberspace.setState({ identity: { pubkey, npub: '' }, position: { ...at }, cursor: { ...at }, anchor: { ...at }, plane: 0, walking: false, spectate: null, exploreIndex: null, transit: null, live: false })
}

async function openWithPod(missiles: number): Promise<void> {
  await T().enter()
  const key = chunkKey(chunkOf(HEAD.x, HEAD.y, HEAD.z, 0))
  if (!terrainSession!.world.slotByKey(key)?.surveyed) await T().survey(key)
  await settle()
  T().gainPod()
  if (missiles) T().gainMissiles(missiles)
  T().selectSlot(T().inventory.hotbar.findIndex(isPod))
}

function groundAt(x: number, z: number): [number, number, number] {
  const s = terrainSession!
  for (let y = 30; y >= 4; y--) if (s.world.blockCs(x, y, z) !== EMPTY && s.world.blockCs(x, y + 1, z) === EMPTY) return [x, y, z]
  throw new Error('no ground here')
}

/** Look straight down at the ground under (x, z) from a few cells above it (the raycast's frame: a cell centred on its integer). */
function aimDownAt(x: number, z: number): [number, number, number] {
  const g = groundAt(x, z)
  terrainCursor.eye = [g[0], g[1] + 5, g[2]]
  terrainCursor.look = [0, -1, 0]
  return g
}

/** A mining counter, all this identity's devices together. */
const counter = (name: string): number => Object.values(miningRecordFor(A).devices).reduce((n, d) => n + ((d.c as Record<string, number> | undefined)?.[name] ?? 0), 0)

/** Open sky over the chunk you stand in from height `y` up (the chunks over it are not surveyed: open space too). */
function clearAbove(y: number): void {
  const s = terrainSession!
  for (let yy = y; yy < 32; yy++) for (let z = 0; z < 32; z++) for (let x = 0; x < 32; x++) s.world.setCs(x, yy, z, EMPTY)
}

/** Flat ground of Gridstone over the whole chunk you stand in, as its ground and yours: solid to height `top`, open above. */
function flatGround(top: number): void {
  const s = terrainSession!
  for (let y = 0; y < 32; y++) for (let z = 0; z < 32; z++) for (let x = 0; x < 32; x++) {
    const id = y <= top ? 1 : EMPTY
    s.world.setCs(x, y, z, id)
    const at = s.world.locate(x, y, z)
    const slot = at.slot as unknown as { own?: Uint8Array; generated?: Uint8Array }
    if (slot.own) slot.own[at.cell] = id
    if (slot.generated) slot.generated[at.cell] = id
  }
}

const pendingOps = (): number => [...terrainSession!.pending.values()].reduce((n, l) => n + l.length, 0)

beforeEach(async () => {
  if (T().active) await T().exit()
  setTerrainSession(null)
  useTerrain.setState({ active: false, loading: false })
  run++
  A = run.toString(16).padStart(64, 'd')
  useWalk.setState({ gravity: false })
  useQuarry.setState({ charges: [], drops: [], owner: '', version: 0, tally: { placed: 0, quarried: 0 } })
  relay.published.length = 0
  resetSwarmForTest()
  resetSwarmStats()
  // No preview grant at load (it would add test missiles); the scatter tests turn it on after, for the preview's tuning.
  setSwarmGrantForTest(false)
  useSwarmProfile.setState({ active: 'scatter' })
  useSwarmTuning.getState().reset('scatter')
  useSwarmTuning.getState().reset('focus')
  as(A)
})

afterEach(() => { resetSwarmForTest(); vi.useRealTimers(); setSwarmGrantForTest(false); homes.others = null; host.preview = true; shown.clear() })

/** A reload: TERRAIN closed, the page gone, the field read again from what the device kept (the wall's cells too). */
async function reload(): Promise<void> {
  await T().exit()
  setTerrainSession(null)
  useTerrain.setState({ active: false, loading: false })
  forgetWallsForTest()
  await T().enter()
  await settle()
}

describe('LAUNCH (DESIGN §1.2)', () => {
  it('spins up for 3 s with nothing spent, then fires every 50 ms exactly, right then left, one missile each', async () => {
    await openWithPod(10)
    aimDownAt(16, 16)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
    const t0 = performance.now()
    holdLaunch()
    expect(useSwarm.getState().phase).toBe('spinning')
    vi.advanceTimersByTime(LAUNCH_SPINUP_MS - 1)
    expect(useSwarm.getState().launched).toBe(0)
    expect(T().inventory.missiles).toBe(10)
    vi.advanceTimersByTime(1)
    expect(useSwarm.getState().phase).toBe('firing')
    expect(useSwarm.getState().launched).toBe(1)
    const times: number[] = [useSwarm.getState().lastLaunchAt! - t0]
    for (let n = 2; n <= 5; n++) {
      vi.advanceTimersByTime(LAUNCH_EVERY_MS - 1)
      expect(useSwarm.getState().launched).toBe(n - 1)
      vi.advanceTimersByTime(1)
      expect(useSwarm.getState().launched).toBe(n)
      times.push(useSwarm.getState().lastLaunchAt! - t0)
    }
    expect(times).toEqual([0, 1, 2, 3, 4].map((i) => LAUNCH_SPINUP_MS + i * LAUNCH_EVERY_MS))
    expect(T().inventory.missiles).toBe(5)
    // Strictly alternating shoulders: 1 right, -1 left (the side is packed with each path).
    const sides = [0, 1, 2, 3, 4].map((i) => swarmPool.paths[i * PATH_FLOATS + 15])
    expect(sides).toEqual([1, -1, 1, -1, 1])
    releaseLaunch()
    expect(useSwarm.getState().phase).toBe('idle')
    vi.advanceTimersByTime(2000)
    expect(useSwarm.getState().launched).toBe(5)
    expect(T().inventory.missiles).toBe(5)
  })

  it('the panel\'s clicks keep to the lid: the toggle and the warm-up at 1 s, the close\'s click when the lid lands shut (owner, 2026-12-17)', async () => {
    await openWithPod(10)
    aimDownAt(16, 16)
    const close = vi.mocked(sound.coverClose), arm = vi.mocked(sound.armClick), warm = vi.mocked(sound.warmUp)
    close.mockClear(); arm.mockClear(); warm.mockClear()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
    holdLaunch()
    vi.advanceTimersByTime(PANEL_TIMING.switchAtMs - 1)
    expect(arm).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(arm).toHaveBeenCalledTimes(1)
    expect(warm).toHaveBeenCalledTimes(1)
    // Let go mid-salvo: the lid starts down at once, the click only as it lands.
    vi.advanceTimersByTime(LAUNCH_SPINUP_MS - PANEL_TIMING.switchAtMs + 200)
    releaseLaunch()
    const m = new PanelMotion()
    m.step({ phase: 'firing', since: null, firingAt: 0, lastLaunchAt: 0, ammo: 5, reduced: false }, 10)
    expect(m.step({ phase: 'idle', since: null, firingAt: null, lastLaunchAt: null, ammo: 5, reduced: false }, 10).state).toBe('closing')
    expect(close).not.toHaveBeenCalled()
    vi.advanceTimersByTime(COVER_CLOSE_MS - 1)
    expect(close).not.toHaveBeenCalled()
    expect(m.step({ phase: 'idle', since: null, firingAt: null, lastLaunchAt: null, ammo: 5, reduced: false }, 10 + COVER_CLOSE_MS - 1).cover).toBeGreaterThan(0)
    vi.advanceTimersByTime(1)
    expect(close).toHaveBeenCalledTimes(1)
    expect(m.step({ phase: 'idle', since: null, firingAt: null, lastLaunchAt: null, ammo: 5, reduced: false }, 10 + COVER_CLOSE_MS).cover).toBe(0)
    // Let go early (0.5 s) and held again before the lid lands: it never lands, no click; the toggle never clicked.
    close.mockClear(); arm.mockClear()
    holdLaunch()
    vi.advanceTimersByTime(500)
    releaseLaunch()
    vi.advanceTimersByTime(COVER_CLOSE_MS / 2)
    holdLaunch()
    vi.advanceTimersByTime(COVER_CLOSE_MS)
    expect(close).not.toHaveBeenCalled()
    releaseLaunch()
    vi.advanceTimersByTime(COVER_CLOSE_MS)
    expect(close).toHaveBeenCalledTimes(1)
    expect(arm).not.toHaveBeenCalled()
  })

  it('let go during the spin-up: nothing launches, nothing is spent, and the next hold spins up from zero', async () => {
    await openWithPod(10)
    aimDownAt(16, 16)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
    holdLaunch()
    vi.advanceTimersByTime(2000)
    releaseLaunch()
    vi.advanceTimersByTime(5000)
    expect(useSwarm.getState().launched).toBe(0)
    expect(T().inventory.missiles).toBe(10)
    holdLaunch()
    vi.advanceTimersByTime(LAUNCH_SPINUP_MS - 1)
    expect(useSwarm.getState().phase).toBe('spinning')
    releaseLaunch()
  })

  it('F on the camera\'s way back into your eye from VIEW starts no launch; once it is home it does (review of #1396)', async () => {
    await openWithPod(10)
    aimDownAt(16, 16)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
    useFollowView.setState({ away: true })
    try {
      holdSmash()
      expect(useSwarm.getState().phase).toBe('idle')
      useFollowView.setState({ away: false })
      holdSmash()
      expect(useSwarm.getState().phase).toBe('spinning')
      releaseLaunch()
    } finally { useFollowView.setState({ away: false }) }
  })

  it('stops at the last missile; at 0 the pod spins up but nothing leaves', async () => {
    await openWithPod(3)
    aimDownAt(16, 16)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
    holdLaunch()
    vi.advanceTimersByTime(LAUNCH_SPINUP_MS + 10 * LAUNCH_EVERY_MS)
    expect(useSwarm.getState().launched).toBe(3)
    expect(useSwarm.getState().phase).toBe('idle')
    expect(T().inventory.missiles).toBe(0)
    releaseLaunch()
    holdLaunch()
    vi.advanceTimersByTime(LAUNCH_SPINUP_MS + 5 * LAUNCH_EVERY_MS)
    expect(useSwarm.getState().launched).toBe(0)
    expect(useSwarm.getState().phase).toBe('idle')
    expect(T().inventory.missiles).toBe(0)
  })

  it('with nothing under the reticle, nothing launches and nothing is spent', async () => {
    await openWithPod(10)
    const g = groundAt(16, 16)
    clearAbove(g[1] + 1)
    terrainCursor.eye = [g[0], g[1] + 3, g[2]]
    terrainCursor.look = [0, 1, 0]
    const v = swarmPool.version
    expect(launchOne()).toBe(false)
    expect(T().inventory.missiles).toBe(10)
    expect(swarmPool.version).toBe(v)
  })
})

describe('the strike (DESIGN §1.3 to §1.5)', () => {
  it('writes through your own layer in one batch: no blocks carried, no mining credit, destroyed cells never mined', async () => {
    await openWithPod(10)
    const s = terrainSession!
    const g = groundAt(10, 10)
    const read = (x: number, y: number, z: number): number => s.world.blockCs(x, y, z)
    const counts = { ...T().inventory.counts }
    const mined = counter('mined'), quarried = counter('quarried')
    const before = pendingOps()
    // A strike with no salvage: every cell destroyed.
    const plan = planStrike(g, read, solid, () => false, seeded(1), { salvage: 0 })
    expect(plan.cells.length).toBeGreaterThanOrEqual(3)
    expect(plan.cells.some((c) => c.loose)).toBe(false)
    const taken = T().strike(plan.cells)
    expect(taken.length).toBe(plan.cells.length)
    for (const c of plan.cells) expect(read(...c.at)).toBe(EMPTY)
    expect(pendingOps()).toBe(before + plan.cells.length)
    expect(T().inventory.counts).toEqual(counts)
    expect(counter('mined')).toBe(mined)
    expect(counter('quarried')).toBe(quarried)
    const key = s.world.slotAtCs(g[0], g[1], g[2])!.key
    const destroyed = await destroyedIn(key)
    for (const c of plan.cells) expect(destroyed.has(s.world.locate(...c.at).cell)).toBe(true)
  })

  it('the 31-cell blast at the field\'s edge: a cell where nothing may be written is skipped, the rest go; a locked chunk: nothing (rule C: the home test below)', async () => {
    await openWithPod(10)
    const s = terrainSession!
    const read = (x: number, y: number, z: number): number => s.world.blockCs(x, y, z)
    // A cell in the ground on the field's +X edge (the test field is one chunk, 32 across), every cell of its blast
    // inside the field solid; the 7 over the edge (x 32 to 34) in no chunk you may write.
    let hit: [number, number, number] | null = null
    for (let z = 4; z < 28 && !hit; z++) {
      for (let y = 26; y >= 3 && !hit; y--) {
        const c: [number, number, number] = [31, y, z]
        const blast = BLAST_SHAPE.map((d) => [c[0] + d[0], c[1] + d[1], c[2] + d[2]] as [number, number, number])
        if (blast.every((n) => n[0] >= 32 || read(...n) !== EMPTY)) hit = c
      }
    }
    expect(hit).not.toBeNull()
    const h = hit!
    const plan = planStrike(h, read, solid, (c) => strikeResists(c, s), () => 0.99)
    const mine = plan.cells.filter((c) => c.at[0] <= 31)
    expect(mine).toHaveLength(24)
    // A chunk this release cannot write (its stored revision unknown: locked, DECK-0009 §3.10): the strike writes nothing there.
    const key = s.world.slotAtCs(...h)!.key
    s.unknown.add(key)
    const before = pendingOps()
    expect(T().strike(mine)).toEqual([])
    for (const c of mine) expect(read(...c.at)).not.toBe(EMPTY)
    expect(pendingOps()).toBe(before)
    s.unknown.delete(key)
    // Writable: the 24 inside go, in one batch; one over the edge is passed over.
    const taken = T().strike([...mine, { at: [32, h[1], h[2]], loose: false }])
    expect(taken).toHaveLength(24)
    for (const c of mine) expect(read(...c.at)).toBe(EMPTY)
    expect(pendingOps()).toBe(before + 24)
  })

  it('a loose block floats as a drop and is not kept as destroyed; the drop is a Quarry drop', async () => {
    await openWithPod(10)
    const s = terrainSession!
    const g = groundAt(20, 20)
    const taken = T().strike([{ at: g, loose: true }])
    expect(taken).toHaveLength(1)
    expect(taken[0].carry).toBeGreaterThan(0)
    const key = s.world.slotAtCs(g[0], g[1], g[2])!.key
    expect((await destroyedIn(key)).has(s.world.locate(...g).cell)).toBe(false)
  })

  it('a barrage\'s strikes land as drops for the loose ones, with the strike counted as its own stat', async () => {
    await openWithPod(10)
    aimDownAt(12, 12)
    const before = pendingOps()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
    for (let i = 0; i < 4; i++) { expect(launchOne()).toBe(true); vi.advanceTimersByTime(LAUNCH_EVERY_MS) }
    vi.advanceTimersByTime(3000)
    flushStrikes()
    vi.useRealTimers()
    // Looking straight down, every ray finds the ground: each missile struck, written through your layer.
    expect(pendingOps()).toBeGreaterThan(before)
    expect(counter('missiles')).toBe(4)
    expect(counter('struck')).toBeGreaterThan(0)
    expect(counter('mined')).toBe(0)
    expect(T().inventory.missiles).toBe(6)
  })

  it('salvage rolls once a missile (owner, 2026-12-18): at salvage 1 on the preview, each missile that cleared a block brings back one, the drops added once a batch, never published', async () => {
    await openWithPod(10)
    setSwarmGrantForTest(true)
    flatGround(12)
    useSwarmTuning.getState().set({ salvage: 1, scatter: 0 })
    resetSwarmStats()
    aimDownAt(12, 12)
    const realStrike = T().strike
    const realAdd = useQuarry.getState().addLoose
    let batches = 0, adds = 0, made = 0
    useTerrain.setState({ strike: (cells) => { batches++; return realStrike(cells) } })
    useQuarry.setState({ addLoose: (owner, drops) => { adds++; made += drops.length; realAdd(owner, drops) } })
    try {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
      for (let i = 0; i < 4; i++) { expect(launchOne()).toBe(true); vi.advanceTimersByTime(LAUNCH_EVERY_MS) }
      vi.advanceTimersByTime(3000)
      flushStrikes()
      vi.useRealTimers()
    } finally { useTerrain.setState({ strike: realStrike }); useQuarry.setState({ addLoose: realAdd }) }
    const st = useSwarmStats.getState().session
    expect(st.landed).toBe(4)
    // One drop for each missile that cleared anything, however many blocks it cleared.
    expect(st.cleared).toBeGreaterThan(4)
    expect(made).toBe(st.landed - st.zero)
    expect(adds).toBeLessThanOrEqual(batches)
    await settle(50)
    expect(relay.published).toHaveLength(0)
  })

  it('the Salvage fitted to the pod sets the chance: 25% as it is made, 50 with II, 75 with III; what it brings back of natural ground is marked to count', async () => {
    await openWithPod(400)
    flatGround(12)
    aimDownAt(12, 12)
    const share = (): number => salvageNow(SALVAGE_SHARES[salvageTierNow('pod')])
    expect(share()).toBe(0.25)
    T().gainSalvage(2, 'b'); T().gainSalvage(3, 'c')
    expect(T().fitSalvage('compiler')).toBeNull()
    expect(T().fitSalvage('pod')).toBe(2)
    expect(share()).toBe(0.5)
    expect(T().fitSalvage('pod')).toBe(3)
    expect(share()).toBe(0.75)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
    for (let i = 0; i < 12; i++) { expect(launchOne()).toBe(true); vi.advanceTimersByTime(LAUNCH_EVERY_MS) }
    vi.advanceTimersByTime(3000)
    flushStrikes()
    vi.useRealTimers()
    const drops = useQuarry.getState().drops
    expect(drops.length).toBeGreaterThan(0)
    expect(drops.length).toBeLessThanOrEqual(12)
    expect(drops.every((d) => d.salvaged)).toBe(true)
  })

  it('each strike\'s flash is sized for the blocks it cleared, set as it lands; a burst in the air is the smallest', async () => {
    await openWithPod(10)
    flatGround(12)
    aimDownAt(12, 12)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
    expect(launchOne()).toBe(true)
    // At launch, the guess as things stand: straight down on flat ground, the 24 cells of the blast at or under the top.
    expect(swarmPool.cleared[0]).toBe(24)
    vi.advanceTimersByTime(3000)
    flushStrikes()
    vi.useRealTimers()
    expect(swarmPool.cleared[0]).toBe(24)
    expect(useSwarmStats.getState().session.cleared).toBe(24)
  })

  it('at 20 a second, strikes are written in batches: one strike (one recordMany) per STRIKE_COALESCE_MS, never one a missile', async () => {
    await openWithPod(20)
    aimDownAt(12, 12)
    const real = T().strike
    const batches: number[] = []
    useTerrain.setState({ strike: (cells) => { batches.push(cells.length); return real(cells) } })
    try {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
      for (let i = 0; i < 12; i++) { expect(launchOne()).toBe(true); vi.advanceTimersByTime(LAUNCH_EVERY_MS) }
      vi.advanceTimersByTime(3000)
      flushStrikes()
      vi.useRealTimers()
    } finally { useTerrain.setState({ strike: real }) }
    // Twelve strikes over about 600 ms: the first written as it lands, the rest in batches a STRIKE_COALESCE_MS apart.
    expect(batches.length).toBeGreaterThan(1)
    expect(batches.length).toBeLessThanOrEqual(Math.ceil((12 * LAUNCH_EVERY_MS) / STRIKE_COALESCE_MS) + 2)
    expect(T().inventory.missiles).toBe(8)
    expect(counter('missiles')).toBe(12)
  })

  it('real missiles at 20 a second: the synced record is stored at most once a SPEND_BATCH_MS, and every spend lands', async () => {
    await openWithPod(30)
    aimDownAt(12, 12)
    await inventorySettled()
    const me = useCyberspace.getState().identity.pubkey
    const prev = setInventoryDeps(null)
    const stores: number[] = []
    setInventoryDeps({ ...prev, update: (key, f) => { if (key.endsWith(me)) stores.push(performance.now()); return prev.update(key, f) } })
    const spentBefore = inventoryRecordFor(me).devices[Object.keys(inventoryRecordFor(me).devices)[0] ?? '']?.s.missile ?? 0
    try {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
      for (let i = 0; i < 20; i++) { expect(launchOne()).toBe(true); vi.advanceTimersByTime(LAUNCH_EVERY_MS) }
      vi.useRealTimers()
      // A second of spends: about four stores, never twenty.
      expect(stores.length).toBeLessThanOrEqual(Math.ceil((20 * LAUNCH_EVERY_MS) / SPEND_BATCH_MS) + 1)
      for (let i = 1; i < stores.length; i++) expect(stores[i] - stores[i - 1]).toBeGreaterThanOrEqual(SPEND_BATCH_MS - 1)
      // TERRAIN closing (or the page going): what waits is stored at once, nothing lost.
      flushSpends()
      await inventorySettled()
      const rec = inventoryRecordFor(me)
      const spent = Object.values(rec.devices).reduce((n, d) => n + (d.s.missile ?? 0), 0)
      expect(spent - spentBefore).toBe(20)
      expect(T().inventory.missiles).toBe(10)
    } finally { vi.useRealTimers(); setInventoryDeps(prev) }
  })

  it('the inventory row of a barrage is written at most every 250 ms, and at once when TERRAIN closes', async () => {
    await openWithPod(30)
    aimDownAt(12, 12)
    const s = terrainSession!
    const db = s.db!
    const put = vi.spyOn(IDBObjectStore.prototype, 'put')
    try {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
      for (let i = 0; i < 20; i++) { expect(launchOne()).toBe(true); vi.advanceTimersByTime(LAUNCH_EVERY_MS) }
      const rows = put.mock.calls.filter(([v]) => JSON.stringify(v ?? '').includes('"missiles"')).length
      expect(rows).toBeLessThanOrEqual(5)
      vi.useRealTimers()
      await T().exit()
      await settle(50)
      const kept = await readKept(db, s.owner, [])
      expect(kept.inventory.missiles).toBe(10)
    } finally { vi.useRealTimers(); put.mockRestore() }
  })

  it('a strike whose identity changed before its batch is written bursts, writing nothing', async () => {
    await openWithPod(10)
    const s = terrainSession!
    const g = aimDownAt(12, 12)
    setSwarmGrantForTest(true)
    useSwarmTuning.getState().set({ scatter: 0 })
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
    // Two at once, on one path: the first strike is written as it lands, the second waits for the next batch.
    expect(launchOne()).toBe(true)
    expect(launchOne()).toBe(true)
    vi.advanceTimersByTime(Math.ceil(swarmPool.flights[0].hitAt - performance.now()) + 1)
    const below: [number, number, number] = [g[0], g[1] - 1, g[2]]
    const under = s.world.blockCs(...below)
    as('e'.repeat(64))
    vi.advanceTimersByTime(1000)
    vi.useRealTimers()
    const last = swarmImpacts.list[swarmImpacts.list.length - 1]
    expect(last.burst).toBe(true)
    expect(last.blocks).toHaveLength(0)
    expect(s.world.blockCs(...below)).toBe(under)
  })

  describe('a chunk only someone else surveyed', () => {
    const TOP = 10
    /** The chunk beside yours along x, flat ground as high as yours, surveyed by someone else. */
    function beside(): string {
      const s = terrainSession!
      flatGround(TOP)
      const slot = s.world.slotAtCs(32, TOP, 16)!
      const ground = new Uint8Array(32 ** 3)
      for (let y = 0; y <= TOP; y++) for (let z = 0; z < 32; z++) for (let x = 0; x < 32; x++) ground[s.world.locate(32 + x, y, z).cell] = 1
      s.world.setBlocks(slot.key, ground, ground.slice())
      shown.add(slot.key)
      return slot.key
    }
    async function saved(owner: string, key: string): Promise<boolean> {
      const db = await openTerrainDb()
      const rows = await new Promise<Array<{ owner: string; chunk: string }>>((resolve) => { const r = db.transaction(SURVEYED, 'readonly').objectStore(SURVEYED).getAll(); r.onsuccess = () => resolve(r.result) })
      db.close()
      return rows.some((r) => r.owner === owner && r.chunk === key)
    }

    it('asking whether a missile may write there answers yes and claims nothing', async () => {
      await openWithPod(1)
      const key = beside()
      const s = terrainSession!
      const gate = strikeGate(s)
      expect(gate([36, TOP, 16])).toBeNull()
      expect(gate([-1, TOP, 16])).toBe('locked')
      expect(s.world.slotByKey(key)!.own).toBeFalsy()
      expect(s.surveyedKeys.has(key)).toBe(false)
      await settle()
      expect(await saved(A, key)).toBe(false)
    })

    it.each([false, true])('a strike planned there claims nothing until it is written (written: %s)', async (written) => {
      const kept = SWARM_PROFILES.scatter.scatter
      ;(SWARM_PROFILES.scatter as { scatter: number }).scatter = 0
      try {
        await openWithPod(10)
        const key = beside()
        const s = terrainSession!
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
        const launchAt = (x: number): { hitAt: number } => {
          terrainCursor.eye = [x, TOP + 5, 16]
          terrainCursor.look = [0, -1, 0]
          expect(launchOne()).toBe(true)
          return swarmPool.flights[(swarmPool.next + swarmPool.size - 1) % swarmPool.size]
        }
        // The first strikes your own ground and is written as it lands; the second, just after, waits for its batch.
        const a = launchAt(16)
        vi.advanceTimersByTime(50)
        const b = launchAt(40)
        expect(b.hitAt).toBeGreaterThan(a.hitAt)
        expect(b.hitAt - a.hitAt).toBeLessThan(STRIKE_COALESCE_MS - 10)
        vi.advanceTimersByTime(Math.ceil(b.hitAt - performance.now()) + 1)
        expect(s.world.blockCs(16, TOP, 16)).toBe(EMPTY)
        expect(s.world.blockCs(40, TOP, 16)).toBe(1)
        expect(s.world.slotByKey(key)!.own).toBeFalsy()
        // Another identity before the batch: the strike bursts, writing nothing.
        if (!written) as('e'.repeat(64))
        vi.advanceTimersByTime(1000)
        vi.useRealTimers()
        expect(s.world.blockCs(40, TOP, 16)).toBe(written ? EMPTY : 1)
        expect(!!s.world.slotByKey(key)!.own).toBe(written)
        expect(s.surveyedKeys.has(key)).toBe(written)
        await vi.waitFor(async () => expect(await saved(A, key)).toBe(written), 5000)
      } finally { vi.useRealTimers(); (SWARM_PROFILES.scatter as { scatter: number }).scatter = kept }
    }, 15_000)
  })

  it('a missile that finds no block on its ray bursts in the air: spent, nothing written', async () => {
    await openWithPod(10)
    const s = terrainSession!
    // A lone block a few cells over the ground, looking straight up at it: scattered round it, most missiles fly on into
    // open sky (every ray climbs), and there is nothing else above to hit.
    let g = groundAt(16, 16)
    for (let x = 2; x < 30 && g[1] > 22; x += 3) g = groundAt(x, 16)
    const lone: [number, number, number] = [g[0], g[1] + 7, g[2]]
    clearAbove(g[1] + 1)
    s.world.setCs(lone[0], lone[1], lone[2], 1)
    expect(s.world.blockCs(...lone)).toBe(1)
    terrainCursor.eye = [g[0], g[1] + 2, g[2]]
    terrainCursor.look = [0, 1, 0]
    setSwarmGrantForTest(true)
    useSwarmTuning.getState().set({ scatter: 16 })
    const before = pendingOps()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
    let left = 0
    for (let i = 0; i < 10; i++) { if (launchOne()) left++; vi.advanceTimersByTime(LAUNCH_EVERY_MS) }
    vi.advanceTimersByTime(3000)
    flushStrikes()
    vi.useRealTimers()
    // Each that left was spent (once the lone block is gone, nothing is under the reticle and none leaves).
    expect(left).toBeGreaterThan(2)
    expect(T().inventory.missiles).toBe(10 - left)
    const bursts = swarmImpacts.list.filter((i) => i.burst && i.blocks.length === 0).length
    expect(bursts).toBeGreaterThan(0)
    // The open sky wrote nothing: only the lone block's strike is recorded (on the device; the preview is held).
    const struck = swarmImpacts.list.filter((i) => !i.burst).reduce((n, i) => n + i.blocks.length, 0)
    expect(pendingOps()).toBe(before + struck)
  })

  it('griefing: your own blocks and the commons never resist; rule A resists nothing', async () => {
    await openWithPod(10)
    const g = groundAt(8, 8)
    expect(strikeResists(g)).toBe(false)
    expect(strikeResists(g, terrainSession, 'A')).toBe(false)
  })

  it('the tour writes nothing', async () => {
    await openWithPod(10)
    const s = terrainSession!
    const g = groundAt(6, 6)
    setTouring(true)
    try {
      expect(T().strike([{ at: g, loose: true }])).toEqual([])
      expect(s.world.blockCs(...g)).not.toBe(EMPTY)
      // In a tour a missile flies and bursts, spending nothing.
      aimDownAt(6, 6)
      expect(launchOne()).toBe(true)
      expect(T().inventory.missiles).toBe(10)
    } finally { setTouring(false) }
  })
})

describe('the preview grant: nothing it does can publish (review of #1301)', () => {
  /** Your head, in the field's cs offsets. */
  const head = (): [number, number, number] => {
    const o = terrainSession!.world.origin
    return [Number(HEAD.x - o.x), Number(HEAD.y - o.y), Number(HEAD.z - o.z)]
  }
  /** The aiming wall `ahead` cells along +X from your head: the cells it holds (kept as the wall's). */
  function wallAt(ahead: number): Array<[number, number, number]> {
    const h = head()
    terrainCursor.eye = h
    terrainCursor.look = [1, 0, 0]
    expect(T().testWall(ahead)).toBeGreaterThan(0)
    const cells: Array<[number, number, number]> = []
    for (let w = -8; w <= 8; w++) for (let up = -5; up <= 5; up++) {
      const c: [number, number, number] = [h[0] + ahead, h[1] + up, h[2] + w]
      if (sandboxed(terrainSession!, c)) cells.push(c)
    }
    return cells
  }
  const layersPublished = (): number => relay.published.filter((e) => (e as { kind?: number }).kind === 33339).length

  it('under the grant, the WALL and a barrage are kept on the device: a reload keeps them; no stat; LIVE on publishes nothing', async () => {
    await openWithPod(10)
    const s = terrainSession!
    setSwarmGrantForTest(true)
    // Every change recorded takes a sequence number (useTerrain.ts recordMany), folded into a layer or still pending.
    const before = s.nextSeq
    const wall = wallAt(4)
    expect(wall.length).toBeGreaterThan(0)
    const g = aimDownAt(12, 12)
    useSwarmTuning.getState().set({ scatter: 0 })
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
    for (let i = 0; i < 4; i++) { expect(launchOne()).toBe(true); vi.advanceTimersByTime(LAUNCH_EVERY_MS) }
    vi.advanceTimersByTime(3000)
    flushStrikes()
    vi.useRealTimers()
    // Struck, and recorded on the device like any strike (owner, 2026-12-17: a refresh must keep the craters) ...
    expect(s.world.blockCs(...g)).toBe(EMPTY)
    expect(s.nextSeq).toBeGreaterThan(before + wall.length)
    // ... destroyed (never read as mined), and nothing in MINING.
    expect((await destroyedIn(s.world.slotAtCs(...g)!.key)).has(s.world.locate(...g).cell)).toBe(true)
    expect(counter('missiles')).toBe(0)
    expect(counter('struck')).toBe(0)
    // LIVE on: the preview is held, so nothing of it goes out.
    useCyberspace.setState({ live: true })
    expect(swarmHeld()).toBe(true)
    await settle(200)
    expect(layersPublished()).toBe(0)
    useCyberspace.setState({ live: false })
    // A reload: the crater and the wall are still there.
    await reload()
    const r = terrainSession!
    expect(r.world.blockCs(...g)).toBe(EMPTY)
    for (const c of wall) expect(r.world.blockCs(...c)).toBeGreaterThan(EMPTY)
    expect(wall.every((c) => sandboxed(r, c))).toBe(true)
  })

  it('the WALL mints nothing: common blocks only; mined, blasted, struck or smashed, it yields nothing', async () => {
    await openWithPod(10)
    setSwarmGrantForTest(true)
    const cells = wallAt(3)
    expect(cells.length).toBeGreaterThan(4)
    const s = terrainSession!
    for (const c of cells) expect([1, 2, 5, 9]).toContain(s.world.blockCs(...c))
    const counts = { ...T().inventory.counts }
    const before = pendingOps()
    // Mined: gone, recorded, carrying nothing.
    expect(T().mine({ cell: cells[0], normal: [-1, 0, 0], distance: 3 })).toBe(true)
    expect(s.world.blockCs(...cells[0])).toBe(EMPTY)
    // Blasted: carrying nothing.
    const blasted = T().blast([cells[1]])
    expect(blasted.every((b) => b.carry === 0)).toBe(true)
    // Smashed: refused, so no recipe is ever compiled from it.
    expect(T().clear([cells[2]])).toBe('Nothing to smash.')
    // Struck with the grant off: still the wall's, a test drop that carries nothing when picked up.
    setSwarmGrantForTest(false)
    const struck = T().strike([{ at: cells[3], loose: true }])
    expect(struck).toHaveLength(1)
    expect(struck[0].test).toBe(true)
    const o = s.world.origin
    const drop = makeDrop(o.x + BigInt(cells[3][0]), o.y + BigInt(cells[3][1]), o.z + BigInt(cells[3][2]), s.plane, struck[0].carry, Date.now())
    drop.test = true
    useQuarry.getState().addLoose(s.owner, [drop])
    expect(useQuarry.getState().collectDrops([drop])).toBe(0)
    expect(useQuarry.getState().drops).toHaveLength(0)
    expect(T().inventory.counts).toEqual(counts)
    expect(pendingOps()).toBeGreaterThan(before)
    // After a reload too: what is left of it still yields nothing.
    await reload()
    const r = terrainSession!
    const left = cells.slice(4).filter((c) => sandboxed(r, c))
    expect(left.length).toBeGreaterThan(0)
    expect(T().mine({ cell: left[0], normal: [-1, 0, 0], distance: 3 })).toBe(true)
    expect(T().blast([left[1] ?? left[0]]).every((b) => b.carry === 0)).toBe(true)
    expect(T().inventory.counts).toEqual(counts)
  })

  it('?swarm=0 and a reload on that preview: the wall is still there and yields nothing; LIVE publishes nothing (held for good)', async () => {
    await openWithPod(10)
    setSwarmGrantForTest(true)
    const cells = wallAt(4)
    // `?swarm=0` is a new page: the grant off, the hold kept (swarmGrant.ts markSwarmHeld), the field read again.
    setSwarmGrantForTest(false, false, { held: true })
    await reload()
    const s = terrainSession!
    expect(cells.every((c) => sandboxed(s, c))).toBe(true)
    useCyberspace.setState({ live: true })
    expect(swarmHeld()).toBe(true)
    await settle(200)
    expect(layersPublished()).toBe(0)
  })

  it('localStorage cleared, IndexedDB kept: a reload finds the grant\'s leftovers, holds, and LIVE publishes nothing; the wall still mints nothing', async () => {
    await openWithPod(10)
    setSwarmGrantForTest(true)
    const cells = wallAt(4)
    T().strike([{ at: groundAt(12, 12), loose: false }])
    await settle(100)
    const counts = { ...T().inventory.counts }
    // Every flag the grant left in localStorage gone; what IndexedDB holds kept. A new page: not held until the look is done.
    for (const k of ['onosendai:swarm-held', 'onosendai:swarm-grant', 'onosendai:swarm-grant-undo', `onosendai:swarm-wall:${A}`]) localStorage.removeItem(k)
    setSwarmGrantForTest(false, false, { held: false, scanned: false })
    await reload()
    await scanSwarmLeftovers()
    expect(swarmHeld()).toBe(true)
    useCyberspace.setState({ live: true })
    await settle(200)
    expect(layersPublished()).toBe(0)
    // The wall, read back from IndexedDB: still the wall's, so it yields nothing.
    const r = terrainSession!
    const left = cells.filter((c) => sandboxed(r, c))
    expect(left.length).toBe(cells.length)
    expect(T().mine({ cell: left[0], normal: [-1, 0, 0], distance: 3 })).toBe(true)
    expect(T().inventory.counts).toEqual(counts)
  })

  it('under the grant, a loose block picked up is carried, held on the device: no stat, LIVE publishes nothing, and with every cell loose the hold survives a cleared localStorage (owner, 2026-12-17)', async () => {
    await openWithPod(10)
    setSwarmGrantForTest(true)
    const s = terrainSession!
    const g = groundAt(20, 20)
    const taken = T().strike([{ at: g, loose: true }])
    expect(taken).toHaveLength(1)
    // An ordinary drop (useSwarm.ts flushStrikes flags only `test`), out of MINING (`grant`).
    expect(taken[0].test).toBeUndefined()
    expect(taken[0].grant).toBe(true)
    const carry = taken[0].carry
    expect(carry).toBeGreaterThan(0)
    const key = s.world.slotAtCs(...g)!.key
    expect((await destroyedIn(key)).has(s.world.locate(...g).cell)).toBe(false)
    const had = T().inventory.counts[carry] ?? 0
    const o = s.world.origin
    const drop = makeDrop(o.x + BigInt(g[0]), o.y + BigInt(g[1]), o.z + BigInt(g[2]), s.plane, carry, Date.now())
    useQuarry.getState().addLoose(s.owner, [drop])
    expect(useQuarry.getState().collectDrops([drop])).toBe(1)
    await vi.waitFor(() => expect(T().inventory.counts[carry]).toBe(had + 1), 10_000)
    expect(counter('mined')).toBe(0)
    expect(counter('struck')).toBe(0)
    expect(counter('missiles')).toBe(0)
    useCyberspace.setState({ live: true })
    expect(swarmHeld()).toBe(true)
    await settle(200)
    expect(relay.published).toHaveLength(0)
    useCyberspace.setState({ live: false })
    // No wall and no cell destroyed: only the chunk's grant-tagged (empty) destroyed row is left to find.
    await settle(100)
    for (const k of ['onosendai:swarm-held', 'onosendai:swarm-grant', 'onosendai:swarm-grant-undo', `onosendai:swarm-wall:${A}`]) localStorage.removeItem(k)
    setSwarmGrantForTest(false, false, { held: false, scanned: false })
    await reload()
    await scanSwarmLeftovers()
    expect(swarmHeld()).toBe(true)
  })

  it('under the grant, a kind struck out of a chunk by loose strikes stays on the survey card, mined (owner, 2026-12-17: the Relic shard)', async () => {
    await openWithPod(10)
    setSwarmGrantForTest(true)
    const s = terrainSession!
    const key = chunkKey(chunkOf(HEAD.x, HEAD.y, HEAD.z, 0))
    const before = (await cardFor(key))!.card
    const rows = [...before.finds, ...before.common].filter((r) => r.count > 0).sort((a, b) => a.count - b.count)
    const id = rows[0].id
    const cells: Array<[number, number, number]> = []
    for (let y = 0; y < 32; y++) for (let z = 0; z < 32; z++) for (let x = 0; x < 32; x++) {
      if (s.world.blockCs(x, y, z) === id && s.world.slotAtCs(x, y, z)?.key === key) cells.push([x, y, z])
    }
    expect(cells.length).toBe(rows[0].count)
    const taken = T().strike(cells.map((at) => ({ at, loose: true })))
    expect(taken).toHaveLength(cells.length)
    expect(taken.every((t) => t.carry > 0 && !t.test)).toBe(true)
    const row = [...(await cardFor(key))!.card.finds, ...(await cardFor(key))!.card.common].find((r) => r.id === id)
    expect(row).toBeDefined()
    expect(row!.count).toBe(0)
    expect(row!.mined).toBe(cells.length)
  })

  for (const grant of [false, true]) {
    it(`a Relic shard (192) struck by a missile${grant ? ' under the grant' : ''}: never destroyed, its drop carries 192 and is carried when picked up`, async () => {
      await openWithPod(10)
      if (grant) setSwarmGrantForTest(true)
      const s = terrainSession!
      const g = aimDownAt(16, 16)
      // A relic in the generated ground: drawn there, and the ground's own block there.
      expect(s.world.setCs(g[0], g[1], g[2], 192)).toBeTruthy()
      const at = s.world.locate(...g)
      const slot = at.slot as unknown as { own: Uint8Array; generated?: Uint8Array }
      slot.own[at.cell] = 192
      if (slot.generated) slot.generated[at.cell] = 192
      const key = s.world.slotAtCs(...g)!.key
      const had = T().inventory.counts[192] ?? 0
      useSwarmTuning.getState().set({ scatter: 0 })
      // Without the grant the profile's own scatter flies (SCATTER's 8): held at 0 here, so it strikes the relic itself.
      const kept = SWARM_PROFILES.scatter.scatter
      ;(SWARM_PROFILES.scatter as { scatter: number }).scatter = 0
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
      try {
        expect(launchOne()).toBe(true)
        vi.advanceTimersByTime(3000)
        flushStrikes()
      } finally { vi.useRealTimers(); (SWARM_PROFILES.scatter as { scatter: number }).scatter = kept }
      expect(s.world.blockCs(...g)).toBe(EMPTY)
      expect((await destroyedIn(key)).has(s.world.locate(...g).cell)).toBe(false)
      // Its drop: picked up here, or already where you stand (useQuarry.ts addLoose collects what is round you).
      const drop = useQuarry.getState().drops.find((d) => d.id === 192)
      if (drop) {
        expect(drop.test).toBeFalsy()
        expect(useQuarry.getState().collectDrops([drop])).toBe(1)
      }
      await vi.waitFor(() => expect(T().inventory.counts[192]).toBe(had + 1), 10_000)
      if (grant) {
        expect(counter('missiles')).toBe(0)
        expect(counter('struck')).toBe(0)
        expect(counter('mined')).toBe(0)
      }
    })
  }

  it('production: no grant, no wall, never held; a strike is an ordinary edit, kept and waiting to be shared', async () => {
    host.preview = false
    await openWithPod(10)
    setSwarmGrantForTest(true)
    terrainCursor.eye = [0, 0, 0]
    terrainCursor.look = [1, 0, 0]
    expect(T().testWall(4)).toBe(0)
    expect(swarmHeld()).toBe(false)
    const g = groundAt(14, 14)
    const waiting = T().waiting
    const out = T().strike([{ at: g, loose: false }])
    expect(out).toHaveLength(1)
    expect(out[0].test).toBeUndefined()
    expect(T().waiting).toBeGreaterThan(waiting)
  })

  it('?swarm=0 undoes the grant: the bar as it was, and LIVE again when the grant switched it off', () => {
    const inv0 = { ...emptyInventory(), hotbar: [1000, 5, 9, 0, 0, 0, 0, 0, 0], slot: 2, counts: { 5: 3, 9: 2 } }
    useCyberspace.setState({ live: true })
    setSwarmGrantForTest(true, true)
    const granted = grantedSwarm(inv0, A)
    expect(granted.hotbar).toContain(POD_ID)
    expect(granted.hotbar).not.toEqual(inv0.hotbar)
    expect(useCyberspace.getState().live).toBe(false)
    setSwarmGrantForTest(false)
    const back = grantedSwarm(granted, A)
    expect(back.hotbar).toEqual(inv0.hotbar)
    expect(back.slot).toBe(inv0.slot)
    expect(back.pod).toBeUndefined()
    expect(back.testMissiles).toBeUndefined()
    expect(useCyberspace.getState().live).toBe(true)
  })

  it('a bar changed since the grant keeps its changes: only the pod leaves it', () => {
    const inv0 = { ...emptyInventory(), hotbar: [1000, 5, 9, 0, 0, 0, 0, 0, 0], slot: 1, counts: { 5: 3, 9: 2, 7: 1 } }
    setSwarmGrantForTest(true)
    const granted = grantedSwarm(inv0, A)
    const changed = { ...granted, hotbar: granted.hotbar.map((id, i) => (i === 8 ? 7 : id)) }
    setSwarmGrantForTest(false)
    const back = grantedSwarm(changed, A)
    expect(back.hotbar).not.toContain(POD_ID)
    expect(back.hotbar[8]).toBe(7)
  })

  it('the Missile blueprint is due by its blocks alone, as every other (owner, 2026-12-17): a pod, granted or made, does not make it due', () => {
    expect(holdsTypeOf(MISSILE_GIFT, {})).toBe(false)
    expect(holdsTypeOf(MISSILE_GIFT, { 8: 1 })).toBe(true)
  })
})

describe('the beat (review of #1301, M1)', () => {
  it('on time: the next beat on the 50 ms grid', () => {
    expect(nextBeat(1000, 4, 1000 + 4 * LAUNCH_EVERY_MS + 5)).toEqual({ n: 5, at: 1000 + 5 * LAUNCH_EVERY_MS })
  })

  it('after a 1 s stall: the first beat still to come, the missed ones skipped (no burst)', () => {
    const firingAt = 1000
    const now = firingAt + 4 * LAUNCH_EVERY_MS + 1000 + 10
    const next = nextBeat(firingAt, 4, now)
    expect(next.at).toBeGreaterThan(now)
    expect(next.at - now).toBeLessThanOrEqual(LAUNCH_EVERY_MS)
    expect((next.at - firingAt) % LAUNCH_EVERY_MS).toBe(0)
    // One beat fires at that time, and the one after it is a whole beat later: never two at once.
    const after = nextBeat(firingAt, next.n, next.at)
    expect(after.at - next.at).toBe(LAUNCH_EVERY_MS)
  })

  it('a barrage held through a stall launches once per beat, never in a burst', async () => {
    await openWithPod(30)
    aimDownAt(12, 12)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
    const launchedAt: number[] = []
    const unsub = useSwarm.subscribe((st, prev) => { if (st.launched > prev.launched) launchedAt.push(performance.now()) })
    holdLaunch()
    vi.advanceTimersByTime(LAUNCH_SPINUP_MS + 1)
    vi.advanceTimersByTime(LAUNCH_EVERY_MS * 3)
    // A 1 s stall: the clock jumps with no timer run, as a frozen tab's would.
    const real = performance.now.bind(performance)
    const spy = vi.spyOn(performance, 'now').mockImplementation(() => real() + 1000)
    vi.advanceTimersByTime(LAUNCH_EVERY_MS * 3)
    spy.mockRestore()
    releaseLaunch()
    unsub()
    vi.useRealTimers()
    for (let i = 1; i < launchedAt.length; i++) expect(launchedAt[i] - launchedAt[i - 1]).toBeGreaterThanOrEqual(LAUNCH_EVERY_MS - 1)
  })
})

describe('the pool at 20 a second (owner, 2026-12-16)', () => {
  it('holds every missile that can be in the air at once, on a phone too', () => {
    const inAir = Math.ceil((FLIGHT_MAX_S * 1000) / LAUNCH_EVERY_MS)
    expect(POOL_PHONE).toBeGreaterThan(inAir)
    expect(POOL_DESKTOP).toBeGreaterThan(inAir)
  })

  it('a desktop holds every smoke tail at 20 a second, the longest flight\'s included', () => {
    expect(POOL_DESKTOP).toBeGreaterThanOrEqual(Math.ceil((FLIGHT_MAX_S * 1000 + SLOT_CLEAR_MS) / LAUNCH_EVERY_MS))
  })

  it('with every smoke still there, the oldest smoke gives way, never a newer one', () => {
    const now = 10_000
    const timers: Array<ReturnType<typeof setTimeout>> = []
    for (const f of swarmPool.flights) { f.live = true; f.timer = setTimeout(() => {}, 1e6); timers.push(f.timer); f.hitAt = now + 500 }
    const a = (swarmPool.next + 3) % swarmPool.size, b = (swarmPool.next + 9) % swarmPool.size
    for (const [i, at] of [[a, now - 100], [b, now - 900]] as const) { swarmPool.flights[i].timer = null; swarmPool.flights[i].hitAt = at }
    expect(freeSlot(now)).toBe(b)
    for (const t of timers) clearTimeout(t)
    for (const f of swarmPool.flights) { f.timer = null; f.live = false }
  })

  it('a new flight never takes the slot of one still flying: a landed one first, even with its smoke still there', () => {
    const now = 10_000
    const timers: Array<ReturnType<typeof setTimeout>> = []
    for (const f of swarmPool.flights) { f.live = true; f.timer = setTimeout(() => {}, 1e6); timers.push(f.timer); f.hitAt = now + 500 }
    const landed = (swarmPool.next + 17) % swarmPool.size
    swarmPool.flights[landed].timer = null
    swarmPool.flights[landed].hitAt = now - 10
    expect(freeSlot(now)).toBe(landed)
    for (const t of timers) clearTimeout(t)
    for (const f of swarmPool.flights) { f.timer = null; f.live = false }
  })
})

describe('a strike is drawn at once, standing still (owner, 2026-12-17: "the visuals were not updated")', () => {
  /**
   * One real missile at `g` (scatter off), landed and its batch written. Before it the struck chunk reads as meshed;
   * after it the field's version has moved on (scene/TerrainLayer.tsx meshes again only when it does) and the chunk
   * waits to be meshed again: no chunk crossed, no reload.
   */
  function fireAndSee(g: [number, number, number], look: [number, number, number] = [0, -1, 0]): { gone: boolean; moved: boolean; dirty: boolean } {
    const s = terrainSession!
    terrainCursor.eye = [g[0] - look[0] * 5, g[1] - look[1] * 5, g[2] - look[2] * 5]
    terrainCursor.look = look
    useSwarmTuning.getState().set({ scatter: 0 })
    const slot = s.world.slotAtCs(...g)!
    slot.dirty = false
    const version = s.version
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
    expect(launchOne()).toBe(true)
    // The cell it flies to: the aim's face, or one beside it the launcher's line reaches first.
    const hit = swarmPool.flights.find((f) => f.live && f.cell)!.cell!
    const slot2 = s.world.slotAtCs(...hit)!
    slot2.dirty = false
    vi.advanceTimersByTime(FLIGHT_MAX_S * 1000 + STRIKE_COALESCE_MS + 50)
    flushStrikes()
    vi.useRealTimers()
    return { gone: s.world.blockCs(...hit) === EMPTY, moved: s.version > version, dirty: slot2.dirty }
  }

  it('ground, a real missile: gone, the field moved on, the chunk to be meshed again', async () => {
    await openWithPod(10)
    expect(fireAndSee(groundAt(12, 12))).toEqual({ gone: true, moved: true, dirty: true })
  })

  it('ground under the preview grant (kept on the device, never published): drawn at once too', async () => {
    await openWithPod(10)
    setSwarmGrantForTest(true)
    const before = pendingOps()
    expect(fireAndSee(groundAt(12, 12))).toEqual({ gone: true, moved: true, dirty: true })
    expect(pendingOps()).toBeGreaterThan(before)
  })

  it('the WALL under the grant: its block struck goes at once, and the wall itself showed at once', async () => {
    await openWithPod(10)
    setSwarmGrantForTest(true)
    const s = terrainSession!
    const o = s.world.origin
    const h: [number, number, number] = [Number(HEAD.x - o.x), Number(HEAD.y - o.y), Number(HEAD.z - o.z)]
    terrainCursor.eye = h
    terrainCursor.look = [1, 0, 0]
    const version = s.version
    expect(T().testWall(6)).toBeGreaterThan(0)
    expect(s.version).toBeGreaterThan(version)
    // A wall block facing you (open air on your side of it), struck from there.
    let face: [number, number, number] | null = null
    for (let up = 0; up <= 5 && !face; up++) for (let w = 0; w <= 8 && !face; w++) {
      const c: [number, number, number] = [h[0] + 6, h[1] + up, h[2] + w]
      if (sandboxed(s, c) && s.world.blockCs(c[0] - 1, c[1], c[2]) === EMPTY && s.world.blockCs(c[0] - 3, c[1], c[2]) === EMPTY) face = c
    }
    expect(face).not.toBeNull()
    expect(fireAndSee(face!, [1, 0, 0])).toEqual({ gone: true, moved: true, dirty: true })
  })

  it('a block you placed yourself: struck, gone at once', async () => {
    await openWithPod(10)
    const g = groundAt(12, 12)
    T().carry(1, 4)
    T().selectSlot(T().inventory.hotbar.findIndex((id) => id === 1))
    useCyberspace.setState({ position: { x: terrainSession!.world.origin.x + BigInt(g[0]), y: terrainSession!.world.origin.y + BigInt(g[1] + 2), z: terrainSession!.world.origin.z + BigInt(g[2]) } })
    expect(T().place({ cell: g, normal: [0, 1, 0], distance: 1 })).toBe(true)
    useCyberspace.setState({ position: { ...HEAD } })
    const mine: [number, number, number] = [g[0], g[1] + 1, g[2]]
    expect(terrainSession!.world.blockCs(...mine)).toBe(1)
    expect(strikeResists(mine)).toBe(false)
    // Struck as a missile's batch strikes it (flushStrikes' write): gone, drawn again at once.
    const s = terrainSession!
    const slot = s.world.slotAtCs(...mine)!
    slot.dirty = false
    const version = s.version
    expect(T().strike([{ at: mine, loose: false }]).length).toBe(1)
    expect(s.world.blockCs(...mine)).toBe(EMPTY)
    expect(s.version).toBeGreaterThan(version)
    expect(slot.dirty).toBe(true)
  })

  it('your own home never resists: rule C leaves out you and the field\'s owner', async () => {
    await openWithPod(10)
    // A home here, of whoever is not left out: you are always left out, so it is never yours that resists.
    homes.others = (_key, not) => !not.includes(A)
    expect(fireAndSee(groundAt(12, 12))).toEqual({ gone: true, moved: true, dirty: true })
  })

  it('someone else\'s home (rule C protects it): a burst, the block stays and nothing needs drawing', async () => {
    await openWithPod(10)
    homes.others = () => true
    const g = groundAt(12, 12)
    expect(strikeResists(g)).toBe(true)
    const version = terrainSession!.version
    terrainCursor.eye = [g[0], g[1] + 5, g[2]]
    terrainCursor.look = [0, -1, 0]
    useSwarmTuning.getState().set({ scatter: 0 })
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
    expect(launchOne()).toBe(true)
    const hit = swarmPool.flights.find((f) => f.live && f.cell)!.cell!
    const id = terrainSession!.world.blockCs(...hit)
    vi.advanceTimersByTime(FLIGHT_MAX_S * 1000 + STRIKE_COALESCE_MS + 50)
    flushStrikes()
    vi.useRealTimers()
    expect(terrainSession!.world.blockCs(...hit)).toBe(id)
    expect(terrainSession!.version).toBe(version)
    expect(swarmImpacts.list.at(-1)?.burst).toBe(true)
  })
})

describe('a real strike is kept (owner, 2026-12-17: "refreshing returns it to its prior state")', () => {
  it('struck, written to the device, read again after a reload: still gone; and it waits for the settle like mining', async () => {
    await openWithPod(10)
    const s = terrainSession!
    const g = groundAt(16, 16)
    const key = s.world.slotAtCs(...g)!.key
    const cell = s.world.locate(...g).cell
    const waiting = T().waiting
    const out = T().strike([{ at: g, loose: false }])
    expect(out).toHaveLength(1)
    expect(out[0].test).toBeUndefined()
    expect(s.world.blockCs(...g)).toBe(EMPTY)
    // In the normal settle path: a change waiting to be shared (published on LIVE, like mining, when not held).
    expect(T().waiting).toBeGreaterThan(waiting)
    // The op is on the device.
    const kept = await readKept(s.db!, s.owner, [key])
    expect(JSON.stringify(kept)).toContain(key)
    await reload()
    const r = terrainSession!
    expect(r.world.slotByKey(key)).not.toBeNull()
    expect(r.world.blockCs(...g)).toBe(EMPTY)
    expect((await destroyedIn(key)).has(cell)).toBe(true)
  })

  it('a chunk the grant struck stays tagged: read again after a reload (the survey card), then a real strike there, the row keeps grant (review of 6ff6703e)', async () => {
    await openWithPod(10)
    const s = terrainSession!
    const g = groundAt(16, 16), h = groundAt(18, 18)
    const key = s.world.slotAtCs(...g)!.key
    expect(s.world.slotAtCs(...h)!.key).toBe(key)
    setSwarmGrantForTest(true)
    T().strike([{ at: g, loose: false }])
    await settle(100)
    expect((await readDestroyedRow(s.db!, s.owner, key)).grant).toBe(true)
    setSwarmGrantForTest(false, false, { held: true, scanned: true })
    await reload()
    const r = terrainSession!
    // The survey card reads the chunk first: the `had` path for the strike after.
    expect((await destroyedIn(key)).has(s.world.locate(...g).cell)).toBe(true)
    T().strike([{ at: h, loose: false }])
    await settle(100)
    const row = await readDestroyedRow(r.db!, r.owner, key)
    expect(row.grant).toBe(true)
    expect(row.cells).toContain(r.world.locate(...h).cell)
    expect(row.cells).toContain(r.world.locate(...g).cell)
  })

  it('what was struck before stays counted, though it could not be read when more is struck', async () => {
    await openWithPod(10)
    const s = terrainSession!
    const g = groundAt(16, 16), h = groundAt(18, 18)
    const key = s.world.slotAtCs(...g)!.key, first = s.world.locate(...g).cell, second = s.world.locate(...h).cell
    T().strike([{ at: g, loose: false }])
    await settle(100)
    await reload()
    let fails = true
    const get = IDBObjectStore.prototype.get
    const spy = vi.spyOn(IDBObjectStore.prototype, 'get').mockImplementation(function (this: IDBObjectStore, k: IDBValidKey) {
      if (fails && this.transaction.mode === 'readonly' && String(k).includes('|destroyed|')) throw new Error('a read that fails')
      return get.call(this, k as never)
    } as never)
    try {
      expect((await destroyedIn(key)).has(first)).toBe(false)
      T().strike([{ at: h, loose: false }])
      await settle(100)
      fails = false
      const r = terrainSession!
      expect((await readDestroyedRow(r.db!, r.owner, key)).cells.sort((x, y) => x - y)).toEqual([first, second].sort((x, y) => x - y))
      const now = await destroyedIn(key)
      expect(now.has(first) && now.has(second)).toBe(true)
    } finally { spy.mockRestore() }
  })
})


/**
 * A volley through the real launch, flight, landing and batch (owner, 2026-12-18): 60 missiles at flat surveyed ground
 * from 6 cells over it at a point 10 ahead, 20 a second. Every missile fired lands and is counted, with its reason
 * when it cleared nothing; one that cleared something counts its blocks as written. The test field is one chunk, so
 * the 400-missile yield is lib/swarm/__tests__/swarmYield.test.ts's, on ground with no floor.
 */
describe('a volley at flat ground, counted', () => {
  it('every missile fired lands and is counted; the blocks counted are the blocks written', async () => {
    await openWithPod(60)
    const top = 24
    flatGround(top)
    terrainCursor.eye = [16, top + 6, 6]
    const look = [0, -6, 10]
    const l = Math.hypot(...look)
    terrainCursor.look = [look[0] / l, look[1] / l, look[2] / l]
    resetSwarmStats()
    const s = terrainSession!
    const solidNow = (): number => { let n = 0; for (let y = 0; y < 32; y++) for (let z = 0; z < 32; z++) for (let x = 0; x < 32; x++) if (s.world.blockCs(x, y, z) !== EMPTY) n++; return n }
    const before = solidNow()
    try {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
      for (let i = 0; i < 60; i++) { expect(launchOne()).toBe(true); vi.advanceTimersByTime(LAUNCH_EVERY_MS) }
      vi.advanceTimersByTime(3000)
      flushStrikes()
    } finally { vi.useRealTimers() }
    const t = useSwarmStats.getState().session
    expect(t.fired).toBe(60)
    expect(t.landed).toBe(60)
    expect(Object.values(t.why).reduce((n, k) => n + k, 0)).toBe(t.zero)
    expect(t.why.protected + t.why.locked + t.why.range + t.why.other).toBe(0)
    expect(t.cleared).toBe(before - solidNow())
    expect(perMissile(t)).toBeGreaterThan(1)
  })
})

describe('the fly-on (owner, 2026-12-18: "add the longer 16 block flight")', () => {
  it('flies on through open space to the first block within its reach, a protected one included; past its reach, nothing', () => {
    // Ground at y <= 0; open above.
    const read = (_x: number, y: number, _z: number): number => (y <= 0 ? 1 : 0)
    const down = [0, -1, 0]
    const on = flyOn(read, [0.5, 10.5, 0.5], down, 16)
    expect(on?.cell).toEqual([0, 0, 0])
    expect(on!.distance).toBeGreaterThan(9)
    expect(on!.distance).toBeLessThan(11)
    expect(flyOn(read, [0.5, 10.5, 0.5], down, 3)).toBeNull()
    expect(flyOn(read, [0.5, 10.5, 0.5], down, 0)).toBeNull()
  })

  it('a missile whose cell is gone flies on 16 by default, its dash drawn to where it strikes; at 3 it clears nothing', async () => {
    for (const reach of [16, 3]) {
      await openWithPod(10)
      setSwarmGrantForTest(true)
      useSwarmTuning.getState().set({ scatter: 0, flyOn: reach })
      flatGround(12)
      resetSwarmStats()
      const g = aimDownAt(12, 12)
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
      try {
        expect(launchOne()).toBe(true)
        // In flight, the ground under its target dug out 8 deep round it: the floor at y 4.
        const s = terrainSession!
        for (let y = 5; y <= 12; y++) for (let z = g[2] - 7; z <= g[2] + 7; z++) for (let x = g[0] - 7; x <= g[0] + 7; x++) s.world.setCs(x, y, z, EMPTY)
        vi.advanceTimersByTime(3000)
        flushStrikes()
      } finally { vi.useRealTimers() }
      const t = useSwarmStats.getState().session
      expect(t.landed).toBe(1)
      if (reach === 16) {
        expect(t.zero).toBe(0)
        expect(t.cleared).toBeGreaterThan(10)
        // Drawn on to the pit's floor, quickly: the flash where it struck.
        const ext = swarmPool.paths[23]
        expect(ext).toBeGreaterThan(0)
        expect(ext).toBeLessThanOrEqual(DASH_MAX_S + 1e-6)
        expect(swarmPool.paths[21]).toBeLessThan(6)
        expect(swarmPool.cleared[0]).toBe(t.cleared)
      } else {
        expect(t.zero).toBe(1)
        expect(t.why.empty).toBe(1)
        // Struck at its curve's end: drawn no further (swarmFlight.ts settle).
        expect(swarmPool.paths[23]).toBeLessThan(0)
      }
      resetSwarmForTest()
      useSwarmTuning.getState().reset()
    }
  })
})

describe('SCATTER and FOCUS (owner, 2026-12-18: "show 2 different profiles when you are holding the LAUNCH button")', () => {
  /** The times missiles leave while LAUNCH is held for `ms` past the spin-up, with `between` run at its middle. */
  function holdFor(ms: number, between?: () => void): number[] {
    const launchedAt: number[] = []
    const unsub = useSwarm.subscribe((st, prev) => { if (st.launched > prev.launched) launchedAt.push(performance.now()) })
    holdLaunch()
    vi.advanceTimersByTime(LAUNCH_SPINUP_MS)
    const t0 = performance.now()
    if (between) { vi.advanceTimersByTime(ms / 2); between(); vi.advanceTimersByTime(ms / 2) } else vi.advanceTimersByTime(ms)
    releaseLaunch()
    unsub()
    return launchedAt.map((t) => Math.round(t - t0))
  }

  it('FOCUS fires one missile every 150 ms; SCATTER every 50 ms, as before', async () => {
    await openWithPod(40)
    flatGround(24)
    aimDownAt(12, 12)
    useSwarmProfile.getState().choose('focus')
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
    try {
      expect(holdFor(900)).toEqual([0, 150, 300, 450, 600, 750, 900])
      useSwarmProfile.getState().choose('scatter')
      vi.advanceTimersByTime(3000)
      // Aimed fresh ground: FOCUS's tight volley dug through the test's one chunk where it struck.
      aimDownAt(24, 24)
      const fast = holdFor(200)
      expect(fast).toEqual([0, 50, 100, 150, 200])
    } finally { vi.useRealTimers() }
    expect(SWARM_PROFILES.focus.fireEveryMs).toBe(150)
    expect(SWARM_PROFILES.scatter.fireEveryMs).toBe(LAUNCH_EVERY_MS)
  })

  it('a switch mid-volley takes the new beat at once, from the beat just fired', async () => {
    await openWithPod(40)
    aimDownAt(12, 12)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
    let times: number[] = []
    try {
      times = holdFor(1000, () => useSwarmProfile.getState().choose('focus'))
    } finally { vi.useRealTimers() }
    // SCATTER's beat to 500 ms, then FOCUS's: every 150 ms from the last SCATTER beat.
    expect(times.filter((t) => t <= 500)).toEqual([0, 50, 100, 150, 200, 250, 300, 350, 400, 450, 500])
    expect(times.filter((t) => t > 500)).toEqual([650, 800, 950])
    const v = useSwarmStats.getState().volley
    expect(v.by).toEqual({ scatter: 11, focus: 3 })
    // And back: SCATTER's beat again from FOCUS's last.
    await openWithPod(40)
    aimDownAt(12, 12)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
    try {
      times = holdFor(600, () => useSwarmProfile.getState().choose('scatter'))
    } finally { vi.useRealTimers() }
    // Switched at 300 ms, just as FOCUS's beat there fired: SCATTER's grid from it, every 50 ms.
    expect(times).toEqual([0, 150, 300, 350, 400, 450, 500, 550, 600])
  })

  it('the profile\'s numbers fly: its flight\'s tunables and its flight time (SCATTER\'s 0.4 s base)', async () => {
    await openWithPod(10)
    aimDownAt(12, 12)
    const last = (): number => ((swarmPool.next + swarmPool.size - 1) % swarmPool.size) * PATH_FLOATS
    for (const id of ['scatter', 'focus'] as const) {
      useSwarmProfile.getState().choose(id)
      expect(launchOne()).toBe(true)
      const at = last(), p = swarmPool.paths
      const D = Math.hypot(p[at + 12] - p[at], p[at + 13] - p[at + 1], p[at + 14] - p[at + 2])
      expect(p[at + 7]).toBeCloseTo(flightTime(D, SWARM_PROFILES[id].tuning), 4)
    }
    // Far enough for the formula to pass the 0.7 s floor (past about 18 cells), SCATTER flies 0.1 s longer.
    expect(flightTime(30, SWARM_PROFILES.scatter.tuning) - flightTime(30, SWARM_PROFILES.focus.tuning)).toBeCloseTo(0.1, 5)
  })

  it('FOCUS lands tighter: its missiles strike within 2 cells of the reticle, SCATTER\'s up to 8', async () => {
    await openWithPod(60)
    const g = aimDownAt(12, 12)
    const spread = (): number => {
      let far = 0
      for (let i = 0; i < 20; i++) {
        expect(launchOne()).toBe(true)
        const f = swarmPool.flights[(swarmPool.next + swarmPool.size - 1) % swarmPool.size]
        if (f.cell) far = Math.max(far, Math.hypot(f.cell[0] - g[0], f.cell[2] - g[2]))
      }
      return far
    }
    useSwarmProfile.getState().choose('focus')
    const focus = spread()
    useSwarmProfile.getState().choose('scatter')
    const scatter = spread()
    // FOCUS's 2 cells round the reticle's face (its centre nudged up to 0.3, and the cell a ray meets on the ground).
    expect(focus).toBeLessThanOrEqual(2 + 2.5)
    expect(scatter).toBeGreaterThan(focus)
  })

  it('the choice is kept on the device; SCATTER the first time; the preview\'s sliders tune the profile in use, RESET puts it back', () => {
    expect(localStorage.getItem(PROFILE_KEY) === null || localStorage.getItem(PROFILE_KEY) === 'scatter' || localStorage.getItem(PROFILE_KEY) === 'focus').toBe(true)
    useSwarmProfile.getState().choose('focus')
    expect(localStorage.getItem(PROFILE_KEY)).toBe('focus')
    useSwarmTuning.getState().set({ scatter: 5, wobble: 0.1 })
    expect(useSwarmTuning.getState().profiles.focus.scatter).toBe(5)
    expect(useSwarmTuning.getState().profiles.focus.tuning.wobble).toBe(0.1)
    expect(useSwarmTuning.getState().profiles.scatter.scatter).toBe(8)
    useSwarmTuning.getState().reset()
    expect(useSwarmTuning.getState().profiles.focus).toEqual(SWARM_PROFILES.focus)
    useSwarmProfile.getState().choose('scatter')
    expect(localStorage.getItem(PROFILE_KEY)).toBe('scatter')
  })
})

describe('the Brawler\'s seat (owner, 2026-12-28: "with working guns and missiles!")', () => {
  afterEach(() => { useShip.setState({ seated: null }); resetSeatWeaponForTest(); resetSeatGunForTest() })

  /** In a Brawler of yours, in hand (a seat whose ship leaves your hand is left), with `rounds`. */
  function seatBrawler(rounds?: number): void {
    const inv = withShip(T().inventory, BRAWLER, 'made')
    useTerrain.setState({ inventory: rounds === undefined ? inv : { ...inv, rounds } })
    T().selectSlot(T().inventory.hotbar.indexOf(BRAWLER.itemId))
    useShip.setState({ seated: BRAWLER })
  }

  it('LAUNCH held in the seat never starts a smash, whatever is in hand: it fires a missile from the launchers', async () => {
    await openWithPod(10)
    // The ship in hand, not the pod: the seat's launchers fire it.
    seatBrawler()
    expect(useShip.getState().seated).toBe(BRAWLER)
    aimDownAt(16, 16)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
    holdSmash()
    expect(useSwarm.getState().phase).toBe('spinning')
    vi.advanceTimersByTime(LAUNCH_SPINUP_MS + 1)
    expect(useSwarm.getState().launched).toBeGreaterThanOrEqual(1)
    expect(T().inventory.missiles).toBeLessThan(10)
    expect(useShip.getState().seated).toBe(BRAWLER)
    releaseLaunch()
  })

  it('its volley always flies SCATTER (radius 8), even with the pod item set to FOCUS, which stays FOCUS', async () => {
    await openWithPod(60)
    useSwarmProfile.getState().choose('focus')
    seatBrawler()
    const g = aimDownAt(12, 12)
    let far = 0
    for (let i = 0; i < 30; i++) {
      expect(launchOne()).toBe(true)
      const k = (swarmPool.next + swarmPool.size - 1) % swarmPool.size, at = k * PATH_FLOATS, p = swarmPool.paths
      const D = Math.hypot(p[at + 12] - p[at], p[at + 13] - p[at + 1], p[at + 14] - p[at + 2])
      expect(p[at + 7]).toBeCloseTo(flightTime(D, SWARM_PROFILES.scatter.tuning), 4)
      const f = swarmPool.flights[k]
      if (f.cell) far = Math.max(far, Math.hypot(f.cell[0] - g[0], f.cell[2] - g[2]))
    }
    // FOCUS keeps every strike within 2 cells; SCATTER's spread past it.
    expect(far).toBeGreaterThan(SWARM_PROFILES.focus.scatter + 1)
    expect(useSwarmProfile.getState().active).toBe('focus')
  })

  it('LAUNCH in the seat with no pod of yours starts nothing: no smash, no launch', async () => {
    await openWithPod(0)
    useTerrain.setState({ inventory: { ...T().inventory, pod: undefined } })
    seatBrawler()
    aimDownAt(16, 16)
    holdSmash()
    expect(useSwarm.getState().phase).toBe('idle')
    expect(useSmashHold.getState().since).toBeNull()
  })

  it('aimed at empty space, the Brawler fires no missiles, as the pod in hand: a held LAUNCH spends nothing (owner, 2026-12-28)', async () => {
    await openWithPod(10)
    seatBrawler()
    const g = groundAt(16, 16)
    clearAbove(g[1] + 1)
    terrainCursor.eye = [g[0], g[1] + 3, g[2]]
    terrainCursor.look = [0, 1, 0]
    const v = swarmPool.version
    expect(launchOne()).toBe(false)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
    holdLaunch()
    vi.advanceTimersByTime(LAUNCH_SPINUP_MS + 10 * LAUNCH_EVERY_MS)
    releaseLaunch()
    vi.useRealTimers()
    expect(useSwarm.getState().launched).toBe(0)
    expect(T().inventory.missiles).toBe(10)
    expect(swarmPool.version).toBe(v)
    // Back on a block, it fires again.
    aimDownAt(16, 16)
    expect(launchOne()).toBe(true)
    expect(T().inventory.missiles).toBe(9)
  })

  /**
   * Seated in the Brawler with `rounds` rounds (under AMMO_CAN_ROUNDS), aimed down at the ground. The rounds come through
   * the bag's own path, an Ammo Can opened and the rest spent, so the synced record holds them too: its totals are what
   * you hold after every spend (lib/inventoryRecord.ts heldAfter), and rounds only set in the store would read as none.
   */
  async function gunAt(rounds: number): Promise<[number, number, number]> {
    await openWithPod(0)
    seatBrawler(0)
    if (rounds > 0) {
      T().gainAmmoCans(1)
      T().spendRounds(AMMO_CAN_ROUNDS - rounds)
    }
    expect(T().inventory.rounds ?? 0).toBe(rounds)
    return aimDownAt(12, 12)
  }
  const needFor = (c: readonly number[]): number => {
    const s = terrainSession!, o = s.world.origin
    return roundsFor(s.world.blockCs(c[0], c[1], c[2]), kAt(o.x + BigInt(c[0]), o.y + BigInt(c[1]), o.z + BigInt(c[2]), s.plane))
  }

  it('FIRE held: nothing leaves in the spin-up; then blocks round the aim take their rounds and come loose whole, drops, never mined', async () => {
    const c = await gunAt(400)
    const need = needFor(c)
    const id = terrainSession!.world.blockCs(c[0], c[1], c[2])
    const drops = useQuarry.getState().drops.length
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'performance'] })
    holdFire()
    vi.advanceTimersByTime(GUN_SPINUP_MS - 100)
    expect(T().inventory.rounds).toBe(400)
    // Up to speed, the first round leaves. A common block takes one fifth the rounds since round 9 (1 or 2): one that
    // takes more than a round is still there after the first.
    expect(need).toBeGreaterThanOrEqual(1)
    for (let i = 0; i < 60 && T().inventory.rounds === 400; i++) vi.advanceTimersByTime(10)
    expect(T().inventory.rounds).toBeLessThan(400)
    if (need > 1) expect(terrainSession!.world.blockCs(c[0], c[1], c[2])).toBe(id)
    vi.advanceTimersByTime(1500)
    releaseFire()
    vi.advanceTimersByTime(3000)
    vi.useRealTimers()
    // The coil (owner's experiment, 2026-12-29; 0.5 gibsons across since round 9): the rounds strike the corners of a
    // hexagon round the aim, so the blocks round it come loose (lib/ships/gatling.ts coilDir).
    let loose = 0
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) if (terrainSession!.world.blockCs(c[0] + dx, c[1], c[2] + dz) === EMPTY) loose++
    expect(loose).toBeGreaterThan(0)
    expect(useQuarry.getState().drops.length).toBeGreaterThan(drops)
    expect(counter('mined')).toBe(0)
    expect(relay.published.length).toBe(0)
    expect(useShip.getState().seated).toBe(BRAWLER)
  })

  it('someone else\'s block resists: rounds leave, it never comes loose', async () => {
    const c = await gunAt(400)
    const id = terrainSession!.world.blockCs(c[0], c[1], c[2])
    homes.others = () => true
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'performance'] })
    holdFire()
    vi.advanceTimersByTime(GUN_SPINUP_MS + 4000)
    releaseFire()
    vi.advanceTimersByTime(3000)
    vi.useRealTimers()
    expect(T().inventory.rounds).toBeLessThan(400)
    expect(terrainSession!.world.blockCs(c[0], c[1], c[2])).toBe(id)
  })

  it('with no rounds left nothing leaves and nothing comes loose', async () => {
    const c = await gunAt(0)
    const id = terrainSession!.world.blockCs(c[0], c[1], c[2])
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'performance'] })
    holdFire()
    vi.advanceTimersByTime(GUN_SPINUP_MS + 3000)
    releaseFire()
    vi.advanceTimersByTime(3000)
    vi.useRealTimers()
    expect(T().inventory.rounds ?? 0).toBe(0)
    expect(terrainSession!.world.blockCs(c[0], c[1], c[2])).toBe(id)
  })
})
