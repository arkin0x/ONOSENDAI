import { expect, it } from 'vitest'
import { WALLS_GIVE_MS, WALLS_NEAR, wallsNear, wallsStillHold } from '../wallsHold'

let seed = 11
const rnd = (): number => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff }

it('while a list is said to hold, nothing you could touch in the next tenth of a second is missing from it', () => {
  let held = 0, refused = 0
  for (let flight = 0; flight < 400; flight++) {
    // Any speed, changing as you go; now and then a jump. Frames of any length to a quarter of a second.
    let speed = rnd() * 80, now = 0
    const you = [rnd() * 100, rnd() * 100, rnd() * 100]
    const given = { at: now, cell: [...you], near: wallsNear(speed) }
    for (let step = 0; step < 12; step++) {
      const s = 0.004 + rnd() * rnd() * 0.25
      speed = Math.max(0, speed + (rnd() - 0.5) * 40)
      const axis = Math.floor(rnd() * 3)
      you[axis] += (rnd() < 0.5 ? -1 : 1) * (rnd() < 0.05 ? 40 : speed * s)
      now += s * 1000
      if (!wallsStillHold(given, you, speed, now)) { refused++; continue }
      held++
      expect(now - given.at).toBeLessThan(WALLS_GIVE_MS)
      // A block this near you now, on any side: how far it was from you when the list was given.
      const reach = WALLS_NEAR + speed * 0.1
      for (let i = 0; i < 3; i++) for (const side of [-1, 1]) {
        const block = you.map((v, k) => (k === i ? v + side * reach : v))
        expect(Math.max(...block.map((v, k) => Math.abs(v - given.cell[k])))).toBeLessThanOrEqual(given.near + 1e-9)
      }
    }
  }
  expect(held).toBeGreaterThan(200)
  expect(refused).toBeGreaterThan(200)
})

it('nothing given holds nobody, and none holds for longer than its time', () => {
  expect(wallsStillHold(null, [0, 0, 0], 0, 0)).toBe(false)
  const g = { at: 0, cell: [0, 0, 0], near: wallsNear(64) }
  expect(wallsStillHold(g, [0, 0, 0], 64, WALLS_GIVE_MS - 1)).toBe(true)
  expect(wallsStillHold(g, [0, 0, 0], 64, WALLS_GIVE_MS)).toBe(false)
})
