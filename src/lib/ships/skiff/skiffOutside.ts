/**
 * skiffOutside.ts - the Skiff seen from outside (lib/ships/outside.ts; scene/ships/ShipOutside.tsx turns it): the whole
 * ship in black metal, its canopy's smoked glass, the mark on its wing, and its fire, which answers the flight by
 * itself. About the pilot's eye, the nose toward -Z.
 *
 * `lite` is the same ship for when other people's are drawn: one mesh of a few thousand triangles in the simple metal,
 * and its fire, told what that ship is doing through `flight`.
 */

import { AddEquation, CanvasTexture, CustomBlending, Group, LinearFilter, Mesh, OneFactor, OneMinusSrcAlphaFactor, PlaneGeometry, ShaderMaterial, SrcAlphaFactor, ZeroFactor, ConstantAlphaFactor, NoBlending, OneMinusConstantAlphaFactor, type BufferGeometry, type Material, type Object3D, type WebGLRenderer } from 'three'
import { shipFlight } from '../flight'
import { SKIFF } from '../shipDef'
import { buildFire, type FireState } from './fire'
import { skiffGlass, skiffMetal } from './metal'
import { SKIFF_EYE, skiffParts } from './model'
import { skiffQuality, skiffStruggles, type SkiffQuality } from './quality'
import { SOUND, type SoundProbe } from './sound'
import { noteTrouble, plainMetal, shaderTrouble, skiffCheck, skiffState } from './check'

export interface SkiffOutsideOptions {
  quality?: SkiffQuality
  /** The light ship: few triangles, the simple metal, one draw and its fire. */
  lite?: boolean
  /** What this ship is doing, asked every frame it is drawn. Left out: the ship you fly. */
  flight?: () => FireState
  /** For a picture that goes straight to the screen (the hotbar's). */
  direct?: boolean
  /** For the checks only (skiff/sound.ts). */
  probe?: SoundProbe
}

