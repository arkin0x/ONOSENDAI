/**
 * item.ts - a hovercraft after UNDERTOW as an object: its prize toy and its cards' pictures, from the light build of its
 * own model, made the way UNDERTOW's is (undertow/item.ts). Its hotbar picture is its own png from the ship bay's camera
 * (scripts/ship-icon.mjs <id>).
 */

import { Color, Matrix4, Vector3, type Mesh, type MeshStandardMaterial } from 'three'
import type { HoverCraft } from './craft'

type Toy = { positions: Float32Array; colors: Float32Array; index: number[] }
const EMPTY: Toy = { positions: new Float32Array(0), colors: new Float32Array(0), index: [] }
const made = new WeakMap<HoverCraft, Toy>()

/** The craft as a geometry in render axes, the nose toward -Z, about a unit long. Made once, after the model has come; empty before. */
export function hoverToyGeometry(craft: HoverCraft): Toy {
  const had = made.get(craft)
  if (had) return had
  const mod = craft.module()
  if (!mod) return EMPTY
  const body = mod.buildBody({ lite: true })
  body.group.updateMatrixWorld(true)
  const pos: number[] = [], col: number[] = []
  const k = 1 / (craft.look.reach * 2), v = new Vector3(), c = new Color(), m = new Matrix4()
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
      pos.push(v.x * k, (v.y - craft.look.eye[1] * 0.6) * k, v.z * k)
      col.push(c.r, c.g, c.b)
    }
    if (g !== mesh.geometry) g.dispose()
  })
  body.dispose()
  const toy = { positions: new Float32Array(pos), colors: new Float32Array(col), index: Array.from({ length: pos.length / 3 }, (_, i) => i) }
  made.set(craft, toy)
  return toy
}
