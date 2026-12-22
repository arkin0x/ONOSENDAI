/** terrainOpenLength.test.ts - openLength (lib/terrain/raycast.ts), what VIEW's camera casts by, says raycast's very distances. */
import { expect, it } from 'vitest'
import { openLength, raycast } from '../terrain/raycast'

it('is raycast\'s distance on 4000 rays through scattered blocks, straight ones and ones from inside included', () => {
  let seed = 7
  const rnd = (): number => { seed = (seed * 48271) % 2147483647; return seed / 2147483647 }
  const solid = (i: number, j: number, k: number): boolean => ((i * 73856093) ^ (j * 19349663) ^ (k * 83492791)) % 9 === 0
  let hits = 0
  for (let n = 0; n < 4000; n++) {
    const o: [number, number, number] = [rnd() * 40 - 20, rnd() * 40 - 20, rnd() * 40 - 20]
    const d: [number, number, number] = [rnd() * 2 - 1, rnd() * 2 - 1, rnd() * 2 - 1]
    if (n % 5 === 0) { d[n % 3] = 0; if (n % 2 === 0) d[(n + 1) % 3] = 0 }
    const max = rnd() * 14
    const want = raycast(o, d, max, solid)?.distance ?? max
    if (want < max) hits++
    expect(openLength(...o, ...d, max, solid)).toBeCloseTo(want, 9)
  }
  expect(hits).toBeGreaterThan(500)
})
