/**
 * chainNewestFirst.test.ts - a whole chain read newest first for SPECTATE (chains.ts fetchNewestFirst), against relay
 * stand-ins, and the rows shown while it is read (events.ts newestStretch).
 *
 * It must answer exactly what the plain read answers, only sooner: a hole is reported, a fork that only one relay
 * holds is in what comes back, the newest spawn of any relay decides, and a relay that hangs holds up nothing shown.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Filter } from 'nostr-tools/filter'
import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import { buildChain, newestStretch, positionHex, spawnTemplate, type ActionEvent, type NostrEvent } from '../events'
import type { RelayAnswer } from '../relayOutcome'
import { actionEvent, hopEvent } from './chainFixtures'

interface StandIn { url: string; events: NostrEvent[]; cap?: number; wait?: Promise<void>; down?: boolean; fails?: (n: number, lane?: number) => boolean; n?: number }
let relays: StandIn[] = []
const asked: Array<{ url: string; f: Filter; lane?: number }> = []
const CANON = 'wss://canonical.test/'

function answer(r: StandIn, f: Filter): NostrEvent[] {
  return r.events
    .filter((e) => (!f.authors || f.authors.includes(e.pubkey)) && (!f.ids || f.ids.includes(e.id)))
    .filter((e) => !f['#A'] || e.tags.some((t) => t[0] === 'A' && f['#A']!.includes(t[1])))
    .filter((e) => !f['#e'] || e.tags.some((t) => t[0] === 'e' && f['#e']!.includes(t[1])))
    .filter((e) => e.created_at <= (f.until ?? Infinity) && e.created_at >= (f.since ?? 0))
    .sort((a, b) => b.created_at - a.created_at || (a.id < b.id ? 1 : -1))
    .slice(0, Math.min(r.cap ?? 500, f.limit ?? Infinity))
}
async function ask(f: Filter, opts: { only?: string[]; lane?: number; onAnswers?: (a: RelayAnswer[]) => void } = {}): Promise<RelayAnswer[]> {
  const answers = await Promise.all(relays.filter((r) => !opts.only || opts.only.includes(r.url)).map(async (r): Promise<RelayAnswer> => {
    asked.push({ url: r.url, f, lane: opts.lane })
    await r.wait
    r.n = (r.n ?? 0) + 1
    return r.down || r.fails?.(r.n, opts.lane) ? { url: r.url, outcome: 'unreachable', reason: 'no answer in time', events: [] } : { url: r.url, outcome: 'answered', events: answer(r, f) }
  }))
  opts.onAnswers?.(answers)
  return answers
}

vi.mock('../relay', () => ({
  SIDE_LANES: 2,
  signedIn: () => true,
  signInOwed: () => false,
  CYBERSPACE_RELAY: 'wss://canonical.test',
  readRelaySet: () => relays.map((r) => r.url),
  query: async (f: Filter, opts: { only?: string[] } = {}) => [...new Map((await ask(f, opts)).flatMap((a) => a.events).map((e) => [e.id, e])).values()],
  queryEach: (f: Filter, _ms: unknown, opts: { only?: string[]; lane?: number } = {}) => ask(f, opts),
  subscribe: () => () => {},
}))

const { ChainGapError, fetchChainEvents } = await import('../chains')

const sk = generateSecretKey()
const pk = getPublicKey(sk)
const spawn = finalizeEvent(spawnTemplate(pk, 100), sk) as NostrEvent

/** spawn, then `n` actions alternating hop and an action nobody recognizes, two a second. */
function chainOf(n: number, from: NostrEvent = spawn): NostrEvent[] {
  const out: NostrEvent[] = [from]
  for (let i = 1; i <= n; i++) {
    const prev = out[out.length - 1]
    const createdAt = from.created_at + Math.ceil(i / 2)
    out.push(i % 2
      ? hopEvent({ pubkey: pk, createdAt, genesisId: from.id, previousId: prev.id, c: i === 1 ? from.tags.find((t) => t[0] === 'C')![1] : positionHex({ x: BigInt(i - 2), y: 0n, z: 0n }, 0), to: { x: BigInt(i), y: 0n, z: 0n } })
      : actionEvent({ pubkey: pk, createdAt, genesisId: from.id, previousId: prev.id, name: 'wave' }))
  }
  return out
}
const ids = (es: readonly { id: string }[]): string[] => es.map((e) => e.id)
const fast = (onRead: (read: () => NostrEvent[]) => void = () => {}, stop?: AbortSignal): Promise<NostrEvent[]> => fetchChainEvents(pk, undefined, [], undefined, { newestFirst: { onRead, stop } })

