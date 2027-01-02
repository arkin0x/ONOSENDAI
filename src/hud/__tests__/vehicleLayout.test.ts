import { describe, expect, it } from 'vitest'
import { clearSpot } from '../vehicleLayout'

const screen = { left: 8, top: 8, right: 404, bottom: 915 }

describe('the bottom of a vehicle HUD (hud/vehicleLayout.ts)', () => {
  it('slides VIEW left off the right thumb on the bottom line, right of the middle where it can', () => {
    const steer = { left: 12, top: 664, right: 134, bottom: 768 }
    const jump = { left: 257, top: 708, right: 317, bottom: 768 }
    const phone = { left: 8, top: 8, right: 352, bottom: 780 }
    const at = clearSpot(72, 40, 184, 768, [steer, jump], phone, 8, 122)
    expect(at).toEqual({ left: 176, top: 728 })
  })

  it('keeps the speed from behind in the middle, over VIEW beside JUMP where the bottom line has no room there', () => {
    const steer = { left: 12, top: 664, right: 134, bottom: 768 }
    const jump = { left: 257, top: 708, right: 317, bottom: 768 }
    const view = { left: 177, top: 728, right: 249, bottom: 768 }
    const phone = { left: 8, top: 8, right: 352, bottom: 780 }
    const at = clearSpot(80, 40, 140, 768, [steer, jump, view], phone, 8, 12)
    expect(at).not.toBeNull()
    expect(Math.abs(at!.left + 40 - 180)).toBeLessThanOrEqual(12)
    expect(at!.top + 40).toBeLessThanOrEqual(728 - 8)
    // On a wide screen the middle of the bottom line is clear: there it stands.
    const wide = { left: 8, top: 8, right: 1432, bottom: 900 }
    expect(clearSpot(80, 40, 680, 888, [{ left: 24, top: 786, right: 148, bottom: 888 }, { left: 1335, top: 826, right: 1398, bottom: 888 }], wide, 8, 12)).toEqual({ left: 680, top: 848 })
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
