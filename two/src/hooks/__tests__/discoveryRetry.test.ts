/**
 * discoveryRetry.test.ts - a scan whose read was not whole asks again while the view stays put,
 * and a late answer is filed when it lands (owner item #46, 2026-12-10: the Cyber City at block
 * 500,000 stayed empty, or showed only its inline pieces, until a reload, because the canonical
 * relay answered 10 s after the REQ and a still view never asked again).
 *
 * What would go wrong silently: a still view that stays empty (no retry); a retry that floods a
 * slow relay (no backoff); retries that go on after the view moved on; a late answer dropped;
 * and a bag missing objects by reference counted as answered, so the missing ones never come.
 *
 * The hook runs under the same small stand-in for React as discoveryUnreadable.test.ts, with the
 * stores as plain objects and a Worker the test answers by hand.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

interface Effect { deps?: unknown[]; cleanup?: () => void }
const effects: Effect[] = []
const refs: Array<{ current: unknown }> = []
let pending: Array<() => void> = []
let ei = 0
let ri = 0
vi.mock('react', () => ({
  useRef: (v: unknown) => { refs[ri] ??= { current: v }; return refs[ri++] },
  useState: (v: unknown) => [v, () => {}],
  useEffect: (fn: () => void | (() => void), deps?: unknown[]) => {
    const k = ei++
    const prev = effects[k]
    if (prev && deps && prev.deps && deps.every((d, n) => d === prev.deps![n])) return
    pending.push(() => { prev?.cleanup?.(); effects[k] = { deps, cleanup: fn() || undefined } })
  },
}))

const CANON = 'wss://relay.onosendai.tech/'
const CITY = 'c'.repeat(64)
// Each test's own region, as each stands in its own cube: the hook remembers the regions answered lately.
let REGION = ''
const bagFor = (region: string) => ({ id: CITY, pubkey: 'p'.repeat(64), kind: 33330, created_at: 2_000, content: '', tags: [['d', region]], sig: '' })
type Answer = { url: string; outcome: 'answered' | 'unreachable'; reason?: string; events: unknown[] }
type Late = { ms: number; onLate: (a: Answer | null) => void }
const relay = vi.hoisted(() => ({
  /** Each queryEach call's answer, in turn; past the list, the last. */
  script: [] as Array<'slow' | 'whole'>,
  calls: [] as Array<{ at: number; late?: Late; only?: string[] }>,
}))
const items = vi.hoisted(() => ({ unsure: false, added: [] as unknown[][], opened: 0 }))
const shards = vi.hoisted(() => ({ dropStale: vi.fn(), honorRetractions: vi.fn() }))

