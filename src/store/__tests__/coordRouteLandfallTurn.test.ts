/**
 * coordRouteLandfallTurn.test.ts - a /C/ link to a landfall on Earth's southern side, through the real route and its
 * real landOnStop (store/useCoordRoute.ts), turns the view once (store/landfallTurn.ts) without the route reading that
 * turn as its view ending: the link keeps its label and its address, whether the block is found at once or only when
 * the block index loads later. Watching someone in between neither keeps nor drops the turn for good: RETURN after
 * watching still puts the view back.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const look = vi.hoisted(() => {
  const m = new Map<string, string>()
  ;(globalThis as { localStorage?: Storage }).localStorage = {
    get length() { return m.size },
    clear: () => m.clear(),
    getItem: (k: string) => m.get(k) ?? null,
    key: (i: number) => [...m.keys()][i] ?? null,
    removeItem: (k: string) => { m.delete(k) },
    setItem: (k: string, v: string) => { m.set(k, String(v)) },
  }
  return { byRootOrHash: -1, stop: null as unknown }
})

vi.mock('../../lib/hyperspace/compactIndex', async (orig) => ({
  ...(await orig<typeof import('../../lib/hyperspace/compactIndex')>()),
  rowByRootOrHash: () => look.byRootOrHash,
  rowByLandfallCoord: () => -1,
  stopAt: () => look.stop,
}))
// Watching someone reads and watches relays: none here.
vi.mock('../../lib/relay', async (orig) => ({
  ...(await orig<typeof import('../../lib/relay')>()),
  publishMany: vi.fn(async () => ({ ok: true })),
  query: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
}))
vi.mock('../../lib/chains', async (orig) => ({
  ...(await orig<typeof import('../../lib/chains')>()),
  fetchChainEvents: vi.fn(async () => []),
  confirmChainEvents: vi.fn(async () => []),
  watchAuthor: vi.fn(() => () => {}),
}))

import { xyzToCoord } from 'cyberspace-core'
import { useCyberspace } from '../useCyberspace'
import { useCoordRoute, startCoordRoute } from '../useCoordRoute'
import { useHyperspace } from '../useHyperspace'
import { landfallTurnHeld } from '../landfallTurn'
import { surfacePosition } from '../../lib/earthSurface'
import { canonicalQuaternion } from '../../lib/space'

const ROOT = '3b96bb7e197ef276b85131afd4a09c059cc368133a26ca04ebffb0ab4f75c8b8'
const SOUTH = surfacePosition(-60, 30)
const SOUTH_COORD = xyzToCoord(SOUTH.x, SOUTH.y, SOUTH.z, 0)
const SOUTH_STOP = { height: 12, kind: 'landfall', merkleRoot: ROOT, blockHash: null, coordExact: SOUTH_COORD, coordApprox: SOUTH_COORD }
const LABEL = 'BLOCK 12 · LANDFALL'
const PK = 'a'.repeat(64)

let route: (() => void) | null = null
let replaceState = vi.fn()

beforeEach(() => {
  const cs = useCyberspace.getState()
  if (cs.spectate) cs.endSpectate()
  if (cs.focus) cs.clearFocus()
  useCyberspace.setState({ view: canonicalQuaternion(), viewHistory: [] })
  look.byRootOrHash = -1
  look.stop = null
  replaceState = vi.fn()
})
afterEach(() => { route?.(); route = null; vi.useRealTimers() })

function visit(): void {
  route = startCoordRoute({ pathname: `/C/${ROOT}`, search: '', hash: '' }, { replaceState })
}

/** The link landed on block 12 with the view turned, and still holds its label and its address. */
function expectLanded(before: ReturnType<typeof canonicalQuaternion>): void {
  const cs = useCyberspace.getState()
  expect(cs.focus?.label).toBe(LABEL)
  expect(useCoordRoute.getState().label).toBe(LABEL)
  expect(replaceState).not.toHaveBeenCalled()
  expect(cs.view.equals(before)).toBe(false)
  expect(cs.viewHistory.length).toBe(1)
  expect(landfallTurnHeld()).toBe(true)
}

describe('a /C/ link to a southern landfall', () => {
  it('the block already loaded: turns the view, keeps the link and its address', () => {
    look.byRootOrHash = 0; look.stop = SOUTH_STOP
    const before = useCyberspace.getState().view
    visit()
    expectLanded(before)
  })

  it('the block index loading late: the same, when the block turns up', () => {
    vi.useFakeTimers()
    const before = useCyberspace.getState().view
    visit()
    expect(useCyberspace.getState().focus?.label).toMatch(/^C\//)
    expect(useCyberspace.getState().view).toBe(before)
    look.byRootOrHash = 0; look.stop = SOUTH_STOP
    useHyperspace.setState((s) => ({ indexVersion: s.indexVersion + 1 }))
    vi.advanceTimersByTime(2_100)
    expectLanded(before)
  })

  it('RETURN puts back the view and ends the link', () => {
    look.byRootOrHash = 0; look.stop = SOUTH_STOP
    const before = useCyberspace.getState().view
    visit()
    useCyberspace.getState().clearFocus()
    expect(useCyberspace.getState().view).toBe(before)
    expect(useCyberspace.getState().viewHistory.length).toBe(0)
    expect(replaceState).toHaveBeenCalled()
  })

  it('watching someone in between: RETURN after it still puts the view back', () => {
    look.byRootOrHash = 0; look.stop = SOUTH_STOP
    const before = useCyberspace.getState().view
    visit()
    const turned = useCyberspace.getState().view
    useCyberspace.getState().beginSpectate(PK)
    expect(landfallTurnHeld()).toBe(true)
    useCyberspace.getState().endSpectate()
    // Watching ended the landfall's view (beginSpectate clears the focus), so the view from before the turn is back.
    const cs = useCyberspace.getState()
    expect(cs.view.equals(turned)).toBe(false)
    expect(cs.view).toBe(before)
    expect(landfallTurnHeld()).toBe(false)
  })
})
