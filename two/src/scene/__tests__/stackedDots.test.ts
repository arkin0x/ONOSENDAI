/**
 * stackedDots.test.ts: a shard's vertex dots one per place, each counting
 * the dots stacked there (scene/stackedDots.ts), and the disc shader covering
 * with it as they all would.
 */
import { describe, expect, it } from 'vitest'
import { expandFaceColors, flatten, newShard, type ShardModel } from 'sno-core/shards'
import { stackedAlpha, stackedDots } from '../stackedDots'
import { createDiscMaterial, SHARD_DOTS } from '../pointDisc'

/** A cube, every face its own colour: each corner is three faces' corners. */
function paintedCube(): ShardModel {
  const vertices: ShardModel['vertices'] = []
  for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) vertices.push({ p: [x, y, z], c: [1, 1, 1] })
  const faces: [number, number, number][] = [[0, 2, 6], [0, 6, 4], [1, 5, 7], [1, 7, 3], [0, 1, 3], [0, 3, 2], [4, 6, 7], [4, 7, 5], [0, 4, 5], [0, 5, 1], [2, 3, 7], [2, 7, 6]]
  const facecolors = faces.map((_, i) => [i / 12, 0.5, 1 - i / 12] as [number, number, number])
  return { ...newShard('painted'), unit: 0, extent: 1, mode: 'solid', vertices, faces, facecolors }
}

describe('stacked dots', () => {
  it('a painted cube: 36 corners on 8 places become 8 dots, each counting the corners there', () => {
    const f = flatten(expandFaceColors(paintedCube()))
    expect(f.positions.length / 3).toBe(36)
    const s = stackedDots(f.positions, f.colors)!
    expect(s.positions.length / 3).toBe(8)
    expect(Array.from(s.stacks).reduce((a, b) => a + b, 0)).toBe(36)
    expect(Math.max(...s.stacks)).toBeGreaterThan(1)
  })

  it('each dot in the mean of the colours stacked there', () => {
    const positions = new Float32Array([0, 0, 0, 0, 0, 0, 1, 0, 0])
    const colors = new Float32Array([1, 0, 0, 0, 0, 1, 0, 1, 0])
    const s = stackedDots(positions, colors)!
    expect(Array.from(s.positions)).toEqual([0, 0, 0, 1, 0, 0])
    expect(Array.from(s.colors)).toEqual([0.5, 0, 0.5, 0, 1, 0])
    expect(Array.from(s.stacks)).toEqual([2, 1])
  })

  it('no two at one place: null, the dots drawn as they are', () => {
    expect(stackedDots(new Float32Array([0, 0, 0, 1, 0, 0]), new Float32Array([1, 1, 1, 1, 1, 1]))).toBeNull()
  })

  it('kept for as long as the arrays are: the same answer, not made again', () => {
    const f = flatten(expandFaceColors(paintedCube()))
    expect(stackedDots(f.positions, f.colors)).toBe(stackedDots(f.positions, f.colors))
  })

  it('one dot covers as its stack would, one over another', () => {
    // Six dots at 0.55 each: 1 - 0.45^6.
    expect(stackedAlpha(0.55, 6)).toBeCloseTo(1 - 0.45 ** 6, 9)
    expect(stackedAlpha(0.55, 1)).toBeCloseTo(0.55, 9)
    // No attribute reads as 0: one dot.
    expect(stackedAlpha(0.55, 0)).toBeCloseTo(0.55, 9)
  })

  it('the disc shader reads the stack and covers by the same rule', () => {
    const m = createDiscMaterial(SHARD_DOTS, 1)
    expect(m.vertexShader).toContain('attribute float aStack;')
    expect(m.vertexShader).toContain('vStack = clamp(aStack, 1.0, 64.0);')
    expect(m.fragmentShader).toContain('alpha = 1.0 - pow(1.0 - min(alpha, 1.0), vStack);')
  })
})
