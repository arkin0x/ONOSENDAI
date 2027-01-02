import { describe, expect, it } from 'vitest'
import { clearSpot, placeBeside } from '../vehicleLayout'

const screen = { left: 8, top: 8, right: 404, bottom: 915 }

describe('the bottom of a vehicle HUD (hud/vehicleLayout.ts)', () => {
  it('puts EXIT in the middle with VIEW on its right where the room allows', () => {
    expect(placeBeside(60, 96, 457, 170, 809)).toEqual({ exit: 427, beside: true })
  })

  it('slides the pair toward the room when VIEW would touch the right thumb', () => {
    const at = placeBeside(60, 62, 206, 170, 301)
    expect(at.beside).toBe(true)
    expect(at.exit + 60 + 8 + 62).toBeLessThanOrEqual(301)
    expect(at.exit).toBeGreaterThanOrEqual(170)
  })

  it('leaves VIEW to stand elsewhere when the two do not fit on the line', () => {
    expect(placeBeside(60, 72, 180, 142, 249)).toEqual({ exit: 150, beside: false })
  })

  it('finds the lowest spot clear of the pads within its reach across, nearest first', () => {
    const steer = { left: 12, top: 799, right: 162, bottom: 903 }
    const exit = { left: 176, top: 877, right: 236, bottom: 903 }
    const view = { left: 204, top: 819, right: 268, bottom: 859 }
    const at = clearSpot(80, 60, 88, 903, [steer, exit, view], screen, 8, 140)
    expect(at).not.toBeNull()
    const b = { left: at!.left, top: at!.top, right: at!.left + 80, bottom: at!.top + 60 }
    for (const o of [steer, exit, view]) expect(b.left >= o.right + 8 || b.right <= o.left - 8 || b.top >= o.bottom + 8 || b.bottom <= o.top - 8).toBe(true)
    expect(Math.abs(b.left - 88)).toBeLessThanOrEqual(140)
  })

  it('keeps inside the screen and says so when nothing fits', () => {
    const all = { left: 0, top: 0, right: 412, bottom: 915 }
    expect(clearSpot(80, 60, 100, 903, [all], screen)).toBeNull()
  })

  it('ends on numbers that are not numbers', () => {
    expect(clearSpot(80, 60, 100, Number.POSITIVE_INFINITY, [], screen)).toBeNull()
    expect(clearSpot(80, 60, Number.NaN, 903, [], screen)).toBeNull()
  })
})
