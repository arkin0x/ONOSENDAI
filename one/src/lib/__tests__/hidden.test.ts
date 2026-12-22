/**
 * hidden.test.ts - the bag model: signed inner events, encrypted to a region
 * as one addressable envelope, come back only to that region, verify, and
 * dispatch by kind. Many items share one bag.
 */

import { describe, it, expect } from 'vitest'
import { unreadableTitle } from '../../hud/DiscoveredPanel'
import { auroraTemplate } from '../aurora/auroraEntry'
import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import { bytesToHex } from '../events'
import { encryptForRegion, regionKeyAt } from '../shardCrypto'
import { newShard, type ShardModel } from 'sno-core/shards'
import {
  HIDDEN_KIND,
  bagInners,
  bagReading,
  bagSettingsOf,
  bagTemplate,
  heightHint,
  messageInnerTemplate,
  shardInnerTemplate,
  shardRefusal,
  BagUnreadable,
  unbag,
} from '../hidden'

const sk = generateSecretKey()
const pk = getPublicKey(sk)
const other = generateSecretKey()
const at = { x: 90_000n, y: 4_000n, z: 71n }
const shard: ShardModel = { ...newShard('relic'), mode: 'points', unit: 4, vertices: [{ p: [0, 0, 0], c: [1, 0, 0] }, { p: [1, 2, 3], c: [0, 1, 1] }], faces: [] }

const rk = regionKeyAt(at, 6, 20)

async function bag(inners: ReturnType<typeof finalizeEvent>[], key = rk.key): Promise<ReturnType<typeof finalizeEvent>> {
  return finalizeEvent(await bagTemplate(inners, key, rk.lookupId, 6, 100), sk)
}

describe('the envelope (spec 8.6)', () => {
  it('is kind 33330, keyed by d = lookup_id, with encrypted, version and H', async () => {
    const outer = await bagTemplate([finalizeEvent(shardInnerTemplate(shard, at, 0, 1), sk)], rk.key, rk.lookupId, 6, 100)
    expect(outer.kind).toBe(HIDDEN_KIND)
    expect(outer.tags.find((t) => t[0] === 'd')).toEqual(['d', rk.lookupId])
    expect(outer.tags.find((t) => t[0] === 'encrypted')?.[1]).toBe('aes-256-gcm')
    expect(outer.tags.find((t) => t[0] === 'H')).toEqual(['H', '6'])
    // Never the NIP-29 group tag.
    expect(outer.tags.some((t) => t[0] === 'h')).toBe(false)
    // No NIP-70 protected tag.
    expect(outer.tags.some((t) => t[0] === '-')).toBe(false)
  })
})

describe('the height tag: H, read with a fallback to a legacy h (spec 8.6)', () => {
  const ev = (...height: string[][]) => ({ tags: [['d', rk.lookupId], ['version', '2'], ...height] })

  it('reads H', () => {
    expect(heightHint(ev(['H', '6']))).toBe(6)
  })

  it('reads a legacy h when there is no H', () => {
    expect(heightHint(ev(['h', '7']))).toBe(7)
  })

  it('reads H alone when both are present, whatever h says', () => {
    expect(heightHint(ev(['h', '7'], ['H', '6']))).toBe(6)
    expect(heightHint(ev(['H', '6'], ['h', '7']))).toBe(6)
    // H wins even when it is malformed: the bag then states no height.
    expect(heightHint(ev(['H', '06'], ['h', '7']))).toBeNull()
    expect(heightHint(ev(['H'], ['h', '7']))).toBeNull()
  })

  it('states no height when there is neither', () => {
    expect(heightHint(ev())).toBeNull()
  })

  it('states no height when the tag it reads appears more than once', () => {
    expect(heightHint(ev(['H', '6'], ['H', '6']))).toBeNull()
    expect(heightHint(ev(['h', '7'], ['h', '7']))).toBeNull()
  })

  it('a bag that said its height with h is rewritten with H', async () => {
    const ct = await encryptForRegion(rk.key, JSON.stringify([m0()]))
    const old = finalizeEvent({ kind: HIDDEN_KIND, created_at: 100, content: '', tags: [['d', rk.lookupId], ['encrypted', 'aes-256-gcm', ct], ['version', '2'], ['h', '6']] }, sk)
    const settings = bagSettingsOf(old, 6, { cashu: 0, nft: 0 })
    expect(settings.heightTag).toBe(true)
    const items = await unbag(old, rk.key)
    expect(items[0].height).toBe(6)
    const next = await bagTemplate(await bagInners(old, rk.key), rk.key, rk.lookupId, 6, 101, HIDDEN_KIND, settings)
    expect(next.tags).toContainEqual(['H', '6'])
    expect(next.tags.some((t) => t[0] === 'h')).toBe(false)
  })
})

