/**
 * foundCacheOpened.test.ts: a bag a scan has opened is not opened again
 * when the next scan finds it unchanged (arkinox, 2026-10-30, block 101:
 * every crossing of a cube re-decrypted, re-verified and re-parsed every
 * bag around, 300 to 800 ms of main thread among the city's objects).
 * Real bags, real keys, real signatures; no relay.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// The real unbag, unless a test asks the next opening to fail as a dropped fetch or a busy worker would.
const failNext = vi.hoisted(() => ({ with: null as Error | null }))
vi.mock('../hidden', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../hidden')>()
  return {
    ...actual,
    unbag: async (...a: Parameters<typeof actual.unbag>) => {
      const err = failNext.with
      if (err) { failNext.with = null; throw err }
      return actual.unbag(...a)
    },
  }
})
import { finalizeEvent, generateSecretKey, type NostrEvent } from 'nostr-tools/pure'
import { newShard, type ShardModel } from 'sno-core/shards'
import { regionKeyAt } from '../shardCrypto'
import { BagUnreadable, bagTemplate, messageInnerTemplate, objectTemplate, referenceTo, shardInnerTemplate, type Reference } from '../hidden'
import { OPENED_MIN_CHARS, forgetOpened, openedSize, setFoundSink, unbagRemembered } from '../foundCache'

const hider = generateSecretKey()
const at = { x: 90_000n, y: 4_000n, z: 71n }
const rk = regionKeyAt(at, 6, 20)
const shard: ShardModel = { ...newShard('cistern'), mode: 'points', unit: 4, vertices: [{ p: [0, 0, 0], c: [1, 0, 0] }, { p: [1, 2, 3], c: [0, 1, 1] }], faces: [] }

async function bag(entries: (NostrEvent | Reference)[], createdAt = 100, key = rk, by = hider): Promise<NostrEvent> {
  return finalizeEvent(await bagTemplate(entries, key.key, key.lookupId, 6, createdAt), by)
}

/** A bag as the city's are: shards and a message inside it, no references. */
async function cityBag(createdAt = 100, by = hider): Promise<NostrEvent> {
  return bag([
    finalizeEvent(shardInnerTemplate(shard, at, 0, 5), by),
    finalizeEvent(shardInnerTemplate({ ...shard, name: 'baths' }, { ...at, x: at.x + 3n }, 0, 6), by),
    finalizeEvent(messageInnerTemplate('the stairway down', at, 0, 7), by),
  ], createdAt, rk, by)
}

const origin = { at: { x: 89_984n, y: 3_968n, z: 64n }, plane: 0 as const }

beforeEach(() => { forgetOpened() })
afterEach(() => { setFoundSink(null); forgetOpened() })

