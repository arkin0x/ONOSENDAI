/**
 * body.ts - TRIARCH built for the game, in a chunk of its own with its packed model (data.ts loadTriarch fetches it once
 * it is wanted). The approved design (ships/cruiser-design-2027-01-02/round-3, triarchData.ts) as the designer drew it:
 * golden chrome that mirrors a chrome room (the study's studio, drawn into a cube once), its sculpted skins flowing
 * into each other and its creases kept, each polished facet leaning a little outward so a flat plate still reads as a
 * mirror (the study's `crown`).
 *
 * | Built | What | Draws |
 * |---|---|---|
 * | chrome | every polished metal: golden chrome, white gold, deep gold, shadow and gun bronze, one material, its colours in the corners | 1 |
 * | matte | seams, graphite, leather, ceramic | 1 |
 * | glass | the canopy's smoked amber, the emitters' crystal | 1 |
 * | steady | navigation lights, the two cores' violet, warm running lights | 1 |
 * | accent | the sapphire lines and vents: brighter with the throttle | 1 |
 * | exhaust | the four throats: brighter with the throttle, white hot on the overboost | 1 |
 * | plumes | the overboost's violet plumes, one instanced cone pair an exhaust, only while it burns | 1 |
 * | barrels | the chain gun's six barrels, on their own so they turn | 1 |
 * | name | TRIARCH and CR-128 on both flanks (outside only) | 1 |
 *
 * Three builds: `outside` the whole ship; `seat` the bridge and the bow as the pilot sees them; `lite` the hull, pods,
 * pylons and engines alone, for a gravity well's reflection.
 */

import {
  AdditiveBlending, BufferGeometry, CanvasTexture, Color, CubeTexture, DoubleSide, Float32BufferAttribute, FrontSide, Group, InstancedMesh, Matrix4,
  Mesh, MeshBasicMaterial, MeshStandardMaterial, SRGBColorSpace, type Material, type Object3D,
} from 'three'
import { NO_BLOOM_BLEND } from '../../../scene/shardFaces'
import * as D from './triarchData'
import { TRIARCH_EXHAUSTS, TRIARCH_GUN } from './look'

export type TriarchView = 'outside' | 'seat' | 'lite'

/** What its lights answer, every frame. */
export interface TriarchLit {
  /** Someone aboard. */
  on: boolean
  /** The throttle asked, 0 to 1 of full throttle (128). */
  power: number
  /** The overboost, 0 to 1. */
  burn: number
  /** The chain gun's barrels' angle, radians. */
  gun: number
  /** The PRISM firing, 0 to 1: its crystals flare. */
  prism: number
}

export interface TriarchBody {
  group: Group
  materials: Material[]
  update(lit: TriarchLit, now: number, still: boolean): void
  stats: { draws: number; triangles: number }
  dispose(): void
}

/**
 * The game's light against the study's (as hornet/body.ts found): its bloom lifts a hot light far more than the
 * study's lens did, so the glows are taken down; the chrome is tagged out of the bloom (alpha 0, scene/worldBloom.tsx),
 * so it stays gold under a highlight instead of blowing out to white.
 */
export const GAME_ENV = 1.15
export const GAME_GLOW = 0.42
/** How far each polished facet's normal leans outward from the ship's middle: sculpted skins and flat plates (the study's). */
const CROWN_SOFT = 0.06, CROWN = 0.2

// ---- the chrome room ------------------------------------------------------------------------------------------------

const smooth = (a: number, b: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }
const mix = (a: number, b: number, t: number): number => a + (b - a) * t
const fract = (x: number): number => x - Math.floor(x)
const KEY = (() => { const l = Math.hypot(-0.62, 0.42, -0.66); return [-0.62 / l, 0.42 / l, -0.66 / l] })()
const RIM = (() => { const l = Math.hypot(0.72, 0.3, 0.66); return [0.72 / l, 0.3 / l, 0.66 / l] })()

