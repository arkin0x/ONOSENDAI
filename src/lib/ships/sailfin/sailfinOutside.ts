/**
 * sailfinOutside.ts - the Sailfin seen from outside (lib/ships/outside.ts; scene/ships/ShipOutside.tsx turns it), as
 * skiff/skiffOutside.ts is for the Skiff: the ship in black metal, its canopy's smoked glass, its blade, its lights that
 * answer the flight (sailfin/lights.ts) and its fire. About the pilot's eye, the nose toward -Z.
 *
 * The blade is a mesh of its own, so it leans a little into a slide and a turn. `lite` is the same ship for other
 * people's and for weak phones: one mesh of a few hundred triangles in the simple metal, and its fire.
 */

import { AddEquation, ConstantAlphaFactor, CustomBlending, Group, Mesh, NoBlending, OneFactor, OneMinusConstantAlphaFactor, ZeroFactor, type BufferGeometry, type Material, type Object3D, type WebGLRenderer } from 'three'
import { shipFlight } from '../flight'
import { shipPieces } from '../cut'
import { SAILFIN } from '../shipDef'
import { type FireState } from '../skiff/fire'
import { noteTrouble, plainMetal, shaderTrouble, skiffCheck, skiffState } from '../skiff/check'
import { skiffQuality, skiffStruggles, type SkiffQuality } from '../skiff/quality'
import type { SoundProbe } from '../skiff/sound'
import { buildSailfinFire } from './fire'
import { buildSailfinLights, type SailfinLightState, type SailfinLights } from './lights'
import { sailfinGlass, sailfinMetal } from './metal'
import { SAILFIN_EYE, SAILFIN_FIN_ROOT, sailfinParts } from './model'

/** What the ship is doing, as its fire, its blade and its lights read it. `lean`: -1 sliding or turning left, 1 right. */
export type SailfinFlight = FireState & SailfinLightState & { lean?: number }

export interface SailfinOutsideOptions {
  quality?: SkiffQuality
  /** The light ship: few triangles, the simple metal, one draw and its fire. */
  lite?: boolean
  /** What this ship is doing, asked every frame it is drawn. Left out: the ship you fly. */
  flight?: () => SailfinFlight
  /** The fastest throttle step, for the ship you fly: the fire is at its cruising length there. */
  cruise?: number
  /** For a picture that goes straight to the screen (the hotbar's). */
  direct?: boolean
  /** For the checks only (skiff/sound.ts). */
  probe?: SoundProbe
}

export interface SailfinOutside { object: Object3D; fade: (opacity: number) => void; dispose: () => void; stats: { draws: number; triangles: number } }

/** The light ship's hull, one for every one of them drawn: kept, never disposed. */
let liteSolid: BufferGeometry | null = null

/** How far the blade leans at most, radians. */
export const SAILFIN_FIN_LEAN = 0.14

function lessMotion(): boolean {
  try { return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches } catch { return false }
}

