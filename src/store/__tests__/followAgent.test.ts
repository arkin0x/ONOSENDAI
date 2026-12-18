/**
 * followAgent.test.ts: ACTIVATE (arkinox, 2026-11-11, D5), on fake relays and
 * a fake signer only; nothing is published anywhere. The pasted npub is
 * trimmed and checked, and the newest kind 3 found is edited with every tag
 * and the content kept.
 *
 * Best effort (the owner, 2026-12-18: "why cant we just publish the new list
 * best effort and accept 1 or more confirmations?" and "we always always
 * check onosendai's relay, but we shouldnt depend on damus, nos or primal"):
 * ONOSENDAI's relay is always read and always written to, with the person's
 * write relays (NIP-65); the general relays only when there are none. No
 * relay is required: one answer is enough to edit, one OK is enough to say
 * done. Only no answer at all refuses.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import '../useCyberspace'
import { generateSecretKey } from 'nostr-tools/pure'
import { nip19 } from 'nostr-tools'
import { normalizeURL } from 'nostr-tools/utils'
import { localSigner } from '../../lib/signers'
import { DEFAULT_RELAY } from '../useRelays'
import type { NostrEvent } from '../../lib/events'
import type { RelayAnswer } from '../../lib/relayOutcome'
import type { PublishResult } from '../../lib/relay'
import { ACTIVATE_WORDS, FALLBACK_RELAYS, FETCH_TOTAL_MS, activateAgent, checkAgentKey, followTemplate, setFollowDeps } from '../followAgent'

const me = localSigner(generateSecretKey())
const agent = localSigner(generateSecretKey())
const other = 'b'.repeat(64)
const agentNpub = nip19.npubEncode(agent.pubkey)

const N = (url: string): string => normalizeURL(url)
const ONO = N(DEFAULT_RELAY)
const GENERAL = FALLBACK_RELAYS.map(N)
const W = 'wss://write.example'

/** How a fake relay behaves: holds these events, or never answers, or will not let this reader in. */
type Relay = NostrEvent[] | 'dead' | 'auth'

let published: NostrEvent[]
let sentTo: string[][]
/** Every relay asked, in the order asked (normalized). */
let asked: string[]
let held: readonly string[] | undefined

/**
 * A world of relays: `relays` by url (any not listed never answers), `accepts` the relays that OK a publish
 * (all that answer reads, by default), `tick` ms the clock moves per asking.
 */
function world(relays: Record<string, Relay>, opts: { accepts?: string[]; tick?: number; configured?: string[] } = {}): void {
  const byUrl = new Map(Object.entries(relays).map(([u, r]) => [N(u), r]))
  let t = 1_000_000
  setFollowDeps({
    clock: () => t,
    fetch: async (_me, urls) => {
      t += opts.tick ?? 0
      return urls.map((given): RelayAnswer => {
        const url = N(given)
        asked.push(url)
        const r = byUrl.get(url)
        if (r === undefined || r === 'dead') return { url, outcome: 'unreachable', reason: 'no answer in time', events: [] }
        if (r === 'auth') return { url, outcome: 'refused', reason: 'auth-required: the signer has not answered', events: [] }
        return { url, outcome: 'answered', events: r }
      })
    },
    publish: async (ev, to): Promise<PublishResult> => {
      published.push(ev)
      sentTo.push(to.map(N))
      const ok = opts.accepts ? to.map(N).filter((u) => opts.accepts!.map(N).includes(u)) : to.map(N).filter((u) => Array.isArray(byUrl.get(u)))
      return ok.length > 0 ? { ok: true, accepted: ok } : { ok: false, reason: 'no relay accepted it' }
    },
    held: () => held,
    configured: () => opts.configured ?? [],
    sign: (tpl) => me.signEvent(tpl),
    self: () => me.pubkey,
    now: () => 2_000_000_000,
  })
}

