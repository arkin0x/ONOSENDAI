/**
 * materialsLive.test.tsx: the materials on for everyone (lib/materials/released.ts). A blueprint built of them goes to
 * the relays as any other does, one on the never-sent list stays here, and a material crafted once still earns what is
 * added later, with none of it left in the bag.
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
  return { listed: '', sent: [] as Array<{ kind: number }> }
})
vi.mock('../../lib/relay', async (orig) => ({
  ...(await orig<object>()), ...(await import('../../test/offlineRelay')).offlineRelay,
  publishMany: async (_: string[], e: { kind: number }) => { h.sent.push(e); return { ok: true, accepted: ['wss://relay.test'] } },
}))
vi.mock('../../lib/blueprint/neverSent', () => ({ neverSent: (l: string) => l === h.listed }))
vi.mock('../../hooks/useProfile', () => ({ useProfile: () => null }))
vi.mock('../../scene/CardSpin', () => ({ CardSpin: () => null }))
vi.mock('../blueprint/BlueprintModel', () => ({ BlueprintModel: () => null }))

beforeEach(() => { h.sent.length = 0; h.listed = ''; localStorage.clear(); (globalThis as { indexedDB: unknown }).indexedDB = new IDBFactory(); vi.resetModules() })

/** A build with a material in it, sealed LIVE in the tool; its lookup `listed` or not, locked to a place or not. */
async function sealLive(listed: boolean, lock: 'standard' | 'location' = 'standard'): Promise<void> {
  const { arrangementFrom } = await import('../../lib/blueprint/arrangement')
  const { keyOf } = await import('../../lib/blueprint/keyClient')
  const { useCyberspace } = await import('../../store/useCyberspace')
  const { useBlueprints } = await import('../../store/useBlueprints')
  const { useBlueprintTool } = await import('../../store/useBlueprintTool')
  const { BlueprintTool } = await import('../blueprint/BlueprintTool')
  const { mount } = await import('../../test/elementRoot')
  const { fromPayload } = await import('sno-core/shards')
  const a = arrangementFrom([{ at: [0, 0, 0], id: 1 }, { at: [1, 0, 0], id: 40 }, { at: [1, 1, 0], id: 67 }])!
  h.listed = listed ? (await keyOf(a)).lookup : ''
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

it('one on the never-sent list stays on the device, LIVE too, locked to a place too; any other goes', async () => {
  for (const lock of ['standard', 'location'] as const) {
    await sealLive(true, lock)
    expect(h.sent.filter((e) => e.kind === 33343), lock).toEqual([])
    vi.resetModules()
    ;(globalThis as { indexedDB: unknown }).indexedDB = new IDBFactory()
  }
  await sealLive(false)
  expect(h.sent.filter((e) => e.kind === 33343)).toHaveLength(1)
}, 60_000)

/** A start with three open cells round it in its own chunk: a new key's own may stand deep in the ground, so chunks on from it are tried too. */
async function openStart(): Promise<{ x: bigint; y: bigint; z: bigint }> {
  const { useCyberspace } = await import('../../store/useCyberspace'), { chunkOf, chunkKey, idx } = await import('../../lib/terrain/coords'), { generate } = await import('../../lib/terrain/generate')
  const { position: p, plane } = useCyberspace.getState()
  for (let i = 0n; i < 40n; i++) {
    const at = { x: p.x < 1n << 80n ? p.x + 32n * i : p.x - 32n * i, y: p.y, z: p.z }, base = chunkOf(at.x, at.y, at.z, plane), { blocks } = generate(base, null, 5)
    let open = 0
    for (let y = -3n; y <= 3n; y++) for (let z = -3n; z <= 3n; z++) for (let x = -3n; x <= 3n; x++) {
      const [cx, cy, cz] = [at.x + x, at.y + y, at.z + z]
      if ((x || z) && cx >= 0n && cy >= 0n && cz >= 0n && chunkKey(chunkOf(cx, cy, cz, plane)) === chunkKey(base) && blocks[idx(Number(cx & 31n), Number(cy & 31n), Number(cz & 31n))] === 0) open++
    }
    if (open >= 3) return at
  }
  throw new Error('no start with three open cells round it in 40 chunks')
}

it('a material crafted now still earns a blueprint added later, with every one of them spent', async () => {
  const app = async (open = false) => {
    vi.resetModules()
    const { useCyberspace } = await import('../../store/useCyberspace'), { useBlueprints } = await import('../../store/useBlueprints'), terrain = await import('../../store/useTerrain')
    const { startInventorySync } = await import('../../store/inventorySyncLive'), sync = await import('../../store/inventorySync')
    const me = useCyberspace.getState().identity.pubkey
    ;(await import('../../store/useWalk')).useWalk.setState({ gravity: false })
    if (open) { const at = await openStart(); useCyberspace.setState({ position: { ...at }, cursor: { ...at }, anchor: { ...at } }) }
    startInventorySync()
    await useBlueprints.getState().load(me)
    await terrain.useTerrain.getState().enter()
    await vi.waitFor(() => expect(terrain.terrainSession?.kept).toBe('ready'), { timeout: 10_000 })
    return { me, T: terrain.useTerrain.getState, sync, close: async () => { await terrain.useTerrain.getState().exit(); await sync.inventorySettled(); await new Promise((r) => setTimeout(r, 50)); sync.resetInventorySync() } }
  }
  const now = await app(true), { me } = now
  const { terrainSession, offsetOf, headNow } = await import('../../store/useTerrain'), { chunkKey, chunkOf } = await import('../../lib/terrain/coords'), { useCyberspace } = await import('../../store/useCyberspace')
  const here = useCyberspace.getState().position
  const key = chunkKey(chunkOf(here.x, here.y, here.z, useCyberspace.getState().plane))
  await now.T().survey(key)
  now.T().carry(67, 3)
  // In the surveyed chunk only: a new key stands anywhere, so at times beside a border.
  const w = terrainSession!.world, [hx, hy, hz] = offsetOf(terrainSession!, headNow()), open: Array<[number, number, number]> = []
  for (let y = -3; y <= 3; y++) for (let z = -3; z <= 3; z++) for (let x = -3; x <= 3; x++) if ((x || z) && open.length < 3 && w.blockCs(hx + x, hy + y, hz + z) === 0 && w.locate(hx + x, hy + y, hz + z).slot?.key === key) open.push([hx + x, hy + y, hz + z])
  expect(open, 'three open cells to place in').toHaveLength(3)
  for (const cell of open) {
    now.T().selectSlot(now.T().inventory.hotbar.indexOf(67))
    expect(now.T().place(null, { cell, eye: null }), now.T().message ?? '').toBe(true)
  }
  expect(now.T().inventory.counts[67]).toBeUndefined()
  await now.close()
  // A later version, whose new blueprint asks for one crafted.
  const later = await app()
  expect(later.me).toBe(me)
  const { grantGiftIfDue, GAME_GIFTS } = await import('../../lib/blueprint/gameBlueprint'), { craftAny } = await import('../../lib/blueprint/unlockRules'), { arrangementFrom } = await import('../../lib/blueprint/arrangement')
  const recipe = arrangementFrom([{ at: [0, 0, 0], id: 67 }, { at: [0, 1, 0], id: 1 }])!
  const gift = { ...GAME_GIFTS[0], cardId: 'game:later', title: 'Later', types: [], due: undefined, unlock: craftAny(recipe) }
  const counts = { ...later.sync.collectedFor(me), ...later.T().inventory.counts }
  expect(await grantGiftIfDue(gift, me, { 1: 9 }, async () => ({}))).toBe(false)
  expect(await grantGiftIfDue(gift, me, counts, async () => ({}))).toBe(true)
  await later.close()
}, 60_000)
