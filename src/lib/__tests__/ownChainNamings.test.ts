/**
 * ownChainNamings.test.ts - the signed-in player's own builder keys judged
 * from their own chain as this device keeps it (lib/terrain/builderStatus.ts
 * KeyStatusMore `ownChain`), against the relay path on the same chain: the
 * same statuses, the same namings kept, the same walk kept. And what it costs:
 * on the owner's 20,000 moves the relay path read 20 pages of 500 and more on
 * every app load (owner's phone, 2026-12-06); the own chain asks for what is
 * newer than its head, one page. Unsigned stand-ins and a relay in memory; no
 * network.
 */

import { describe, expect, it } from 'vitest'
import { generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import type { Filter } from 'nostr-tools/filter'
import { CATCH_UP_OVERLAP_S, IN_GAME_KEY_CHECKS, KeyChecks, NAMING_PAGE, NAMING_PAGES, keyStatusOn, type AskRelay, type AuthorWalk, type FirstSpawns, type KeyHints, type OwnChain } from '../terrain/builderStatus'
import { eventBytes } from '../slimEvent'
import type { NostrEvent } from '../events'

const HEX = /^[0-9a-f]{64}$/
/** A v2 hop's openings, about 8 KB: what makes a page of the owner's moves about 4 MB. One string, shared. */
const MP = 'ab'.repeat(4_096)

let n = 0
const fake = (author: string, at: number, tags: string[][] = []): NostrEvent => ({ id: (++n).toString(16).padStart(64, '0'), pubkey: author, kind: 3333, created_at: at, tags: [['A', 'hop'], ['mp', MP], ...tags], content: '', sig: '' }) as unknown as NostrEvent
const spawnOf = (author: string, at: number): NostrEvent => ({ id: (++n).toString(16).padStart(64, '0'), pubkey: author, kind: 3333, created_at: at, tags: [['A', 'spawn']], content: '', sig: '' }) as unknown as NostrEvent
const yes = (): boolean => true

/** What a relay was asked, and what it handed back. */
interface Count { asked: Filter[]; events: number; bytes: number }
const counter = (): Count => ({ asked: [], events: 0, bytes: 0 })
/** Pages of the author's moves: the questions with a limit (the `#R` ones have none). */
const pagesOf = (c: Count): Filter[] => c.asked.filter((f) => f.kinds?.[0] === 3333 && f.limit !== undefined)

/** A relay holding `held`, matching filters as the canonical relay does (terrainBuilderStatus.test.ts), counting. */
function relay(held: NostrEvent[], c: Count = counter()): AskRelay {
  return async (f) => {
    c.asked.push(f)
    const events = held.filter((e) => {
      if (f.kinds && !f.kinds.includes(e.kind)) return false
      if (f.authors && !f.authors.includes(e.pubkey)) return false
      if (f.until !== undefined && e.created_at > f.until) return false
      if (f.since !== undefined && e.created_at < f.since) return false
      for (const [k, v] of Object.entries(f)) {
        if (!/^#[a-zA-Z]$/.test(k)) continue
        const vs = v as string[]
        const want = HEX.test(vs[0]) ? vs : vs.filter((x) => !HEX.test(x))
        if (!e.tags.some((t) => t[0] === k[1] && want.includes(t[1]))) return false
      }
      return true
    }).sort((a, b) => b.created_at - a.created_at || (a.id < b.id ? -1 : 1))
    const out = f.limit ? events.slice(0, f.limit) : events
    c.events += out.length
    for (const e of out) c.bytes += eventBytes(e)
    return { events: out, trouble: null }
  }
}

/** The chain as the event worker hands it (lib/eventDb/chainRows.ts chainBuilderTags): its tagged actions only. */
function ownChainOf(chain: NostrEvent[], checked: (e: NostrEvent) => boolean = yes): OwnChain {
  return {
    tagged: chain.filter((e) => e.tags.some((t) => t[0] === 'builder' || t[0] === 'builder-retire')).map((event) => ({ event, checked: checked(event) })),
    length: chain.length,
    headAt: chain[chain.length - 1].created_at,
    spawnId: chain[0].id,
    spawnAt: chain[0].created_at,
  }
}

const spawns = (): FirstSpawns & { set: Set<string> } => { const set = new Set<string>(); return { set, known: (id) => set.has(id), note: (id) => { set.add(id) } } }
const sortedEntries = <V>(m: Map<string, V>): Array<[string, V]> => [...m.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1))
const byId = (es: NostrEvent[]): NostrEvent[] => [...es].sort((a, b) => (a.id < b.id ? -1 : 1))
/** What a later check reads of a kept walk. `floorIds` and `pages` are where a read would go on from, and one read to the start never goes on. */
const walkView = (w: AuthorWalk | undefined): unknown => w && { tagged: byId(w.tagged), newest: w.newest, floor: w.floor, start: w.start, capped: w.capped, checkedTo: w.checkedTo, voids: w.voids, short: w.pages <= 2 }

const T0 = 1_795_000_000
const key = (): string => getPublicKey(generateSecretKey())

/**
 * A chain of `len` moves, 30 s apart, with every case the rules tell apart, and
 * `after` moves on the relay past its head (another device, or not adopted
 * here yet). Returns the keys by what they should read.
 */
function scenario(len: number, after = 5) {
  const author = getPublicKey(generateSecretKey())
  const k = { tie: key(), retiredR: key(), retiredNoR: key(), beforeAll: key(), afterAll: key(), twice: key(), never: key(), lateNamed: key(), lateRetired: key() }
  // Where each case lies, spread over the chain whatever its length (at least 400).
  const at = (i: number): number => Math.max(1, Math.round((i * len) / 3_000))
  const tags: Record<number, string[][]> = {
    [at(200)]: [['builder', k.retiredR]], [at(300)]: [['builder-retire', k.retiredR], ['R', k.retiredR]],
    [at(400)]: [['builder', k.retiredNoR]], [at(500)]: [['builder-retire', k.retiredNoR]],
    [at(600)]: [['builder', k.beforeAll]], [at(700)]: [['builder-retire', 'all'], ['R', 'all']],
    [at(800)]: [['builder', k.afterAll]], [at(900)]: [['builder', k.twice]], [len - 3]: [['builder', k.twice]],
    [len - 2]: [['builder', k.lateRetired]],
  }
  expect(Object.keys(tags)).toHaveLength(10)
  const chain: NostrEvent[] = [spawnOf(author, T0)]
  for (let i = 1; i < len; i++) {
    chain.push(fake(author, T0 + i * 30, tags[i] ?? []))
    // Named in the same second as an `all`: a naming must be later than the last `all` (blockLayer.ts builderKeyValid).
    if (i === at(50)) { chain.push(fake(author, T0 + i * 30, [['builder', k.tie]])); chain.push(fake(author, T0 + i * 30, [['builder-retire', 'all'], ['R', 'all']])) }
  }
  const head = chain[chain.length - 1].created_at
  const newer: NostrEvent[] = []
  for (let i = 1; i <= after; i++) newer.push(fake(author, head + i * 30, i === 2 ? [['builder', k.lateNamed]] : i === 4 ? [['builder-retire', k.lateRetired], ['R', k.lateRetired]] : []))
  return { author, k, chain, held: [...chain, ...newer], nowS: head + (after + 2) * 30 }
}

/** One in-game check by keyStatusOn, as KeyChecks makes the first of a visit (a fresh walk, due), on `ask`, with or without the own chain. */
async function firstCheck(ask: AskRelay, author: string, keys: string[], nowS: number, own?: { chain: OwnChain | null; firstSpawns?: FirstSpawns }, hints?: KeyHints) {
  const named = new Map<string, number>()
  const walks = new Map<string, AuthorWalk>()
  const upToDate = new Set<string>()
  const exhausted = new Set<string>()
  const out = await keyStatusOn(ask, author, keys, yes, named, {
    nearFirstUse: 'after', refresh: true, walks, upToDate, exhausted, nowS, hints,
    ...(own ? { ownChain: async () => own.chain, firstSpawns: own.firstSpawns ?? spawns() } : {}),
  })
  return { out, named, walk: walks.get(author), upToDate, exhausted }
}

describe('own keys from the own chain: the same answer as the relay', () => {
  it('on a chain the relay path reads to its start: the same statuses, namings, retirements and walk kept', async () => {
    const s = scenario(3_000)
    const keys = Object.values(s.k)
    const viaRelay = await firstCheck(relay(s.held), s.author, keys, s.nowS)
    const c = counter()
    const viaChain = await firstCheck(relay(s.held, c), s.author, keys, s.nowS, { chain: ownChainOf(s.chain) })
    expect(sortedEntries(viaChain.out)).toEqual(sortedEntries(viaRelay.out))
    expect(sortedEntries(viaChain.named)).toEqual(sortedEntries(viaRelay.named))
    expect(walkView(viaChain.walk)).toEqual(walkView(viaRelay.walk))
    expect([...viaChain.upToDate]).toEqual([...viaRelay.upToDate])
    expect([...viaChain.exhausted]).toEqual([...viaRelay.exhausted])
    // What the rules say of each, so the two cannot agree on a wrong answer.
    expect(Object.fromEntries(Object.entries(s.k).map(([name, kk]) => [name, viaRelay.out.get(kk)]))).toEqual({
      tie: 'void', retiredR: 'void', retiredNoR: 'void', beforeAll: 'void', afterAll: 'valid', twice: 'valid', never: 'void', lateNamed: 'valid', lateRetired: 'void',
    })
    // The newest naming of a key named twice is the one kept.
    expect(viaChain.named.get(`${s.author}|${s.k.twice}`)).toBe(T0 + (3_000 - 3) * 30)
    // Asked: whether anything is older than the spawn, then what is newer than the head, from the overlap before it.
    expect(c.asked).toEqual([
      { kinds: [3333], authors: [s.author], until: T0, limit: 2 },
      { kinds: [3333], authors: [s.author], limit: NAMING_PAGE, since: s.chain[s.chain.length - 1].created_at - CATCH_UP_OVERLAP_S },
    ])
  })

  it('on short chains too (the walk kept says the same about reading a short history again)', async () => {
    for (const len of [400, 600, 999, 1_001, 1_499]) {
      const s = scenario(len, 1)
      const keys = Object.values(s.k)
      const viaRelay = await firstCheck(relay(s.held), s.author, keys, s.nowS)
      const viaChain = await firstCheck(relay(s.held), s.author, keys, s.nowS, { chain: ownChainOf(s.chain) })
      expect([len, sortedEntries(viaChain.out)]).toEqual([len, sortedEntries(viaRelay.out)])
      expect([len, walkView(viaChain.walk)]).toEqual([len, walkView(viaRelay.walk)])
    }
  })

  it('and on the checks after it in the visit (KeyChecks), with namings and a retirement without its R tag made since', async () => {
    const s = scenario(3_000)
    const keys = Object.values(s.k)
    let nowMs = s.nowS * 1000
    const checks = (own: boolean): KeyChecks => new KeyChecks({ ...IN_GAME_KEY_CHECKS, verify: yes, now: () => nowMs, nowS: () => Math.floor(nowMs / 1000), ...(own ? { ownChain: async () => ownChainOf(s.chain) } : {}) })
    const a = checks(false)
    const b = checks(true)
    const held = [...s.held]
    expect(sortedEntries(await b.status(relay(held), s.author, keys))).toEqual(sortedEntries(await a.status(relay(held), s.author, keys)))
    // Eleven minutes on: a new key named, and a key retired by a client that left out the R tag.
    const fresh = key()
    const last = held[held.length - 1].created_at
    held.push(fake(s.author, last + 30, [['builder', fresh]]), fake(s.author, last + 60, [['builder-retire', s.k.afterAll]]))
    nowMs += 11 * 60_000
    const later = [...keys, fresh]
    const got = await b.status(relay(held), s.author, later)
    expect(sortedEntries(got)).toEqual(sortedEntries(await a.status(relay(held), s.author, later)))
    expect([got.get(fresh), got.get(s.k.afterAll)]).toEqual(['valid', 'void'])
  })
})

describe('when the own chain is not used: the relay path, exactly as before', () => {
  it('for someone else (no own chain): the same questions, in the same order', async () => {
    const s = scenario(1_200)
    const keys = Object.values(s.k)
    const a = counter()
    const b = counter()
    await firstCheck(relay(s.held, a), s.author, keys, s.nowS)
    await firstCheck(relay(s.held, b), s.author, keys, s.nowS, { chain: null })
    expect(b.asked).toEqual(a.asked)
  })

  it('when the relay holds something of the author older than the spawn (a chain before a respawn): the pages are read', async () => {
    const s = scenario(1_200)
    const oldK = key()
    const old = [fake(s.author, T0 - 600, [['builder', oldK]])]
    const held = [...old, ...s.held]
    const keys = [...Object.values(s.k), oldK]
    const first = spawns()
    const viaRelay = await firstCheck(relay(held), s.author, keys, s.nowS)
    const c = counter()
    const viaChain = await firstCheck(relay(held, c), s.author, keys, s.nowS, { chain: ownChainOf(s.chain), firstSpawns: first })
    expect(sortedEntries(viaChain.out)).toEqual(sortedEntries(viaRelay.out))
    expect(viaChain.out.get(oldK)).toBe(viaRelay.out.get(oldK))
    expect(pagesOf(c).filter((f) => f.limit === NAMING_PAGE).length).toBeGreaterThan(1)
    expect(first.set.size).toBe(0)
  })

  it('a spawn found to begin the history is not asked about again', async () => {
    const s = scenario(1_200)
    const first = spawns()
    await firstCheck(relay(s.held), s.author, [s.k.afterAll], s.nowS, { chain: ownChainOf(s.chain), firstSpawns: first })
    expect([...first.set]).toEqual([s.chain[0].id])
    const c = counter()
    const again = await firstCheck(relay(s.held, c), s.author, [s.k.afterAll], s.nowS, { chain: ownChainOf(s.chain), firstSpawns: first })
    expect(again.out.get(s.k.afterAll)).toBe('valid')
    expect(c.asked).toHaveLength(1)
    expect(c.asked[0].since).toBe(s.chain[s.chain.length - 1].created_at - CATCH_UP_OVERLAP_S)
  })

  it('a tagged action the store never checked, whose signature fails here: the relay path', async () => {
    const s = scenario(1_200)
    const bad = s.chain.find((e) => e.tags.some((t) => t[0] === 'builder' && t[1] === s.k.afterAll))!
    const verify = (e: NostrEvent): boolean => e.id !== bad.id
    const check = async (c: Count, own: boolean): Promise<Map<string, string>> => keyStatusOn(relay(s.held, c), s.author, [s.k.afterAll, s.k.never], verify, new Map(), { nearFirstUse: 'after', refresh: true, walks: new Map(), nowS: s.nowS, ...(own ? { ownChain: async () => ownChainOf(s.chain, (e) => e.id !== bad.id), firstSpawns: spawns() } : {}) })
    const a = counter()
    const b = counter()
    const viaRelay = await check(a, false)
    const viaChain = await check(b, true)
    expect(sortedEntries(viaChain)).toEqual(sortedEntries(viaRelay))
    expect(b.asked).toEqual(a.asked)
    expect(pagesOf(b).filter((f) => f.limit === NAMING_PAGE && f.since === undefined).length).toBeGreaterThan(1)
  })

  it('more since the head than the pages hold: read afresh from the relay, as the relay path reads it', async () => {
    const s = scenario(1_200, NAMING_PAGES * NAMING_PAGE + 10)
    const keys = Object.values(s.k)
    const viaRelay = await firstCheck(relay(s.held), s.author, keys, s.nowS + NAMING_PAGES * NAMING_PAGE * 30)
    const viaChain = await firstCheck(relay(s.held), s.author, keys, s.nowS + NAMING_PAGES * NAMING_PAGE * 30, { chain: ownChainOf(s.chain) })
    expect(sortedEntries(viaChain.out)).toEqual(sortedEntries(viaRelay.out))
    expect(sortedEntries(viaChain.named)).toEqual(sortedEntries(viaRelay.named))
  })
})

describe('what checking your own key costs on a 20,000-move chain (owner, 2026-12-06)', () => {
  it('the relay path: 20 pages of 500 and more; the own chain: one page of what is newer than the head', async () => {
    const author = getPublicKey(generateSecretKey())
    const k = key()
    // Named 19,446 moves before the head, as the owner's key was (builderStatus.ts keyStatusOn).
    const chain: NostrEvent[] = [spawnOf(author, T0)]
    for (let i = 1; i < 20_000; i++) chain.push(fake(author, T0 + i * 30, i === 554 ? [['builder', k]] : []))
    const head = chain[chain.length - 1].created_at
    const nowS = head + 60
    // Where it was in use: its oldest layer's survey date, 441 moves after the naming (terrainShare hints).
    const hints = new Map([[k, T0 + (554 + 441) * 30]])
    const mark = (): number => performance.now()

    const before = counter()
    let t = mark()
    const viaRelay = await firstCheck(relay(chain, before), author, [k], nowS, undefined, hints)
    const relayMs = mark() - t

    const firstLoad = counter()
    const first = spawns()
    t = mark()
    const viaChain = await firstCheck(relay(chain, firstLoad), author, [k], nowS, { chain: ownChainOf(chain), firstSpawns: first }, hints)
    const chainMs = mark() - t

    const after = counter()
    const viaChainAgain = await firstCheck(relay(chain, after), author, [k], nowS, { chain: ownChainOf(chain), firstSpawns: first }, hints)

    expect(viaRelay.out.get(k)).toBe('valid')
    expect(viaChain.out.get(k)).toBe('valid')
    expect(viaChainAgain.out.get(k)).toBe('valid')
    expect(viaChain.named.get(`${author}|${k}`)).toBe(viaRelay.named.get(`${author}|${k}`))

    const line = (name: string, c: Count): string => `${name}: ${c.asked.length} questions, ${pagesOf(c).length} pages, ${c.events} events, ${(c.bytes / 1e6).toFixed(1)} MB`
    console.log(['[own-key namings, 20,000-move chain]', line('relay path', before), line('own chain, first load (spawn asked once)', firstLoad), line('own chain, every load after', after), `in-test time: relay path ${relayMs.toFixed(0)} ms, own chain ${chainMs.toFixed(0)} ms`].join('\n  '))

    expect(pagesOf(before).filter((f) => f.limit === NAMING_PAGE).length).toBe(NAMING_PAGES)
    expect(before.events).toBeGreaterThanOrEqual(10_000)
    expect(after.asked).toHaveLength(1)
    expect(firstLoad.asked).toHaveLength(2)
    // What is newer than the head, from the overlap before it: twenty moves 30 s apart, and the spawn on the first load.
    expect(after.events).toBe(Math.floor(CATCH_UP_OVERLAP_S / 30) + 1)
    expect(firstLoad.events).toBe(after.events + 1)
  })
})
