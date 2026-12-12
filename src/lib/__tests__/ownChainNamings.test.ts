/**
 * ownChainNamings.test.ts - the signed-in player's own builder keys judged
 * from their own chain as this device keeps it (lib/terrain/builderStatus.ts
 * KeyStatusMore `ownChain`), against the relay path on the same chain: the
 * same statuses, the same namings kept, the same walk kept. Moves only this
 * device holds never count, a naming from another device past the confirmed
 * move is found, and a relay that fills pages short of the limit cuts nothing.
 * And what it costs: on the owner's 20,000 moves the relay path read 20 pages
 * of 500 and more on every app load (owner's phone, 2026-12-06); the own chain
 * asks for what is newer than its newest confirmed move. Unsigned stand-ins and
 * a relay in memory; no network.
 */

import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import type { Filter } from 'nostr-tools/filter'
import { CATCH_UP_OVERLAP_S, IN_GAME_KEY_CHECKS, KeyChecks, NAMING_INDEX_PER_KEY, NAMING_PAGE, NAMING_PAGES, keyStatusOn, ownChainReader, type AskRelay, type AuthorWalk, type KeyHints, type OwnChain } from '../terrain/builderStatus'
import { eventBytes } from '../slimEvent'
import { isActionRead, thinAction } from '../terrain/namingPage'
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
/** Pages of the author's moves: the questions with a limit and no tag filter (the `#R` ones have no limit; the `#b` one has one, and is no page). */
const pagesOf = (c: Count): Filter[] => c.asked.filter((f) => f.kinds?.[0] === 3333 && f.limit !== undefined && !Object.keys(f).some((k) => k.startsWith('#')))
/** The pages from the newest: limit NAMING_PAGE, no `since` (a catch-up has one). */
const fromNewest = (c: Count): Filter[] => pagesOf(c).filter((f) => f.limit === NAMING_PAGE && f.since === undefined)

/** A relay holding `held`, matching filters as the canonical relay does (terrainBuilderStatus.test.ts), counting; `cap`: the most it hands back for any limit. */
function relay(held: NostrEvent[], c: Count = counter(), cap = Infinity): AskRelay {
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
    const out = events.slice(0, Math.min(f.limit ?? Infinity, cap))
    c.events += out.length
    for (const e of out) c.bytes += eventBytes(e)
    return { events: out, trouble: null }
  }
}

/** `ask` as the in-game viewer's asker hands its pages (lib/terrain/namingPageClient.ts askThinned): an action that names or retires no key as its id and time alone. */
const thinned = (ask: AskRelay, author: string): AskRelay => async (f) => {
  const r = await ask(f)
  return isActionRead(f, author) ? { ...r, events: r.events.map((e) => thinAction(e, author)) } : r
}

/**
 * The chain as the event worker hands it (lib/eventDb/chainRows.ts chainBuilderTags): its tagged actions up to the
 * newest confirmed one (`confirmed` actions from the spawn; all by default), and the spawn's note.
 */
function ownChainOf(chain: NostrEvent[], o: { checked?: (e: NostrEvent) => boolean; confirmed?: number; spawnKnownFirst?: boolean } = {}): OwnChain {
  const upTo = chain.slice(0, o.confirmed ?? chain.length)
  return {
    tagged: upTo.filter((e) => e.tags.some((t) => t[0] === 'builder' || t[0] === 'builder-retire')).map((event) => ({ event, checked: (o.checked ?? yes)(event) })),
    confirmedLength: upTo.length,
    confirmedAt: upTo[upTo.length - 1].created_at,
    spawnId: chain[0].id,
    spawnAt: chain[0].created_at,
    spawnKnownFirst: o.spawnKnownFirst ?? false,
  }
}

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
async function firstCheck(ask: AskRelay, author: string, keys: string[], nowS: number, own?: { chain: OwnChain | null; noteFirstSpawn?: (id: string) => void }, hints?: KeyHints) {
  const named = new Map<string, number>()
  const walks = new Map<string, AuthorWalk>()
  const upToDate = new Set<string>()
  const exhausted = new Set<string>()
  const out = await keyStatusOn(ask, author, keys, yes, named, {
    nearFirstUse: 'after', refresh: true, walks, upToDate, exhausted, nowS, hints,
    ...(own ? { ownChain: async () => own.chain, noteFirstSpawn: own.noteFirstSpawn } : {}),
  })
  return { out, named, walk: walks.get(author), upToDate, exhausted }
}

