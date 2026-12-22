/**
 * swarmJoystick.ts - the swarm pod's held control as a fighter's stick (owner,
 * 2026-12-17: "It would be really cool to have it look like a fighter jet
 * joystick ... the switch cover on the top face with the yellow warning light
 * ... the yellow danger trigger ... a bar that fills up with bright purple
 * gradiating to yellow ... some lights on the side ... wires coming down"),
 * in the Hex Hive's language (the pod's own model: gunmetal with bright
 * chamfers, navy armour plates, a gold crown, a Glowcore window of nine cyan
 * lights, a Magmaflow band, hexagons).
 *
 * Plain three.js, no React: makeJoystick() builds it once, and `apply` sets
 * its moving parts from a JoystickLook (lib/swarm/joystickLook.ts) with no
 * allocation. terrain/HeldLaunchPanel.tsx holds it (PodHold) and lights it.
 *
 * Its own axes: +y up the grip, +z forward (the trigger's side, toward the
 * reticle), +x the flank that faces the middle of the screen from the right
 * hand (the bar and the lamps are on it). `root` is that model seated for
 * PodHold (one unit wide, its middle at the origin) at the right hand's wrist
 * angle, JOY_WRIST.
 *
 * Everything that never moves or changes is baked into two meshes (the body,
 * with per-face colour, and its steady lights); only the lid, the lever, the
 * button, the trigger, the bar and the lamps are their own.
 */

import * as THREE from 'three'
import { newLook, type JoystickLook } from '../lib/swarm/joystickLook'
import { POD_REST } from '../lib/swarm/panelPose'

/** The Hex Hive's palette (swarm-pod-model, gen/build.mjs). */
const GUN = '#30363e', DARK = '#1c1f25', CARBON = '#121417', CHROME = '#7c8892'
const NAVY = '#1e3a52', NAVY_EDGE = '#3d6a8c', GOLD = '#e8b84a', STEEL = '#aab2ba'
const CYAN = '#00e5ff', MAGMA = '#ff5a00'

/** The look of one build: the chosen one is HIVE; the others were the concepts beside it. */
export interface JoystickStyle {
  /** The grip's section: 'hex' (six flats with bright chamfers), 'round', or 'slab' (four flats, wide chamfers). */
  grip: 'hex' | 'round' | 'slab'
  /** The head's corner cut, model units. */
  headCut: number
  /** Where the hold's bar is: along the head's flank, or up the grip's. */
  bar: 'head' | 'grip'
  /** The body's main colour and its chamfers'. */
  body: string
  edge: string
  /** Navy armour plates on the flanks. */
  plates: boolean
}

export const HIVE: JoystickStyle = { grip: 'hex', headCut: 0.14, bar: 'head', body: GUN, edge: CHROME, plates: true }

/** Where things are, model units (the tests and the spots read these). */
export const DECK_Y = 1.815
export const BUTTON_AT: readonly [number, number, number] = [0.06, DECK_Y, -0.33]
export const TOGGLE_AT: readonly [number, number, number] = [-0.09, DECK_Y, 0.2]
export const HINGE_AT: readonly [number, number, number] = [-0.09, DECK_Y + 0.05, 0.43]
export const WARN_AT: readonly [number, number, number] = [0.2, DECK_Y, 0.18]
export const TRIGGER_AT: readonly [number, number, number] = [0, 1.34, 0.33]
/** The grip's half width (its flats face the flanks) and half depth at its waist. */
const GX = 0.25, GZ = 0.3
/** The bar's length along the head's flank, and its height. */
const BAR_LEN = 0.78, BAR_H = 0.085

/**
 * The right hand's wrist angle, degrees, as the stick is seen at rest: turned `yaw` toward the middle of the screen
 * (owner, 2026-12-17: the trigger "toward the reticle", the stick "angled so we can see the trigger", never "an
 * awkward 90deg tilt toward the center"), its top tipped `pitch` back toward you so the top face reads, leaning
 * `roll` outward.
 */
export const JOY_WRIST = { yaw: 33, pitch: 16, roll: 10 }
/** The stick's size in the hold: this many plate widths per model unit, and the point of it held at the hold's middle. */
export const JOY_SCALE = 0.8
export const JOY_CENTRE: readonly [number, number, number] = [0.04, 1.45, -0.05]

/** Collects faces, each with its colour, into one geometry. */
class Bake {
  private pos: number[] = []
  private nor: number[] = []
  private col: number[] = []
  private c = new THREE.Color()
  tris = 0