describe('unbag', () => {
  it('returns every item, with its own coordinate, author and kind', async () => {
    const s = finalizeEvent(shardInnerTemplate(shard, at, 0, 1), sk)
    const m = finalizeEvent(messageInnerTemplate('meet at the black sun', { ...at, x: at.x + 1n }, 1, 2), sk)
    const outer = await bag([s, m])
    const items = await unbag(outer, rk.key)
    expect(items).toHaveLength(2)
    const shardItem = items.find((i) => i.type === 'shard')!
    const msgItem = items.find((i) => i.type === 'message')!
    expect(shardItem.eventId).toBe(s.id)
    expect(shardItem.bagId).toBe(outer.id)
    expect(shardItem.author).toBe(pk)
    expect(shardItem.at).toEqual(at)
    expect(shardItem.shard!.vertices).toEqual(shard.vertices)
    expect(msgItem.text).toBe('meet at the black sun')
    expect(msgItem.plane).toBe(1)
    expect(msgItem.at.x).toBe(at.x + 1n)
    // Each find carries the event it was made of and the key that opened it,
    // so a find of your own can become a deployment on this device.
    expect(shardItem.inner).toEqual(s)
    expect(msgItem.inner).toEqual(m)
    expect(msgItem.keyHex).toBe(bytesToHex(rk.key))
  })

  it('stays shut to the wrong region, and says so rather than reading as empty', async () => {
    const outer = await bag([finalizeEvent(shardInnerTemplate(shard, at, 0, 1), sk)])
    const wrong = regionKeyAt({ ...at, x: at.x + (1n << 6n) }, 6, 20).key
    await expect(unbag(outer, wrong)).rejects.toBeInstanceOf(BagUnreadable)
  })

  it('drops an item signed by someone other than the wrapper, keeps the rest', async () => {
    const mine = finalizeEvent(shardInnerTemplate(shard, at, 0, 1), sk)
    const theirs = finalizeEvent(messageInnerTemplate('not mine', at, 0, 2), other)
    const outer = await bag([mine, theirs])
    const items = await unbag(outer, rk.key)
    expect(items).toHaveLength(1)
    expect(items[0].eventId).toBe(mine.id)
  })

  it('drops a tampered inner, keeps the rest', async () => {
    const good = finalizeEvent(messageInnerTemplate('real', at, 0, 1), sk)
    const inner = finalizeEvent(messageInnerTemplate('real', at, 0, 2), sk)
    const tampered = { ...inner, content: 'forged' }
    const outer = await bag([good, tampered])
    const items = await unbag(outer, rk.key)
    expect(items.map((i) => i.eventId)).toEqual([good.id])
  })
})

describe('bagInners (rebuild source)', () => {
  it('returns the verified inner events for the author', async () => {
    const s = finalizeEvent(shardInnerTemplate(shard, at, 0, 1), sk)
    const m = finalizeEvent(messageInnerTemplate('two', at, 0, 2), sk)
    const outer = await bag([s, m])
    const inners = await bagInners(outer, rk.key)
    expect(inners.map((e) => e.id).sort()).toEqual([s.id, m.id].sort())
  })
})

describe('shardRefusal: why no reader could open a shard', () => {
  const vertex = (i: number): ShardModel['vertices'][number] => ({ p: [i % 16, Math.floor(i / 16) % 16, Math.floor(i / 256)], c: [1, 1, 1] })
  const withCounts = (v: number, f: number): ShardModel => ({
    ...newShard('floor'),
    vertices: Array.from({ length: v }, (_, i) => vertex(i)),
    faces: Array.from({ length: f }, (_, i) => [i % Math.max(1, v), (i + 1) % Math.max(1, v), (i + 2) % Math.max(1, v)] as [number, number, number]),
  })

  it('has no size in it: 516 vertices and 1,025 faces are shards like any other (DECK-0003 §1.8, 2026-09-24)', () => {
    expect(shardRefusal(withCounts(516, 258))).toBeNull()
    expect(shardRefusal(withCounts(12, 1025))).toBeNull()
    expect(shardRefusal(withCounts(3000, 6000))).toBeNull()
  })
  it('is silent for a shard every reader accepts, and plain about an empty one', () => {
    expect(shardRefusal(withCounts(3, 1))).toBeNull()
    expect(shardRefusal(withCounts(0, 0))).toBe('This shard has no vertices and places nothing.')
  })
  it('catches what the reader would refuse for any other reason', () => {
    const broken: ShardModel = { ...withCounts(3, 1), faces: [[0, 1, 7]] }
    expect(shardRefusal(broken)).toMatch(/refuses this shard/)
  })
})

