/**
 * liftMesh.ts - the LIFT pads drawn (lib/track/lift.ts): no words, the pad reads as a lift by itself. On each gate's
 * deck, on your left past the start line, a lit chamfered plate; over it three chevrons standing across the road, pointing
 * the way it takes you (up on THE TIDEWAY, down on WRACKLINE), climbing (or sinking) and fading one after another; and a
 * faint six-sided shaft of lit rods and rings from the lower pad up to the underside of the deck above. Course space, drawn with the
 * course (scene/TrackCourse.tsx). Display only.
 */

import { AdditiveBlending, BoxGeometry, BufferGeometry, DoubleSide, Group, Line, LineBasicMaterial, Matrix4, Mesh, MeshBasicMaterial, Shape, ShapeGeometry, Vector3, type Material } from 'three'
import type { Stack } from './stack'
import { frameAt, freshFrame } from './surface'
import { LIFT, liftPads } from './lift'

const VIOLET = 0xb070ff
const PALE = 0xe6d2ff
/** How long one chevron takes to climb its height, seconds, and how high it climbs over the pad, gibsons. */
const CLIMB_S = 1.8
const CLIMB_G = 22

function chamfered(w: number, l: number, c: number): Shape {
  const x = w / 2, y = l / 2, sh = new Shape()
  sh.moveTo(-x + c, -y); sh.lineTo(x - c, -y); sh.lineTo(x, -y + c); sh.lineTo(x, y - c); sh.lineTo(x - c, y); sh.lineTo(-x + c, y); sh.lineTo(-x, y - c); sh.lineTo(-x, -y + c); sh.closePath()
  return sh
}

function chevron(dir: 1 | -1): BufferGeometry {
  const sh = new Shape(), k = dir
  sh.moveTo(-6, 0); sh.lineTo(0, 5 * k); sh.lineTo(6, 0); sh.lineTo(4.2, 0); sh.lineTo(0, 3.1 * k); sh.lineTo(-4.2, 0); sh.closePath()
  return new ShapeGeometry(sh)
}

const glow = (color: number, opacity: number): MeshBasicMaterial => new MeshBasicMaterial({ color, transparent: true, opacity, blending: AdditiveBlending, depthWrite: false, side: DoubleSide, toneMapped: false })

export interface LiftView { group: Group; tick: (t: number) => void; dispose: () => void }

/** The lifts of a stack drawn, or null where it has none. */
export function liftView(s: Stack): LiftView | null {
  const pads = liftPads(s)
  if (!pads.length) return null
  const group = new Group()
  group.name = 'track-lifts'
  const geos: BufferGeometry[] = [], mats: MeshBasicMaterial[] = [], disposeAlso: Material[] = []
  const chevrons: Array<{ m: Mesh; mat: MeshBasicMaterial; base: Vector3; up: Vector3; dir: 1 | -1; phase: number }> = []
  const f = freshFrame()
  const sMid = (LIFT.s0 + LIFT.s1) / 2, uMid = (LIFT.u0 + LIFT.u1) / 2, wide = LIFT.u1 - LIFT.u0, long = LIFT.s1 - LIFT.s0
  const plateGeo = new ShapeGeometry(chamfered(wide, long, 3)); geos.push(plateGeo)
  const rimGeo = new ShapeGeometry((() => { const o = chamfered(wide, long, 3); o.holes.push(chamfered(wide - 1.2, long - 1.2, 2.6)); return o })()); geos.push(rimGeo)
  const plateMat = glow(VIOLET, 0.22), rimMat = glow(PALE, 0.95); mats.push(plateMat, rimMat)
  const centres: Vector3[] = []
  for (const p of pads) {
    frameAt(s.placed[p.piece], sMid, f)
    const R = new Vector3(...f.R), U = new Vector3(...f.U), T = new Vector3(...f.T)
    const c = new Vector3(...f.p).addScaledVector(R, uMid).addScaledVector(U, 0.12)
    centres.push(c)
    const flat = new Matrix4().makeBasis(R, T, U).setPosition(c)
    for (const [g, m] of [[plateGeo, plateMat], [rimGeo, rimMat]] as const) {
      const mesh = new Mesh(g, m)
      mesh.matrixAutoUpdate = false
      mesh.matrix.copy(flat)
      mesh.raycast = () => undefined
      group.add(mesh)
    }
    const geo = chevron(p.dir); geos.push(geo)
    for (let i = 0; i < 3; i++) {
      const mat = glow(PALE, 0); mats.push(mat)
      const m = new Mesh(geo, mat)
      m.matrixAutoUpdate = false
      m.raycast = () => undefined
      // Standing across the road, facing you as you come: its face the road's way back.
      m.matrix.makeBasis(R, U, T.clone().negate())
      group.add(m)
      chevrons.push({ m, mat, base: c.clone().addScaledVector(T, (i - 1) * 14), up: U.clone(), dir: p.dir, phase: i / 3 })
    }
  }
  // The shaft: from the lower pad to just under the deck over it, drawn as six thin lit rods at a hexagon's corners and a
  // faint ring every 48 g, never a filled tube (a chase camera beside it saw a filled one as a violet wash).
  const up = pads.find((p) => p.dir === 1)
  if (up) {
    const lo = centres[pads.indexOf(up)], hi = centres[pads.findIndex((p) => p.dir === -1)]
    const h = Math.max(1, hi.y - lo.y - 3)
    const rod = new BoxGeometry(0.3, h, 0.3); geos.push(rod)
    const rodMat = glow(VIOLET, 0.38); mats.push(rodMat)
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2
      const m = new Mesh(rod, rodMat)
      m.position.set(lo.x + Math.cos(a) * 7, lo.y + h / 2, lo.z + Math.sin(a) * 7)
      m.raycast = () => undefined
      group.add(m)
    }
    const ringPts: Vector3[] = []
    for (let i = 0; i <= 6; i++) { const a = (i / 6) * Math.PI * 2; ringPts.push(new Vector3(Math.cos(a) * 7, 0, Math.sin(a) * 7)) }
    const ring = new BufferGeometry().setFromPoints(ringPts); geos.push(ring)
    const ringMat = new LineBasicMaterial({ color: PALE, transparent: true, opacity: 0.35, blending: AdditiveBlending, depthWrite: false, toneMapped: false })
    for (let y = 24; y < h; y += 48) {
      const l = new Line(ring, ringMat)
      l.position.set(lo.x, lo.y + y, lo.z)
      l.raycast = () => undefined
      group.add(l)
    }
    disposeAlso.push(ringMat)
  }
  const at = new Vector3()
  return {
    group,
    tick(t: number): void {
      for (const c of chevrons) {
        const k = (t / CLIMB_S + c.phase) % 1
        // Up pads climb from the plate; down pads sink onto it.
        const h = c.dir === 1 ? 2 + k * CLIMB_G : 2 + (1 - k) * CLIMB_G
        at.copy(c.base).addScaledVector(c.up, h)
        c.m.matrix.setPosition(at)
        c.m.matrixWorldNeedsUpdate = true
        c.mat.opacity = Math.sin(Math.PI * k) * 0.95
      }
    },
    dispose(): void {
      for (const g of geos) g.dispose()
      for (const m of mats) m.dispose()
      for (const m of disposeAlso) m.dispose()
    },
  }
}
