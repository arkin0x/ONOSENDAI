/**
 * prizeViews.test.ts: the prize's pictures (lib/blueprint/prizeViews.ts),
 * their projection math, in world axes as the spec names the views:
 * x from +X looking along -X, y from above, z from the sun looking along -Z,
 * iso from the +X, +Y, +Z corner. The shard's render positions have Z negated
 * (sno-core toRender), and come back to world axes before projecting.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

// The scene module pulls in all of three.js; the math under test does not need it.
vi.mock('../../../scene/ShardMesh', () => ({ shardGeometry: () => ({ positions: new Float32Array(0), colors: new Float32Array(0), index: [] }) }))

import { faceLight, fitView, geometryImages, prizeImages, projectGeometry, projectPrizePoint, renderToWorld } from '../prizeViews'

describe('projectPrizePoint', () => {
  it('along X: +Z on the right, +Y up, +X nearest', () => {
    expect(projectPrizePoint([0, 0, 1], 'x')[0]).toBeGreaterThan(0)
    expect(projectPrizePoint([0, 1, 0], 'x')[1]).toBeLessThan(0)
    expect(projectPrizePoint([1, 0, 0], 'x')[2]).toBeGreaterThan(projectPrizePoint([-1, 0, 0], 'x')[2])
  })

  it('along Y: X across, +Z up (the sun at the top), the top nearest', () => {
    expect(projectPrizePoint([1, 0, 0], 'y')[0]).toBe(1)
    expect(projectPrizePoint([0, 0, 1], 'y')[1]).toBe(-1)
    expect(projectPrizePoint([0, 1, 0], 'y')[2]).toBe(1)
  })

  it('along Z, facing the sun: X across, +Y up, -Z nearest', () => {
    expect(projectPrizePoint([1, 0, 0], 'z')[0]).toBe(1)
    expect(projectPrizePoint([0, 1, 0], 'z')[1]).toBe(-1)
    expect(projectPrizePoint([0, 0, -1], 'z')[2]).toBe(1)
  })

  it('isometric from the (+X, +Y, -Z) corner: +X right and down, +Z right and up, +Y up', () => {
    const [ux, vx] = projectPrizePoint([1, 0, 0], 'iso')
    const [uz, vz] = projectPrizePoint([0, 0, 1], 'iso')
    const [uy, vy] = projectPrizePoint([0, 1, 0], 'iso')
    expect(ux).toBeGreaterThan(0); expect(vx).toBeGreaterThan(0)
    expect(uz).toBeGreaterThan(0); expect(vz).toBeLessThan(0)
    expect(uy).toBe(0); expect(vy).toBe(-1)
  })

  it('a render position comes back with its Z negated', () => {
    expect(renderToWorld(1, 2, 3)).toEqual([1, 2, -3])
  })
})

describe('projectGeometry', () => {
  // Two triangles: one at world z = -1 (render z = +1), one at world z = +1 (render z = -1), red and blue.
  const g = {
    positions: new Float32Array([0, 0, 1, 1, 0, 1, 0, 1, 1, 0, 0, -1, 1, 0, -1, 0, 1, -1]),
    colors: new Float32Array([1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 1]),
    index: [3, 4, 5, 0, 1, 2],
  }

  it('sorts back to front: facing the sun, the face nearer the viewer (-Z) is drawn last', () => {
    const p = projectGeometry(g, 'z')
    expect(p.tris).toHaveLength(2)
    expect(p.tris[0].color).toEqual([0, 0, 1])
    expect(p.tris[1].color).toEqual([1, 0, 0])
    expect(p.tris[0].depth).toBeCloseTo(-1)
    expect(p.tris[1].depth).toBeCloseTo(1)
  })

  it('a shard with no faces gives its points', () => {
    const p = projectGeometry({ positions: g.positions, colors: g.colors, index: [] }, 'y')
    expect(p.tris).toHaveLength(0)
    expect(p.points).toHaveLength(6)
  })
})

describe('fitView', () => {
  it('fits and centres, keeping the aspect', () => {
    const f = fitView([[-1, -0.5], [1, 0.5]], 256, 16)
    expect(f.s).toBeCloseTo(112)
    expect(-1 * f.s + f.ox).toBeCloseTo(16)
    expect(1 * f.s + f.ox).toBeCloseTo(240)
    expect(0 * f.s + f.oy).toBeCloseTo(128)
  })

  it('a single point sits in the middle', () => {
    const f = fitView([[3, 4]], 100, 8)
    expect(3 * f.s + f.ox).toBeCloseTo(50)
    expect(4 * f.s + f.oy).toBeCloseTo(50)
  })
})

describe('faceLight', () => {
  it('a face toward the light is brighter than one edge on, and never black', () => {
    const up = faceLight([0, 0, 0], [1, 0, 0], [0, 0, 1])
    const side = faceLight([0, 0, 0], [0, 1, 0], [0, 0, 1])
    expect(up).toBeGreaterThan(side)
    expect(side).toBeGreaterThanOrEqual(0.42)
    expect(up).toBeLessThanOrEqual(1)
  })
})

describe('prizeImages', () => {
  it('makes nothing where there is no canvas', async () => {
    expect(await prizeImages({} as never, 'render', ['x', 'iso'])).toEqual({})
  })
  describe('drawn while the player walks', () => {
    afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

    /** A canvas on which every face takes a tenth of a millisecond, and what it was asked for. */
    function slowCanvas(type = 'image/webp', bytes = 30) {
      let clock = 0
      vi.spyOn(performance, 'now').mockImplementation(() => clock)
      const asked = { faces: 0, encoded: [] as string[], context: undefined as unknown }
      const quiet = (): void => undefined
      const ctx = { clearRect: quiet, beginPath: quiet, moveTo: quiet, lineTo: quiet, closePath: quiet, stroke: quiet, fill: () => { asked.faces++; clock += 0.1 } }
      const canvas = {
        width: 0, height: 0,
        getContext: (_: string, how: unknown) => { asked.context = how; return ctx },
        toDataURL: () => { throw new Error('the page waits for toDataURL') },
        toBlob: (done: (b: Blob) => void, want: string) => { asked.encoded.push(want); const t = want === type ? type : 'image/png'; setTimeout(() => done(new Blob([new Uint8Array(bytes)], { type: t })), 0) },
      }
      vi.stubGlobal('document', { createElement: () => canvas })
      vi.stubGlobal('FileReader', class {
        result = ''; onload = quiet; onerror = quiet
        readAsDataURL(b: Blob): void { void b.arrayBuffer().then((a) => { this.result = `data:${b.type};base64,${Buffer.from(a).toString('base64')}`; this.onload() }) }
      })
      return asked
    }
    /** A model of `n` faces, one behind the other. */
    const model = (n: number) => ({ positions: Array.from({ length: n }, (_, i) => [0, 0, i, 1, 0, i, 0, 1, i]).flat(), colors: new Array(n * 9).fill(0.5), index: Array.from({ length: n * 3 }, (_, i) => i) })

    it('gives the page a turn every few milliseconds, however many faces the model has', async () => {
      const asked = slowCanvas()
      let seen = 0, most = 0, turns = 0, going = true
      const turn = (): void => { most = Math.max(most, asked.faces - seen); seen = asked.faces; turns++; if (going) setImmediate(turn) }
      setImmediate(turn)
      const views = await geometryImages(model(2000), 'render', ['iso', 'z', 'y', 'x'])
      going = false
      expect(Object.keys(views).sort()).toEqual(['iso', 'x', 'y', 'z'])
      expect(asked.faces).toBe(8000)
      expect(turns).toBeGreaterThan(20)
      // Six milliseconds' worth and what is drawn between two looks at the clock, and this test's own turn may come a
      // turn or two late.
      expect(most).toBeLessThanOrEqual(3 * (60 + 32))
    })

    it('reads each picture back away from the page, from a canvas the graphics card has no part in', async () => {
      const asked = slowCanvas()
      expect((await geometryImages(model(3), 'render', ['iso'])).iso).toMatch(/^data:image\/webp;base64,/)
      expect(asked.encoded).toEqual(['image/webp'])
      expect(asked.context).toEqual({ willReadFrequently: true })
    })

    it('takes a PNG where the browser makes no WebP', async () => {
      const asked = slowCanvas('image/png')
      expect((await geometryImages(model(3), 'render', ['iso'])).iso).toMatch(/^data:image\/png;base64,/)
      expect(asked.encoded).toEqual(['image/webp', 'image/png'])
    })

    it('lowers the quality, then the size, for a picture too large for a record', async () => {
      const asked = slowCanvas('image/webp', 1_000_000)
      expect(await geometryImages(model(3), 'render', ['iso'])).toEqual({})
      expect(asked.encoded).toHaveLength(4 * 4)
    })
  })
})
