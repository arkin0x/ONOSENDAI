/**
 * body.ts - NOCTURNE built for the game, in a chunk of its own (data.ts loadNocturne fetches it once it is wanted). The
 * approved model (model.ts) in real shiny black and chrome with no line color, lit by the class's studio cube
 * (undertow/body.ts studioCube), and its moving parts, driven by `live`.
 *
 * | Built | What |
 * |---|---|
 * | `group` | the craft in its own space: nose -Z, up +Y, the track surface y = 0, a unit a gibson at scale 1 |
 * | `eye` | where the pilot's eye is in it |
 * | `live(s)` | the airbrake panels and their struts (from the seat, a bar on the cape's edge each side), the speed as the hood's chrome edges heating from the cab to the nose (and up each tail blade's trailing edge), the lip line round the cape brightening on the side nearest a wall, the veins under the cape pulsing with the cushion, the dash, the violet light in the hollow, the lens in the hollow (field.ts), the class's violet field and the turn's waves (undertow/field.ts), the hull's float and slide, the tail light (THE STAVE), the lip's sparks: moved and relit, never built again |
 * | `glass` | its see-through parts |
 */

import { Color, Group, type CanvasTexture, type Material, type Mesh, type MeshBasicMaterial, type MeshStandardMaterial, type Object3D, type ShaderMaterial, type Texture } from 'three'
import type { HoverBody, HoverShow } from '../hover/craft'
import { studioCube } from '../undertow/body'
import { buildField, speedMaterial, type FieldPad, type UndertowField } from '../undertow/field'
import { hoverMats } from '../apsis/model'
import { ACCENT, CORE_Z, FLAP_DEG, LAMP, LIFT, LIP, LOW, VIOLET, dashArt, nocturne } from './model'
import { buildLens, lipMaterial, type NocturneLens } from './field'
import { NOCTURNE_EYE } from './look'
import { NOCTURNE_TUNE } from './tune'

/** The game's light against the study's (as UNDERTOW's: undertow/body.ts): reflections and glows taken down. */
const GAME_ENV = 0.4
const GAME_GLOW = 0.5
/** The speed light's own share: it is read from the seat, so it stays bright. */
const LAMP_GLOW = 0.8

const FLOAT_REST = NOCTURNE_TUNE.float.height
/** The cape's lip and the nose's chisel edge over the track at rest. */
const LIP_GAP = LIP + LIFT
const NOSE_GAP = LOW + LIFT + 0.06
/** How far the hull may be moved off its rest by the float or the slide, at scale 1; its lowest edge is never drawn under the surface. */
const FLOAT_MOST = 3
const SLIDE_MOST = 1.5
const FLOOR = -(LOW + LIFT - 0.05)
/** The class's field under the hull (undertow/field.ts: x, z, half width, half length): under each side of the cape and under the nose; from the seat, the nose's. */
const CAPE_PADS: FieldPad[] = [[2.5, 3.2, 0.5, 3.0], [-2.5, 3.2, 0.5, 3.0], [0, -5.6, 0.36, 2.1]]
const NOSE_PADS: FieldPad[] = [[0, -5.6, 0.36, 2.1]]

interface Built {
  group: Group; body: Group; flaps: Array<Object3D | null>; struts: Array<Mesh | null>; tells: Array<Mesh | null>
  dash: { canvas: HTMLCanvasElement; tex: CanvasTexture } | null
  sparks: Mesh[]; edge: MeshBasicMaterial
  speed: Material | null; lip: Material | null; under: MeshStandardMaterial | null; lane: MeshBasicMaterial | null; tail: MeshStandardMaterial
}

const meshesOf = (o: Object3D): Mesh[] => {
  const out: Mesh[] = []
  o.traverse((c) => { if ((c as Mesh).isMesh) out.push(c as Mesh) })
  return out
}
const WAVE_HULL = { hw: 3.85, hl: 7.9, z: -0.9 }
const num = (v: number, or = 0): number => (Number.isFinite(v) ? v : or)
const unit = (v: number): number => Math.min(1, Math.max(0, num(v)))
const D = Math.PI / 180