const relayList = (at: number, writes: string[]): Promise<NostrEvent> => me.signEvent({ kind: 10002, created_at: at, tags: writes.map((w) => ['r', w, 'write']), content: '' })
const follows = (at: number, n: number): Promise<NostrEvent> => me.signEvent({ kind: 3, created_at: at, tags: Array.from({ length: n }, (_, i) => ['p', i.toString(16).padStart(64, '0')]), content: '' })
async function existingList(at = 1_900_000_000): Promise<NostrEvent> {
  return me.signEvent({ kind: 3, created_at: at, tags: [['p', other, 'wss://r.example', 'bob'], ['t', 'kept'], ['client', 'Elsewhere']], content: '{"wss://old.example":{"read":true,"write":true}}' })
}
/** The general relays each answering `events`, or as given. */
const general = (r: Relay): Record<string, Relay> => Object.fromEntries(FALLBACK_RELAYS.map((u) => [u, r]))

beforeEach(() => { published = []; sentTo = []; asked = []; held = undefined; setFollowDeps(null) })
afterEach(() => { setFollowDeps(null) })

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

  it('no words send the person to another app or name a relay to fix', () => {
    for (const w of Object.values(ACTIVATE_WORDS)) expect(w).not.toMatch(/sign in there|did not answer|left as it is|signer lets/i)
  })
})

describe('ACTIVATE edits the newest list', () => {
  it('appends to the newest list, keeping every tag and the content', async () => {
    const prev = await existingList()
    const older = await me.signEvent({ kind: 3, created_at: 1_800_000_000, tags: [], content: '' })
    world({ [DEFAULT_RELAY]: [older, prev], ...general([older]) })
    expect(await activateAgent(` ${agentNpub} `)).toEqual({ ok: true, pubkey: agent.pubkey })
    expect(published).toHaveLength(1)
    const [ev] = published
    expect(ev.kind).toBe(3)
    expect(ev.pubkey).toBe(me.pubkey)
    expect(ev.content).toBe(prev.content)
    expect(ev.tags).toEqual([...prev.tags, ['p', agent.pubkey]])
  })

  it('the newest list wins over an older one from another relay', async () => {
    const older = await follows(1_800_000_000, 3)
    const newer = await follows(1_850_000_000, 9)
    world({ [DEFAULT_RELAY]: [await relayList(1_700_000_000, [W]), older], [W]: [newer] })
    expect((await activateAgent(agentNpub)).ok).toBe(true)
    expect(published[0].tags).toEqual([...newer.tags, ['p', agent.pubkey]])
  })

  it('created_at supersedes the newest seen, even one dated in the future', async () => {
    const future = await follows(2_100_000_000, 2)
    world({ [DEFAULT_RELAY]: [future], ...general([]) })
    expect((await activateAgent(agentNpub)).ok).toBe(true)
    expect(published[0].created_at).toBe(2_100_000_001)
    const t = followTemplate({ kind: 3, created_at: 3_000_000_000, tags: [], content: '', id: 'x', pubkey: me.pubkey, sig: '' }, agent.pubkey, 2_000_000_000)
    expect(t.created_at).toBe(3_000_000_001)
  })

  it('a new person with no list anywhere gets a new list with the agent alone', async () => {
    world({ [DEFAULT_RELAY]: [], ...general([]) })
    expect((await activateAgent(agentNpub)).ok).toBe(true)
    expect(published).toHaveLength(1)
    expect(published[0].tags.filter((t) => t[0] === 'p')).toEqual([['p', agent.pubkey]])
    expect(published[0].content).toBe('')
  })

  it('a second agent is added to the list this device just published, even if the relays have not caught up', async () => {
    world({ [DEFAULT_RELAY]: [], ...general([]) })
    expect((await activateAgent(agentNpub)).ok).toBe(true)
    const second = localSigner(generateSecretKey()).pubkey
    expect((await activateAgent(second)).ok).toBe(true)
    expect(published[1].tags.filter((t) => t[0] === 'p').map((t) => t[1])).toEqual([agent.pubkey, second])
    expect(published[1].created_at).toBeGreaterThan(published[0].created_at)
  })

  it('refuses an agent the newest list already follows, and publishes nothing', async () => {
    const prev = await me.signEvent({ kind: 3, created_at: 1_900_000_000, tags: [['p', agent.pubkey]], content: '' })
    world({ [DEFAULT_RELAY]: [prev], ...general([]) })
    expect(await activateAgent(agentNpub)).toEqual({ ok: false, error: ACTIVATE_WORDS.already })
    expect(published).toEqual([])
  })
})

