/**
 * comeBack.test.ts: what made room for something nearer stands again once the
 * view reaches it, without a step: walk away, zoom out, and everything within
 * reach is there. Real bags, keys, room and opening; the relay is a list.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { finalizeEvent, generateSecretKey, getPublicKey, type NostrEvent } from 'nostr-tools/pure'
import { newShard, toPayload } from 'sno-core/shards'
import { bagTemplate, entryKey, referenceTo, type Hidden, type Reference } from '../../lib/hidden'
import { regionKeyAt } from '../../lib/shardCrypto'
import { bytesToHex } from '../../lib/events'
import { gaveWay } from '../../lib/bagVersions'

type Pos = { x: bigint; y: bigint; z: bigint }
/** You: the bags you sign are your own. */
const me = generateSecretKey()
const start: Pos = { x: 90_000n, y: 4_000n, z: 71n }
const w = vi.hoisted(() => ({
  cs: { anchor: { x: 0n, y: 0n, z: 0n }, anchorPlane: 0, scaleExp: 0, identity: { pubkey: 'e'.repeat(64) } } as Record<string, unknown>,
  listeners: new Set<(s: unknown, was: unknown) => void>(),
  screen: new Map<string, unknown>(),
  relay: { up: true, asked: [] as string[][], bags: [] as unknown[], objects: new Map<string, unknown>() },
  kept: new Map<string, unknown>(),
  keys: {} as Record<string, { keyHex: string }>,
  tv: { on: false },
  tvListeners: new Set<(s: { on: boolean }, was: { on: boolean }) => void>(),
}))
vi.mock('../useCyberspace', () => ({ useCyberspace: { getState: () => w.cs, subscribe: (l: (s: unknown, was: unknown) => void) => { w.listeners.add(l); return () => {} } } }))
vi.mock('../useTv', () => ({ useTv: { getState: () => w.tv, subscribe: (l: (s: { on: boolean }, was: { on: boolean }) => void) => { w.tvListeners.add(l); return () => {} } } }))
vi.mock('../useShards', () => ({ useShards: { getState: () => ({
  freshOf: () => [], dropStale: () => {}, addDiscovered: (items: Array<{ eventId: string }>) => { for (const h of items) w.screen.set(h.eventId, h) },
}) } }))
vi.mock('../useCeremony', () => ({ useCeremony: { getState: () => ({ mark: () => {} }) } }))
vi.mock('../useSecrets', () => ({ useSecrets: { getState: () => ({ keys: w.keys }) } }))
vi.mock('../useFound', () => ({ savedBag: (author: string, d: string) => w.kept.get(`${author}:${d}`) }))
vi.mock('../../lib/relay', () => ({ query: async () => [] }))
vi.mock('../../lib/references', () => ({ resolveReference: async (r: string[]) => (w.relay.up ? w.relay.objects.get(r[1]) ?? null : null) }))
vi.mock('../../lib/secrets/rescan', () => ({
  RESCAN_BATCH: 150, RESCAN_PARALLEL: 3, askRelays: null, limited: () => null,
  askAll: async (ids: string[]) => {
    w.relay.asked.push(ids)
    return w.relay.up ? { events: w.relay.bags, skipped: [] } : { events: [], skipped: [{ relay: 'one', why: 'did not answer', ids: ids.length }] }
  },
}))

const { forgetOpened, unbagRemembered } = await import('../../lib/foundCache')
const { setRoomHost } = await import('../../lib/placeRoom')
const { sightOf, useDrawReach } = await import('../../scene/buildZoom')
const { LOOK_MS, RETRY_MS, resetComeBackForTests, watchComeBack } = await import('../comeBack')

const set = (next: Record<string, unknown>): void => { const was = w.cs; w.cs = { ...was, ...next }; for (const l of w.listeners) l(w.cs, was) }

