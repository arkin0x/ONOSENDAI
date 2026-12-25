/**
 * salvage.test.ts: Salvage's rules alone (lib/salvage/salvage.ts) and their place in the synced record: no merge, in
 * any order and with an app from before Salvage writing in between, loses a tier or an unused Salvage or makes one.
 */

import { describe, expect, it } from 'vitest'
import * as OLD from './fixtures/recordBeforeSalvage'
import { MAX_RECORD_CHARS, decodeRecord, emptyRecord, encodeRecord, foldIdle, inventoryFrom, mergeRecords, planRecord, totalsOf, withDelta, type InventoryRecord } from '../../inventoryRecord'
import { dropRowKey, emptyInventory } from '../../terrain/terrainDb'
import { DROPS_MOST, dropBlocks, joinDrops, joinNear, packDrops, salvagedCells, tidyDrops, type Drop } from '../../terrain/quarry'
import { CELLS_NEEDED, PICKED, ROOMS_NEEDED, SALVAGE_SHARES, fitName, isSalvageCounter, madeName, nextFit, salvageAdds, salvagePick, salvageProgress, salvageState, type SalvagedAt } from '../salvage'
import { SALVAGE_KEYS, salvageWhat } from '../../blueprint/gameCard'
import { SALVAGE_1_RECIPE, SALVAGE_2_RECIPE, SALVAGE_3_RECIPE, GIBSONITE } from '../../blueprint/recipes'
import { keyOf } from '../../blueprint/keyClient'
import { bytesToHex } from '../../events'

const ME = 'ab'.repeat(32)
const A = '0123456789abcdef', B = 'fedcba9876543210', C = '5555555555555555'
const NOW = 1_796_000_000
type Names = Record<string, number>

const gain = (r: InventoryRecord, id: string, salvage: Names, at = NOW): InventoryRecord => withDelta(r, id, { add: {}, spend: {}, compiler: false, salvage }, at)
const cell = (i: number, room = 0): SalvagedAt => ({ x: String(10n ** 24n + BigInt(room) * 4096n), y: String(5n * 10n ** 23n + BigInt(i)), z: String(7n * 10n ** 23n), plane: 0 })
/** `cells` picked up one drop at a time by device `id`. */
const pick = (r: InventoryRecord, id: string, cells: readonly SalvagedAt[], each = 1): InventoryRecord => {
  for (let i = 0; i < cells.length; i += each) r = withDelta(r, id, { add: salvageAdds(r, id, ME, cells.slice(i, i + each)), spend: {}, compiler: false }, NOW)
  return r
}
const state = (r: InventoryRecord) => salvageState(r.tools)
/** Every order three records can meet in. */
const orders = (a: InventoryRecord, b: InventoryRecord, c: InventoryRecord): InventoryRecord[] =>
  [[a, b, c], [a, c, b], [b, a, c], [b, c, a], [c, a, b], [c, b, a]].flatMap(([x, y, z]) => [mergeRecords(mergeRecords(x, y), z), mergeRecords(x, mergeRecords(y, z))])

describe('what is on which tool', () => {
  it('the pod has Salvage I of its own, and the shares are his 25, 50 and 75', () => {
    expect(salvageState(undefined)).toEqual({ tier: { compiler: 0, pod: 1 }, unused: { 1: 0, 2: 0, 3: 0 }, any: false })
    expect(SALVAGE_SHARES).toEqual([0, 0.25, 0.5, 0.75])
  })

  it('goes on in order: a II alone fits only the pod, and a III nothing until a II is on', () => {
    const two = salvageState({ [madeName(2, 'p')]: 1 })
    expect(nextFit(two, 'compiler')).toBeNull()
    expect(nextFit(two, 'pod')).toBe(2)
    expect(nextFit(salvageState({ [madeName(3, 'p')]: 1 }), 'pod')).toBeNull()
    // Fitted names with nothing made under them put nothing on.
    expect(salvageState({ [fitName(1, 'compiler')]: 1, [fitName(3, 'pod')]: 1 }).tier).toEqual({ compiler: 0, pod: 1 })
  })

  it('never more on tools than were made, whatever names a record holds', () => {
    const names = [madeName(1, 'a'), madeName(2, 'b'), madeName(3, 'c'), fitName(1, 'compiler'), fitName(2, 'compiler'), fitName(2, 'pod'), fitName(3, 'compiler'), fitName(3, 'pod')]
    for (let bits = 0; bits < 1 << names.length; bits++) {
      const has = names.filter((_, i) => bits & (1 << i))
      const s = salvageState(Object.fromEntries(has.map((n, i) => [n, 1 + ((i * 7) % 5)])))
      for (const t of [1, 2, 3] as const) {
        const made = has.filter((n) => n.startsWith(`salvage_${t}_`)).length
        const on = Number(s.tier.compiler >= t) + Number(s.tier.pod >= t && t > 1)
        expect(on + s.unused[t]).toBe(made)
        expect(s.unused[t]).toBeGreaterThanOrEqual(0)
      }
    }
  })
})

