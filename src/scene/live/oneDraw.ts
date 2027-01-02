/**
 * oneDraw.ts - one object and everything it places, as a handful of flat
 * geometries: its faces, lines, dots, points and halos, each one draw however
 * many parts there are, and one draw however many times it is on screen
 * (HeldThing.tsx draws them instanced).
 *
 * ShardMesh draws an object out of some thirty scene objects and a dozen
 * draws. One of those is nothing; one in the hand of each of twenty people is
 * most of what a phone does in a frame. The numbers here are the ones
 * ShardMesh draws from (buildPlaced), so it looks the same.
 *
 * For the app's own models only: solid, points and lines at full opacity with
 * a LIGHT glow. See-through parts, FOG and `anim` are not kept
 * (`drawsInOne` says).
 */

import { BufferAttribute, BufferGeometry, Matrix4, Vector3 } from 'three'
import { partMatrix, refKey } from 'sno-core/parts'
import type { ShardModel } from 'sno-core/shards'
import type { Resolved } from '../../lib/parts'
import { animOf } from '../../lib/anim'
import { drawPlan, pointLookOf } from '../../lib/pointLook'
import { buildPlaced } from '../ShardMesh'
import { haloSeeds } from '../glowHalos'
import { shardOpacity } from '../shardFaces'

/** One kind of vertex being gathered: named attributes of so many numbers each, and an index. */
class Gather {
  private readonly at: Record<string, number[]> = {}
  readonly index: number[] = []
  count = 0
  constructor(private readonly sizes: Record<string, number>) { for (const k in sizes) this.at[k] = [] }
  add(values: Record<string, readonly number[]>): number {
    for (const k in this.sizes) for (let i = 0; i < this.sizes[k]; i++) this.at[k].push(values[k][i])
    return this.count++
  }
  /** Null with nothing gathered. */
  geometry(indexed = true): BufferGeometry | null {
    if (!this.count) return null
    const g = new BufferGeometry()
    for (const k in this.sizes) g.setAttribute(k, new BufferAttribute(new Float32Array(this.at[k]), this.sizes[k]))
    if (indexed) g.setIndex(this.index)
    return g
  }
}

export interface OneDraw {
  faces: BufferGeometry | null
  lines: BufferGeometry | null
  /** Its vertex dots, for createDiscMaterial. */
  dots: BufferGeometry | null
  /** Its points at a POINT SIZE, for createCoreMaterial with CORE_EACH. */
  cores: BufferGeometry | null
  /** Its glow, for createHaloMaterial with HALO_EACH. */
  halos: BufferGeometry | null
  /** For the glow's budget: how many halos, a halo's usual radius, their middle and how far they reach from it. */
  glow: { count: number; radius: number; centre: Vector3; reach: number }
  dispose: () => void
}

const CORNERS = [[-1, -1, 0], [1, -1, 0], [1, 1, 0], [-1, 1, 0]] as const

/** Whether everything `shard` draws is something one draw keeps the look of. */
export function drawsInOne(shard: ShardModel, parts: Iterable<Pick<Resolved, 'model' | 'children'>>): boolean {
  const alone = (s: ShardModel): boolean => {
    const look = pointLookOf(s)
    return shardOpacity(s) === 1 && !look.hidden && animOf(s).length === 0 && (!look.glow || look.glow.style === 'light')
  }
  const placed = (p: Pick<Resolved, 'model' | 'children'>): boolean => !!p.model && alone(p.model) && p.children.every(placed)
  if (!alone(shard)) return false
  for (const p of parts) if (!placed(p)) return false
  return true
}

