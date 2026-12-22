/**
 * terrainBuilderKey.test.ts - the builder key (lib/terrain/builderKey.ts,
 * builderTags.ts), DECK-0009 §4: the tag owed until an action carrying it
 * is on the relay; never on a mined template, never on anything but a
 * movement action, never twice; a fixed template left alone; retirement (with
 * its R tag) owed on the next action with a new key named beside it. Key
 * validity itself is the DECK's vectors (terrainLayer.test.ts).
 *
 * Every key is a throwaway made here.
 */

import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import {
  RENAME_CLEAR_MS, RENAME_OWED_MS, RENAME_RETRY_MS, builderRecord, ensureBuilderKey, forgetBuilderRecords, loadBuilder, namedKey, noteFound, noteRenameClear, noteSigned, noteVoidOnRelay,
  oweRename, owedTags, releaseBuilderDb, renameCandidate, renameOwed, retireStored, waitingIds,
} from '../terrain/builderKey'
import { openTerrainDb } from '../terrain/terrainDb'
import { finalizeEvent } from 'nostr-tools/pure'
import { coordToXyz, hexToCoord } from 'cyberspace-core'
import { buildChain, firstBreak, spawnTemplate, type NostrEvent } from '../events'
import { hopEvent } from './chainFixtures'
import { fixTags, noteActionSigned, owedBuilderTags, withBuilderTags } from '../terrain/builderTags'

let db: IDBDatabase
beforeEach(async () => {
  forgetBuilderRecords()
  ;(globalThis as { indexedDB: IDBFactory }).indexedDB = new IDBFactory()
  db = await openTerrainDb()
})
afterEach(() => { db.close() })

const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 30))

/** This device's key for an identity, made as TERRAIN opens. */
async function madeKey(who: string): Promise<string> {
  await loadBuilder(db, who)
  return (await ensureBuilderKey(who))!.current!
}

const move = (tags: string[][] = []) => ({ kind: 3333, created_at: 1_790_000_000, tags: [['A', 'hop'], ...tags], content: '' })

