/**
 * reachBoxes.test.ts - TERRAIN's chunks in reach outlined in one line set
 * (scene/TerrainLayer.tsx placeReachBoxes): the same edges, in the same
 * places, as the eight LineSegments it replaced, one draw.
 */
import { describe, expect, it } from 'vitest'
import { BoxGeometry, BufferAttribute, EdgesGeometry, Vector3 } from 'three'
import { REACH_BOXES, makeReachBoxes, placeReachBoxes } from '../TerrainLayer'

/** The old way: UNIT_EDGES scaled by 32 at the chunk's centre, per chunk. */
function oldBox(off: readonly number[]): number[] {
  const edges = new EdgesGeometry(new BoxGeometry(1, 1, 1)).getAttribute('position')
  const out: number[] = []
  const c = new Vector3(32 * off[0] + 16, 32 * off[1] + 16, 32 * off[2] + 16)
  for (let i = 0; i < edges.count; i++) out.push(edges.getX(i) * 32 + c.x, edges.getY(i) * 32 + c.y, edges.getZ(i) * 32 + c.z)
  return out
}

describe('the chunks in reach, one line set', () => {
  it('draws exactly the old boxes\' edges, and only as many as are in reach', () => {
    const lines = { geometry: makeReachBoxes(), visible: false, position: new Vector3() }
    const offs = [[0, 0, 0], [1, 0, 0], [0, -1, 1]]
    placeReachBoxes(lines, offs)
    expect(lines.visible).toBe(true)
    const per = oldBox([0, 0, 0]).length
    expect(lines.geometry.drawRange.count).toBe((per / 3) * offs.length)
    const drawn = Array.from((lines.geometry.getAttribute('position') as BufferAttribute).array as Float32Array).slice(0, per * offs.length)
    expect(drawn).toEqual(offs.flatMap(oldBox))
  })

  it('hides when nothing is in reach, and writes nothing when the set is the same', () => {
    const lines = { geometry: makeReachBoxes(), visible: true, position: new Vector3() }
    placeReachBoxes(lines, [])
    expect(lines.visible).toBe(false)
    expect(lines.geometry.drawRange.count).toBe(0)
    placeReachBoxes(lines, [[2, 2, 2]])
    const pos = lines.geometry.getAttribute('position') as BufferAttribute
    const v = pos.version
    placeReachBoxes(lines, [[2, 2, 2]])
    expect(pos.version).toBe(v)
    expect((pos.array as Float32Array).length).toBe(oldBox([0, 0, 0]).length * REACH_BOXES)
  })

  it('a field whose origin is far off: every place the lines are given stays small, so the boxes keep their edges (clip of 2026-12-15)', () => {
    // Chunks 2^24 gibsons from the field's origin (FAR in store/useTerrain.ts allows up to 2^30): in the field's frame the
    // GPU took 2^24 off 2^24 in float32, which keeps whole gibsons at best there, so the edges wobbled as you moved.
    const far = 2 ** 19
    const offs = [[far, far, -far], [far + 1, far, -far], [far, far - 1, -far + 1]]
    const lines = { geometry: makeReachBoxes(), visible: false, position: new Vector3() }
    placeReachBoxes(lines, offs)
    // The lines stand at the first chunk's low corner, in the field's frame, as a double.
    expect(lines.position.toArray()).toEqual([32 * far, 32 * far, -32 * far])
    const per = oldBox([0, 0, 0]).length
    const drawn = Array.from((lines.geometry.getAttribute('position') as BufferAttribute).array as Float32Array).slice(0, per * offs.length)
    // Every place is within the 2 by 2 by 2 chunks round that corner, exact in a float32.
    for (const v of drawn) { expect(Math.abs(v)).toBeLessThanOrEqual(64); expect(Math.fround(v)).toBe(v) }
    // Where each edge is drawn is unchanged: the old boxes, less the corner.
    const want = offs.flatMap(oldBox).map((v, i) => v - lines.position.getComponent(i % 3))
    expect(drawn).toEqual(want)
  })
})
