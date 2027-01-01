/**
 * body.ts - APSIS built for the game, in a chunk of its own (data.ts loadApsis fetches it once it is wanted). The
 * approved model (model.ts) in real shiny black with its Gibsonite magenta edges, lit by the class's studio cube
 * (undertow/body.ts studioCube), and its moving parts, driven by `live`.
 *
 * | Built | What |
 * |---|---|
 * | `group` | the craft in its own space: nose -Z, up +Y, the track surface y = 0, a unit a gibson at scale 1 |
 * | `eye` | where the pilot's eye is in it |
 * | `live(s)` | the airbrake panels and their struts (from the seat, a bar on each horn), the speed as one smooth fill along the neck's edges (and up each fin's trailing edge) with the prow's crescent burning brighter, the bead running round the orbit ring (faster with the speed, leaning to the outside of a turn), the dash, the violet light in the hollow, the ripples pressed into the track (field.ts), the class's violet field and the turn's waves (undertow/field.ts), the hull's float and slide, the tail light (THE PASS), the lip's sparks: moved and relit, never built again |
 * | `glass` | its see-through parts |
 */

import { Color, Group, type CanvasTexture, type Material, type Mesh, type MeshBasicMaterial, type MeshStandardMaterial, type Object3D, type ShaderMaterial, type Texture } from 'three'
import type { HoverBody, HoverShow } from '../hover/craft'
import { studioCube } from '../undertow/body'
import { buildField, speedMaterial, type FieldPad, type UndertowField } from '../undertow/field'
import { ACCENT, CORE_Z, FLAP_DEG, LAMP, LIFT, LIP, LOW, ORBIT, VIOLET, apsis, dashArt, hoverMats } from './model'
import { buildRipples, type ApsisField } from './field'
import { APSIS_EYE } from './look'
import { APSIS_TUNE } from './tune'
import { hoverExtra } from '../hover/technique'

/** The game's light against the study's (as UNDERTOW's: undertow/body.ts): reflections and glows taken down. */
const GAME_ENV = 0.4
const GAME_GLOW = 0.5
/** The speed light's own share: it is read from the seat, so it stays bright. */
const LAMP_GLOW = 0.8

const FLOAT_REST = APSIS_TUNE.float.height
/** The belly's lip, the horns' tips and the hollow's top over the track at rest. */
const LIP_GAP = LIP + LIFT
const HORN_GAP = LOW + LIFT + 0.08
const HANG = LIP + 0.5 + LIFT
/** How far the hull may be moved off its rest by the float or the slide, at scale 1; its lowest edge is never drawn under the surface. */
const FLOAT_MOST = 3
const SLIDE_MOST = 1.5
const FLOOR = -(LOW + LIFT - 0.05)
/** The class's field under the hull (undertow/field.ts: x, z, half width, half length): under each haunch; from the seat, under each horn. */
const HAUNCH_PADS: FieldPad[] = [[2.4, 3.3, 0.4, 2.4], [-2.4, 3.3, 0.4, 2.4]]
const HORN_PADS: FieldPad[] = [[1.32, -7.75, 0.2, 0.7], [-1.32, -7.75, 0.2, 0.7]]
const HORNS = [[1.32, -7.7], [-1.32, -7.7]] as const