describe('the builder tag rides on the next movement action', () => {
  it('is owed from the first TERRAIN use until an action carrying it is found on the relay', async () => {
    const me = getPublicKey(generateSecretKey())
    expect(owedBuilderTags(me)).toEqual([])
    const pub = await madeKey(me)
    expect(pub).toMatch(/^[0-9a-f]{64}$/)
    expect(pub).not.toBe(me)
    expect(owedBuilderTags(me)).toEqual([['builder', pub], ['b', pub]])
    // Added to a move, once; a move that has it is left as the same object.
    const t = withBuilderTags(move(), me)
    expect(t.tags).toContainEqual(['builder', pub])
    expect(withBuilderTags(t, me)).toBe(t)
    // Never on another kind, a mined template, or another identity's move.
    const bag = { ...move(), kind: 33330 }
    expect(withBuilderTags(bag, me)).toBe(bag)
    const mined = move([['nonce', '1', '8']])
    expect(withBuilderTags(mined, me)).toBe(mined)
    const other = move()
    expect(withBuilderTags(other, getPublicKey(generateSecretKey()))).toBe(other)
    // Signed: remembered as waiting; still owed until the relay holds one.
    noteActionSigned({ id: 'a'.repeat(64), pubkey: me, kind: 3333, tags: t.tags })
    expect(waitingIds(me)).toEqual(['a'.repeat(64)])
    expect(owedBuilderTags(me)).toEqual([['builder', pub], ['b', pub]])
    expect(namedKey(me)).toBeNull()
    noteFound(me, new Set(['a'.repeat(64)]))
    expect(namedKey(me)?.named).toBe('a'.repeat(64))
    expect(owedBuilderTags(me)).toEqual([])
    expect(withBuilderTags(other, me)).toBe(other)
  })

  it('every naming carries the b index tag beside its builder tag, exactly once, with the same key (§4.2, cyberspace #142)', async () => {
    const me = getPublicKey(generateSecretKey())
    const pub = await madeKey(me)
    // The first naming.
    const first = withBuilderTags(move(), me)
    expect(first.tags.filter((t) => t[0] === 'builder')).toEqual([['builder', pub]])
    expect(first.tags.filter((t) => t[0] === 'b')).toEqual([['b', pub]])
    // Lowercase b: uppercase B is DECK-0001's block height, a different tag to a relay.
    expect(first.tags.some((t) => t[0] === 'B')).toBe(false)
    // A move that carries the builder tag already (a WALK step proved with it) gains only the b beside it, never a second of either.
    const half = withBuilderTags(move([['builder', pub]]), me)
    expect(half.tags.filter((t) => t[0] === 'builder')).toEqual([['builder', pub]])
    expect(half.tags.filter((t) => t[0] === 'b')).toEqual([['b', pub]])
    expect(withBuilderTags(first, me)).toBe(first)
    // The new key named on a retirement's action carries it too; the retired key gets R, never b.
    noteActionSigned({ id: 'd'.repeat(64), pubkey: me, kind: 3333, tags: first.tags })
    noteFound(me, new Set(['d'.repeat(64)]))
    await retireStored(me)
    const fresh = builderRecord(me)!.current!
    const owed = owedTags(builderRecord(me))
    expect(owed.filter((t) => t[0] === 'b')).toEqual([['b', fresh]])
    expect(owed.filter((t) => t[0] === 'builder')).toEqual([['builder', fresh]])
    expect(owed).toContainEqual(['R', pub])
  })

  it('a fixed template is fixed', () => {
    const t = fixTags(move())
    expect(t.tags).toHaveLength(1)
  })

  it('retiring: builder-retire for the old key and builder for a new one, on the same next action', async () => {
    const me = getPublicKey(generateSecretKey())
    const old = await madeKey(me)
    noteActionSigned({ id: 'b'.repeat(64), pubkey: me, kind: 3333, tags: [['builder', old]] })
    noteFound(me, new Set(['b'.repeat(64)]))
    await retireStored(me)
    const rec = builderRecord(me)!
    const fresh = rec.current!
    expect(fresh).not.toBe(old)
    // With the R tag beside the retirement, so relays index it (§4.3).
    expect(owedTags(rec)).toEqual([['builder', fresh], ['b', fresh], ['builder-retire', old], ['R', old]])
    expect(namedKey(me)).toBeNull()
    const t = withBuilderTags(move(), me)
    noteActionSigned({ id: 'c'.repeat(64), pubkey: me, kind: 3333, tags: t.tags })
    noteFound(me, new Set(['c'.repeat(64)]))
    expect(owedTags(builderRecord(me))).toEqual([])
    expect(namedKey(me)?.pub).toBe(fresh)
  })
})


