/**
 * item.ts - the Cyber Hornet as an object: its prize toy and its cards' pictures, from the light build of its own model
 * (body.ts), and its hotbar and bag picture (hornet.png beside this file, 192 by 192, clear behind), as the other ships'.
 *
 * The picture is taken in the ship bay (scripts/ship-icon.entry.ts); draw it again if the bike changes:
 *   node scripts/ship-icon.mjs hornet
 */

import { Color, Matrix4, Vector3, type Mesh, type MeshStandardMaterial } from 'three'
import { hornetColourNow } from './colour'
import type { HornetColour } from './palette'
import { hornetModule } from './data'

type Toy = { positions: Float32Array; colors: Float32Array; index: number[] }
const made = new Map<string, Toy>()
const EMPTY: Toy = { positions: new Float32Array(0), colors: new Float32Array(0), index: [] }

/** The bike as a geometry in render axes, the nose toward -Z, about a unit long, in `colour`. Made once a colour, after the model has come; empty before. */
export function hornetToyGeometry(colour: HornetColour = hornetColourNow()): Toy {
  const had = made.get(colour.name)
  if (had) return had
  const mod = hornetModule()
  if (!mod) return EMPTY
  const body = mod.buildHornetBody(colour, { lite: true })
  body.group.updateMatrixWorld(true)
  const pos: number[] = [], col: number[] = []
  const k = 1 / 6.8, v = new Vector3(), c = new Color(), m = new Matrix4()
  body.group.traverse((o) => {
    const mesh = o as Mesh
    if (!mesh.isMesh || mesh.name === 'tyre') return
    const mat = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as MeshStandardMaterial
    c.copy(mat.color ?? new Color(1, 1, 1))
    const glows = mat.emissive && mat.emissiveIntensity > 0.3 && !mat.emissiveMap
    if (!glows && !(mat as { isMeshBasicMaterial?: boolean }).isMeshBasicMaterial) c.multiplyScalar(0.5).addScalar(0.07)
    m.copy(mesh.matrixWorld)
    const g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry
    const p = g.getAttribute('position')
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(m)
      pos.push(v.x * k, (v.y - 1) * k, v.z * k)
      col.push(c.r, c.g, c.b)
    }
    if (g !== mesh.geometry) g.dispose()
  })
  body.dispose()
  const toy: Toy = { positions: new Float32Array(pos), colors: new Float32Array(col), index: Array.from({ length: pos.length / 3 }, (_, i) => i) }
  made.set(colour.name, toy)
  return toy
}
