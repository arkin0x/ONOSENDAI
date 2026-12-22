/**
 * hiddenBlueprintGuards.test.tsx: what keeps a hidden recipe's record off the relays with the materials off as on
 * (hud/blueprint/BlueprintTool.tsx, lib/blueprint/hiddenRecipes.ts), a ship's prize in an app with nowhere to keep one,
 * and a ship's blueprint earned by crafting any material it is built of, on this device and on the next.
 */

import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { beforeEach, expect, it, vi } from 'vitest'
import { createElement } from 'react'

const h = vi.hoisted(() => {
  const page = globalThis as { window?: unknown; addEventListener?: unknown; removeEventListener?: unknown }
  page.window ??= globalThis
  page.addEventListener ??= () => {}
  page.removeEventListener ??= () => {}
  const m = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    get length() { return m.size }, key: (i: number) => [...m.keys()][i] ?? null, getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => { m.set(k, String(v)) }, removeItem: (k: string) => { m.delete(k) }, clear: () => { m.clear() },
  }
  return { on: false, sent: [] as Array<{ kind: number }> }
})
vi.mock('../../lib/relay', async (orig) => ({
  ...(await orig<object>()), ...(await import('../../test/offlineRelay')).offlineRelay,
  publishMany: async (_: string[], e: { kind: number }) => { h.sent.push(e); return { ok: true, accepted: ['wss://relay.test'] } },
}))
vi.mock('../../lib/materials/released', () => ({ MATERIALS_RELEASED: false, materialsOn: () => h.on, materialsSwitched: () => false, MATERIALS_WORKER: 'materials' }))
vi.mock('../../hooks/useProfile', () => ({ useProfile: () => null }))
vi.mock('../../scene/CardSpin', () => ({ CardSpin: () => null }))
vi.mock('../blueprint/BlueprintModel', () => ({ BlueprintModel: () => null }))

beforeEach(() => { h.sent.length = 0; h.on = false; localStorage.clear(); (globalThis as { indexedDB: unknown }).indexedDB = new IDBFactory(); vi.resetModules() })

/** A build of plain blocks, sealed LIVE in the tool; `listed` as a hidden recipe or not, locked to a place or not. */
async function sealLive(listed: boolean, lock: 'standard' | 'location' = 'standard'): Promise<void> {
  const { arrangementFrom } = await import('../../lib/blueprint/arrangement')
  const { keyOf } = await import('../../lib/blueprint/keyClient')
  const { setHiddenRecipesForTest } = await import('../../lib/blueprint/hiddenRecipes')
  const { useCyberspace } = await import('../../store/useCyberspace')
  const { useBlueprints } = await import('../../store/useBlueprints')
  const { useBlueprintTool } = await import('../../store/useBlueprintTool')
  const { BlueprintTool } = await import('../blueprint/BlueprintTool')
  const { mount } = await import('../../test/elementRoot')
  const { fromPayload } = await import('sno-core/shards')
  const a = arrangementFrom([{ at: [0, 0, 0], id: 1 }, { at: [1, 0, 0], id: 40 }, { at: [1, 1, 0], id: 2 }])!
  setHiddenRecipesForTest(listed ? [{ title: 'The Test Ship', prizes: { [(await keyOf(a)).lookup]: { type: 'tool', tool: 'ship', ship: 'test' } } }] : [])
  useCyberspace.setState({ live: true })
  await useBlueprints.getState().load(useCyberspace.getState().identity.pubkey)
  const shard = fromPayload({ v: 2, name: 'Paperweight', unit: 0, mode: 'solid', vertices: [[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]], colors: [0, 0, 0, 0], faces: [[0, 1, 2], [0, 2, 3], [0, 3, 1], [1, 3, 2]] }, 'paper')!
  useBlueprintTool.setState({ open: true, view: 'make', step: 3, arrangement: a, prize: { shard, name: 'Paperweight' } as never, reveal: 'hidden', lock, height: 6, place: lock === 'location' ? { lo: { x: 1n << 40n, y: 1n << 41n, z: 1n << 42n }, plane: 0 } as never : null, title: 'x', sealing: false, error: null })
  const m = await mount(createElement(BlueprintTool))
  ;(m.all().find((b) => b.type === 'button' && String(b.props.className).includes('bpt-go--seal'))!.props.onClick as () => void)()
  await vi.waitFor(() => expect([useBlueprintTool.getState().error, useBlueprints.getState().cards.length]).toEqual([null, 1]), { timeout: 20_000 })
  await vi.waitFor(() => expect(useBlueprintTool.getState().view).toBe('list'))
  expect(useBlueprints.getState().cards[0].published).toBe(!listed)
  useBlueprintTool.setState({ open: false })
  await m.unmount?.()
}

