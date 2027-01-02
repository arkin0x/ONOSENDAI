/**
 * designsSync.test.ts: your own blueprint designs on every device (owner, 2027-01-01: "I have 3 blueprints I designed,
 * but I designed them on another device I think, but they don't show up under 'My Designs' even though the author is
 * 'by you'"). A record you signed, read from the relays with no card on this device, is kept in MY DESIGNS; someone
 * else's is not; a design held already (made here, or found) is never listed twice; one deleted here stays deleted; and
 * the arrangement and key your private designs record carries make a design from elsewhere read as one made here.
 * Nothing is published: the relay is a stub that only answers.
 */
import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import type { Filter } from 'nostr-tools/filter'
import type { NostrEvent } from '../../lib/events'
import { BLUEPRINT_RECORD_KIND, lookupOf, recordTemplate, sheetShape, type Arrangement, type Sheet } from '../../lib/blueprint/format'
import { makerSecret } from '../../lib/blueprint/make'
import type { BlueprintCard } from '../../lib/blueprint/blueprintDb'
import { tabOf } from '../../hud/blueprint/BlueprintsModal'
import { useBlueprints } from '../useBlueprints'
import { useCyberspace } from '../useCyberspace'
import { DESIGN_RULES, designsAdoptNow, designsLocal, mergeDesignMarks, readDesignMark, readOwnDesigns, setDesignsDeps, type DesignMark } from '../designsSync'

const B = () => useBlueprints.getState()

/** Two blocks side by side: a Gridstone and a Glowcore. */
const ARR: Arrangement = { size: [2, 1, 1], cells: Uint16Array.from([1, 42]) }

let sk: Uint8Array = new Uint8Array()
let me = ''
let was = useCyberspace.getState().identity
let clock = 1_000_000

/** A signed record for `lookup`: the Glowcore alone shown. */
function record(title: string, signer: Uint8Array, lookup: string, createdAt = 1_795_000_000): NostrEvent {
  const sheet: Sheet = { ...sheetShape(ARR, (i) => i === 1), lock: 'standard', prize: { reveal: 'silhouette', views: { iso: 'data:image/png;base64,AAAA' } } }
  return finalizeEvent(recordTemplate({ lookup, sheet, sealed: 'AAAA', title, createdAt }), signer) as NostrEvent
}

/** A design's key and the lookup it makes. */
async function design(seed: number): Promise<{ key: Uint8Array; lookup: string }> {
  const key = new Uint8Array(32).fill(seed)
  return { key, lookup: await lookupOf(key) }
}

/** The relay: answers with `events` (filtered as a relay would), records every question. */
function relayWith(events: NostrEvent[]): Filter[] {
  const asked: Filter[] = []
  setDesignsDeps({
    live: () => true,
    now: () => (clock += 120_000),
    query: async (f) => { asked.push(f); return events.filter((e) => (!f.kinds || f.kinds.includes(e.kind)) && (!f.authors || f.authors.includes(e.pubkey))) },
  })
  return asked
}

async function loadFresh(): Promise<void> {
  await B().load(me)
  expect(B().loadedFor).toBe(me)
}

beforeEach(async () => {
  ;(globalThis as { indexedDB?: unknown }).indexedDB = new IDBFactory()
  was = useCyberspace.getState().identity
  sk = generateSecretKey()
  me = getPublicKey(sk)
  useCyberspace.setState({ identity: { ...was, pubkey: me } })
  useBlueprints.setState({ owner: '', loadedFor: '', cards: [], gone: new Map(), toys: [], fresh: new Set() })
})
afterEach(() => {
  useBlueprints.setState({ owner: '', loadedFor: '', cards: [], gone: new Map(), toys: [] })
  useCyberspace.setState({ identity: was })
  setDesignsDeps({ live: () => false, query: async () => [] })
})