  /** Adds `g` moved by `m`, all of it `color`; `smooth` keeps its own normals, otherwise each face is flat. */
  add(g: THREE.BufferGeometry, color: string, m?: THREE.Matrix4, smooth = false): void {
    const n = g.index ? g.toNonIndexed() : g.clone()
    if (m) n.applyMatrix4(m)
    if (!smooth) n.computeVertexNormals()
    const p = n.getAttribute('position'), q = n.getAttribute('normal')
    this.c.set(color)
    for (let i = 0; i < p.count; i++) {
      this.pos.push(p.getX(i), p.getY(i), p.getZ(i))
      this.nor.push(q.getX(i), q.getY(i), q.getZ(i))
      this.col.push(this.c.r, this.c.g, this.c.b)
    }
    this.tris += p.count / 3
    n.dispose()
    if (n !== g) g.dispose()
  }

  /** One flat triangle. */
  tri(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, color: string): void {
    const n = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a)).normalize()
    this.c.set(color)
    for (const v of [a, b, c]) {
      this.pos.push(v.x, v.y, v.z); this.nor.push(n.x, n.y, n.z); this.col.push(this.c.r, this.c.g, this.c.b)
    }
    this.tris++
  }

  quad(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, color: string): void {
    this.tri(a, b, c, color); this.tri(a, c, d, color)
  }

  done(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3))
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3))
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3))
    return g
  }
}

const M = (x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, s: number | [number, number, number] = 1): THREE.Matrix4 => {
  const sc = typeof s === 'number' ? new THREE.Vector3(s, s, s) : new THREE.Vector3(...s)
  return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), sc)
}

/** A section in the x,z plane, a unit across: [x, z, bright] going round counter-clockwise seen from above. */
type Section = Array<[number, number, boolean]>

/** A polygon of `n` corners (the first at `turn` radians from +x), each corner cut by `cut` of its side: the cuts are the bright facets. */
function cutPolygon(n: number, turn: number, cut: number): Section {
  const pts: Array<[number, number]> = []
  for (let i = 0; i < n; i++) { const a = turn + (i / n) * Math.PI * 2; pts.push([Math.cos(a), Math.sin(a)]) }
  const out: Section = []
  for (let i = 0; i < n; i++) {
    const p = pts[i], prev = pts[(i + n - 1) % n], next = pts[(i + 1) % n]
    if (cut <= 0) { out.push([p[0], p[1], false]); continue }
    // The corner becomes two points; the side that leaves the second is a flat, the side between the two is the cut.
    out.push([p[0] + (prev[0] - p[0]) * cut, p[1] + (prev[1] - p[1]) * cut, true])
    out.push([p[0] + (next[0] - p[0]) * cut, p[1] + (next[1] - p[1]) * cut, false])
  }
  return out
}

/** A rectangle `2a` by `2b` with its corners cut by `k`: the cuts bright. */
function cutBox(a: number, b: number, k: number): Section {
  return [
    [a, -b + k, false], [a, b - k, true], [a - k, b, false], [-a + k, b, true],
    [-a, b - k, false], [-a, -b + k, true], [-a + k, -b, false], [a - k, -b, true],
  ]
}

interface Ring { y: number; x?: number; z?: number; sx: number; sz: number }

/** Skins `rings` of `section`: each band's flats `body` (or `band(i)`), its cuts `edge`; closed top and bottom. */
function loft(b: Bake, section: Section, rings: Ring[], body: string, edge: string, opts: { band?: (i: number) => string | null; top?: string; bottom?: string } = {}): void {
  const at = (r: Ring, i: number): THREE.Vector3 => new THREE.Vector3((r.x ?? 0) + section[i][0] * r.sx, r.y, (r.z ?? 0) + section[i][1] * r.sz)
  const n = section.length
  for (let k = 0; k + 1 < rings.length; k++) {
    const lo = rings[k], hi = rings[k + 1]
    const over = opts.band?.(k) ?? null
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n
      // The side from point i to point j is bright when it is a cut (it leaves a point marked bright).
      const colour = over ?? (section[i][2] ? edge : body)
      b.quad(at(lo, i), at(hi, i), at(hi, j), at(lo, j), colour)
    }
  }
  const cap = (r: Ring, colour: string, up: boolean): void => {
    const c = new THREE.Vector3(r.x ?? 0, r.y, r.z ?? 0)
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n
      if (up) b.tri(c, at(r, j), at(r, i), colour); else b.tri(c, at(r, i), at(r, j), colour)
    }
  }
  cap(rings[rings.length - 1], opts.top ?? body, true)
  cap(rings[0], opts.bottom ?? body, false)
}

