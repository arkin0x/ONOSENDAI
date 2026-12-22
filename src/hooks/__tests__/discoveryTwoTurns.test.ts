/**
 * discoveryTwoTurns.test.ts: a bag the scan could not read in its first turn,
 * for want of room (lib/placeRoom.ts), and read in its second is judged like
 * any other: a piece moved or taken out of it leaves the screen. One no turn
 * could read is not. What a new bag holds itself is shown before the objects
 * it refers to have come, and never twice.
 *
 * The harness is discoveryUnreadable.test.ts's.
 */
import { describe, expect, it, vi } from 'vitest'
import type { Hidden } from '../../lib/hidden'
import type { Turn } from '../../lib/placeRoom'

interface Effect { deps?: unknown[]; cleanup?: () => void }
const find = (eventId: string) => ({ eventId, author: 'p'.repeat(64), lookupId: 'd'.repeat(64) }) as unknown as Hidden
const effects: Effect[] = []
const refs: Array<{ current: unknown }> = []
let pending: Array<() => void> = []
let ei = 0
let ri = 0
vi.mock('react', () => ({
  useRef: (v: unknown) => { refs[ri] ??= { current: v }; return refs[ri++] },
  // The tutorial guide's version (useDiscovery): never bumped here.
  useState: (v: unknown) => [v, () => {}],
  useEffect: (fn: () => void | (() => void), deps?: unknown[]) => {
    const k = ei++
    const prev = effects[k]
    if (prev && deps && prev.deps && deps.every((d, n) => d === prev.deps![n])) return
    pending.push(() => { prev?.cleanup?.(); effects[k] = { deps, cleanup: fn() || undefined } })
  },
}))

const LEFT = 'b'.repeat(64)
const LATE = 'a'.repeat(64)
const bag = (id: string, by: string) => ({ id, pubkey: by.repeat(64), kind: 33330, created_at: 2_000, content: '', tags: [['d', 'd'.repeat(64)]], sig: '' })
const shards = vi.hoisted(() => ({ dropStale: vi.fn(), honorRetractions: vi.fn(), addDiscovered: vi.fn(), dropFinds: vi.fn() }))

const cs = { anchor: { x: 1000n, y: 5n, z: 7n }, anchorPlane: 0, atHead: () => false, headPlane: 0 }
const tv = { on: false }
vi.mock('../../store/useCyberspace', () => ({
  MAX_COMPUTE_HEIGHT: 20,
  useCyberspace: Object.assign((sel: (s: typeof cs) => unknown) => sel(cs), { getState: () => cs }),
}))
vi.mock('../../store/useTv', () => ({ useTv: Object.assign((sel: (s: typeof tv) => unknown) => sel(tv), { getState: () => tv }) }))
vi.mock('../../store/useShards', () => ({
  SCAN_MAX_HEIGHT: 12,
  useShards: { getState: () => ({ setScanning: () => {}, freshOf: () => [], ownDoorAddresses: () => [], scanAddresses: () => [], ...shards }) },
}))
vi.mock('../../store/useSecrets', () => ({ useSecrets: { getState: () => ({ setCurrent: () => {}, recordPlace: async () => {}, hold: () => {} }) } }))
vi.mock('../../store/useCeremony', () => ({ useCeremony: { getState: () => ({ mark: () => {} }) } }))
vi.mock('../../lib/relay', () => {
  const query = async () => [bag(LEFT, 'q'), bag(LATE, 'p')]
  return { query, queryEach: async (f: unknown) => [{ url: 'wss://relay.test', outcome: 'answered', events: await (query as (f: unknown) => Promise<unknown[]>)(f) }], troubleOf: () => null, relaySet: () => [] }
})
vi.mock('../../lib/bagVersions', () => ({ bagsToOpen: async (sent: unknown[]) => ({ bags: sent, deletions: [] }) }))
vi.mock('../../lib/foundCache', async () => {
  const { BagLeftOut } = await import('../../lib/hidden')
  return {
    unbagRemembered: async (ev: { id: string }, _k: unknown, _r: unknown, _o: unknown, _h: unknown, turn: Turn) => {
      if (!turn.again) { turn.heldBack = true; if (ev.id === LATE) { turn.inline?.([find('note'), find('early copy')]) } throw new BagLeftOut(ev.id) }
      if (ev.id === LEFT) throw new BagLeftOut(ev.id)
      return [find('note'), find('added')]
    },
  }
})
vi.mock('../../lib/references', () => ({ resolveReference: async () => null, tallyingResolver: () => async () => null }))

/** The scan's request id and the hook's listener, so the test answers as the region worker would. */
const asked: { id?: number; listener?: (e: { data: unknown }) => void } = {}
class FakeWorker {
  addEventListener(_t: string, l: (e: { data: unknown }) => void): void { asked.listener = l }
  removeEventListener(): void {}
  postMessage(m: { id: number }): void { asked.id = m.id }
  terminate(): void {}
}
;(globalThis as { Worker?: unknown }).Worker = FakeWorker

const { useDiscovery } = await import('../useDiscovery')

function render(): void {
  ei = 0
  ri = 0
  pending = []
  useDiscovery()
  for (const run of pending) run()
}

describe('a bag read in its second turn', () => {
  it('is judged for what left it, and one no turn could read is not', async () => {
    render()
    asked.listener!({ data: { id: asked.id, type: 'key', key: { lookupId: 'd'.repeat(64), keyHex: 'e'.repeat(64), height: 6 } } })
    asked.listener!({ data: { id: asked.id, type: 'done' } })
    await vi.waitFor(() => { expect(shards.dropStale).toHaveBeenCalled() })
    const bags = shards.dropStale.mock.calls[0][0] as Array<{ id: string }>
    expect(bags.map((b) => b.id)).toEqual([LATE])
    const refiled = shards.dropStale.mock.calls[0][2] as Hidden[]
    expect(refiled.map((h) => h.eventId)).toEqual(['note', 'added'])
    // Shown at once, and what the bag did not come to in the end is taken off again.
    expect((shards.addDiscovered.mock.calls[0][0] as Hidden[]).map((h) => h.eventId)).toEqual(['note', 'early copy'])
    const which = shards.dropFinds.mock.calls[0][0] as (h: Hidden) => boolean
    expect(['note', 'added', 'early copy'].filter((n) => which(find(n)))).toEqual(['early copy'])
  })
})