/** A builder's bag of `n` pieces of about 240,000 characters, `gone` gibsons down the road; `by` signs it, and the last `theirs` pieces are another builder's. */
async function builder(name: string, n: number, gone: number, how: { by?: Uint8Array; theirs?: number } = {}) {
  const by = how.by ?? generateSecretKey()
  const other = generateSecretKey()
  const at = { ...start, x: start.x - BigInt(gone) }
  const piece = (i: number, createdAt = 50): NostrEvent => finalizeEvent({ kind: 33331, created_at: createdAt, tags: [['d', `${name} ${i}`], ['alt', 'x'.repeat(240_000)]], content: JSON.stringify(toPayload({ ...newShard('stone'), name: `${name} ${i}`, mode: 'points', unit: 2, vertices: [{ p: [0, 0, 0], c: [1, 0, 0] }, { p: [1, 2, 3], c: [0, 1, 0] }] })) }, i < n - (how.theirs ?? 0) ? by : other)
  const pieces = Array.from({ length: n }, (_, i) => piece(i))
  const key = regionKeyAt(at, 6, 20)
  const entries = pieces.map((o): Reference => referenceTo(o, at, 0, ''))
  const outer = finalizeEvent(await bagTemplate(entries, key.key, key.lookupId, 6, 100), by)
  for (const p of pieces) w.relay.objects.set(`${p.kind}:${p.pubkey}:${p.tags[0][1]}`, p)
  w.relay.bags.push(outer)
  w.kept.set(`${outer.pubkey}:${key.lookupId}`, { outer, keyHex: bytesToHex(key.key), refs: Object.fromEntries(entries.map((e, i) => [entryKey(e), pieces[i]])) })
  /** A newer version of the bag without the pieces `out`, on the relays beside the old one; this device keeps the old one. */
  const without = async (out: readonly number[], createdAt = 101): Promise<NostrEvent> => {
    const newer = finalizeEvent(await bagTemplate(entries.filter((_, i) => !out.includes(i)), key.key, key.lookupId, 6, createdAt), by)
    w.relay.bags.push(newer)
    return newer
  }
  return { name, at, key, outer, n, piece, without }
}
type Builder = Awaited<ReturnType<typeof builder>>
/** Walk to it and read its bag, as a scan there does. */
async function visit(b: Builder, outer: NostrEvent = b.outer): Promise<void> {
  set({ anchor: b.at })
  const origin = { at: { x: (b.at.x >> 6n) << 6n, y: (b.at.y >> 6n) << 6n, z: (b.at.z >> 6n) << 6n }, plane: 0 as const }
  const items = await unbagRemembered(outer, b.key.key, async (r) => w.relay.objects.get(r[1]) as NostrEvent, origin, 6)
  for (const h of items) w.screen.set(h.eventId, h)
}
const standing = (b: Builder): number => [...w.screen.values()].filter((h) => (h as Hidden).author === b.outer.pubkey).length
/** Its pieces on screen, by name. */
const shown = (b: Builder): string[] => [...w.screen.values()].map((h) => (h as Hidden).shard?.name ?? '').filter((x) => x.startsWith(`${b.name} `)).sort()

beforeEach(() => {
  forgetOpened()
  resetComeBackForTests()
  w.screen.clear(); w.kept.clear(); w.keys = {}; w.relay.objects.clear()
  Object.assign(w.relay, { up: true, asked: [], bags: [] })
  w.tv.on = false
  useDrawReach.setState({ reach: 384 })
  set({ anchor: start, scaleExp: 0 })
  setRoomHost({
    me: () => getPublicKey(me), trusts: () => false,
    at: () => ({ position: w.cs.anchor as Pos, plane: 0 }),
    saved: (author, d) => (w.kept.get(`${author}:${d}`) as { refs: Record<string, NostrEvent> } | undefined)?.refs,
    sight: () => sightOf(useDrawReach.getState().reach, w.cs.scaleExp as number),
    letGo: (gone) => { for (const [id, h] of w.screen) if (gaveWay(h as Hidden, gone)) w.screen.delete(id) },
  })
  watchComeBack()
})
afterEach(() => { vi.useRealTimers(); resetComeBackForTests(); forgetOpened(); setRoomHost(null) })

const settle = (): Promise<void> => new Promise((r) => { setTimeout(r, LOOK_MS + 300) })