describe('your designs from another device', () => {
  it('a record you signed, with no card on this device, is kept in MY DESIGNS; someone else\'s is not', async () => {
    await loadFresh()
    const a = await design(1), b = await design(2)
    const mine = record('Snowman', sk, a.lookup)
    const theirs = record('Not Mine', generateSecretKey(), b.lookup)
    const asked = relayWith([mine, theirs])
    expect(await readOwnDesigns(me, true)).toBe(1)
    // Only your own records are asked for, by kind and author.
    expect(asked).toEqual([{ kinds: [BLUEPRINT_RECORD_KIND], authors: [me], limit: 500 }])
    expect(B().cards.map((c) => c.record.id)).toEqual([mine.id])
    const card = B().cards[0]!
    expect(card).toMatchObject({ rowKey: `${me}/${mine.id}`, owner: me, lookup: a.lookup, source: 'made', published: true, at: mine.created_at })
    expect(card.secret).toBeUndefined()
    expect(tabOf(card)).toBe('mine')
    // Kept on the device: read again after a reload.
    useBlueprints.setState({ owner: '', loadedFor: '', cards: [] })
    await loadFresh()
    expect(B().cards.map((c) => c.record.id)).toEqual([mine.id])
  })

  it('someone else\'s record handed over anyway is not kept', async () => {
    await loadFresh()
    const b = await design(2)
    expect(B().adoptOwn(me, [record('Not Mine', generateSecretKey(), b.lookup)], new Map())).toBe(0)
    expect(B().cards).toEqual([])
  })

  it('nothing is asked before this identity\'s cards are read, nor while LOCAL', async () => {
    const a = await design(1)
    const asked = relayWith([record('Snowman', sk, a.lookup)])
    expect(await readOwnDesigns(me, true)).toBe(0)
    await loadFresh()
    setDesignsDeps({ live: () => false })
    expect(await readOwnDesigns(me, true)).toBe(0)
    expect(asked).toEqual([])
    expect(B().cards).toEqual([])
  })

  it('no second row when the design is also made here: the same record, or a newer one of it', async () => {
    await loadFresh()
    const a = await design(1)
    const rec = record('Snowman', sk, a.lookup)
    B().addMade({ lookup: a.lookup, record: rec, secret: makerSecret(ARR, a.key), prizeKind: 'sno', published: true })
    const newer = record('Snowman', sk, a.lookup, rec.created_at + 60)
    relayWith([rec, newer])
    expect(await readOwnDesigns(me, true)).toBe(0)
    expect(B().cards).toHaveLength(1)
    expect(B().cards[0]).toMatchObject({ record: { id: rec.id }, source: 'made' })
  })

  it('your design found in the world is in MY DESIGNS, once, even when its record is on the relays too', async () => {
    await loadFresh()
    const a = await design(1)
    const rec = record('Christmas Wreath', sk, a.lookup)
    const held: BlueprintCard = { rowKey: `${me}/${rec.id}`, owner: me, lookup: a.lookup, record: rec, source: 'found', at: 5 }
    useBlueprints.setState({ cards: [held] })
    expect(tabOf(held)).toBe('mine')
    // Someone else's found card stays where it was.
    const other = record('Pocket Cipher', generateSecretKey(), (await design(3)).lookup)
    expect(tabOf({ rowKey: `${me}/${other.id}`, owner: me, lookup: 'x', record: other, source: 'found' })).not.toBe('mine')
    relayWith([rec])
    expect(await readOwnDesigns(me, true)).toBe(0)
    expect(B().cards).toHaveLength(1)
  })

  it('one you deleted on this device is not brought back from the relays', async () => {
    await loadFresh()
    const a = await design(1)
    const rec = record('Santa Hat', sk, a.lookup)
    relayWith([rec])
    await readOwnDesigns(me, true)
    const rowKey = B().cards[0]!.rowKey
    B().archive(rowKey, true)
    expect('card' in B().remove(rowKey)).toBe(true)
    expect(await readOwnDesigns(me, true)).toBe(0)
    expect(B().cards).toEqual([])
  })
})

describe('the private designs record', () => {
  it('carries each design made here with its arrangement and key, and gives them to the same design on another device', async () => {
    // Device one: made there (its cards only in memory, so this device's database stays empty for device two).
    const a = await design(7)
    const rec = record('Snowman', sk, a.lookup)
    const madeThere: BlueprintCard = { rowKey: `${me}/${rec.id}`, owner: me, lookup: a.lookup, record: rec, source: 'made', at: 9, secret: makerSecret(ARR, a.key), prizeKind: 'sno', published: true }
    useBlueprints.setState({ owner: me, loadedFor: me, cards: [madeThere] })
    const out = designsLocal(me)
    expect(Object.keys(out)).toEqual(['bd'])
    expect(out.bd![a.lookup]).toEqual({ i: rec.id, c: makerSecret(ARR, a.key).cells, s: [2, 1, 1], k: makerSecret(ARR, a.key).key, p: true, q: 'sno' })
    // Nothing a tag or plain text could show: the section is only ever sealed (selfRecordSync), and no lookup is in its keys but the design's.

    // Device two: a fresh device, the same identity. Its record arrives from the relays, then the arrangement from the record.
    useBlueprints.setState({ owner: '', loadedFor: '', cards: [], gone: new Map() })
    await loadFresh()
    expect(B().cards).toEqual([])
    relayWith([rec])
    await readOwnDesigns(me, true)
    expect(B().cards[0]!.secret).toBeUndefined()
    await designsAdoptNow(me, out)
    const card = B().cards[0]!
    expect(B().cards).toHaveLength(1)
    expect(card).toMatchObject({ source: 'made', prizeKind: 'sno', secret: makerSecret(ARR, a.key) })
  })

  it('a key that does not make its lookup is not taken', async () => {
    await loadFresh()
    const a = await design(7), wrong = await design(8)
    const rec = record('Snowman', sk, a.lookup)
    relayWith([rec])
    await readOwnDesigns(me, true)
    await designsAdoptNow(me, { bd: { [a.lookup]: { i: rec.id, ...pick(makerSecret(ARR, wrong.key)) } } })
    expect(B().cards[0]!.secret).toBeUndefined()
  })

  it('reads only what fits its box, and merges either way round to the same, published if either was', () => {
    const s = makerSecret(ARR, new Uint8Array(32).fill(1))
    const base = { i: 'a'.repeat(64), ...pick(s) }
    expect(readDesignMark(base)).toEqual(base)
    expect(readDesignMark({ ...base, s: [3, 1, 1] })).toBeNull()
    expect(readDesignMark({ ...base, k: 'zz' })).toBeNull()
    expect(readDesignMark({ ...base, s: [17, 1, 1] })).toBeNull()
    const one: DesignMark = { ...base, p: false }, two: DesignMark = { ...base, i: 'b'.repeat(64), p: true, q: 'sno' }
    const ab = mergeDesignMarks(one, two), ba = mergeDesignMarks(two, one)
    expect(ab).toEqual(ba)
    expect(ab.p).toBe(true)
    expect(mergeDesignMarks(ab, ab)).toEqual(ab)
    expect(Object.keys(DESIGN_RULES)).toEqual(['bd'])
  })
})

function pick(s: { cells: string; key: string; size: [number, number, number] }): { c: string; k: string; s: [number, number, number] } {
  return { c: s.cells, k: s.key, s: s.size }
}

vi.setConfig({ testTimeout: 20_000 })