/** A slab between two points of the z,y plane, from x0 to x1, `t` thick (above the line). */
function slab(z0: number, y0: number, z1: number, y1: number, x0: number, x1: number, t: number): THREE.BufferGeometry {
  const len = Math.hypot(z1 - z0, y1 - y0)
  const g = new THREE.BoxGeometry(x1 - x0, t, len)
  // The box's z runs along the line: turned about x so +z goes from the first point to the second.
  const a = Math.atan2(y1 - y0, z1 - z0)
  g.applyMatrix4(M((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, -a, 0, 0))
  return g
}

/** A shape drawn in the z,y plane (z forward, y up), `w` thick across x, its middle at x = 0. */
function profile(pts: Array<[number, number]>, w: number, bevel = 0): THREE.BufferGeometry {
  // Drawn with u = -z so the turn that stands it up keeps its faces outward.
  const s = new THREE.Shape()
  pts.forEach(([z, y], i) => (i === 0 ? s.moveTo(-z, y) : s.lineTo(-z, y)))
  s.closePath()
  const g = new THREE.ExtrudeGeometry(s, { depth: w - 2 * bevel, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1, curveSegments: 1 })
  g.applyMatrix4(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, -1), new THREE.Vector3(0, 1, 0), new THREE.Vector3(1, 0, 0)).setPosition(-w / 2 + bevel, 0, 0))
  return g
}

/**
 * A texture from numbers: `at(x, y)` gives each pixel's [r, g, b, a], 0 to 255. Not drawn on a 2D canvas: a canvas's
 * picture can be thrown away with the GPU's process, and the texture comes back black after it (seen in a loaded
 * headless run: the trigger black, the bar dark, no halos); an array is always there to upload again.
 */
function dataTexture(w: number, h: number, at: (x: number, y: number) => readonly [number, number, number, number]): THREE.DataTexture {
  const data = new Uint8Array(w * h * 4)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.set(at(x, y), (y * w + x) * 4)
  const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat)
  t.colorSpace = THREE.SRGBColorSpace
  t.magFilter = THREE.LinearFilter
  t.minFilter = THREE.LinearFilter
  t.needsUpdate = true
  return t
}

/** The danger trigger's stripes: yellow, with black bars on the slant. */
function hazardTexture(): THREE.DataTexture {
  const t = dataTexture(64, 64, (x, y) => ((x + y) % 32 < 14 ? [12, 12, 13, 255] : [255, 210, 26, 255]))
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.repeat.set(2.6, 2.6)
  t.minFilter = THREE.LinearMipmapLinearFilter
  t.generateMipmaps = true
  t.anisotropy = 4
  return t
}

/** The bar's colours along its length: bright purple, through hot pink and orange, to yellow. */
const BAR_STOPS: ReadonlyArray<readonly [number, number, number, number]> = [[0, 154, 28, 255], [0.3, 210, 44, 255], [0.55, 255, 61, 154], [0.78, 255, 154, 42], [1, 255, 232, 26]]
function barTexture(): THREE.DataTexture {
  return dataTexture(128, 1, (x) => {
    const u = x / 127
    let k = 1
    while (k < BAR_STOPS.length - 1 && BAR_STOPS[k][0] < u) k++
    const a = BAR_STOPS[k - 1], b = BAR_STOPS[k]
    const f = Math.min(1, Math.max(0, (u - a[0]) / (b[0] - a[0])))
    return [Math.round(a[1] + (b[1] - a[1]) * f), Math.round(a[2] + (b[2] - a[2]) * f), Math.round(a[3] + (b[3] - a[3]) * f), 255]
  })
}

/** A soft round glow, for the halos: full at its middle, 45% a third of the way out, nothing at its edge. */
function haloTexture(): THREE.DataTexture {
  return dataTexture(64, 64, (x, y) => {
    const r = Math.hypot(x - 31.5, y - 31.5) / 32
    const a = r < 0.35 ? 1 - (r / 0.35) * 0.55 : Math.max(0, 0.45 * (1 - (r - 0.35) / 0.65))
    return [255, 255, 255, Math.round(a * 255)]
  })
}

export interface Joystick {
  /** The stick seated for PodHold: one unit wide, its middle at the origin, at the wrist's angle. */
  root: THREE.Group
  /** The stick in its own axes (inside `root`). */
  model: THREE.Group
  /** Sets every moving part and light from `look`. Makes no object. */
  apply: (look: JoystickLook) => void
  /** Its triangles and its draw calls (meshes and sprites, all shown). */
  stats: { triangles: number; draws: number }
  dispose: () => void
}

