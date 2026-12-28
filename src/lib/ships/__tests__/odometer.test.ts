/**
 * odometer.test.ts - the sums of TRIP and ODO (lib/ships/odometer.ts): what a frame's move counts, what it never
 * counts (a jump, a hyperspace leap, a number that is not one), how the display writes it, and that the synced record
 * never loses or doubles a gibson however two devices' copies cross.
 */
import { describe, expect, it } from 'vitest'
import { ODO_WIDTH, SPIKE_FLOOR, SPIKE_SHARE, SPIKE_SLACK, frameMove, odoDelta, odoItem, odoOf, odoText, type WalkerAt } from '../odometer'
import { decodeRecord, emptyRecord, encodeRecord, foldIdle, mergeRecords, newDeviceId, withDelta, type InventoryRecord } from '../../inventoryRecord'

const at = (x: bigint, fz = 0, step = 1, y = 0n, z = 0n): WalkerAt => ({ anchor: { x, y, z }, frac: { x: 0, y: 0, z: fz }, stepGibsons: step })
const DT = 1 / 60
const TOP = 36

describe('a frame of flight', () => {
  it('counts the straight-line move, the anchor and the smooth position together', () => {
    expect(frameMove(at(0n, 0.1), at(0n, 0.4), DT, TOP)).toBeCloseTo(0.3)
    expect(frameMove({ anchor: { x: 0n, y: 0n, z: 0n }, frac: { x: 0.3, y: 0, z: 0 }, stepGibsons: 1 }, { anchor: { x: 0n, y: 0n, z: 0n }, frac: { x: 0, y: 0, z: 0.4 }, stepGibsons: 1 }, DT, TOP)).toBeCloseTo(0.5)
  })

  it('a crossing onto the next gibson moves the anchor one and the smooth position back one: no jump', () => {
    expect(frameMove(at(0n, 0.45), { anchor: { x: 0n, y: 0n, z: 1n }, frac: { x: 0, y: 0, z: -0.5 }, stepGibsons: 1 }, DT, TOP)).toBeCloseTo(0.05)
  })

  it('held still by a wall, nothing', () => {
    expect(frameMove(at(5n, 0.3), at(5n, 0.3), DT, TOP)).toBe(0)
  })

  it('at a zoom, in gibsons: a step is 2^scale of them', () => {
    expect(frameMove(at(0n, 0, 8), at(0n, 0.25, 8), DT, TOP)).toBeCloseTo(2)
  })

  it('a teleport, a respawn or a derez (the anchor moved at once, far): the frame counts nothing', () => {
    expect(frameMove(at(0n), at(1000n), DT, TOP)).toBe(0)
    expect(frameMove(at(0n), at(-64n), 0.25, TOP)).toBe(0)
  })

  it('a hyperspace jump, across the axis: nothing', () => {
    expect(frameMove(at(0n), at(1n << 80n), DT, TOP)).toBe(0)
    expect(frameMove(at(1n << 84n), at(-(1n << 84n)), 0.25, TOP)).toBe(0)
  })

  it('the spike guard: the fastest a ship flies in the frame, and a gibson more, counts; past it nothing', () => {
    const most = Math.max(SPIKE_FLOOR, SPIKE_SHARE * TOP) * DT + SPIKE_SLACK
    expect(frameMove(at(0n), at(0n, most - 0.001), DT, TOP)).toBeCloseTo(most - 0.001)
    expect(frameMove(at(0n), at(0n, most + 0.01), DT, TOP)).toBe(0)
    // A ship whose top is unknown is held to the floor.
    expect(frameMove(at(0n), at(0n, 1.2), DT, Number.NaN)).toBeCloseTo(1.2)
    expect(frameMove(at(0n), at(0n, 2), DT, Number.NaN)).toBe(0)
  })

  it('a number that is not one anywhere, no time, or a change of zoom: nothing', () => {
    const broken: WalkerAt = { anchor: { x: 0n, y: 0n, z: 0n }, frac: { x: Number.NaN, y: 0, z: 0 }, stepGibsons: 1 }
    expect(frameMove(at(0n), broken, DT, TOP)).toBe(0)
    expect(frameMove(broken, at(0n), DT, TOP)).toBe(0)
    expect(frameMove(at(0n), { ...at(0n), frac: { x: Infinity, y: 0, z: 0 } }, DT, TOP)).toBe(0)
    expect(frameMove(at(0n), at(0n, 0.2), 0, TOP)).toBe(0)
    expect(frameMove(at(0n), at(0n, 0.2), Number.NaN, TOP)).toBe(0)
    expect(frameMove(at(0n), at(0n, 0.2), -1, TOP)).toBe(0)
    expect(frameMove(at(0n, 0, 1), at(0n, 0.2, 2), DT, TOP)).toBe(0)
  })
})

