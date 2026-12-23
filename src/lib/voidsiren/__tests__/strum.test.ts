/** strum.test.ts: pressing and strumming the Voidsiren's own tines (strum.ts), on the tines as a phone and a desktop show them. */
import { describe, expect, it } from 'vitest'
import { PerspectiveCamera, Euler, Vector3 } from 'three'
import { TINE_ROW, tineY } from '../model'
import { OPEN, POSE_ORDER, aimCamera, tineLines, type Box } from '../pose'
import { Strum, along, tineUnder, type TineLine } from '../strum'

const ALL = Array.from({ length: 19 }, (_, i) => i), BACK = [...ALL].reverse()
const PHONE: Box = { width: 310, height: 597, heldFoot: 101, sizeFoot: 61 }, DESK: Box = { width: 402, height: 778, heldFoot: 101, sizeFoot: 77 }, SMALL: Box = { width: 137, height: 263, heldFoot: 101, sizeFoot: 61 }
const xAt = (t: TineLine, y: number): number => t.x0 + ((t.x1 - t.x0) * (y - t.y0)) / (t.y1 - t.y0)

for (const [name, box] of [['a phone', PHONE], ['a desktop', DESK], ['a small phone on its side', SMALL]] as const) describe(`on ${name}`, () => {
  const lines = tineLines(box), left = Math.min(...lines.map((t) => Math.min(t.x0, t.x1))) - 40, right = Math.max(...lines.map((t) => Math.max(t.x0, t.x1))) + 40
  const top = Math.max(...lines.map((t) => t.y0)), foot = Math.min(...lines.filter((t) => !t.sharp).map((t) => t.y1)), y = (top + foot) / 2
  const sweep = (from: number, to: number, places: number, h0 = y, h1 = y): number[] => {
    const s = new Strum(), got = [s.down(1, lines, { x: from, y: h0 })].filter((i) => i >= 0)
    for (let i = 1; i <= places; i++) got.push(...s.move(1, lines, { x: from + ((to - from) * i) / places, y: h0 + ((h1 - h0) * i) / places }).map((c) => c.index))
    return got
  }
  it('the tines are where they are drawn, their middles too', () => {
    const cam = new PerspectiveCamera(50, 1, 0.05, 40), p = aimCamera(cam, box, true), turn = new Euler(p.tilt, p.yaw, p.roll, POSE_ORDER)
    cam.updateMatrixWorld()
    TINE_ROW.forEach((t, i) => {
      for (const [k, room] of [[0, 0.5], [0.5, 2.5], [1, 0.5]]) {
        const v = new Vector3(t.x, k ? tineY(t, k) : t.y, t.root + k * t.len).applyEuler(turn).add(new Vector3(p.x, p.y, p.z)).project(cam)
        const sx = ((v.x + 1) / 2) * box.width, sy = ((1 - v.y) / 2) * box.height
        expect(Math.abs(xAt(lines[i], sy) - sx)).toBeLessThan(room)
      }
    })
    expect(OPEN.outline).toHaveLength(4)
  })
  it('pressed on its middle, each plain and each sharp is the one under the finger, near its point and near the bridge', () => {
    for (const [i, t] of lines.entries()) for (const k of [0.1, 0.5, 0.95]) { const h = t.y0 + (t.y1 - t.y0) * k; expect(tineUnder(lines, { x: xAt(t, h), y: h })).toBe(i) }
  })
  it('under a sharp\'s point a press is on a plain one; far off, on none', () => {
    const t = lines[9], sharp = t.sharp ? 9 : 8, h = lines[sharp].y1 + 12
    expect(lines[tineUnder(lines, { x: xAt(lines[sharp], h), y: h })].sharp).toBe(false)
    expect(tineUnder(lines, { x: left, y })).toBe(-1)
    expect(tineUnder(lines, { x: xAt(lines[9], top), y: Math.max(...lines.map((l) => l.y1)) + 30 })).toBe(-1)
  })
  it('swept across, slowly or in a single jump, level or on a slant: all nineteen in order, both ways', () => {
    for (const places of [1, 2, 3, 7, 40, 400]) {
      expect(sweep(left, right, places)).toEqual(ALL)
      expect(sweep(right, left, places)).toEqual(BACK)
      expect(sweep(left, right, places, y - 15, y + 15)).toEqual(ALL)
    }
    // Low down, past the sharps' points, as well.
    expect(sweep(left, right, 5, foot - 2, foot - 2)).toEqual(ALL)
  })
  it('there and back in one go: each sounds again, the last ones too', () => {
    const s = new Strum(), got: number[] = []
    s.down(1, lines, { x: left, y })
    for (const x of [right, left]) got.push(...s.move(1, lines, { x, y }).map((c) => c.index))
    expect(got).toEqual([...ALL, ...BACK])
  })
  it('resting on one, trembling a little: one note', () => {
    for (const i of ALL) {
      const s = new Strum(), x = xAt(lines[i], y), room = Math.min(...[i - 1, i + 1].filter((k) => k >= 0 && k <= 18).map((k) => Math.abs(xAt(lines[k], y) - x))) * 0.4
      expect(s.down(1, lines, { x, y })).toBe(i)
      for (let k = 0; k < 40; k++) expect(s.move(1, lines, { x: x + (k % 2 ? room : -room), y: y + (k % 3) })).toEqual([])
    }
  })
  it('on the border of two: no note after the first', () => {
    const s = new Strum(), x = (xAt(lines[7], y) + xAt(lines[8], y)) / 2, one = (xAt(lines[8], y) - xAt(lines[7], y)) * 0.12
    s.down(1, lines, { x, y })
    for (let k = 0; k < 40; k++) expect(s.move(1, lines, { x: x + (k % 2 ? one : -one), y })).toEqual([])
  })
  it('over or under them nothing sounds', () => {
    const under = Math.max(...lines.map((l) => l.y1)) + 40
    expect(sweep(left, right, 6, under, under)).toEqual([])
    expect(sweep(left, right, 6, top - 60, top - 60)).toEqual([])
  })
  it('two fingers, each its own sweep; one lifted plays no more', () => {
    const s = new Strum(), a: number[] = [], b: number[] = []
    s.down(1, lines, { x: left, y }); s.down(2, lines, { x: right, y })
    for (let k = 1; k <= 9; k++) {
      a.push(...s.move(1, lines, { x: left + ((right - left) * k) / 9, y }).map((c) => c.index))
      b.push(...s.move(2, lines, { x: right - ((right - left) * k) / 9, y }).map((c) => c.index))
    }
    expect(a).toEqual(ALL); expect(b).toEqual(BACK)
    s.up(1)
    expect(s.move(1, lines, { x: left, y })).toEqual([])
  })
  it('they are counted along, beside them too', () => {
    expect(along(lines, { x: xAt(lines[4], y), y })).toBeCloseTo(4, 6)
    expect(along(lines, { x: left, y })).toBeLessThan(-0.5)
    expect(along(lines, { x: right, y })).toBeGreaterThan(18.5)
  })
})