export function makeJoystick(style: JoystickStyle = HIVE): Joystick {
  const model = new THREE.Group()
  const body = new Bake(), glow = new Bake()
  const disposables: Array<{ dispose: () => void }> = []
  const keep = <T extends { dispose: () => void }>(x: T): T => { disposables.push(x); return x }
  let tris = 0, draws = 0
  const mesh = (g: THREE.BufferGeometry, m: THREE.Material, parent: THREE.Object3D = model): THREE.Mesh => {
    keep(g)
    const o = new THREE.Mesh(g, m)
    parent.add(o)
    tris += (g.index ? g.index.count : g.getAttribute('position').count) / 3
    draws++
    return o
  }

  /* ---------- the body: base, grip, head ---------- */
  // The hexagon's flats face the flanks (a unit out), its ridges front and back.
  const hex = (cut: number): Section => cutPolygon(6, Math.PI / 6, cut).map(([x, z, e]) => [x / Math.cos(Math.PI / 6), z, e])
  const section: Section = style.grip === 'hex' ? hex(0.16) : style.grip === 'round' ? cutPolygon(14, 0, 0) : cutBox(1, 1, 0.34)
  const wide = style.grip === 'slab' ? 0.88 : 1
  // The foot: a flange, then a collar the Magmaflow band sits in, then the boot.
  loft(body, cutPolygon(6, Math.PI / 6, 0.14), [
    { y: -0.06, sx: 0.3, sz: 0.3 }, { y: 0, sx: 0.4, sz: 0.4 }, { y: 0.1, sx: 0.4, sz: 0.4 }, { y: 0.14, sx: 0.33, sz: 0.33 },
    { y: 0.2, sx: 0.33, sz: 0.33 }, { y: 0.24, sx: 0.37, sz: 0.37 }, { y: 0.3, sx: 0.37, sz: 0.37 }, { y: 0.36, sx: 0.29, sz: 0.3 },
  ], DARK, style.edge, { band: (i) => (i === 3 ? CARBON : null) })
  loft(glow, cutPolygon(6, Math.PI / 6, 0.14), [{ y: 0.155, sx: 0.338, sz: 0.338 }, { y: 0.185, sx: 0.338, sz: 0.338 }], MAGMA, '#ffb030')
  // The grip: leaning a little forward as it climbs, waisted, flaring into the neck.
  const grip: Ring[] = [
    { y: 0.36, z: 0, sx: 0.27, sz: 0.3 }, { y: 0.5, z: 0.01, sx: GX, sz: GZ - 0.01 }, { y: 0.8, z: 0.04, sx: GX - 0.005, sz: GZ },
    { y: 1.08, z: 0.07, sx: GX, sz: GZ + 0.01 }, { y: 1.24, z: 0.08, sx: GX + 0.02, sz: GZ + 0.03 }, { y: 1.38, z: 0.02, sx: 0.32, sz: 0.43 },
    { y: 1.455, z: -0.05, sx: 0.36, sz: 0.52 },
  ].map((r) => ({ ...r, sx: r.sx * wide }))
  loft(body, section, grip, style.body, style.edge)
  // The hand's rest: a shelf under the heel of the palm, toward you.
  loft(body, cutBox(0.3, 0.3, 0.1), [{ y: 0.37, z: -0.1, sx: 0.8, sz: 0.9 }, { y: 0.4, z: -0.16, sx: 1, sz: 1.12 }, { y: 0.45, z: -0.16, sx: 1, sz: 1.12 }, { y: 0.5, z: -0.06, sx: 0.8, sz: 0.85 }], DARK, style.edge)
  // Three carbon bands round the grip, for the fingers.
  for (const y of [0.62, 0.82, 1.02]) {
    const z = 0.01 + ((y - 0.5) / 0.58) * 0.06
    loft(body, section, [{ y: y - 0.035, z, sx: (GX + 0.008) * wide, sz: GZ + 0.012 }, { y: y + 0.035, z, sx: (GX + 0.008) * wide, sz: GZ + 0.012 }], CARBON, DARK)
  }
  // The head: an armoured block set back over the hand, a gold crown round its deck (the Hex Hive's Chronite hub).
  const HX = 0.36, HZ0 = -0.64, HZ1 = 0.5
  const hc = (HZ0 + HZ1) / 2, hl = (HZ1 - HZ0) / 2
  const head = cutBox(HX, hl, style.headCut)
  const hr = (y: number, s: number): Ring => ({ y, z: hc, sx: s, sz: s })
  loft(body, head, [hr(1.42, 0.9), hr(1.455, 1), hr(1.76, 1), hr(1.765, 1.012), hr(1.79, 1.012), hr(1.8, 0.985)], style.body, style.edge, { band: (i) => (i === 0 ? DARK : i >= 2 ? GOLD : null), top: DARK })
  // The deck: a navy armour plate with a paler edge.
  loft(body, cutBox(HX - 0.045, hl - 0.045, style.headCut - 0.02), [hr(1.8, 1), hr(DECK_Y, 1), hr(DECK_Y, 0.955)], NAVY_EDGE, NAVY_EDGE, { top: NAVY })
  // Hex bolts at the deck's corners.
  for (const [x, z] of [[0.24, HZ0 + 0.13], [-0.24, HZ0 + 0.13], [0.26, 0.02], [-0.25, -0.08]] as Array<[number, number]>) {
    body.add(new THREE.CylinderGeometry(0.026, 0.026, 0.02, 6), STEEL, M(x, DECK_Y + 0.008, z))
  }

  /* ---------- the back of the head: the Glowcore window, nine cyan lights ---------- */
  const backZ = HZ0 - 0.004
  body.add(new THREE.BoxGeometry(0.34, 0.24, 0.02), CARBON, M(0, 1.61, backZ))
  for (let i = -1; i <= 1; i++) for (let k = -1; k <= 1; k++) {
    glow.add(new THREE.BoxGeometry(0.066, 0.046, 0.012), i === 0 && k === 0 ? '#e8ffff' : CYAN, M(i * 0.096, 1.61 + k * 0.066, backZ - 0.012))
  }
  // A cyan seam down the grip's back ridge, toward you.
  if (style.grip !== 'round') {
    for (let s = 0; s < 3; s++) {
      const y = 0.62 + s * 0.2 + 0.1
      glow.add(new THREE.BoxGeometry(0.022, 0.085, 0.01), CYAN, M(0, y, 0.01 + ((y - 0.5) / 0.58) * 0.06 - GZ - 0.004, 0.07))
    }
  }

  /* ---------- the flanks: armour, the bar's bed, the lamps' bed ---------- */
  const flank = HX + 0.004
  const barOnHead = style.bar === 'head'
  const barZ0 = hc - BAR_LEN / 2 + 0.01
  for (const side of [1, -1]) {
    if (style.plates) {
      // A navy plate along the head's flank, paler at its edge.
      body.add(new THREE.BoxGeometry(0.02, 0.2, BAR_LEN + 0.1), NAVY_EDGE, M(side * flank, 1.605, barZ0 + BAR_LEN / 2))
      body.add(new THREE.BoxGeometry(0.02, 0.17, BAR_LEN + 0.07), NAVY, M(side * (flank + 0.004), 1.605, barZ0 + BAR_LEN / 2))
    }
  }
  // The bar's bed and its nine ticks (ten cells), on the flank that faces the middle of the screen.
  const bar = new THREE.Group()
  model.add(bar)
  if (barOnHead) bar.position.set(flank + 0.016, 1.605, barZ0)
  else { bar.position.set(GX * wide + 0.012, 0.52, 0.045); bar.rotation.set(-Math.PI / 2 + 0.105, 0, 0) }
  bar.updateMatrix()
  body.add(new THREE.BoxGeometry(0.008, BAR_H + 0.03, BAR_LEN + 0.03), CARBON, bar.matrix.clone().multiply(M(-0.004, 0, BAR_LEN / 2)))
  for (let i = 1; i < 10; i++) body.add(new THREE.BoxGeometry(0.008, BAR_H + 0.03, 0.012), CARBON, bar.matrix.clone().multiply(M(0.006, 0, (i / 10) * BAR_LEN)))
  if (!barOnHead && style.plates) body.add(new THREE.BoxGeometry(0.016, 0.2, 0.84), NAVY, M(GX * wide, 0.9, 0.05, 0.105))

  // The lamps' bed: three hexagons in a row.
  const lampAt: Array<[number, number, number]> = barOnHead
    ? [0.66, 0.84, 1.02].map((y) => [GX * wide + 0.008, y, 0.012 + ((y - 0.5) / 0.58) * 0.06] as [number, number, number])
    : [-0.3, -0.07, 0.16].map((z) => [flank + 0.012, 1.605, z] as [number, number, number])
  for (const [x, y, z] of lampAt) body.add(new THREE.CylinderGeometry(0.062, 0.062, 0.02, 6), DARK, M(x, y, z, 0, 0, Math.PI / 2))

  /* ---------- the deck's fittings ---------- */
  // The button's bezel: a hexagon, a steel collar in it.
  body.add(new THREE.CylinderGeometry(0.21, 0.225, 0.045, 6), GUN, M(BUTTON_AT[0], DECK_Y + 0.022, BUTTON_AT[2], 0, Math.PI / 6))
  body.add(new THREE.CylinderGeometry(0.168, 0.168, 0.03, 20, 1, true), STEEL, M(BUTTON_AT[0], DECK_Y + 0.055, BUTTON_AT[2]), true)
  // The cover's bracket: a black plate with a notch round the lever, two ears for the hinge pin, the pin.
  const bx = HINGE_AT[0]
  body.add(new THREE.BoxGeometry(0.3, 0.014, 0.56), CARBON, M(bx, DECK_Y + 0.007, HINGE_AT[2] - 0.22))
  for (const s of [1, -1]) body.add(profile([[0.05, 0], [0.05, 0.05], [0.02, 0.085], [-0.02, 0.085], [-0.06, 0]], 0.022), DARK, M(bx + s * 0.142, DECK_Y, HINGE_AT[2]))
  body.add(new THREE.CylinderGeometry(0.02, 0.02, 0.33, 8), STEEL, M(bx, HINGE_AT[1], HINGE_AT[2], 0, 0, Math.PI / 2), true)
  // The toggle's nut and its knurled ring.
  body.add(new THREE.CylinderGeometry(0.058, 0.058, 0.026, 6), STEEL, M(TOGGLE_AT[0], DECK_Y + 0.02, TOGGLE_AT[2]))
  body.add(new THREE.CylinderGeometry(0.036, 0.04, 0.03, 10), CHROME, M(TOGGLE_AT[0], DECK_Y + 0.045, TOGGLE_AT[2]), true)
  // The warning light's collar: a hexagon with a steel ring.
  body.add(new THREE.CylinderGeometry(0.108, 0.118, 0.034, 6), GUN, M(WARN_AT[0], DECK_Y + 0.017, WARN_AT[2], 0, Math.PI / 6))
  body.add(new THREE.CylinderGeometry(0.086, 0.086, 0.022, 14, 1, true), STEEL, M(WARN_AT[0], DECK_Y + 0.044, WARN_AT[2]), true)
  // The trigger's housing: a dark slot under the head's front.
  body.add(new THREE.BoxGeometry(0.26, 0.2, 0.2), DARK, M(0, 1.33, 0.3))

  /* ---------- the wires: down from the foot, out of sight, to the pack on your back ---------- */
  body.add(new THREE.CylinderGeometry(0.2, 0.17, 0.12, 6), CARBON, M(0, -0.11, 0))
  const wires: Array<[number, number, number, string, number, number]> = [
    [0.07, 0.04, 0.058, CARBON, 0.5, -0.5], [-0.07, -0.03, 0.048, NAVY_EDGE, -0.15, -0.75],
  ]
  // And three from under the back of the head, where they show however low the stick is held: plugged in, then
  // falling past the heel of the hand, toward you and outward.
  const leads: Array<[number, number, string]> = [[-0.2, 0.04, CARBON], [-0.07, 0.034, '#b0480e'], [0.05, 0.03, CHROME]]
  for (const [x, r, colour] of leads) {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(x, 1.43, -0.5), new THREE.Vector3(x, 1.22, -0.55), new THREE.Vector3(x - 0.05 + x * 0.5, 0.75, -0.66 - Math.abs(x + 0.07) * 0.8),
      new THREE.Vector3(x - 0.22 + x * 0.9, 0.0, -0.74 + x * 0.5), new THREE.Vector3(x - 0.5 + x * 0.6, -1.2, -0.9), new THREE.Vector3(x - 0.8, -2.9, -1.1),
    ])
    body.add(new THREE.TubeGeometry(curve, 14, r, 6, false), colour, undefined, true)
    body.add(new THREE.CylinderGeometry(r + 0.016, r + 0.016, 0.09, 6), STEEL, M(x, 1.385, -0.5))
  }
  for (const [x, z, r, colour, dx, dz] of wires) {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(x, -0.12, z), new THREE.Vector3(x * 1.2, -0.55, z * 1.2), new THREE.Vector3(x + dx * 0.25, -1.15, z + dz * 0.2),
      new THREE.Vector3(x + dx * 0.6, -1.9, z + dz * 0.55), new THREE.Vector3(x + dx, -2.9, z + dz),
    ])
    body.add(new THREE.TubeGeometry(curve, 12, r, 6, false), colour, undefined, true)
    // A ferrule where each leaves the foot.
    body.add(new THREE.CylinderGeometry(r + 0.014, r + 0.014, 0.07, 6), STEEL, M(x, -0.2, z))
  }

  const bodyMat = keep(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.55 }))
  const glowMat = keep(new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }))
  mesh(body.done(), bodyMat)
  mesh(glow.done(), glowMat)

  /* ---------- the moving parts ---------- */
  // The red button: a domed cap that sinks, a ring that glows round it.
  const buttonMat = keep(new THREE.MeshStandardMaterial({ color: '#7a070b', emissive: '#ff2418', emissiveIntensity: 0, roughness: 0.25, metalness: 0.1 }))
  const rimMat = keep(new THREE.MeshStandardMaterial({ color: '#3a3d42', emissive: '#ff3a24', emissiveIntensity: 0.1, roughness: 0.3, metalness: 0.85 }))
  const ring = mesh(new THREE.TorusGeometry(0.178, 0.016, 5, 24), rimMat)
  ring.position.set(BUTTON_AT[0], DECK_Y + 0.07, BUTTON_AT[2]); ring.rotation.x = Math.PI / 2
  const cap = new THREE.Group()
  cap.position.set(BUTTON_AT[0], DECK_Y, BUTTON_AT[2])
  model.add(cap)
  const capGeo = new THREE.CylinderGeometry(0.128, 0.14, 0.085, 20)
  capGeo.translate(0, 0.075, 0)
  mesh(capGeo, buttonMat, cap)
  const halo = keep(haloTexture())
  const haloRed = keep(new THREE.SpriteMaterial({ map: halo, color: '#ff3020', blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0 }))
  const haloAmber = keep(new THREE.SpriteMaterial({ map: halo, color: '#ffb020', blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0 }))
  const haloB = new THREE.Sprite(haloRed)
  haloB.position.set(0, 0.16, 0); haloB.scale.setScalar(0.62); haloB.visible = false
  cap.add(haloB); draws++

  // The warning light: an amber dome.
  const warnMat = keep(new THREE.MeshStandardMaterial({ color: '#5a3608', emissive: '#ffc020', emissiveIntensity: 0, roughness: 0.2, toneMapped: false }))
  const dome = mesh(new THREE.SphereGeometry(0.078, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), warnMat)
  dome.position.set(WARN_AT[0], DECK_Y + 0.04, WARN_AT[2])
  const haloW = new THREE.Sprite(haloAmber)
  haloW.position.set(WARN_AT[0], DECK_Y + 0.1, WARN_AT[2]); haloW.scale.setScalar(0.56); haloW.visible = false
  model.add(haloW); draws++

  // The toggle's lever: a steel bat with a red tip, leaning back toward you when off.
  const lever = new THREE.Group()
  lever.position.set(TOGGLE_AT[0], DECK_Y + 0.04, TOGGLE_AT[2])
  model.add(lever)
  const bat = new Bake()
  bat.add(new THREE.CylinderGeometry(0.024, 0.016, 0.09, 8), STEEL, M(0, 0.045, 0), true)
  bat.add(new THREE.CylinderGeometry(0.02, 0.024, 0.022, 8), '#c01018', M(0, 0.1, 0), true)
  mesh(bat.done(), bodyMat, lever)

  // The cover: a red guard hinged at the front, over the lever. Two cheeks, a ribbed roof, a notched lip.
  const lid = new THREE.Group()
  lid.position.set(HINGE_AT[0], HINGE_AT[1], HINGE_AT[2])
  model.add(lid)
  const RED = '#d0141c', RED_DARK = '#8f0c12'
  const lidBake = new Bake()
  const cheek: Array<[number, number]> = [[0.03, -0.028], [0.034, 0.03], [-0.03, 0.118], [-0.3, 0.1], [-0.44, 0.04], [-0.462, -0.045], [-0.06, -0.045]]
  for (const s of [1, -1]) lidBake.add(profile(cheek, 0.02), RED, M(s * 0.108, 0, 0))
  const X0 = -0.118, X1 = 0.118, T = 0.02
  lidBake.add(slab(0.034, 0.03, -0.03, 0.118, X0, X1, T), RED)
  lidBake.add(slab(-0.03, 0.118, -0.3, 0.1, X0, X1, T), RED)
  lidBake.add(slab(-0.3, 0.1, -0.44, 0.04, X0, X1, T), RED)
  // The lip, with a notch in its middle (his covers' cut).
  for (const s of [1, -1]) lidBake.add(slab(-0.44, 0.04, -0.462, -0.045, s > 0 ? 0.04 : X0, s > 0 ? X1 : -0.04, T), RED)
  // The ribs across the roof, and one on the nose.
  for (let i = 0; i < 5; i++) {
    const z = -0.07 - i * 0.048, y = 0.118 + ((z + 0.03) / -0.27) * -0.018
    lidBake.add(new THREE.BoxGeometry(0.2, 0.014, 0.02), RED_DARK, M(0, y - 0.004, z, 0.066))
  }
  // The hinge's knuckle.
  lidBake.add(new THREE.CylinderGeometry(0.034, 0.034, 0.19, 8), RED_DARK, M(0, 0, 0, 0, 0, Math.PI / 2), true)
  const lidMat = keep(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.22, metalness: 0.05, emissive: '#3a0204', emissiveIntensity: 0.6, side: THREE.DoubleSide }))
  mesh(lidBake.done(), lidMat, lid)

  // The danger trigger: a yellow blade with black stripes, hinged under the head's front.
  const trigger = new THREE.Group()
  trigger.position.set(TRIGGER_AT[0], TRIGGER_AT[1], TRIGGER_AT[2])
  model.add(trigger)
  const hazard = keep(hazardTexture())
  const triggerMat = keep(new THREE.MeshStandardMaterial({ map: hazard, color: '#ffffff', roughness: 0.5, metalness: 0, emissive: '#ffd21a', emissiveMap: hazard, emissiveIntensity: 0.22 }))
  const blade: Array<[number, number]> = [[-0.03, 0.04], [0.22, 0.035], [0.39, -0.09], [0.44, -0.28], [0.4, -0.5], [0.3, -0.68], [0.2, -0.65], [0.25, -0.45], [0.23, -0.27], [0.12, -0.16], [-0.03, -0.13]]
  mesh(profile(blade, 0.24, 0.016), triggerMat, trigger)

  // The hold's bar: a strip that grows along its bed, showing as much of the purple-to-yellow run as it has grown.
  const barMap = keep(barTexture())
  const barMat = keep(new THREE.MeshBasicMaterial({ map: barMap, color: '#ffffff', toneMapped: false, side: THREE.DoubleSide }))
  const fillGeo = new THREE.BufferGeometry()
  fillGeo.setAttribute('position', new THREE.Float32BufferAttribute([0, -BAR_H / 2, 0, 0, BAR_H / 2, 0, 0, BAR_H / 2, 1, 0, -BAR_H / 2, 0, 0, BAR_H / 2, 1, 0, -BAR_H / 2, 1], 3))
  fillGeo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 0, 1, 1, 1, 0, 0, 1, 1, 1, 0], 2))
  const fill = mesh(fillGeo, barMat, bar)
  fill.position.x = 0.003
  fill.visible = false
  // Its glow: the same strip, a little larger, added over it.
  const barGlowMat = keep(new THREE.MeshBasicMaterial({ map: barMap, color: '#ffffff', toneMapped: false, side: THREE.DoubleSide, transparent: true, opacity: 0.28, blending: THREE.AdditiveBlending, depthWrite: false }))
  // (Its geometry is the strip's own, kept and disposed of once.)
  const fillGlow = new THREE.Mesh(fillGeo, barGlowMat)
  bar.add(fillGlow)
  tris += 2; draws++
  fillGlow.position.x = 0.012
  fillGlow.visible = false

  // The lamps: three cyan hexagons.
  const lampGeo = keep(new THREE.CylinderGeometry(0.044, 0.044, 0.016, 6))
  lampGeo.rotateZ(Math.PI / 2)
  const lampMats = lampAt.map(() => keep(new THREE.MeshStandardMaterial({ color: '#06323a', emissive: CYAN, emissiveIntensity: 0.12, roughness: 0.3, toneMapped: false })))
  lampAt.forEach(([x, y, z], i) => {
    const o = new THREE.Mesh(lampGeo, lampMats[i])
    o.position.set(x + 0.012, y, z)
    model.add(o)
    tris += 24; draws++
  })

  /* ---------- seated for the hold ---------- */
  const root = new THREE.Group()
  const seat = new THREE.Group()
  root.add(seat)
  seat.add(model)
  model.position.set(-JOY_CENTRE[0], -JOY_CENTRE[1], -JOY_CENTRE[2])
  seat.scale.setScalar(JOY_SCALE)
  seatQuaternion(POD_REST, seat.quaternion)

  const apply = (l: JoystickLook): void => {
    lid.rotation.x = l.lid
    lever.rotation.x = l.lever
    cap.position.y = DECK_Y - l.press
    trigger.rotation.x = l.trigger
    buttonMat.emissiveIntensity = l.button * 2.4
    rimMat.emissiveIntensity = 0.1 + l.button * 1.5
    haloRed.opacity = l.button * 0.55
    haloB.visible = l.button > 0.01
    warnMat.emissiveIntensity = l.warn * 3.2
    haloAmber.opacity = l.warn * 0.7
    haloW.visible = l.warn > 0.01
    const on = l.fill > 0.004
    fill.visible = fillGlow.visible = on
    if (on) {
      const len = l.fill * BAR_LEN
      fill.scale.z = len
      fillGlow.scale.z = len
      fillGlow.scale.y = 1.7
      barMap.repeat.x = l.fill
    }
    lampMats[0].emissiveIntensity = 0.12 + l.lamp0 * 2.6
    lampMats[1].emissiveIntensity = 0.12 + l.lamp1 * 2.6
    lampMats[2].emissiveIntensity = 0.12 + l.lamp2 * 2.6
  }

  apply(newLook())
  return {
    root, model, apply,
    stats: { triangles: Math.round(tris), draws },
    dispose: () => { for (const d of disposables) d.dispose() },
  }
}

