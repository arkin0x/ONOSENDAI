/**
 * chainBuilderTags.test.ts - the scan of a chain's rows for the actions that
 * name or retire a builder key (chainRows.ts chainBuilderTags), what
 * lib/terrain/builderStatus.ts reads of the signed-in player's own chain
 * instead of paging it on the relay: only those actions, compact or whole,
 * and null for a chain that is not whole back to its spawn. No network.
 */

import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { beforeEach, describe, expect, it } from 'vitest'
import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import { coordToXyz, hexToCoord } from 'cyberspace-core'
import { closeEventDb, withEventDb } from '../connection'
import { chainBuilderTags, flagRows, markSeen, migrateChain, noteFirstSpawn, slimChainRows } from '../chainRows'
import type { Filter } from 'nostr-tools/filter'
import { keyStatusOn, type AskRelay, type AuthorWalk } from '../../terrain/builderStatus'
import { verifyEvent } from 'nostr-tools/pure'
import { eventDbOps } from '../ops'
import { laneOf } from '../lanes'
import { hopTemplate, positionHex, spawnTemplate, type NostrEvent } from '../../events'
import { isSlim } from '../../slimEvent'

const sk = generateSecretKey()
const pk = getPublicKey(sk)
const home = coordToXyz(hexToCoord(pk))
const at = (k: number): { x: bigint; y: bigint; z: bigint } => ({ x: home.x + BigInt(k), y: home.y, z: home.z })
const hex = (n: number, seed: number): string => { let s = ''; let x = seed; while (s.length < n) { x = (x * 1103515245 + 12345) >>> 0; s += x.toString(16).padStart(8, '0') } return s.slice(0, n) }
const CANON = 'wss://relay.onosendai.tech/'
const K1 = getPublicKey(generateSecretKey())
const K2 = getPublicKey(generateSecretKey())

/** A chain of `n` moves; the moves in `extra` carry those tags besides their own. */
function chainOf(n: number, extra: Record<number, string[][]> = {}): NostrEvent[] {
  const out: NostrEvent[] = [finalizeEvent(spawnTemplate(pk, 1_000), sk) as NostrEvent]
  for (let k = 1; k < n; k++) {
    const t = hopTemplate({
      createdAt: 1_000 + k, genesisId: out[0].id, previousId: out[k - 1].id,
      prevCoordHex: k === 1 ? pk : positionHex(at(k - 1), home.plane), to: at(k), plane: home.plane, proofHash: hex(64, k), mn: hex(16, k), mp: hex(8_192, k),
    })
    out.push(finalizeEvent({ ...t, tags: [...t.tags, ...(extra[k] ?? [])] }, sk) as NostrEvent)
  }
  return out
}

/** A chain in rows; the first `onRelay` actions (all by default) taken by the canonical relay and marked seen there. */
async function seeded(chain: NostrEvent[], flagged = true, onRelay: number | ((i: number) => boolean) = chain.length): Promise<void> {
  const sent = chain.filter((_, i) => (typeof onRelay === 'number' ? i < onRelay : onRelay(i))).map((e) => e.id)
  await withEventDb((db) => migrateChain(db, { pubkey: pk, source: { events: chain, published: sent, stats: {}, held: false, savedAt: 1 }, parted: [], from: ['test'] }))
  if (flagged) await withEventDb((db) => flagRows(db, chain))
  await withEventDb((db) => markSeen(db, pk, sent, CANON))
}

beforeEach(() => {
  closeEventDb()
  ;(globalThis as { indexedDB?: IDBFactory }).indexedDB = new IDBFactory()
})