describe('two devices at once', () => {
  const made = gain(gain(emptyRecord(), A, { [madeName(1, 'a')]: NOW }), A, { [madeName(2, 'b')]: NOW })

  it('the one Salvage II put on the Compiler here and the pod there: the earlier stands, in every order, and the Gibsonite is spent once', () => {
    const onA = gain(gain(made, A, { [fitName(1, 'compiler')]: NOW + 1 }), A, { [fitName(2, 'compiler')]: NOW + 5 })
    const onB = gain(made, B, { [fitName(2, 'pod')]: NOW + 3 })
    for (const r of orders(onA, onB, made)) {
      expect(state(r).tier).toEqual({ compiler: 1, pod: 2 })
      expect(state(r).unused).toEqual({ 1: 0, 2: 0, 3: 0 })
      // A second Salvage II goes where the other device had put it, without being asked again.
      expect(state(gain(r, C, { [madeName(2, 'later')]: NOW + 9 })).tier).toEqual({ compiler: 2, pod: 2 })
    }
  })

  it('a III whose tool lost its II to the other device is back in the bag, not gone', () => {
    const onA = gain(gain(made, A, { [madeName(3, 'c')]: NOW, [fitName(1, 'compiler')]: NOW + 1 }), A, { [fitName(2, 'compiler')]: NOW + 5, [fitName(3, 'compiler')]: NOW + 6 })
    const r = mergeRecords(onA, gain(made, B, { [fitName(2, 'pod')]: NOW + 3 }))
    expect(state(r).tier).toEqual({ compiler: 1, pod: 2 })
    expect(state(r).unused[3]).toBe(1)
  })

  it('a III stays on the tool it is on when another II is made, though the other device had put it on the other tool first', () => {
    const one = gain(made, A, { [madeName(3, 'c')]: NOW, [fitName(1, 'compiler')]: NOW + 1 })
    for (const [stays, loses] of [['compiler', 'pod'], ['pod', 'compiler']] as const) {
      const here = gain(gain(one, A, { [fitName(2, stays)]: NOW + 3 }), A, { [fitName(3, stays)]: NOW + 8 })
      const there = gain(gain(one, B, { [fitName(2, loses)]: NOW + 5 }), B, { [fitName(3, loses)]: NOW + 6 })
      for (const r of orders(here, there, one)) {
        expect(state(r).tier[stays]).toBe(3)
        const more = state(gain(r, C, { [madeName(2, 'later')]: NOW + 60 }))
        expect(more.tier[stays]).toBe(3)
        expect(more.tier[loses]).toBe(2)
      }
    }
  })

  it('another one made never takes anything off a tool, whatever was fitted before it', () => {
    const fits = [fitName(1, 'compiler'), fitName(2, 'compiler'), fitName(2, 'pod'), fitName(3, 'compiler'), fitName(3, 'pod')]
    let seed = 7
    const roll = (n: number): number => (seed = (seed * 48271) % 2147483647) % n
    for (let i = 0; i < 3000; i++) {
      const names: Names = {}
      for (let k = roll(5); k >= 0; k--) names[madeName((1 + roll(3)) as 1 | 2 | 3, `m${k}`)] = NOW + roll(20)
      for (const f of fits) if (roll(4)) names[f] = NOW + roll(20)
      const was = salvageState(names)
      const now = salvageState({ ...names, [madeName((1 + roll(3)) as 1 | 2 | 3, 'new')]: NOW + 20 + roll(5) })
      for (const tool of ['compiler', 'pod'] as const) expect(now.tier[tool]).toBeGreaterThanOrEqual(was.tier[tool])
    }
  })

  it('the same prize taken in two tabs is one Salvage; two prizes on two devices are two', () => {
    const one = mergeRecords(gain(emptyRecord(), A, { [madeName(1, 'same')]: NOW }), gain(emptyRecord(), B, { [madeName(1, 'same')]: NOW + 4 }))
    expect(state(one).unused[1]).toBe(1)
    for (const r of orders(gain(emptyRecord(), A, { [madeName(1, 'x')]: NOW }), gain(emptyRecord(), B, { [madeName(1, 'y')]: NOW }), emptyRecord())) expect(state(r).unused[1]).toBe(2)
  })
})

