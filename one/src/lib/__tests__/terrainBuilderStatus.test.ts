/**
 * terrainBuilderStatus.test.ts - a builder key's status asked of a relay
 * that matches tag filters the way the canonical relay does (lib/terrain/
 * builderStatus.ts): a 64-hex tag value is kept as 32 bytes and a short word
 * as text, so one filter mixing the two is refused when a key comes first,
 * and misses the keys when `all` does. Throwaway keys only; no network.
 */

import { describe, expect, it } from 'vitest'
import { finalizeEvent, generateSecretKey, getPublicKey, verifyEvent } from 'nostr-tools/pure'
import type { Filter } from 'nostr-tools/filter'
import { NAMING_INDEX_PER_KEY, NEWEST_PAGES, NEAR_PAGES_MAX as NEAR_MAX, type NamingMemory, type RememberedNaming, DEEP_UNKNOWN_MS, RELOOK_KEYS, RELOOK_S, type AuthorWalk, HINT_PAGE, IN_GAME_KEY_CHECKS, KeyChecks, NAMING_PAGE, NAMING_PAGES, NEAR_FAR_PAGES, NEAR_KEYS_MAX, NEAR_PAGES_MAX, WALK_TAGGED_MAX, FUTURE_ALLOWANCE_S, keyStatusOn, type AskRelay } from '../terrain/builderStatus'
import type { NostrEvent } from '../events'

const HEX = /^[0-9a-f]{64}$/

