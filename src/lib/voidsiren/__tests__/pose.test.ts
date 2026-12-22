import { describe, expect, it } from 'vitest'
import { TINES } from '../model'
import { tineAt, tineSpots, type Box } from '../pose'

const PHONE: Box = { width: 390, height: 408, heldFoot: 101, raisedFoot: 61 }
const DESK: Box = { width: 1440, height: 436, heldFoot: 101, raisedFoot: 77 }

describe('the tines under your fingers', () => {
  for (const [name, box] of [['a phone', PHONE], ['a desktop', DESK]] as const) {
    it(`on ${name}: each is played where it is drawn, and every one is on the screen`, () => {
      const spots = tineSpots(box)
      expect(spots).toHaveLength(TINES)
      for (const t of spots) {
        expect(tineAt(spots, t.tipX, t.tipY - 4)).toBe(t.index)
        expect(t.tipX - t.w / 2).toBeGreaterThan(0)
        expect(t.tipX + t.w / 2).toBeLessThan(box.width)
        expect(t.tipY).toBeLessThanOrEqual(box.height - box.raisedFoot + 0.5)
      }
    })
  }
  it('a phone\'s plain tines stand at least 19 px apart where thumbs reach them', () => {
    const plain = tineSpots(PHONE).filter((t) => !t.sharp)
    for (let i = 1; i < plain.length; i++) expect(plain[i].tipX - plain[i - 1].tipX).toBeGreaterThan(19)
  })
  it('a finger a little past a point still plays it; far off plays nothing', () => {
    const spots = tineSpots(PHONE), t = spots[0]
    expect(tineAt(spots, t.tipX, t.tipY + 25)).toBe(0)
    expect(tineAt(spots, t.tipX, t.tipY + 90)).toBe(-1)
    expect(tineAt(spots, 4, 60)).toBe(-1)
  })
  it('a slide across the points plays every plain tine in turn', () => {
    const spots = tineSpots(PHONE), plain = spots.filter((t) => !t.sharp), hit: number[] = []
    const y = Math.max(...plain.map((t) => t.tipY)) - 85
    for (let x = 0; x <= 390; x++) { const i = tineAt(spots, x, y); if (i >= 0 && !spots[i].sharp && hit[hit.length - 1] !== i) hit.push(i) }
    for (const t of plain.filter((p) => p.tipY > y - 30)) expect(hit).toContain(t.index)
  })
})