describe('an app from before Salvage writing the record in between', () => {
  const cells = Array.from({ length: 40 }, (_, i) => cell(i, i % 10))
  let r = gain(emptyRecord(), A, { [madeName(1, 'a')]: NOW, [madeName(2, 'b')]: NOW, [madeName(2, 'spare')]: NOW, [fitName(1, 'compiler')]: NOW + 1, [fitName(2, 'compiler')]: NOW + 2 })
  r = pick(withDelta(r, A, { add: { charge: 7, 3: 9 }, spend: {}, compiler: true }, NOW), A, cells)

  it('it reads, merges its own older copy, mines, spends and writes: every tier, unused Salvage, cell and room is still there', () => {
    const its = OLD.withDelta(OLD.emptyRecord(), B, { add: { 1: 5 }, spend: {}, compiler: true }, NOW - 9)
    for (const merged of [OLD.mergeRecords(its, OLD.decodeRecord(encodeRecord(r))), OLD.mergeRecords(OLD.decodeRecord(encodeRecord(r)), its)]) {
      const wrote = OLD.withDelta(merged, B, { add: { 9: 3 }, spend: { 1: 2 }, compiler: false }, NOW + 5)
      const back = decodeRecord(OLD.planRecord(wrote, B, NOW + 6).text)
      expect(state(back)).toEqual(state(r))
      expect(state(back).unused[2]).toBe(1)
      expect(salvageProgress(back)).toEqual({ cells: 40, rooms: 10 })
      expect(totalsOf(back)).toMatchObject({ charge: 7, 1: 3, 3: 9, 9: 3 })
    }
  })

  it('it folds the idle device that counted them: still there, and that device waking adds none twice', () => {
    const folded = decodeRecord(OLD.encodeRecord(OLD.foldIdle(OLD.decodeRecord(encodeRecord(r)), B, NOW + 90 * 86_400, 10)))
    expect(folded.devices[A]).toBeUndefined()
    expect(state(folded)).toEqual(state(r))
    expect(salvageProgress(folded)).toEqual({ cells: 40, rooms: 10 })
    expect(salvageProgress(mergeRecords(folded, r))).toEqual({ cells: 40, rooms: 10 })
    // Another device picking them up again counts them again: a plain count.
    expect(salvageProgress(pick(mergeRecords(folded, r), C, cells))).toEqual({ cells: 80, rooms: 10 })
  })
})

