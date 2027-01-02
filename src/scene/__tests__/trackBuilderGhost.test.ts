/**
 * trackBuilderGhost.test.ts - the track builder's ghost draws a glass piece's glass (owner, 2027-01-02: "glass track
 * tube pieces are invisible until placed"): the course draws glass apart from the road (lib/track/mesh.ts
 * glassGeometry), so the ghost's road alone showed nothing of a tube before it was laid.
 */
import { describe, expect, it } from 'vitest'
import { Group, Mesh, MeshBasicMaterial } from 'three'
import { layCourse } from '../../lib/track/course'
import { stepCourseSteps } from '../../lib/track/builder/build'
import { builderKit, type KitId } from '../../lib/track/builder/kits'
import { ghostGlassMaterial, ghostMaterial, glassGeometry, trackUniforms } from '../../lib/track/mesh'
import { ghostPiece } from '../trackBuilderGhost'

const road = new MeshBasicMaterial(), glass = new MeshBasicMaterial()

/** A palette item laid on its own, as the ghost lays it, and drawn as the ghost. */
function ghostOf(kit: KitId, id: string): { group: Group; hasGlass: boolean } {
  const c = layCourse({ id: 'ghost', name: 'ghost', startS: 0, steps: stepCourseSteps(kit, { id }) })
  const group = new Group()
  let hasGlass = false
  for (const pl of c.placed) { ghostPiece(group, pl, road, glass); if (glassGeometry(pl, 'near')) hasGlass = true }
  return { group, hasGlass }
}

describe('the track builder ghost of a glass piece', () => {
  it('the glass tubes (BARREL, BARREL BEND, THE BORE) ghost their glass, drawn after the road, not pickable', () => {
    for (const id of ['BARREL', 'BARREL-BEND', 'BORE']) {
      const { group, hasGlass } = ghostOf('hornet', id)
      expect(hasGlass, id).toBe(true)
      const sheets = group.children.filter((m) => (m as Mesh).material === glass) as Mesh[]
      expect(sheets.length, id).toBeGreaterThan(0)
      for (const m of sheets) {
        expect(m.name).toBe('ghost-glass')
        expect(m.renderOrder).toBeGreaterThan(group.children.find((x) => (x as Mesh).material === road)!.renderOrder)
        expect((m.geometry.getAttribute('position')?.count ?? 0)).toBeGreaterThan(0)
      }
    }
  })
  it('every palette piece with glass, in both kits, ghosts it; a piece without glass ghosts its road alone', () => {
    let glassy = 0
    for (const kit of ['hornet', 'hover'] as const) {
      for (const item of builderKit(kit).items) {
        const { group, hasGlass } = ghostOf(kit, item.id)
        const sheets = group.children.filter((m) => (m as Mesh).material === glass).length
        expect(sheets > 0, `${kit} ${item.id}`).toBe(hasGlass)
        expect(group.children.some((m) => (m as Mesh).material === road), `${kit} ${item.id}`).toBe(true)
        if (hasGlass) glassy++
      }
    }
    expect(glassy).toBeGreaterThanOrEqual(3)
  })
  it('the ghost glass is lit in the ghost\'s tint and breathes with it, see-through, and guarded against NaN on a phone', () => {
    const shared = trackUniforms()
    const m = ghostGlassMaterial(shared, '#8ff7ff')
    const roadMat = ghostMaterial(shared, '#8ff7ff')
    expect(m.fragmentShader).toContain('uniform vec3 uTint;')
    expect(m.fragmentShader).toContain('uniform float uGhost;')
    expect(m.fragmentShader).toContain('uTint * ta')
    expect(m.fragmentShader).toContain('float nv = clamp(abs(dot(n, V)), 0.0, 1.0);')
    expect(m.fragmentShader).not.toContain('gl_FragColor = vec4(add, clamp(a, 0.0, 0.95));')
    expect(m.transparent).toBe(true)
    expect(m.depthWrite).toBe(false)
    expect(m.uniforms.uCam).toBe(shared.uCam)
    expect(m.uniforms.uTint.value.toArray()).toEqual(roadMat.uniforms.uTint.value.toArray())
  })
})
