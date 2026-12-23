/**
 * grantGap.test.ts: a game blueprint is never lost between being earned and its pictures being drawn. The pictures here
 * never come, so the page stands in exactly that gap; then it is reloaded, switches identity, or another tab is open.
 * A page is a fresh copy of the app's modules on the same storage (IndexedDB, localStorage).
 */

import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { beforeEach, describe, expect, it, vi } from 'vitest'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) }, clear: () => { mem.clear() }, key: () => null, get length() { return mem.size },
  }
}

import { RUSTBAND } from '../recipes'
import { PIC } from '../../../test/pictures'

const pic = PIC
const four = async (): Promise<Record<string, string>> => ({ iso: pic, z: pic, y: pic, x: pic })
const never = (): Promise<Record<string, string>> => new Promise(() => { /* the page is closed before they come */ })
let n = 0
const fresh = (): string => (++n).toString(16).padStart(64, 'e')
const pause = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

/** A page opened by `pk`, BLUEPRINTS loaded. */
async function page(pk: string) {
  vi.resetModules()
  const { useBlueprints } = await import('../../../store/useBlueprints')
  const { useCyberspace } = await import('../../../store/useCyberspace')
  const { useBlueprintUnlock } = await import('../../../store/blueprintUnlock')
  const g = await import('../gameBlueprint')
  const db = await import('../blueprintDb')
  const as = async (who: string): Promise<void> => {
    useCyberspace.setState({ identity: { ...useCyberspace.getState().identity, pubkey: who } })
    await useBlueprints.getState().load(who)
  }
  await as(pk)
  const cards = (who = pk) => useBlueprints.getState().cards.filter((c) => c.owner === who)
  const views = (cardId: string): number => (JSON.stringify(cards().find((c) => c.rowKey.endsWith(`/${cardId}`))?.record ?? '').match(/data:image/g) ?? []).length
  return { g, db, as, cards, views, useBlueprints, useBlueprintUnlock, waiting: () => useBlueprintUnlock.getState().queue.map((u) => u.rowKey) }
}
/** The cards on this device, read past the app. */
async function stored(pk: string): Promise<string[]> {
  const db = await import('../blueprintDb')
  const d = await db.openBlueprintDb()
  try { return (await db.readCards(d, pk)).map((c) => c.rowKey.slice(pk.length + 1)).sort() } finally { d.close() }
}

beforeEach(() => { vi.restoreAllMocks(); vi.spyOn(console, 'warn').mockImplementation(() => { /* fake-indexeddb */ }) })

