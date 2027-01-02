/**
 * body.ts - UNDERTOW built for the game, in a chunk of its own (data.ts loadUndertow fetches it once it is wanted). The
 * approved model (model.ts) in real shiny black with its Auroric lights, lit by a studio of its own drawn into a cube
 * (no renderer needed: three turns it into the light it reflects), and its moving parts, driven by `live`.
 *
 * | Built | What |
 * |---|---|
 * | `group` | the craft in its own space: nose -Z, up +Y, the track surface y = 0, a unit a gibson at scale 1 |
 * | `eye` | where the pilot's eye is in it |
 * | `live(s)` | the airbrake flaps and their struts (from the seat, an amber bar on each pod's knife edge), the speed as one smooth fill along the hood's two lamps (dark glass unlit), the dash, the engines' light, the violet light under the hull, the antigrav field from the pads down to the track with its pools and the turn's waves (field.ts), the hull's float and slide, the tail light, a landing's hit (sparks.ts: a spray of sparks from under the pads; the field squashed flat and a hard flash in its pools, field.ts; a flash in the hollow) and a wall's scrape (a stream of sparks off that side's outer edge, the lip's skim a small one): moved and relit, never built again |
 * | `glass` | its see-through parts |
 * | `cab` | from the seat only: the cab from within (model.ts cab: its glass, hoops, rails and headrest), a part of its own so the seat can lift it with the eye; its color line brightens with ACCEL and the front hoop's lamps light amber with the airbrakes |
 */

import { CanvasTexture, Color, CubeTexture, Mesh, SRGBColorSpace, type Group, type Material, type MeshBasicMaterial, type MeshStandardMaterial, type Object3D, type ShaderMaterial, type Texture } from 'three'
import { ACCENT, FLAP_DEG, LAMP, LIFT, PADS, VIOLET, dashArt, undertow, undertowMats } from './model'
import { buildField, speedMaterial, type FieldPad, type UndertowField } from './field'
import { buildSparks, type UndertowSparks } from './sparks'
import { UNDERTOW_EYE } from './look'
import { UNDERTOW_TUNE } from './tune'

/** The game's light against the study's (as the Cyber Hornet's: hornet/body.ts): reflections and glows taken down. */
export const GAME_ENV = 0.4
export const GAME_GLOW = 0.5
/** The speed light's own share: it is read from the seat, so it stays bright. */
const LAMP_GLOW = 0.75
/** The cab's color line from the seat: dim at rest, this at full ACCEL (it is close to the eye). */
const CAB_LINE = 0.26
/** The cab on an upright screen: taller by the screen's tall view over a wide screen's (`wide` its tangent), to this power, never more than `most`. */
export const CAB_TALL = { wide: 0.5206, power: 1.3, most: 3.2 } as const
/** How tall the cab is drawn for a screen of this vertical half angle's tangent: 1 on a wide screen. */
export function cabTall(tanHalfFov: number): number {
  const r = Number.isFinite(tanHalfFov) ? tanHalfFov / CAB_TALL.wide : 1
  return r > 1 ? Math.min(CAB_TALL.most, Math.pow(r, CAB_TALL.power)) : 1
}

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
  /** The hull's float over the track, gibsons at scale 1 (state.ts undertowLive.float). Left out: at rest (tune.ts float.height). */
  float?: number
  /** The turn, -1 hard left to 1 hard right: the waves stream out on the outside of it. Left out: none. */
  turn?: number
  /** The hull's sideways slide, gibsons at scale 1, positive right. Left out: none. */
  slide?: number
  /** In the air: the field lets go of the track. */
  air?: boolean
  /** How hard the last landing hit, 0 to 1 (state.ts undertowLive.impact). Left out: none. */
  impact?: number
  /** The ride's clock at that landing, and the ride's clock now, seconds (undertowLive.landedAt, .clock): a landing is a change of `landedAt` (or of `impact`), still fresh by `rideClock`. The hit itself plays on `clock`, so it plays while the ride is held. */
  landedAt?: number
  rideClock?: number
  /** Scraping a wall now, 0 to 1, and its side, -1 left, 1 right (undertowLive.scrape, .scrapeSide). Left out: none. */
  scrape?: number
  scrapeSide?: number
}