/**
 * The study's studio, as it lit every approved picture (gen/view.js ENV.studio): a bright horizon under a sky that
 * darkens upward, a dark warm floor, light banks standing round the room, long strips overhead, a key box ahead and a
 * cool rim behind. The light from direction (x, y, z), written into `out`.
 */
export function studioLight(x: number, y: number, z: number, out: number[]): number[] {
  let r: number, g: number, b: number
  if (y >= 0) { const t = Math.pow(y, 0.38); r = mix(1.25, 0.035, t); g = mix(1.18, 0.045, t); b = mix(1.05, 0.075, t) }
  else { const t = Math.pow(-y, 0.42); r = mix(0.42, 0.012, t); g = mix(0.33, 0.011, t); b = mix(0.24, 0.012, t) }
  const hz = 0.9 * Math.exp(-Math.pow((y - 0.015) / 0.035, 2))
  r += hz; g += 0.93 * hz; b += 0.82 * hz
  const az = (Math.atan2(z, x) * 16) / Math.PI
  const bank = smooth(0.1, 0.34, Math.abs(fract(az) - 0.5))
  const k = mix(1, mix(0.5, 1.2, bank), smooth(0.7, 0.15, Math.abs(y)))
  r *= k; g *= k; b *= k
  if (y > 0.03) {
    const u = x / y, w = z / y
    const e = smooth(9, 5, Math.abs(w)) * smooth(0.03, 0.2, y)
    const grid = 0.5 * smooth(0.25, 0.45, Math.abs(fract(u * 1.6) - 0.5)) * smooth(0.3, 0.45, Math.abs(fract(w * 0.45) - 0.5))
    const strips = 1.7 * Math.exp(-Math.pow((u + 0.1) / 0.26, 2)) + 1.3 * Math.exp(-Math.pow((u + 1.9) / 0.2, 2)) + 1.3 * Math.exp(-Math.pow((u - 2.0) / 0.2, 2)) + 0.8 * Math.exp(-Math.pow((u + 4.2) / 0.28, 2)) + 0.8 * Math.exp(-Math.pow((u - 4.4) / 0.28, 2))
    const s = e * (grid + strips)
    r += s; g += 0.97 * s; b += 0.92 * s
  }
  const key = 1.6 * Math.pow(Math.max(0, x * KEY[0] + y * KEY[1] + z * KEY[2]), 40)
  r += key; g += 0.95 * key; b += 0.88 * key
  const rim = 0.9 * Math.pow(Math.max(0, x * RIM[0] + y * RIM[1] + z * RIM[2]), 14)
  r += 0.5 * rim; g += 0.7 * rim; b += rim
  out[0] = r; out[1] = g; out[2] = b
  return out
}

let studio: CubeTexture | null = null
/** The chrome room as a cube, drawn once (three turns it into the light the metal mirrors). What is brighter than white is held to white. */
export function triarchStudio(): CubeTexture {
  if (studio) return studio
  const S = 96, c = [0, 0, 0]
  // +X, -X, +Y, -Y, +Z, -Z: each face's direction for (u, v) in -1..1, as a cube map has them.
  const dirs: Array<(u: number, v: number) => [number, number, number]> = [
    (u, v) => [1, -v, -u], (u, v) => [-1, -v, u], (u, v) => [u, 1, v], (u, v) => [u, -1, -v], (u, v) => [u, -v, 1], (u, v) => [-u, -v, -1],
  ]
  const enc = (v: number): number => { const x = Math.min(1, Math.max(0, v)); return Math.round(255 * (x <= 0.0031308 ? x * 12.92 : 1.055 * Math.pow(x, 1 / 2.4) - 0.055)) }
  const faces = dirs.map((dir) => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = S
    const ctx = canvas.getContext('2d')!
    const img = ctx.createImageData(S, S)
    for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
      const d = dir(((i + 0.5) / S) * 2 - 1, ((j + 0.5) / S) * 2 - 1), l = Math.hypot(d[0], d[1], d[2])
      studioLight(d[0] / l, d[1] / l, d[2] / l, c)
      const o = (j * S + i) * 4
      img.data[o] = enc(c[0]); img.data[o + 1] = enc(c[1]); img.data[o + 2] = enc(c[2]); img.data[o + 3] = 255
    }
    ctx.putImageData(img, 0, 0)
    return canvas
  })
  studio = new CubeTexture(faces)
  studio.colorSpace = SRGBColorSpace
  studio.needsUpdate = true
  return studio
}