describe('a blueprint earned, and the page stopped before its pictures are drawn', () => {
  it('the card is there and on this device at once, with its notice', async () => {
    const pk = fresh(), a = await page(pk)
    void a.g.grantGiftIfDue(a.g.COMPILER_GIFT, pk, { [RUSTBAND]: 1 }, never)
    await vi.waitFor(async () => expect(await stored(pk)).toEqual([a.g.COMPILER_CARD_ID]), { timeout: 2000 })
    expect(a.cards()).toHaveLength(1)
    expect(a.waiting()).toEqual([`${pk}/${a.g.COMPILER_CARD_ID}`])
  }, 60_000)

  it('the next page has it once, and draws the pictures owed', async () => {
    const pk = fresh(), a = await page(pk)
    void a.g.grantGiftIfDue(a.g.COMPILER_GIFT, pk, { [RUSTBAND]: 1 }, never)
    await pause(300)
    const b = await page(pk)
    await b.g.grantGiftIfDue(b.g.COMPILER_GIFT, pk, { [RUSTBAND]: 1 }, four)
    await vi.waitFor(() => expect(b.views(b.g.COMPILER_CARD_ID)).toBe(4), { timeout: 4000 })
    expect(b.cards()).toHaveLength(1)
    expect(await stored(pk)).toEqual([b.g.COMPILER_CARD_ID])
  }, 60_000)

  it('switched to another identity in the gap: that one never gets it, and the first has it on coming back', async () => {
    const pk = fresh(), other = fresh(), a = await page(pk)
    let come: (v: Record<string, string>) => void = () => undefined
    void a.g.grantGiftIfDue(a.g.COMPILER_GIFT, pk, { [RUSTBAND]: 1 }, () => new Promise((r) => { come = r }))
    await pause(300)
    await a.as(other)
    come(await four())
    await pause(100)
    expect(a.cards(other)).toEqual([])
    expect(await stored(other)).toEqual([])
    await a.as(pk)
    await a.g.grantGiftIfDue(a.g.COMPILER_GIFT, pk, { [RUSTBAND]: 1 }, four)
    await vi.waitFor(() => expect(a.views(a.g.COMPILER_CARD_ID)).toBe(4), { timeout: 4000 })
    expect(a.cards()).toHaveLength(1)
  }, 60_000)

  it('switched away at the very moment it is earned: still one card, and only the first identity\'s', async () => {
    const pk = fresh(), other = fresh(), a = await page(pk)
    const granting = a.g.grantGiftIfDue(a.g.COMPILER_GIFT, pk, { [RUSTBAND]: 1 }, four)
    await a.as(other)
    await granting
    await a.as(pk)
    await a.g.grantGiftIfDue(a.g.COMPILER_GIFT, pk, { [RUSTBAND]: 1 }, four)
    await vi.waitFor(async () => expect(await stored(pk)).toEqual([a.g.COMPILER_CARD_ID]), { timeout: 4000 })
    expect(a.cards()).toHaveLength(1)
    expect(await stored(other)).toEqual([])
  }, 60_000)
})

describe('pictures that never come, or cannot be drawn', () => {
  it('hold back neither the next blueprint nor its notice', async () => {
    const pk = fresh(), a = await page(pk)
    // One after the other, as the watch checks them (startGameGrants).
    void (async () => {
      await a.g.grantGiftIfDue(a.g.COMPILER_GIFT, pk, { [RUSTBAND]: 1 }, never)
      await a.g.grantGiftIfDue(a.g.QUARRY_GIFT, pk, { [RUSTBAND]: 1 }, never)
    })()
    await vi.waitFor(() => expect(a.cards()).toHaveLength(2), { timeout: 2000 })
    expect(a.waiting()).toHaveLength(2)
  }, 60_000)

  it('a drawing that fails leaves the card whole, in words, and is tried again', async () => {
    const pk = fresh(), a = await page(pk)
    await a.g.grantGiftIfDue(a.g.COMPILER_GIFT, pk, { [RUSTBAND]: 1 }, () => Promise.reject(new Error('no canvas'))).catch(() => undefined)
    await pause(50)
    expect(a.cards()).toHaveLength(1)
    const { readRecord } = await import('../format')
    expect(readRecord(a.cards()[0]!.record)!.sheet.prize).toMatchObject({ reveal: 'description', name: 'The Compiler' })
    await a.g.grantGiftIfDue(a.g.COMPILER_GIFT, pk, { [RUSTBAND]: 1 }, four)
    await vi.waitFor(() => expect(a.views(a.g.COMPILER_CARD_ID)).toBe(4), { timeout: 4000 })
  }, 60_000)
})