const cs = { anchor: { x: 1000n, y: 5n, z: 7n }, anchorPlane: 0, atHead: () => false, headPlane: 0 }
vi.mock('../../store/useCyberspace', () => ({
  MAX_COMPUTE_HEIGHT: 20,
  useCyberspace: Object.assign((sel: (s: typeof cs) => unknown) => sel(cs), { getState: () => cs }),
}))
vi.mock('../../store/useTv', () => ({ useTv: Object.assign((sel: (s: { on: boolean }) => unknown) => sel({ on: false }), { getState: () => ({ on: false }) }) }))
vi.mock('../../store/useShards', () => ({
  SCAN_MAX_HEIGHT: 12,
  useShards: { getState: () => ({ setScanning: () => {}, freshOf: () => [], ownDoorAddresses: () => [], scanAddresses: () => [], addDiscovered: (found: unknown[]) => items.added.push(found), ...shards }) },
}))
vi.mock('../../store/useSecrets', () => ({ useSecrets: { getState: () => ({ setCurrent: () => {}, recordPlace: async () => {}, hold: () => {} }) } }))
vi.mock('../../store/useCeremony', () => ({ useCeremony: { getState: () => ({ mark: () => {} }) } }))
vi.mock('../../lib/relay', () => ({
  query: async () => [],
  CYBERSPACE_RELAY: 'wss://relay.onosendai.tech',
  queryEach: async (_f: unknown, _w: unknown, opts: { late?: Late; only?: string[] } = {}) => {
    const n = relay.calls.length
    relay.calls.push({ at: Date.now(), late: opts.late, only: opts.only })
    const how = relay.script[Math.min(n, relay.script.length - 1)]
    return how === 'whole'
      ? [{ url: CANON, outcome: 'answered', events: [bagFor(REGION)] }]
      : [{ url: CANON, outcome: 'unreachable', reason: 'no answer in time', events: [] }]
  },
  troubleOf: (answers: Answer[]) => (answers.find((a) => a.url === CANON)?.outcome === 'answered' ? null : 'unreachable'),
  relaySet: () => [CANON],
}))
vi.mock('../../lib/bagVersions', () => ({ bagsToOpen: async (sent: unknown[]) => ({ bags: sent, deletions: [] }) }))
// The city's bag opens to its pieces; with `unsure`, one of its objects by reference did not come in time.
vi.mock('../../lib/foundCache', () => ({
  unbagRemembered: async (_ev: unknown, _k: unknown, resolve: (r: string[]) => Promise<unknown>) => {
    await resolve(['a', `33331:${'p'.repeat(64)}:obj`, '', ''])
    return [{ eventId: 'piece' }]
  },
}))
vi.mock('../../lib/references', () => ({
  resolveReference: async () => null,
  tallyingResolver: (tally: { unsure: number }) => async () => { items.opened++; if (items.unsure) tally.unsure++; return null },
}))

const asked: { id?: number; listener?: (e: { data: unknown }) => void } = {}
class FakeWorker {
  addEventListener(_t: string, l: (e: { data: unknown }) => void): void { asked.listener = l }
  removeEventListener(): void {}
  postMessage(m: { id: number }): void { asked.id = m.id }
  terminate(): void {}
}
;(globalThis as { Worker?: unknown }).Worker = FakeWorker

const { useDiscovery } = await import('../useDiscovery')
const { READ_RETRY_MS, READ_RETRY_SLOW_MS } = await import('../../lib/readRetry')
const { forgetRegionAsks } = await import('../../lib/regionAsks')

function render(): void {
  ei = 0
  ri = 0
  pending = []
  useDiscovery()
  for (const run of pending) run()
}

/** A scan at the anchor, its one region's key handed back by the "worker". */
async function scan(): Promise<void> {
  render()
  asked.listener!({ data: { id: asked.id, type: 'key', key: { lookupId: REGION, keyHex: 'e'.repeat(64), height: 6 } } })
  asked.listener!({ data: { id: asked.id, type: 'done' } })
  await vi.waitFor(() => { expect(relay.calls.length).toBeGreaterThan(0) })
}

/** Let the timers run `ms` on, and the promises they start settle. */
async function after(ms: number): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms)
}

let x = 1000n
beforeEach(() => {
  vi.useFakeTimers()
  relay.calls.length = 0
  items.added.length = 0
  items.unsure = false
  items.opened = 0
  forgetRegionAsks()
  // A new cube each test, so each starts its own scan.
  x += 1n << 20n
  cs.anchor = { x, y: 5n, z: 7n }
  REGION = x.toString(16).padStart(64, '0')
})
afterEach(() => { vi.useRealTimers() })