/** A relay holding `held`, matching tag filters as the canonical relay does. */
function canonicalLike(held: NostrEvent[], asked: Filter[] = []): AskRelay {
  return async (f) => {
    asked.push(f)
    for (const [k, v] of Object.entries(f)) {
      if (!/^#[a-zA-Z]$/.test(k)) continue
      const vs = v as string[]
      if (vs.length > 1 && HEX.test(vs[0]) && vs.some((x) => !HEX.test(x))) return { events: [], trouble: 'closed: error: could not query events' }
    }
    const events = held.filter((e) => {
      if (f.ids && !f.ids.includes(e.id)) return false
      if (f.kinds && !f.kinds.includes(e.kind)) return false
      if (f.authors && !f.authors.includes(e.pubkey)) return false
      if (f.until !== undefined && e.created_at > f.until) return false
      if (f.since !== undefined && e.created_at < f.since) return false
      for (const [k, v] of Object.entries(f)) {
        if (!/^#[a-zA-Z]$/.test(k)) continue
        const vs = v as string[]
        // Text first: the 64-hex values are read as text too, and match nothing kept as bytes.
        const want = HEX.test(vs[0]) ? vs : vs.filter((x) => !HEX.test(x))
        if (!e.tags.some((t) => t[0] === k[1] && want.includes(t[1]))) return false
      }
      return true
    }).sort((a, b) => b.created_at - a.created_at)
    return { events: f.limit ? events.slice(0, f.limit) : events, trouble: null }
  }
}

const verify = (e: NostrEvent): boolean => verifyEvent(e as never)

function move(sk: Uint8Array, at: number, tags: string[][]): NostrEvent {
  return finalizeEvent({ kind: 3333, created_at: at, tags: [['A', 'hop'], ...tags], content: '' }, sk) as unknown as NostrEvent
}

describe('builder key status against the canonical relay', () => {
  it('a named key is valid, and no filter mixes a key with `all` (the relay refused that, so every key stayed unknown)', async () => {
    const sk = generateSecretKey()
    const author = getPublicKey(sk)
    const k = getPublicKey(generateSecretKey())
    const held = [move(sk, 1_790_000_000, [['builder', k]]), move(sk, 1_790_000_010, [])]
    const asked: Filter[] = []
    const got = await keyStatusOn(canonicalLike(held, asked), author, [k], verify)
    expect(got.get(k)).toBe('valid')
    for (const f of asked) {
      const r = (f as Record<string, unknown>)['#R'] as string[] | undefined
      if (r) expect(r.every((x) => HEX.test(x)) || r.every((x) => !HEX.test(x))).toBe(true)
    }
    // The one filter §4.3 writes is what the relay refused.
    const once = await canonicalLike(held)({ kinds: [3333], authors: [author], '#R': [k, 'all'] })
    expect(once.trouble).not.toBeNull()
  })

  it('a key retired by name is void, and so is one named before a later `all`', async () => {
    const sk = generateSecretKey()
    const author = getPublicKey(sk)
    const k1 = getPublicKey(generateSecretKey())
    const k2 = getPublicKey(generateSecretKey())
    const held = [
      move(sk, 1_790_000_000, [['builder', k1]]),
      move(sk, 1_790_000_005, [['builder', k2]]),
      move(sk, 1_790_000_010, [['builder-retire', k1], ['R', k1]]),
    ]
    let got = await keyStatusOn(canonicalLike(held), author, [k1, k2], verify)
    expect(got.get(k1)).toBe('void')
    expect(got.get(k2)).toBe('valid')
    held.push(move(sk, 1_790_000_020, [['builder-retire', 'all'], ['R', 'all']]))
    got = await keyStatusOn(canonicalLike(held), author, [k2], verify)
    expect(got.get(k2)).toBe('void')
  })

  it('a naming found once is kept: the next check asks only for retirements, and a later `all` still voids the key', async () => {
    const sk = generateSecretKey()
    const author = getPublicKey(sk)
    const k = getPublicKey(generateSecretKey())
    const held = [move(sk, 1_790_000_000, [['builder', k]]), move(sk, 1_790_000_010, [])]
    const named = new Map<string, number>()
    expect((await keyStatusOn(canonicalLike(held), author, [k], verify, named)).get(k)).toBe('valid')
    expect(named.get(`${author}|${k}`)).toBe(1_790_000_000)
    const asked: Filter[] = []
    expect((await keyStatusOn(canonicalLike(held, asked), author, [k], verify, named)).get(k)).toBe('valid')
    expect(asked.every((f) => (f as Record<string, unknown>)['#R'] !== undefined)).toBe(true)
    held.push(move(sk, 1_790_000_020, [['builder-retire', 'all'], ['R', 'all']]))
    expect((await keyStatusOn(canonicalLike(held), author, [k], verify, named)).get(k)).toBe('void')
  })

  it('a relay that cannot answer leaves the key unknown', async () => {
    const k = getPublicKey(generateSecretKey())
    const got = await keyStatusOn(async () => ({ events: [], trouble: 'unreachable' }), getPublicKey(generateSecretKey()), [k], verify)
    expect(got.get(k)).toBeUndefined()
  })
})

describe('a key named further back than the pages read (the owner, 2026-12-02)', () => {
  /** Unsigned stand-ins (verify passes them): ten thousand signatures would take the suite minutes. */
  let n = 0
  const fake = (author: string, at: number, tags: string[][] = []): NostrEvent => ({ id: (++n).toString(16).padStart(64, '0'), pubkey: author, kind: 3333, created_at: at, tags: [['A', 'hop'], ...tags], content: '', sig: '' }) as unknown as NostrEvent
  const yes = (): boolean => true

  /** An author who named `k` at T0, then moved 10,500 times. */
  function longHistory(k: string, extra: NostrEvent[] = []): { author: string; held: NostrEvent[] } {
    const author = getPublicKey(generateSecretKey())
    const T0 = 1_795_588_663
    const held = [fake(author, T0 - 5), fake(author, T0, [['builder', k]])]
    for (let i = 1; i <= 10_500; i++) held.push(fake(author, T0 + i * 30))
    return { author, held: [...held, ...extra] }
  }

  it('without a hint: unknown, and said to be past the pages (so it is not read again at once)', async () => {
    const k = getPublicKey(generateSecretKey())
    const { author, held } = longHistory(k)
    const exhausted = new Set<string>()
    const got = await keyStatusOn(canonicalLike(held), author, [k], yes, undefined, { exhausted })
    // Not known (a caller reads a key it is not told about as unknown).
    expect(got.get(k)).toBeUndefined()
    expect([...exhausted]).toEqual([k])
  })

  it('with a hint near where it was in use: valid, in a page or two', async () => {
    const k = getPublicKey(generateSecretKey())
    const { author, held } = longHistory(k)
    const asked: Filter[] = []
    const named = new Map<string, number>()
    const exhausted = new Set<string>()
    const got = await keyStatusOn(canonicalLike(held, asked), author, [k], yes, named, { hints: new Map([[k, 1_795_588_663 + 441 * 30]]), exhausted, nearFirstUse: 'before' })
    expect(got.get(k)).toBe('valid')
    expect(exhausted.size).toBe(0)
    expect(named.get(`${author}|${k}`)).toBe(1_795_588_663)
    // Two #R filters, one #b (a naming without b: it finds nothing, cyberspace #142), the key's own layers, and a page or
    // two from the hint; never the pages from the newest.
    expect(asked.filter((f) => f.limit === 500)).toHaveLength(0)
    expect(asked.filter((f) => (f as Record<string, unknown>)['#b'])).toHaveLength(1)
    expect(asked.length).toBeLessThanOrEqual(2 + 1 + 1 + 2)
  })

  it('with no hint from the caller: from the key\'s oldest layer on the relay (found by the key\'s own pubkey)', async () => {
    const k = getPublicKey(generateSecretKey())
    // Its layers: the oldest version left on the relay 441 moves after the naming, the rest far later.
    const layer = (at: number): NostrEvent => ({ id: (++n).toString(16).padStart(64, '0'), pubkey: k, kind: 33339, created_at: at, tags: [], content: '', sig: '' }) as unknown as NostrEvent
    const { author, held } = longHistory(k, [layer(1_795_588_663 + 441 * 30), layer(1_795_588_663 + 10_000 * 30)])
    const asked: Filter[] = []
    const got = await keyStatusOn(canonicalLike(held, asked), author, [k], yes, undefined, { nearFirstUse: 'before' })
    expect(got.get(k)).toBe('valid')
    expect(asked.filter((f) => f.limit === 500)).toHaveLength(0)
    expect(asked.some((f) => f.kinds?.[0] === 33339 && f.authors?.[0] === k)).toBe(true)
  })

  it('a hint that finds only a naming older than an `all` retirement decides nothing: the pages from the newest do', async () => {
    const k = getPublicKey(generateSecretKey())
    const { author, held } = longHistory(k)
    // Retired everything after the naming, and never named k again.
    held.push(fake(author, 1_795_588_663 + 100 * 30 + 1, [['builder-retire', 'all'], ['R', 'all']]))
    const exhausted = new Set<string>()
    const got = await keyStatusOn(canonicalLike(held), author, [k], yes, undefined, { hints: new Map([[k, 1_795_588_700]]), exhausted, nearFirstUse: 'before' })
    // Not valid on the hint; the history runs past the pages, so not known (never 'valid'), and read to the end of them.
    expect(got.get(k)).toBeUndefined()
    expect([...exhausted]).toEqual([k])
  })

  it('a retired key stays void whatever the hint', async () => {
    const k = getPublicKey(generateSecretKey())
    const { author, held } = longHistory(k)
    held.push(fake(author, 1_796_000_000, [['builder-retire', k], ['R', k]]))
    const got = await keyStatusOn(canonicalLike(held), author, [k], yes, undefined, { hints: new Map([[k, 1_795_588_700]]), nearFirstUse: 'before' })
    expect(got.get(k)).toBe('void')
  })

  it('unasked (the in-game viewer): no look near first use, so a retirement written without its R tag is still found in the pages', async () => {
    const k = getPublicKey(generateSecretKey())
    const T0 = 1_795_588_663
    const author = getPublicKey(generateSecretKey())
    // Named, then retired an hour later by a client that left out the R tag (against §4.3), all within the pages from the newest.
    const held = [fake(author, T0, [['builder', k]]), fake(author, T0 + 3600, [['builder-retire', k]])]
    for (let i = 1; i <= 300; i++) held.push(fake(author, T0 + i * 30 + 1))
    const layer = { id: (++n).toString(16).padStart(64, '0'), pubkey: k, kind: 33339, created_at: T0 + 30, tags: [], content: '', sig: '' } as unknown as NostrEvent
    const asked: Filter[] = []
    expect((await keyStatusOn(canonicalLike([...held, layer], asked), author, [k], yes, undefined, { hints: new Map([[k, T0 + 30]]) })).get(k)).toBe('void')
    expect(asked.some((f) => f.kinds?.[0] === 33339)).toBe(false)
    // Asked (TV): the naming near first use is taken on the R index alone, and this retirement is not seen. TV's trade (builderStatus.ts).
    expect((await keyStatusOn(canonicalLike([...held, layer]), author, [k], yes, undefined, { hints: new Map([[k, T0 + 30]]), nearFirstUse: 'before' })).get(k)).toBe('valid')
  })
})

describe('the in-game viewer: the pages from the newest, then near first use (2026-12-02)', () => {
  let n = 1_000_000
  const fake = (author: string, at: number, tags: string[][] = []): NostrEvent => ({ id: (++n).toString(16).padStart(64, '0'), pubkey: author, kind: 3333, created_at: at, tags: [['A', 'hop'], ...tags], content: '', sig: '' }) as unknown as NostrEvent
  const layer = (k: string, at: number): NostrEvent => ({ id: (++n).toString(16).padStart(64, '0'), pubkey: k, kind: 33339, created_at: at, tags: [], content: '', sig: '' }) as unknown as NostrEvent
  const yes = (): boolean => true
  const T0 = 1_795_588_663
  const at = (i: number): number => T0 + i * 30

  /** An author who named `k` at T0, then moved 10,500 times (the pages from the newest reach 10,000); the key's oldest layer 441 moves after the naming. */
  function longHistory(k: string): { author: string; held: NostrEvent[] } {
    const author = getPublicKey(generateSecretKey())
    const held = [fake(author, T0 - 5), fake(author, T0, [['builder', k]]), layer(k, at(441)), layer(k, at(10_000))]
    for (let i = 1; i <= 10_500; i++) held.push(fake(author, at(i)))
    return { author, held }
  }

  it('the limit: as it was in the game (pages only), the naming past 10,000 moves leaves the key unknown, so none of its builds count', async () => {
    const k = getPublicKey(generateSecretKey())
    const { author, held } = longHistory(k)
    const exhausted = new Set<string>()
    const got = await keyStatusOn(canonicalLike(held), author, [k], yes, undefined, { exhausted })
    expect(got.get(k)).toBeUndefined()
    expect([...exhausted]).toEqual([k])
  })

  it('valid: every page from the newest is still read, then the naming is found near the key\'s oldest layer', async () => {
    const k = getPublicKey(generateSecretKey())
    const { author, held } = longHistory(k)
    const asked: Filter[] = []
    const named = new Map<string, number>()
    const exhausted = new Set<string>()
    const got = await keyStatusOn(canonicalLike(held, asked), author, [k], yes, named, { exhausted, nearFirstUse: 'after' })
    expect(got.get(k)).toBe('valid')
    expect(exhausted.size).toBe(0)
    expect(named.get(`${author}|${k}`)).toBe(T0)
    expect(asked.filter((f) => f.limit === NAMING_PAGE)).toHaveLength(NAMING_PAGES)
    // Back from its newest layer first (NEWEST_PAGES, where a key named again lately is found), then a page or two from its oldest.
    expect(asked.filter((f) => f.limit === HINT_PAGE).length).toBeLessThanOrEqual(NEWEST_PAGES + 2)
  })

  it('a short history: decided by the pages, nothing near first use is asked', async () => {
    const k = getPublicKey(generateSecretKey())
    const author = getPublicKey(generateSecretKey())
    const held = [fake(author, T0, [['builder', k]]), layer(k, at(2))]
    for (let i = 1; i <= 300; i++) held.push(fake(author, at(i)))
    const asked: Filter[] = []
    expect((await keyStatusOn(canonicalLike(held, asked), author, [k], yes, undefined, { nearFirstUse: 'after' })).get(k)).toBe('valid')
    expect(asked.some((f) => f.kinds?.[0] === 33339 || f.limit === HINT_PAGE)).toBe(false)
  })

  it('void: a retirement by name without its R tag, among the newest pages, still counts', async () => {
    const k = getPublicKey(generateSecretKey())
    const { author, held } = longHistory(k)
    held.push(fake(author, at(10_400) + 1, [['builder-retire', k]]))
    const asked: Filter[] = []
    expect((await keyStatusOn(canonicalLike(held, asked), author, [k], yes, undefined, { nearFirstUse: 'after' })).get(k)).toBe('void')
    // Decided in the pages: nothing near first use is asked.
    expect(asked.some((f) => f.kinds?.[0] === 33339 || f.limit === HINT_PAGE)).toBe(false)
    // TV takes the naming on the R index alone and misses it (its trade, builderStatus.ts).
    expect((await keyStatusOn(canonicalLike(held), author, [k], yes, undefined, { nearFirstUse: 'before' })).get(k)).toBe('valid')
  })

  it('void: an `all` without its R tag among the newest pages, after the naming (a later naming would be in the pages too)', async () => {
    const k = getPublicKey(generateSecretKey())
    const { author, held } = longHistory(k)
    held.push(fake(author, at(10_400) + 1, [['builder-retire', 'all']]))
    const exhausted = new Set<string>()
    expect((await keyStatusOn(canonicalLike(held), author, [k], yes, undefined, { exhausted, nearFirstUse: 'after' })).get(k)).toBe('void')
    expect(exhausted.size).toBe(0)
  })

  it('unknown: an `all` older than the pages but after the naming found (a later naming may lie between the two reads)', async () => {
    const k = getPublicKey(generateSecretKey())
    const { author, held } = longHistory(k)
    held.push(fake(author, at(100) + 1, [['builder-retire', 'all'], ['R', 'all']]))
    // 3,000 moves before the naming: older actions cannot make the key valid, so they are not read.
    for (let i = 1; i <= 3_000; i++) held.push(fake(author, T0 - 10 - i * 30))
    const asked: Filter[] = []
    const exhausted = new Set<string>()
    expect((await keyStatusOn(canonicalLike(held, asked), author, [k], yes, undefined, { exhausted, nearFirstUse: 'after' })).get(k)).toBeUndefined()
    expect([...exhausted]).toEqual([k])
    // The naming lies in the second page back from the oldest layer: no page after it is read (beside the newest layer's).
    expect(asked.filter((f) => f.limit === HINT_PAGE).length).toBeLessThanOrEqual(NEWEST_PAGES + 2)
  })

  it('void: a retirement by name without its R tag next to the naming, found near first use', async () => {
    const k = getPublicKey(generateSecretKey())
    const { author, held } = longHistory(k)
    held.push(fake(author, at(50) + 1, [['builder-retire', k]]))
    expect((await keyStatusOn(canonicalLike(held), author, [k], yes, undefined, { nearFirstUse: 'after' })).get(k)).toBe('void')
  })

  it('valid: the key\'s oldest layer 2,650 moves after its naming, as the owner\'s key with 82 layers on 2026-12-02 (its chunks rebuilt since)', async () => {
    const k = getPublicKey(generateSecretKey())
    const author = getPublicKey(generateSecretKey())
    const held = [fake(author, T0 - 5), fake(author, T0, [['builder', k]]), layer(k, at(2_650)), layer(k, at(9_000))]
    for (let i = 1; i <= 10_500; i++) held.push(fake(author, at(i)))
    const asked: Filter[] = []
    const exhausted = new Set<string>()
    // A chunk's own hint (its survey date) thousands of moves after the naming too: the oldest layer is the earliest point.
    const got = await keyStatusOn(canonicalLike(held, asked), author, [k], yes, undefined, { hints: new Map([[k, at(7_000)]]), exhausted, nearFirstUse: 'after' })
    expect(got.get(k)).toBe('valid')
    expect(exhausted.size).toBe(0)
    // Read back from the oldest layer, more than the four pages a hint gets, never more than NEAR_FAR_PAGES.
    const near = asked.filter((f) => f.limit === HINT_PAGE)
    expect(near.length).toBeGreaterThan(4)
    expect(near.length).toBeLessThanOrEqual(NEAR_FAR_PAGES)
    // TV reads only four pages from each point and stays unknown here (it gets the survey dates of every layer it shows).
    expect((await keyStatusOn(canonicalLike(held), author, [k], yes, undefined, { hints: new Map([[k, at(7_000)]]), nearFirstUse: 'before' })).get(k)).toBeUndefined()
  })

  it(`near first use reads ${NEAR_PAGES_MAX} pages a check at most, across every key of the author (layers under throwaway keys never named)`, async () => {
    const keys = Array.from({ length: NEAR_KEYS_MAX }, () => getPublicKey(generateSecretKey()))
    const author = getPublicKey(generateSecretKey())
    const held: NostrEvent[] = []
    for (let i = 1; i <= 16_000; i++) held.push(fake(author, at(i)))
    for (const [j, k] of keys.entries()) held.push(layer(k, at(15_000 - j * 1_500)))
    const asked: Filter[] = []
    const exhausted = new Set<string>()
    const got = await keyStatusOn(canonicalLike(held, asked), author, keys, yes, undefined, { exhausted, nearFirstUse: 'after' })
    expect(keys.every((k) => got.get(k) === undefined)).toBe(true)
    expect(asked.filter((f) => f.limit === HINT_PAGE)).toHaveLength(NEAR_PAGES_MAX)
    // Only the two keys read to their end are benched; the six the budget left out are free to be asked again.
    expect([...exhausted].sort()).toEqual(keys.slice(0, 2).sort())
  })

  it('a key whose read starts inside another key\'s is read on past it, not stopped at the first page read already', async () => {
    const author = getPublicKey(generateSecretKey())
    const a = getPublicKey(generateSecretKey())
    const b = getPublicKey(generateSecretKey())
    const held: NostrEvent[] = []
    for (let i = 1; i <= 16_000; i++) held.push(fake(author, at(i), i === 3_500 ? [['builder', b]] : []))
    // a never named, its read covers moves 9,000 back to 4,000; b's starts inside that and its naming lies below it.
    held.push(layer(a, at(9_000)), layer(b, at(8_000)))
    const exhausted = new Set<string>()
    const got = await keyStatusOn(canonicalLike(held), author, [a, b], yes, undefined, { exhausted, nearFirstUse: 'after' })
    expect(got.get(b)).toBe('valid')
    expect([...exhausted]).toEqual([a])
  })

  it('throwaway keys that eat the budget never bench the real key: it is free, and found on the next check', async () => {
    const author = getPublicKey(generateSecretKey())
    const real = getPublicKey(generateSecretKey())
    const junk = [getPublicKey(generateSecretKey()), getPublicKey(generateSecretKey())]
    const held: NostrEvent[] = [fake(author, T0, [['builder', real]]), layer(real, at(2_650))]
    for (let i = 1; i <= 16_000; i++) held.push(fake(author, at(i)))
    // Two layers claiming the author under keys never named, dated apart, listed before the real key.
    held.push(layer(junk[0], at(15_000)), layer(junk[1], at(9_000)))
    const keys = [...junk, real]
    const exhausted = new Set<string>()
    const got = await keyStatusOn(canonicalLike(held), author, keys, yes, undefined, { exhausted, nearFirstUse: 'after' })
    expect(got.get(real)).toBeUndefined()
    expect(exhausted.has(real)).toBe(false)
    expect([...exhausted].sort()).toEqual([...junk].sort())
    // Through KeyChecks: the throwaways are benched, so the next check spends the budget on the real key.
    let now = 1_000_000
    const checks = new KeyChecks({ ...IN_GAME_KEY_CHECKS, verify: yes, now: () => now })
    expect((await checks.status(canonicalLike(held), author, keys)).get(real)).toBeUndefined()
    now += 30_000
    const again = await checks.status(canonicalLike(held), author, keys)
    expect(again.get(real)).toBe('valid')
    expect(junk.map((k) => again.get(k))).toEqual(['unknown', 'unknown'])
  })

  it(`at most ${NEAR_KEYS_MAX} keys a check are looked for near first use; the rest stay unknown`, async () => {
    const keys = Array.from({ length: NEAR_KEYS_MAX + 3 }, () => getPublicKey(generateSecretKey()))
    const { author, held } = longHistory(keys[0])
    for (const k of keys.slice(1)) held.push(fake(author, T0 + 1, [['builder', k]]), layer(k, at(441)))
    const asked: Filter[] = []
    const exhausted = new Set<string>()
    const got = await keyStatusOn(canonicalLike(held, asked), author, keys, yes, undefined, { exhausted, nearFirstUse: 'after' })
    // Their namings lie together: the first key's read decides the other seven, whose oldest layers are then never asked.
    expect(asked.filter((f) => f.kinds?.[0] === 33339).length).toBeLessThanOrEqual(NEAR_KEYS_MAX)
    expect(keys.filter((k) => got.get(k) === 'valid')).toHaveLength(NEAR_KEYS_MAX)
    // The three left out were never looked for: not benched, so the next check looks for them.
    expect(exhausted.size).toBe(0)
    const rest = keys.filter((k) => got.get(k) !== 'valid')
    expect(rest).toHaveLength(3)
    const next = await keyStatusOn(canonicalLike(held), author, rest, yes, undefined, { nearFirstUse: 'after' })
    expect(rest.every((k) => next.get(k) === 'valid')).toBe(true)
  })

  it('the keys a check had no room for near first use are told back as skipped (never the ones read to their end), through KeyChecks too', async () => {
    const author = getPublicKey(generateSecretKey())
    const keys = Array.from({ length: NEAR_KEYS_MAX + 2 }, () => getPublicKey(generateSecretKey()))
    const held: NostrEvent[] = []
    for (let i = 1; i <= 16_000; i++) held.push(fake(author, at(i)))
    // Never named, each read to its end costs NEAR_FAR_PAGES: two fill the budget; NEAR_KEYS_MAX leaves out the last two.
    for (const [j, k] of keys.entries()) held.push(layer(k, at(15_000 - j * 1_000)))
    const exhausted = new Set<string>()
    const skipped = new Set<string>()
    await keyStatusOn(canonicalLike(held), author, keys, yes, undefined, { exhausted, skipped, nearFirstUse: 'after' })
    expect([...exhausted].sort()).toEqual(keys.slice(0, 2).sort())
    expect([...skipped].sort()).toEqual(keys.slice(2).sort())
    // TV looks for every key with no budget: nothing is ever skipped.
    const tvSkipped = new Set<string>()
    await keyStatusOn(canonicalLike(held), author, keys.slice(0, 3), yes, undefined, { skipped: tvSkipped, nearFirstUse: 'before' })
    expect(tvSkipped.size).toBe(0)
    // KeyChecks hands it back; a key benched as past every page is not skipped.
    const checks = new KeyChecks({ ...IN_GAME_KEY_CHECKS, verify: yes })
    const viaChecks = new Set<string>()
    await checks.status(canonicalLike(held), author, keys, undefined, viaChecks)
    expect([...viaChecks].sort()).toEqual(keys.slice(2).sort())
  })

  it('hints given as a function are worked out only when a check looks near first use, and only for the keys it looks for there', async () => {
    const calls: string[][] = []
    const hintsOf = (t: number) => async (ks: string[]) => { calls.push([...ks]); return new Map(ks.map((k) => [k, t])) }
    // A short history: the pages from the newest decide; no hint is worked out.
    const short = getPublicKey(generateSecretKey())
    const author = getPublicKey(generateSecretKey())
    const shortHeld = [fake(author, T0, [['builder', short]]), layer(short, at(2))]
    for (let i = 1; i <= 300; i++) shortHeld.push(fake(author, at(i)))
    expect((await keyStatusOn(canonicalLike(shortHeld), author, [short], yes, undefined, { hints: hintsOf(at(2)), nearFirstUse: 'after' })).get(short)).toBe('valid')
    expect(calls).toHaveLength(0)
    // A naming found before (its status expired upstream, the naming kept): valid on the retirements alone; no hint worked out.
    const k = getPublicKey(generateSecretKey())
    const long = longHistory(k)
    const named = new Map<string, number>([[`${long.author}|${k}`, T0]])
    expect((await keyStatusOn(canonicalLike(long.held), long.author, [k], yes, named, { hints: hintsOf(at(441)), nearFirstUse: 'after' })).get(k)).toBe('valid')
    expect(calls).toHaveLength(0)
    // Past the pages: worked out once, for that key alone, not for one the pages decided.
    const recent = getPublicKey(generateSecretKey())
    long.held.push(fake(long.author, at(10_400), [['builder', recent]]))
    const got = await keyStatusOn(canonicalLike(long.held), long.author, [recent, k], yes, new Map(), { hints: hintsOf(at(441)), nearFirstUse: 'after' })
    expect(got.get(k)).toBe('valid')
    expect(got.get(recent)).toBe('valid')
    expect(calls).toEqual([[k]])
    // One that cannot be worked out is no hint: the key's oldest layer still finds the naming.
    const failing = async (): Promise<Map<string, number>> => { throw new Error('does not open') }
    expect((await keyStatusOn(canonicalLike(long.held), long.author, [k], yes, new Map(), { hints: failing, nearFirstUse: 'after' })).get(k)).toBe('valid')
  })

  it('a key the budget never reaches costs nothing: neither its oldest layer nor its hint (which may open a big layer) is asked', async () => {
    const author = getPublicKey(generateSecretKey())
    const keys = Array.from({ length: NEAR_KEYS_MAX }, () => getPublicKey(generateSecretKey()))
    const held: NostrEvent[] = []
    for (let i = 1; i <= 16_000; i++) held.push(fake(author, at(i)))
    for (const [j, k] of keys.entries()) held.push(layer(k, at(15_000 - j * 1_000)))
    const hinted: string[][] = []
    const asked: Filter[] = []
    const skipped = new Set<string>()
    await keyStatusOn(canonicalLike(held, asked), author, keys, yes, undefined, {
      skipped, nearFirstUse: 'after',
      // Each key's hint its layer's date (as a layer that opens gives): one point to read from, NEAR_FAR_PAGES.
      hints: async (ks) => { hinted.push([...ks]); return new Map(ks.map((k) => [k, at(15_000 - keys.indexOf(k) * 1_000)])) },
    })
    // Two keys fill the budget: only theirs are worked out. Past it each key costs one question for its layers, to see
    // whether it has a newest layer to read (its own budget); none here has, so nothing more is read for them.
    expect(hinted).toEqual([[keys[0]], [keys[1]]])
    expect(asked.filter((f) => f.kinds?.[0] === 33339)).toHaveLength(NEAR_KEYS_MAX)
    expect(asked.filter((f) => f.limit === HINT_PAGE)).toHaveLength(NEAR_MAX)
    expect([...skipped].sort()).toEqual(keys.slice(2).sort())
  })

  it(`TV looks near first use for every key, past ${NEAR_KEYS_MAX} (as #1054 did)`, async () => {
    const keys = Array.from({ length: NEAR_KEYS_MAX + 3 }, () => getPublicKey(generateSecretKey()))
    const { author, held } = longHistory(keys[0])
    for (const k of keys.slice(1)) held.push(fake(author, T0 + 1, [['builder', k]]), layer(k, at(441)))
    const asked: Filter[] = []
    const got = await keyStatusOn(canonicalLike(held, asked), author, keys, yes, undefined, { nearFirstUse: 'before' })
    expect(asked.filter((f) => f.kinds?.[0] === 33339)).toHaveLength(NEAR_KEYS_MAX + 3)
    expect(keys.every((k) => got.get(k) === 'valid')).toBe(true)
  })

  it('a forged naming near first use counts for nothing: a bad signature, or signed by someone else', async () => {
    const k = getPublicKey(generateSecretKey())
    const { author, held } = longHistory(k)
    // No real naming: only forged ones, where only near first use would find them.
    const real = held.findIndex((e) => e.tags.some((t) => t[0] === 'builder'))
    held.splice(real, 1)
    const badSig = fake(author, T0, [['builder', k]])
    const exhausted = new Set<string>()
    const notBad = (e: NostrEvent): boolean => e.id !== badSig.id
    expect((await keyStatusOn(canonicalLike([...held, badSig]), author, [k], notBad, undefined, { exhausted, nearFirstUse: 'after' })).get(k)).toBeUndefined()
    expect([...exhausted]).toEqual([k])
    // Signed by another pubkey, and handed back by a relay that does not keep to `authors`.
    const other = fake(getPublicKey(generateSecretKey()), T0, [['builder', k]])
    const loose: AskRelay = async (f) => {
      const r = await canonicalLike(held)(f)
      // Into the reads near first use only (the pages from the newest are not what is tested here).
      return f.kinds?.[0] === 3333 && f.limit === HINT_PAGE ? { ...r, events: [...r.events, other] } : r
    }
    expect((await keyStatusOn(loose, author, [k], yes, undefined, { nearFirstUse: 'after' })).get(k)).toBeUndefined()
  })

  it('a second key of the same author: the pages kept are brought up to date, not read again', async () => {
    const k = getPublicKey(generateSecretKey())
    const k2 = getPublicKey(generateSecretKey())
    const { author, held } = longHistory(k)
    held.push(fake(author, at(200), [['builder', k2]]), layer(k2, at(210)))
    const walks = new Map<string, AuthorWalk>()
    let asked: Filter[] = []
    expect((await keyStatusOn(canonicalLike(held, asked), author, [k], yes, undefined, { walks, nearFirstUse: 'after' })).get(k)).toBe('valid')
    expect(asked.filter((f) => f.limit === NAMING_PAGE)).toHaveLength(NAMING_PAGES)
    expect(walks.get(author)?.pages).toBe(NAMING_PAGES)
    // A key named since: found in what is new.
    const k3 = getPublicKey(generateSecretKey())
    held.push(fake(author, at(10_600), [['builder', k3]]))
    asked = []
    const got = await keyStatusOn(canonicalLike(held, asked), author, [k2, k3], yes, undefined, { walks, nearFirstUse: 'after' })
    expect(got.get(k3)).toBe('valid')
    expect(got.get(k2)).toBe('valid')
    // Only what is new (since the newest second kept), and near k2's first use: never the pages from the newest again.
    expect(asked.filter((f) => f.limit === NAMING_PAGE && f.since === undefined)).toHaveLength(0)
    expect(asked.filter((f) => f.limit === NAMING_PAGE).length).toBeLessThanOrEqual(2)
  })

  it('pages kept that stopped early are read on from where they stopped, and reaching the start voids a key never named', async () => {
    const author = getPublicKey(generateSecretKey())
    const k = getPublicKey(generateSecretKey())
    const k2 = getPublicKey(generateSecretKey())
    // 1,200 moves; k named at move 1,100 (the first page), k2 at move 300 (the second), nothing names k4.
    const held: NostrEvent[] = []
    for (let i = 1; i <= 1_200; i++) held.push(fake(author, at(i), i === 1_100 ? [['builder', k]] : i === 300 ? [['builder', k2]] : []))
    const walks = new Map<string, AuthorWalk>()
    let asked: Filter[] = []
    expect((await keyStatusOn(canonicalLike(held, asked), author, [k], yes, undefined, { walks })).get(k)).toBe('valid')
    expect(walks.get(author)?.pages).toBe(1)
    asked = []
    expect((await keyStatusOn(canonicalLike(held, asked), author, [k2], yes, undefined, { walks })).get(k2)).toBe('valid')
    // From where the first stopped: the 2nd page, which holds k2's naming; not the 1st again.
    const deep = asked.filter((f) => f.limit === NAMING_PAGE && f.since === undefined)
    expect(deep).toHaveLength(1)
    expect(deep[0].until).toBe(at(701))
    const k4 = getPublicKey(generateSecretKey())
    expect((await keyStatusOn(canonicalLike(held), author, [k4], yes, undefined, { walks })).get(k4)).toBe('void')
    expect(walks.get(author)?.start).toBe(true)
  })

  it('KeyChecks: the naming is kept, and past ten minutes the pages kept are brought up to date from what is new; a key past every read is not asked again for ten minutes', async () => {
    const k = getPublicKey(generateSecretKey())
    const { author, held } = longHistory(k)
    let now = 1_000_000
    const checks = new KeyChecks({ ...IN_GAME_KEY_CHECKS, verify: yes, now: () => now })
    let asked: Filter[] = []
    expect((await checks.status(canonicalLike(held, asked), author, [k])).get(k)).toBe('valid')
    expect(asked.filter((f) => f.limit === NAMING_PAGE)).toHaveLength(NAMING_PAGES)
    // A minute later: the retirements only.
    now += 60_000
    asked = []
    expect((await checks.status(canonicalLike(held, asked), author, [k])).get(k)).toBe('valid')
    expect(asked.every((f) => (f as Record<string, unknown>)['#R'] !== undefined)).toBe(true)
    // Past ten minutes: what is new since the pages kept, so a retirement written since without its R tag is found;
    // never the pages from the newest again, nor near first use.
    held.push(fake(author, at(10_500) + 1, [['builder-retire', k]]))
    now += IN_GAME_KEY_CHECKS.catchUpMs + 1
    asked = []
    expect((await checks.status(canonicalLike(held, asked), author, [k])).get(k)).toBe('void')
    expect(asked.filter((f) => f.limit === NAMING_PAGE && f.since === undefined)).toHaveLength(0)
    expect(asked.filter((f) => f.limit === HINT_PAGE)).toHaveLength(0)
    // And it stays void on the next check (the naming kept is judged with what the walk holds).
    now += 60_000
    expect((await checks.status(canonicalLike(held), author, [k])).get(k)).toBe('void')
    // A key whose naming is nowhere near its layers: unknown, and not read for again for ten minutes.
    const k2 = getPublicKey(generateSecretKey())
    const lost = longHistory(k2)
    const far = lost.held.filter((e) => !(e.kind === 33339))
    asked = []
    // Not known (a caller reads a key it is not told about as unknown).
    expect((await checks.status(canonicalLike(far, asked), lost.author, [k2])).get(k2)).toBeUndefined()
    expect(asked.length).toBeGreaterThan(0)
    now += 60_000
    asked = []
    expect((await checks.status(canonicalLike(far, asked), lost.author, [k2])).get(k2)).toBe('unknown')
    expect(asked).toHaveLength(0)
    now += DEEP_UNKNOWN_MS
    expect((await checks.status(canonicalLike(far, asked), lost.author, [k2])).get(k2)).toBeUndefined()
    expect(asked.length).toBeGreaterThan(0)
  })
})

describe('the in-game viewer keeps each author\'s pages for the visit (owner, 2026-12-03)', () => {
  let n = 3_000_000
  const PROOF = 'f'.repeat(7_000)
  const fake = (author: string, at: number, tags: string[][] = []): NostrEvent => ({ id: (++n).toString(16).padStart(64, '0'), pubkey: author, kind: 3333, created_at: at, tags: [['A', 'hop'], ['mp', PROOF], ...tags], content: '', sig: '' }) as unknown as NostrEvent
  const layer = (k: string, at: number): NostrEvent => ({ id: (++n).toString(16).padStart(64, '0'), pubkey: k, kind: 33339, created_at: at, tags: [], content: '', sig: '' }) as unknown as NostrEvent
  const yes = (): boolean => true
  const T0 = 1_795_588_663
  const at = (i: number): number => T0 + i * 30
  const nowS = (): number => at(10_600)

  /** The owner's case: named at T0, then 10,500 moves (past the 10,000 the pages read); the key's oldest layer 441 moves on. */
  function longHistory(k: string): { author: string; held: NostrEvent[] } {
    const author = getPublicKey(generateSecretKey())
    const held = [fake(author, T0 - 5), fake(author, T0, [['builder', k]]), layer(k, at(441)), layer(k, at(10_000))]
    for (let i = 1; i <= 10_500; i++) held.push(fake(author, at(i)))
    return { author, held }
  }
  /** canonicalLike, counting the bytes it sends (as JSON). */
  const counted = (held: NostrEvent[], asked: Filter[]): { ask: AskRelay; bytes: () => number } => {
    let bytes = 0
    const relay = canonicalLike(held, asked)
    return { bytes: () => bytes, ask: async (f) => { const r = await relay(f); bytes += JSON.stringify(r.events).length; return r } }
  }

  it('no download of the pages again after the old ten minutes: only what is new, a few small pages, across half an hour', async () => {
    const k = getPublicKey(generateSecretKey())
    const { author, held } = longHistory(k)
    let now = 1_000_000
    const checks = new KeyChecks({ ...IN_GAME_KEY_CHECKS, verify: yes, now: () => now, nowS })
    let asked: Filter[] = []
    const first = counted(held, asked)
    expect((await checks.status(first.ask, author, [k])).get(k)).toBe('valid')
    expect(first.bytes()).toBeGreaterThan(50_000_000)
    // A check a minute for half an hour, the author moving all the while (one move every 30 s).
    asked = []
    const later = counted(held, asked)
    for (let m = 1; m <= 30; m++) {
      now += 60_000
      held.push(fake(author, at(10_500 + 2 * m - 1)), fake(author, at(10_500 + 2 * m)))
      expect((await checks.status(later.ask, author, [k])).get(k)).toBe('valid')
    }
    expect(asked.filter((f) => f.limit === NAMING_PAGE && f.since === undefined)).toHaveLength(0)
    expect(asked.filter((f) => f.limit === HINT_PAGE)).toHaveLength(0)
    // Brought up to date twice (minutes 11 and 22), from what is new.
    expect(asked.filter((f) => f.since !== undefined).length).toBeGreaterThanOrEqual(2)
    expect(later.bytes()).toBeLessThan(1_000_000)
  })

  it('a key named since is found from what is new, and when due so is one named a little before the newest second kept (another device\'s clock)', async () => {
    const k = getPublicKey(generateSecretKey())
    const { author, held } = longHistory(k)
    let now = 1_000_000
    const checks = new KeyChecks({ ...IN_GAME_KEY_CHECKS, verify: yes, now: () => now, nowS })
    expect((await checks.status(canonicalLike(held), author, [k])).get(k)).toBe('valid')
    const k2 = getPublicKey(generateSecretKey())
    held.push(fake(author, at(10_520), [['builder', k2]]), layer(k2, at(10_521)))
    now += 60_000
    let asked: Filter[] = []
    const got = await checks.status(canonicalLike(held, asked), author, [k, k2])
    expect(got.get(k2)).toBe('valid')
    expect(got.get(k)).toBe('valid')
    expect(asked.filter((f) => f.limit === NAMING_PAGE && f.since === undefined)).toHaveLength(0)
    // Dated four minutes before the newest move read (a device whose clock is behind), and reaching the relay after it:
    // the next due catch-up reads from before it, so it is found there, not near first use.
    const k3 = getPublicKey(generateSecretKey())
    held.push(fake(author, at(10_520) - 240, [['builder', k3]]), layer(k3, at(10_522)))
    now += IN_GAME_KEY_CHECKS.catchUpMs + 1
    asked = []
    expect((await checks.status(canonicalLike(held, asked), author, [k3])).get(k3)).toBe('valid')
    expect(asked.filter((f) => f.limit === NAMING_PAGE && f.since === undefined)).toHaveLength(0)
    expect(asked.filter((f) => f.limit === HINT_PAGE)).toHaveLength(0)
  })

  it('the catch-ups between the due ones read from the newest second only (the overlap is read once every ten minutes)', async () => {
    const k = getPublicKey(generateSecretKey())
    const { author, held } = longHistory(k)
    let now = 1_000_000
    const checks = new KeyChecks({ ...IN_GAME_KEY_CHECKS, verify: yes, now: () => now, nowS })
    expect((await checks.status(canonicalLike(held), author, [k])).get(k)).toBe('valid')
    const newest = at(10_500)
    // An undecided key (named nowhere) makes every check catch up.
    const stray = getPublicKey(generateSecretKey())
    now += 60_000
    const asked: Filter[] = []
    await checks.status(canonicalLike(held, asked), author, [stray])
    const since = asked.filter((f) => f.since !== undefined).map((f) => f.since)
    expect(since.length).toBeGreaterThan(0)
    expect(since.every((t) => t === newest)).toBe(true)
  })

  it('relay trouble during a due catch-up: the walk kept stays as it was, and the next check is due again', async () => {
    const k = getPublicKey(generateSecretKey())
    const { author, held } = longHistory(k)
    let now = 1_000_000
    const checks = new KeyChecks({ ...IN_GAME_KEY_CHECKS, verify: yes, now: () => now, nowS })
    expect((await checks.status(canonicalLike(held), author, [k])).get(k)).toBe('valid')
    const walks = (checks as unknown as { walks: Map<string, AuthorWalk> }).walks
    const before = walks.get(author)
    now += IN_GAME_KEY_CHECKS.catchUpMs + 1
    const good = canonicalLike(held)
    const flaky: AskRelay = async (f) => (f.since !== undefined ? { events: [], trouble: 'timeout' } : good(f))
    expect((await checks.status(flaky, author, [k])).get(k)).toBeUndefined()
    expect(walks.get(author)).toBe(before)
    // Still due: an untagged retirement since is found on the next check.
    held.push(fake(author, at(10_501), [['builder-retire', k]]))
    now += 60_000
    expect((await checks.status(canonicalLike(held), author, [k])).get(k)).toBe('void')
  })

  it('a relay answering nothing to a catch-up is not taken as up to date; the newest action gone from the relay costs one small ask, never the pages', async () => {
    const author = getPublicKey(generateSecretKey())
    const k = getPublicKey(generateSecretKey())
    const held = [fake(author, at(1), [['builder', k]])]
    for (let i = 2; i <= 50; i++) held.push(fake(author, at(i)))
    let now = 1_000_000
    const checks = new KeyChecks({ ...IN_GAME_KEY_CHECKS, verify: yes, now: () => now, nowS })
    expect((await checks.status(canonicalLike(held), author, [k])).get(k)).toBe('valid')
    // Silent, with nothing at all for the author: trouble, so unknown and still due.
    now += IN_GAME_KEY_CHECKS.catchUpMs + 1
    const blank: AskRelay = async () => ({ events: [], trouble: null })
    expect((await checks.status(blank, author, [k])).get(k)).toBeUndefined()
    expect((await checks.status(canonicalLike(held), author, [k])).get(k)).toBe('valid')
    // The newest action deleted from the relay: a catch-up (a key not yet decided) finds nothing new with one small
    // ask, and the walk is kept, never read again from the newest.
    const gone = held.splice(held.findIndex((e) => e.created_at === at(50)), 1)
    expect(gone).toHaveLength(1)
    now += 60_000
    const asked: Filter[] = []
    const got = await checks.status(canonicalLike(held, asked), author, [k, getPublicKey(generateSecretKey())])
    expect(got.get(k)).toBe('valid')
    expect(asked.filter((f) => f.limit === NAMING_PAGE && f.since === undefined && f.until === undefined)).toHaveLength(0)
    expect(asked.some((f) => f.limit === 1)).toBe(true)
  })

  it('a long history is never read afresh for a key it names nowhere (anyone can publish a layer claiming an author)', async () => {
    const k = getPublicKey(generateSecretKey())
    const { author, held } = longHistory(k)
    let now = 1_000_000
    const checks = new KeyChecks({ ...IN_GAME_KEY_CHECKS, verify: yes, now: () => now, nowS })
    expect((await checks.status(canonicalLike(held), author, [k])).get(k)).toBe('valid')
    const stray = getPublicKey(generateSecretKey())
    for (let i = 0; i < 2; i++) {
      now += IN_GAME_KEY_CHECKS.catchUpMs + 1
      const asked: Filter[] = []
      const got = await checks.status(canonicalLike(held, asked), author, [k, stray])
      expect(got.get(k)).toBe('valid')
      expect(asked.filter((f) => f.limit === NAMING_PAGE && f.since === undefined)).toHaveLength(0)
    }
  })

  it('a short history reached to its start: a key named since is valid, never void on the walk kept', async () => {
    const author = getPublicKey(generateSecretKey())
    const k = getPublicKey(generateSecretKey())
    const held = [fake(author, at(1), [['builder', k]])]
    for (let i = 2; i <= 300; i++) held.push(fake(author, at(i)))
    let now = 1_000_000
    const checks = new KeyChecks({ ...IN_GAME_KEY_CHECKS, verify: yes, now: () => now, nowS })
    expect((await checks.status(canonicalLike(held), author, [k])).get(k)).toBe('valid')
    // A naming from a device 2 minutes behind, dated before the newest move kept: found by the next due catch-up at
    // the latest, and valid on every check after.
    const k2 = getPublicKey(generateSecretKey())
    held.push(fake(author, at(300) - 120, [['builder', k2]]))
    now += IN_GAME_KEY_CHECKS.catchUpMs + 1
    expect((await checks.status(canonicalLike(held), author, [k2])).get(k2)).toBe('valid')
    now += 60_000
    expect((await checks.status(canonicalLike(held), author, [k2])).get(k2)).toBe('valid')
    // One that reached the relay an hour after its date (a move held offline, then sent): read afresh when due.
    const k3 = getPublicKey(generateSecretKey())
    held.push(fake(author, at(300) - 3_600, [['builder', k3]]))
    now += IN_GAME_KEY_CHECKS.catchUpMs + 1
    expect((await checks.status(canonicalLike(held), author, [k3])).get(k3)).toBe('valid')
  })

  it('a history past the short re-read, reached to its start: a naming that reached the relay late is found near first use, never void for the visit', async () => {
    const author = getPublicKey(generateSecretKey())
    const k = getPublicKey(generateSecretKey())
    // Three pages and a bit, to the author's first action: more than a short re-read reads again.
    const held = [fake(author, at(1), [['builder', k]])]
    for (let i = 2; i <= 3 * NAMING_PAGE + 100; i++) held.push(fake(author, at(i)))
    const last = at(3 * NAMING_PAGE + 100)
    let now = 1_000_000
    const checks = new KeyChecks({ ...IN_GAME_KEY_CHECKS, verify: yes, now: () => now, nowS })
    expect((await checks.status(canonicalLike(held), author, [k])).get(k)).toBe('valid')
    // A naming that reached the relay an hour after its date (a move held offline, then sent), and the key's layer.
    const k2 = getPublicKey(generateSecretKey())
    held.push(fake(author, last - 3_600, [['builder', k2]]), layer(k2, last - 3_500))
    // A key never named, with a layer.
    const stray = getPublicKey(generateSecretKey())
    held.push(layer(stray, last - 3_500))
    now += IN_GAME_KEY_CHECKS.catchUpMs + 1
    let asked: Filter[] = []
    const got = await checks.status(canonicalLike(held, asked), author, [k2, stray])
    expect(got.get(k2)).toBe('valid')
    // Looked for near first use once, not found: void (never left unknown, which would hold the author's publishes).
    expect(got.get(stray)).toBe('void')
    // The pages were not read again from the newest (near first use reads back from a date, `until`).
    expect(asked.filter((f) => f.limit === NAMING_PAGE && f.since === undefined && f.until === undefined)).toHaveLength(0)
    now += 60_000
    asked = []
    expect((await checks.status(canonicalLike(held, asked), author, [k2])).get(k2)).toBe('valid')
  })

  for (const moves of [300, 1_600, 8_000]) {
    it(`a key a read to the first action found named nowhere stays void across the visit (${moves} moves), reading nothing again for it`, async () => {
      const author = getPublicKey(generateSecretKey())
      const k = getPublicKey(generateSecretKey())
      const stray = getPublicKey(generateSecretKey())
      const held = [fake(author, at(1), [['builder', k]]), layer(stray, at(moves - 50))]
      for (let i = 2; i <= moves; i++) held.push(fake(author, at(i)))
      let now = 1_000_000
      // This device's clock moves with the checks.
      const checks = new KeyChecks({ ...IN_GAME_KEY_CHECKS, verify: yes, now: () => now, nowS: () => nowS() + Math.floor((now - 1_000_000) / 1000) })
      const first = await checks.status(canonicalLike(held), author, [k, stray])
      expect(first.get(k)).toBe('valid')
      expect(first.get(stray)).toBe('void')
      // A check a minute for 40 minutes (four due catch-ups), the author moving all the while.
      let i = moves
      for (let m = 1; m <= 40; m++) {
        now += 60_000
        held.push(fake(author, at(++i)), fake(author, at(++i)))
        const asked: Filter[] = []
        const got = await checks.status(canonicalLike(held, asked), author, [k, stray])
        expect(got.get(stray)).toBe('void')
        expect(got.get(k)).toBe('valid')
        // Never read again from the newest, never looked for near first use.
        expect(asked.filter((f) => f.limit === NAMING_PAGE && f.since === undefined && f.until === undefined)).toHaveLength(0)
        expect(asked.filter((f) => f.limit === HINT_PAGE)).toHaveLength(0)
      }
      // Named since: valid from the catch-up that reads it.
      held.push(fake(author, at(++i), [['builder', stray]]))
      now += IN_GAME_KEY_CHECKS.catchUpMs + 1
      expect((await checks.status(canonicalLike(held), author, [stray])).get(stray)).toBe('valid')
    })
  }

  it('a flood of throwaway keys claiming an author: void on the walk kept, a few looks for a late naming a window, never unknown', async () => {
    const author = getPublicKey(generateSecretKey())
    const k = getPublicKey(generateSecretKey())
    const held = [fake(author, at(1), [['builder', k]])]
    for (let i = 2; i <= 8_000; i++) held.push(fake(author, at(i)))
    let now = 1_000_000
    const checks = new KeyChecks({ ...IN_GAME_KEY_CHECKS, verify: yes, now: () => now, nowS: () => nowS() + Math.floor((now - 1_000_000) / 1000) })
    expect((await checks.status(canonicalLike(held), author, [k])).get(k)).toBe('valid')
    // Forty keys nobody named, each with a layer, asked for a minute later and every minute for ten minutes.
    const strays = Array.from({ length: 40 }, () => getPublicKey(generateSecretKey()))
    strays.forEach((x, j) => held.push(layer(x, at(7_000 + 10 * j))))
    const asked: Filter[] = []
    const relay = counted(held, asked)
    for (let m = 1; m <= 10; m++) {
      now += 60_000
      const got = await checks.status(relay.ask, author, [k, ...strays])
      for (const x of strays) expect(got.get(x)).toBe('void')
      expect(got.get(k)).toBe('valid')
    }
    const hint = asked.filter((f) => f.limit === HINT_PAGE)
    // A few looks for a late naming (RELOOK_KEYS keys a window, NEAR_FAR_PAGES back each), not one per key per check:
    // under 150 asks and 16,000 moves in the ten minutes (104 and about 15,000 now; 789 and 148,000 before this bound).
    expect(hint.length).toBeGreaterThan(0)
    expect(hint.length).toBeLessThanOrEqual(RELOOK_KEYS * 2 * NEAR_FAR_PAGES)
    expect(asked.length).toBeLessThan(150)
    expect(relay.bytes()).toBeLessThan(16_000 * 7_200)
    // An hour on, the ones still asked for may be looked for once more; still void.
    now += RELOOK_S * 1000
    const later = await checks.status(canonicalLike(held), author, strays)
    for (const x of strays) expect(later.get(x)).toBe('void')
  })

  it('the one look for a late naming reads as far back as near first use does: a naming 1,500 moves before the key\'s first layer is found', async () => {
    const author = getPublicKey(generateSecretKey())
    const k = getPublicKey(generateSecretKey())
    const held = [fake(author, at(1), [['builder', k]])]
    for (let i = 2; i <= 8_000; i++) held.push(fake(author, at(i)))
    let now = 1_000_000
    const checks = new KeyChecks({ ...IN_GAME_KEY_CHECKS, verify: yes, now: () => now, nowS: () => nowS() + Math.floor((now - 1_000_000) / 1000) })
    expect((await checks.status(canonicalLike(held), author, [k])).get(k)).toBe('valid')
    // Named between moves 5,000 and 5,001, reaching the relay only now; first used 1,500 moves on.
    const k2 = getPublicKey(generateSecretKey())
    held.push(fake(author, at(5_000) + 1, [['builder', k2]]), layer(k2, at(6_500)))
    now += 60_000
    expect((await checks.status(canonicalLike(held), author, [k2])).get(k2)).toBe('valid')
  })

  it('a key never looked for takes the room for a late naming before throwaway keys due again each hour', async () => {
    const author = getPublicKey(generateSecretKey())
    const k = getPublicKey(generateSecretKey())
    const held = [fake(author, at(1), [['builder', k]])]
    for (let i = 2; i <= 2_000; i++) held.push(fake(author, at(i)))
    let now = 1_000_000
    const checks = new KeyChecks({ ...IN_GAME_KEY_CHECKS, verify: yes, now: () => now, nowS: () => nowS() + Math.floor((now - 1_000_000) / 1000) })
    expect((await checks.status(canonicalLike(held), author, [k])).get(k)).toBe('valid')
    // Twelve throwaway keys, asked for every ten minutes for an hour (RELOOK_KEYS a window): each looked for once, void.
    expect(RELOOK_KEYS).toBe(2)
    const strays = Array.from({ length: 12 }, () => getPublicKey(generateSecretKey()))
    strays.forEach((x, j) => held.push(layer(x, at(1_500 + j))))
    for (let w = 0; w < 6; w++) {
      now += 10 * 60_000
      const got = await checks.status(canonicalLike(held), author, strays)
      for (const x of strays) expect(got.get(x)).toBe('void')
    }
    // An hour on, all twelve due again; a real key named late asked for with them, last: it is looked for first.
    now += RELOOK_S * 1000
    const real = getPublicKey(generateSecretKey())
    held.push(fake(author, at(1_800), [['builder', real]]), layer(real, at(1_850)))
    const got = await checks.status(canonicalLike(held), author, [...strays, real])
    expect(got.get(real)).toBe('valid')
    for (const x of strays) expect(got.get(x)).toBe('void')
  })

  it('a retirement with its R tag voids a key at once, between the catch-ups', async () => {
    const k = getPublicKey(generateSecretKey())
    const { author, held } = longHistory(k)
    let now = 1_000_000
    const checks = new KeyChecks({ ...IN_GAME_KEY_CHECKS, verify: yes, now: () => now, nowS })
    expect((await checks.status(canonicalLike(held), author, [k])).get(k)).toBe('valid')
    held.push(fake(author, at(10_501), [['builder-retire', k], ['R', k]]))
    now += 60_000
    let asked: Filter[] = []
    expect((await checks.status(canonicalLike(held, asked), author, [k])).get(k)).toBe('void')
    // Asked of the R index alone.
    expect(asked.every((f) => (f as Record<string, unknown>)['#R'] !== undefined)).toBe(true)
    // `all` too.
    const k2 = getPublicKey(generateSecretKey())
    const other = longHistory(k2)
    expect((await checks.status(canonicalLike(other.held), other.author, [k2])).get(k2)).toBe('valid')
    other.held.push(fake(other.author, at(10_501), [['builder-retire', 'all'], ['R', 'all']]))
    now += 60_000
    asked = []
    expect((await checks.status(canonicalLike(other.held, asked), other.author, [k2])).get(k2)).toBe('void')
    // Void on what is in hand: nothing near first use, then or on the checks after.
    expect(asked.filter((f) => f.limit === HINT_PAGE)).toHaveLength(0)
    now += 60_000
    asked = []
    expect((await checks.status(canonicalLike(other.held, asked), other.author, [k2])).get(k2)).toBe('void')
    expect(asked.filter((f) => f.limit === HINT_PAGE || (f.limit === NAMING_PAGE && f.since === undefined))).toHaveLength(0)
    // Named again after the `all`: valid from what is new.
    other.held.push(fake(other.author, at(10_502), [['builder', k2]]))
    now += 60_000
    expect((await checks.status(canonicalLike(other.held), other.author, [k2])).get(k2)).toBe('valid')
  })

  it('an `all` older than the pages kept voids nothing on its own: a later naming may lie between, so near first use is read', async () => {
    const k = getPublicKey(generateSecretKey())
    const { author, held } = longHistory(k)
    let now = 1_000_000
    const checks = new KeyChecks({ ...IN_GAME_KEY_CHECKS, verify: yes, now: () => now, nowS })
    expect((await checks.status(canonicalLike(held), author, [k])).get(k)).toBe('valid')
    // An `all` (with R) dated after the naming but before the pages' floor, and k named again just after it.
    held.push(fake(author, at(100), [['builder-retire', 'all'], ['R', 'all']]), fake(author, at(101), [['builder', k]]))
    now += 60_000
    const asked: Filter[] = []
    expect((await checks.status(canonicalLike(held, asked), author, [k])).get(k)).toBe('valid')
    expect(asked.some((f) => f.limit === HINT_PAGE)).toBe(true)
  })

  it('an author with no actions yet: their walk is not kept, so a key they name later is valid on the next check, not void until a forget', async () => {
    const author = getPublicKey(generateSecretKey())
    const k = getPublicKey(generateSecretKey())
    const held: NostrEvent[] = [layer(k, at(5))]
    let now = 1_000_000
    const checks = new KeyChecks({ ...IN_GAME_KEY_CHECKS, verify: yes, now: () => now, nowS })
    expect((await checks.status(canonicalLike(held), author, [k])).get(k)).toBe('void')
    expect((checks as unknown as { walks: Map<string, AuthorWalk> }).walks.has(author)).toBe(false)
    held.push(fake(author, at(10), [['builder', k]]))
    now += 60_000
    expect((await checks.status(canonicalLike(held), author, [k])).get(k)).toBe('valid')
    // One kept from before this rule (start reached, no newest second) is read afresh too.
    const walks = new Map<string, AuthorWalk>([[author, { tagged: [], newest: null, floor: null, floorIds: [], pages: 1, start: true }]])
    expect((await keyStatusOn(canonicalLike(held), author, [k], yes, undefined, { walks, nowS: nowS() })).get(k)).toBe('valid')
  })

  it('a walk let go (or one too far behind to join up) is not trusted when due: the pages are read afresh, as when namings were let go', async () => {
    const k = getPublicKey(generateSecretKey())
    const { author, held } = longHistory(k)
    let now = 1_000_000
    const checks = new KeyChecks({ ...IN_GAME_KEY_CHECKS, verify: yes, now: () => now, nowS })
    expect((await checks.status(canonicalLike(held), author, [k])).get(k)).toBe('valid')
    ;(checks as unknown as { walks: Map<string, AuthorWalk> }).walks.clear()
    held.push(fake(author, at(10_501), [['builder-retire', k]]))
    now += IN_GAME_KEY_CHECKS.catchUpMs + 1
    const asked: Filter[] = []
    expect((await checks.status(canonicalLike(held, asked), author, [k])).get(k)).toBe('void')
    expect(asked.filter((f) => f.limit === NAMING_PAGE && f.since === undefined).length).toBeGreaterThan(0)
  })
})

describe('only the actions that name or retire a key are checked and kept (owner\'s diag, 2026-12-03)', () => {
  let n = 2_000_000
  // As heavy as a real movement action: about 7 KB of proof (one shared string, so the test itself stays small).
  const PROOF = 'f'.repeat(7_000)
  const fake = (author: string, at: number, tags: string[][] = []): NostrEvent => ({ id: (++n).toString(16).padStart(64, '0'), pubkey: author, kind: 3333, created_at: at, tags: [['A', 'hop'], ['mp', PROOF], ...tags], content: '', sig: 'aa' }) as unknown as NostrEvent
  const layer = (k: string, at: number): NostrEvent => ({ id: (++n).toString(16).padStart(64, '0'), pubkey: k, kind: 33339, created_at: at, tags: [], content: '', sig: '' }) as unknown as NostrEvent
  const T0 = 1_795_588_663
  const at = (i: number): number => T0 + i * 30
  const named = (e: NostrEvent): boolean => e.tags.some((t) => t[0] === 'builder' || t[0] === 'builder-retire')
  /** A verify that counts what it is handed. */
  const counting = (ok: (e: NostrEvent) => boolean = () => true): { verify: (e: NostrEvent) => boolean; seen: NostrEvent[] } => {
    const seen: NostrEvent[] = []
    return { seen, verify: (e) => { seen.push(e); return ok(e) } }
  }

  /** The owner's case: named at T0, 10,500 moves since, the key's oldest layer 441 moves after the naming, and a few other namings on the way. */
  function longHistory(k: string): { author: string; held: NostrEvent[] } {
    const author = getPublicKey(generateSecretKey())
    const held = [fake(author, T0 - 5), fake(author, T0, [['builder', k]]), layer(k, at(441)), layer(k, at(10_000))]
    for (let i = 1; i <= 10_500; i++) held.push(fake(author, at(i), i % 2_000 === 0 ? [['builder', getPublicKey(generateSecretKey())]] : []))
    return { author, held }
  }

  it('a lookup over every page from the newest and near first use checks the signatures of the tagged actions alone', async () => {
    const k = getPublicKey(generateSecretKey())
    const { author, held } = longHistory(k)
    const asked: Filter[] = []
    const { verify, seen } = counting()
    expect((await keyStatusOn(canonicalLike(held, asked), author, [k], verify, undefined, { nearFirstUse: 'after' })).get(k)).toBe('valid')
    // The same pages as before (every page from the newest, then near the oldest layer)...
    expect(asked.filter((f) => f.limit === NAMING_PAGE)).toHaveLength(NAMING_PAGES)
    expect(asked.some((f) => f.limit === HINT_PAGE)).toBe(true)
    // ...but of the 10,000 and more actions read, only the six that name a key are checked (it was every one).
    expect(seen.length).toBeGreaterThan(0)
    expect(seen.every(named)).toBe(true)
    expect(seen.length).toBeLessThanOrEqual(6)
  })

  it('the signatures still decide: a forged naming in the pages is no naming, and a forged retirement retires nothing', async () => {
    const author = getPublicKey(generateSecretKey())
    const k = getPublicKey(generateSecretKey())
    const k2 = getPublicKey(generateSecretKey())
    const forgedNaming = fake(author, at(50), [['builder', k]])
    const forgedRetire = fake(author, at(60), [['builder-retire', k2], ['R', k2]])
    const held = [fake(author, at(1), [['builder', k2]]), forgedNaming, forgedRetire]
    for (let i = 2; i <= 900; i++) if (i !== 50 && i !== 60) held.push(fake(author, at(i)))
    const notForged = (e: NostrEvent): boolean => e.id !== forgedNaming.id && e.id !== forgedRetire.id
    const { verify, seen } = counting(notForged)
    const got = await keyStatusOn(canonicalLike(held), author, [k, k2], verify, undefined, { nearFirstUse: 'after' })
    // Every page read to the start: k was never named by the author's own signature, and k2's retirement was forged.
    expect(got.get(k)).toBe('void')
    expect(got.get(k2)).toBe('valid')
    expect([...new Set(seen.map((e) => e.id))].sort()).toEqual([held[0].id, forgedNaming.id, forgedRetire.id].sort())
  })

  it('what is kept of an author between checks is the tagged actions alone, slim: no proof, no signature', async () => {
    const k = getPublicKey(generateSecretKey())
    const { author, held } = longHistory(k)
    const walks = new Map<string, AuthorWalk>()
    expect((await keyStatusOn(canonicalLike(held), author, [k], () => true, undefined, { walks, nearFirstUse: 'after' })).get(k)).toBe('valid')
    const walk = walks.get(author)!
    // The five namings in the newest 10,000 moves, not the 10,000 moves.
    expect(walk.tagged).toHaveLength(5)
    for (const e of walk.tagged) {
      expect(e.tags.every((t) => t[0] === 'builder' || t[0] === 'builder-retire')).toBe(true)
      expect(e.sig).toBe('')
      expect(e.content).toBe('')
    }
    expect(JSON.stringify(walk).length).toBeLessThan(5 * 400 + walk.floorIds.length * 80 + 400)
    // Still enough to decide by: a second key named in the pages is valid on what was kept, from one small page.
    const k2 = walk.tagged[0].tags[0][1]
    const asked: Filter[] = []
    expect((await keyStatusOn(canonicalLike(held, asked), author, [k2], () => true, undefined, { walks, nearFirstUse: 'after' })).get(k2)).toBe('valid')
    expect(asked.filter((f) => f.limit === NAMING_PAGE && f.since === undefined)).toHaveLength(0)
  })

  it(`an author with more than ${WALK_TAGGED_MAX} tagged actions keeps the newest ${WALK_TAGGED_MAX}, capped: decided as pages that ended there, never read on`, async () => {
    const author = getPublicKey(generateSecretKey())
    const old = getPublicKey(generateSecretKey())
    const k = getPublicKey(generateSecretKey())
    const retired = getPublicKey(generateSecretKey())
    // `old` named first; 1,200 throwaway namings; then `retired` named and retired by name without its R tag, and `k` named.
    const held = [fake(author, at(0), [['builder', old]])]
    for (let i = 1; i <= 1_200; i++) held.push(fake(author, at(i), [['builder', getPublicKey(generateSecretKey())]]))
    held.push(fake(author, at(1_201), [['builder', retired]]), fake(author, at(1_202), [['builder-retire', retired]]), fake(author, at(1_203), [['builder', k]]))
    const walks = new Map<string, AuthorWalk>()
    // The first check read every page to the start: `old` is valid on it.
    expect((await keyStatusOn(canonicalLike(held), author, [old], () => true, undefined, { walks, nearFirstUse: 'after' })).get(old)).toBe('valid')
    const walk = walks.get(author)!
    expect(walk.capped).toBe(true)
    expect(walk.start).toBe(false)
    expect(walk.tagged.length).toBeLessThanOrEqual(WALK_TAGGED_MAX)
    expect(walk.tagged.every((e) => e.created_at > walk.floor!)).toBe(true)
    // Later checks: from what was kept and one small page of what is new, never the pages again.
    let asked: Filter[] = []
    const got = await keyStatusOn(canonicalLike(held, asked), author, [k, retired], () => true, undefined, { walks, nearFirstUse: 'after' })
    expect(got.get(k)).toBe('valid')
    expect(got.get(retired)).toBe('void')
    expect(asked.filter((f) => f.limit === NAMING_PAGE && f.since === undefined)).toHaveLength(0)
    // A key named only older than the floor: not in what was kept, and the start is no longer known, so never void; not
    // valid either without its naming in hand (unknown, past the pages kept).
    const exhausted = new Set<string>()
    asked = []
    const older = await keyStatusOn(canonicalLike(held, asked), author, [old], () => true, undefined, { walks, exhausted })
    expect(older.get(old)).toBeUndefined()
    expect([...exhausted]).toEqual([old])
    expect(asked.filter((f) => f.limit === NAMING_PAGE && f.since === undefined)).toHaveLength(0)
  })

  it('a clock more than the allowance slow (every move read dated past it): not kept, so a key named later is found, never void', async () => {
    const author = getPublicKey(generateSecretKey())
    const k1 = getPublicKey(generateSecretKey())
    const k2 = getPublicKey(generateSecretKey())
    // A short history, all of it dated an hour past this device's clock: the first check reaches the start.
    const nowS = at(0) - 3_600
    const held = [fake(author, at(1), [['builder', k1]])]
    for (let i = 2; i <= 50; i++) held.push(fake(author, at(i)))
    const walks = new Map<string, AuthorWalk>()
    expect((await keyStatusOn(canonicalLike(held), author, [k1, getPublicKey(generateSecretKey())], () => true, undefined, { walks, nowS })).get(k1)).toBe('valid')
    expect(walks.has(author)).toBe(false)
    held.push(fake(author, at(60), [['builder', k2]]))
    expect((await keyStatusOn(canonicalLike(held), author, [k2], () => true, undefined, { walks, nowS })).get(k2)).toBe('valid')
    // One kept from before this rule (newest null after reading) is read afresh, not taken for up to date.
    const k3 = getPublicKey(generateSecretKey())
    held.push(fake(author, at(70), [['builder', k3]]))
    walks.set(author, { tagged: [], newest: null, floor: at(1), floorIds: [], pages: 1, start: true })
    expect((await keyStatusOn(canonicalLike(held), author, [k3], () => true, undefined, { walks, nowS })).get(k3)).toBe('valid')
  })

  it('one forged action dated far ahead never moves a kept walk\'s newest second: a key named since is still found', async () => {
    const author = getPublicKey(generateSecretKey())
    const k1 = getPublicKey(generateSecretKey())
    const k2 = getPublicKey(generateSecretKey())
    const nowS = at(400)
    const held = [fake(author, at(10), [['builder', k1]])]
    for (let i = 11; i <= 300; i++) held.push(fake(author, at(i)))
    // Unsigned and untagged, so never checked: only where the pages go.
    held.push(fake(author, nowS + 365 * 86_400))
    const walks = new Map<string, AuthorWalk>()
    expect((await keyStatusOn(canonicalLike(held), author, [k1], () => true, undefined, { walks, nowS })).get(k1)).toBe('valid')
    expect(walks.get(author)!.newest).toBe(at(300))
    // Within the allowance it counts: a clock a little behind the relay's is no reason to read the same moves again.
    const near = fake(author, nowS + FUTURE_ALLOWANCE_S - 1)
    held.push(fake(author, at(350), [['builder', k2]]), near)
    expect((await keyStatusOn(canonicalLike(held), author, [k2], () => true, undefined, { walks, nowS })).get(k2)).toBe('valid')
    expect(walks.get(author)!.newest).toBe(near.created_at)
  })
})


describe('bug #67: a key named again lately, and namings remembered between visits', () => {
  let n = 0
  const fake = (pubkey: string, at: number, tags: string[][] = [], kind = 3333): NostrEvent => ({ id: (++n).toString(16).padStart(64, 'c'), pubkey, kind, created_at: at, tags: kind === 3333 ? [['A', 'hop'], ...tags] : tags, content: '', sig: '' }) as unknown as NostrEvent
  const yes = (): boolean => true
  const T0 = 1_795_588_663
  const at = (i: number): number => T0 + i * 30

  /**
   * The owner's phone, as it will be once it names its key again: the first naming at move 0, layers from move 6,000
   * (past the 5,000 read back from the oldest layer), named again at move 14,000 and a layer just after, then 11,000
   * more moves (past the 10,000 read from the newest).
   */
  function phone(): { author: string; k: string; held: NostrEvent[]; again: NostrEvent } {
    const author = getPublicKey(generateSecretKey())
    const k = getPublicKey(generateSecretKey())
    const held: NostrEvent[] = [fake(author, at(0) - 5), fake(author, at(0), [['builder', k]])]
    let again: NostrEvent | null = null
    for (let i = 1; i <= 25_000; i++) {
      const e = fake(author, at(i), i === 14_000 ? [['builder', k]] : [])
      if (i === 14_000) again = e
      held.push(e)
    }
    held.push(fake(k, at(6_000) + 1, [['d', 'a']], 33339), fake(k, at(14_010) + 1, [['d', 'b']], 33339))
    return { author, k, held, again: again! }
  }

  it('the read back from the key\'s newest layer finds a naming made again since its oldest', async () => {
    const { author, k, held, again } = phone()
    const asked: Filter[] = []
    const found = new Map<string, RememberedNaming>()
    const exhausted = new Set<string>()
    const got = await keyStatusOn(canonicalLike(held, asked), author, [k], yes, new Map(), { nearFirstUse: 'after', exhausted, found })
    expect(got.get(k)).toBe('valid')
    expect(exhausted.size).toBe(0)
    expect(found.get(k)).toEqual({ id: again.id, at: again.created_at })
    // Read back from the newest layer, within NEWEST_PAGES.
    const fromNewest = asked.filter((f) => f.kinds?.[0] === 3333 && f.limit === HINT_PAGE && f.until !== undefined && f.until > at(13_000))
    expect(fromNewest.length).toBeGreaterThan(0)
    expect(fromNewest.length).toBeLessThanOrEqual(NEWEST_PAGES)
  })

  it('a key named once long ago and never again is still unknown (the bug as it stands until its device names it again)', async () => {
    const { author, k, held, again } = phone()
    again.tags = [['A', 'hop']]
    const exhausted = new Set<string>()
    const got = await keyStatusOn(canonicalLike(held), author, [k], yes, new Map(), { nearFirstUse: 'after', exhausted })
    expect(got.get(k)).toBeUndefined()
    expect([...exhausted]).toEqual([k])
  })

  it('the newest layer is read first, and the far reads of keys before it never starve it', async () => {
    const { author, k, held, again } = phone()
    // Two keys claiming the author, named nowhere, one layer each far back: their reads from the oldest take the whole
    // NEAR_PAGES_MAX budget before the phone key's turn.
    const junk = [getPublicKey(generateSecretKey()), getPublicKey(generateSecretKey())]
    held.push(fake(junk[0], at(24_000), [['d', 'j0']], 33339), fake(junk[1], at(20_500), [['d', 'j1']], 33339))
    const asked: Filter[] = []
    const got = await keyStatusOn(canonicalLike(held, asked), author, [...junk, k], yes, new Map(), { nearFirstUse: 'after', exhausted: new Set() })
    expect(got.get(k)).toBe('valid')
    const near = asked.filter((f) => f.kinds?.[0] === 3333 && f.limit === HINT_PAGE)
    // The junk keys spent the whole far budget (their reads never reach move 15,000), and the phone key's naming again
    // was still found, back from its newest layer; nothing was read from its oldest.
    expect(near.filter((f) => f.until! > at(15_400)).length).toBe(NEAR_MAX)
    const fromNewest = near.filter((f) => f.until! <= at(14_010) + 601 && f.until! > at(12_000))
    expect(fromNewest.length).toBeGreaterThan(0)
    expect(fromNewest.length).toBeLessThanOrEqual(NEWEST_PAGES)
    expect(near.some((f) => f.until! <= at(6_000) + 601)).toBe(false)
    expect(again.id).toBeTruthy()
  })

  /** A NamingMemory in a Map, as lib/terrain/namingMemory.ts keeps one in IndexedDB. */
  function mapMemory(): NamingMemory & { rows: Map<string, RememberedNaming> } {
    const rows = new Map<string, RememberedNaming>()
    return {
      rows,
      get: async (author, keys) => new Map(keys.filter((k) => rows.has(`${author}|${k}`)).map((k) => [k, rows.get(`${author}|${k}`)!])),
      put: (author, key, naming) => { rows.set(`${author}|${key}`, naming) },
      forget: (author, key) => { rows.delete(`${author}|${key}`) },
    }
  }

  it('a naming found is remembered, and the next visit settles the key with one request by id beside the retirements', async () => {
    const { author, k, held, again } = phone()
    const memory = mapMemory()
    const first = new KeyChecks({ ...IN_GAME_KEY_CHECKS, verify: yes, memory })
    expect((await first.status(canonicalLike(held), author, [k])).get(k)).toBe('valid')
    expect(memory.rows.get(`${author}|${k}`)).toEqual({ id: again.id, at: again.created_at })
    // A new visit: nothing kept in memory but what the device remembered.
    const asked: Filter[] = []
    const later = new KeyChecks({ ...IN_GAME_KEY_CHECKS, verify: yes, memory })
    expect((await later.status(canonicalLike(held, asked), author, [k])).get(k)).toBe('valid')
    const byId = asked.filter((f) => f.ids)
    expect(byId).toEqual([{ ids: [again.id], kinds: [3333], authors: [author], limit: 1 }])
    // The two retirement filters and the one by id: no page of the author's moves.
    expect(asked).toHaveLength(3)
    expect(asked.filter((f) => !f.ids).every((f) => (f as Record<string, unknown>)['#R'] !== undefined)).toBe(true)
  })

  it('a remembered naming that is missing, not the author\'s, or names another key is let go, and the key is looked for as ever', async () => {
    const { author, k, held, again } = phone()
    const stranger = fake(getPublicKey(generateSecretKey()), at(14_000), [['builder', k]])
    const other = fake(author, at(13_999), [['builder', getPublicKey(generateSecretKey())]])
    held.push(stranger)
    for (const wrong of ['d'.repeat(64), stranger.id, other.id]) {
      if (wrong === other.id) held.push(other)
      const memory = mapMemory()
      memory.put(author, k, { id: wrong, at: at(14_000) })
      const asked: Filter[] = []
      const checks = new KeyChecks({ ...IN_GAME_KEY_CHECKS, verify: yes, memory })
      expect((await checks.status(canonicalLike(held, asked), author, [k])).get(k)).toBe('valid')
      // Fell back to the pages, and the right naming is remembered in its place.
      expect(asked.length).toBeGreaterThan(3)
      expect(memory.rows.get(`${author}|${k}`)).toEqual({ id: again.id, at: again.created_at })
    }
  })

  it('a remembered naming with an `all` after it is not enough: the key is looked for, and void when nothing names it after', async () => {
    const { author, k, held, again } = phone()
    held.push(fake(author, at(25_001), [['builder-retire', 'all'], ['R', 'all']]))
    const memory = mapMemory()
    memory.put(author, k, { id: again.id, at: again.created_at })
    const checks = new KeyChecks({ ...IN_GAME_KEY_CHECKS, verify: yes, memory })
    expect((await checks.status(canonicalLike(held), author, [k])).get(k)).toBe('void')
    expect(memory.rows.has(`${author}|${k}`)).toBe(false)
  })

  it('a remembered naming that cannot settle the key, then a search that ends unknown: no deep search again within DEEP_UNKNOWN_MS', async () => {
    const { author, k, held, again } = phone()
    again.tags = [['A', 'hop']]
    const memory = mapMemory()
    // A memory that cannot let go (its database refused the delete): the remembered naming keeps coming back.
    memory.forget = () => undefined
    memory.put(author, k, { id: 'e'.repeat(64), at: at(14_000) })
    let now = 1_000_000
    const checks = new KeyChecks({ ...IN_GAME_KEY_CHECKS, verify: yes, memory, now: () => now })
    const first: Filter[] = []
    expect((await checks.status(canonicalLike(held, first), author, [k])).get(k)).toBeUndefined()
    expect(first.length).toBeGreaterThan(20)
    now += 30_000
    const again2: Filter[] = []
    expect((await checks.status(canonicalLike(held, again2), author, [k])).get(k)).toBe('unknown')
    expect(again2).toHaveLength(0)
    // Past DEEP_UNKNOWN_MS the remembered naming is tried again first.
    now += DEEP_UNKNOWN_MS
    const third: Filter[] = []
    await checks.status(canonicalLike(held, third), author, [k])
    expect(third.some((f) => f.ids)).toBe(true)
  })

  it('a remembered naming the relay does not answer for: unknown for now, never a walk of the author\'s moves in its place', async () => {
    const { author, k, held, again } = phone()
    const memory = mapMemory()
    memory.put(author, k, { id: again.id, at: again.created_at })
    const asked: Filter[] = []
    const base = canonicalLike(held, asked)
    const ask: AskRelay = async (f) => (f.ids ? { events: [], trouble: 'timeout' } : base(f))
    const checks = new KeyChecks({ ...IN_GAME_KEY_CHECKS, verify: yes, memory })
    expect((await checks.status(ask, author, [k])).get(k)).toBeUndefined()
    expect(asked.filter((f) => !(f as Record<string, unknown>)['#R'])).toHaveLength(0)
    // Kept, and tried by id again next time.
    expect(memory.rows.has(`${author}|${k}`)).toBe(true)
  })

  it('a remembered naming of a key retired with its R tag: void, and let go', async () => {
    const { author, k, held, again } = phone()
    held.push(fake(author, at(25_001), [['builder-retire', k], ['R', k]]))
    const memory = mapMemory()
    memory.put(author, k, { id: again.id, at: again.created_at })
    const asked: Filter[] = []
    const checks = new KeyChecks({ ...IN_GAME_KEY_CHECKS, verify: yes, memory })
    expect((await checks.status(canonicalLike(held, asked), author, [k])).get(k)).toBe('void')
    expect(memory.rows.has(`${author}|${k}`)).toBe(false)
  })
})

describe('the b index tag: a naming found with one filter, however far back (cyberspace #142)', () => {
  let n = 0
  const fake = (pubkey: string, at: number, tags: string[][] = []): NostrEvent => ({ id: (++n).toString(16).padStart(64, 'b'), pubkey, kind: 3333, created_at: at, tags: [['A', 'hop'], ...tags], content: '', sig: '' }) as unknown as NostrEvent
  const yes = (): boolean => true
  const T0 = 1_795_588_663
  const at = (i: number): number => T0 + i * 30
  /** A read of the author's moves page by page (the walk, or near first use): never a tag filter, never by id. */
  const pageReads = (asked: Filter[]): Filter[] => asked.filter((f) => f.kinds?.[0] === 3333 && !f.ids && !Object.keys(f).some((k) => k.startsWith('#')))
  const tagged = (f: Filter, letter: string): string[] | undefined => (f as Record<string, unknown>)[`#${letter}`] as string[] | undefined

  /** An author who named a key at move 0 with `naming`'s tags, then moved 50,000 times. */
  function deep(_k: string, naming: string[][]): { author: string; held: NostrEvent[]; first: NostrEvent } {
    const author = getPublicKey(generateSecretKey())
    const first = fake(author, at(0), naming)
    const held = [fake(author, at(0) - 5), first]
    for (let i = 1; i <= 50_000; i++) held.push(fake(author, at(i)))
    return { author, held, first }
  }

  it('a naming 50,000 moves back, with b beside builder: valid with one #b filter, no page of moves read', async () => {
    const k = getPublicKey(generateSecretKey())
    const { author, held, first } = deep(k, [['builder', k], ['b', k]])
    const asked: Filter[] = []
    const named = new Map<string, number>()
    const found = new Map<string, RememberedNaming>()
    const got = await keyStatusOn(canonicalLike(held, asked), author, [k], yes, named, { nearFirstUse: 'after', found })
    expect(got.get(k)).toBe('valid')
    expect(pageReads(asked)).toEqual([])
    expect(asked.filter((f) => tagged(f, 'b'))).toEqual([{ kinds: [3333], authors: [author], '#b': [k], limit: NAMING_INDEX_PER_KEY }])
    // Kept, as a naming found any other way is: the next check trusts it (and NamingMemory remembers it).
    expect(named.get(`${author}|${k}`)).toBe(first.created_at)
    expect(found.get(k)).toEqual({ id: first.id, at: first.created_at })
  })

  it('the same on Cyberspace TV (near first use before the pages), and through KeyChecks', async () => {
    const k = getPublicKey(generateSecretKey())
    const { author, held } = deep(k, [['builder', k], ['b', k]])
    const asked: Filter[] = []
    const tv = new KeyChecks({ verify: yes, nearFirstUse: 'before' })
    expect((await tv.status(canonicalLike(held, asked), author, [k])).get(k)).toBe('valid')
    expect(pageReads(asked)).toEqual([])
    const game = new KeyChecks({ ...IN_GAME_KEY_CHECKS, verify: yes })
    const asked2: Filter[] = []
    expect((await game.status(canonicalLike(held, asked2), author, [k])).get(k)).toBe('valid')
    expect(pageReads(asked2)).toEqual([])
  })

  it('in the game, checked again when its catch-up is due, with no walk kept: found by #b again, still no page of moves', async () => {
    const k = getPublicKey(generateSecretKey())
    const { author, held } = deep(k, [['builder', k], ['b', k]])
    let now = 1_000_000
    const game = new KeyChecks({ ...IN_GAME_KEY_CHECKS, verify: yes, now: () => now })
    expect((await game.status(canonicalLike(held), author, [k])).get(k)).toBe('valid')
    now += IN_GAME_KEY_CHECKS.catchUpMs + 1
    const asked: Filter[] = []
    expect((await game.status(canonicalLike(held, asked), author, [k])).get(k)).toBe('valid')
    expect(pageReads(asked)).toEqual([])
  })

  it('several keys in one #b filter (all 64-hex, so the canonical relay takes it); keys it settles nothing for are looked for as before', async () => {
    const k1 = getPublicKey(generateSecretKey())
    const k2 = getPublicKey(generateSecretKey())
    const author = getPublicKey(generateSecretKey())
    // k1 named with b long ago; k2 named lately the old way (no b), inside the pages.
    const held = [fake(author, at(0) - 5), fake(author, at(0), [['builder', k1], ['b', k1]])]
    for (let i = 1; i <= 12_000; i++) held.push(fake(author, at(i), i === 11_900 ? [['builder', k2]] : []))
    const asked: Filter[] = []
    const got = await keyStatusOn(canonicalLike(held, asked), author, [k1, k2], yes)
    expect(got.get(k1)).toBe('valid')
    expect(got.get(k2)).toBe('valid')
    expect(asked.filter((f) => tagged(f, 'b'))).toEqual([{ kinds: [3333], authors: [author], '#b': [k1, k2], limit: 2 * NAMING_INDEX_PER_KEY }])
    expect(pageReads(asked).length).toBeGreaterThan(0)
  })

  it('the #b question is bounded: the newest namings of each key answer, and a key crowded out of a full answer is asked alone', async () => {
    const busy = getPublicKey(generateSecretKey())
    const quiet = getPublicKey(generateSecretKey())
    const author = getPublicKey(generateSecretKey())
    // quiet named once with b long ago, then RETIRE ALL, then named again with b; busy named with b on 40 recent moves.
    const held = [fake(author, at(0) - 5), fake(author, at(0), [['builder', quiet], ['b', quiet]]), fake(author, at(1), [['builder-retire', 'all'], ['R', 'all']]), fake(author, at(2), [['builder', quiet], ['b', quiet]])]
    for (let i = 3; i <= 20_000; i++) held.push(fake(author, at(i), i > 19_960 ? [['builder', busy], ['b', busy]] : []))
    const asked: Filter[] = []
    const relay = canonicalLike(held, asked)
    const got = await keyStatusOn(relay, author, [busy, quiet], yes)
    expect(got.get(busy)).toBe('valid')
    // Its newest naming (after the `all`) found, so valid: never decided on the older one alone.
    expect(got.get(quiet)).toBe('valid')
    const bAsks = asked.filter((f) => tagged(f, 'b'))
    expect(bAsks).toEqual([
      { kinds: [3333], authors: [author], '#b': [busy, quiet], limit: 2 * NAMING_INDEX_PER_KEY },
      { kinds: [3333], authors: [author], '#b': [quiet], limit: NAMING_INDEX_PER_KEY },
    ])
    // Every answer bounded; no page of moves read.
    for (const f of bAsks) expect((await relay(f)).events.length).toBeLessThanOrEqual(f.limit!)
    expect(pageReads(asked)).toEqual([])
  })

  it('an old naming with no b: the #b filter finds nothing, and the pages find it as before (an empty answer never proves a key unnamed)', async () => {
    const k = getPublicKey(generateSecretKey())
    const author = getPublicKey(generateSecretKey())
    const held = [fake(author, at(0) - 5), fake(author, at(0), [['builder', k]])]
    for (let i = 1; i <= 3_000; i++) held.push(fake(author, at(i)))
    const asked: Filter[] = []
    expect((await keyStatusOn(canonicalLike(held, asked), author, [k], yes)).get(k)).toBe('valid')
    expect(asked.some((f) => tagged(f, 'b'))).toBe(true)
    expect(pageReads(asked).length).toBeGreaterThan(0)
    // Too far back for the pages, with no b: unknown, exactly as before #142 (bug #67 until its device names it again).
    const deepOld = deep(k, [['builder', k]])
    const exhausted = new Set<string>()
    expect((await keyStatusOn(canonicalLike(deepOld.held), deepOld.author, [k], yes, undefined, { exhausted })).get(k)).toBeUndefined()
    expect([...exhausted]).toEqual([k])
  })

  it('a relay that refuses the #b filter: the pages, as before', async () => {
    const k = getPublicKey(generateSecretKey())
    const author = getPublicKey(generateSecretKey())
    const held = [fake(author, at(0) - 5), fake(author, at(0), [['builder', k], ['b', k]])]
    for (let i = 1; i <= 800; i++) held.push(fake(author, at(i)))
    const base = canonicalLike(held)
    const ask: AskRelay = async (f) => (tagged(f, 'b') ? { events: [], trouble: 'closed: error: could not query events' } : base(f))
    expect((await keyStatusOn(ask, author, [k], yes)).get(k)).toBe('valid')
  })

  it('a b tag alone names nothing (only builder names): not valid on it, and void once the pages reach the start', async () => {
    const k = getPublicKey(generateSecretKey())
    const author = getPublicKey(generateSecretKey())
    const held = [fake(author, at(0) - 5), fake(author, at(0), [['b', k]])]
    for (let i = 1; i <= 300; i++) held.push(fake(author, at(i)))
    expect((await keyStatusOn(canonicalLike(held), author, [k], yes)).get(k)).toBe('void')
    // A b for another key beside a builder for this one names this one only.
    const other = getPublicKey(generateSecretKey())
    const held2 = [fake(author, at(0) - 5), fake(author, at(0), [['builder', other], ['b', k]])]
    expect((await keyStatusOn(canonicalLike(held2), author, [k], yes)).get(k)).toBe('void')
  })

  it('a forged naming (its signature fails) counts for nothing, b or not', async () => {
    const sk = generateSecretKey()
    const author = getPublicKey(sk)
    const k = getPublicKey(generateSecretKey())
    const real = move(sk, 1_790_000_000, [['builder', k], ['b', k]])
    // A copy that never went through a signature check (nostr-tools remembers a check on the object itself).
    const forged = { ...JSON.parse(JSON.stringify(real)), sig: '0'.repeat(128) } as NostrEvent
    expect((await keyStatusOn(canonicalLike([forged]), author, [k], verify)).get(k)).not.toBe('valid')
    expect((await keyStatusOn(canonicalLike([real]), author, [k], verify)).get(k)).toBe('valid')
  })

  it('retirement still wins: by name (R), and an `all` after the newest naming, however the naming was found', async () => {
    const k = getPublicKey(generateSecretKey())
    // Retired by name, 50,000 moves after a naming with b.
    const byName = deep(k, [['builder', k], ['b', k]])
    byName.held.push(fake(byName.author, at(50_001), [['builder-retire', k], ['R', k]]))
    expect((await keyStatusOn(canonicalLike(byName.held), byName.author, [k], yes, new Map(), { nearFirstUse: 'after' })).get(k)).toBe('void')
    expect((await new KeyChecks({ verify: yes, nearFirstUse: 'before' }).status(canonicalLike(byName.held), byName.author, [k])).get(k)).toBe('void')
    // RETIRE ALL after the naming: never valid on the #b naming (a later naming without b could exist, so it is looked for).
    const all = deep(k, [['builder', k], ['b', k]])
    all.held.push(fake(all.author, at(50_001), [['builder-retire', 'all'], ['R', 'all']]))
    for (const mode of ['after', 'before'] as const) {
      const got = await keyStatusOn(canonicalLike(all.held), all.author, [k], yes, new Map(), { nearFirstUse: mode })
      expect(got.get(k)).not.toBe('valid')
    }
    // Short enough for the pages to reach the start: void.
    const author = getPublicKey(generateSecretKey())
    const short = [fake(author, at(0) - 5), fake(author, at(0), [['builder', k], ['b', k]]), fake(author, at(1), [['builder-retire', 'all'], ['R', 'all']])]
    expect((await keyStatusOn(canonicalLike(short), author, [k], yes)).get(k)).toBe('void')
    // Named again after the `all`, with b: valid again (§4.4 rule 3), and still found with one filter.
    all.held.push(fake(all.author, at(50_002), [['builder', k], ['b', k]]))
    const asked: Filter[] = []
    expect((await keyStatusOn(canonicalLike(all.held, asked), all.author, [k], yes)).get(k)).toBe('valid')
    expect(pageReads(asked)).toEqual([])
  })

  it('in the game, a retirement by name in the pages kept for the author, written without its R tag, still voids a key found by #b', async () => {
    const k = getPublicKey(generateSecretKey())
    const author = getPublicKey(generateSecretKey())
    const naming = fake(author, at(0), [['builder', k], ['b', k]])
    const retire = fake(author, at(10), [['builder-retire', k]])
    const held = [fake(author, at(0) - 5), naming, retire]
    for (let i = 11; i <= 40; i++) held.push(fake(author, at(i)))
    const walks = new Map<string, AuthorWalk>([[author, { tagged: [retire], newest: at(40), floor: at(0) - 5, floorIds: [], pages: 1, start: true, checkedTo: at(40) }]])
    const got = await keyStatusOn(canonicalLike(held), author, [k], yes, new Map(), { nearFirstUse: 'after', walks, nowS: at(41) })
    expect(got.get(k)).toBe('void')
  })
})