describe('what made room for something nearer', () => {
  it('stands again when you zoom out: everything within reach, without a step', async () => {
    const [first, second, third] = [await builder('first', 20, 0), await builder('second', 14, 900), await builder('third', 14, 1_800)]
    for (const b of [first, second, third]) await visit(b)
    expect(standing(first)).toBe(0)
    expect(standing(second)).toBe(14)
    // Back between the first two, on foot: the first is out of sight, and nothing is asked.
    set({ anchor: { ...start, x: start.x - 500n } })
    await settle()
    expect(w.relay.asked).toEqual([])
    // Zoomed out one step, both are in reach and the third is not.
    set({ scaleExp: 1 })
    await vi.waitFor(() => { expect(standing(first)).toBe(20) }, { timeout: 10_000 })
    expect(standing(second)).toBe(14)
    expect(w.relay.asked).toEqual([[first.key.lookupId]])
    await settle()
    expect(w.relay.asked).toHaveLength(1)
  }, 60_000)

  it('and in a ship, whose view reaches further', async () => {
    const [first, second, third] = [await builder('first', 20, 0), await builder('second', 14, 900), await builder('third', 14, 1_800)]
    for (const b of [first, second, third]) await visit(b)
    set({ anchor: { ...start, x: start.x - 500n } })
    useDrawReach.setState({ reach: 768 })
    await vi.waitFor(() => { expect(standing(first)).toBe(20) }, { timeout: 10_000 })
    expect(standing(second)).toBe(14)
  }, 60_000)

  it('the nearest first: with no room for all, the farthest stay away and nothing in view goes', async () => {
    const [first, second, third] = [await builder('first', 14, 0), await builder('second', 12, 900), await builder('third', 36, 1_800)]
    for (const b of [first, second, third]) await visit(b)
    expect([standing(first), standing(second), standing(third)]).toEqual([0, 0, 36])
    set({ scaleExp: 4 })
    await vi.waitFor(() => { expect(standing(second)).toBe(12) }, { timeout: 10_000 })
    await settle()
    expect(standing(third)).toBe(36)
    expect(standing(first)).toBeLessThan(4)
    // Asked once, and not over and over.
    const asked = w.relay.asked.length
    await settle()
    expect(w.relay.asked).toHaveLength(asked)
  }, 60_000)

  it('as this device kept it while no relay answers, and not while Cyberspace TV is on', async () => {
    const [first, second, third] = [await builder('first', 20, 0), await builder('second', 14, 900), await builder('third', 14, 1_800)]
    for (const b of [first, second, third]) await visit(b)
    set({ anchor: { ...start, x: start.x - 500n } })
    w.relay.up = false
    w.tv.on = true
    set({ scaleExp: 1 })
    await settle()
    expect(standing(first)).toBe(0)
    w.tv = { on: false }
    for (const l of w.tvListeners) l(w.tv, { on: true })
    await vi.waitFor(() => { expect(standing(first)).toBe(20) }, { timeout: 10_000 })
  }, 60_000)

  it('at the version that stood before, when the only relay that answers has an older one', async () => {
    const [first, second, third] = [await builder('first', 20, 0), await builder('second', 14, 900), await builder('third', 14, 1_800)]
    for (const b of [first, second, third]) await visit(b)
    expect(standing(first)).toBe(0)
    for (let i = 0; i < first.n; i++) { const old = first.piece(i, 40); w.relay.objects.set(`${old.kind}:${old.pubkey}:${old.tags[0][1]}`, old) }
    set({ anchor: { ...start, x: start.x - 500n }, scaleExp: 1 })
    await vi.waitFor(() => { expect(standing(first)).toBe(20) }, { timeout: 10_000 })
    const versions = [...w.screen.values()].filter((h) => (h as Hidden).author === first.outer.pubkey).map((h) => (h as Hidden).inner!.created_at)
    expect(new Set(versions)).toEqual(new Set([50]))
  }, 60_000)

  it('once the relay answers again, though you took a step while it did not', async () => {
    const [first, second, third] = [await builder('first', 20, 0), await builder('second', 14, 900), await builder('third', 14, 1_800)]
    for (const b of [first, second, third]) await visit(b)
    // Its key is held, and its bag is not kept here: only the relay has it.
    w.kept.delete(`${first.outer.pubkey}:${first.key.lookupId}`)
    w.keys = { [first.key.lookupId]: { keyHex: bytesToHex(first.key.key) } }
    w.relay.up = false
    set({ anchor: { ...start, x: start.x - 500n } })
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    set({ scaleExp: 1 })
    await vi.advanceTimersByTimeAsync(LOOK_MS)
    await vi.waitFor(() => { expect(w.relay.asked).toHaveLength(1) }, { timeout: 10_000 })
    await vi.advanceTimersByTimeAsync(1_000)
    set({ anchor: { ...start, x: start.x - 501n } })
    await vi.advanceTimersByTimeAsync(LOOK_MS * 2)
    expect(w.relay.asked).toHaveLength(1)
    // Nothing else is touched from here.
    w.relay.up = true
    await vi.advanceTimersByTimeAsync(RETRY_MS)
    await vi.waitFor(() => { expect(standing(first)).toBe(20) }, { timeout: 10_000 })
    expect(w.relay.asked).toHaveLength(2)
  }, 60_000)
})

