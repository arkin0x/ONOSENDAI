/**
 * body.ts - UNDERTOW built for the game, in a chunk of its own (data.ts loadUndertow fetches it once it is wanted). The
 * approved model (model.ts) in real shiny black with its Auroric lights, lit by a studio of its own drawn into a cube
 * (no renderer needed: three turns it into the light it reflects), and its moving parts, driven by `live`.
 *
 * | Built | What |
 * |---|---|
 * | `group` | the craft in its own space: nose -Z, up +Y, the track surface y = 0, a unit a gibson at scale 1 |
 * | `eye` | where the pilot's eye is in it |
 * | `live(s)` | the airbrake flaps and their struts (from the seat, an amber bar on each pod's knife edge), the speed lamps, the dash, the engines' light, the violet light under the hull and its falling rings, the tail light, the lip's sparks: moved and relit, never built again |
 * | `glass` | its see-through parts |
 */

import { CanvasTexture, Color, CubeTexture, Mesh, SRGBColorSpace, type Group, type Material, type MeshBasicMaterial, type MeshStandardMaterial, type Object3D, type Texture } from 'three'
import { ACCENT, FLAP_DEG, LAMP, VIOLET, dashArt, undertow, undertowMats } from './model'
import { UNDERTOW_EYE } from './look'

/** The game's light against the study's (as the Cyber Hornet's: hornet/body.ts): reflections and glows taken down. */
export const GAME_ENV = 0.4
export const GAME_GLOW = 0.5
/** The speed lamps' own share: they are read from the seat, so they stay bright. */
const LAMP_GLOW = 0.75

/** What the craft shows this frame. Every number is checked: a NaN never reaches a color or a matrix. */
export interface UndertowShow {
  brakeL: number
  brakeR: number
  /** -1 light to 1 squeezed. */
  squeeze: number
  /** ACCEL's spool, 0 to 1. */
  accel: number
  speed: number
  top: number
  lip: number
  lipSide: number
  /** Seconds, any clock that runs. */
  clock: number
}

export interface UndertowBody {
  group: Group
  /** The craft itself inside `group` (the study's body): moved up and down by the float. */
  hull: Object3D
  eye: readonly [number, number, number]
  live(s: UndertowShow): void
  glass: Mesh[]
  materials: Material[]
  dispose(): void
}

interface Built {
  group: Group; body: Group; flaps: Object3D[]; struts: Mesh[]; tells: Array<Mesh | null>; lamps: MeshBasicMaterial[]
  dash: { canvas: HTMLCanvasElement; tex: CanvasTexture } | null
  plumes: Group | null; under: Mesh | null; rings: Mesh[]; sparks: Mesh[]
  sole: MeshBasicMaterial; core: MeshBasicMaterial; tail: MeshBasicMaterial; engine: MeshBasicMaterial[]
}

let studio: CubeTexture | null = null
/** A studio to mirror, as a cube: dark all round, an overhead softbox nose to tail, a long strip down each side at the craft's height and a rim light behind. Drawn once. */
export function studioCube(): CubeTexture {
  if (studio) return studio
  const S = 128
  const face = (draw: (x: CanvasRenderingContext2D) => void): HTMLCanvasElement => {
    const c = document.createElement('canvas')
    c.width = c.height = S
    const x = c.getContext('2d')!
    x.fillStyle = '#060608'
    x.fillRect(0, 0, S, S)
    draw(x)
    return c
  }
  const glow = (x: CanvasRenderingContext2D, a: number, b: number, w: number, h: number, v: number): void => {
    const c = Math.round(255 * Math.min(1, v))
    x.fillStyle = `rgb(${c},${c},${Math.min(255, c + 8)})`
    x.fillRect(a * S, b * S, w * S, h * S)
  }
  // +X, -X, +Y, -Y, +Z, -Z, as three wants them.
  const side = (x: CanvasRenderingContext2D): void => { glow(x, 0, 0.42, 1, 0.07, 1); glow(x, 0, 0.3, 1, 0.025, 0.7); glow(x, 0.2, 0, 0.6, 0.1, 0.55) }
  const faces = [
    face(side),
    face(side),
    face((x) => { glow(x, 0.32, 0.05, 0.36, 0.9, 1); glow(x, 0.08, 0.05, 0.08, 0.9, 0.62); glow(x, 0.84, 0.05, 0.08, 0.9, 0.62) }),
    face((x) => { x.fillStyle = '#0c0d0f'; x.fillRect(0, 0, S, S) }),
    face((x) => { glow(x, 0.2, 0.35, 0.6, 0.12, 0.95); glow(x, 0, 0.4, 1, 0.04, 0.6) }),
    face((x) => { glow(x, 0.3, 0.3, 0.4, 0.2, 0.5); glow(x, 0, 0.4, 1, 0.04, 0.6) }),
  ]
  studio = new CubeTexture(faces)
  studio.colorSpace = SRGBColorSpace
  studio.needsUpdate = true
  return studio
}