// ---- the model, unpacked ------------------------------------------------------------------------------------------------

interface Part { mat: number; layer: string; pos: Float32Array; idx: Uint16Array }
let parts: Part[] | null = null
function bytes(b64: string): Uint8Array {
  const s = atob(b64), out = new Uint8Array(s.length)
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i)
  return out
}
/** Every group of the model, unpacked once: its corners in gibsons and three indices a triangle. */
export function triarchGroups(): readonly Part[] {
  if (parts) return parts
  parts = D.GROUPS.map((g) => {
    const v = bytes(g.v), i = bytes(g.i)
    const ints = new Int16Array(v.buffer, v.byteOffset, v.byteLength / 2)
    const pos = new Float32Array(ints.length)
    for (let k = 0; k < ints.length; k++) pos[k] = ints[k] / D.Q
    return { mat: g.m, layer: D.LAYERS[g.l], pos, idx: new Uint16Array(i.buffer, i.byteOffset, i.byteLength / 2) }
  })
  return parts
}

type Kind = 'chrome' | 'matte' | 'glass' | 'steady' | 'accent' | 'exhaust' | 'holo' | 'barrels'
const SAPPHIRE: readonly number[] = [0.349, 0.7608, 1]
const near = (a: readonly number[], b: readonly number[]): boolean => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) < 0.02

/** What a group is drawn as. */
export function kindOf(mat: number, layer: string): Kind {
  const m = D.MATS[mat]
  if (m.emit > 0) {
    if (m.opacity < 1) return 'holo'
    if (m.name.startsWith('Exhausts')) return 'exhaust'
    return near(m.c, SAPPHIRE) ? 'accent' : 'steady'
  }
  if (m.opacity < 1) return 'glass'
  if (layer === 'barrels') return 'barrels'
  return m.metal >= 0.9 ? 'chrome' : 'matte'
}

const LITE_LAYERS = new Set(['hull', 'pods', 'pylons', 'engines', 'canopy', 'radiators'])
/**
 * From the seat: the bridge and its roof, nothing else, as the approved pictures are drawn (round-3 gen/shots.mjs: only
 * 'cockpit' and 'bridge roof'): a few strong golden mullions, big clear panes, the gold upper band with its white strip.
 * The hull's own canopy bars, seen from inside, were a second lattice across the panes.
 */
const SEAT_LAYERS = new Set(['cockpit', 'bridge roof'])
const SEAT_BEHIND = -9

class Pile {
  pos: number[] = []; nor: number[] = []; col: number[] = []
  get triangles(): number { return this.pos.length / 9 }
  geometry(): BufferGeometry {
    const g = new BufferGeometry()
    g.setAttribute('position', new Float32BufferAttribute(this.pos, 3))
    g.setAttribute('normal', new Float32BufferAttribute(this.nor, 3))
    g.setAttribute('color', new Float32BufferAttribute(this.col, 3))
    return g
  }
}