describe('each card exactly once', () => {
  it('two earned quickly after each other, and each asked for twice', async () => {
    const pk = fresh(), a = await page(pk)
    const ask = (gift: Parameters<typeof a.g.grantGiftIfDue>[0]) => a.g.grantGiftIfDue(gift, pk, { [RUSTBAND]: 1 }, four)
    const got = await Promise.all([ask(a.g.COMPILER_GIFT), ask(a.g.QUARRY_GIFT), ask(a.g.COMPILER_GIFT), ask(a.g.QUARRY_GIFT)])
    expect(got.filter(Boolean)).toHaveLength(2)
    await vi.waitFor(() => { expect(a.views(a.g.COMPILER_CARD_ID)).toBe(4); expect(a.views(a.g.QUARRY_CARD_ID)).toBe(4) }, { timeout: 4000 })
    expect(a.cards()).toHaveLength(2)
    expect(a.waiting().sort()).toEqual([a.g.COMPILER_CARD_ID, a.g.QUARRY_CARD_ID].map((c) => `${pk}/${c}`).sort())
    await vi.waitFor(async () => expect(await stored(pk)).toHaveLength(2))
  }, 60_000)

  it('earned in two tabs at once', async () => {
    const pk = fresh(), a = await page(pk), b = await page(pk)
    await Promise.all([a, b].map((t) => t.g.grantGiftIfDue(t.g.COMPILER_GIFT, pk, { [RUSTBAND]: 1 }, four)))
    await vi.waitFor(() => { for (const t of [a, b]) expect(t.views(t.g.COMPILER_CARD_ID)).toBe(4) }, { timeout: 4000 })
    await vi.waitFor(async () => expect(await stored(pk)).toEqual([a.g.COMPILER_CARD_ID]))
    const c = await page(pk)
    expect(c.cards()).toHaveLength(1)
    expect(c.views(c.g.COMPILER_CARD_ID)).toBe(4)
  }, 60_000)
})

describe('a milestone\'s reward is marked as given only once its card is on this device', () => {
  /** The rung's card in one page: its write to the device refused when `broken`. */
  const rung = async (pk: string, broken: boolean) => {
    const a = await page(pk)
    const { checkLadder, ladderFor, resetLadderForTest, LADDER_PREFIX } = await import('../../../store/useLadder')
    // Earned once; what a page marks as given stays for the next.
    if (!localStorage.getItem(LADDER_PREFIX + pk)) localStorage.setItem(LADDER_PREFIX + pk, JSON.stringify({ v: 1, earned: { 'first-dig': 1_790_000_000 }, rewarded: {}, seen: 0 }))
    resetLadderForTest(undefined, four)
    const put = IDBObjectStore.prototype.put
    if (broken) vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, ...args) {
      if (this.name === a.db.CARDS) throw new DOMException('disk full', 'QuotaExceededError')
      return put.apply(this, args)
    })
    checkLadder()
    return { ...a, checkLadder, given: () => ladderFor(pk).rewarded['first-dig'] }
  }

  it('its write failed: the card is held for now, the reward stays owed, and the next page gives it', async () => {
    const pk = fresh(), a = await rung(pk, true)
    await vi.waitFor(() => expect(a.cards()).toHaveLength(1), { timeout: 4000 })
    await pause(500)
    expect(await stored(pk)).toEqual([])
    expect(a.given()).toBeUndefined()
    vi.restoreAllMocks()
    const b = await rung(pk, false)
    await vi.waitFor(() => expect(b.given()).toBeGreaterThan(0), { timeout: 4000 })
    expect(await stored(pk)).toEqual([b.g.QUARRY_CARD_ID])
    expect(b.cards()).toHaveLength(1)
  }, 60_000)

  it('its write worked again in the same page: marked then, one card', async () => {
    const pk = fresh(), a = await rung(pk, true)
    await vi.waitFor(() => expect(a.cards()).toHaveLength(1), { timeout: 4000 })
    await pause(500)
    vi.restoreAllMocks()
    a.checkLadder()
    await vi.waitFor(() => expect(a.given()).toBeGreaterThan(0), { timeout: 4000 })
    expect(await stored(pk)).toEqual([a.g.QUARRY_CARD_ID])
  }, 60_000)
})

