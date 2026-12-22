/** skyBake.test.ts - the metal's sky is worked out a little at a time, and is what it would be all at once; and who gets the light look. */
import { expect, it, vi } from 'vitest'
import type { CubeTexture } from 'three'
import { acquireSky, BAKE_SLICE_MS, bakeSky, bakeSkyFaces, releaseSky, SKY_LEVELS } from '../sky'
import { qualityFor } from '../quality'

const texels = (m: CubeTexture): unknown[] => (m.image as unknown as Array<{ image: { data: Uint16Array } }>).map((f) => f.image.data)

it('no turn of it lasts long, the maps are the same, and one bake serves everyone who asks', async () => {
  let turns = 0, longest = 0
  const real = globalThis.setTimeout
  vi.stubGlobal('setTimeout', (fn: () => void) => real(() => { turns++; const t = performance.now(); fn(); longest = Math.max(longest, performance.now() - t) }, 0))
  const maps = await new Promise<CubeTexture[]>((done) => bakeSky(done))
  vi.unstubAllGlobals()
  expect(turns).toBeGreaterThan(5)
  // A slice and the one row it may run over by, on a busy machine.
  expect(longest).toBeLessThan(BAKE_SLICE_MS + 60)
  SKY_LEVELS.forEach(([size, blur], i) => expect(texels(maps[i])).toEqual(bakeSkyFaces(size, blur)))
  expect(acquireSky()).toBe(maps)
  releaseSky()
  expect(acquireSky()).toBe(maps)
}, 60_000)

it('a phone that does not say how much memory it has gets the light look; a computer, or one that says enough, the full one', () => {
  expect(qualityFor(undefined, 6, null, true)).toBe('simple')
  expect(qualityFor(undefined, 6, null, false)).toBe('full')
  expect(qualityFor(8, 8, null, true)).toBe('full')
  expect(qualityFor(undefined, 6, 'full', true)).toBe('full')
})
