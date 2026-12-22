import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { appendFileSync, writeFileSync } from 'node:fs'
import { expect, it, vi } from 'vitest'
vi.hoisted(() => {
  const page = globalThis as { window?: unknown; addEventListener?: unknown; removeEventListener?: unknown }
  page.window ??= globalThis; page.addEventListener ??= () => {}; page.removeEventListener ??= () => {}
  const m = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = { get length() { return m.size }, key: (i: number) => [...m.keys()][i] ?? null, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, String(v)) }, removeItem: (k: string) => { m.delete(k) }, clear: () => { m.clear() } }
})
vi.mock('../../lib/relay', async (orig) => ({ ...(await orig<object>()), ...(await import('../../test/offlineRelay')).offlineRelay }))
const OUT = '/tmp/ownblocks/starts.txt', log = (x: string): void => appendFileSync(OUT, x + '\n')
const hexOf = (b: Uint8Array): string => [...b].map((x) => x.toString(16).padStart(2, '0')).join('')
it('starts', async () => {
  writeFileSync(OUT, '')
  const { generateSecretKey, getPublicKey } = await import('nostr-tools'), { spawnPosition, spawnPlane } = await import('../../scene/SpawnMarker'), { generate } = await import('../../lib/terrain/generate'), { chunkOf, chunkKey, idx } = await import('../../lib/terrain/coords')
  void hexOf
  const few: Record<string, Array<{ p: { x: bigint; y: bigint; z: bigint }; plane: number }>> = { 0: [], 1: [], 2: [], 3: [] }
  const n = [0, 0, 0, 0], N = 4000
  for (let i = 0; i < N; i++) {
    const pub = getPublicKey(generateSecretKey()), p = spawnPosition(pub), plane = spawnPlane(pub), base = chunkOf(p.x, p.y, p.z, plane), blocks = generate(base, null, 5).blocks, key = chunkKey(base)
    let open = 0
    for (let y = -3; y <= 3 && open < 3; y++) for (let z = -3; z <= 3 && open < 3; z++) for (let x = -3; x <= 3 && open < 3; x++) {
      if (!(x || z)) continue
      const q = [p.x + BigInt(x), p.y + BigInt(y), p.z + BigInt(z)] as const
      if (q.some((v) => v < 0n) || chunkKey(chunkOf(q[0], q[1], q[2], plane)) !== key) continue
      if (blocks[idx(Number(q[0] & 31n), Number(q[1] & 31n), Number(q[2] & 31n))] === 0) open++
    }
    n[open]++
    if (few[open].length < 12) few[open].push({ p, plane })
  }
  log(`of ${N} starts, by open cells in reach (0, 1, 2, 3 or more): ${n.join(' ')}`)
  for (const [open, l] of Object.entries(few)) for (const at of l) {
    vi.resetModules(); localStorage.clear(); (globalThis as { indexedDB: unknown }).indexedDB = new IDBFactory()
    const { useCyberspace } = await import('../../store/useCyberspace'), terrain = await import('../../store/useTerrain'), sync = await import('../../store/inventorySync'), { startInventorySync } = await import('../../store/inventorySyncLive'), co = await import('../../lib/terrain/coords')
    ;(await import('../../store/useWalk')).useWalk.setState({ gravity: false })
    useCyberspace.setState({ position: { ...at.p }, cursor: { ...at.p }, anchor: { ...at.p }, plane: at.plane, headPlane: at.plane } as never)
    startInventorySync()
    const T = terrain.useTerrain.getState
    await T().enter()
    await vi.waitFor(() => expect(terrain.terrainSession?.kept).toBe('ready'), { timeout: 10_000 })
    const here = useCyberspace.getState().position, key = co.chunkKey(co.chunkOf(here.x, here.y, here.z, useCyberspace.getState().plane))
    await T().survey(key)
    T().carry(67, 3)
    const w = terrain.terrainSession!.world, [hx, hy, hz] = terrain.offsetOf(terrain.terrainSession!, terrain.headNow()), cells: Array<[number, number, number]> = []
    for (let y = -3; y <= 3; y++) for (let z = -3; z <= 3; z++) for (let x = -3; x <= 3; x++) if ((x || z) && cells.length < 3 && w.blockCs(hx + x, hy + y, hz + z) === 0 && w.locate(hx + x, hy + y, hz + z).slot?.key === key) cells.push([hx + x, hy + y, hz + z])
    const seen: string[] = []
    for (const cell of cells) { T().selectSlot(T().inventory.hotbar.indexOf(67)); const was = T().inventory.counts[67] ?? 0, said = T().place(null, { cell, eye: null }); seen.push(`${said}:${was}>${T().inventory.counts[67] ?? 0}`) }
    await new Promise((r) => setTimeout(r, 400))
    log(`predicted ${open}: found ${cells.length}, placed ${seen.join(' ')}, left ${T().inventory.counts[67] ?? 0}`)
    await T().exit(); await sync.inventorySettled(); sync.resetInventorySync()
  }
}, 900_000)