describe('as the display writes it', () => {
  it('whole gibsons under ten thousand, then three figures with K, M and B, never rounded up', () => {
    const cases: Array<[number, string]> = [
      [0, '0'], [0.9, '0'], [7, '7'], [950, '950'], [9999, '9999'], [10_000, '10.0K'], [12_345, '12.3K'], [98_765, '98.7K'],
      [100_000, '100K'], [999_999, '999K'], [1_000_000, '1.00M'], [1_150_000, '1.15M'], [1_999_999, '1.99M'], [12_345_678, '12.3M'],
      [999_999_999, '999M'], [1e9, '1.00B'], [5e12, '999B'],
    ]
    for (const [g, text] of cases) expect([g, odoText(g).trim()]).toEqual([g, text])
  })

  it('always the same width, so nothing moves as it grows', () => {
    for (const g of [0, 5, 42, 999, 1000, 9999, 10_000, 99_999, 123_456, 1e6, 1e7, 1e8, 1e9, 1e12, -5, Number.NaN, Infinity]) expect(odoText(g)).toHaveLength(ODO_WIDTH)
  })
})

describe('kept in the synced record', () => {
  const KIND = 'sailfin'
  const add = (r: InventoryRecord, device: string, gibsons: number, nowS = 1_800_000_000): InventoryRecord => withDelta(r, device, odoDelta(KIND, gibsons)!, nowS)

  it('as whole gibsons added to its own item, the part of a gibson left for later; nothing for none or a broken number', () => {
    expect(odoItem(KIND)).toBe('odo_sailfin')
    expect(odoDelta(KIND, 12.9)).toEqual({ add: { odo_sailfin: 12 }, spend: {}, compiler: false })
    for (const g of [0, 0.99, -3, Number.NaN, Infinity]) expect(odoDelta(KIND, g)).toBeNull()
  })

  it('each kind keeps its own', () => {
    const r = withDelta(add(emptyRecord(), 'aaaa', 100), 'aaaa', odoDelta('skiff', 7)!, 1_800_000_000)
    expect([odoOf(r, 'sailfin'), odoOf(r, 'skiff'), odoOf(r, 'brawler')]).toEqual([100, 7, 0])
  })

  it('two devices flying at once never lose a gibson, whichever copy lands first, and a copy merged twice counts once', () => {
    // Both start from the same record, then fly apart, offline.
    const base = add(emptyRecord(), 'phone', 1000)
    const phone = add(add(base, 'phone', 250), 'phone', 50)
    const tablet = add(base, 'tablet', 400)
    const ab = mergeRecords(phone, tablet), ba = mergeRecords(tablet, phone)
    expect(odoOf(ab, KIND)).toBe(1000 + 300 + 400)
    expect(odoOf(ba, KIND)).toBe(1700)
    expect(odoOf(mergeRecords(ab, ab), KIND)).toBe(1700)
    // An older copy of the phone's (before its last 50) arriving late takes nothing away.
    expect(odoOf(mergeRecords(ab, add(base, 'phone', 250)), KIND)).toBe(1700)
    // Nor does the relay's old record written back over a newer one.
    expect(odoOf(mergeRecords(base, ab), KIND)).toBe(1700)
  })

  it('through the sealed text and back, and when the oldest devices are folded together, the sum stays', () => {
    // Devices long idle, folded together into the writing device's entry (RETIRED DEVICES, lib/inventoryRecord.ts).
    let r = emptyRecord()
    for (let i = 0; i < 40; i++) r = add(r, newDeviceId(), 10 + i, 1_700_000_000 + i)
    const me = newDeviceId()
    r = add(r, me, 5, 1_800_000_000)
    const total = odoOf(r, KIND)
    const rec = foldIdle(r, me, 1_800_000_000, 600)
    expect(rec.retired).toBeDefined()
    expect(odoOf(rec, KIND)).toBe(total)
    expect(odoOf(decodeRecord(encodeRecord(rec)), KIND)).toBe(total)
    // A device folded away and its old entry merged back in later is still counted once.
    expect(odoOf(mergeRecords(rec, r), KIND)).toBe(total)
  })
})
