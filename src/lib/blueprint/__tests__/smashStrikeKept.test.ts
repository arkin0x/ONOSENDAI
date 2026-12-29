/**
 * smashStrikeKept.test.ts - a completed SMASH plays its strike whole (owner, 2026-12-28, the second report from his
 * tablet: the hammer went up, came back to rest, and only then did the shatter play). His recording shows the first hold
 * completing, and about 30 ms later a second press starting a new hold ("SMASH 4s" under the cross). The new hold took
 * the held tool out of its swing, back to the corner and forward again, and the shatter landed under it. Now a press
 * while the last smash still strikes starts no hold: the tool swings down, strikes and goes home. Both orders of the
 * end's race (the hold's timer first, or a let-go heard first) are covered, with the Hammer and with the Compiler; a
 * let-go before the end still cancels. The real smash path (smashRun.ts holdSmash). IndexedDB is fake-indexeddb; the
 * relay is mocked, so nothing is sent.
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

vi.mock('../../relay', () => ({
  publishMany: vi.fn(async () => ({ ok: true })),
  query: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
}))

import { useCyberspace } from '../../../store/useCyberspace'
import { useWalk } from '../../../store/useWalk'
import { setTerrainSession, terrainSession, useTerrain } from '../../../store/useTerrain'
import { useBlueprints } from '../../../store/useBlueprints'
import { cancelSmashHold, holdSmash } from '../smashRun'
import { useSmashHold } from '../../../terrain/smashHold'
import { hammerClock } from '../../../terrain/hammerClock'
import { terrainCursor } from '../../../scene/TerrainLayer'
import { BARE_HOLD_MS, COMPILER_HOLD_MS, SWING_MS } from '../smash'
import { HITSTOP_MS, phaseAt, strikeMs, striking } from '../hammerAnim'
import { forgetSmashAsk, useSmashConfirm } from '../smashConfirm'
import { FERROVEIN, GLOWCORE, RUSTBAND } from '../recipes'
import { chunkKey, chunkOf } from '../../terrain/coords'
import { COMPILER_ID, HAMMER_ID, withCompiler, withHammer } from '../../terrain/terrainDb'

let identityNo = 0
const HEAD = { x: 0x1234567890abcdef12350n, y: 0xfedcba0987654321fed90n, z: 0x0f0f0f0f0f0f0f0f0f0f0n }
const T = () => useTerrain.getState()
const O = [19, 12, 19] as const
const H = () => useSmashHold.getState()

type Tool = 'hammer' | 'compiler'
const HOLD: Record<Tool, number> = { hammer: BARE_HOLD_MS, compiler: COMPILER_HOLD_MS }

/** TERRAIN open, a T built with a gap all round (it compiles: no confirm), the tool in hand, aimed at the T. */
async function ready(tool: Tool): Promise<void> {
  await T().enter()
  const key = chunkKey(chunkOf(HEAD.x, HEAD.y, HEAD.z, 0))
  if (!terrainSession!.world.slotByKey(key)?.surveyed) await T().survey(key)
  const inv = tool === 'hammer' ? withHammer(T().inventory) : withCompiler(T().inventory, 'made')
  useTerrain.setState({ inventory: { ...inv, slot: inv.hotbar.indexOf(tool === 'hammer' ? HAMMER_ID : COMPILER_ID) } })
  const s = terrainSession!
  const cells: Array<[number, number, number]> = []
  for (let x = -2; x <= 4; x++) for (let y = -2; y <= 5; y++) for (let z = -2; z <= 2; z++) cells.push([O[0] + x, O[1] + y, O[2] + z])
  expect(T().clear(cells)).toBeNull()
  const o = [O[0], O[1] + 1, O[2]] as const
  const t: Array<[number, number, number, number]> = [
    [o[0] + 1, o[1], o[2], FERROVEIN], [o[0] + 1, o[1] + 1, o[2], FERROVEIN],
    [o[0], o[1] + 2, o[2], RUSTBAND], [o[0] + 1, o[1] + 2, o[2], GLOWCORE], [o[0] + 2, o[1] + 2, o[2], RUSTBAND],
  ]
  for (const [x, y, z, id] of t) s.world.setCs(x, y, z, id)
  terrainCursor.hit = { cell: [t[1][0], t[1][1], t[1][2]], normal: [0, 0, 1], distance: 2 }
}

/** What the held tool draws at `at`, by the one clock it reads. */
const drawn = (at: number): string => phaseAt(at, hammerClock(), SWING_MS).phase

/** The strike plays whole from `swingAt`: the swing, the impact, the way home, and never a let-go's way back first. */
function strikesWhole(swingAt: number): void {
  expect(hammerClock().cancelAt).toBeNull()
  expect(drawn(swingAt + 1)).toBe('swing')
  expect(drawn(swingAt + SWING_MS / 2)).toBe('swing')
  expect(drawn(swingAt + SWING_MS + 1)).toBe('impact')
  expect(drawn(swingAt + SWING_MS + HITSTOP_MS + 1)).toBe('recover')
  expect(drawn(swingAt + strikeMs(SWING_MS) + 1)).toBe('idle')
}