describe('your own bag', () => {
  it('stays while you walk away and zoom around, and others\' give way round it', async () => {
    // Yours: ten pieces of your own and thirty of another builder's; and a second one of yours down the road, larger than what is left.
    const home = await builder('home', 40, 0, { by: me, theirs: 30 })
    const shed = await builder('shed', 25, 1_800, { by: me, theirs: 25 })
    const [second, third, fourth] = [await builder('second', 14, 900), await builder('third', 30, 1_800), await builder('fourth', 30, 2_700)]
    for (const b of [home, second, shed, third]) await visit(b)
    expect(shown(home)).toHaveLength(40)
    // Others' gave way to others', and the second of yours did not fit all of it.
    expect(standing(second)).toBe(0)
    expect(shown(shed).length).toBeLessThan(25)
    for (const [anchor, scaleExp] of [[-500n, 0], [-500n, 1], [-500n, 3], [-500n, 0], [2_000n, 2], [2_000n, 0], [0n, 0]] as const) {
      set({ anchor: { ...start, x: start.x - anchor }, scaleExp })
      await settle()
      expect(shown(home)).toHaveLength(40)
    }
    await visit(fourth)
    expect(standing(fourth)).toBe(30)
    set({ scaleExp: 0 })
    await settle()
    expect(shown(home)).toHaveLength(40)
    expect(w.relay.asked.flat()).not.toContain(home.key.lookupId)
  }, 60_000)

  it('places what it left out of others\' once there is room, when the view reaches it', async () => {
    // The second of yours: four pieces of your own and ten of another builder's.
    const [home, shed] = [await builder('home', 45, 0, { by: me, theirs: 45 }), await builder('shed', 14, 900, { by: me, theirs: 10 })]
    await visit(home)
    await visit(shed)
    const first = shown(shed)
    const yours = (): Array<[string, string]> => [...w.screen.entries()].filter(([, h]) => ['shed 0', 'shed 1', 'shed 2', 'shed 3'].includes((h as Hidden).shard?.name ?? '')).map(([id, h]): [string, string] => [id, (h as Hidden).inner!.id]).sort()
    const had = yours()
    expect(had).toHaveLength(4)
    expect(first.length).toBeLessThan(14)
    // You take most of it out of the first, and stand there: the second is out of sight.
    await visit(home, await home.without(Array.from({ length: 25 }, (_, i) => i)))
    await settle()
    expect(shown(shed)).toEqual(first)
    set({ scaleExp: 2 })
    await vi.waitFor(() => { expect(shown(shed)).toHaveLength(14) }, { timeout: 10_000 })
    expect(w.relay.asked.flat()).toContain(shed.key.lookupId)
    // Yours as they were.
    expect(yours()).toEqual(had)
  }, 60_000)

  it('and an entry you took out of it stays out, though a relay still has the bag with it and this device kept that one', async () => {
    const [home, shed] = [await builder('home', 45, 0, { by: me, theirs: 45 }), await builder('shed', 10, 900, { by: me, theirs: 10 })]
    await visit(home)
    await visit(shed)
    const out = shown(shed)[0]
    expect(out).toBeDefined()
    expect(shown(shed).length).toBeLessThan(10)
    // You take it out: the newer bag goes to the relays, and it leaves the screen.
    await shed.without([Number(out.split(' ')[1])])
    for (const [id, h] of w.screen) if ((h as Hidden).shard?.name === out) w.screen.delete(id)
    await visit(home, await home.without(Array.from({ length: 25 }, (_, i) => i)))
    set({ scaleExp: 2 })
    await vi.waitFor(() => { expect(shown(shed)).toHaveLength(9) }, { timeout: 10_000 })
    await settle()
    expect(shown(shed)).not.toContain(out)
    expect(shown(shed)).toHaveLength(9)
  }, 60_000)
})