/** A landing's hit as it is drawn: how long a landing stays fresh (ride seconds), how fast its flash and the field's squash fade (seconds), and how much of the lip's skim is a scrape. */
export const HIT = { freshS: 0.5, flashS: 0.13, squashS: 0.28, lipShare: 0.4 } as const

/** The float at rest, and the pads' soles under the hull's own origin: the soles' gap over the track is the float less this. */
const FLOAT_REST = UNDERTOW_TUNE.float.height
const SOLE_GAP = 0.5 + LIFT
/** How far the hull may be moved off its rest by the float or the slide, at scale 1: a wild number never throws it off the eye. */
const FLOAT_MOST = 3
const SLIDE_MOST = 1.5
/** The pads as the field sees them (model.ts PADS: x, z, width, length): the nose pair first. From the seat only that pair is ahead of you. */
const FIELD_PADS: FieldPad[] = (PADS as number[][]).map(([x, z, w, l]) => [x, z, w * 0.3, l * 0.42] as const)

export interface UndertowBody {
  group: Group
  /** The craft itself inside `group` (the study's body): moved up and down by the float. */
  hull: Object3D
  eye: readonly [number, number, number]
  live(s: UndertowShow): void
  glass: Mesh[]
  /** From the seat only: the cab from within, a part of its own (the seat lifts it with the eye on a tall screen). */
  cab: Object3D | null
  /**
   * From the seat: the cab set round the eye for a screen (`tanHalfFov` its vertical half angle's tangent, `drop` what the
   * craft is lowered under the eye, model units): lifted by the drop, and drawn taller on an upright screen by that
   * screen's own tall view, so the front hoop stays in the view's top corners as thin lines.
   */
  fitCab(tanHalfFov: number, drop: number): void
  /** From the seat: how far the head is turned up or aside, 0 (forward: no glass ahead of the eye) to 1. */
  lookCab(turned: number): void
  materials: Material[]
  dispose(): void
}

