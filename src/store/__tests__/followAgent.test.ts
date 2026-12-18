/**
 * followAgent.test.ts: ACTIVATE (arkinox, 2026-11-11, D5), on fake relays and
 * a fake signer only; nothing is published anywhere. The pasted npub is
 * trimmed and checked; the newest kind 3 is edited with every tag and the
 * content kept; a new list is made only when every relay that counts
 * answered "none"; and a fetch that fell short publishes nothing. A relay
 * that missed is asked once more before ACTIVATE gives up, and giving up
 * names it (a real player, 2026-12-18).
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import '../useCyberspace'
import { generateSecretKey } from 'nostr-tools/pure'
import { nip19 } from 'nostr-tools'
import { normalizeURL } from 'nostr-tools/utils'
import { localSigner } from '../../lib/signers'
import { GENERAL_RELAYS } from '../../lib/contacts'
import { DEFAULT_RELAY } from '../useRelays'
import type { NostrEvent } from '../../lib/events'
import type { RelayAnswer } from '../../lib/relayOutcome'
import { ACTIVATE_WORDS, FETCH_TOTAL_MS, activateAgent, checkAgentKey, followTemplate, setFollowDeps, unreadWords, type FollowDeps } from '../followAgent'

const me = localSigner(generateSecretKey())
const agent = localSigner(generateSecretKey())
const other = 'b'.repeat(64)
const agentNpub = nip19.npubEncode(agent.pubkey)

let published: NostrEvent[]
let saved: FollowDeps

/** Each general relay (and the canonical one) answering with `events`, or as `outcome` says. */
function answers(events: NostrEvent[], silent: string[] = []): RelayAnswer[] {
  return [...GENERAL_RELAYS, DEFAULT_RELAY].map((url) => silent.includes(url)
    ? { url, outcome: 'unreachable', reason: 'no answer in time', events: [] }
    : { url, outcome: 'answered', events })
}

const host = (url: string): string => new URL(url).host
const asked: (string[] | undefined)[] = []

/** The relays' answers to the first asking, and to the asking again of `relays` (`again`, else the same answers). */
function relaysSay(list: RelayAnswer[] | Error, again?: RelayAnswer[]): void {
  setFollowDeps({
    fetch: async (_me, relays) => {
      asked.push(relays)
      if (list instanceof Error) throw list
      return relays ? (again ?? list).filter((a) => relays.includes(a.url)) : list
    },
    publish: async (ev) => { published.push(ev); return { ok: true, accepted: ['wss://fake'] } },
    sign: (t) => me.signEvent(t),
    self: () => me.pubkey,
    now: () => 2_000_000_000,
  })
}

async function existingList(): Promise<NostrEvent> {
  return me.signEvent({ kind: 3, created_at: 1_900_000_000, tags: [['p', other, 'wss://r.example', 'bob'], ['t', 'kept'], ['client', 'Elsewhere']], content: '{"wss://old.example":{"read":true,"write":true}}' })
}

beforeEach(() => { published = []; asked.length = 0; saved = setFollowDeps(null) })
afterEach(() => { setFollowDeps(saved) })

describe('checking the pasted npub', () => {
  it('trims whitespace and takes an npub or 64 hex', () => {
    expect(checkAgentKey(`  ${agentNpub}\n`, me.pubkey)).toEqual({ pubkey: agent.pubkey })
    expect(checkAgentKey(` ${agent.pubkey.toUpperCase()} `, me.pubkey)).toEqual({ pubkey: agent.pubkey })
  })

  it('refuses empty, invalid, your own key and one you already follow, in plain words', () => {
    expect(checkAgentKey('   ', me.pubkey)).toEqual({ error: ACTIVATE_WORDS.empty })
    expect(checkAgentKey('npub1nope', me.pubkey)).toEqual({ error: ACTIVATE_WORDS.invalid })
    expect(checkAgentKey('nsec1abc', me.pubkey)).toEqual({ error: ACTIVATE_WORDS.invalid })
    expect(checkAgentKey(nip19.npubEncode(me.pubkey), me.pubkey)).toEqual({ error: ACTIVATE_WORDS.self })
    expect(checkAgentKey(agentNpub, me.pubkey, [other, agent.pubkey])).toEqual({ error: ACTIVATE_WORDS.already })
    for (const w of Object.values(ACTIVATE_WORDS)) expect(w).not.toMatch(/[\u2013\u2014]/)
  })
})

