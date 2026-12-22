/** Walls far ahead wait their turn, one chunk a call; those near you never do (lib/terrain/walls.ts terrainWallItems). */
import { expect, it } from 'vitest'
import { TerrainWorld, type ChunkSlot } from '../world'
import { terrainWallItems as walls } from '../walls'

/** With all the time they need, unless said. */
const terrainWallItems = (w: TerrainWorld, now?: (s: ChunkSlot) => number | null, owed?: (more: boolean) => void, ms = Infinity): ReturnType<typeof walls> => walls(w, now, owed, ms)

const AXES = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: 1 } } as const

function field(n: number): TerrainWorld {
  const w = new TerrainWorld({ x: 0n, y: 0n, z: 0n, plane: 0 }, AXES)
  for (let x = 0; x < n; x++) {
    const slot = w.slotAt(x, 0, 0, true)!
    const blocks = new Uint8Array(32768)
    blocks.fill(1, 0, 1024)
    w.setBlocks(slot.key, blocks, blocks.slice())
  }
  return w
}
const keys = (items: ReturnType<typeof terrainWallItems>): Set<string> => new Set(items.map((i) => i.key.split(':').slice(1, -1).join(':')))

it('makes those near at once, the rest one a call, the lowest rank first, and ends with every one', () => {
  const w = field(6), all = keys(terrainWallItems(field(6)))
  const now = (s: ChunkSlot): number | null => (s.off[0] <= 1 ? null : 10 - s.off[0])
  let owed = 0
  const step = (): Set<string> => { owed = 0; return keys(terrainWallItems(w, now, (more) => { if (more) owed++ })) }
  const has = (got: Set<string>, x: number): boolean => got.has(w.slotAt(x, 0, 0)!.key)
  const first = step()
  // The two near, and of the four that can wait the first wanted.
  expect([0, 1, 2, 3, 4, 5].map((x) => has(first, x))).toEqual([true, true, false, false, false, true])
  expect(owed).toBe(1)
  let last = first, calls = 1
  while (owed && calls < 50) { last = step(); calls++ }
  expect(last).toEqual(all)
  // The same walls as made all at once.
  expect(terrainWallItems(w).map((i) => i.key).sort()).toEqual(terrainWallItems(field(6)).map((i) => i.key).sort())
})

it('one ranked Infinity is left out, and is no reason to be called again', () => {
  const w = field(4), said: boolean[] = []
  const got = keys(terrainWallItems(w, (s) => (s.off[0] <= 1 ? null : Infinity), (more) => said.push(more)))
  expect([0, 1, 2, 3].map((x) => got.has(w.slotAt(x, 0, 0)!.key))).toEqual([true, true, false, false])
  expect(said).toEqual([false])
})

it('a block mined near you is out of the walls at the next call, however many wait', () => {
  const w = field(6)
  const now = (s: ChunkSlot): number | null => (s.off[0] <= 0 ? null : s.off[0])
  const before = terrainWallItems(w, now).find((i) => i.key.endsWith(':000'))!
  w.setCs(1, 0, 1, 0)
  const after = terrainWallItems(w, now).find((i) => i.key === before.key)!
  expect(after.shard.faces.length).not.toBe(before.shard.faces.length)
})

it('one that waits to be made again keeps the walls it had', () => {
  const w = field(4)
  const had = terrainWallItems(w).length
  // Both the farthest two change; only one has a turn in this call.
  w.setCs(32 * 2 + 5, 0, 5, 0); w.setCs(32 * 3 + 5, 0, 5, 0)
  const now = (s: ChunkSlot): number | null => (s.off[0] <= 1 ? null : s.off[0])
  let more = false
  const first = terrainWallItems(w, now, (m) => { more = m })
  expect(first.length).toBe(had)
  while (more) { more = false; terrainWallItems(w, now, (m) => { more = m }) }
  const whole = field(4)
  whole.setCs(32 * 2 + 5, 0, 5, 0); whole.setCs(32 * 3 + 5, 0, 5, 0)
  const faces = (x: TerrainWorld): number => terrainWallItems(x).reduce((n, i) => n + i.shard.faces.length, 0)
  expect(terrainWallItems(w, now).reduce((n, i) => n + i.shard.faces.length, 0)).toBe(faces(whole))
})

it('beside you, a neighbour that comes can wait, one that changes cannot', () => {
  const w = field(3), near = (): null => null
  const slot = w.slotAt(1, 0, 0)!
  const faces = (): number => terrainWallItems(w, near).filter((i) => i.key.includes(slot.key)).reduce((n, i) => n + i.shard.faces.length, 0)
  const both = faces()
  // The neighbour gone: open on that side at once.
  const was = w.slotAt(2, 0, 0)!, blocks = was.blocks!
  w.drop(was)
  const open = faces()
  expect(open).toBeGreaterThan(both)
  // Back, with another chunk that is all new: that one has walls at once, and this one is first in turn.
  const back = w.slotAt(2, 0, 0, true)!
  w.setBlocks(back.key, blocks.slice(), blocks.slice())
  let more = 0
  const items = terrainWallItems(w, near, (m) => { if (m) more++ })
  expect(items.some((i) => i.key.includes(back.key))).toBe(true)
  expect(more).toBe(0)
  expect(faces()).toBe(both)
  // A block of the neighbour's at the border goes: the face behind it is there at the next call.
  w.setCs(64, 0, 5, 0)
  expect(faces()).toBeGreaterThan(both)
})

it('with no time, a cube a call: ends the same, also when a block goes halfway', () => {
  const w = field(3), all = (): null | number => 1
  let more = true, calls = 0
  while (more && calls < 1000) {
    more = false
    terrainWallItems(w, (s) => (s.off[0] === 1 ? all() : null), (m) => { more = m }, 0)
    if (++calls === 30) w.setCs(32 + 1, 0, 1, 0)
  }
  expect(calls).toBeGreaterThan(64)
  const whole = field(3)
  whole.setCs(32 + 1, 0, 1, 0)
  const plain = (x: TerrainWorld): unknown[] => terrainWallItems(x).map((i) => [i.key, i.shard.vertices, i.shard.faces]).sort((a, b) => String(a[0]).localeCompare(String(b[0])))
  expect(plain(w)).toEqual(plain(whole))
})