interface Built {
  group: Group; body: Group; flaps: Object3D[]; struts: Mesh[]; tells: Array<Mesh | null>; speed: Material
  dash: { canvas: HTMLCanvasElement; tex: CanvasTexture } | null
  cab: { group: Group; line: MeshBasicMaterial; lamps: MeshBasicMaterial[]; glass: ShaderMaterial; eyeY: number } | null
  plumes: Group | null; under: Mesh | null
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
  const lampOf = (k: readonly (string | number)[]): Color => new Color(k[0] as string).multiplyScalar((k[1] as number) * LAMP_GLOW)
  // The light craft keeps the plain dim amber (model.ts): no shader of its own.
  const speedM = opts.lite ? null : speedMaterial(lampOf(LAMP.off), lampOf(LAMP.on), lampOf(LAMP.max))
  const built = (undertow as unknown as (m: unknown, c: unknown, o: unknown) => Built)(mats, col, { lite: !!opts.lite, cockpit: !!opts.seat, speed: speedM ?? undefined, eye: [UNDERTOW_EYE[0], UNDERTOW_EYE[1] - LIFT - UNDERTOW_TUNE.seat.down, UNDERTOW_EYE[2] + UNDERTOW_TUNE.seat.back] })
  const group = built.group
  // The antigrav field, in the track's space beside the hull (never on the light craft). From the seat: the nose pads' and the waves.
  const aura: UndertowField | null = opts.lite ? null : buildField(opts.seat ? FIELD_PADS.filter((p) => p[1] < 0) : FIELD_PADS, VIOLET, { seat: !!opts.seat })
  if (aura) group.add(aura.group)
  // The sparks, in the track's space with the field (never on the light craft).
  const sparks: UndertowSparks | null = opts.lite ? null : buildSparks(FIELD_PADS, { seat: !!opts.seat })
  if (sparks) group.add(sparks.mesh)
  const hullRest = built.body.position.y
  const glass = meshesOf(group).filter((m) => m.name === 'glass' || m.name === 'slot')
  // Toned for the game's light, once a material. The lights this file drives are set by `live`, from their own colors.
  const driven = new Set<Material>([built.speed, built.sole, built.core, built.tail, ...built.engine, ...(built.cab ? [built.cab.line, ...built.cab.lamps] : [])])
  const materials = new Set<Material>()
  for (const m of meshesOf(group)) for (const x of Array.isArray(m.material) ? m.material : [m.material]) {
    if (materials.has(x)) continue
    materials.add(x)
    const lit = x as MeshStandardMaterial
    if (lit.isMeshStandardMaterial) { lit.envMapIntensity *= GAME_ENV; lit.emissiveIntensity *= GAME_GLOW }
    else if ((x as MeshBasicMaterial).isMeshBasicMaterial && !driven.has(x) && !(x as MeshBasicMaterial).map && !x.transparent) (x as MeshBasicMaterial).color.multiplyScalar(GAME_GLOW)
  }
  // ---- the driven lights' own colors
  const violet = new Color(VIOLET), accentC = new Color(ACCENT)
  const lampC = { on: lampOf(LAMP.on) }
  const engineC = built.engine.map((m) => m.color.clone().multiplyScalar(GAME_GLOW))
  const plumeM = built.plumes ? (built.plumes.children as Mesh[]).map((c) => c.material as MeshBasicMaterial) : []
  const plumeO = plumeM.map((m) => m.opacity)
  const underM = built.under ? (built.under.material as MeshBasicMaterial) : null
  let dashKey = '', dashAt = -1, airK = 0, was = NaN
  let seenLanded = NaN, seenImpact = NaN, seeded = false, flashK = 0, squashK = 0
  const hot = new Color(1.7, 0.95, 0.45), heat = new Color()
  const live = (s: UndertowShow): void => {
    const t = num(s.clock), sq = Math.min(1, Math.max(-1, num(s.squeeze))), accel = unit(s.accel)
    const speed = Math.max(0, num(s.speed)), top = num(s.top, 256) > 0 ? num(s.top, 256) : 256
    const brake = [unit(s.brakeL), unit(s.brakeR)]
    const share = Math.min(1, speed / top)
    const dt = Number.isFinite(was) ? Math.min(0.1, Math.max(0, t - was)) : 0
    was = t
    // a landing: a new `landedAt` (or a new `impact`), still fresh on the ride's clock. The first frame only notes what it finds, unless that is fresh.
    const landed = s.landedAt ?? NaN, impact = unit(s.impact ?? 0), ride = s.rideClock ?? NaN
    if (s.landedAt !== undefined && !(Object.is(landed, seenLanded) && impact === seenImpact)) {
      const since = Number.isFinite(ride) && Number.isFinite(landed) ? ride - landed : Number.isFinite(landed) ? 0 : Infinity
      const grew = Object.is(landed, seenLanded) ? impact > seenImpact : true
      if (grew && impact > 0 && since >= -0.05 && since < HIT.freshS && (seeded || since < 0.1)) {
        flashK = Math.max(flashK, impact); squashK = Math.max(squashK, impact)
        sparks?.burst(impact, share)
      }
      seenLanded = landed; seenImpact = impact; seeded = true
    }
    flashK *= Math.exp(-dt / HIT.flashS); squashK *= Math.exp(-dt / HIT.squashS)
    if (flashK < 0.004) flashK = 0
    if (squashK < 0.004) squashK = 0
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
    // from the seat: the cab's color line comes up with ACCEL, and each side of the front hoop lights amber with its airbrake
    if (built.cab) {
      built.cab.line.color.copy(accentC).multiplyScalar(CAB_LINE * (0.4 + 0.6 * accel))
      built.cab.lamps.forEach((m, k) => m.color.copy(lampC.on).multiplyScalar(0.012 + 0.85 * brake[k]))
    }
    // speed as light on the craft: one smooth fill along the hood, white-hot and gently pulsing at the top
    if (speedM) {
      speedM.uniforms.uFill.value = Math.min(1, speed / top)
      speedM.uniforms.uPulse.value = 0.82 + 0.18 * Math.sin(t * 9)
    }
    // the dash's picture (the core and the airbrakes; the speed's number is the HUD's), drawn again when an airbrake on it changes (never more than twelve times a second)
    if (built.dash) {
      const key = `${Math.round(brake[0] * 10)} ${Math.round(brake[1] * 10)}`
      if (key !== dashKey && Math.abs(t - dashAt) > 0.08) {
        dashKey = key; dashAt = t
        dashArt(built.dash.canvas, ACCENT, brake)
        built.dash.tex.needsUpdate = true
      }
    }
    // the engines: brighter and longer with the spool, a little with the speed
    const fire = 0.45 + 0.55 * accel
    built.engine.forEach((m, i) => m.color.copy(engineC[i]).multiplyScalar(0.5 + 0.5 * accel + 0.25 * share))
    if (built.plumes) {
      built.plumes.scale.z = 0.9 + 3.4 * accel + 1.6 * share
      plumeM.forEach((m, i) => { m.opacity = Math.min(1, plumeO[i] * fire * (1 + 0.5 * share)) })
    }
    // the antigrav light in the hollow: brighter squeezed, dimmer light, breathing a little
    const field = Math.min(1.5, Math.max(0.15, 0.62 + 0.5 * sq + 0.05 * Math.sin(t * 2.2)))
    // a landing's flash: the hollow and the soles go hot for a moment
    if (underM) underM.color.copy(violet).multiplyScalar(0.8 * field + 0.6 * squashK).add(heat.copy(hot).multiplyScalar(1.4 * flashK))
    built.sole.color.copy(violet).multiplyScalar(1.1 * field + 0.8 * squashK).add(heat.copy(hot).multiplyScalar(1.2 * flashK))
    built.core.color.copy(violet).multiplyScalar(0.55 + 0.25 * field + 0.08 * Math.sin(t * 3.1))
    // the hull over the track: up and down by the float, sideways by the slide. From the seat the eye rides the hull, so the track's space moves the other way.
    const lift = Math.min(FLOAT_MOST, Math.max(-FLOAT_MOST, num(s.float ?? FLOAT_REST, FLOAT_REST) - FLOAT_REST))
    const slide = Math.min(SLIDE_MOST, Math.max(-SLIDE_MOST, num(s.slide ?? 0)))
    if (!opts.lite && !opts.seat) built.body.position.set(slide, hullRest + lift, 0)
    if (aura) {
      if (opts.seat) aura.group.position.y = -lift
      else aura.group.position.x = slide
      // the field lets go of the track in the air, and takes hold again, over a fifth of a second
      airK += ((s.air ? 1 : 0) - airK) * (1 - Math.exp(-dt / 0.2))
      aura.set({ gap: FLOAT_REST + lift - SOLE_GAP, rest: FLOAT_REST - SOLE_GAP, squeeze: sq, turn: num(s.turn ?? 0), air: airK, clock: t, squash: squashK, flash: flashK })
    }
    // the tail light: brighter with an airbrake out
    built.tail.color.setScalar(0.62 + 0.5 * Math.max(brake[0], brake[1]))
    // the sparks: a wall's scrape off that side's outer edge (the lip's skim a small one), and every spark's flight, on this clock
    if (sparks) {
      if (opts.seat) sparks.mesh.position.y = -lift
      else sparks.mesh.position.x = slide
      const scrape = unit(s.scrape ?? 0), lip = unit(s.lip) * HIT.lipShare
      const side = scrape >= lip ? num(s.scrapeSide ?? 0) : num(s.lipSide)
      sparks.step(dt, share, Math.max(scrape, lip), side)
    }
  }
  live({ brakeL: 0, brakeR: 0, squeeze: 0, accel: 0, speed: 0, top: 256, lip: 0, lipSide: 0, clock: 0 })
  return {
    group,
    hull: built.body,
    eye: UNDERTOW_EYE,
    live,
    glass,
    cab: built.cab ? built.cab.group : null,
    fitCab(tanHalfFov: number, drop: number) {
      const c = built.cab
      if (!c) return
      const tall = cabTall(tanHalfFov), lift = Number.isFinite(drop) ? Math.max(0, drop) : 0
      // taller about the eye's own height, then lifted with the eye
      c.group.scale.y = tall
      c.group.position.y = c.eyeY * (1 - tall) + lift
    },
    lookCab(turned: number) { if (built.cab) built.cab.glass.uniforms.look.value = turned > 0 ? (turned < 1 ? turned : 1) : 0 },
    get materials() { return [...materials] },
    dispose() {
      aura?.dispose()
      sparks?.dispose()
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