describe('ACTIVATE', () => {
  it('appends to the newest list, keeping every tag and the content', async () => {
    const prev = await existingList()
    const older = await me.signEvent({ kind: 3, created_at: 1_800_000_000, tags: [], content: '' })
    relaysSay(answers([older, prev]))
    expect(await activateAgent(` ${agentNpub} `)).toEqual({ ok: true, pubkey: agent.pubkey })
    expect(published).toHaveLength(1)
    const [ev] = published
    expect(ev.kind).toBe(3)
    expect(ev.pubkey).toBe(me.pubkey)
    expect(ev.content).toBe(prev.content)
    expect(ev.tags).toEqual([...prev.tags, ['p', agent.pubkey]])
    expect(ev.created_at).toBeGreaterThan(prev.created_at)
  })

  it('a list dated in the future still gets a newer one', () => {
    const t = followTemplate({ kind: 3, created_at: 3_000_000_000, tags: [], content: '', id: 'x', pubkey: me.pubkey, sig: '' }, agent.pubkey, 2_000_000_000)
    expect(t.created_at).toBe(3_000_000_001)
  })

  it('creates a new list when every relay answered that there is none', async () => {
    relaysSay(answers([]))
    expect((await activateAgent(agentNpub)).ok).toBe(true)
    expect(published).toHaveLength(1)
    expect(published[0].tags.filter((t) => t[0] === 'p')).toEqual([['p', agent.pubkey]])
    expect(published[0].content).toBe('')
  })

  it('refuses, and publishes nothing, when the fetch failed', async () => {
    relaysSay(new Error('socket closed'))
    expect(await activateAgent(agentNpub)).toEqual({ ok: false, error: ACTIVATE_WORDS.unread })
    relaysSay(answers([], [...GENERAL_RELAYS, DEFAULT_RELAY]))
    expect(await activateAgent(agentNpub)).toEqual({ ok: false, error: unreadWords(answers([], [...GENERAL_RELAYS, DEFAULT_RELAY])) })
    expect(published).toEqual([])
  })

  it('never creates a list when a relay that holds lists was silent: "none" from some is not "none"', async () => {
    relaysSay(answers([], [GENERAL_RELAYS[0]]))
    expect(await activateAgent(agentNpub)).toEqual({ ok: false, error: `${host(GENERAL_RELAYS[0])} ${ACTIVATE_WORDS.silent}` })
    // The canonical relay alone answering proves nothing.
    relaysSay(answers([], [...GENERAL_RELAYS]))
    expect((await activateAgent(agentNpub)).ok).toBe(false)
    expect(published).toEqual([])
  })

  it('never creates a list on one write relay\'s "none" while the general relays were silent (review of #674 round 2)', async () => {
    const mine = 'wss://my.relay'
    relaysSay([...answers([], [...GENERAL_RELAYS]), { url: mine, outcome: 'answered', events: [] }])
    expect((await activateAgent(agentNpub)).ok).toBe(false)
    expect(published).toEqual([])
  })

  it('never edits a list found while any relay was silent: a newer one may be there', async () => {
    relaysSay(answers([await existingList()], [GENERAL_RELAYS[2]]))
    expect(await activateAgent(agentNpub)).toEqual({ ok: false, error: `${host(GENERAL_RELAYS[2])} ${ACTIVATE_WORDS.silent}` })
    // A relay that refused the read (auth) is not an answer either, and says it wants a sign-in.
    relaysSay(answers([await existingList()]).map((a, i) => (i === 0 ? { url: a.url, outcome: 'refused' as const, reason: 'auth-required: no', events: [] } : a)))
    expect(await activateAgent(agentNpub)).toEqual({ ok: false, error: `${host(GENERAL_RELAYS[0])} ${ACTIVATE_WORDS.signIn}` })
    // Some silent and some wanting a sign-in: both named, each for what it is.
    relaysSay(answers([await existingList()], [GENERAL_RELAYS[2]]).map((a, i) => (i === 0 ? { url: a.url, outcome: 'refused' as const, reason: 'auth-required: no', events: [] } : a)))
    expect(await activateAgent(agentNpub)).toEqual({ ok: false, error: `${host(GENERAL_RELAYS[2])} did not answer, and ${host(GENERAL_RELAYS[0])} ${ACTIVATE_WORDS.signIn}` })
    expect(published).toEqual([])
  })

  it('a second agent is added to the list this device just published, even if the relays have not caught up', async () => {
    relaysSay(answers([]))
    expect((await activateAgent(agentNpub)).ok).toBe(true)
    const second = localSigner(generateSecretKey()).pubkey
    expect((await activateAgent(second)).ok).toBe(true)
    expect(published[1].tags.filter((t) => t[0] === 'p').map((t) => t[1])).toEqual([agent.pubkey, second])
    expect(published[1].created_at).toBeGreaterThan(published[0].created_at)
  })

  it('refuses an agent the newest list already follows, and publishes nothing', async () => {
    const prev = await me.signEvent({ kind: 3, created_at: 1_900_000_000, tags: [['p', agent.pubkey]], content: '' })
    relaysSay(answers([prev]))
    expect(await activateAgent(agentNpub)).toEqual({ ok: false, error: ACTIVATE_WORDS.already })
    expect(published).toEqual([])
  })

  it('a refused publish says why', async () => {
    setFollowDeps({ fetch: async () => answers([]), sign: (t) => me.signEvent(t), self: () => me.pubkey, now: () => 2_000_000_000, publish: vi.fn(async () => ({ ok: false as const, reason: 'blocked: no' })) })
    expect(await activateAgent(agentNpub)).toEqual({ ok: false, error: ACTIVATE_WORDS.unsaved })
  })
})