beforeEach(() => { relays = []; asked.length = 0 })

describe('a chain read newest first', () => {
  it('is the chain the plain read gives, action for action', async () => {
    const chain = chainOf(2_000)
    relays = [{ url: CANON, events: chain }, { url: 'wss://b/', events: chain.slice(0, 900) }]
    const got = buildChain(await fast(), pk)
    expect(ids(got)).toEqual(ids(chain))
    expect(got).toEqual(buildChain(await fetchChainEvents(pk), pk))
    // The first look at each relay on the app's own socket, the pages of the canonical relay alone on sockets of their own.
    expect(asked.filter((a) => a.lane !== undefined).every((a) => a.url === CANON)).toBe(true)
    expect(new Set(asked.map((a) => a.lane)).size).toBe(3)
  })

  it('shows the newest moves while a relay that hangs is still being waited for', async () => {
    const chain = chainOf(1_000)
    let answers!: () => void
    relays = [{ url: CANON, events: chain }, { url: 'wss://dead/', events: [], down: true, wait: new Promise((r) => { answers = r }) }]
    let last: NostrEvent[] = []
    let first: NostrEvent[] | null = null
    const read = fast((r) => { last = r(); first ??= last })
    await vi.waitFor(() => expect(last).toHaveLength(1_001))
    expect(first!.length).toBeLessThan(60)
    expect(ids(first!)).toContain(chain[1_000].id)
    answers()
    expect(ids(buildChain(await read, pk))).toEqual(ids(chain))
  })

  it('a fork only another relay holds, far back, is still found: the chain is dead', async () => {
    const chain = chainOf(1_200)
    const branch = actionEvent({ pubkey: pk, createdAt: chain[300].created_at, genesisId: spawn.id, previousId: chain[299].id, name: 'other' })
    relays = [{ url: CANON, events: chain }, { url: 'wss://b/', events: [...chain, branch] }]
    const got = buildChain(await fast(), pk)
    expect(got[0].fork?.previousId).toBe(chain[299].id)
    expect(got).toHaveLength(300)
  })

  it('a relay that stops half way with some of the chain unread: asked again, and else the chain is not called whole', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      const chain = chainOf(1_200)
      // A fork far back that only B holds: no hole shows, so nothing but B's own copy can tell.
      const branch = actionEvent({ pubkey: pk, createdAt: chain[300].created_at, genesisId: spawn.id, previousId: chain[299].id, name: 'other' })
      const run = async (fails: (n: number) => boolean): Promise<NostrEvent[]> => {
        relays = [{ url: CANON, events: chain }, { url: 'wss://b/', events: [...chain, branch], fails }]
        const read = fast()
        read.catch(() => {})
        await vi.advanceTimersByTimeAsync(120_000)
        return read
      }
      await expect(run((n) => n > 4)).rejects.toBeInstanceOf(ChainGapError)
      // Back after a while: read on to the start, and the fork is found.
      expect(buildChain(await run((n) => n > 4 && n < 9), pk)[0].fork?.previousId).toBe(chain[299].id)
      // One that never sent any of the chain says nothing about it.
      relays = [{ url: CANON, events: chain }, { url: 'wss://b/', events: [], fails: (n) => n > 1 }]
      const read = fast()
      await vi.advanceTimersByTimeAsync(120_000)
      expect(ids(buildChain(await read, pk))).toEqual(ids(chain))
    } finally { vi.useRealTimers() }
  })

  it('a side socket that fails is not tried again: the rest is read on the app\'s own', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      const chain = chainOf(1_500)
      relays = [{ url: CANON, events: chain, fails: (_n, lane) => lane !== undefined }]
      const read = fast()
      await vi.advanceTimersByTimeAsync(60_000)
      expect(ids(buildChain(await read, pk))).toEqual(ids(chain))
      expect(asked.filter((a) => a.lane !== undefined).length).toBeLessThanOrEqual(2)
    } finally { vi.useRealTimers() }
  })

  it('a newer spawn with no move yet is said at once, so an older chain does not stay on show', async () => {
    const chain = chainOf(600)
    const respawn = finalizeEvent(spawnTemplate(pk, 5_000), sk) as NostrEvent
    let last: NostrEvent[] = []
    relays = [{ url: CANON, events: chain }, { url: 'wss://b/', events: [respawn], wait: new Promise((r) => setTimeout(r, 20)) }]
    await fast((r) => { last = r() })
    expect(ids(last)).toContain(respawn.id)
  })

  it('a move no relay holds is reported as a hole; one only another relay holds is filled', async () => {
    const chain = chainOf(800)
    const lacking = chain.filter((e) => e.id !== chain[200].id)
    relays = [{ url: CANON, events: lacking }]
    await expect(fast()).rejects.toBeInstanceOf(ChainGapError)
    relays = [{ url: CANON, events: lacking }, { url: 'wss://b/', events: [spawn, chain[200]] }]
    expect(ids(buildChain(await fast(), pk))).toEqual(ids(chain))
  })

  it('a relay that caps its answers far below a page still gives the whole chain', async () => {
    const chain = chainOf(700)
    relays = [{ url: CANON, events: chain, cap: 70 }]
    expect(ids(buildChain(await fast(), pk))).toEqual(ids(chain))
  })

  it('a newer spawn that only a slower relay names decides whose chain is read', async () => {
    const chain = chainOf(600)
    const respawn = finalizeEvent(spawnTemplate(pk, 5_000), sk) as NostrEvent
    const next = chainOf(40, respawn)
    relays = [{ url: CANON, events: chain }, { url: 'wss://b/', events: next, wait: new Promise((r) => setTimeout(r, 20)) }]
    expect(ids(buildChain(await fast(), pk))).toEqual(ids(next))
  })

  it('no chain anywhere is an empty answer; relays all down too, as the plain read has it', async () => {
    relays = [{ url: CANON, events: [] }]
    expect(await fast()).toEqual([])
    relays = [{ url: CANON, events: chainOf(5), down: true }]
    expect(await fast()).toEqual([])
  })

  it('asks nothing more once nobody wants it', async () => {
    relays = [{ url: CANON, events: chainOf(3_000) }]
    const stop = new AbortController()
    await expect(fast(() => stop.abort(), stop.signal)).rejects.toThrow('no longer wanted')
    expect(asked.length).toBeLessThan(4)
  })
})