describe('ACTIVATE never depends on one relay (the owner, 2026-12-18)', () => {
  it('one dead general relay still activates', async () => {
    const prev = await existingList()
    world({ [DEFAULT_RELAY]: [], [FALLBACK_RELAYS[0]]: 'dead', [FALLBACK_RELAYS[1]]: [prev], [FALLBACK_RELAYS[2]]: [] })
    expect(await activateAgent(agentNpub)).toEqual({ ok: true, pubkey: agent.pubkey })
    expect(published[0].tags).toEqual([...prev.tags, ['p', agent.pubkey]])
  })

  it('every general relay dead but a write relay answering activates', async () => {
    const prev = await existingList()
    world({ [DEFAULT_RELAY]: [await relayList(1_700_000_000, [W])], [W]: [prev], ...general('dead') })
    expect(await activateAgent(agentNpub)).toEqual({ ok: true, pubkey: agent.pubkey })
    expect(published[0].tags).toEqual([...prev.tags, ['p', agent.pubkey]])
  })

  it('ONOSENDAI\'s relay dead, the general relays answering, still activates', async () => {
    world({ [DEFAULT_RELAY]: 'dead', ...general([await existingList()]) })
    expect((await activateAgent(agentNpub)).ok).toBe(true)
  })

  it('a relay that wants a sign-in it does not get (a stalled signer) does not block', async () => {
    const prev = await existingList()
    world({ [DEFAULT_RELAY]: [await relayList(1_700_000_000, [W, 'wss://gated.example'])], [W]: [prev], 'wss://gated.example': 'auth' })
    expect(await activateAgent(agentNpub)).toEqual({ ok: true, pubkey: agent.pubkey })
    expect(published[0].tags).toEqual([...prev.tags, ['p', agent.pubkey]])
  })

  it('a relay that still refuses after the sign-in (whitelist, paid) is skipped and does not fail ACTIVATE, read or publish', async () => {
    const prev = await existingList()
    const paid = 'wss://paid.example'
    world({ [DEFAULT_RELAY]: [await relayList(1_700_000_000, [W, paid])], [W]: [prev], [paid]: 'auth' }, { accepts: [DEFAULT_RELAY, W] })
    expect(await activateAgent(agentNpub)).toEqual({ ok: true, pubkey: agent.pubkey })
    expect(sentTo[0]).toContain(N(paid))
  })

  it('no relay answering refuses, in plain words, and publishes nothing', async () => {
    world({ [DEFAULT_RELAY]: 'dead', ...general('dead') })
    expect(await activateAgent(agentNpub)).toEqual({ ok: false, error: ACTIVATE_WORDS.noAnswer })
    expect(ACTIVATE_WORDS.noAnswer).toBe('No relay answered. Check your connection and try again.')
    // Every relay that did not answer is asked once more before it gives up.
    expect(asked.filter((u) => u === ONO)).toHaveLength(2)
    expect(published).toEqual([])
    // Relays that only refused are no answer either.
    world({ [DEFAULT_RELAY]: 'auth', ...general('auth') })
    expect(await activateAgent(agentNpub)).toEqual({ ok: false, error: ACTIVATE_WORDS.noAnswer })
    expect(published).toEqual([])
  })

  it('a fetch that threw refuses the same way and publishes nothing', async () => {
    world({})
    setFollowDeps({ fetch: async () => { throw new Error('socket closed') }, publish: async (ev) => { published.push(ev); return { ok: true } }, sign: (t) => me.signEvent(t), self: () => me.pubkey, now: () => 2_000_000_000, held: () => undefined })
    expect(await activateAgent(agentNpub)).toEqual({ ok: false, error: ACTIVATE_WORDS.noAnswer })
    expect(published).toEqual([])
  })

  it('never wipes follows this session knows of: no list found while the app knows you follow people refuses', async () => {
    held = [other]
    world({ [DEFAULT_RELAY]: [], ...general([]) })
    expect(await activateAgent(agentNpub)).toEqual({ ok: false, error: ACTIVATE_WORDS.notLoaded })
    expect(published).toEqual([])
    // With the list found, the same knowledge is no obstacle.
    world({ [DEFAULT_RELAY]: [await existingList()], ...general([]) })
    expect((await activateAgent(agentNpub)).ok).toBe(true)
  })

  it('a write relay past the rounds is still published to, never read', async () => {
    const R = ['wss://w1.example', 'wss://w2.example', 'wss://w3.example', 'wss://w4.example']
    const chain = await Promise.all(R.map((_, i) => relayList(1_700_000_000 + i, R.slice(0, i + 1))))
    const prev = await existingList()
    world({ [DEFAULT_RELAY]: [chain[0], prev], [R[0]]: [chain[1]], [R[1]]: [chain[2]], [R[2]]: [chain[3]], [R[3]]: [] })
    expect((await activateAgent(agentNpub)).ok).toBe(true)
    expect(asked).not.toContain(N(R[3]))
    expect(sentTo[0]).toContain(N(R[3]))
  })

  it('the whole read stays within FETCH_TOTAL_MS (45 s or less), and what answered is used', async () => {
    expect(FETCH_TOTAL_MS).toBeLessThanOrEqual(45_000)
    const R = ['wss://w1.example', 'wss://w2.example', 'wss://w3.example']
    const chain = await Promise.all(R.map((_, i) => relayList(1_700_000_000 + i, R.slice(0, i + 1))))
    const prev = await existingList()
    // Each asking takes 20 s: ONOSENDAI's relay, w1 and w2 are asked (0, 20, 40 s in); w3 would start at 60 s.
    world({ [DEFAULT_RELAY]: [chain[0], prev], [R[0]]: [chain[1]], [R[1]]: [chain[2]], [R[2]]: [] }, { tick: 20_000 })
    expect((await activateAgent(agentNpub)).ok).toBe(true)
    expect(asked).not.toContain(N(R[2]))
    expect(published[0].tags).toEqual([...prev.tags, ['p', agent.pubkey]])
  })
})

