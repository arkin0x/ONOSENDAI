import { describe, expect, it } from 'vitest'
import { clearSpot, placeBeside } from '../vehicleLayout'

const screen = { left: 8, top: 8, right: 404, bottom: 915 }

describe('the bottom of a vehicle HUD (hud/vehicleLayout.ts)', () => {
  it('puts EXIT in the middle with VIEW on its right where the room allows', () => {
    expect(placeBeside(60, 96, 457, 170, 809)).toEqual({ exit: 427, beside: true })
  })

  it('slides the pair toward the room when VIEW would touch the right thumb', () => {
    const at = placeBeside(60, 64, 206, 170, 301)
    expect(at.beside).toBe(true)
    expect(at.exit + 60 + 8 + 64).toBeLessThanOrEqual(301)
    expect(at.exit).toBeGreaterThanOrEqual(170)
  })

  it('leaves VIEW to stand elsewhere when the two do not fit on the line', () => {
    expect(placeBeside(60, 72, 180, 142, 249)).toEqual({ exit: 150, beside: false })
  })

  it('finds the lowest spot clear of the pads, nearest across first', () => {
    const steer = { left: 12, top: 799, right: 162, bottom: 903 }
    const exit = { left: 176, top: 877, right: 236, bottom: 903 }
    const at = clearSpot(80, 60, 88, 903, [steer, exit], screen)
    expect(at).not.toBeNull()
    expect(at!.top + 60).toBeLessThanOrEqual(799 - 8)
    expect(at!.left).toBe(88)
  })

  it('keeps inside the screen and says so when nothing fits', () => {
    const all = { left: 0, top: 0, right: 412, bottom: 915 }
    expect(clearSpot(80, 60, 100, 903, [all], screen)).toBeNull()
  })
})
