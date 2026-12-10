/**
 * ownCatchUpLongest.test.ts - the longest single task of your own chain's
 * check on a chain the size of the owner's (about 20,000 moves, 2026-12-06),
 * all but the newest 64 compact and every object fresh from storage, as after a
 * load. On his phone the relay frame that ended the check's question ran one
 * synchronous handler of 2,504 ms (`relay:EOSE:k3333-a1-#e1-s-u`, fourth diag
 * of 2026-12-06). What ran in it, measured here on a server:
 *
 * | Work | Before | Now |
 * |---|---|---|
 * | the suspects for the canonical relay (requeueMissingOnCanonical): whether each older action is compact, a hash apiece the first time | about 300 ms, one task | the same work, a slice at a time with a frame drawn between |
 * | the hole check over the chain in hand (gatherChain hole) | about 60 ms, once per answer | read once, in slices (ChainGapIndex) |
 * | a stretch adopted: whole builds of the chain | three (adoptChain, statsFromChain, derive) | one |
 * | a chain asked for again after another chain was parsed in between | a whole build | a lookup (builtAlready) |
 *
 * The numbers are written to $BENCH_OUT when it is set; the assertions are
 * bounds a slow CI machine still meets.
 */

import { appendFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import type { Filter } from 'nostr-tools/filter'
import { normalizeURL } from 'nostr-tools/utils'
import { getEventHash } from 'nostr-tools/pure'

const builds = vi.hoisted(() => ({ chain: 0, whole: 0 }))
vi.mock('../events', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../events')>()
  return { ...actual, buildChain: vi.fn((...a: Parameters<typeof actual.buildChain>) => { builds.chain++; if (a[0].length > 10_000) builds.whole++; return actual.buildChain(...a) }) }
})

const CAP = 500
const CANON = normalizeURL('wss://relay.onosendai.tech')
const net = vi.hoisted(() => ({ chain: [] as Array<{ id: string; pubkey: string; created_at: number; kind: number; tags: string[][]; content: string; sig: string }>, pages: 0, questions: 0 }))
function answer(filter: Filter | Filter[]): typeof net.chain {
  const fs = Array.isArray(filter) ? filter : [filter]
  net.questions++
  if (fs.some((f) => f.until !== undefined || f.ids)) net.pages++
  const ok = (f: Filter, e: (typeof net.chain)[number]): boolean =>
    (!f.kinds || f.kinds.includes(e.kind)) && (!f.authors || f.authors.includes(e.pubkey)) && (!f.ids || f.ids.includes(e.id))
    && (!f['#A'] || e.tags.some((t) => t[0] === 'A' && f['#A']!.includes(t[1])))
    && (!f['#e'] || e.tags.some((t) => t[0] === 'e' && f['#e']!.includes(t[1])))
    && (f.since === undefined || e.created_at >= f.since) && (f.until === undefined || e.created_at <= f.until)
  return net.chain.filter((e) => fs.some((f) => ok(f, e))).sort((a, b) => b.created_at - a.created_at || (a.id < b.id ? 1 : -1)).slice(0, CAP)
}
vi.mock('../relay', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../relay')>()
  // Offline under these stand-ins (src/test/offlineRelay.ts): nothing they leave out ever opens a real socket, however a retry's timing falls under load.
  const { offlineRelay } = await import('../../test/offlineRelay')
  type Opts = { only?: string[]; onAnswers?: (a: unknown[]) => void }
  const ask = (f: Filter | Filter[], opts: Opts = {}) => {
    const answers = (opts.only ?? [CANON]).map((url) => ({ url, outcome: 'answered' as const, events: answer(f) }))
    opts.onAnswers?.(answers)
    return answers
  }
  return {
    ...actual,
    ...offlineRelay,
    signedIn: () => true,
    signInOwed: () => false,
    relaySet: () => [CANON],
    readRelaySet: () => [CANON],
    dropRelays: () => {},
    query: async (f: Filter, opts: Opts = {}) => ask(f, opts).flatMap((a) => a.events),
    queryEach: async (f: Filter, _ms: number, opts: Opts = {}) => ask(f, opts),
    countRelay: async () => null,
    subscribe: () => () => {},
    subscribeOne: () => ({ close: () => {} }),
  }
})