describe('ACTIVATE asks again before it gives up (a real player, 2026-12-18)', () => {
  it('a relay that missed the first asking and answers the second goes through: only it is asked again', async () => {
    const late = GENERAL_RELAYS[1]
    relaysSay(answers([], [late]), answers([]))
    expect(await activateAgent(agentNpub)).toEqual({ ok: true, pubkey: agent.pubkey })
    expect(asked).toEqual([undefined, [late]])
    expect(published).toHaveLength(1)
  })

  it('a relay that misses both askings still refuses, publishes nothing, and is named', async () => {
    const dead = GENERAL_RELAYS[1]
    relaysSay(answers([await existingList()], [dead]))
    const r = await activateAgent(agentNpub)
    expect(r).toEqual({ ok: false, error: `${host(dead)} did not answer, so your follow list was left as it is. Try again.` })
    expect(asked).toEqual([undefined, [dead]])
    expect(published).toEqual([])
  })

  it('names every relay that missed, and the canonical relay too', async () => {
    relaysSay(answers([], [GENERAL_RELAYS[0], DEFAULT_RELAY]))
    expect(await activateAgent(agentNpub)).toEqual({ ok: false, error: `${host(GENERAL_RELAYS[0])} and ${host(DEFAULT_RELAY)} ${ACTIVATE_WORDS.silent}` })
    expect(published).toEqual([])
  })

  it('a kind 3 on one relay only is still the base: every tag kept', async () => {
    const prev = await existingList()
    relaysSay(answers([]).map((a) => (a.url === GENERAL_RELAYS[2] ? { ...a, events: [prev] } : a)))
    expect((await activateAgent(agentNpub)).ok).toBe(true)
    expect(published[0].tags).toEqual([...prev.tags, ['p', agent.pubkey]])
    expect(published[0].content).toBe(prev.content)
  })

  it('a kind 3 that turns up only on the second asking is the base', async () => {
    const prev = await existingList()
    const late = GENERAL_RELAYS[0]
    relaysSay(answers([], [late]), answers([]).map((a) => (a.url === late ? { ...a, events: [prev] } : a)))
    expect((await activateAgent(agentNpub)).ok).toBe(true)
    expect(published[0].tags).toEqual([...prev.tags, ['p', agent.pubkey]])
  })

  it('the write relays a 10002 names are asked, and one that never answers refuses', async () => {
    const mine = 'wss://my.relay'
    const list = await me.signEvent({ kind: 10002, created_at: 1_900_000_000, tags: [['r', mine, 'write']], content: '' })
    setFollowDeps({
      fetch: async (_me, relays) => {
        asked.push(relays)
        if (!relays) return answers([list])
        return relays.map((url) => (url === mine ? { url, outcome: 'unreachable' as const, reason: 'no answer in time', events: [] } : { url, outcome: 'answered' as const, events: [] }))
      },
      publish: async (ev) => { published.push(ev); return { ok: true, accepted: ['wss://fake'] } },
      sign: (t) => me.signEvent(t),
      self: () => me.pubkey,
      now: () => 2_000_000_000,
    })
    expect(await activateAgent(agentNpub)).toEqual({ ok: false, error: `my.relay ${ACTIVATE_WORDS.silent}` })
    expect(asked).toEqual([undefined, [mine], [mine]])
    expect(published).toEqual([])
  })
})

