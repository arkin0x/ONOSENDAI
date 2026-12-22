/** A chunk's mesh draws every way of facing the camera can see, and no more than it must (scene/chunkFaces.ts). */
import { BufferAttribute, BufferGeometry } from 'three'
import { describe, expect, it } from 'vitest'
import { FACE_SLACK, dropFaces, faceTo, keepFaces, layFaces, withEveryFace } from '../chunkFaces'
import { meshChunk, type Borders } from '../../lib/terrain/mesh'
import { FLOATS_PER_VERTEX } from '../../lib/terrain/mesh'

const NONE: Borders = [null, null, null, null, null, null]
const blocks = new Uint8Array(32768)
for (let i = 0; i < blocks.length; i++) { const x = i & 31, z = (i >> 5) & 31, y = i >> 10; if (y < 12 + ((x * 7 + z * 5) % 9)) blocks[i] = 1 + ((x + z) % 3) }
const mesh = meshChunk(blocks, NONE, new Uint8Array(256 * 6).fill(1))

/** The faces (0 to 5) of the triangles a geometry's groups draw. */
const drawn = (g: BufferGeometry): Map<number, number> => {
  const out = new Map<number, number>(), index = g.index!.array
  for (const r of g.groups) for (let i = r.start; i < r.start + r.count; i += 3) { const f = mesh.vertices[index[i] * FLOATS_PER_VERTEX + 4] % 6; out.set(f, (out.get(f) ?? 0) + 1) }
  return out
}

describe('the ways a chunk faces', () => {
  it('the mesh lists them one after another, and counts them', () => {
    expect(mesh.faces).toHaveLength(6)
    expect(mesh.faces.reduce((a, b) => a + b, 0)).toBe(mesh.indices.length)
    let at = 0
    mesh.faces.forEach((n, f) => { for (let i = at; i < at + n; i++) expect(mesh.vertices[mesh.indices[i] * FLOATS_PER_VERTEX + 4] % 6).toBe(f); at += n })
  })
  it('from anywhere, every face that could be seen is drawn once, in two runs at most', () => {
    const laid = layFaces(mesh.indices, mesh.faces), g = new BufferGeometry()
    g.setIndex(new BufferAttribute(laid.indices, 1))
    const f = keepFaces(g, laid.starts, laid.all), off = [2, -1, 3], low = off.map((v) => 32 * v)
    const whole = drawn(g)
    expect([...whole.values()].reduce((a, b) => a + b, 0) * 3).toBe(mesh.indices.length)
    const places = [-40, 1, 16, 31, 80]
    for (const x of places) for (const y of places) for (const z of places) {
      const eye = [low[0] + x, low[1] + y, low[2] + z]
      faceTo(f, off, eye)
      expect(g.groups.length).toBeLessThanOrEqual(2)
      const got = drawn(g), at = [x, y, z]
      for (let k = 0; k < 6; k++) {
        const v = at[k >> 1], seen = k & 1 ? v > 0 : v < 32
        // Each once or not at all.
        if (got.has(k)) expect(got.get(k)).toBe(whole.get(k))
        if (seen) expect(got.has(k)).toBe(true)
        else if (k & 1 ? v < -FACE_SLACK : v > 32 + FACE_SLACK) expect(got.has(k)).toBe(false)
      }
    }
    // Another camera draws them all, and what was drawn before comes back.
    faceTo(f, off, [low[0] - 40, low[1] + 80, low[2] + 16])
    const was = drawn(g)
    withEveryFace(() => expect(drawn(g)).toEqual(whole))
    expect(drawn(g)).toEqual(was)
    dropFaces(f)
  })
})