describe('what counts toward the next recipe', () => {
  it('every salvaged block picked up counts, on every device, the same cell picked up again too; its room once', () => {
    const r = pick(pick(emptyRecord(), A, [cell(1), cell(1), cell(2)]), B, [cell(1), cell(2), cell(3)])
    expect(salvageProgress(r)).toEqual({ cells: 6, rooms: 1 })
    expect(salvageAdds(r, C, ME, [cell(1), cell(3)])).toEqual({ [PICKED]: 2 })
  })

  it('picked up in one handful or one by one, the count is the same, and merging copies of different ages never lowers it', () => {
    const cells = Array.from({ length: 50 }, (_, i) => cell(i, i % 4))
    expect(salvageProgress(pick(emptyRecord(), A, cells, 50))).toEqual({ cells: 50, rooms: 4 })
    const early = pick(emptyRecord(), A, cells.slice(0, 20)), late = pick(early, A, cells.slice(20))
    const b = pick(early, B, cells.slice(10, 45))
    for (const r of orders(early, late, b)) expect(salvageProgress(r)).toEqual({ cells: 85, rooms: 4 })
  })

  it('what an earlier version counted block by block counts on, and the count goes on from there', () => {
    // Three cells in one counter and one in the next, as the version before wrote them.
    const marks = { [`sc${A.slice(0, 6)}_0`]: 1 + 2 * 2 ** 17 + 3 * 2 ** 34, [`sc${A.slice(0, 6)}_1`]: 4 }
    const was = withDelta(emptyRecord(), A, { add: marks, spend: {}, compiler: false }, NOW)
    expect(salvageProgress(was).cells).toBe(4)
    const now = pick(was, B, Array.from({ length: 10 }, (_, i) => cell(i)))
    expect(salvageProgress(now).cells).toBe(14)
    expect(Object.keys(now.devices[B].a).filter((k) => k.startsWith('sc'))).toEqual([])
    expect(salvageProgress(decodeRecord(encodeRecord(now))).cells).toBe(14)
  })

  it('stops at 10,000 and 16, and stays small: 40,000 is the limit, and a full record adds under 2,000', () => {
    expect([CELLS_NEEDED, ROOMS_NEEDED]).toEqual([10_000, 16])
    let r = emptyRecord()
    for (let i = 0; i < 254; i++) r = withDelta(r, A, { add: { [String(i + 1)]: 123_456 }, spend: { [String(i + 1)]: 100_000 }, compiler: i === 0 }, NOW)
    const before = encodeRecord(r).length
    r = gain(r, A, { [madeName(1, 'a')]: NOW, [madeName(2, 'b')]: NOW, [madeName(2, 'c')]: NOW, [madeName(3, 'd')]: NOW, [madeName(3, 'e')]: NOW, [fitName(1, 'compiler')]: NOW, [fitName(2, 'compiler')]: NOW + 1, [fitName(2, 'pod')]: NOW + 2, [fitName(3, 'compiler')]: NOW + 3, [fitName(3, 'pod')]: NOW + 4 })
    r = pick(r, A, Array.from({ length: 10_400 }, (_, i) => cell(i, i % 40)), 400)
    expect(salvageProgress(r)).toEqual({ cells: CELLS_NEEDED, rooms: ROOMS_NEEDED })
    expect(salvageAdds(r, A, ME, [cell(50_000, 5000)])).toEqual({})
    const counters = Object.keys(r.devices[A].a).filter(isSalvageCounter)
    expect(counters.length).toBeLessThanOrEqual(1 + ROOMS_NEEDED)
    const after = encodeRecord(r).length
    expect(after - before).toBeLessThan(2000)
    expect(after).toBeLessThan(MAX_RECORD_CHARS / 10)
    // Written and read back whole, and nothing of it is a thing you carry.
    expect(salvageProgress(decodeRecord(planRecord(r, A, NOW).text))).toEqual({ cells: CELLS_NEEDED, rooms: ROOMS_NEEDED })
    const inv = inventoryFrom(emptyInventory(), r)
    expect(Object.keys(inv.counts)).toHaveLength(254)
    expect(inv.hotbar.every((h) => Number.isInteger(h))).toBe(true)
  })

  it('folding a device keeps its count and rooms', () => {
    const r = pick(emptyRecord(), A, Array.from({ length: 31 }, (_, i) => cell(i, i % 3)))
    const f = foldIdle(r, B, NOW + 90 * 86_400, 10)
    expect(f.devices[A]).toBeUndefined()
    expect(salvageProgress(decodeRecord(encodeRecord(f)))).toEqual({ cells: 31, rooms: 3 })
  })
})

describe('what comes back', () => {
  it('never more than there was, none twice, at any roll', () => {
    for (const share of [0.25, 0.5, 0.75]) for (const n of [0, 1, 2, 3, 5, 21, 400]) for (const roll of [0, 0.3, 0.999999, 1]) {
      const got = salvagePick(n, share, () => roll)
      expect(new Set(got).size).toBe(got.length)
      expect(got.every((i) => i >= 0 && i < n)).toBe(true)
      expect(Math.abs(got.length - n * share)).toBeLessThan(1)
    }
    expect(salvagePick(10, 0)).toEqual([])
    expect(salvagePick(3, 5)).toHaveLength(3)
  })

  it('is the tier\'s share over many small smashes', () => {
    let got = 0
    for (let i = 0; i < 20_000; i++) got += salvagePick(5, 0.25).length
    expect(got / 100_000).toBeCloseTo(0.25, 1)
  })
})