describe('ACTIVATE reads every write relay it will write to (review of #1330)', () => {
  const BASE = [...GENERAL_RELAYS, DEFAULT_RELAY]
  let sentTo: string[][]

  /**
   * Relays by url, each holding `events`; `missOnce` misses the first asking; any relay not here never answers. Each
   * answer's url is normalized, as the real reads report it (relay.ts queryRelays). `tick`: ms the clock moves per asking.
   */
  function world(held: Record<string, NostrEvent[]>, missOnce: string[] = [], tick = 0): void {
    const missed = new Set<string>()
    const byNorm = new Map(Object.entries(held).map(([u, e]) => [normalizeURL(u), e]))
    const miss = new Set(missOnce.map((u) => normalizeURL(u)))
    let t = 1_000_000
    sentTo = []
    setFollowDeps({
      clock: () => t,
      fetch: async (_me, relays) => {
        asked.push(relays)
        t += tick
        return (relays ?? BASE).map((given): RelayAnswer => {
          const url = normalizeURL(given)
          const events = byNorm.get(url)
          if (!events) return { url, outcome: 'unreachable', reason: 'no answer in time', events: [] }
          if (miss.has(url) && !missed.has(url)) { missed.add(url); return { url, outcome: 'unreachable', reason: 'no answer in time', events: [] } }
          return { url, outcome: 'answered', events }
        })
      },
      publish: async (ev, writeRelays) => { published.push(ev); sentTo.push(writeRelays); return { ok: true, accepted: ['wss://fake'] } },
      sign: (t) => me.signEvent(t),
      self: () => me.pubkey,
      now: () => 2_000_000_000,
    })
  }
  const relayList = (at: number, writes: string[]): Promise<NostrEvent> => me.signEvent({ kind: 10002, created_at: at, tags: writes.map((w) => ['r', w, 'write']), content: '' })
  const follows = (at: number, n: number): Promise<NostrEvent> => me.signEvent({ kind: 3, created_at: at, tags: Array.from({ length: n }, (_, i) => ['p', i.toString(16).padStart(64, '0')]), content: '' })
  const onBase = (events: NostrEvent[]): Record<string, NostrEvent[]> => Object.fromEntries(BASE.map((u) => [u, events]))

  it('a write relay named only by a newer 10002 on another write relay is read before anything goes to it', async () => {
    const A = 'wss://a.example', B = 'wss://b.example'
    const forty = await follows(1_800_000_000, 40), fifty = await follows(1_850_000_000, 50)
    world({ ...onBase([await relayList(1_700_000_000, [A]), forty]), [A]: [await relayList(1_750_000_000, [A, B]), forty], [B]: [fifty] })
    expect((await activateAgent(agentNpub)).ok).toBe(true)
    expect(asked).toEqual([undefined, [A], [B]])
    // The 50 on B are the base: none of them lost.
    expect(published[0].tags).toEqual([...fifty.tags, ['p', agent.pubkey]])
    // Published to exactly the relays read from: the base, A and B.
    expect(sentTo[0].map((u) => normalizeURL(u))).toEqual([...BASE, A, B].map((u) => normalizeURL(u)))
  })

  it('a 10002 that turns up only on the second asking: its write relays are asked, and their list is the base', async () => {
    const A = 'wss://a.example'
    const theirs = await follows(1_850_000_000, 7)
    world({ ...onBase([]), [DEFAULT_RELAY]: [await relayList(1_700_000_000, [A])], [A]: [theirs] }, [DEFAULT_RELAY])
    expect((await activateAgent(agentNpub)).ok).toBe(true)
    expect(asked).toEqual([undefined, [normalizeURL(DEFAULT_RELAY)], [A]])
    expect(published[0].tags).toEqual([...theirs.tags, ['p', agent.pubkey]])
  })

  it('a write relay still unread after every round refuses, named, and nothing is published', async () => {
    const W = ['wss://w1.example', 'wss://w2.example', 'wss://w3.example', 'wss://w4.example']
    const chain = await Promise.all(W.map((_, i) => relayList(1_700_000_000 + i, W.slice(0, i + 1))))
    world({ ...onBase([chain[0]]), [W[0]]: [chain[1]], [W[1]]: [chain[2]], [W[2]]: [chain[3]], [W[3]]: [] })
    expect(await activateAgent(agentNpub)).toEqual({ ok: false, error: `w4.example ${ACTIVATE_WORDS.silent}` })
    expect(asked.flat()).not.toContain(W[3])
    expect(published).toEqual([])
  })

  it('a write relay written with its port (:443) is the relay that answered: no refusal, and asked once', async () => {
    const A = 'wss://a.example:443'
    const theirs = await follows(1_850_000_000, 5)
    world({ ...onBase([await relayList(1_700_000_000, [A])]), [A]: [theirs] })
    expect((await activateAgent(agentNpub)).ok).toBe(true)
    expect(asked).toEqual([undefined, [A]])
    expect(published[0].tags).toEqual([...theirs.tags, ['p', agent.pubkey]])
  })

  it('past the whole fetch time the relays still unasked are named, and nothing is published', async () => {
    const W = ['wss://w1.example', 'wss://w2.example', 'wss://w3.example']
    const chain = await Promise.all(W.map((_, i) => relayList(1_700_000_000 + i, W.slice(0, i + 1))))
    // Each asking takes 20 s: the base, w1 and w2 are asked (0, 20, 40 s in); w3 would start at 60 s, past 45.
    expect(FETCH_TOTAL_MS).toBeLessThan(60_000)
    world({ ...onBase([chain[0]]), [W[0]]: [chain[1]], [W[1]]: [chain[2]], [W[2]]: [] }, [], 20_000)
    expect(await activateAgent(agentNpub)).toEqual({ ok: false, error: `w3.example ${ACTIVATE_WORDS.silent}` })
    expect(asked.flat()).not.toContain(W[2])
    expect(published).toEqual([])
  })
})