beforeEach(async () => {
  vi.useRealTimers()
  if (T().active) await T().exit()
  setTerrainSession(null)
  useTerrain.setState({ active: false, loading: false })
  useSmashHold.setState({ since: null, target: null, swingAt: null })
  forgetSmashAsk()
  identityNo++
  const A = identityNo.toString(16).padStart(64, 'e')
  useWalk.setState({ gravity: false })
  useCyberspace.setState({ identity: { pubkey: A, npub: '' }, position: { ...HEAD }, cursor: { ...HEAD }, anchor: { ...HEAD }, plane: 0, walking: false, spectate: null, exploreIndex: null, transit: null })
  useBlueprints.setState({ owner: A, loadedFor: A, cards: [], toys: [] })
})
afterEach(() => {
  cancelSmashHold()
  vi.clearAllTimers()
  vi.useRealTimers()
  terrainCursor.hit = null
  forgetSmashAsk()
})

describe('striking: whether the last strike still moves', () => {
  it('from the swing start until the tool is home, and not before or after', () => {
    expect(striking(1000, null, SWING_MS)).toBe(false)
    expect(striking(999, 1000, SWING_MS)).toBe(false)
    expect(striking(1000, 1000, SWING_MS)).toBe(true)
    expect(striking(1000 + strikeMs(SWING_MS) - 1, 1000, SWING_MS)).toBe(true)
    expect(striking(1000 + strikeMs(SWING_MS), 1000, SWING_MS)).toBe(false)
  })
})

for (const tool of ['hammer', 'compiler'] as const) {
  describe(`a completed SMASH with the ${tool === 'hammer' ? 'Hammer' : 'Compiler'} plays its strike whole`, () => {
    it("the timer first, then the finger lifts and presses again 30 ms later (the owner's recording)", async () => {
      await ready(tool)
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      holdSmash()
      vi.advanceTimersByTime(HOLD[tool])
      expect(useSmashConfirm.getState().ask).toBeNull()
      const swingAt = H().swingAt as number
      expect(swingAt).not.toBeNull()
      expect(H().since).toBeNull()
      // The finger lifts just after the end: nothing more.
      cancelSmashHold(swingAt + 4)
      // And presses again: no new hold while the strike plays.
      holdSmash(swingAt + 30)
      expect(H().since).toBeNull()
      expect(H().swingAt).toBe(swingAt)
      // Its lift, later, cancels nothing.
      cancelSmashHold(swingAt + 860)
      strikesWhole(swingAt)
    })

    it('a let-go heard before the timer, but after the end, then a press again: the strike plays whole', async () => {
      await ready(tool)
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      // The hold began a little more than its length ago (on performance.now's clock); its timer has not run yet.
      const since = performance.now() - HOLD[tool] - 50
      holdSmash(since)
      expect(H().since).toBe(since)
      cancelSmashHold(since + HOLD[tool] + 20)
      const swingAt = H().swingAt as number
      expect(swingAt).not.toBeNull()
      expect(H().since).toBeNull()
      holdSmash(swingAt + 30)
      expect(H().since).toBeNull()
      // The timer, run late, does nothing more.
      vi.advanceTimersByTime(HOLD[tool] + 100)
      expect(H().swingAt).toBe(swingAt)
      strikesWhole(swingAt)
    })

    it('a second finger pressing as the first still holds: the strike plays whole, and the lifts cancel nothing', async () => {
      await ready(tool)
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      holdSmash()
      vi.advanceTimersByTime(HOLD[tool])
      const swingAt = H().swingAt as number
      holdSmash(swingAt + 10)
      holdSmash(swingAt + SWING_MS + 20)
      expect(H().since).toBeNull()
      cancelSmashHold(swingAt + 500)
      cancelSmashHold(swingAt + 700)
      strikesWhole(swingAt)
    })

    it('a let-go before the end still cancels: nothing smashed, the tool goes back to its corner', async () => {
      await ready(tool)
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      const since = performance.now() - HOLD[tool] + 300
      holdSmash(since)
      cancelSmashHold(since + HOLD[tool] - 200)
      expect(H().since).toBeNull()
      expect(H().swingAt).toBeNull()
      vi.advanceTimersByTime(HOLD[tool] + 100)
      expect(H().swingAt).toBeNull()
      const c = hammerClock()
      expect(c.cancelAt).not.toBeNull()
      expect(drawn((c.cancelAt as number) + 10)).toBe('cancel')
    })

    it('once the tool is home, a press starts the next hold', async () => {
      await ready(tool)
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      holdSmash()
      vi.advanceTimersByTime(HOLD[tool])
      const swingAt = H().swingAt as number
      // A millisecond past its end, so no rounding in the sum puts the press back inside it.
      holdSmash(swingAt + strikeMs(SWING_MS) + 1)
      expect(H().since).toBe(swingAt + strikeMs(SWING_MS) + 1)
    })
  })
}