const lin = new Color()
/** One group's triangles into `pile`: flat, or (a sculpted skin) flowing across the facets that meet within the crease. */
function pour(pile: Pile, p: Part, view: TriarchView, glow: number): void {
  const m = D.MATS[p.mat], n = p.idx.length / 3
  const fn = new Float32Array(n * 3)
  for (let t = 0; t < n; t++) {
    const a = p.idx[t * 3] * 3, b = p.idx[t * 3 + 1] * 3, c = p.idx[t * 3 + 2] * 3
    const ux = p.pos[b] - p.pos[a], uy = p.pos[b + 1] - p.pos[a + 1], uz = p.pos[b + 2] - p.pos[a + 2]
    const vx = p.pos[c] - p.pos[a], vy = p.pos[c + 1] - p.pos[a + 1], vz = p.pos[c + 2] - p.pos[a + 2]
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx
    const l = Math.hypot(nx, ny, nz) || 1
    nx /= l; ny /= l; nz /= l
    fn[t * 3] = nx; fn[t * 3 + 1] = ny; fn[t * 3 + 2] = nz
  }
  const metal = m.metal > 0.5 && !(m.emit > 0)
  const soft = (D.SMOOTH as readonly string[]).includes(p.layer) && !(m.emit > 0) && !m.decal
  let faces: number[][] | null = null
  if (soft) {
    faces = Array.from({ length: p.pos.length / 3 }, () => [])
    for (let t = 0; t < n; t++) for (let j = 0; j < 3; j++) faces[p.idx[t * 3 + j]].push(t)
  }
  const cos = Math.cos((D.CREASE * Math.PI) / 180)
  const [mn, mx] = D.BOX
  const cx = (mn[0] + mx[0]) / 2, cy = (mn[1] + mx[1]) / 2, cz = (mn[2] + mx[2]) / 2, ex = (mx[0] - mn[0]) / 2, ey = (mx[1] - mn[1]) / 2, ez = (mx[2] - mn[2]) / 2
  const crown = metal ? (soft ? CROWN_SOFT : CROWN) : 0
  lin.setRGB(m.c[0], m.c[1], m.c[2], SRGBColorSpace)
  const k = m.emit > 0 ? m.emit * glow : 1
  const r = lin.r * k, g = lin.g * k, b = lin.b * k
  for (let t = 0; t < n; t++) {
    if (view === 'seat') {
      // Nothing behind the bridge is in the pilot's sight.
      const z = (p.pos[p.idx[t * 3] * 3 + 2] + p.pos[p.idx[t * 3 + 1] * 3 + 2] + p.pos[p.idx[t * 3 + 2] * 3 + 2]) / 3
      if (z > SEAT_BEHIND) continue
    }
    const fx = fn[t * 3], fy = fn[t * 3 + 1], fz = fn[t * 3 + 2]
    for (let j = 0; j < 3; j++) {
      const v = p.idx[t * 3 + j], o = v * 3
      let nx = fx, ny = fy, nz = fz
      if (faces) {
        nx = 0; ny = 0; nz = 0
        for (const f of faces[v]) { const gx = fn[f * 3], gy = fn[f * 3 + 1], gz = fn[f * 3 + 2]; if (gx * fx + gy * fy + gz * fz > cos) { nx += gx; ny += gy; nz += gz } }
      }
      if (crown > 0) { nx += ((p.pos[o] - cx) / ex) * crown; ny += ((p.pos[o + 1] - cy) / ey) * crown; nz += ((p.pos[o + 2] - cz) / ez) * 1.6 * crown }
      const l = Math.hypot(nx, ny, nz) || 1
      pile.pos.push(p.pos[o], p.pos[o + 1], p.pos[o + 2])
      pile.nor.push(nx / l, ny / l, nz / l)
      pile.col.push(r, g, b)
    }
  }
}

/** A lit material that writes the bloom's tag (alpha 0): it is drawn at its own colour and never blown out (scene/worldBloom.tsx). */
function tagged(m: MeshStandardMaterial): MeshStandardMaterial {
  m.onBeforeCompile = (shader) => { shader.fragmentShader = shader.fragmentShader.replace('#include <dithering_fragment>', '#include <dithering_fragment>\n\tgl_FragColor.a = 0.0;') }
  m.customProgramCacheKey = () => 'triarch-tagged'
  // Told to whoever draws it with no bloom after (the ship bay's picture: scripts/ship-icon.entry.ts), where the tag would be a hole.
  m.userData.bloomTag = true
  return m
}