describe('named again when its naming falls behind (bug #67)', () => {
  // The owed tag's windows are read off Date.now() as a move is signed: one clock for the test and the module.
  let clock = 0
  beforeEach(() => { clock = 1_800_000_000_000; vi.spyOn(Date, 'now').mockImplementation(() => clock) })
  afterEach(() => { vi.restoreAllMocks() })

  /** A key named on the relay by an action made at `at`. */
  async function namedAt(me: string, at = 1_790_000_000): Promise<string> {
    const pub = await madeKey(me)
    noteSigned({ id: '1'.repeat(64), pubkey: me, kind: 3333, created_at: at, tags: [['builder', pub]] } as never)
    noteFound(me, new Set(['1'.repeat(64)]))
    return pub
  }

  it('is owed only when asked, on the next move once, then waits to be found; found, its date moves on', async () => {
    const me = getPublicKey(generateSecretKey())
    const pub = await namedAt(me)
    expect(namedKey(me)?.namedAt).toBe(1_790_000_000)
    // Never owed on its own: only checkRename (store/terrainShare.ts) asks, when the naming fell behind.
    expect(owedTags(builderRecord(me))).toEqual([])
    const t0 = clock
    expect(renameCandidate(me, t0)?.pub).toBe(pub)
    expect(oweRename(me, pub, t0)).toBe(true)
    expect(renameCandidate(me, t0)).toBeNull()
    expect(owedTags(builderRecord(me))).toEqual([['builder', pub], ['b', pub]])
    // Asked twice in a period: still one tag owed, on one move.
    expect(oweRename(me, pub, t0)).toBe(false)
    const t = withBuilderTags(move(), me)
    expect(t.tags.filter((x) => x[0] === 'builder')).toEqual([['builder', pub]])
    noteSigned({ id: '2'.repeat(64), pubkey: me, kind: 3333, created_at: 1_790_100_000, tags: t.tags } as never, t0 + 1)
    // The next move carries nothing: one naming again a period, never a loop.
    expect(owedTags(builderRecord(me))).toEqual([])
    expect(withBuilderTags(move(), me).tags).toHaveLength(1)
    expect(waitingIds(me)).toEqual(['2'.repeat(64)])
    // Not owed again while the relay may still be about to show it; publishing never waits for it.
    expect(renameCandidate(me, t0 + RENAME_RETRY_MS - 1)).toBeNull()
    expect(namedKey(me)?.pub).toBe(pub)
    noteFound(me, new Set(['2'.repeat(64)]))
    expect(namedKey(me)?.named).toBe('2'.repeat(64))
    expect(namedKey(me)?.namedAt).toBe(1_790_100_000)
    expect(waitingIds(me)).toEqual([])
    // Found: still one naming again a RENAME_RETRY_MS at most, whatever the relay answers after (review of #1254).
    expect(renameCandidate(me, t0 + 2)).toBeNull()
    expect(renameCandidate(me, t0 + 1 + RENAME_RETRY_MS)?.pub).toBe(pub)
  })

  it('a naming again the relay never shows is owed again only after RENAME_RETRY_MS', async () => {
    const me = getPublicKey(generateSecretKey())
    const pub = await namedAt(me)
    oweRename(me, pub, clock)
    noteSigned({ id: '3'.repeat(64), pubkey: me, kind: 3333, created_at: 1_790_100_000, tags: [['builder', pub]] } as never, clock)
    expect(renameCandidate(me, clock + RENAME_RETRY_MS - 1)).toBeNull()
    expect(renameCandidate(me, clock + RENAME_RETRY_MS)?.pub).toBe(pub)
  })

  it('the tag goes on a move only within RENAME_CLEAR_MS of the relay showing no retirement, and an owed one lapses unsigned', async () => {
    const me = getPublicKey(generateSecretKey())
    const pub = await namedAt(me)
    oweRename(me, pub, clock)
    expect(renameOwed(me, clock)?.pub).toBe(pub)
    clock += RENAME_CLEAR_MS
    // Owed, but no clear look lately: nothing goes on the move, and the layers still wait.
    expect(owedTags(builderRecord(me))).toEqual([])
    expect(withBuilderTags(move(), me).tags).toHaveLength(1)
    expect(renameOwed(me, clock)?.pub).toBe(pub)
    noteRenameClear(me, pub, clock)
    expect(owedTags(builderRecord(me))).toEqual([['builder', pub], ['b', pub]])
    // Unsigned for RENAME_OWED_MS: lapsed, nothing owed or held, decided afresh.
    clock += RENAME_OWED_MS
    expect(owedTags(builderRecord(me))).toEqual([])
    expect(renameOwed(me, clock)).toBeNull()
    expect(renameCandidate(me, clock)?.pub).toBe(pub)
  })

  it('a key the relay shows retired is never named again, nor asked about again', async () => {
    const me = getPublicKey(generateSecretKey())
    const pub = await namedAt(me)
    oweRename(me, pub, clock)
    noteVoidOnRelay(me, pub, 'f'.repeat(64))
    expect(owedTags(builderRecord(me))).toEqual([])
    expect(renameOwed(me, clock)).toBeNull()
    expect(renameCandidate(me, clock + RENAME_RETRY_MS + RENAME_OWED_MS)).toBeNull()
    expect(oweRename(me, pub, clock)).toBe(false)
  })

  it('an owed naming again is never carried over a load (it is decided afresh, retirements read again)', async () => {
    const me = getPublicKey(generateSecretKey())
    const pub = await namedAt(me)
    oweRename(me, pub, clock)
    expect(owedTags(builderRecord(me))).toEqual([['builder', pub], ['b', pub]])
    await settle()
    forgetBuilderRecords()
    const rec = await loadBuilder(db, me)
    expect(rec?.current).toBe(pub)
    expect(namedKey(me)?.namedAt).toBe(1_790_000_000)
    expect(owedTags(rec)).toEqual([])
    expect(renameOwed(me, clock)).toBeNull()
  })

  it('with no database at hand nothing is retired, and what is learned meanwhile is stored once there is one', async () => {
    const me = getPublicKey(generateSecretKey())
    const pub = await namedAt(me)
    await settle()
    releaseBuilderDb(me, db)
    expect(await retireStored(me)).toBeNull()
    expect(builderRecord(me)?.keys).toHaveLength(1)
    noteVoidOnRelay(me, pub, 'f'.repeat(64))
    await loadBuilder(db, me)
    await settle()
    forgetBuilderRecords()
    expect((await loadBuilder(db, me))?.keys).toMatchObject([{ pub, named: '1'.repeat(64), voidOnRelay: 'f'.repeat(64) }])
  })

  it('never for a retired key, nor one not named yet', async () => {
    const me = getPublicKey(generateSecretKey())
    const fresh = await madeKey(me)
    // Not named: the first naming is owed as ever, and no naming again.
    expect(oweRename(me, fresh, 1)).toBe(false)
    expect(renameCandidate(me, 1)).toBeNull()
    const old = await namedAt(me)
    await retireStored(me)
    expect(oweRename(me, old, 1)).toBe(false)
    const rec = builderRecord(me)!
    // Only the retirement and the new key's first naming: the old key is never named again.
    expect(owedTags(rec).filter((t) => t[0] === 'builder' && t[1] === old)).toEqual([])
    // A key owed again and then retired is never named again either.
    const me2 = getPublicKey(generateSecretKey())
    const k2 = await namedAt(me2)
    oweRename(me2, k2, 1)
    await retireStored(me2)
    expect(owedTags(builderRecord(me2)).filter((t) => t[0] === 'builder' && t[1] === k2)).toEqual([])
  })

  it('a move carrying the naming again is as valid a link in the chain as the same move without it (§4.5)', async () => {
    const sk = generateSecretKey()
    const me = getPublicKey(sk)
    const pub = await namedAt(me)
    oweRename(me, pub, clock)
    const spawn = finalizeEvent(spawnTemplate(me, 1_000), sk) as unknown as NostrEvent
    const home = coordToXyz(hexToCoord(me))
    const to = { x: home.x + 1n, y: home.y, z: home.z }
    const plain = hopEvent({ pubkey: me, createdAt: 1_010, genesisId: spawn.id, previousId: spawn.id, c: me, to, plane: home.plane })
    const tagged = { ...plain, ...withBuilderTags(plain, me) }
    expect(tagged.tags).toContainEqual(['builder', pub])
    expect(tagged.tags).toContainEqual(['b', pub])
    const withTag = buildChain([spawn, tagged])
    const without = buildChain([spawn, plain])
    expect(firstBreak(withTag)).toBe(firstBreak(without))
    expect(withTag.map((r) => [r.type, r.breaks ?? null])).toEqual(without.map((r) => [r.type, r.breaks ?? null]))
    expect(withTag[1].breaks ?? null).toBeNull()
  })
})