describe('where ACTIVATE reads and writes (the owner, 2026-12-18)', () => {
  it('ONOSENDAI\'s relay is in both the read set and the publish set', async () => {
    world({ [DEFAULT_RELAY]: [await relayList(1_700_000_000, [W])], [W]: [await existingList()] })
    expect((await activateAgent(agentNpub)).ok).toBe(true)
    expect(asked[0]).toBe(ONO)
    expect(sentTo[0]).toContain(ONO)
    expect(sentTo[0]).toContain(N(W))
  })

  it('with a 10002 present, damus, nos and primal are read best effort but not written to', async () => {
    world({ [DEFAULT_RELAY]: [await relayList(1_700_000_000, [W])], [W]: [await existingList()], ...general([]) })
    expect((await activateAgent(agentNpub)).ok).toBe(true)
    for (const g of GENERAL) {
      expect(asked).toContain(g)
      expect(sentTo[0]).not.toContain(g)
    }
    expect(sentTo[0]).toEqual([ONO, N(W)])
  })

  it('the newest list on primal alone wins over an older one on the write relays', async () => {
    const older = await follows(1_800_000_000, 4)
    const newest = await follows(1_880_000_000, 11)
    world({ [DEFAULT_RELAY]: [await relayList(1_700_000_000, [W]), older], [W]: [older], [FALLBACK_RELAYS[0]]: [newest], [FALLBACK_RELAYS[1]]: [older], [FALLBACK_RELAYS[2]]: 'dead' })
    expect(FALLBACK_RELAYS[0]).toBe('wss://relay.primal.net')
    expect((await activateAgent(agentNpub)).ok).toBe(true)
    expect(published[0].tags).toEqual([...newest.tags, ['p', agent.pubkey]])
    expect(published[0].created_at).toBeGreaterThan(newest.created_at)
  })

  it('the configured relays are read too, and their newest list counts', async () => {
    const mine = 'wss://configured.example'
    const newest = await follows(1_880_000_000, 6)
    world({ [DEFAULT_RELAY]: [], ...general([await follows(1_800_000_000, 2)]), [mine]: [newest] }, { configured: [mine] })
    expect((await activateAgent(agentNpub)).ok).toBe(true)
    expect(asked).toContain(N(mine))
    expect(published[0].tags).toEqual([...newest.tags, ['p', agent.pubkey]])
  })

  it('with no 10002, the general relays are read and written to, best effort', async () => {
    const prev = await existingList()
    world({ [DEFAULT_RELAY]: [], [FALLBACK_RELAYS[0]]: [prev], [FALLBACK_RELAYS[1]]: 'dead', [FALLBACK_RELAYS[2]]: 'auth' })
    expect((await activateAgent(agentNpub)).ok).toBe(true)
    for (const g of GENERAL) expect(asked).toContain(g)
    expect(sentTo[0]).toEqual([ONO, ...GENERAL])
    expect(published[0].tags).toEqual([...prev.tags, ['p', agent.pubkey]])
  })

  it('a 10002 found only on the general relays: its write relays are read and written to, the general relays are not written to', async () => {
    const prev = await existingList()
    world({ [DEFAULT_RELAY]: [], ...general([await relayList(1_700_000_000, [W])]), [W]: [prev] })
    expect((await activateAgent(agentNpub)).ok).toBe(true)
    expect(asked).toContain(N(W))
    expect(sentTo[0]).toEqual([ONO, N(W)])
    expect(published[0].tags).toEqual([...prev.tags, ['p', agent.pubkey]])
  })
})