describe('the newest stretch, while the rest is read', () => {
  const chain = chainOf(400)
  const whole = buildChain(chain, pk)

  it('its rows are the whole chain\'s last ones, and the whole chain once it reaches the spawn', () => {
    const rows = newestStretch([spawn, ...chain.slice(250)], pk) as ActionEvent[]
    // The first row is read alone: an action nobody recognizes says nowhere to stand, so it starts at the next that does.
    expect(rows.length).toBeGreaterThanOrEqual(150)
    expect(rows).toEqual(whole.slice(-rows.length))
    expect(newestStretch(chain, pk)).toEqual(whole)
  })

  it('stops at a hole, whatever is in hand before it', () => {
    const rows = newestStretch(chain.filter((_, i) => i !== 300), pk) as ActionEvent[]
    expect(rows[rows.length - 1].id).toBe(chain[400].id)
    expect(rows.length).toBeLessThanOrEqual(100)
    expect(rows).toEqual(whole.slice(-rows.length))
  })

  it('says so with a fork in hand, and says nothing with no spawn or the spawn alone', () => {
    const branch = actionEvent({ pubkey: pk, createdAt: 9_999, genesisId: spawn.id, previousId: chain[390].id, name: 'other' })
    expect(newestStretch([spawn, ...chain.slice(350), branch], pk)).toBe('fork')
    expect(newestStretch(chain.slice(350), pk)).toBeNull()
    expect(newestStretch([spawn], pk)).toBeNull()
  })

  it('a break inside it freezes the rows after it, as in the whole chain', () => {
    const bad = hopEvent({ pubkey: pk, createdAt: 9_000, genesisId: spawn.id, previousId: chain[400].id, c: positionHex({ x: 77n, y: 0n, z: 0n }, 0), to: { x: 78n, y: 0n, z: 0n } })
    const events = [...chain, bad]
    const rows = newestStretch([spawn, ...events.slice(300)], pk) as ActionEvent[]
    expect(rows[rows.length - 1].breaks).toBeDefined()
    expect(rows).toEqual(buildChain(events, pk).slice(-rows.length))
  })
})
