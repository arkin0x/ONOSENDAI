/** claimToy.test.ts - a prize waiting on this device is given once, however many tabs show it (lib/claimRow.ts). */
import 'fake-indexeddb/auto'
import { beforeEach, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  const m = new Map<string, string>()
  ;(globalThis as { localStorage?: Storage }).localStorage = {
    get length() { return m.size }, clear: () => m.clear(), getItem: (k: string) => m.get(k) ?? null, key: (i: number) => [...m.keys()][i] ?? null,
    removeItem: (k: string) => { m.delete(k) }, setItem: (k: string, v: string) => { m.set(k, String(v)) },
  }
})
vi.mock('../../lib/relay', () => ({ publishMany: vi.fn(async () => ({ ok: true })), query: vi.fn(async () => []), relaySet: () => ['wss://relay.test'] }))

const me = 'c'.repeat(64)
const toy = (n: number) => ({ rowKey: `${me}/${n}`, owner: me, prize: { type: 'tool' as const, tool: 'missile' as const, count: 50 }, name: 'Missiles', maker: 'game', lookup: 'l', at: { x: '0', y: '0', z: '0', plane: 0 }, made: 1 })
/** The same page loaded again: another tab, on the same device. */
async function tab() {
  vi.resetModules()
  const { useBlueprints } = await import('../useBlueprints')
  await useBlueprints.getState().load(me)
  return useBlueprints
}
beforeEach(() => { vi.resetModules() })

it('two tabs that both show it: one takes it, and it is gone from both and after a reload', async () => {
  const a = await tab()
  a.getState().addToys([toy(1)])
  await vi.waitFor(async () => { expect((await tab()).getState().toys).toHaveLength(1) })
  const b = await tab()
  const took = await Promise.all([a.getState().claimToy(toy(1).rowKey), b.getState().claimToy(toy(1).rowKey)])
  expect(took.filter(Boolean)).toHaveLength(1)
  expect([a.getState().toys, b.getState().toys, (await tab()).getState().toys]).toEqual([[], [], []])
})

it('one taken the moment it appears is given, a second tap takes nothing, and one given back waits again', async () => {
  const a = await tab()
  a.getState().addToys([toy(2)])
  expect(await Promise.all([a.getState().claimToy(toy(2).rowKey), a.getState().claimToy(toy(2).rowKey)])).toEqual([true, false])
  a.getState().returnToy(toy(2))
  await vi.waitFor(async () => { expect((await tab()).getState().toys).toHaveLength(1) })
  expect(await a.getState().claimToy(toy(2).rowKey)).toBe(true)
})
