/**
 * brawlerPadHops.test.ts - the Brawler review of 2026-12-29, in a real TERRAIN field:
 *
 * - finding 3: setting the WORK PAD down, boarding the ship on it and getting out onto it move the walker with the
 *   walk's own checks (store/useWalk.ts walkerPlaceable: h12, this machine's budget, the planner's walkCrosses). A hop a
 *   WALK step would not make is refused with one short line, and the walker stays where it is;
 * - finding 4: a pad holds at most PAD_MAX_BLOCKS; PLACE past it says PAD_FULL;
 * - note 1: a survey that fills the walker's own cell still lets THE WAY OUT free them (useSeatUtility.ts seatTick).
 *
 * Nothing is published: the relay is mocked.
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

vi.mock('../../lib/relay', async (orig) => {
  const mod = await orig<typeof import('../../lib/relay')>()
  const { offlineRelay } = await import('../../test/offlineRelay')
  return { ...mod, ...offlineRelay, publishMany: vi.fn(async () => ({ ok: true })), query: vi.fn(async () => []), queryAny: vi.fn(async () => []) }
})
vi.mock('../../lib/blueprint/devGrant', async (orig) => ({ ...(await orig<typeof import('../../lib/blueprint/devGrant')>()), previewHost: () => true }))

import { useCyberspace } from '../useCyberspace'
import { placeWalker, useWalk, walkerPlaceable } from '../useWalk'
import { headNow, offsetOf, setTerrainSession, terrainSession, useTerrain } from '../useTerrain'
import { enterShip, exitShip, useShip } from '../useShip'
import { NO_HOP_PAD, NO_HOP_SHIP, onPadArea, stowWorkPad, toggleWorkPad, useWorkPad } from '../workPadStore'
import { resetSeatUtilityForTest, seatTick } from '../useSeatUtility'
import { BRAWLER } from '../../lib/ships/shipDef'
import { PAD_FULL, PAD_MAX_BLOCKS, layoutCount, layoutWith, padCell, type PadLayout } from '../../lib/ships/workPad'
import { escapeState } from '../../lib/ships/ultrasurvey'
import { chunkKey, chunkOf } from '../../lib/terrain/coords'
import { withShip } from '../../lib/terrain/terrainDb'
import type { Position } from '../../lib/space'

let identityNo = 0
const HEAD = { x: 0x1234567890abcdef12350n, y: 0xfedcba0987654321fed90n, z: 0x0f0f0f0f0f0f0f0f0f0f0n }
const T = () => useTerrain.getState()
const walkCrossesOriginal = useCyberspace.getState().walkCrosses
const here = (): [number, number, number] => offsetOf(terrainSession!, headNow())
const same = (a: Position, b: Position): boolean => a.x === b.x && a.y === b.y && a.z === b.z
/**
 * The walk's open segment gone out, as after the first step (the chain at where you stand): a move back to where it
 * began would otherwise owe nothing, and is rightly allowed whatever the line between.
 */
const settled = (): void => {
  const at = { ...useCyberspace.getState().cursor }
  useWalk.setState({ open: null, queue: [] })
  useCyberspace.setState({ position: at, anchor: at })
}

/** TERRAIN open round HEAD, a wide room dug round you (room for the pad behind the ship whichever way it points), WALK on, the Brawler on the bar and chosen. */
async function ready(): Promise<void> {
  await T().enter()
  const key = chunkKey(chunkOf(HEAD.x, HEAD.y, HEAD.z, 0))
  if (!terrainSession!.world.slotByKey(key)?.surveyed) await T().survey(key)
  const s = terrainSession!
  const at = here()
  for (let x = -24; x <= 24; x++) for (let y = -3; y <= 8; y++) for (let z = -24; z <= 24; z++) s.world.setCs(at[0] + x, at[1] + y, at[2] + z, 0)
  s.version++
  useWalk.getState().enter()
  const inv = withShip({ ...T().inventory, counts: { ...T().inventory.counts, 1: 600 } }, BRAWLER, 'granted')
  const bar = [...inv.hotbar]
  bar[0] = BRAWLER.itemId
  bar[1] = 1
  useTerrain.setState({ inventory: { ...inv, hotbar: bar, slot: 0 } })
}