export interface SkiffOutside {
  object: Object3D
  /** How much of it is there to see, 0 to 1: somebody's ship coming and going (scene/live/ShipBody.tsx). */
  fade: (opacity: number) => void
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

let liteParts: ReturnType<typeof skiffParts> | null = null, liteSolid: BufferGeometry | null = null

function lessMotion(): boolean {
  try { return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches } catch { return false }
}

const DECAL_VERT = /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`
const DECAL_FRAG = /* glsl */ `uniform sampler2D face; varying vec2 vUv;
${SOUND}
void main() { vec4 c = texture2D(face, vUv); gl_FragColor = vec4(sound(pow(max(c.rgb, vec3(1e-5)), vec3(2.2)) * 0.5), sound(c.a * 0.85)); }`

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
  // The light ship's shape is made once, for every one of them drawn.
  const parts = lite ? (liteParts ??= skiffParts('lite')) : skiffParts('outside')
  const object = new Group()
  const ship = new Group()
  ship.position.set(-SKIFF_EYE[0], -SKIFF_EYE[1], -SKIFF_EYE[2])
  object.add(ship)
  const undo: Array<() => void> = []
  let draws = 0, triangles = 0

  let metal = skiffMetal({ simple, direct: opts.direct, probe: opts.probe })
  const solidGeo = lite ? (liteSolid ??= parts.solid.geometry()) : parts.solid.geometry()
  const solid: Mesh = new Mesh(solidGeo, metal.material)
  solid.renderOrder = 10; ship.add(solid); draws++; triangles += parts.solid.triangles
  undo.push(() => { if (!lite) solidGeo.dispose(); metal.dispose() })
  let glassMesh: Mesh | null = null, glassMetal: ReturnType<typeof skiffGlass> | null = null

  if (parts.glass.triangles > 0) {
    const glassy = skiffGlass({ simple, direct: opts.direct, probe: opts.probe })
    const glassGeo = parts.glass.geometry()
    const glass = new Mesh(glassGeo, glassy.material)
    glass.renderOrder = 12; ship.add(glass); draws++; triangles += parts.glass.triangles
    glassMesh = glass; glassMetal = glassy
    undo.push(() => { glassGeo.dispose(); glassMetal?.dispose() })
  }

  const mark = lite ? null : decal()
  let markMesh: Mesh | null = null
  if (mark) {
    const geo = new PlaneGeometry(1.5, 0.75)
    const mat = new ShaderMaterial({
      vertexShader: DECAL_VERT, fragmentShader: DECAL_FRAG, uniforms: { face: { value: mark } }, transparent: true, depthWrite: false,
      blending: CustomBlending, blendEquation: AddEquation, blendSrc: SrcAlphaFactor, blendDst: OneMinusSrcAlphaFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor,
    })
    const mesh = new Mesh(geo, mat)
    markMesh = mesh
    mesh.position.set(-2.5, 0.024, 1.4); mesh.rotation.set(-Math.PI / 2, 0, 0.66 + Math.PI, 'YXZ'); mesh.renderOrder = 11
    const lean = new Group(); lean.rotation.z = 0.05; lean.add(mesh); ship.add(lean); draws++; triangles += 2
    undo.push(() => { geo.dispose(); mat.dispose(); mark.dispose() })
  }

  const fire = buildFire(lite, opts.probe)
  fire.mesh.renderOrder = 13; ship.add(fire.mesh); draws++; triangles += fire.triangles
  undo.push(() => fire.dispose())
  const flight = opts.flight ?? ownFlight
  let last = 0, still = lessMotion(), asked = 0
  // The safety net (skiff/check.ts): a shader this chip would not build is replaced, the full metal by the simple one,
  // the simple one by flat dark metal; the fire or the mark is left out. Looked at for the first frames only.
  let frames = 0
  const plain: Material[] = []
  undo.push(() => { for (const m of plain) m.dispose() })
  const toSimple = (): void => {
    simple = true
    const old = metal
    metal = skiffMetal({ simple: true, direct: opts.direct }); solid.material = metal.material; old.dispose()
    if (glassMesh && glassMetal) { const was = glassMetal; glassMetal = skiffGlass({ simple: true, direct: opts.direct }); glassMesh.material = glassMetal.material; was.dispose() }
  }
  const net = (renderer: WebGLRenderer): void => {
    const where = lite ? 'light ship' : 'outside'
    if (solid.material === metal.material) {
      const bad = shaderTrouble(renderer, metal.material)
      if (bad) {
        noteTrouble(`${where} ${simple ? 'simple' : 'full'} metal`, bad)
        if (!simple) toSimple()
        else { const m = plainMetal(); plain.push(m); solid.material = m }
      }
    }
    if (glassMesh && glassMetal && glassMesh.material === glassMetal.material) {
      const bad = shaderTrouble(renderer, glassMetal.material)
      if (bad) { noteTrouble(`${where} glass`, bad); const m = plainMetal(true); plain.push(m); glassMesh.material = m }
    }
    if (fire.mesh.visible) { const bad = shaderTrouble(renderer, fire.mesh.material as Material); if (bad) { noteTrouble(`${where} fire`, bad); fire.mesh.visible = false } }
    if (markMesh && markMesh.visible) { const bad = shaderTrouble(renderer, markMesh.material as Material); if (bad) { noteTrouble(`${where} mark`, bad); markMesh.visible = false } }
    if (!lite) skiffState.outside = solid.material === metal.material ? (simple ? 'simple' : 'full') : 'plain'
  }
  fire.mesh.onBeforeRender = (renderer: WebGLRenderer) => {
    if (frames < 240) { frames++; net(renderer) }
    if (!lite && !opts.direct) skiffCheck(renderer)
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now()
    const dt = last ? Math.min(0.1, (now - last) / 1000) : 0
    // Drawn more than once a frame (a mirror, a second view): the fire moves on once.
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
    metal.uniforms.uLit.value = f.on ? 1 : 0.6
  }
  // Coming and going: the hull laid over what is behind it by a share the blend holds (the pixel's own alpha is the
  // bloom's tag and is left alone), the fire's light by the same share. Whole, it is drawn as ever.
  let shown = 1
  const fade = (opacity: number): void => {
    const o = Math.min(1, Math.max(0, opacity))
    if (o === shown) return
    const whole = o >= 0.999, was = shown >= 0.999
    shown = o
    const m = solid.material as Material
    if (whole !== was) {
      m.transparent = !whole; m.depthWrite = true
      m.blending = whole ? NoBlending : CustomBlending
      m.blendEquation = AddEquation; m.blendSrc = ConstantAlphaFactor; m.blendDst = OneMinusConstantAlphaFactor; m.blendSrcAlpha = ZeroFactor; m.blendDstAlpha = OneFactor
      m.needsUpdate = true
      const f = fire.mesh.material as Material
      f.blendSrc = whole ? OneFactor : ConstantAlphaFactor; f.blendSrcAlpha = whole ? OneFactor : ConstantAlphaFactor
    }
    m.blendAlpha = o; (fire.mesh.material as Material).blendAlpha = o
    if (glassMesh) glassMesh.visible = o > 0.5
    if (markMesh) markMesh.visible = o > 0.5
  }
  return { object, fade, dispose: () => { for (const u of undo) u() }, stats: { draws, triangles } }
}