/** `shard` and what it places (`byRef`, lib/parts.ts useResolved), flat, in the shard's own units. */
export function oneDraw(shard: ShardModel, byRef: ReadonlyMap<string, Resolved>): OneDraw {
  const faces = new Gather({ position: 3, color: 3 })
  const lines = new Gather({ position: 3, color: 3 })
  const dots = new Gather({ position: 3, color: 3, aColor: 3, aStack: 1 })
  const cores = new Gather({ position: 3, aOffset: 3, aColor: 3, aSize: 1 })
  const halos = new Gather({ position: 3, aOffset: 3, aColor: 3, aSeed: 1, aHalo: 3 })
  const glowing: Vector3[] = []
  let area = 0

  const add = (model: ShardModel, m: Matrix4): void => {
    const v = new Vector3()
    const read = (g: BufferGeometry, name: string, i: number): [number, number, number] => { const a = g.getAttribute(name); return [a.getX(i), a.getY(i), a.getZ(i)] }
    const place = (g: BufferGeometry, i: number): [number, number, number] => { v.fromArray(read(g, 'position', i)).applyMatrix4(m); return [v.x, v.y, v.z] }
    const look = pointLookOf(model)
    const plan = drawPlan(model.mode, look)
    const built = buildPlaced(model)
    const { plain, indexed, outline } = built
    const n = plain.getAttribute('position').count
    // The scale of the part: a size in its units, in the shard's.
    const k = Math.hypot(m.elements[0], m.elements[1], m.elements[2])
    const copy = (into: Gather, from: BufferGeometry, index: ArrayLike<number>): void => {
      const first = into.count
      for (let i = 0; i < from.getAttribute('position').count; i++) into.add({ position: place(from, i), color: read(from, 'color', i) })
      for (let i = 0; i < index.length; i++) into.index.push(first + index[i])
    }
    if (plan.faces && built.index.length) copy(faces, indexed, built.index)
    if (plan.lines && outline) copy(lines, outline, outline.getIndex()!.array)
    // No faces, so no edges: one line through its points, in order.
    else if (plan.lines && n > 1) copy(lines, plain, Array.from({ length: (n - 1) * 2 }, (_, i) => (i + 1) >> 1))
    if (plan.points === 'disc') {
      const g = built.dots() ?? plain, stack = g.getAttribute('aStack')
      for (let i = 0; i < g.getAttribute('position').count; i++) { const c = read(g, 'color', i); dots.add({ position: place(g, i), color: c, aColor: c, aStack: [stack ? stack.getX(i) : 1] }) }
    }
    const square = (into: Gather, values: Record<string, readonly number[]>): void => {
      const first = into.count
      for (const c of CORNERS) into.add({ ...values, position: c })
      into.index.push(first, first + 1, first + 2, first, first + 2, first + 3)
    }
    const size = plan.points === 'billboard' ? look.pointSize! * k : 0
    if (size > 0) for (let i = 0; i < n; i++) square(cores, { aOffset: place(plain, i), aColor: read(plain, 'color', i), aSize: [size] })
    if (plan.halos) {
      const seeds = haloSeeds(n), radius = look.glowRadius * k
      for (let i = 0; i < n; i++) {
        square(halos, { aOffset: place(plain, i), aColor: read(plain, 'color', i), aSeed: [seeds[i]], aHalo: [radius, size, look.glowStrength] })
        glowing.push(v.clone())
      }
      area += n * radius * radius
    }
    for (const g of built.geometries()) g.dispose()
  }
  const under = new Matrix4()
  const parts = (list: ReadonlyArray<{ part: Parameters<typeof partMatrix>[0]; r: Pick<Resolved, 'model' | 'children'> | undefined }>, unit: number, above: Matrix4): void => {
    for (const { part, r } of list) {
      if (!r?.model) continue
      const m = under.fromArray(partMatrix(part, unit, r.model.unit)).premultiply(above).clone()
      add(r.model, m)
      parts(r.children.map((c) => ({ part: c.part, r: c })), r.model.unit, m)
    }
  }
  const whole = new Matrix4()
  add(shard, whole)
  parts((shard.parts ?? []).map((part) => { const ref = shard.refs?.[part.ref]; return { part, r: ref ? byRef.get(refKey(ref)) : undefined } }), shard.unit, whole)

  const centre = new Vector3()
  for (const p of glowing) centre.add(p)
  if (glowing.length) centre.divideScalar(glowing.length)
  const made = [faces.geometry(), lines.geometry(), dots.geometry(false), cores.geometry(), halos.geometry()] as const
  return {
    faces: made[0], lines: made[1], dots: made[2], cores: made[3], halos: made[4],
    glow: { count: glowing.length, radius: glowing.length ? Math.sqrt(area / glowing.length) : 0, centre, reach: glowing.reduce((far, p) => Math.max(far, p.distanceTo(centre)), 0) },
    dispose: () => { for (const g of made) g?.dispose() },
  }
}