/** The overboost's plumes: a violet cone with a hot heart for each exhaust, one instanced draw, its length the burn's. */
function buildPlumes(): { mesh: InstancedMesh; set(burn: number, now: number, still: boolean): void; dispose(): void } {
  const pos: number[] = [], col: number[] = []
  const cone = (r: number, len: number, c: readonly number[], a: number): void => {
    const N = 8
    for (let i = 0; i < N; i++) {
      const a0 = (i / N) * Math.PI * 2 + Math.PI / N, a1 = ((i + 1) / N) * Math.PI * 2 + Math.PI / N
      pos.push(Math.cos(a0) * r, Math.sin(a0) * r, 0, Math.cos(a1) * r, Math.sin(a1) * r, 0, 0, 0, len)
      col.push(c[0] * a, c[1] * a, c[2] * a, c[0] * a, c[1] * a, c[2] * a, 0, 0, 0)
    }
  }
  lin.setRGB(0.8118, 0.5843, 1, SRGBColorSpace)
  cone(1, 1, [lin.r, lin.g, lin.b], 0.55)
  cone(0.55, 0.6, [0.9, 0.8, 1], 0.9)
  const g = new BufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute(pos, 3))
  g.setAttribute('color', new Float32BufferAttribute(col, 3))
  const mat = new MeshBasicMaterial({ vertexColors: true, transparent: true, blending: AdditiveBlending, depthWrite: false, side: DoubleSide, toneMapped: false })
  const mesh = new InstancedMesh(g, mat, TRIARCH_EXHAUSTS.length)
  mesh.frustumCulled = false
  mesh.visible = false
  const m = new Matrix4()
  let shown = -1
  return {
    mesh,
    set(burn, now, still) {
      const b = Math.min(1, Math.max(0, burn))
      mesh.visible = b > 0.01
      if (!mesh.visible) { shown = -1; return }
      // A slow breath down its length, never a flicker; held still for less motion.
      const breathe = still ? 1 : 0.94 + 0.06 * Math.sin(now * 0.011)
      const k = Math.round(b * breathe * 500) / 500
      if (k === shown) return
      shown = k
      TRIARCH_EXHAUSTS.forEach((e, i) => { m.makeScale(e.r, e.r, e.plume * k).setPosition(e.at[0], e.at[1], e.at[2] + 0.04); mesh.setMatrixAt(i, m) })
      mesh.instanceMatrix.needsUpdate = true
    },
    dispose() { g.dispose(); mat.dispose() },
  }
}

/** TRIARCH and its registry on both flanks: the design's plates, one small picture. */
function buildName(): { mesh: Mesh; dispose(): void } | null {
  if (typeof document === 'undefined') return null
  const W = 1024, rowH = [176, 72]
  const canvas = document.createElement('canvas')
  canvas.width = W; canvas.height = 256
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.fillStyle = '#20160a'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
  const rows: Record<string, { u0: number; u1: number; v0: number; v1: number }> = {}
  let y = 0
  const seen: string[] = []
  for (const L of D.LABELS) {
    if (seen.includes(L.text)) continue
    const i = seen.length, h = rowH[Math.min(i, rowH.length - 1)], w = Math.min(W, Math.round((h * L.w) / L.h))
    seen.push(L.text)
    ctx.font = `${L.weight} ${Math.round(h * 0.78)}px 'Monaspace Argon', 'DejaVu Sans', system-ui, sans-serif`
    try { (ctx as unknown as { letterSpacing: string }).letterSpacing = `${Math.round((L.spacing * w) / 1024)}px` } catch { /* drawn close */ }
    ctx.fillText(L.text, w / 2, y + h / 2 + h * 0.04, w * 0.96)
    rows[L.text] = { u0: 0, u1: w / W, v0: 1 - (y + h) / 256, v1: 1 - y / 256 }
    y += h + 4
  }
  const pos: number[] = [], uv: number[] = []
  for (const L of D.LABELS) {
    const r = rows[L.text], q = L.quad
    const corner = [[q[0], r.u0, r.v0], [q[1], r.u1, r.v0], [q[2], r.u1, r.v1], [q[3], r.u0, r.v1]] as const
    for (const i of [0, 1, 2, 0, 2, 3]) { pos.push(corner[i][0][0], corner[i][0][1], corner[i][0][2]); uv.push(corner[i][1], corner[i][2]) }
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute(pos, 3))
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2))
  const tex = new CanvasTexture(canvas)
  tex.colorSpace = SRGBColorSpace; tex.anisotropy = 4
  const mat = new MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, side: DoubleSide, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, ...NO_BLOOM_BLEND })
  const mesh = new Mesh(g, mat)
  return { mesh, dispose() { g.dispose(); tex.dispose(); mat.dispose() } }
}

