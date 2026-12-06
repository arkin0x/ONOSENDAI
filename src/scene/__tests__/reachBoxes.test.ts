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
    const lines = { geometry: makeReachBoxes(), visible: false }
    const offs = [[0, 0, 0], [1, 0, 0], [0, -1, 1]]
    placeReachBoxes(lines, offs)
    expect(lines.visible).toBe(true)
    const per = oldBox([0, 0, 0]).length
    expect(lines.geometry.drawRange.count).toBe((per / 3) * offs.length)
    const drawn = Array.from((lines.geometry.getAttribute('position') as BufferAttribute).array as Float32Array).slice(0, per * offs.length)
    expect(drawn).toEqual(offs.flatMap(oldBox))
  })

  it('hides when nothing is in reach, and writes nothing when the set is the same', () => {
    const lines = { geometry: makeReachBoxes(), visible: true }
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
})