const meshesOf = (o: Object3D): Mesh[] => {
  const out: Mesh[] = []
  o.traverse((c) => { if ((c as Mesh).isMesh) out.push(c as Mesh) })
  return out
}
const num = (v: number, or = 0): number => (Number.isFinite(v) ? v : or)
const unit = (v: number): number => Math.min(1, Math.max(0, num(v)))
const D = Math.PI / 180

/** Build the craft. `lite`: the light craft (other people's, a reflection): nothing moves. `seat`: from the seat, the canopy's glass off and the dash in. */
export function buildUndertowBody(opts: { lite?: boolean; seat?: boolean } = {}): UndertowBody {
  const col = { main: ACCENT }
  const mats = undertowMats(studioCube(), col, !!opts.lite)
  const built = (undertow as unknown as (m: unknown, c: unknown, o: unknown) => Built)(mats, col, { lite: !!opts.lite, cockpit: !!opts.seat })
  const group = built.group
  const glass = meshesOf(group).filter((m) => m.name === 'glass' || m.name === 'slot')
  // Toned for the game's light, once a material. The lights this file drives are set by `live`, from their own colors.
  const driven = new Set<Material>([...built.lamps, built.sole, built.core, built.tail, ...built.engine])
  const materials = new Set<Material>()
  for (const m of meshesOf(group)) for (const x of Array.isArray(m.material) ? m.material : [m.material]) {
    if (materials.has(x)) continue
    materials.add(x)
    const lit = x as MeshStandardMaterial
    if (lit.isMeshStandardMaterial) { lit.envMapIntensity *= GAME_ENV; lit.emissiveIntensity *= GAME_GLOW }
    else if ((x as MeshBasicMaterial).isMeshBasicMaterial && !driven.has(x) && !(x as MeshBasicMaterial).map && !x.transparent) (x as MeshBasicMaterial).color.multiplyScalar(GAME_GLOW)
  }
  // ---- the driven lights' own colors
  const violet = new Color(VIOLET)
  const lampC = { on: new Color(LAMP.on[0] as string).multiplyScalar((LAMP.on[1] as number) * LAMP_GLOW), off: new Color(LAMP.off[0] as string).multiplyScalar((LAMP.off[1] as number) * LAMP_GLOW), max: new Color(LAMP.max[0] as string).multiplyScalar((LAMP.max[1] as number) * LAMP_GLOW) }
  const engineC = built.engine.map((m) => m.color.clone().multiplyScalar(GAME_GLOW))
  const plumeM = built.plumes ? (built.plumes.children as Mesh[]).map((c) => c.material as MeshBasicMaterial) : []
  const plumeO = plumeM.map((m) => m.opacity)
  const underM = built.under ? (built.under.material as MeshBasicMaterial) : null
  const ringM = built.rings.map((r) => r.material as MeshBasicMaterial)
  let dashKey = '', dashAt = -1
  const live = (s: UndertowShow): void => {
    const t = num(s.clock), sq = Math.min(1, Math.max(-1, num(s.squeeze))), accel = unit(s.accel)
    const speed = Math.max(0, num(s.speed)), top = num(s.top, 256) > 0 ? num(s.top, 256) : 256
    const brake = [unit(s.brakeL), unit(s.brakeR)]
    // the airbrake flaps stand up off the pods on their hinges; each strut follows its flap
    for (let k = 0; k < 2; k++) built.flaps[k].rotation.x = -(FLAP_DEG[0] + (FLAP_DEG[1] - FLAP_DEG[0]) * brake[k]) * D
    for (const st of built.struts) {
      const a = -built.flaps[st.userData.side as number].rotation.x
      const dy = 1.585 + Math.sin(a) - 1.57, dz = 2.3 + Math.cos(a) - 3.55
      st.scale.y = Math.max(0.05, Math.hypot(dy, dz))
      st.rotation.x = Math.atan2(dz, dy)
    }
    // from the seat: each pod's bar lights amber with its airbrake
    built.tells.forEach((tl, k) => {
      if (!tl) return
      tl.visible = brake[k] > 0.02
      ;(tl.material as MeshBasicMaterial).color.copy(lampC.on).multiplyScalar(0.25 + 1.1 * brake[k])
    })
    // speed as light on the craft: eight marks, one for every eighth of the top speed, white-hot and pulsing at the top
    const max = speed >= top - 0.5
    for (let i = 0; i < 8; i++) {
      const c = built.lamps[i].color
      if (max) c.copy(lampC.max).multiplyScalar(0.82 + 0.18 * Math.sin(t * 9))
      else c.copy(speed >= ((i + 1) * top) / 8 ? lampC.on : lampC.off)
    }
    // the dash's picture, drawn again when a number on it changes (never more than twelve times a second)
    if (built.dash) {
      const shown = Math.round((speed / top) * 256)
      const key = `${shown} ${Math.round(brake[0] * 10)} ${Math.round(brake[1] * 10)}`
      if (key !== dashKey && Math.abs(t - dashAt) > 0.08) {
        dashKey = key; dashAt = t
        dashArt(built.dash.canvas, ACCENT, shown, brake)
        built.dash.tex.needsUpdate = true
      }
    }
    // the engines: brighter and longer with the spool, a little with the speed
    const share = Math.min(1, speed / top)
    const fire = 0.45 + 0.55 * accel
    built.engine.forEach((m, i) => m.color.copy(engineC[i]).multiplyScalar(0.5 + 0.5 * accel + 0.25 * share))
    if (built.plumes) {
      built.plumes.scale.z = 0.9 + 3.4 * accel + 1.6 * share
      plumeM.forEach((m, i) => { m.opacity = Math.min(1, plumeO[i] * fire * (1 + 0.5 * share)) })
    }
    // the antigrav light in the hollow: brighter squeezed, dimmer light, breathing a little
    const field = Math.min(1.5, Math.max(0.15, 0.62 + 0.5 * sq + 0.05 * Math.sin(t * 2.2)))
    if (underM) underM.color.copy(violet).multiplyScalar(0.8 * field)
    built.sole.color.copy(violet).multiplyScalar(1.1 * field)
    built.core.color.copy(violet).multiplyScalar(0.55 + 0.25 * field + 0.08 * Math.sin(t * 3.1))
    // the field's rings fall from the pads' soles to the track, fading as they go; faster squeezed
    built.rings.forEach((r, k) => {
      const p = (((t * (0.8 + 0.5 * Math.max(0, sq)) + k / 3) % 1) + 1) % 1
      r.position.y = 0.46 - 0.44 * p
      ringM[k].color.copy(violet).multiplyScalar(0.7 * field * (1 - p) * Math.min(1, p * 6))
    })
    // the tail light: brighter with an airbrake out
    built.tail.color.setScalar(0.62 + 0.5 * Math.max(brake[0], brake[1]))
    // the lip's sparks, at that side's rear pad
    const lip = unit(s.lip)
    built.sparks.forEach((sp, k) => {
      const on = lip > 0.05 && (k === 0 ? s.lipSide < 0 : s.lipSide > 0)
      sp.visible = on
      if (!on) return
      const j = Math.sin(t * 91.7 + k) * 0.5 + 0.5, j2 = Math.sin(t * 57.3 + k * 2) * 0.5 + 0.5
      sp.scale.set(1, (0.5 + lip) * (0.6 + 0.8 * j), (0.5 + lip) * (0.6 + 0.8 * j2))
      sp.rotation.x = (j - 0.5) * 0.5
    })
  }
  live({ brakeL: 0, brakeR: 0, squeeze: 0, accel: 0, speed: 0, top: 256, lip: 0, lipSide: 0, clock: 0 })
  return {
    group,
    hull: built.body,
    eye: UNDERTOW_EYE,
    live,
    glass,
    get materials() { return [...materials] },
    dispose() {
      const textures = new Set<Texture>()
      group.traverse((c) => {
        const m = c as Mesh
        if (!m.isMesh) return
        m.geometry.dispose()
        for (const x of Array.isArray(m.material) ? m.material : [m.material]) {
          // The livery's pictures are kept for the next build (model.ts undertowLivery), as the studio is.
          for (const v of Object.values(x)) if (v && (v as Texture).isTexture && v !== studio && !(v as Texture).userData?.kept) textures.add(v as Texture)
          x.dispose()
        }
      })
      for (const t of textures) t.dispose()
    },
  }
}