/** Seated in the Brawler. */
async function seated(): Promise<void> {
  await ready()
  expect(useCyberspace.getState().walking).toBe(true)
  expect(enterShip(BRAWLER)).toBe(true)
}

beforeEach(async () => {
  vi.useRealTimers()
  exitShip()
  stowWorkPad()
  if (T().active) await T().exit()
  setTerrainSession(null)
  useTerrain.setState({ active: false, loading: false, message: null })
  identityNo++
  const A = identityNo.toString(16).padStart(64, 'd')
  useWalk.setState({ gravity: false })
  useCyberspace.setState({ identity: { pubkey: A, npub: '' }, position: { ...HEAD }, cursor: { ...HEAD }, anchor: { ...HEAD }, plane: 0, walking: false, spectate: null, exploreIndex: null, transit: null, walkCrosses: walkCrossesOriginal })
})
afterEach(() => {
  useCyberspace.setState({ walkCrosses: walkCrossesOriginal })
  exitShip()
  stowWorkPad()
  resetSeatUtilityForTest()
  useWalk.getState().exit()
})

describe('finding 3: the pad moves you only by a hop WALK itself would make', () => {
  it('placeWalker refuses a hop past h12 or one the planner will not cross, and leaves you where you are', async () => {
    await ready()
    const from = { ...useCyberspace.getState().cursor }
    // Past h12 on one axis: never a WALK hop.
    const far = { ...from, x: from.x + (1n << 20n) }
    expect(walkerPlaceable(far)).toBe(false)
    expect(placeWalker(far)).toBe(false)
    expect(same(useCyberspace.getState().cursor, from)).toBe(true)
    // A line this machine cannot cross (the planner says no): refused too.
    const near = { ...from, x: from.x + 3n }
    useCyberspace.setState({ walkCrosses: () => false })
    expect(walkerPlaceable(near)).toBe(false)
    expect(placeWalker(near)).toBe(false)
    expect(same(useCyberspace.getState().cursor, from)).toBe(true)
    expect(useWalk.getState().open).toBeNull()
    // Crossable: set down there, the hop the walk's open segment.
    useCyberspace.setState({ walkCrosses: walkCrossesOriginal })
    expect(placeWalker(near)).toBe(true)
    expect(same(useCyberspace.getState().cursor, near)).toBe(true)
    expect(useWalk.getState().open?.end).toEqual(near)
  })

  it('WORK PAD: not set down when the hop onto it cannot be made (one line, still seated, not moved); set down when it can', async () => {
    await seated()
    const from = { ...useCyberspace.getState().cursor }
    useCyberspace.setState({ walkCrosses: () => false })
    expect(toggleWorkPad()).toBe(false)
    expect(T().message).toBe(NO_HOP_PAD)
    expect(useWorkPad.getState().placed).toBeNull()
    expect(useShip.getState().seated?.id).toBe(BRAWLER.id)
    expect(same(useCyberspace.getState().cursor, from)).toBe(true)
    useCyberspace.setState({ walkCrosses: walkCrossesOriginal })
    expect(toggleWorkPad()).toBe(true)
    expect(useWorkPad.getState().placed?.kind).toBe(BRAWLER.id)
    expect(useShip.getState().seated).toBeNull()
    expect(same(useCyberspace.getState().cursor, from)).toBe(false)
    expect(onPadArea()).toBe(true)
  })

  it('boarding from the pad and getting out onto it: refused with one line where the hop cannot be made', async () => {
    await seated()
    expect(toggleWorkPad()).toBe(true)
    const onPad = { ...useCyberspace.getState().cursor }
    settled()
    // Back to the ship on the pad, the hop refused: not seated, not moved.
    useTerrain.setState({ inventory: { ...T().inventory, slot: 0 }, message: null })
    useCyberspace.setState({ walkCrosses: () => false })
    expect(enterShip(BRAWLER)).toBe(false)
    expect(T().message).toBe(NO_HOP_SHIP)
    expect(useShip.getState().seated).toBeNull()
    expect(same(useCyberspace.getState().cursor, onPad)).toBe(true)
    // Allowed: in its cockpit, where it stands.
    useCyberspace.setState({ walkCrosses: walkCrossesOriginal })
    expect(enterShip(BRAWLER)).toBe(true)
    const shipCell = offsetOf(terrainSession!, useWorkPad.getState().placed!.at as Position)
    expect(here()).toEqual(shipCell)
    // Out again with the hop back onto the pad refused: out, one line, left where the cockpit was.
    settled()
    useTerrain.setState({ message: null })
    useCyberspace.setState({ walkCrosses: () => false })
    exitShip()
    expect(useShip.getState().seated).toBeNull()
    expect(T().message).toBe(NO_HOP_PAD)
    expect(here()).toEqual(shipCell)
  })
})