describe('own keys from the own chain: the same answer as the relay', () => {
  it('on a chain the relay path reads to its start: the same statuses, namings, retirements and walk kept', async () => {
    const s = scenario(3_000)
    const keys = Object.values(s.k)
    const viaRelay = await firstCheck(relay(s.held), s.author, keys, s.nowS)
    const c = counter()
    const noted: string[] = []
    const viaChain = await firstCheck(relay(s.held, c), s.author, keys, s.nowS, { chain: ownChainOf(s.chain), noteFirstSpawn: (id) => noted.push(id) })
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
    // Asked: the two `#R` questions, as on every check; the one `#b` question for the keys they leave (these namings carry
    // no b, so it finds none: cyberspace #142); whether anything is older than the spawn (noted after); then what is newer
    // than the confirmed move, from the overlap before it; never the pages from the newest.
    expect(c.asked.slice(0, 5)).toEqual([
      { kinds: [3333], authors: [s.author], '#R': keys.filter((kk) => HEX.test(kk)) },
      { kinds: [3333], authors: [s.author], '#R': ['all'] },
      { kinds: [3333], authors: [s.author], '#b': keys.filter((kk) => kk !== s.k.retiredR && kk !== s.k.lateRetired), limit: 7 * NAMING_INDEX_PER_KEY },
      { kinds: [3333], authors: [s.author], until: T0, limit: 2 },
      { kinds: [3333], authors: [s.author], limit: NAMING_PAGE, since: s.chain[s.chain.length - 1].created_at - CATCH_UP_OVERLAP_S },
    ])
    expect(noted).toEqual([s.chain[0].id])
    expect(fromNewest(c)).toHaveLength(0)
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

  it('a spawn noted in this visit is not asked about again (KeyChecks), and the note goes to the store', async () => {
    const s = scenario(1_200)
    const noted: Array<[string, string]> = []
    const checks = new KeyChecks({ ...IN_GAME_KEY_CHECKS, verify: yes, nowS: () => s.nowS, ownChain: async () => ownChainOf(s.chain), noteFirstSpawn: (a, id) => { noted.push([a, id]) } })
    await checks.status(relay(s.held), s.author, [s.k.afterAll])
    expect(noted).toEqual([[s.author, s.chain[0].id]])
    // A second identity's checker would ask again; this one's next first check (its walk let go) does not.
    const again = new KeyChecks({ ...IN_GAME_KEY_CHECKS, verify: yes, nowS: () => s.nowS, ownChain: async () => ownChainOf(s.chain, { spawnKnownFirst: true }) })
    const c = counter()
    expect((await again.status(relay(s.held, c), s.author, [s.k.afterAll])).get(s.k.afterAll)).toBe('valid')
    expect(c.asked.some((f) => f.until === T0 && f.limit === 2)).toBe(false)
  })
})

describe('moves the relay does not hold, another device, and short pages (review of #1165)', () => {
  it('a retirement only this device holds (made while LOCAL, never sent) voids nothing here either', async () => {
    const author = getPublicKey(generateSecretKey())
    const phone = key()
    const chain: NostrEvent[] = [spawnOf(author, T0)]
    for (let i = 1; i < 800; i++) chain.push(fake(author, T0 + i * 30, i === 100 ? [['builder', phone]] : []))
    const confirmed = chain.length
    // Then, LOCAL: the phone's key retired, never sent. The relay holds only the confirmed part.
    for (let i = 0; i < 40; i++) chain.push(fake(author, T0 + (800 + i) * 30, i === 10 ? [['builder-retire', phone], ['R', phone]] : []))
    const held = chain.slice(0, confirmed)
    const nowS = T0 + 900 * 30
    const viaRelay = await firstCheck(relay(held), author, [phone], nowS)
    const viaChain = await firstCheck(relay(held), author, [phone], nowS, { chain: ownChainOf(chain, { confirmed }) })
    expect(viaRelay.out.get(phone)).toBe('valid')
    expect(viaChain.out.get(phone)).toBe('valid')
  })

  it('a retirement on the relay that is in no chain kept here (a branch set aside after it was sent, a fork): still voids', async () => {
    const author = getPublicKey(generateSecretKey())
    const k = key()
    const chain: NostrEvent[] = [spawnOf(author, T0)]
    for (let i = 1; i < 800; i++) chain.push(fake(author, T0 + i * 30, i === 100 ? [['builder', k]] : []))
    // On the relay, dated inside the chain's span, from a branch this device set aside after sending it.
    const setAside = fake(author, T0 + 400 * 30 + 1, [['builder-retire', k], ['R', k]])
    const held = [...chain, setAside]
    const nowS = T0 + 900 * 30
    const viaRelay = await firstCheck(relay(held), author, [k], nowS)
    const viaChain = await firstCheck(relay(held), author, [k], nowS, { chain: ownChainOf(chain) })
    expect(viaRelay.out.get(k)).toBe('void')
    expect(viaChain.out.get(k)).toBe('void')
  })

  it('a local head far ahead of the relay (the laptop played LOCAL): the phone\'s naming since the confirmed move is found', async () => {
    const author = getPublicKey(generateSecretKey())
    const newKey = key()
    const chain: NostrEvent[] = [spawnOf(author, T0)]
    for (let i = 1; i < 1_000; i++) chain.push(fake(author, T0 + i * 30))
    const confirmed = chain.length
    const confirmedAt = chain[confirmed - 1].created_at
    // The laptop's LOCAL moves, an hour of them, never sent.
    for (let i = 1; i <= 120; i++) chain.push(fake(author, confirmedAt + i * 30))
    // The phone meanwhile named a key, 20 minutes after the laptop's last confirmed move: before the laptop's local head.
    const held = [...chain.slice(0, confirmed), fake(author, confirmedAt + 20 * 60, [['builder', newKey]]), fake(author, confirmedAt + 21 * 60)]
    const nowS = confirmedAt + 2 * 3600
    const viaRelay = await firstCheck(relay(held), author, [newKey], nowS)
    const c = counter()
    const viaChain = await firstCheck(relay(held, c), author, [newKey], nowS, { chain: ownChainOf(chain, { confirmed }) })
    expect(viaRelay.out.get(newKey)).toBe('valid')
    expect(viaChain.out.get(newKey)).toBe('valid')
    expect(pagesOf(c).find((f) => f.since !== undefined)?.since).toBe(confirmedAt - CATCH_UP_OVERLAP_S)
  })

  it('a relay that fills pages short of the limit cuts nothing from the catch-up', async () => {
    const author = getPublicKey(generateSecretKey())
    const k = key()
    const chain: NostrEvent[] = [spawnOf(author, T0)]
    for (let i = 1; i < 600; i++) chain.push(fake(author, T0 + i * 30))
    const head = chain[chain.length - 1].created_at
    // 700 moves since, from another device; the naming among the oldest of them.
    const newer: NostrEvent[] = []
    for (let i = 1; i <= 700; i++) newer.push(fake(author, head + i * 30, i === 5 ? [['builder', k]] : []))
    const held = [...chain, ...newer]
    const nowS = head + 800 * 30
    const viaRelay = await firstCheck(relay(held, counter(), 300), author, [k], nowS)
    const c = counter()
    const viaChain = await firstCheck(relay(held, c, 300), author, [k], nowS, { chain: ownChainOf(chain) })
    expect(viaRelay.out.get(k)).toBe('valid')
    expect(viaChain.out.get(k)).toBe('valid')
    expect(pagesOf(c).filter((f) => f.since !== undefined).length).toBeGreaterThan(2)
  })

  it('a key the own chain names nowhere is still looked for near first use (a naming that reached the relay late)', async () => {
    const author = getPublicKey(generateSecretKey())
    const late = key()
    const chain: NostrEvent[] = [spawnOf(author, T0)]
    for (let i = 1; i < 2_000; i++) chain.push(fake(author, T0 + i * 30))
    // On the relay, dated inside the chain's span but not in this device's chain (another device, sent late).
    const lateNaming = fake(author, T0 + 1_500 * 30 + 1, [['builder', late]])
    const held = [...chain, lateNaming]
    const nowS = T0 + 2_100 * 30
    const hints = new Map([[late, T0 + 1_510 * 30]])
    const viaChain = await firstCheck(relay(held), author, [late], nowS, { chain: ownChainOf(chain) }, hints)
    expect(viaChain.out.get(late)).toBe('valid')
  })
})

describe('next to the thinned pages (#1164: the in-game asker hands untagged actions as id and time)', () => {
  it('the same statuses, namings and walk kept as the relay path, both through the thinned asker', async () => {
    const s = scenario(3_000)
    const keys = Object.values(s.k)
    const viaRelay = await firstCheck(thinned(relay(s.held), s.author), s.author, keys, s.nowS)
    const c = counter()
    const viaChain = await firstCheck(thinned(relay(s.held, c), s.author), s.author, keys, s.nowS, { chain: ownChainOf(s.chain) })
    expect(sortedEntries(viaChain.out)).toEqual(sortedEntries(viaRelay.out))
    expect(sortedEntries(viaChain.named)).toEqual(sortedEntries(viaRelay.named))
    expect(walkView(viaChain.walk)).toEqual(walkView(viaRelay.walk))
    expect(fromNewest(c)).toHaveLength(0)
  })

  it('an older action handed back thinned (a chain before a respawn) still sends the check to the pages', async () => {
    const s = scenario(1_200)
    const oldK = key()
    // Untagged: the thinned asker hands it back as its id and time alone.
    const held = [fake(s.author, T0 - 900), fake(s.author, T0 - 600, [['builder', oldK]]), ...s.held]
    const keys = [...Object.values(s.k), oldK]
    const noted: string[] = []
    const viaRelay = await firstCheck(thinned(relay(held), s.author), s.author, keys, s.nowS)
    const c = counter()
    const viaChain = await firstCheck(thinned(relay(held, c), s.author), s.author, keys, s.nowS, { chain: ownChainOf(s.chain), noteFirstSpawn: (id) => noted.push(id) })
    expect(sortedEntries(viaChain.out)).toEqual(sortedEntries(viaRelay.out))
    expect(fromNewest(c).length).toBeGreaterThan(1)
    expect(noted).toHaveLength(0)
  })

  it('a naming since the confirmed move, and a local head ahead of the relay, through the thinned asker', async () => {
    const author = getPublicKey(generateSecretKey())
    const newKey = key()
    const chain: NostrEvent[] = [spawnOf(author, T0)]
    for (let i = 1; i < 1_000; i++) chain.push(fake(author, T0 + i * 30))
    const confirmed = chain.length
    const confirmedAt = chain[confirmed - 1].created_at
    for (let i = 1; i <= 120; i++) chain.push(fake(author, confirmedAt + i * 30))
    const held = [...chain.slice(0, confirmed), fake(author, confirmedAt + 20 * 60, [['builder', newKey]]), fake(author, confirmedAt + 21 * 60)]
    const got = await firstCheck(thinned(relay(held), author), author, [newKey], confirmedAt + 2 * 3600, { chain: ownChainOf(chain, { confirmed }) })
    expect(got.out.get(newKey)).toBe('valid')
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
    const held = [fake(s.author, T0 - 600, [['builder', oldK]]), ...s.held]
    const keys = [...Object.values(s.k), oldK]
    const noted: string[] = []
    const viaRelay = await firstCheck(relay(held), s.author, keys, s.nowS)
    const c = counter()
    const viaChain = await firstCheck(relay(held, c), s.author, keys, s.nowS, { chain: ownChainOf(s.chain), noteFirstSpawn: (id) => noted.push(id) })
    expect(sortedEntries(viaChain.out)).toEqual(sortedEntries(viaRelay.out))
    expect(fromNewest(c).length).toBeGreaterThan(1)
    expect(noted).toHaveLength(0)
  })

  it('a tagged action the store never checked, whose signature fails here: the relay path', async () => {
    const s = scenario(1_200)
    const bad = s.chain.find((e) => e.tags.some((t) => t[0] === 'builder' && t[1] === s.k.afterAll))!
    const verify = (e: NostrEvent): boolean => e.id !== bad.id
    const check = async (c: Count, own: boolean): Promise<Map<string, string>> => keyStatusOn(relay(s.held, c), s.author, [s.k.afterAll, s.k.never], verify, new Map(), { nearFirstUse: 'after', refresh: true, walks: new Map(), nowS: s.nowS, ...(own ? { ownChain: async () => ownChainOf(s.chain, { checked: (e) => e.id !== bad.id }) } : {}) })
    const a = counter()
    const b = counter()
    const viaRelay = await check(a, false)
    const viaChain = await check(b, true)
    expect(sortedEntries(viaChain)).toEqual(sortedEntries(viaRelay))
    expect(b.asked).toEqual(a.asked)
    expect(fromNewest(b).length).toBeGreaterThan(1)
  })

  it('more since the confirmed move than the pages hold: read afresh from the relay, as the relay path reads it', async () => {
    const s = scenario(1_200, NAMING_PAGES * NAMING_PAGE + 10)
    const keys = Object.values(s.k)
    const viaRelay = await firstCheck(relay(s.held), s.author, keys, s.nowS + NAMING_PAGES * NAMING_PAGE * 30)
    const viaChain = await firstCheck(relay(s.held), s.author, keys, s.nowS + NAMING_PAGES * NAMING_PAGE * 30, { chain: ownChainOf(s.chain) })
    expect(sortedEntries(viaChain.out)).toEqual(sortedEntries(viaRelay.out))
    expect(sortedEntries(viaChain.named)).toEqual(sortedEntries(viaRelay.named))
  })
})

describe('the identity gate and the soft deadline (store/terrainShareLive.ts ownChainReader)', () => {
  const me = 'a'.repeat(64)
  const other = 'b'.repeat(64)
  const chainFor = (pubkey: string): OwnChain => ({ tagged: [], confirmedLength: 1, confirmedAt: T0, spawnId: pubkey, spawnAt: T0, spawnKnownFirst: true })

  it('scans only for the signed-in player; anyone else is read from the relay without a scan', async () => {
    const scanned: string[] = []
    const r = ownChainReader({ me: () => me, scan: async (pk) => { scanned.push(pk); return chainFor(pk) }, softMs: 1_000 })
    expect(await r.read(other)).toBeNull()
    expect(scanned).toEqual([])
    expect((await r.read(me))?.spawnId).toBe(me)
    // Switched identity: the old one's chain is never handed out for anyone.
    let who = me
    const r2 = ownChainReader({ me: () => who, scan: async (pk) => chainFor(pk), softMs: 1_000 })
    who = other
    expect(await r2.read(me)).toBeNull()
    expect((await r2.read(other))?.spawnId).toBe(other)
  })

  it('a scan that does not answer in time leaves the check to the relay, and holds it no longer', async () => {
    const r = ownChainReader({ me: () => me, scan: () => new Promise<OwnChain | null>(() => {}), softMs: 20 })
    const t = Date.now()
    expect(await r.read(me)).toBeNull()
    expect(Date.now() - t).toBeLessThan(1_000)
  })

  it('warm starts one scan, which the check then takes', async () => {
    let scans = 0
    const r = ownChainReader({ me: () => me, scan: async (pk) => { scans++; return chainFor(pk) }, softMs: 1_000 })
    r.warm()
    r.warm()
    expect((await r.read(me))?.spawnId).toBe(me)
    expect(scans).toBe(1)
  })

  it('the live wiring asks for the signed-in identity, and the scan in the worker for the canonical relay', () => {
    const src = path.resolve(__dirname, '..', '..')
    const live = fs.readFileSync(path.join(src, 'store/terrainShareLive.ts'), 'utf8')
    expect(live).toMatch(/me: \(\) => useCyberspace\.getState\(\)\.identity\.pubkey/)
    expect(live).toMatch(/callEventDb\('chainBuilderTags', \[pubkey, CANONICAL_URL\]/)
    expect(live).toMatch(/ownChain: ownChain\.read/)
    // On the main thread the scan answers null at once, never reading the rows there.
    const ops = fs.readFileSync(path.join(src, 'lib/eventDb/ops.ts'), 'utf8')
    expect(ops).toMatch(/chainBuilderTags: \(pubkey: string, canonical: string\) => \(inWorker\(\) \?/)
  })
})

describe('what checking your own key costs on a 20,000-move chain (owner, 2026-12-06)', () => {
  it('the relay path: 20 pages of 500 and more; the own chain: what is newer than its newest confirmed move', async () => {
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
    t = mark()
    const viaChain = await firstCheck(relay(chain, firstLoad), author, [k], nowS, { chain: ownChainOf(chain) }, hints)
    const chainMs = mark() - t

    const after = counter()
    const viaChainAgain = await firstCheck(relay(chain, after), author, [k], nowS, { chain: ownChainOf(chain, { spawnKnownFirst: true }) }, hints)

    expect(viaRelay.out.get(k)).toBe('valid')
    expect(viaChain.out.get(k)).toBe('valid')
    expect(viaChainAgain.out.get(k)).toBe('valid')
    expect(viaChain.named.get(`${author}|${k}`)).toBe(viaRelay.named.get(`${author}|${k}`))

    const line = (name: string, c: Count): string => `${name}: ${c.asked.length} questions, ${pagesOf(c).length} pages, ${c.events} events, ${(c.bytes / 1e6).toFixed(2)} MB`
    console.log(['[own-key namings, 20,000-move chain]', line('relay path', before), line('own chain, first load (spawn asked once)', firstLoad), line('own chain, every load after', after), `in-test time: relay path ${relayMs.toFixed(0)} ms, own chain ${chainMs.toFixed(0)} ms`].join('\n  '))

    expect(fromNewest(before)).toHaveLength(NAMING_PAGES)
    expect(before.events).toBeGreaterThanOrEqual(10_000)
    // The two `#R` questions (a few events at most); the one `#b` question (this naming carries no b, cyberspace #142); the
    // catch-up: one page of what is newer, and one that brings nothing new (a page short of the limit is not taken as the end).
    expect(after.asked).toHaveLength(5)
    expect(pagesOf(after)).toHaveLength(2)
    expect(firstLoad.asked).toHaveLength(6)
    // Twenty moves 30 s apart in the overlap, the oldest of them again on the closing page, and the spawn on the first load.
    expect(after.events).toBe(Math.floor(CATCH_UP_OVERLAP_S / 30) + 2)
    expect(firstLoad.events).toBe(after.events + 1)
  })
})