describe('drops that stand for several blocks (lib/terrain/quarry.ts)', () => {
  const O = { x: 10n ** 24n, y: 5n * 10n ** 23n, z: 7n * 10n ** 23n }
  /** `n` blocks of kinds 1 to `kinds`, one in three placed (so not counted), from `dx`. */
  const blocks = (n: number, kinds: number, dx = 0) => Array.from({ length: n }, (_, i) => ({ at: [dx + (i % 16), Math.floor(i / 256), Math.floor(i / 16) % 16] as const, carry: 1 + (i % kinds), salvaged: i % 3 !== 0 }))
  const where = (b: ReturnType<typeof blocks>[number]): string => `${O.x + BigInt(b.at[0])},${O.y + BigInt(b.at[1])},${O.z + BigInt(b.at[2])},0`
  const byKind = (ds: readonly Drop[]): Record<number, number> => { const out: Record<number, number> = {}; for (const d of ds) out[d.id] = (out[d.id] ?? 0) + dropBlocks(d); return out }
  const cellsOf = (ds: readonly Drop[]): string[] => ds.flatMap(salvagedCells).map((c) => `${c.x},${c.y},${c.z},${c.plane}`).sort()
  const same = (ds: readonly Drop[], bs: ReturnType<typeof blocks>): void => {
    const want: Record<number, number> = {}
    for (const b of bs) want[b.carry] = (want[b.carry] ?? 0) + 1
    expect(byKind(ds)).toEqual(want)
    expect(cellsOf(ds)).toEqual(bs.filter((b) => b.salvaged).map(where).sort())
  }

  it('never more than 343, every block and every counted cell still there, whatever the kinds', () => {
    for (const [n, kinds] of [[1, 1], [343, 5], [344, 1], [344, 254], [3072, 1], [3072, 7], [4096, 254]] as const) {
      const bs = blocks(n, kinds)
      const ds = packDrops(bs, O, 0, 1000)
      expect(ds.length).toBeLessThanOrEqual(DROPS_MOST)
      if (n <= DROPS_MOST) expect(ds).toHaveLength(n)
      same(ds, bs)
      // Kept and read back whole.
      same(tidyDrops(JSON.parse(JSON.stringify(ds)), 1000), bs)
    }
  })

  it('ten big smashes: what floats stays at 343, a kind that is new there has its own, and nothing is lost', () => {
    let floating: Drop[] = []
    const all: ReturnType<typeof blocks> = []
    for (let i = 0; i < 10; i++) {
      const bs = blocks(3072, i < 5 ? 4 : 6, 16 * i).map((b) => ({ ...b, at: [b.at[0], b.at[1], b.at[2]] as const }))
      all.push(...bs)
      const { add, joins } = joinNear(packDrops(bs, O, 0, 1000 + i), floating)
      const was = new Set(joins.map((j) => j.was))
      floating = [...floating.filter((d) => !was.has(d)), ...joins.map((j) => joinDrops(j.was, j.more, j.expires)), ...add]
      expect(floating.length).toBeLessThanOrEqual(DROPS_MOST + (i < 5 ? 0 : 2))
      expect(new Set(floating.map((d) => dropRowKey('me', d))).size).toBe(floating.length)
      same(floating, all)
    }
  })
})

describe('its words', () => {
  it('Salvage I speaks of the Compiler alone: the Swarm Pod has its own; II and III of both', () => {
    expect(salvageWhat(1)).toBe('On the Compiler, 25% of a smash comes back.')
    expect(salvageWhat(2)).toBe('On the Compiler, 50% of a smash comes back. On the Swarm Pod, 50% of missiles bring back a block.')
    expect(salvageWhat(3)).toMatch(/On the Swarm Pod, 75%/)
  })
})

describe('the recipes', () => {
  it.each([[1, SALVAGE_1_RECIPE, 21], [2, SALVAGE_2_RECIPE, 37], [3, SALVAGE_3_RECIPE, 49]] as const)('Salvage %i: its key and lookup by the real derivation, one Gibsonite', async (tier, recipe, blocks) => {
    const k = await keyOf(recipe)
    expect(bytesToHex(k.key)).toBe(SALVAGE_KEYS[tier].key)
    expect(k.lookup).toBe(SALVAGE_KEYS[tier].lookup)
    const ids = [...recipe.cells].filter(Boolean)
    expect(ids).toHaveLength(blocks)
    expect(ids.filter((id) => id === GIBSONITE)).toHaveLength(1)
  }, 60_000)
})