/** Build the craft. `lite`: the light craft (other people's, a reflection): nothing moves. `seat`: from the seat, the cab seen from inside (apsis/model.ts seatCab) and the dash in. */
export function buildBody(opts: { lite?: boolean; seat?: boolean } = {}): HoverBody {
  const lite = !!opts.lite, seat = !!opts.seat
  const studio = studioCube()
  const mats = (hoverMats as unknown as (env: unknown, col: unknown, lite: boolean) => unknown)(studio, { main: ACCENT }, lite)
  const lampOf = (k: readonly (string | number)[]): Color => new Color(k[0] as string).multiplyScalar((k[1] as number) * LAMP_GLOW)
  // The light craft keeps plain lights (model.ts): no shader of its own.
  const speedM: ShaderMaterial | null = lite ? null : speedMaterial(lampOf(LAMP.off), lampOf(LAMP.on), lampOf(LAMP.max))
  const lipM: ShaderMaterial | null = lite ? null : lipMaterial(VIOLET)
  const built = (nocturne as unknown as (m: unknown, c: unknown, o: unknown) => Built)(mats, { main: ACCENT }, { lite, cockpit: seat, speed: speedM ?? undefined, lip: lipM ?? undefined })
  const group = built.group
  // What lies on the track under the hull, in the track's space (never on the light craft): the class's field and
  // the turn's waves, and the lens. From the seat: the nose's field, the waves, and the lens where it shows past the cape.
  const track = new Group()
  track.name = 'track'
  // The turn's waves wrap NOCTURNE's own hull (look.ts: the nose 9.2 ahead of the eye, the cape's tail points 6.2 behind,
  // 7.7 across), not UNDERTOW's.
  const aura: UndertowField | null = lite ? null : buildField(seat ? NOSE_PADS : CAPE_PADS, VIOLET, { hull: WAVE_HULL, seat })
  const lens: NocturneLens | null = lite ? null : buildLens(CORE_Z, VIOLET)
  if (aura) track.add(aura.group)
  if (lens) track.add(lens.group)
  if (aura) group.add(track)
  const hullRest = built.body.position.y
  const glass = meshesOf(group).filter((m) => m.name === 'glass')
  // Toned for the game's light, once a material. The lights this file drives are set by `live`, from their own colors.
  const driven = new Set<Material>([built.tail, built.edge])
  for (const x of [built.speed, built.lip, built.under, built.lane]) if (x) driven.add(x)
  const materials = new Set<Material>()
  for (const m of meshesOf(group)) for (const x of Array.isArray(m.material) ? m.material : [m.material]) {
    if (materials.has(x)) continue
    materials.add(x)
    const lit = x as MeshStandardMaterial
    if (lit.isMeshStandardMaterial) { lit.envMapIntensity *= GAME_ENV; if (!driven.has(x)) lit.emissiveIntensity *= GAME_GLOW }
    else if ((x as MeshBasicMaterial).isMeshBasicMaterial && !driven.has(x) && !(x as MeshBasicMaterial).map && !x.transparent) (x as MeshBasicMaterial).color.multiplyScalar(GAME_GLOW)
  }
  // ---- the driven lights' own colors
  const violet = new Color(VIOLET), hot = new Color('#f4f6ff'), edgeC = new Color('#dfe6ff')
  const ab = FLAP_DEG as number[]
  let dashKey = '', dashAt = -1, airK = 0, was = NaN, vein = 0
  const live = (s: HoverShow): void => {
    const t = num(s.clock), sq = Math.min(1, Math.max(-1, num(s.squeeze))), accel = unit(s.accel)
    const speed = Math.max(0, num(s.speed)), top = num(s.top, 256) > 0 ? num(s.top, 256) : 256
    const share = Math.min(1, speed / top)
    const brake = [unit(s.brakeL), unit(s.brakeR)]
    const turn = Math.min(1, Math.max(-1, num(s.turn ?? 0)))
    const dt = Number.isFinite(was) ? Math.min(0.1, Math.max(0, t - was)) : 0
    was = t
    // the airbrake panels stand up off the shoulders on their hinges; each strut follows its panel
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
    built.edge.color.copy(edgeC).multiplyScalar(0.25 + 1.5 * Math.max(brake[0], brake[1]))
    // from the seat: the cape's edge each side lights with its airbrake
    built.tells.forEach((tl, k) => {
      if (!tl) return
      tl.visible = brake[k] > 0.02
      ;(tl.material as MeshBasicMaterial).color.copy(hot).multiplyScalar(0.25 + 1.2 * brake[k])
    })
    // speed as light on the craft: the hood's chrome edges heating from the cab to the nose, the core's own light and gently pulsing at the top
    if (speedM) {
      speedM.uniforms.uFill.value = share
      speedM.uniforms.uPulse.value = 0.82 + 0.18 * Math.sin(t * 9)
    }
    // the lip line round the cape: each side brightens as it nears a wall (scraping a lip on that side; leaning out of a turn, the outside)
    // a wall's scrape (undertow/state.ts scrape, scrapeSide) reads as the lip's, whichever is harder
    const lipOnly = unit(s.lip), scrape = unit(s.scrape ?? 0)
    const lip = Math.max(lipOnly, scrape), lipSide = scrape > lipOnly ? num(s.scrapeSide ?? 0) : s.lipSide
    if (lipM) {
      lipM.uniforms.uL.value = Math.min(1, (lipSide < 0 ? lip : 0) + 0.45 * Math.max(0, turn))
      lipM.uniforms.uR.value = Math.min(1, (lipSide > 0 ? lip : 0) + 0.45 * Math.max(0, -turn))
      lipM.uniforms.uBase.value = 0.9 + 0.1 * Math.sin(t * 2.2)
    }
    // the dash's picture (the core and the airbrakes; the speed's number is the HUD's), drawn again when an airbrake on it changes (never more than twelve times a second)
    if (built.dash) {
      const key = `${Math.round(brake[0] * 10)} ${Math.round(brake[1] * 10)}`
      if (key !== dashKey && Math.abs(t - dashAt) > 0.08) {
        dashKey = key; dashAt = t
        ;(dashArt as unknown as (c: HTMLCanvasElement, b: number[]) => void)(built.dash.canvas, brake)
        built.dash.tex.needsUpdate = true
      }
    }
    // the antigrav light in the hollow: brighter squeezed, dimmer light, breathing a little; the veins pulse with the cushion, quicker and harder squeezed
    // a landing's hit (undertow/state.ts impact, landedAt): the hollow flashes and the hull squats, gone in a fifth of a second
    const since = num(s.rideClock ?? NaN, NaN) - num(s.landedAt ?? NaN, NaN)
    const hit = Number.isFinite(since) && since >= 0 && since < 0.6 ? unit(s.impact ?? 0) * Math.exp(-since / 0.12) : 0
    const field = Math.min(2.2, Math.max(0.15, 0.62 + 0.5 * sq + 0.05 * Math.sin(t * 2.2) + 0.9 * hit))
    vein = (vein + dt * (2.4 + 7 * Math.max(0, sq))) % (2 * Math.PI)
    if (built.under) built.under.emissiveIntensity = 0.12 + 0.34 * field
    if (built.lane) built.lane.color.copy(violet).multiplyScalar((0.3 + 0.7 * field) * (0.8 + (0.25 + 0.5 * Math.max(0, sq)) * Math.sin(vein)))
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
      const rest = seat ? NOSE_GAP : LIP_GAP
      aura.set({ gap: rest + lift, rest, squeeze: sq, turn, air: airK, clock: t })
      lens?.set({ gap: LIP_GAP + drawn, squeeze: sq, share, accel, air: airK, clock: t })
    }
    // the tail light: brighter with an airbrake out
    built.tail.emissiveIntensity = 1.5 + 1.5 * Math.max(brake[0], brake[1])
    // the lip's sparks, at that side's tail point
    built.sparks.forEach((sp, k) => {
      const on = lip > 0.05 && (k === 0 ? lipSide < 0 : lipSide > 0)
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
    eye: NOCTURNE_EYE,
    live,
    glass,
    // The seat's cab is part of the model here (model.ts seatCab), lowered with the craft (hover/cockpit.ts): none of
    // UNDERTOW's separate cab to fit to the screen or open to the look.
    cab: null,
    fitCab: () => undefined,
    lookCab: () => undefined,
    get materials() { return [...materials] },
    dispose() {
      aura?.dispose()
      lens?.dispose()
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