describe('a scan the canonical relay did not answer in time', () => {
  it('asks again while the view stays put, and the city is filed when the answer comes', async () => {
    relay.script = ['slow', 'whole']
    await scan()
    expect(relay.calls).toHaveLength(1)
    await after(READ_RETRY_MS[0] - 100)
    expect(relay.calls).toHaveLength(1)
    await after(200)
    expect(relay.calls).toHaveLength(2)
    expect(items.added.some((found) => found.length === 1)).toBe(true)
    // Whole now: no more tries.
    await after(READ_RETRY_SLOW_MS[2] * 3)
    expect(relay.calls).toHaveLength(2)
  })

  it('backs off: 4 s, 8 s, 15 s, then 1, 2 and 5 minutes, then stops until the view moves', async () => {
    relay.script = ['slow']
    await scan()
    const t0 = relay.calls[0].at
    await after(READ_RETRY_MS.reduce((a, b) => a + b, 0) + READ_RETRY_SLOW_MS.reduce((a, b) => a + b, 0) + 1_000)
    const gaps = relay.calls.slice(1).map((c, i) => c.at - relay.calls[i].at)
    // The first wait starts once the first try is filed, which the test's own polling lets run a few ms on.
    expect(gaps[0]).toBeGreaterThanOrEqual(READ_RETRY_MS[0])
    expect(gaps[0]).toBeLessThan(READ_RETRY_MS[0] + 200)
    expect(gaps.slice(1)).toEqual([READ_RETRY_MS[1], READ_RETRY_MS[2], ...READ_RETRY_SLOW_MS])
    expect(relay.calls[0].at).toBe(t0)
    // A relay that never answers: no more tries however long the view stays.
    const tries = relay.calls.length
    await after(READ_RETRY_SLOW_MS[2] * 4)
    expect(relay.calls).toHaveLength(tries)
  })

  it('asks every relay the first time, and only the canonical relay again: its answer alone decides', async () => {
    relay.script = ['slow', 'slow', 'whole']
    await scan()
    await after(READ_RETRY_MS[0] + READ_RETRY_MS[1] + 400)
    expect(relay.calls).toHaveLength(3)
    expect(relay.calls[0].only).toBeUndefined()
    expect(relay.calls.slice(1).map((c) => c.only)).toEqual([['wss://relay.onosendai.tech'], ['wss://relay.onosendai.tech']])
    await vi.waitFor(() => { expect(items.added.some((found) => found.length === 1)).toBe(true) })
  })

  it('each try listens for its late answer until the next try would start', async () => {
    relay.script = ['slow']
    await scan()
    await after(READ_RETRY_MS[0] + READ_RETRY_MS[1] + 100)
    expect(relay.calls.map((c) => c.late?.ms)).toEqual([READ_RETRY_MS[0], READ_RETRY_MS[1], READ_RETRY_MS[2]])
  })

  it('stops asking once the view moves to another cube: the new scan asks for itself', async () => {
    relay.script = ['slow']
    await scan()
    await after(READ_RETRY_MS[0] + 100)
    expect(relay.calls).toHaveLength(2)
    cs.anchor = { x: x + (1n << 19n), y: 5n, z: 7n }
    render()
    const before = relay.calls.length
    await after(READ_RETRY_SLOW_MS[2] * 2)
    // Only the new scan's own question, if any; none of the old one's tries.
    expect(relay.calls.length).toBe(before)
  })

  it('files a late answer when it lands, and then asks no more', async () => {
    relay.script = ['slow']
    await scan()
    const late = relay.calls[0].late!
    late.onLate({ url: CANON, outcome: 'answered', events: [bagFor(REGION)] })
    await vi.waitFor(() => { expect(items.added.some((found) => found.length === 1)).toBe(true) })
    await after(READ_RETRY_SLOW_MS[2] * 3)
    expect(relay.calls).toHaveLength(1)
  })
})

describe('a bag missing objects a relay did not send in time', () => {
  it('leaves its region unanswered, so the next try opens the bag again for the missing objects, until every object came', async () => {
    relay.script = ['whole']
    items.unsure = true
    await scan()
    await vi.waitFor(() => { expect(items.added.some((found) => found.length === 1)).toBe(true) })
    expect(items.opened).toBe(1)
    items.unsure = false
    await after(READ_RETRY_MS[0] + 200)
    // Opened again, its objects asked for again (lib/references.ts fetches only the missing ones).
    expect(items.opened).toBe(2)
    // The bag itself came whole a moment ago: shared, not downloaded again (lib/regionAsks.ts askShared).
    expect(relay.calls).toHaveLength(1)
    await after(READ_RETRY_SLOW_MS[2] * 2)
    expect(items.opened).toBe(2)
  })
})