/**
 * The seat's turn: the stick's own axes to the wrist's angle as seen by the camera, whatever turn the hold has at
 * rest (`rest`, the hold's pitch, yaw and roll, radians, XYZ). The hold's lift then tips it from there.
 */
export function seatQuaternion(rest: { pitch: number; yaw: number; roll: number }, out: THREE.Quaternion): THREE.Quaternion {
  const D = Math.PI / 180
  // As seen: facing away (the trigger toward the reticle), then turned toward the middle, tipped back, leaned out.
  const seen = new THREE.Quaternion().setFromEuler(new THREE.Euler(JOY_WRIST.pitch * D, Math.PI + JOY_WRIST.yaw * D, -JOY_WRIST.roll * D, 'ZXY'))
  const hold = new THREE.Quaternion().setFromEuler(new THREE.Euler(rest.pitch, rest.yaw, rest.roll, 'XYZ'))
  return out.copy(hold).invert().multiply(seen)
}

/** A point of the stick, in its own axes, where it is in the hold's units (as `root` seats it). */
export function seatPoint(p: readonly [number, number, number]): [number, number, number] {
  const v = new THREE.Vector3(p[0] - JOY_CENTRE[0], p[1] - JOY_CENTRE[1], p[2] - JOY_CENTRE[2]).multiplyScalar(JOY_SCALE).applyQuaternion(seatQuaternion(POD_REST, new THREE.Quaternion()))
  return [v.x, v.y, v.z]
}