// Writes of whole signed chains through fake-indexeddb: seconds on a busy machine.
describe('chainBuilderTags', { timeout: 60_000 }, () => {
  const extra = { 3: [['builder', K1]], 7: [['builder', K2]], 9: [['builder-retire', K1], ['R', K1]] }

  it('gives only the actions that name or retire a key, in chain order, with the head and the spawn', async () => {
    const chain = chainOf(12, extra)
    await seeded(chain)
    const got = await withEventDb((db) => chainBuilderTags(db, pk, CANON))
    expect(got).not.toBeNull()
    expect(got!.tagged.map((t) => t.event.id)).toEqual([chain[3].id, chain[7].id, chain[9].id])
    expect(got!.tagged.every((t) => t.checked)).toBe(true)
    // Every tag kept, the R tag too: the `#R` questions are answered from them.
    expect(got!.tagged[2].event.tags).toEqual(chain[9].tags)
    expect(got).toMatchObject({ confirmedLength: 12, confirmedId: chain[11].id, confirmedAt: chain[11].created_at, spawnId: chain[0].id, spawnAt: chain[0].created_at, spawnKnownFirst: false })
  })

  it('reads compact rows as kept: every tag but the openings, vouched for by the store', async () => {
    const chain = chainOf(12, extra)
    await seeded(chain)
    const run = await withEventDb((db) => slimChainRows(db, pk, chain.map((e) => e.id), CANON))
    expect(run.slimmed).toBeGreaterThan(0)
    const got = await withEventDb((db) => chainBuilderTags(db, pk, CANON))
    expect(got!.tagged.map((t) => t.event.id)).toEqual([chain[3].id, chain[7].id, chain[9].id])
    expect(got!.tagged.every((t) => isSlim(t.event) && t.checked)).toBe(true)
    expect(got!.tagged[0].event.tags.find((t) => t[0] === 'builder')).toEqual(['builder', K1])
  })

  it('says which whole rows were never checked, for the page to check', async () => {
    const chain = chainOf(12, extra)
    await seeded(chain, false)
    const got = await withEventDb((db) => chainBuilderTags(db, pk, CANON))
    expect(got!.tagged.map((t) => t.checked)).toEqual([false, false, false])
  })

  it('is null with no chain, a chain that does not begin at a spawn, or a link that does not join', async () => {
    expect(await withEventDb((db) => chainBuilderTags(db, pk, CANON))).toBeNull()
    const chain = chainOf(12, extra)
    // Kept from its second action on: not whole back to its spawn.
    await withEventDb((db) => migrateChain(db, { pubkey: pk, source: { events: chain.slice(1), published: [], stats: {}, held: false, savedAt: 1 }, parted: [], from: ['test'] }))
    expect(await withEventDb((db) => chainBuilderTags(db, pk, CANON))).toBeNull()
    closeEventDb()
    ;(globalThis as { indexedDB?: IDBFactory }).indexedDB = new IDBFactory()
    // An action left out in the middle: the next one's `previous` names one not kept.
    await withEventDb((db) => migrateChain(db, { pubkey: pk, source: { events: [...chain.slice(0, 5), ...chain.slice(6)], published: [], stats: {}, held: false, savedAt: 1 }, parted: [], from: ['test'] }))
    expect(await withEventDb((db) => chainBuilderTags(db, pk, CANON))).toBeNull()
  })

  it('reads a chain longer than one batch whole', async () => {
    // Unsigned stand-ins chained by id: the scan reads links and tags, and checks a whole row's id only where it keeps it.
    const chain = chainOf(2, {})
    const spawn = chain[0]
    const rows: NostrEvent[] = [spawn]
    for (let k = 1; k < 2_100; k++) {
      const id = (k).toString(16).padStart(64, '0')
      rows.push({ id, pubkey: pk, kind: 3333, created_at: 1_000 + k, tags: [['A', 'hop'], ['e', spawn.id, '', 'genesis'], ['e', rows[k - 1].id, '', 'previous']], content: '', sig: '' } as NostrEvent)
    }
    await withEventDb((db) => migrateChain(db, { pubkey: pk, source: { events: rows, published: [], stats: {}, held: false, savedAt: 1 }, parted: [], from: ['test'] }))
    // Nothing of it on a relay: nothing confirmed, so null (the relay is read).
    expect(await withEventDb((db) => chainBuilderTags(db, pk, CANON))).toBeNull()
    closeEventDb()
    ;(globalThis as { indexedDB?: IDBFactory }).indexedDB = new IDBFactory()
    await withEventDb((db) => migrateChain(db, { pubkey: pk, source: { events: rows, published: rows.map((e) => e.id), stats: {}, held: false, savedAt: 1 }, parted: [], from: ['test'] }))
    await withEventDb((db) => markSeen(db, pk, rows.map((e) => e.id), CANON))
    expect(await withEventDb((db) => chainBuilderTags(db, pk, CANON))).toMatchObject({ confirmedLength: 2_100, confirmedId: rows[2_099].id, tagged: [] })
  })

  it('stops before the first tagged action the canonical relay is not known to hold (made while LOCAL, held, unsent)', async () => {
    // Sent up to place 8; the retirement at 9 and everything after it only here.
    const chain = chainOf(14, extra)
    await seeded(chain, true, 9)
    const got = await withEventDb((db) => chainBuilderTags(db, pk, CANON))
    expect(got!.tagged.map((t) => t.event.id)).toEqual([chain[3].id, chain[7].id])
    expect(got).toMatchObject({ confirmedLength: 9, confirmedId: chain[8].id, confirmedAt: chain[8].created_at })
    // Seen by another relay only: not the canonical relay's evidence.
    expect(await withEventDb((db) => chainBuilderTags(db, pk, 'wss://elsewhere.example/'))).toBeNull()
  })

  it('an untagged action not yet on the relay ends nothing before it, but is never the confirmed one', async () => {
    const chain = chainOf(14, extra)
    await seeded(chain, true, 12)
    const got = await withEventDb((db) => chainBuilderTags(db, pk, CANON))
    expect(got!.tagged.map((t) => t.event.id)).toEqual([chain[3].id, chain[7].id, chain[9].id])
    expect(got).toMatchObject({ confirmedLength: 12, confirmedId: chain[11].id })
  })

  it('a confirmed naming after an unconfirmed one: cut before the unconfirmed one, and found again by the catch-up', async () => {
    const K3 = getPublicKey(generateSecretKey())
    // Place 5 names K2 and never reached the relay (made while LOCAL); place 9 names K3 and is on the relay, as is all else.
    const chain = chainOf(12, { 3: [['builder', K1]], 5: [['builder', K2]], 9: [['builder', K3]] })
    await seeded(chain, true, (i) => i !== 5)
    const got = await withEventDb((db) => chainBuilderTags(db, pk, CANON))
    expect(got!.tagged.map((t) => t.event.id)).toEqual([chain[3].id])
    expect(got).toMatchObject({ confirmedLength: 5, confirmedId: chain[4].id, confirmedAt: chain[4].created_at })
    // Judged: K3 from the relay's catch-up after place 4, K2 nowhere on the relay, so not valid.
    const held = chain.filter((_, i) => i !== 5)
    const ask: AskRelay = async (f) => ({
      events: held.filter((e) => (!f.until || e.created_at <= f.until) && (!f.since || e.created_at >= f.since)
        && Object.entries(f).every(([k, v]) => !k.startsWith('#') || e.tags.some((t) => t[0] === k[1] && (v as string[]).includes(t[1]))))
        .sort((a, b) => b.created_at - a.created_at).slice(0, f.limit ?? Infinity),
      trouble: null,
    })
    const out = await keyStatusOn(ask, pk, [K1, K2, K3], (e) => verifyEvent(e as never), new Map(), { nearFirstUse: 'after', refresh: true, walks: new Map(), nowS: 1_000 + 20, ownChain: async () => got })
    expect([out.get(K1), out.get(K2), out.get(K3)]).toEqual(['valid', 'void', 'valid'])
  })

  it('says when its spawn was noted to begin the history (META, by pubkey)', async () => {
    const chain = chainOf(6, {})
    await seeded(chain)
    await withEventDb((db) => noteFirstSpawn(db, pk, chain[0].id))
    expect((await withEventDb((db) => chainBuilderTags(db, pk, CANON)))!.spawnKnownFirst).toBe(true)
    await withEventDb((db) => noteFirstSpawn(db, pk, 'f'.repeat(64)))
    expect((await withEventDb((db) => chainBuilderTags(db, pk, CANON)))!.spawnKnownFirst).toBe(false)
  })

  it('fed to keyStatusOn: the same statuses and namings as the relay path on the same signed chain', async () => {
    const K3 = getPublicKey(generateSecretKey())
    const chain = chainOf(16, { ...extra, 12: [['builder', K3]], 14: [['builder-retire', K2]] })
    // Sent up to place 13; the retirement of K2 at 14 only here, so it counts for nobody.
    await seeded(chain, true, 14)
    const held = chain.slice(0, 14)
    const relay = (asked: Filter[]): AskRelay => async (f) => {
      asked.push(f)
      const events = held.filter((e) => (!f.until || e.created_at <= f.until) && (!f.since || e.created_at >= f.since)
        && Object.entries(f).every(([k, v]) => !k.startsWith('#') || e.tags.some((t) => t[0] === k[1] && (v as string[]).includes(t[1]))))
        .sort((a, b) => b.created_at - a.created_at)
      return { events: f.limit ? events.slice(0, f.limit) : events, trouble: null }
    }
    const verify = (e: NostrEvent): boolean => verifyEvent(e as never)
    const nowS = 1_000 + 20
    const check = async (own: boolean) => {
      const named = new Map<string, number>()
      const walks = new Map<string, AuthorWalk>()
      const asked: Filter[] = []
      const local = own ? await withEventDb((db) => chainBuilderTags(db, pk, CANON)) : null
      const out = await keyStatusOn(relay(asked), pk, [K1, K2, K3], verify, named, { nearFirstUse: 'after', refresh: true, walks, nowS, ...(own ? { ownChain: async () => local } : {}) })
      return { out: [...out.entries()].sort(), named: [...named.entries()].sort(), asked }
    }
    const viaRelay = await check(false)
    const viaChain = await check(true)
    expect(viaChain.out).toEqual(viaRelay.out)
    expect(viaChain.named).toEqual(viaRelay.named)
    expect(Object.fromEntries(viaChain.out)).toEqual({ [K1]: 'void', [K2]: 'valid', [K3]: 'valid' })
    expect(viaChain.asked.some((f) => f.limit === 500 && f.since === undefined)).toBe(false)
  })

  it('runs in its own lane: never behind a verdict pass or a check of the rows, nor a commit', () => {
    expect(typeof eventDbOps.chainBuilderTags).toBe('function')
    expect(laneOf('chainBuilderTags')).toBe('scan')
    expect(laneOf('markChainVerdicts')).toBe('background')
    expect(laneOf('checkChainRows')).toBe('background')
  })
})