it('a listed recipe\'s record is never sent, even with the materials off; any other build\'s is, LIVE', async () => {
  for (const lock of ['standard', 'location'] as const) {
    await sealLive(true, lock)
    expect(h.sent.filter((e) => e.kind === 33343), lock).toEqual([])
    vi.resetModules()
    ;(globalThis as { indexedDB: unknown }).indexedDB = new IDBFactory()
  }
  await sealLive(false)
  expect(h.sent.filter((e) => e.kind === 33343)).toHaveLength(1)
}, 60_000)

it('a ship as a prize waits where it is: never taken, never spent, there after a reload', async () => {
  const { isPrize } = await import('../../lib/blueprint/format')
  expect([isPrize({ type: 'tool', tool: 'ship', ship: 'test' }), isPrize({ type: 'tool', tool: 'ship' }), isPrize({ type: 'tool', tool: 'ship', ship: 'A b' })]).toEqual([true, false, false])
  const { useCyberspace } = await import('../../store/useCyberspace')
  const { useBlueprints } = await import('../../store/useBlueprints')
  const { useTerrain } = await import('../../store/useTerrain')
  const { takeToy, PRIZE_LATER_LINE } = await import('../../lib/blueprint/smashRun')
  const me = useCyberspace.getState().identity.pubkey
  await useBlueprints.getState().load(me)
  await useTerrain.getState().enter()
  await new Promise((r) => setTimeout(r, 50))
  useBlueprints.getState().addToys([{ rowKey: `${me}/ship`, owner: me, prize: { type: 'tool', tool: 'ship', ship: 'test' }, name: 'The Test Ship', maker: 'game', lookup: 'l', at: { x: '0', y: '0', z: '0', plane: 0 }, made: 1 }])
  expect(await takeToy(`${me}/ship`)).toBe(false)
  expect(useTerrain.getState().message).toBe(PRIZE_LATER_LINE)
  expect(useBlueprints.getState().toys).toHaveLength(1)
  await useTerrain.getState().exit()
  await new Promise((r) => setTimeout(r, 50))
  vi.resetModules()
  const again = (await import('../../store/useBlueprints')).useBlueprints
  await again.getState().load(me)
  expect(again.getState().toys).toHaveLength(1)
}, 60_000)

it('the first ship\'s blueprint comes with the first material crafted that it uses, once, and on the next device too', async () => {
  h.on = true
  const me = 'a'.repeat(64)
  const app = async () => {
    vi.resetModules()
    const game = await import('../../lib/blueprint/gameBlueprint'), { craftAny } = await import('../../lib/blueprint/unlockRules'), m = await import('../../lib/materials/materialRecipes')
    const { arrangementFrom } = await import('../../lib/blueprint/arrangement'), { keyOf } = await import('../../lib/blueprint/keyClient'), { useBlueprints } = await import('../../store/useBlueprints')
    const { bytesToHex } = await import('../../lib/events')
    // A stand-in: Hullplate, Strut and Glowcore in a column.
    const recipe = arrangementFrom([{ at: [0, 0, 0], id: m.HULLPLATE }, { at: [0, 1, 0], id: m.STRUT }, { at: [0, 2, 0], id: 42 }])!
    const { key, lookup } = await keyOf(recipe)
    const gift = { ...game.GAME_GIFTS[0], cardId: 'game:test-ship', title: 'The Test Ship', prize: { type: 'tool', tool: 'ship', ship: 'test' }, recipe, types: [], lookup, keyHex: bytesToHex(key), due: undefined, unlock: craftAny(recipe) } as unknown as import('../../lib/blueprint/gameBlueprint').GameGift
    await useBlueprints.getState().load(me)
    return { m, give: (counts: Record<number, number>) => game.grantGiftIfDue(gift, me, counts, async () => ({})), cards: () => useBlueprints.getState().cards.filter((c) => c.lookup === lookup) }
  }
  const one = await app()
  expect(await one.give({ 42: 9, [one.m.CHROMEBLADE]: 4 })).toBe(false)
  expect(await one.give({ [one.m.STRUT]: 3 })).toBe(true)
  expect(await one.give({ [one.m.STRUT]: 3 })).toBe(false)
  expect(one.cards()).toHaveLength(1)
  expect(one.cards()[0].record).toMatchObject({ tags: expect.arrayContaining([['title', 'The Test Ship']]) })
  // Another device of the same player: its own storage, and what was ever collected from the record.
  ;(globalThis as { indexedDB: unknown }).indexedDB = new IDBFactory()
  localStorage.clear()
  const two = await app()
  expect(two.cards()).toEqual([])
  expect(await two.give({ [two.m.STRUT]: 1 })).toBe(true)
  expect(two.cards()).toHaveLength(1)
}, 60_000)