describe('a scan does not open again what it already opened', () => {
  it('the same bag found again hands back the very items of the first opening', async () => {
    const outer = await cityBag()
    const first = await unbagRemembered(outer, rk.key, undefined, origin, 6)
    expect(first.map((h) => h.shard?.name ?? h.text)).toEqual(['cistern', 'baths', 'the stairway down'])
    // As the relay hands it over again: a fresh copy of the same event.
    const again = await unbagRemembered(JSON.parse(JSON.stringify(outer)) as NostrEvent, rk.key, undefined, origin, 6)
    expect(again).toHaveLength(3)
    for (let i = 0; i < 3; i++) expect(again[i]).toBe(first[i])
  })

  it('the found store still hears of it every time', async () => {
    const outer = await cityBag()
    const heard: number[] = []
    setFoundSink((_o, _k, items) => { heard.push(items.length) })
    await unbagRemembered(outer, rk.key, undefined, origin, 6)
    await unbagRemembered(outer, rk.key, undefined, origin, 6)
    expect(heard).toEqual([3, 3])
  })

  it('another key, height or place, or a new version of the bag, is opened afresh', async () => {
    const outer = await cityBag()
    const first = await unbagRemembered(outer, rk.key, undefined, origin, 6)
    const elsewhere = await unbagRemembered(outer, rk.key, undefined, { ...origin, at: { ...origin.at, x: origin.at.x + 64n } }, 6)
    expect(elsewhere[0]).not.toBe(first[0])
    const taller = await unbagRemembered(outer, rk.key, undefined, origin, 7)
    expect(taller[0]).not.toBe(first[0])
    // A key that does not open it says so (lib/hidden.ts BagUnreadable).
    await expect(unbagRemembered(outer, regionKeyAt({ ...at, x: at.x + 10_000n }, 6, 20).key, undefined, origin, 6)).rejects.toBeInstanceOf(BagUnreadable)
    const newer = await cityBag(101)
    const reopened = await unbagRemembered(newer, rk.key, undefined, origin, 6)
    expect(reopened[0]).not.toBe(first[0])
    expect(reopened[0].shard?.name).toBe('cistern')
  })

  it('a bag with a reference asks for it every time, so an edited object shows, and is opened again only then', async () => {
    const o = finalizeEvent(await objectTemplate(shard, rk.key, 'kit-1', 50), hider)
    const outer = await bag([referenceTo(o, at, 0, '')])
    let asked = 0
    const resolve = async (): Promise<NostrEvent> => { asked++; return o }
    const first = await unbagRemembered(outer, rk.key, resolve, origin, 6)
    const again = await unbagRemembered(outer, rk.key, resolve, origin, 6)
    expect(asked).toBe(2)
    expect(first).toHaveLength(1)
    expect(again[0]).toBe(first[0])
    const edited = finalizeEvent(await objectTemplate({ ...shard, name: 'edited' }, rk.key, 'kit-1', 51), hider)
    expect((await unbagRemembered(outer, rk.key, async () => edited, origin, 6))[0].shard?.name).toBe('edited')
  })

  it('holds no more than its budget, the least recently opened going first', async () => {
    const a = await cityBag(100)
    const b = await cityBag(101, generateSecretKey())
    const c = await cityBag(102, generateSecretKey())
    // Room for two bags of this size, not three.
    expect(openedSize(a)).toBeGreaterThan(OPENED_MIN_CHARS)
    expect(openedSize(b)).toBe(openedSize(a))
    forgetOpened(openedSize(a) * 2 + 10)
    const a1 = await unbagRemembered(a, rk.key, undefined, origin, 6)
    const b1 = await unbagRemembered(b, rk.key, undefined, origin, 6)
    expect([a1.length, b1.length]).toEqual([3, 3])
    // a is opened again from memory, which makes b the least recent.
    expect((await unbagRemembered(a, rk.key, undefined, origin, 6))[0]).toBe(a1[0])
    await unbagRemembered(c, rk.key, undefined, origin, 6)
    expect((await unbagRemembered(a, rk.key, undefined, origin, 6))[0]).toBe(a1[0])
    expect((await unbagRemembered(b, rk.key, undefined, origin, 6))[0]).not.toBe(b1[0])
  })

  it('two scans opening the same bag at once share one opening, and count it once', async () => {
    const a = await cityBag(100)
    const b = await cityBag(101, generateSecretKey())
    const c = await cityBag(102, generateSecretKey())
    // Room for three.
    forgetOpened(openedSize(a) * 3 + 10)
    const [x, y] = await Promise.all([unbagRemembered(a, rk.key, undefined, origin, 6), unbagRemembered(a, rk.key, undefined, origin, 6)])
    expect(y[0]).toBe(x[0])
    const b1 = await unbagRemembered(b, rk.key, undefined, origin, 6)
    const c1 = await unbagRemembered(c, rk.key, undefined, origin, 6)
    expect([x, b1, c1].map((o) => o.length)).toEqual([3, 3, 3])
    expect((await unbagRemembered(b, rk.key, undefined, origin, 6))[0]).toBe(b1[0])
    expect((await unbagRemembered(c, rk.key, undefined, origin, 6))[0]).toBe(c1[0])
    expect((await unbagRemembered(a, rk.key, undefined, origin, 6))[0]).toBe(x[0])
  })

  it('overlapping scans, again and again, never wear the budget away', async () => {
    const bags = await Promise.all(Array.from({ length: 6 }, (_, i) => cityBag(200 + i, generateSecretKey())))
    forgetOpened(openedSize(bags[0]) * 4 + 10)
    for (let r = 0; r < 4; r++) for (const x of bags) await Promise.all([unbagRemembered(x, rk.key, undefined, origin, 6), unbagRemembered(x, rk.key, undefined, origin, 6)])
    const fresh = await cityBag(300)
    const f1 = await unbagRemembered(fresh, rk.key, undefined, origin, 6)
    expect((await unbagRemembered(fresh, rk.key, undefined, origin, 6))[0]).toBe(f1[0])
  })

  it('a bag with a reference opened with no resolver is not kept, so a later opening still finds the object', async () => {
    const o = finalizeEvent(await objectTemplate(shard, rk.key, 'kit-2', 50), hider)
    const outer = await bag([finalizeEvent(messageInnerTemplate('beside it', at, 0, 5), hider), referenceTo(o, at, 0, '')])
    const blind = await unbagRemembered(outer, rk.key, undefined, origin, 6)
    expect(blind.map((h) => h.text ?? h.shard?.name)).toEqual(['beside it'])
    const seen = await unbagRemembered(outer, rk.key, async () => o, origin, 6)
    expect(seen.map((h) => h.text ?? h.shard?.name).sort()).toEqual(['beside it', 'cistern'])
  })

  it('counts even a bag that does not open, so their number is bounded too', async () => {
    const outer = await cityBag()
    const wrong = regionKeyAt({ ...at, x: at.x + 10_000n }, 6, 20).key
    forgetOpened(OPENED_MIN_CHARS * 3)
    for (let i = 0; i < 10; i++) await unbagRemembered(outer, wrong, undefined, { ...origin, at: { ...origin.at, z: BigInt(i) * 64n } }, 6).catch(() => null)
    expect(forgetOpened()).toBeLessThanOrEqual(3)
  })

  it('an opening that failed for any other reason is not kept: the next scan opens the bag for real', async () => {
    const outer = await cityBag()
    failNext.with = new Error('the worker was busy')
    const failed = await unbagRemembered(outer, rk.key, undefined, origin, 6).catch((e: unknown) => e)
    expect(failed).toBeInstanceOf(Error)
    expect(failed).not.toBeInstanceOf(BagUnreadable)
    expect(forgetOpened()).toBe(0)
    const opened = await unbagRemembered(outer, rk.key, undefined, origin, 6)
    expect(opened.map((h) => h.shard?.name ?? h.text)).toEqual(['cistern', 'baths', 'the stairway down'])
  })

  it('a bag that does not open is kept as such: found again, it is not decrypted again, and still says so', async () => {
    const outer = await cityBag()
    const wrong = regionKeyAt({ ...at, x: at.x + 10_000n }, 6, 20).key
    await expect(unbagRemembered(outer, wrong, undefined, origin, 6)).rejects.toBeInstanceOf(BagUnreadable)
    await expect(unbagRemembered(outer, wrong, undefined, origin, 6)).rejects.toBeInstanceOf(BagUnreadable)
    expect(forgetOpened()).toBe(1)
  })
})