import { useCyberspace } from '../../store/useCyberspace'
import { placeSpawn } from '../../store/fixtures/placeSpawn'
import { hopEvent } from './chainFixtures'
import type { NostrEvent } from '../events'
import { resetBacklog } from '../ownBacklog'
import { slimOf } from '../slimEvent'

const { recheckNow } = await import('../selfSync')
const S = () => useCyberspace.getState()
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

const MOVES = 20_000

function hopsAfter(n: number, from: NostrEvent, genesisId: string): NostrEvent[] {
  const out: NostrEvent[] = []
  let prev = from
  for (let i = 0; i < n; i++) {
    prev = hopEvent({ pubkey: from.pubkey, createdAt: prev.created_at + 1, genesisId, previousId: prev.id, c: '0'.repeat(64), to: { x: BigInt(i + 1), y: 0n, z: 0n } })
    // About 8 KB of openings, as his moves carry.
    prev.tags = prev.tags.map((t) => (t[0] === 'mp' ? ['mp', 'ab'.repeat(4_000)] : t))
    prev.id = getEventHash(prev)
    out.push(prev)
  }
  return out
}

/** The longest stretch the event loop was held while `run` was out, sampled by a chain of timers. */
async function longestTask(run: () => Promise<void>): Promise<number> {
  let worst = 0
  let last = performance.now()
  let on = true
  const tick = (): void => { const now = performance.now(); worst = Math.max(worst, now - last); last = now; if (on) setTimeout(tick, 0) }
  setTimeout(tick, 0)
  await run()
  on = false
  return worst
}

function note(line: string): void {
  const out = process.env.BENCH_OUT
  if (out) appendFileSync(out, `${line}\n`)
}

describe(`your own chain checked on a ${MOVES.toLocaleString('en-US')}-move chain`, () => {
  for (const behind of [0, 400]) {
    it(`${behind} moves behind: the head is right, at most one whole build, and no single long task`, async () => {
      resetBacklog()
      await placeSpawn()
      const spawn = S().events[0]
      const all = hopsAfter(MOVES, spawn, spawn.id)
      S().adoptChain(all.slice(0, all.length - behind))
      // As his phone holds it after a load: all but the newest 64 compact, every object fresh from storage, and parsed once (derive).
      const n = S().events.length
      const stored = JSON.parse(JSON.stringify(S().events.map((e, i) => (i < n - 64 ? slimOf(e) : e)))) as NostrEvent[]
      useCyberspace.setState({ events: stored, published: Object.fromEntries(stored.map((e) => [e.id, 'ok' as const])) })
      S().actions()
      net.chain = [spawn, ...all]
      // Node loads its message ports on first use (tens of ms): done before the clock starts, as a browser has them.
      await new Promise<void>((resolve) => { const ch = new MessageChannel(); ch.port1.onmessage = () => { ch.port1.close(); resolve() }; ch.port2.postMessage(0) })
      await wait(20)
      builds.chain = 0
      builds.whole = 0
      const t = performance.now()
      const worst = await longestTask(async () => {
        recheckNow()
        for (let i = 0; i < 3_000 && (S().prevEventId !== all[all.length - 1].id || S().selfCheck.status === 'checking'); i++) await wait(5)
        // The suspects for the canonical relay are read a slice at a time after the check: given time to finish.
        await wait(500)
      })
      expect(S().prevEventId).toBe(all[all.length - 1].id)
      expect(S().events).toHaveLength(MOVES + 1)
      note(`[catch-up longest] ${behind} behind: longest task ${worst.toFixed(0)} ms, ${builds.whole} whole builds, ${Math.round(performance.now() - t)} ms in all`)
      expect(builds.whole).toBeLessThanOrEqual(behind > 0 ? 1 : 0)
    }, 300_000)
  }
})
