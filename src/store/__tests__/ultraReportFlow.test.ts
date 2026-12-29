/**
 * ultraReportFlow.test.ts - ULTRASURVEY and its report in the real store (owner, 2026-12-29;
 * onosendai/brawler-build-2026-12-28/ULTRA-REPORT-BRIEF.md): a hold charges as before, but only the chunks of the 27 not
 * yet scanned are surveyed; with all of them scanned the charge and burst still run; and once the last survey lands
 * the report opens by itself, round where the burst went off. The relay is mocked: nothing is sent.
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

vi.mock('../../lib/relay', () => ({
  publishMany: vi.fn(async () => ({ ok: true })),
  query: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
}))

import { useCyberspace } from '../useCyberspace'
import { useWalk } from '../useWalk'
import { useShip } from '../useShip'
import { offsetOf, headNow, setTerrainSession, terrainSession, useTerrain } from '../useTerrain'
import { holdUltra, resetSeatUtilityForTest, ultraChunks, useUltra } from '../useSeatUtility'
import { BRAWLER, type ShipKind } from '../../lib/ships/shipDef'
import { ultraOffsets } from '../../lib/ships/ultrasurvey'
import { chunkKey, chunkOf } from '../../lib/terrain/coords'
import { resetSurveyCards, useSurveyCard } from '../../terrain/surveyCardState'

let run = 0
const HEAD = { x: 0x1234567890abcdef12350n, y: 0xfedcba0987654321fed90n, z: 0x0f0f0f0f0f0f0f0f0f0f0n }
const T = () => useTerrain.getState()
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
const headKey = (): string => chunkKey(chunkOf(HEAD.x, HEAD.y, HEAD.z, 0))
/** The Brawler with a short charge, so a test need not wait 10 s. */
const QUICK: ShipKind = { ...BRAWLER, ultrasurvey: { ...BRAWLER.ultrasurvey!, holdMs: 40 } }

/**
 * In the seat of `kind`, last: a change to TERRAIN's store with no ship in hand takes you out of the seat
 * (store/useShip.ts), so every such change is made before.
 */
function sitIn(kind: ShipKind): void {
  useShip.setState({ seated: kind })
}

/** The 27 chunks round you, as loaded. */
function round(): Array<{ key: string; own?: Uint8Array }> {
  const s = terrainSession!
  const at = offsetOf(s, headNow())
  return ultraOffsets(3).map((o) => s.world.slotAtCs(at[0] + o[0] * 32, at[1] + o[1] * 32, at[2] + o[2] * 32)).filter((sl): sl is NonNullable<typeof sl> => !!sl && sl.inSpace)
}

beforeEach(async () => {
  if (T().active) await T().exit()
  setTerrainSession(null)
  useTerrain.setState({ active: false, loading: false })
  resetSurveyCards()
  run++
  const A = run.toString(16).padStart(64, 'd')
  useWalk.setState({ gravity: false })
  useCyberspace.setState({ identity: { pubkey: A, npub: '' }, position: { ...HEAD }, cursor: { ...HEAD }, anchor: { ...HEAD }, plane: 0, walking: false, spectate: null, exploreIndex: null, transit: null })
  await T().enter()
  await terrainSession!.ready
})
afterEach(async () => {
  expect(useShip.getState().seated?.id).toBe('brawler')
  resetSeatUtilityForTest()
  useShip.setState({ seated: null })
  if (T().active) await T().exit()
})

describe('ULTRASURVEY skips what is scanned, and opens its report', () => {
  it('surveys only the chunks of the 27 not yet scanned', async () => {
    sitIn(BRAWLER)
    const all = round().map((s) => s.key)
    expect(all.length).toBeGreaterThan(20)
    expect(ultraChunks()).toEqual(all)
    useShip.setState({ seated: null })
    await T().survey(headKey())
    sitIn(BRAWLER)
    const now = ultraChunks()
    expect(now).not.toContain(headKey())
    expect(now).toEqual(all.filter((k) => k !== headKey()))
  })

  it('with every chunk scanned, the charge and burst still run, nothing is surveyed, and the report opens round you', async () => {
    // Every chunk round you yours already (as after a survey of each): nothing for SURVEY to take.
    for (const sl of round()) (sl as { own?: Uint8Array }).own = new Uint8Array(0)
    expect(ultraChunks()).toEqual([])
    const survey = vi.fn(async () => {})
    useTerrain.setState({ survey })
    sitIn(QUICK)
    holdUltra()
    expect(useUltra.getState().since).not.toBeNull()
    expect(useSurveyCard.getState().report).toBeNull()
    await wait(120)
    expect(useUltra.getState().burstAt).not.toBeNull()
    expect(survey).not.toHaveBeenCalled()
    expect(useSurveyCard.getState()).toMatchObject({ report: headKey(), open: null, side: 3 })
  })

  it('with some unscanned, it surveys just those, and the report opens once the last has landed', async () => {
    const slots = round()
    const left = slots.slice(-2).map((s) => s.key)
    for (const sl of slots.slice(0, -2)) (sl as { own?: Uint8Array }).own = new Uint8Array(0)
    const surveyed: string[] = []
    const survey = vi.fn(async (k: string) => {
      await wait(5)
      surveyed.push(k)
      const sl = terrainSession!.world.slotByKey(k) as { own?: Uint8Array } | null
      if (sl) sl.own = new Uint8Array(0)
      terrainSession!.surveyedKeys.add(k)
    })
    useTerrain.setState({ survey })
    sitIn(QUICK)
    holdUltra()
    await wait(100)
    // The first has landed, the second waits its gap: no report yet.
    expect(surveyed).toEqual([left[0]])
    expect(useSurveyCard.getState().report).toBeNull()
    await wait(900)
    expect(surveyed).toEqual(left)
    expect(useSurveyCard.getState().report).toBe(headKey())
  })
})