interface Built {
  group: Group; body: Group; flaps: Array<Object3D | null>; struts: Array<Mesh | null>; tells: Array<Mesh | null>
  dash: { canvas: HTMLCanvasElement; tex: CanvasTexture } | null
  orbit: Group | null; bead: Mesh | null; sparks: Mesh[]
  speed: Material | null; prow: MeshBasicMaterial; under: MeshStandardMaterial | null; lane: MeshBasicMaterial | null; tail: MeshStandardMaterial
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
export function buildBody(opts: { lite?: boolean; seat?: boolean } = {}): HoverBody {
  const lite = !!opts.lite, seat = !!opts.seat
  const studio = studioCube()
  const mats = (hoverMats as unknown as (env: unknown, col: unknown, lite: boolean) => unknown)(studio, { main: ACCENT }, lite)
  const lampOf = (k: readonly (string | number)[]): Color => new Color(k[0] as string).multiplyScalar((k[1] as number) * LAMP_GLOW)
  // The light craft keeps the plain dim edge (model.ts): no shader of its own.
  const speedM: ShaderMaterial | null = lite ? null : speedMaterial(lampOf(LAMP.off), lampOf(LAMP.on), lampOf(LAMP.max))
  const built = (apsis as unknown as (m: unknown, c: unknown, o: unknown) => Built)(mats, { main: ACCENT }, { lite, cockpit: seat, speed: speedM ?? undefined })
  const group = built.group
  // What lies on the track under the hull, in the track's space (never on the light craft): the class's field and
  // the turn's waves, and the ripples. From the seat: the horns' field and the waves, which are what is ahead.
  const track = new Group()
  track.name = 'track'
  const aura: UndertowField | null = lite ? null : buildField(seat ? HORN_PADS : HAUNCH_PADS, VIOLET)
  const ripples: ApsisField | null = lite || seat ? null : buildRipples(CORE_Z, HANG, VIOLET, HORNS)
  if (aura) track.add(aura.group)
  if (ripples) track.add(ripples.group)
  if (aura) group.add(track)
  const hullRest = built.body.position.y
  const glass = meshesOf(group).filter((m) => m.name === 'glass')
  // Toned for the game's light, once a material. The lights this file drives are set by `live`, from their own colors.
  const beadM = built.bead ? (built.bead.material as MeshBasicMaterial) : null
  const driven = new Set<Material>([built.prow, built.tail])
  for (const x of [built.speed, built.under, built.lane, beadM]) if (x) driven.add(x)
  const materials = new Set<Material>()
  for (const m of meshesOf(group)) for (const x of Array.isArray(m.material) ? m.material : [m.material]) {
    if (materials.has(x)) continue
    materials.add(x)
    const lit = x as MeshStandardMaterial
    if (lit.isMeshStandardMaterial) { lit.envMapIntensity *= GAME_ENV; if (!driven.has(x)) lit.emissiveIntensity *= GAME_GLOW }
    else if ((x as MeshBasicMaterial).isMeshBasicMaterial && !driven.has(x) && !(x as MeshBasicMaterial).map && !x.transparent) (x as MeshBasicMaterial).color.multiplyScalar(GAME_GLOW)
  }
  // ---- the driven lights' own colors
  const violet = new Color(VIOLET), accent = new Color(ACCENT), hot = new Color('#ffe9ff')
  const ab = FLAP_DEG as number[]
  let dashKey = '', dashAt = -1, airK = 0, was = NaN, run = 0
  const live = (s: HoverShow): void => {
    const t = num(s.clock), sq = Math.min(1, Math.max(-1, num(s.squeeze))), accel = unit(s.accel)
    const speed = Math.max(0, num(s.speed)), top = num(s.top, 256) > 0 ? num(s.top, 256) : 256
    const share = Math.min(1, speed / top)
    const brake = [unit(s.brakeL), unit(s.brakeR)]
    const turn = Math.min(1, Math.max(-1, num(s.turn ?? 0)))
    const dt = Number.isFinite(was) ? Math.min(0.1, Math.max(0, t - was)) : 0
    was = t
    // the airbrake panels stand up off the haunches on their hinges; each strut follows its panel
    for (let k = 0; k < 2; k++) {
      const flap = built.flaps[k], st = built.struts[k]
      if (!flap) continue
      const a = (ab[0] + (ab[1] - ab[0]) * brake[k]) * D
      flap.rotation.x = -a
      if (st) {
        const reach = st.userData.reach as number, foot = st.userData.foot as number[]
        const dy = reach * Math.sin(a) - foot[0], dz = reach * Math.cos(a) - foot[1]
        st.scale.y = Math.max(0.05, Math.hypot(dy, dz))
        st.rotation.x = Math.atan2(dz, dy)
      }
    }
    // from the seat: each horn's bar lights with its airbrake
    built.tells.forEach((tl, k) => {
      if (!tl) return
      tl.visible = brake[k] > 0.02
      ;(tl.material as MeshBasicMaterial).color.copy(hot).multiplyScalar(0.25 + 1.2 * brake[k])
    })
    // speed as light on the craft: one smooth fill along the neck, white-hot and gently pulsing at the top; the prow's crescent burns with it
    const pulse = 0.82 + 0.18 * Math.sin(t * 9)
    if (speedM) {
      speedM.uniforms.uFill.value = share
      speedM.uniforms.uPulse.value = pulse
    }
    built.prow.color.copy(accent).multiplyScalar(lite ? 1.2 : 0.55 + 1.9 * share * share).lerp(hot, share > 0.975 ? 0.6 * pulse : 0)
    // the bead runs round the orbit ring, faster with the speed; it leans to the outside of a turn, and its ring's plane with it
    if (built.orbit && built.bead && beadM) {
      run = (run + dt * (0.5 + 12 * share)) % (2 * Math.PI)
      const a = run - 0.9 * turn
      built.bead.position.set(ORBIT.r * Math.sin(a), 0, ORBIT.r * Math.cos(a))
      built.bead.rotation.y = a
      built.orbit.rotation.z = 0.07 * turn
      beadM.color.copy(hot).multiplyScalar(0.8 + 1.1 * share + 0.4 * Math.abs(turn))
    }
    // the dash's picture (the core and the airbrakes; the speed's number is the HUD's), drawn again when an airbrake on it changes (never more than twelve times a second)
    if (built.dash) {
      const height = hoverExtra.height
      const key = `${Math.round(brake[0] * 10)} ${Math.round(brake[1] * 10)} ${Math.round(height * 20)}`
      if (key !== dashKey && Math.abs(t - dashAt) > 0.08) {
        dashKey = key; dashAt = t
        ;(dashArt as unknown as (c: HTMLCanvasElement, b: number[], h: number) => void)(built.dash.canvas, brake, height)
        built.dash.tex.needsUpdate = true
      }
    }
    // the antigrav light in the hollow: brighter squeezed, dimmer light, breathing a little
    // a landing's hit (undertow/state.ts impact, landedAt): the hollow flashes and the hull squats, gone in a fifth of a second
    const since = num(s.rideClock ?? NaN, NaN) - num(s.landedAt ?? NaN, NaN)
    const hit = Number.isFinite(since) && since >= 0 && since < 0.6 ? unit(s.impact ?? 0) * Math.exp(-since / 0.12) : 0
    const field = Math.min(2.2, Math.max(0.15, 0.62 + 0.5 * sq + 0.05 * Math.sin(t * 2.2) + 0.9 * hit))
    if (built.under) built.under.emissiveIntensity = 0.12 + 0.34 * field
    if (built.lane) built.lane.color.copy(violet).multiplyScalar(0.25 + 0.75 * field)
    // the hull over the track: up and down by the float, sideways by the slide. From the seat the eye rides the hull, so the track's space moves the other way.
    const lift = Math.min(FLOAT_MOST, Math.max(-FLOAT_MOST, num(s.float ?? FLOAT_REST, FLOAT_REST) - FLOAT_REST))
    const drawn = Math.max(FLOOR, lift)
    const slide = Math.min(SLIDE_MOST, Math.max(-SLIDE_MOST, num(s.slide ?? 0)))
    if (!lite && !seat) built.body.position.set(slide, hullRest + drawn - 0.3 * hit, 0)
    if (aura) {
      if (seat) track.position.y = -drawn
      else track.position.x = slide
      // the field lets go of the track in the air, and takes hold again, over a fifth of a second
      airK += ((s.air ? 1 : 0) - airK) * (1 - Math.exp(-dt / 0.2))
      const rest = seat ? HORN_GAP : LIP_GAP
      aura.set({ gap: rest + lift, rest, squeeze: sq, turn, air: airK, clock: t })
      ripples?.set({ gap: LIP_GAP + drawn, rest: LIP_GAP, squeeze: sq, share, accel, air: airK, clock: t })
    }
    // the tail light: brighter with an airbrake out
    built.tail.emissiveIntensity = 1.5 + 1.5 * Math.max(brake[0], brake[1])
    // the lip's sparks, at that side's haunch
    // a wall's scrape (undertow/state.ts scrape, scrapeSide) reads as the lip's, whichever is harder
    const lipOnly = unit(s.lip), scrape = unit(s.scrape ?? 0)
    const lip = Math.max(lipOnly, scrape), lipSide = scrape > lipOnly ? num(s.scrapeSide ?? 0) || 1 : s.lipSide
    built.sparks.forEach((sp, k) => {
      // Bottomed out (FLOAT HEIGHT too low in a dip, hover/technique.ts): both sides at once (lipSide 0).
      const on = lip > 0.05 && (lipSide === 0 || (k === 0 ? lipSide < 0 : lipSide > 0))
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
    eye: APSIS_EYE,
    live,
    glass,
    get materials() { return [...materials] },
    dispose() {
      aura?.dispose()
      ripples?.dispose()
      const textures = new Set<Texture>()
      group.traverse((c) => {
        const m = c as Mesh
        if (!m.isMesh) return
        m.geometry.dispose()
        for (const x of Array.isArray(m.material) ? m.material : [m.material]) {
          // The livery's and the tail's pictures are kept for the next build (model.ts), as the studio is.
          for (const v of Object.values(x)) if (v && (v as Texture).isTexture && v !== studio && !(v as Texture).userData?.kept) textures.add(v as Texture)
          x.dispose()
        }
      })
      for (const t of textures) t.dispose()
    },
  }
}
