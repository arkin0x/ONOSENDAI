/**
 * brawlerPadWarmup.test.ts - the WORK PAD's warm-up in a real field (owner, 2026-12-29, round 11: "let's have a 2 second
 * warm-up on deploying the build pad so I don't bump it accidentally. putting away can be instant"): held under 2 s,
 * nothing is set down, however often; held 2 s, it is set down and you are on it; back in the seat, a press stows it at
 * once. Nothing here sends anything (the relay is offline).
 */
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
import { useWalk } from '../useWalk'
import { headNow, offsetOf, setTerrainSession, terrainSession, useTerrain } from '../useTerrain'
import { enterShip, exitShip, useShip } from '../useShip'
import { holdWorkPad, releaseWorkPad, stowWorkPad, usePadHold, useWorkPad } from '../workPadStore'
import { resetSeatUtilityForTest } from '../useSeatUtility'
import { BRAWLER } from '../../lib/ships/shipDef'
import { chunkKey, chunkOf } from '../../lib/terrain/coords'
import { withShip } from '../../lib/terrain/terrainDb'

let identityNo = 0
const HEAD = { x: 0x1234567890abcdef12350n, y: 0xfedcba0987654321fed90n, z: 0x0f0f0f0f0f0f0f0f0f0f0n }
const T = () => useTerrain.getState()
const walkCrossesOriginal = useCyberspace.getState().walkCrosses
const here = (): [number, number, number] => offsetOf(terrainSession!, headNow())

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



describe('the WORK PAD held 2 s to set it down', () => {
  it('let go at 1.9 s: nothing; held 2 s: set down behind the ship, you on foot; back in the seat, a press stows it at once', async () => {
    await seated()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    expect(holdWorkPad()).toBe('warming')
    vi.advanceTimersByTime(1900)
    expect(releaseWorkPad()).toBe(true)
    vi.advanceTimersByTime(3000)
    expect(useWorkPad.getState().placed).toBeNull()
    expect(useShip.getState().seated?.id).toBe(BRAWLER.id)
    expect(holdWorkPad()).toBe('warming')
    vi.advanceTimersByTime(1999)
    expect(useWorkPad.getState().placed).toBeNull()
    vi.advanceTimersByTime(1)
    expect(useWorkPad.getState().placed?.kind).toBe(BRAWLER.id)
    expect(usePadHold.getState().since).toBeNull()
    expect(useShip.getState().seated).toBeNull()
    vi.useRealTimers()
    // Back in its cockpit on the pad (the ship chosen, the walk's segment gone out): a press stows it there and then, no warm-up.
    useTerrain.setState({ inventory: { ...T().inventory, slot: 0 } })
    const at = { ...useCyberspace.getState().cursor }
    useWalk.setState({ open: null, queue: [] })
    useCyberspace.setState({ position: at, anchor: at })
    expect(enterShip(BRAWLER)).toBe(true)
    expect(holdWorkPad()).toBe('stowed')
    expect(useWorkPad.getState().placed).toBeNull()
    expect(usePadHold.getState().since).toBeNull()
  })

  it('E (store/seatKeys.ts): down starts the warm-up, up before 2 s cancels it', async () => {
    await seated()
    const { pressSeatKey, releaseSeatKey } = await import('../seatKeys')
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    expect(pressSeatKey('KeyE')).toBe(true)
    expect(usePadHold.getState().since).not.toBeNull()
    vi.advanceTimersByTime(1000)
    expect(releaseSeatKey('KeyE')).toBe(true)
    expect(usePadHold.getState().since).toBeNull()
    vi.advanceTimersByTime(3000)
    expect(useWorkPad.getState().placed).toBeNull()
    vi.useRealTimers()
  })
})
