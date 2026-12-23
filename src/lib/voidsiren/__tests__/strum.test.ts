/** strum.test.ts: pressing and strumming the Voidsiren's own tines (strum.ts), on the tines as a phone and a desktop show them. */
import { describe, expect, it } from 'vitest'
import { HANG, isSharp } from '../notes'
import { tineLines, type Box } from '../pose'
import { Strum, along, tineUnder, type TineLine } from '../strum'

const EACH = Array.from({ length: 25 }, (_, i) => i), ALL = [...HANG], BACK = [...ALL].reverse(), PLAIN = ALL.filter((n) => !isSharp(n))
const played = (width: number, height: number, w = 100, foot = 0): Box => ({ width, height, hand: { x: 0, y: 0, long: 100 }, room: { x: 0, y: 0, w: width, h: height }, near: { w, foot } })
const PHONE = played(328, 630), DESK = played(398, 761), SMALL = played(138, 265)
const xAt = (t: TineLine, y: number): number => t.x0 + ((t.x1 - t.x0) * (y - t.y0)) / (t.y1 - t.y0)

for (const [name, box] of [['a phone', PHONE], ['a desktop', DESK], ['a small phone on its side', SMALL]] as const) for (const sway of [-1, 0, 1]) describe(`on ${name}, turned ${sway}`, () => {
  const lines = tineLines(box, { open: 1, near: 0, sway }), left = Math.min(...lines.map((t) => Math.min(t.x0, t.x1))) - 40, right = Math.max(...lines.map((t) => Math.max(t.x0, t.x1))) + 40
  const top = Math.max(...lines.map((t) => t.y0)), short = Math.min(...lines.filter((t) => t.sharp).map((t) => t.y1)), y = (top + short) / 2
  const sweep = (from: number, to: number, places: number, h0 = y, h1 = y): number[] => {
    const s = new Strum(), got = [s.down(1, lines, { x: from, y: h0 })].filter((i) => i >= 0)
    for (let i = 1; i <= places; i++) got.push(...s.move(1, lines, { x: from + ((to - from) * i) / places, y: h0 + ((h1 - h0) * i) / places }).map((c) => c.note))
    return got
  }
  it('pressed on its middle, each plain and each sharp is the one under the finger, near its point and near the bridge', () => {
    for (const [i, t] of lines.entries()) for (const k of [0.1, 0.5, 0.95]) { const h = t.y0 + (t.y1 - t.y0) * k; expect(tineUnder(lines, { x: xAt(t, h), y: h })).toBe(i) }
  })
  it('under a sharp\'s point a press is on a plain one; far off, on none', () => {
    for (const t of lines.filter((l) => l.sharp)) expect(lines[tineUnder(lines, { x: xAt(t, t.y1 + 6), y: t.y1 + 6 })].sharp).toBe(false)
    expect(tineUnder(lines, { x: left, y })).toBe(-1)
    expect(tineUnder(lines, { x: xAt(lines[12], top), y: Math.max(...lines.map((l) => l.y1)) + 30 })).toBe(-1)
  })
  it('swept across, slowly or in a single jump, level or on a slant: every one in order, both ways', () => {
    for (const places of [1, 2, 3, 7, 40, 400]) {
      expect(sweep(left, right, places)).toEqual(ALL)
      expect(sweep(right, left, places)).toEqual(BACK)
      expect(sweep(left, right, places, y - 15, y + 15)).toEqual(ALL)
    }
  })
  it('there and back in one go: each sounds again, the last ones too', () => {
    const s = new Strum(), got: number[] = []
    s.down(1, lines, { x: left, y })
    for (const x of [right, left]) got.push(...s.move(1, lines, { x, y }).map((c) => c.note))
    expect(got).toEqual([...ALL, ...BACK])
  })
  it('resting on one, trembling a little: one note', () => {
    for (const i of EACH) {
      const s = new Strum(), x = xAt(lines[i], y), room = Math.min(...[i - 1, i + 1].filter((k) => k >= 0 && k <= 24).map((k) => Math.abs(xAt(lines[k], y) - x))) * 0.4
      expect(s.down(1, lines, { x, y })).toBe(HANG[i])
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
      a.push(...s.move(1, lines, { x: left + ((right - left) * k) / 9, y }).map((c) => c.note))
      b.push(...s.move(2, lines, { x: right - ((right - left) * k) / 9, y }).map((c) => c.note))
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


for (const [name, box] of [
  ['a phone', played(390, 844, 358, 84)], ['a small phone', played(320, 568, 288, 57)],
  ['a phone on its side', played(844, 390, 370, 16)], ['a desktop', played(1440, 900, 486, 40)],
] as const) describe(`with the thumbs, on ${name}`, () => {
  const lines = tineLines(box, { open: 1, near: 1, sway: 0 }), naturals = lines.filter((l) => !l.sharp), sharps = lines.filter((l) => l.sharp), y = Math.min(...sharps.map((t) => t.y1)) - 10, left = 0, right = box.width
  it('the row is as wide as asked, in the middle, its lowest point where asked, every point on the screen', () => {
    expect(lines[24].x1 - lines[0].x1).toBeCloseTo(box.near.w, 3)
    expect((lines[24].x1 + lines[0].x1) / 2).toBeCloseTo(box.width / 2, 3)
    expect(Math.max(...lines.map((l) => l.y1))).toBeCloseTo(box.height - box.near.foot, 3)
    expect(Math.min(...lines.map((l) => l.y1))).toBeGreaterThan(box.height * 0.4)
  })
  it('where the sharps are, every one, each with its fair share of the width', () => {
    const at = lines.map((l) => xAt(l, y)), fair = (at[24] - at[0]) / 24
    for (let i = 1; i < 25; i++) expect((at[i] - at[i - 1]) / fair).toBeGreaterThan(0.85)
    const s = new Strum(); s.down(1, lines, { x: left, y })
    expect(s.move(1, lines, { x: right, y }).map((c) => c.note)).toEqual(ALL)
  })
  it('under the sharps\' points there is a thumb\'s room of naturals', () => {
    const room = sharps.map((l) => { const i = lines.indexOf(l), own = Math.min(lines[i - 1].y1, lines[i + 1].y1); return own - l.y1 })
    expect(Math.min(...room) / box.near.w).toBeGreaterThan(0.06)
    expect(room.reduce((a, b) => a + b) / room.length / box.near.w).toBeLessThan(0.2)
  })
  it('right at the ends, along their points: naturals only, neighbours a third apart', () => {
    // As the row is cut: down one side of the point and up the other.
    const s = new Strum(), got: number[] = []
    s.down(1, lines, { x: left, y: lines[0].y1 })
    for (const t of naturals) got.push(...s.move(1, lines, { x: t.x1, y: t.y1 - 3 }).map((c) => c.note))
    expect(got).toEqual(PLAIN)
    for (const side of [PLAIN.slice(0, 7), PLAIN.slice(8)]) for (let i = 1; i < 7; i++) expect([3, 4]).toContain(Math.abs(side[i] - side[i - 1]))
  })
  it('two thumbs at once, each from its side to the middle', () => {
    const s = new Strum(), a: number[] = [], b: number[] = [], mid = xAt(lines[12], y)
    s.down(1, lines, { x: left, y }); s.down(2, lines, { x: right, y })
    for (const k of [0.3, 0.7, 1]) { a.push(...s.move(1, lines, { x: left + (mid - left) * k, y }).map((c) => c.note)); b.push(...s.move(2, lines, { x: right - (right - mid) * k, y }).map((c) => c.note)) }
    expect(a).toEqual(ALL.slice(0, 13)); expect(b).toEqual(BACK.slice(0, 13))
  })
})