describe('finding 4: a pad holds at most PAD_MAX_BLOCKS', () => {
  it('PLACE on a full pad says PAD_FULL and places nothing; one under the cap places', async () => {
    await seated()
    expect(toggleWorkPad()).toBe(true)
    const pad = useWorkPad.getState().pad!
    const placed = useWorkPad.getState().placed!
    // Filled from the far layers down, clear of where you stand.
    const fill = (n: number): PadLayout => {
      let l: PadLayout | null = null
      for (let h = 15; h >= 4 && layoutCount(l) < n; h--) for (let u = 0; u < 16 && layoutCount(l) < n; u++) for (let v = 0; v < 16 && layoutCount(l) < n; v++) l = layoutWith(l, u, h, v, 1, 100)
      return l!
    }
    const target = padCell(pad, 1, 0, 1)
    const hit = { cell: [target[0], target[1] - 1, target[2]] as [number, number, number], normal: [0, 1, 0] as [number, number, number], distance: 2 }
    const choose = (l: PadLayout): void => useTerrain.setState({ inventory: { ...T().inventory, slot: 1, pads: { ...T().inventory.pads, [placed.kind]: l } }, message: null })
    choose(fill(PAD_MAX_BLOCKS))
    const before = T().inventory.counts[1]
    expect(T().place(hit)).toBe(false)
    expect(T().message).toBe(PAD_FULL)
    expect(T().inventory.counts[1]).toBe(before)
    expect(layoutCount(T().inventory.pads?.[placed.kind])).toBe(PAD_MAX_BLOCKS)
    choose(fill(PAD_MAX_BLOCKS - 1))
    expect(T().place(hit)).toBe(true)
    expect(layoutCount(T().inventory.pads?.[placed.kind])).toBe(PAD_MAX_BLOCKS)
  })
})

describe('note 1: a survey that fills your own cell', () => {
  it('THE WAY OUT comes on in the seat, and goes off once you are in an open gibson again', async () => {
    await seated()
    const s = terrainSession!
    const at = here()
    // The survey's blocks land on you and all round you.
    for (const [dx, dy, dz] of [[0, 0, 0], [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) s.world.setCs(at[0] + dx, at[1] + dy, at[2] + dz, 1)
    escapeState.on = false
    seatTick()
    expect(escapeState.on).toBe(true)
    // Still inside: on.
    seatTick()
    expect(escapeState.on).toBe(true)
    // The blocks gone round you (flown out, or loosened): off.
    for (const [dx, dy, dz] of [[0, 0, 0], [1, 0, 0]]) s.world.setCs(at[0] + dx, at[1] + dy, at[2] + dz, 0)
    seatTick()
    expect(escapeState.on).toBe(false)
  })
})