describe('a milestone marked as given with no card', () => {
  const PREFIX = 'onosendai:ladder:'
  /** A page whose ladder has FIRST DIG earned, and its reward marked as given or not. */
  const open = async (pk: string, marked: boolean, before?: (a: Awaited<ReturnType<typeof page>>) => Promise<void>) => {
    const a = await page(pk)
    await before?.(a)
    const { checkLadder, ladderFor, resetLadderForTest } = await import('../../../store/useLadder')
    const { useTerrain } = await import('../../../store/useTerrain')
    localStorage.setItem(PREFIX + pk, JSON.stringify({ v: 1, earned: { 'first-dig': 1_790_000_000 }, rewarded: marked ? { 'first-dig': 1_790_000_001 } : {}, seen: 0 }))
    resetLadderForTest(undefined, four)
    // All that a prize could add to: the blocks, the tools, the items and what this device added, not the hotbar's order.
    const holds = (): string => { const inv = useTerrain.getState().inventory; return JSON.stringify({ ...inv, hotbar: 0, slot: 0, own: inv.own?.a ?? {} }) }
    const bag = holds()
    checkLadder()
    return { ...a, checkLadder, ladderFor, nothingElse: () => { expect(holds()).toBe(bag); expect(a.useBlueprints.getState().toys).toEqual([]) } }
  }

  it('is given back once, with its pictures, no notice and no prize', async () => {
    const pk = fresh(), a = await open(pk, true)
    await vi.waitFor(() => expect(a.views(a.g.QUARRY_CARD_ID)).toBe(4), { timeout: 4000 })
    a.checkLadder()
    a.checkLadder()
    await pause(200)
    expect(a.cards()).toHaveLength(1)
    expect(a.waiting()).toEqual([])
    a.nothingElse()
    expect(await stored(pk)).toEqual([a.g.QUARRY_CARD_ID])
    const b = await open(pk, true)
    await pause(300)
    expect(b.cards()).toHaveLength(1)
    expect(b.waiting()).toEqual([])
  }, 60_000)

  it('is left alone when it was removed on purpose', async () => {
    const pk = fresh()
    const a = await open(pk, true, async (p) => {
      const d = await p.db.openBlueprintDb()
      await p.db.writeTombstones(d, [{ rowKey: `${pk}/${p.g.QUARRY_CARD_ID}`, owner: pk, id: p.g.QUARRY_CARD_ID, deleted: 1_790_000_002 }])
      d.close()
    })
    await pause(400)
    expect(a.cards()).toEqual([])
    expect(await stored(pk)).toEqual([])
  }, 60_000)

  it('is not made over a card the bag could not read', async () => {
    const pk = fresh(), a = await page(pk)
    await a.g.grantGiftIfDue(a.g.QUARRY_GIFT, pk, { [RUSTBAND]: 1 }, four)
    await vi.waitFor(() => expect(a.views(a.g.QUARRY_CARD_ID)).toBe(4), { timeout: 4000 })
    a.useBlueprints.getState().noteBuilt(a.g.QUARRY_LOOKUP)
    await pause(100)
    vi.spyOn(IDBIndex.prototype, 'getAll').mockImplementation(() => { throw new DOMException('no answer', 'UnknownError') })
    const b = await open(pk, true)
    await pause(400)
    vi.restoreAllMocks()
    expect(b.cards()).toEqual([])
    const c = await page(pk)
    expect(c.cards()).toHaveLength(1)
    expect(c.cards()[0]!.built).toBe(1)
  }, 60_000)

  it('on a second device, which has neither: the same blueprint there, and no prize', async () => {
    const pk = fresh(), a = await open(pk, false)
    await vi.waitFor(() => expect(a.ladderFor(pk).rewarded['first-dig']).toBeGreaterThan(0), { timeout: 4000 })
    a.nothingElse()
    const one = globalThis.indexedDB
    globalThis.indexedDB = new IDBFactory()
    try {
      const b = await open(pk, false)
      await vi.waitFor(() => expect(b.ladderFor(pk).rewarded['first-dig']).toBeGreaterThan(0), { timeout: 4000 })
      expect(b.cards().map((c) => c.rowKey)).toEqual(a.cards().map((c) => c.rowKey))
      b.nothingElse()
    } finally { globalThis.indexedDB = one }
  }, 60_000)
})
