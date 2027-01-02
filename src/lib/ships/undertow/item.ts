/**
 * item.ts - UNDERTOW as an object: its prize toy and its cards' pictures, from the light build of its own model
 * (body.ts), and its hotbar and bag picture (undertow.png beside this file, 192 by 192, clear behind: the black craft
 * from the ship bay's camera, the same spot, mark and angle as the other ships').
 */

import { Color, Matrix4, Vector3, type Mesh, type MeshStandardMaterial } from 'three'
import { undertowModule } from './data'

type Toy = { positions: Float32Array; colors: Float32Array; index: number[] }
const EMPTY: Toy = { positions: new Float32Array(0), colors: new Float32Array(0), index: [] }
let made: Toy | null = null

/** The craft as a geometry in render axes, the nose toward -Z, about a unit long. Made once, after the model has come; empty before. */
export function undertowToyGeometry(): Toy {
  if (made) return made
  const mod = undertowModule()
  if (!mod) return EMPTY
  const body = mod.buildUndertowBody({ lite: true })
  body.group.updateMatrixWorld(true)
  const pos: number[] = [], col: number[] = []
  const k = 1 / 14, v = new Vector3(), c = new Color(), m = new Matrix4()
  body.group.traverse((o) => {
    const mesh = o as Mesh
    if (!mesh.isMesh) return
    const mat = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as MeshStandardMaterial
    // The painted panels are black under their picture; the picture's own white would draw them gray.
    if (mesh.name === 'paint' || mesh.name === 'tail' || mesh.name === 'glass') c.setRGB(0.045, 0.047, 0.055)
    else {
      c.copy(mat.color ?? new Color(1, 1, 1))
      const glows = mat.emissive && mat.emissiveIntensity > 0.3 && !mat.emissiveMap
      if (!glows && !(mat as { isMeshBasicMaterial?: boolean }).isMeshBasicMaterial) c.multiplyScalar(0.5).addScalar(0.07)
    }
    m.copy(mesh.matrixWorld)
    const g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry
    const p = g.getAttribute('position')
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(m)
      pos.push(v.x * k, (v.y - 1.2) * k, v.z * k)
      col.push(c.r, c.g, c.b)
    }
    if (g !== mesh.geometry) g.dispose()
  })
  body.dispose()
  made = { positions: new Float32Array(pos), colors: new Float32Array(col), index: Array.from({ length: pos.length / 3 }, (_, i) => i) }
  return made
}