describe('two tabs of one device', () => {
  type Tab = typeof import('../terrain/builderKey')
  /** Another tab: its own copy of what a page holds, over the same storage. */
  async function tab(): Promise<Tab & { me: string; stored: () => Promise<{ current: string; retired: string[]; keys: string[] }> }> {
    vi.resetModules()
    const m = await import('../terrain/builderKey')
    const d = await openTerrainDb()
    tabs.push(d)
    await m.loadBuilder(d, me)
    return { ...m, me, stored: async () => {
      vi.resetModules()
      const rec = (await (await import('../terrain/builderKey')).loadBuilder(d, me))!
      return { current: rec.current!, retired: rec.keys.filter((k) => k.retire).map((k) => k.pub), keys: rec.keys.map((k) => k.pub) }
    } }
  }
  let me = ''
  let tabs: IDBDatabase[] = []
  beforeEach(() => { me = getPublicKey(generateSecretKey()); tabs = [] })
  afterEach(() => { for (const d of tabs) d.close() })
  const names = (m: Tab, pub: string, id: string): void => {
    m.noteSigned({ id: id.repeat(64), pubkey: me, created_at: 1_790_000_000, tags: [['builder', pub]] })
    m.noteFound(me, new Set([id.repeat(64)]))
  }

  it('both open before the first key is made: one key, and both use it', async () => {
    const a = await tab(), b = await tab()
    const [ka, kb] = await Promise.all([a.ensureBuilderKey(me), b.ensureBuilderKey(me)])
    expect(kb!.current).toBe(ka!.current)
    expect(b.builderRecord(me)!.keys).toEqual(a.builderRecord(me)!.keys)
    expect(await a.stored()).toEqual({ current: ka!.current, retired: [], keys: [ka!.current] })
  })

  it('a key not stored yet signs nothing, even once a move naming it is on the relay', async () => {
    const a = await tab()
    const making = a.ensureBuilderKey(me)
    const pub = a.builderRecord(me)!.current!
    names(a, pub, '1')
    expect(a.namedKey(me)).toBeNull()
    await making
    expect(a.namedKey(me)?.pub).toBe(pub)
  })

  it('RETIRE in one, then the other stores something: the retirement and the new key stay, and the other uses the new key', async () => {
    const a = await tab()
    const old = (await a.ensureBuilderKey(me))!.current!
    names(a, old, '1')
    await settle()
    const b = await tab()
    expect(b.namedKey(me)?.pub).toBe(old)
    const fresh = (await a.retireStored(me))!.current!
    names(a, fresh, '2')
    await settle()
    let told = 0
    b.onBuilderChange(() => { told++ })
    b.noteNamedAt(me, old, 1_790_000_001)
    await settle()
    expect(await a.stored()).toEqual({ current: fresh, retired: [old], keys: [old, fresh] })
    expect(b.namedKey(me)?.pub).toBe(fresh)
    // Once for what it learned, once for the key it moved to.
    expect(told).toBe(2)
  })

  it('RETIRE in both at once: no key is lost, and both end on one', async () => {
    const a = await tab()
    const old = (await a.ensureBuilderKey(me))!.current!
    await settle()
    const b = await tab()
    const [ra, rb] = await Promise.all([a.retireStored(me), b.retireStored(me)])
    const made = [ra!.current!, rb!.current!]
    const kept = await a.stored()
    expect([...kept.keys].sort()).toEqual([old, ...new Set(made)].sort())
    expect(kept.retired).toContain(old)
    expect(kept.keys.filter((k) => !kept.retired.includes(k))).toEqual([kept.current])
    await Promise.all([a.rereadBuilder(me), b.rereadBuilder(me)])
    expect([a.builderRecord(me)!.current, b.builderRecord(me)!.current]).toEqual([kept.current, kept.current])
  })
})