describe('what opening a bag found (spec 7.6: the reader is told)', () => {
  it('counts the entries this client could not read', async () => {
    const m = finalizeEvent(messageInnerTemplate('readable', at, 1, 2), sk)
    const odd = finalizeEvent({ kind: 9999, created_at: 3, content: 'a kind this client does not know', tags: [] }, sk)
    const outer = await bag([m, odd])
    expect(await unbag(outer, rk.key)).toHaveLength(1)
    expect(bagReading(outer.id)).toEqual({ entries: 2, readable: 1, opaque: false })
  })

  it('notes an opaque payload, and leaves no reading for a key that did not open the bag', async () => {
    const ct = await encryptForRegion(rk.key, 'just some text, not a list')
    const outer = finalizeEvent({ kind: HIDDEN_KIND, created_at: 100, content: '', tags: [['d', rk.lookupId], ['encrypted', 'aes-256-gcm', ct], ['version', '2'], ['h', '6']] }, sk)
    await expect(unbag(outer, rk.key)).rejects.toBeInstanceOf(BagUnreadable)
    expect(bagReading(outer.id)).toEqual({ entries: 0, readable: 0, opaque: true })
    const wrong = regionKeyAt({ ...at, x: at.x + 5000n }, 6, 20)
    const sealed = await bag([m0()])
    await expect(unbag(sealed, wrong.key)).rejects.toBeInstanceOf(BagUnreadable)
    expect(bagReading(sealed.id)).toBeUndefined()
  })
})

function m0(): ReturnType<typeof finalizeEvent> {
  return finalizeEvent(messageInnerTemplate('sealed away', at, 1, 2), sk)
}

describe('an Aurora in an opened bag (DECK-0010 §8.8): read for the sky, never called unreadable', () => {
  const rk12 = regionKeyAt(at, 12, 20)
  const bag12 = async (inners: ReturnType<typeof finalizeEvent>[], height = 12): Promise<ReturnType<typeof finalizeEvent>> =>
    finalizeEvent(await bagTemplate(inners, rk12.key, rk12.lookupId, height, 100), sk)
  const aurora = (out = false): ReturnType<typeof finalizeEvent> => finalizeEvent(auroraTemplate({ at, plane: 0, color: '#3a2fd0', placed: 50, createdAt: 60, out }), sk)

  it('a standing one is said as an Aurora, and no empty mark is due', async () => {
    const outer = await bag12([aurora()])
    expect(await unbag(outer, rk12.key)).toHaveLength(0)
    expect(bagReading(outer.id)).toEqual({ entries: 1, readable: 1, opaque: false, auroras: 1 })
    expect(unreadableTitle(outer.id)).toBe("Opened: an Aurora, seen in this room's sky")
  })

  it('a picked-up one is read, but nothing stands: the bag reads as one with nothing to show', async () => {
    const outer = await bag12([aurora(true)])
    await unbag(outer, rk12.key)
    expect(bagReading(outer.id)).toEqual({ entries: 1, readable: 1, opaque: false })
    expect(unreadableTitle(outer.id)).toBe('Opened: nothing here to show')
  })

  it('one that fails the reader\'s checks is not read', async () => {
    const broken = finalizeEvent({ kind: 3344, created_at: 60, content: '', tags: [['version', '1'], ['color', '#3a2fd0']] }, sk)
    const outer = await bag12([broken])
    await unbag(outer, rk12.key)
    expect(bagReading(outer.id)).toEqual({ entries: 1, readable: 0, opaque: false })
    expect(unreadableTitle(outer.id)).toBe('Opened: none of its 1 entries can be read by this client')
  })

  it('beside an entry this client cannot read: the Aurora said, and how many cannot be read', async () => {
    const odd = finalizeEvent({ kind: 9999, created_at: 3, content: 'unknown', tags: [] }, sk)
    const outer = await bag12([aurora(), odd])
    await unbag(outer, rk12.key)
    expect(bagReading(outer.id)).toEqual({ entries: 2, readable: 1, opaque: false, auroras: 1 })
    expect(unreadableTitle(outer.id)).toBe("Opened: an Aurora, seen in this room's sky. 1 of its 2 entries cannot be read by this client")
  })

  it('a bag of another height holds no Aurora', async () => {
    const outer = await bag12([aurora()], 6)
    await unbag(outer, rk12.key)
    expect(bagReading(outer.id)).toEqual({ entries: 1, readable: 0, opaque: false })
  })
})
