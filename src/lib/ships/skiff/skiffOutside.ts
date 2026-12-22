/**
 * skiffOutside.ts - the Skiff seen from outside (lib/ships/outside.ts; scene/ships/ShipOutside.tsx turns it): the whole
 * ship in black metal, its canopy's smoked glass, the mark on its wing, and its fire, which answers the flight by
 * itself. About the pilot's eye, the nose toward -Z.
 *
 * `lite` is the same ship for when other people's are drawn: one mesh of a few thousand triangles in the simple metal,
 * and its fire, told what that ship is doing through `flight`.
 */

import { AddEquation, CanvasTexture, CustomBlending, Group, LinearFilter, Mesh, OneFactor, OneMinusSrcAlphaFactor, PlaneGeometry, ShaderMaterial, SrcAlphaFactor, ZeroFactor, type Object3D } from 'three'
import { shipFlight } from '../flight'
import { SKIFF } from '../shipDef'
import { buildFire, type FireState } from './fire'
import { skiffGlass, skiffMetal } from './metal'
import { SKIFF_EYE, skiffParts } from './model'
import { skiffQuality, skiffStruggles, type SkiffQuality } from './quality'

export interface SkiffOutsideOptions {
  quality?: SkiffQuality
  /** The light ship: few triangles, the simple metal, one draw and its fire. */
  lite?: boolean
  /** What this ship is doing, asked every frame it is drawn. Left out: the ship you fly. */
  flight?: () => FireState
  /** For a picture that goes straight to the screen (the hotbar's). */
  direct?: boolean
}

export interface SkiffOutside {
  object: Object3D
  dispose: () => void
  stats: { draws: number; triangles: number }
}

const CRUISE = Math.max(...SKIFF.steps)
const mine: FireState = { on: false, power: 0, burn: 0 }
/** The ship you fly, as its fire reads it: the throttle's step as a share of the fastest step. */
function ownFlight(): FireState {
  mine.on = shipFlight.seated
  mine.power = CRUISE > 0 ? Math.min(1, Math.max(0, shipFlight.asked) / CRUISE) : 0
  mine.burn = shipFlight.burn
  return mine
}

function lessMotion(): boolean {
  try { return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches } catch { return false }
}

const DECAL_VERT = /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`
const DECAL_FRAG = /* glsl */ `uniform sampler2D face; varying vec2 vUv; void main() { vec4 c = texture2D(face, vUv); gl_FragColor = vec4(pow(c.rgb, vec3(2.2)) * 0.5, c.a * 0.85); }`

/** The marking on the left wing: a stencilled number and a row of chevrons. */
function decal(): CanvasTexture | null {
  if (typeof document === 'undefined') return null
  try {
    const cv = document.createElement('canvas'); cv.width = 256; cv.height = 128
    const c = cv.getContext('2d')
    if (!c) return null
    c.fillStyle = '#d7dbe0'; c.font = "600 75px 'Monaspace Krypton', ui-monospace, 'SF Mono', Menlo, Consolas, monospace"; c.textBaseline = 'middle'; c.fillText('01', 10, 66)
    c.strokeStyle = '#ffb03c'; c.lineWidth = 7
    for (let i = 0; i < 4; i++) { c.beginPath(); c.moveTo(135 + i * 28, 35); c.lineTo(155 + i * 28, 64); c.lineTo(135 + i * 28, 93); c.stroke() }
    const t = new CanvasTexture(cv); t.minFilter = LinearFilter; t.generateMipmaps = false
    return t
  } catch { return null }
}

/** Build one Skiff, seen from outside. */
export function buildSkiffOutside(opts: SkiffOutsideOptions = {}): SkiffOutside {
  const lite = !!opts.lite
  let simple = lite || (opts.quality ?? skiffQuality()) === 'simple'
  const parts = skiffParts(lite ? 'lite' : 'outside')
  const object = new Group()
  const ship = new Group()
  ship.position.set(-SKIFF_EYE[0], -SKIFF_EYE[1], -SKIFF_EYE[2])
  object.add(ship)
  const undo: Array<() => void> = []
  let draws = 0, triangles = 0

  let metal = skiffMetal({ simple, direct: opts.direct })
  const solidGeo = parts.solid.geometry()
  const solid = new Mesh(solidGeo, metal.material)
  solid.renderOrder = 10; ship.add(solid); draws++; triangles += parts.solid.triangles
  undo.push(() => { solidGeo.dispose(); metal.dispose() })
  let glassMesh: Mesh | null = null, glassMetal: ReturnType<typeof skiffGlass> | null = null

  if (parts.glass.triangles > 0) {
    const glassy = skiffGlass({ simple, direct: opts.direct })
    const glassGeo = parts.glass.geometry()
    const glass = new Mesh(glassGeo, glassy.material)
    glass.renderOrder = 12; ship.add(glass); draws++; triangles += parts.glass.triangles
    glassMesh = glass; glassMetal = glassy
    undo.push(() => { glassGeo.dispose(); glassMetal?.dispose() })
  }

  const mark = lite ? null : decal()
  if (mark) {
    const geo = new PlaneGeometry(1.5, 0.75)
    const mat = new ShaderMaterial({
      vertexShader: DECAL_VERT, fragmentShader: DECAL_FRAG, uniforms: { face: { value: mark } }, transparent: true, depthWrite: false,
      blending: CustomBlending, blendEquation: AddEquation, blendSrc: SrcAlphaFactor, blendDst: OneMinusSrcAlphaFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor,
    })
    const mesh = new Mesh(geo, mat)
    mesh.position.set(-2.5, 0.024, 1.4); mesh.rotation.set(-Math.PI / 2, 0, 0.66 + Math.PI, 'YXZ'); mesh.renderOrder = 11
    const lean = new Group(); lean.rotation.z = 0.05; lean.add(mesh); ship.add(lean); draws++; triangles += 2
    undo.push(() => { geo.dispose(); mat.dispose(); mark.dispose() })
  }

  const fire = buildFire(lite)
  fire.mesh.renderOrder = 13; ship.add(fire.mesh); draws++; triangles += fire.triangles
  undo.push(() => fire.dispose())
  const flight = opts.flight ?? ownFlight
  let last = 0, still = lessMotion(), asked = 0
  fire.mesh.onBeforeRender = () => {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now()
    const dt = last ? Math.min(0.1, (now - last) / 1000) : 0
    // Drawn more than once a frame (a mirror, a second view): the fire moves on once.
    if (last && dt <= 0) return
    last = now
    if (now - asked > 2000) { asked = now; still = lessMotion() }
    // A device that cannot keep up is given the simple metal, once (skiff/quality.ts).
    if (!simple && !opts.quality && !opts.direct && skiffStruggles(dt, 'full')) {
      simple = true
      const old = metal
      metal = skiffMetal({ simple: true }); solid.material = metal.material; old.dispose()
      if (glassMesh && glassMetal) { const was = glassMetal; glassMetal = skiffGlass({ simple: true }); glassMesh.material = glassMetal.material; was.dispose() }
    }
    const f = flight()
    fire.update(f, dt, still)
    metal.uniforms.uLit.value = f.on ? 1 : 0.6
  }
  return { object, dispose: () => { for (const u of undo) u() }, stats: { draws, triangles } }
}