/** Build one Sailfin, seen from outside. */
export function buildSailfinOutside(opts: SailfinOutsideOptions = {}): SailfinOutside {
  const lite = !!opts.lite
  let simple = lite || (opts.quality ?? skiffQuality()) === 'simple'
  const view = lite ? 'lite' : 'outside'
  const parts = shipPieces(SAILFIN.id, view, () => sailfinParts(view))
  const object = new Group(), ship = new Group()
  ship.position.set(-SAILFIN_EYE[0], -SAILFIN_EYE[1], -SAILFIN_EYE[2])
  object.add(ship)
  const undo: Array<() => void> = []
  let draws = 0, triangles = 0

  let metal = sailfinMetal({ simple, direct: opts.direct, probe: opts.probe })
  const solidGeo = lite ? (liteSolid ??= parts.solid.geometry()) : parts.solid.geometry()
  const solid: Mesh = new Mesh(solidGeo, metal.material)
  solid.renderOrder = 10; ship.add(solid); draws++; triangles += parts.solid.triangles
  undo.push(() => { if (!lite) solidGeo.dispose(); metal.dispose() })

  // The blade, hung on the line it leans about. Its corners stay in the ship's own axes, so the core lights it rightly.
  const hinge = new Group()
  hinge.position.set(...SAILFIN_FIN_ROOT); ship.add(hinge)
  const hung = (m: Mesh): Mesh => { m.position.set(-SAILFIN_FIN_ROOT[0], -SAILFIN_FIN_ROOT[1], -SAILFIN_FIN_ROOT[2]); m.renderOrder = 10; hinge.add(m); return m }
  let finMesh: Mesh | null = null
  if (parts.fin.triangles > 0) {
    const finGeo = parts.fin.geometry()
    finMesh = hung(new Mesh(finGeo, metal.material)); draws++; triangles += parts.fin.triangles
    undo.push(() => finGeo.dispose())
  }

  let glassMesh: Mesh | null = null, glassMetal: ReturnType<typeof sailfinGlass> | null = null
  if (parts.glass.triangles > 0) {
    glassMetal = sailfinGlass({ simple, direct: opts.direct, probe: opts.probe })
    const glassGeo = parts.glass.geometry()
    glassMesh = new Mesh(glassGeo, glassMetal.material)
    glassMesh.renderOrder = 12; ship.add(glassMesh); draws++; triangles += parts.glass.triangles
    undo.push(() => { glassGeo.dispose(); glassMetal?.dispose() })
  }

  // The lights that answer the flight: the hull's, and the blade's own riding on it.
  const lights: SailfinLights[] = []
  for (const [kit, onBlade] of [[parts.lights, false], [parts.finLights, true]] as const) {
    if (kit.triangles === 0) continue
    const l = buildSailfinLights(kit, { direct: opts.direct, probe: opts.probe })
    if (onBlade) hung(l.mesh); else { l.mesh.renderOrder = 10; ship.add(l.mesh) }
    lights.push(l); draws++; triangles += l.triangles
    undo.push(() => l.dispose())
  }

  const fire = buildSailfinFire(lite, opts.probe)
  fire.mesh.renderOrder = 13; ship.add(fire.mesh); draws++; triangles += fire.triangles
  undo.push(() => fire.dispose())

  const mine: SailfinFlight = { on: false, power: 0, burn: 0, lean: 0 }
  const own = (): SailfinFlight => {
    const cruise = opts.cruise && opts.cruise > 0 ? opts.cruise : shipFlight.top * 0.6
    mine.on = shipFlight.seated
    mine.power = mine.throttle = cruise > 0 ? Math.min(1, Math.max(0, shipFlight.asked) / cruise) : 0
    mine.speed = shipFlight.top > 0 ? Math.min(1, Math.max(0, shipFlight.speed) / shipFlight.top) : 0
    mine.burn = shipFlight.burn
    mine.strafe = shipFlight.strafe
    mine.lean = Math.max(-1, Math.min(1, shipFlight.strafe * 0.7 - shipFlight.yawRate * 0.3))
    return mine
  }
  const flight = opts.flight ?? own
  let last = 0, still = lessMotion(), asked = 0, lean = 0, frames = 0
  // The safety net (skiff/check.ts), as the Skiff's: a shader this chip would not build is replaced, the full metal by
  // the simple one, the simple one by flat dark metal; the lights or the fire are left out. The first frames only.
  const plain: Material[] = []
  undo.push(() => { for (const m of plain) m.dispose() })
  const wear = (m: Material): void => { solid.material = m; if (finMesh) finMesh.material = m }
  const toSimple = (): void => {
    simple = true
    const old = metal
    metal = sailfinMetal({ simple: true, direct: opts.direct }); wear(metal.material); old.dispose()
    if (glassMesh && glassMetal) { const was = glassMetal; glassMetal = sailfinGlass({ simple: true, direct: opts.direct }); glassMesh.material = glassMetal.material; was.dispose() }
  }
  const net = (renderer: WebGLRenderer): void => {
    const where = lite ? 'light sailfin' : 'sailfin outside'
    if (solid.material === metal.material) {
      const bad = shaderTrouble(renderer, metal.material)
      if (bad) {
        noteTrouble(`${where} ${simple ? 'simple' : 'full'} metal`, bad)
        if (!simple) toSimple(); else { const m = plainMetal(); plain.push(m); wear(m) }
      }
    }
    if (glassMesh && glassMetal && glassMesh.material === glassMetal.material) {
      const bad = shaderTrouble(renderer, glassMetal.material)
      if (bad) { noteTrouble(`${where} glass`, bad); const m = plainMetal(true); plain.push(m); glassMesh.material = m }
    }
    for (const l of lights) if (l.mesh.visible) { const bad = shaderTrouble(renderer, l.mesh.material as Material); if (bad) { noteTrouble(`${where} lights`, bad); l.mesh.visible = false } }
    if (fire.mesh.visible) { const bad = shaderTrouble(renderer, fire.mesh.material as Material); if (bad) { noteTrouble(`${where} fire`, bad); fire.mesh.visible = false } }
    if (!lite) skiffState.outside = solid.material === metal.material ? (simple ? 'simple' : 'full') : 'plain'
  }
  fire.mesh.onBeforeRender = (renderer: WebGLRenderer) => {
    if (frames < 240) { frames++; net(renderer) }
    if (!lite && !opts.direct) skiffCheck(renderer)
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now()
    const dt = last ? Math.min(0.1, (now - last) / 1000) : 0
    // Drawn more than once a frame (a mirror, a second view): everything moves on once.
    if (last && dt <= 0) return
    last = now
    if (now - asked > 2000) { asked = now; still = lessMotion() }
    // A device that cannot keep up is given the simple metal, once (skiff/quality.ts).
    if (!simple && !opts.quality && !opts.direct && skiffStruggles(dt, 'full')) {
      if (solid.material === metal.material) toSimple(); else simple = true
      skiffState.outside = solid.material === metal.material ? 'simple' : 'plain'
    }
    const f = flight()
    fire.update(f, dt, still)
    for (const l of lights) l.update(f, dt, still)
    metal.uniforms.uLit.value = f.on ? 1 : 0.6
    // The blade leans away from a slide and into a turn, a little, and comes back by itself.
    const want = still ? 0 : -Math.max(-1, Math.min(1, f.lean ?? 0)) * SAILFIN_FIN_LEAN
    lean += (want - lean) * (1 - Math.exp(-(dt || 1) * 5))
    hinge.rotation.z = lean
  }
  // Coming and going, as the Skiff's: the hull laid over what is behind it by a share the blend holds (the pixel's own
  // alpha is the bloom's tag and is left alone), the fire's light by the same share. Whole, it is drawn as ever.
  let shown = 1
  const fade = (opacity: number): void => {
    const o = Math.min(1, Math.max(0, opacity))
    if (o === shown) return
    const whole = o >= 0.999, was = shown >= 0.999
    shown = o
    const hullish = [solid.material as Material, ...lights.map((l) => l.mesh.material as Material)]
    const f = fire.mesh.material as Material
    if (whole !== was) {
      for (const m of hullish) {
        m.transparent = !whole; m.depthWrite = true
        m.blending = whole ? NoBlending : CustomBlending
        m.blendEquation = AddEquation; m.blendSrc = ConstantAlphaFactor; m.blendDst = OneMinusConstantAlphaFactor; m.blendSrcAlpha = ZeroFactor; m.blendDstAlpha = OneFactor
        m.needsUpdate = true
      }
      f.blendSrc = whole ? OneFactor : ConstantAlphaFactor; f.blendSrcAlpha = whole ? OneFactor : ConstantAlphaFactor
    }
    for (const m of hullish) m.blendAlpha = o
    f.blendAlpha = o
    if (glassMesh) glassMesh.visible = o > 0.5
  }
  return { object, fade, dispose: () => { for (const u of undo) u() }, stats: { draws, triangles } }
}