describe('ACTIVATE protects the follow list (the owner, 2026-12-18: "we need to make a best effort to protect their follow list but not make the feature hinge on a single faulty relay")', () => {
  it('only ONOSENDAI\'s relay answering, with no list: never a new list, whatever the session holds', async () => {
    for (const h of [undefined, []] as (readonly string[] | undefined)[]) {
      held = h
      world({ [DEFAULT_RELAY]: [], ...general('dead') })
      expect(await activateAgent(agentNpub)).toEqual({ ok: false, error: ACTIVATE_WORDS.notLoaded })
      expect(ACTIVATE_WORDS.notLoaded).toBe('Your follow list did not load. Try again.')
    }
    // Its 10002 naming a write relay that did not answer is no better.
    world({ [DEFAULT_RELAY]: [await relayList(1_700_000_000, [W])], [W]: 'dead', ...general('dead') })
    expect(await activateAgent(agentNpub)).toEqual({ ok: false, error: ACTIVATE_WORDS.notLoaded })
    // Nor a configured cyberspace relay's "none" beside it.
    world({ [DEFAULT_RELAY]: [], ...general('dead'), 'wss://configured.example': [] }, { configured: ['wss://configured.example'] })
    expect(await activateAgent(agentNpub)).toEqual({ ok: false, error: ACTIVATE_WORDS.notLoaded })
    // Nor general relays that only refused.
    world({ [DEFAULT_RELAY]: [], ...general('auth') })
    expect(await activateAgent(agentNpub)).toEqual({ ok: false, error: ACTIVATE_WORDS.notLoaded })
    expect(published).toEqual([])
  })

  it('an outbox user: a 10002 on ONOSENDAI\'s relay, its write relays timing out, damus answering with none: refused, nothing published', async () => {
    const W2 = 'wss://write2.example'
    world({ [DEFAULT_RELAY]: [await relayList(1_700_000_000, [W, W2])], [W]: 'dead', [W2]: 'auth', [FALLBACK_RELAYS[1]]: [], [FALLBACK_RELAYS[0]]: [], [FALLBACK_RELAYS[2]]: 'dead' })
    expect(await activateAgent(agentNpub)).toEqual({ ok: false, error: ACTIVATE_WORDS.notLoaded })
    expect(published).toEqual([])
    // The 10002 found on a general relay instead: the same.
    world({ [DEFAULT_RELAY]: [], [FALLBACK_RELAYS[1]]: [await relayList(1_700_000_000, [W])], [FALLBACK_RELAYS[0]]: [], [W]: 'dead' })
    expect(await activateAgent(agentNpub)).toEqual({ ok: false, error: ACTIVATE_WORDS.notLoaded })
    expect(published).toEqual([])
  })

  it('a write relay also configured in ONOSENDAI is still the list\'s home: down, with damus saying none, refused; answering none, a new list', async () => {
    world({ [DEFAULT_RELAY]: [await relayList(1_700_000_000, [W])], [W]: 'dead', ...general([]) }, { configured: [W] })
    expect(await activateAgent(agentNpub)).toEqual({ ok: false, error: ACTIVATE_WORDS.notLoaded })
    expect(published).toEqual([])
    world({ [DEFAULT_RELAY]: [await relayList(1_700_000_000, [W])], [W]: [], ...general('dead') }, { configured: [W] })
    expect(await activateAgent(agentNpub)).toEqual({ ok: true, pubkey: agent.pubkey })
  })

  it('a 10002 naming only cyberspace relays: the general relays speak for "none", as with no 10002', async () => {
    world({ [DEFAULT_RELAY]: [await relayList(1_700_000_000, [DEFAULT_RELAY])], ...general([]) })
    expect((await activateAgent(agentNpub)).ok).toBe(true)
    world({ [DEFAULT_RELAY]: [await relayList(1_700_000_000, [DEFAULT_RELAY])], ...general('dead') })
    expect(await activateAgent(agentNpub)).toEqual({ ok: false, error: ACTIVATE_WORDS.notLoaded })
  })

  it('a truly new person: a write relay answering with none, the general relays dead, still gets a new list', async () => {
    world({ [DEFAULT_RELAY]: [await relayList(1_700_000_000, [W])], [W]: [], ...general('dead') })
    expect(await activateAgent(agentNpub)).toEqual({ ok: true, pubkey: agent.pubkey })
    expect(published[0].tags.filter((t) => t[0] === 'p')).toEqual([['p', agent.pubkey]])
  })

  it('a truly new person: one general relay answering with none, ONOSENDAI\'s dead, still gets a new list', async () => {
    world({ [DEFAULT_RELAY]: 'dead', [FALLBACK_RELAYS[1]]: [], [FALLBACK_RELAYS[0]]: 'dead', [FALLBACK_RELAYS[2]]: 'auth' })
    expect((await activateAgent(agentNpub)).ok).toBe(true)
  })

  it('a relay that refused is not asked again in the same tap: no second wave of sign-in prompts', async () => {
    world({ [DEFAULT_RELAY]: 'dead', ...general('auth') })
    expect(await activateAgent(agentNpub)).toEqual({ ok: false, error: ACTIVATE_WORDS.noAnswer })
    for (const g of GENERAL) expect(asked.filter((u) => u === g)).toHaveLength(1)
    expect(asked.filter((u) => u === ONO)).toHaveLength(2)
  })
})

describe('ACTIVATE publishes best effort (the owner, 2026-12-18)', () => {
  it('one OK and two failures is success', async () => {
    const A = 'wss://a.example', B = 'wss://b.example'
    world({ [DEFAULT_RELAY]: [await relayList(1_700_000_000, [A, B]), await existingList()], [A]: [], [B]: [] }, { accepts: [B] })
    expect(await activateAgent(agentNpub)).toEqual({ ok: true, pubkey: agent.pubkey })
    expect(sentTo[0]).toHaveLength(3)
  })

  it('no OK at all fails, in plain words, naming nothing to fix elsewhere', async () => {
    world({ [DEFAULT_RELAY]: [await relayList(1_700_000_000, [W]), await existingList()], [W]: [] }, { accepts: [] })
    expect(await activateAgent(agentNpub)).toEqual({ ok: false, error: ACTIVATE_WORDS.unsaved })
    expect(ACTIVATE_WORDS.unsaved).toBe('No relay took it. Nothing changed. Try again.')
  })
})