/** Build TRIARCH for a view, in ship space (the long axis through the origin). */
export function buildTriarchBody(view: TriarchView): TriarchBody {
  const lite = view === 'lite', seat = view === 'seat'
  const piles: Record<Kind, Pile> = { chrome: new Pile(), matte: new Pile(), glass: new Pile(), steady: new Pile(), accent: new Pile(), exhaust: new Pile(), holo: new Pile(), barrels: new Pile() }
  for (const p of triarchGroups()) {
    if (lite && !LITE_LAYERS.has(p.layer)) continue
    if (seat && !SEAT_LAYERS.has(p.layer)) continue
    // Outside, the bridge is behind the canopy's smoked glass, which is all but dark from there (its 8,000 triangles
    // were a quarter of the ship, drawn for nothing anyone saw): the room, its roof, its keys and holograms are the seat's.
    const kind = kindOf(p.mat, p.layer)
    if (!seat && (p.layer === 'cockpit' || p.layer === 'bridge roof')) continue
    if (seat && kind === 'glass') continue
    if (!seat && kind === 'holo') continue
    // The light ship: one mesh in the chrome, its lights left out but the throats.
    pour(lite && kind !== 'exhaust' && kind !== 'glass' ? piles.chrome : piles[kind], p, view, GAME_GLOW)
  }
  const group = new Group()
  const env = triarchStudio()
  const materials: Material[] = [], free: Array<() => void> = []
  let draws = 0, triangles = 0
  const add = (pile: Pile, mat: Material, into: Object3D = group, shared = false): Mesh | null => {
    if (pile.triangles === 0) { if (!shared) mat.dispose(); return null }
    const geo = pile.geometry()
    const mesh = new Mesh(geo, mat)
    mesh.name = 'triarch'
    into.add(mesh); materials.push(mat); draws++; triangles += pile.triangles
    free.push(() => { geo.dispose(); mat.dispose() })
    return mesh
  }
  // From the seat the bridge's own room is round you: its frames the hull's own golden chrome, reflections and all, and
  // its graphite deep (the approved pictures' roof band is near black under its white strip).
  const chrome = tagged(new MeshStandardMaterial({ vertexColors: true, metalness: 1, roughness: 0.07, envMap: env, envMapIntensity: GAME_ENV, side: FrontSide }))
  const matte = tagged(new MeshStandardMaterial({ vertexColors: true, metalness: 0.3, roughness: 0.58, envMap: env, envMapIntensity: GAME_ENV * (seat ? 0.55 : 0.8), side: FrontSide }))
  add(piles.chrome, chrome)
  add(piles.matte, matte)
  // The barrels about their own line, so they turn (lib/ships/seatWeapon.ts turnGun).
  const spin = new Group()
  spin.position.set(TRIARCH_GUN[0], TRIARCH_GUN[1], 0)
  group.add(spin)
  const barrels = add(piles.barrels, chrome, spin, true)
  if (barrels) { barrels.position.set(-TRIARCH_GUN[0], -TRIARCH_GUN[1], 0); materials.pop() }
  const glass = add(piles.glass, new MeshStandardMaterial({ vertexColors: true, metalness: 1, roughness: 0.04, envMap: env, envMapIntensity: GAME_ENV, transparent: true, opacity: 0.95, depthWrite: false, side: FrontSide, ...NO_BLOOM_BLEND }))
  if (glass) glass.renderOrder = 2
  // The bridge's own lights are crisp from the seat, as the approved pictures draw them: lit, never a haze over the console.
  const light = (): MeshBasicMaterial => new MeshBasicMaterial({ vertexColors: true, toneMapped: false, side: DoubleSide, ...(seat ? { transparent: true, ...NO_BLOOM_BLEND } : {}) })
  add(piles.steady, light())
  const accentMat = light(), exhaustMat = light()
  add(piles.accent, accentMat)
  add(piles.exhaust, exhaustMat)
  // The bridge's holograms: see-through panes in their own colour, never adding up to white over a bright scene, never blooming.
  const holo = add(piles.holo, new MeshBasicMaterial({ vertexColors: true, toneMapped: false, transparent: true, opacity: 0.42, depthWrite: false, side: DoubleSide, ...NO_BLOOM_BLEND }))
  if (holo) holo.renderOrder = 3
  const plumes = seat ? null : buildPlumes()
  if (plumes) { plumes.mesh.renderOrder = 4; group.add(plumes.mesh); materials.push(plumes.mesh.material as Material); draws++; triangles += 32 * TRIARCH_EXHAUSTS.length; free.push(plumes.dispose) }
  const name = view === 'outside' ? buildName() : null
  if (name) { name.mesh.renderOrder = 1; group.add(name.mesh); materials.push(name.mesh.material as Material); draws++; triangles += 8; free.push(name.dispose) }
  let power = -1, burn = -1
  return {
    group, materials,
    stats: { draws, triangles },
    update(lit, now, still) {
      const p = lit.on ? Math.min(1, Math.max(0, lit.power)) : 0, b = Math.min(1, Math.max(0, lit.burn))
      if (p !== power || b !== burn) {
        power = p; burn = b
        // The sapphire lines: lit at rest, full at full throttle. The throats: banked at rest, white hot on the overboost.
        accentMat.color.setScalar((lit.on ? 0.5 : 0.3) + 0.5 * p)
        exhaustMat.color.setScalar((lit.on ? 0.14 : 0.06) + 0.62 * p + 0.5 * b)
      }
      plumes?.set(b, now, still)
      if (!still) spin.rotation.z = lit.gun
    },
    dispose() { for (const f of free) f() },
  }
}

let toy: { positions: Float32Array; colors: Float32Array; index: number[] } | null = null
/**
 * The ship as an object (its prize toy and its cards' pictures): the light ship's triangles in render axes, the nose
 * toward -Z, about a unit long, each in its own colour a little darkened, as a toy's flat light shows it. Made once.
 */
export function triarchToy(): { positions: Float32Array; colors: Float32Array; index: number[] } {
  if (toy) return toy
  const pos: number[] = [], col: number[] = []
  const k = 1 / 42
  for (const p of triarchGroups()) {
    if (!LITE_LAYERS.has(p.layer)) continue
    const m = D.MATS[p.mat]
    lin.setRGB(m.c[0], m.c[1], m.c[2], SRGBColorSpace)
    const e = m.emit > 0 ? 1 : 0.62
    for (let i = 0; i < p.idx.length; i++) {
      const o = p.idx[i] * 3
      pos.push(p.pos[o] * k, p.pos[o + 1] * k, p.pos[o + 2] * k)
      col.push(lin.r * e, lin.g * e, lin.b * e)
    }
  }
  toy = { positions: new Float32Array(pos), colors: new Float32Array(col), index: Array.from({ length: pos.length / 3 }, (_, i) => i) }
  return toy
}
