/**
 * GravityWells.tsx - gravity wells in the scene (DECK-0010 §8.12; the owner's ruling of 2026-12-16, decision 5 A: a
 * faint lensing ring and the dark core, visible from about twice the range, no text).
 *
 * Each well pulling here (store/useGravityWells.ts: in this plane, not set aside), and the placing card's ghost
 * (hud/WellPlaceCard.tsx), is drawn at the centre of its gibson as
 *
 * | Part | Look |
 * |---|---|
 * | the core | a solid sphere of the core's radius (r_c = cores gibsons) of polished silver, with small marks set in the metal that pass underfoot as fast as you walk (scene/wellSurface.ts; none on the ghost), the hyperjump blocks' metal in silver (scene/silverEnv.ts; owner, 2026-12-18: "a silver metallic look, akin to the bitcoin blocks"); the one well that covers the most of the screen also shows a low resolution live reflection of all that is round it, as a mirror ball does, your avatar included (scene/wellMirror.ts) |
 * | inside the core | you inside a core (owner, 2026-12-18: "we need to know if we are inside a gravity well - right now it just disappears"): a dark slow swirl over the whole picture, darkest at the screen's edges and thin at its centre, so you still see yourself. It goes by where you are in every view, never by VIEW's camera, which may be under the surface while you stand on it (wellDepth); faded in and out over the first hundredths of the radius under the surface. One draw, under the HUD (a page layer over the scene) |
 * | the current | while a well pulls you and you are moving, a few faint streaks from behind you, faster and faster into it (scene/WellCurrent.tsx) |
 * | the ring | a thin pale ring about it, facing you, faint: light bent round the core. No glow, no pulse, no text |
 *
 * Both come in as the camera comes within about twice the well's radius, fade with the well's own 2 s ramp
 * (lib/gravityWell/wellField.ts), and never bloom (shardFaces.ts CRISP_LINE_BLEND, NO_BLOOM_BLEND).
 *
 * Every frame reads the camera and writes a few numbers in place: nothing allocated in a frame.
 */

import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { BackSide, Group, Matrix4, Mesh, PlaneGeometry, ShaderMaterial, Vector3, Vector4 } from 'three'
import { useThree } from '@react-three/fiber'
import type { Position, ViewAxes } from '../lib/space'
import { eyePoint } from './followCam'
import { walkEyeMix } from './camera'
import { keepOutOfViews } from './portalRegistry'
import { ownStand, samePosition, useCyberspace } from '../store/useCyberspace'
import { useTutorial } from '../store/useTutorial'
import { useGravityWells, wellPlaceChoice } from '../store/useGravityWells'
import { wellField } from '../store/wellHold'
import { coreRadiusOf, radiusOf, wellKey, type Well } from '../lib/gravityWell/wellRules'
import { CRISP_LINE_BLEND } from './shardFaces'
import { WellCurrent } from './WellCurrent'
import { drawnAnchor, drawnScale, originMatrix } from './TerrainLayer'
import { silverUniforms } from './silverEnv'
import { CORE_VERTEX, coreFragment, coreGeometry, surfaceAmount } from './wellCore'
import { WELL_SURFACE, latticeOf } from './wellSurface'
import { setGoldSkyAxes } from './goldEnv'
import { makeMirrorKit, mirrorFrame, registerMirrorWell, type MirrorWell } from './wellMirror'
import { wildWellsOn } from '../lib/wildWells/switch'

/** How far a well is seen from, in its radii: about twice its range (decision 5 A). */
export const SEEN_FROM_R = 2
/** Its fade in, over the last share of that: fully drawn from SEEN_FROM_R x (1 - FADE_SHARE) in. */
const FADE_SHARE = 0.25
/** Within NEAR_TO core radii of the centre the ring fades, gone by NEAR_FROM: standing on the core, the bent light is not seen. */
export const NEAR_FROM = 1.6
export const NEAR_TO = 3
/** The ring's middle and width, in core radii. */
export const RING_AT = 2.2
export const RING_WIDTH = 0.12
/** How faint the ring is at its brightest: over the dark, about a fifteenth of white. */
export const RING_ALPHA = 0.07
/** The ghost's share of a well's look while the card is open. */
const GHOST = 0.45

export const RING_GEOMETRY = new PlaneGeometry(2, 2)

/** The core's shader: the silver, the live reflection, and over both the marks set in the metal (scene/wellCore.ts, scene/wellSurface.ts). */
const CORE_FRAGMENT = coreFragment(WELL_SURFACE)
/**
 * The inside: drawn round the camera wherever it is, over the whole picture: a dark swirl in screen space round the
 * view's centre (two sets of spiral arms turning slowly against each other), darkest at the edges, thin over the middle
 * so the walker still shows.
 */
export const INSIDE_VERTEX = `
void main() {
  vec4 p = projectionMatrix * vec4(position, 1.0);
  gl_Position = vec4(p.xy, 0.0, p.w);
}`
export const INSIDE_FRAGMENT = `
uniform float uInside;
uniform float uTime;
uniform vec2 uRes;
void main() {
  vec2 p = (gl_FragCoord.xy / uRes) * 2.0 - 1.0;
  p.x *= uRes.x / uRes.y;
  float r = length(p);
  float a = atan(p.y, p.x);
  float lr = log(r + 0.04);
  float arms = sin(a * 3.0 + lr * 5.0 - uTime * 0.7);
  float fine = sin(a * 5.0 - lr * 8.0 + uTime * 0.45);
  float swirl = 0.5 + 0.32 * arms + 0.18 * fine;
  float edge = smoothstep(0.1, 1.3, r);
  float alpha = uInside * clamp(0.22 + 0.7 * edge, 0.0, 0.93) * (0.72 + 0.28 * swirl);
  vec3 col = mix(vec3(0.006, 0.007, 0.012), vec3(0.075, 0.08, 0.095), swirl * (0.3 + 0.7 * edge));
  gl_FragColor = vec4(col, alpha);
  #include <colorspace_fragment>
}`
/** Under the surface the swirl fades in, over INSIDE_FROM down to INSIDE_TO of the core's radius from its centre: none while you stand on it, on the largest too. */
export const INSIDE_FROM = 1
export const INSIDE_TO = 0.92
/** How far your eye may be from the centre of the gibson you stand in, further out: past its corners, so nobody left standing on a core counts as in it. */
const EYE_OUT = 0.875

/** Where you were last known to be, for one well: the gibson you stand in, and your eye from the well's centre, in gibsons. */
export interface WellDepth { stand: Position | null; from: number }

/**
 * How far in a core of `cores` you are yourself, in every view: 0 out of it, to 1. `eye` is how far your eye is from its
 * centre, in gibsons, or null while no camera is there (a free VIEW, or on its way into WALK): then you are where you
 * were last seen in this gibson, and in any other at its centre. `stand` is null in another plane.
 */
export function wellDepth(was: WellDepth, stand: Position | null, eye: number | null, at: Position, cores: number): number {
  if (stand === null) { was.stand = null; return 0 }
  if (eye !== null) was.from = eye
  else if (was.stand === null || !samePosition(was.stand, stand)) was.from = Math.hypot(Number(stand.x - at.x), Number(stand.y - at.y), Number(stand.z - at.z)) + EYE_OUT
  was.stand = stand
  const t = (INSIDE_FROM - was.from / coreRadiusOf(cores)) / (INSIDE_FROM - INSIDE_TO)
  return t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t)
}
export const RING_VERTEX = `
varying vec2 vP;
void main() {
  vP = position.xy;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`
// The quad spans -1..1; the ring sits at uAt (a share of the quad's half width) with a soft edge each side.
const RING_FRAGMENT = `
uniform float uFade;
uniform float uAt;
uniform float uWidth;
varying vec2 vP;
void main() {
  float r = length(vP);
  float d = abs(r - uAt) / uWidth;
  float band = exp(-d * d * 2.5);
  float inner = smoothstep(uAt * 0.55, uAt, r) * (1.0 - smoothstep(uAt, 1.0, r)) * 0.1;
  float a = (band + inner) * ${RING_ALPHA.toFixed(3)} * uFade;
  if (a < 0.002) discard;
  gl_FragColor = vec4(vec3(0.86, 0.9, 0.96), a);
}`

/** One well's look: its core and ring, placed and faded each frame. */
function WellLook({ at, cores, axes, rampKey, ghost = false }: { at: Position; cores: number; axes: ViewAxes; rampKey: string | null; ghost?: boolean }): JSX.Element {
  const group = useRef<Group>(null)
  const core = useRef<Mesh>(null)
  const ring = useRef<Mesh>(null)
  const coreMat = useMemo(() => new ShaderMaterial({
    vertexShader: CORE_VERTEX, fragmentShader: CORE_FRAGMENT,
    uniforms: { uFade: { value: 0 }, uReflOn: { value: 0 }, uRefl: { value: null }, uReflD: { value: 1 }, uCentre: { value: new Vector3() }, uGib: { value: 1 }, uDetail: { value: 0 }, uLattice: { value: new Vector4(1, 1, 1, 0) }, ...silverUniforms() },
    transparent: ghost, depthWrite: !ghost, toneMapped: false, fog: false, ...CRISP_LINE_BLEND,
  }), [ghost])
  const insideMat = useMemo(() => new ShaderMaterial({
    vertexShader: INSIDE_VERTEX, fragmentShader: INSIDE_FRAGMENT,
    uniforms: { uInside: { value: 0 }, uTime: { value: 0 }, uRes: { value: [1, 1] } },
    side: BackSide, transparent: true, depthWrite: false, depthTest: false, toneMapped: false, fog: false, ...CRISP_LINE_BLEND,
  }), [])
  const inside = useRef<Mesh>(null)
  // Over your own picture alone, never a window's view (scene/portalRegistry.ts).
  useEffect(() => (inside.current ? keepOutOfViews(inside.current) : undefined), [])
  const you = useRef<WellDepth>({ stand: null, from: Infinity })
  // The mirror's entry for this well (scene/wellMirror.ts): written each frame, the ghost never in it.
  const mirror = useMemo<MirrorWell>(() => ({ group: null, centre: new Vector3(), rc: 0, shown: false, mat: coreMat }), [coreMat])
  useEffect(() => {
    if (ghost) return
    mirror.group = group.current
    return registerMirrorWell(mirror)
  }, [ghost, mirror])
  // The ring's quad reaches past the ring by a little, so its soft edge is whole: the ring at RING_AT core radii.
  const half = RING_AT + RING_WIDTH * 4
  const ringMat = useMemo(() => new ShaderMaterial({
    vertexShader: RING_VERTEX, fragmentShader: RING_FRAGMENT,
    uniforms: { uFade: { value: 0 }, uAt: { value: RING_AT / half }, uWidth: { value: RING_WIDTH / half } },
    // Never bloomed (CRISP_LINE_BLEND tags it so): a faint ring, no glow.
    transparent: true, depthWrite: false, toneMapped: false, fog: false, ...CRISP_LINE_BLEND,
  }), [half])
  useEffect(() => () => { coreMat.dispose(); ringMat.dispose(); insideMat.dispose() }, [coreMat, ringMat, insideMat])
  const m = useMemo(() => new Matrix4(), [])
  const centre = useMemo(() => new Vector3(), [])
  // The mesh it mounts with; each frame sets the one its size asks for (the ghost's size changes on the card).
  const first = useMemo(() => coreGeometry(coreRadiusOf(cores)), [cores])
  // Where the centre is drawn, worked out again only when the drawing's anchor or zoom changes: none in a frame.
  /** The cores the shader's lattice numbers were last worked out for (scene/wellSurface.ts latticeOf). */
  const latticeFor = useRef(NaN)
  const placedFor = useRef<{ anchor: Position | null; zoom: number; at: Position | null; axes: ViewAxes | null }>({ anchor: null, zoom: NaN, at: null, axes: null })
  useFrame((state) => {
    const g = group.current
    const c = core.current
    const r = ring.current
    if (!g || !c || !r) return
    const zoom = drawnScale()
    const k = 1 / 2 ** zoom
    const anchor = drawnAnchor()
    const was = placedFor.current
    if (was.anchor !== anchor || was.zoom !== zoom || was.at !== at || was.axes !== axes) {
      // The gibson's centre, in the drawing's own frame (TerrainLayer originMatrix: the gibson's unit cube).
      originMatrix(at, axes, zoom, m)
      centre.set(0.5, 0.5, 0.5).applyMatrix4(m)
      g.position.copy(centre)
      was.anchor = anchor
      was.zoom = zoom
      was.at = at
      was.axes = axes
    }
    const n = ghost ? wellPlaceChoice.cores : cores
    const rc = coreRadiusOf(n) * k
    const R = radiusOf(n) * k
    // You, wherever the camera is: kept while the well is out of the camera's sight too.
    const cs = useCyberspace.getState()
    const eye = cs.walking && walkEyeMix.value === 1 ? eyePoint(state.camera).distanceTo(centre) / k : null
    const depth = ghost ? 0 : wellDepth(you.current, cs.walking || cs.headPlane === cs.anchorPlane ? ownStand(cs) : null, eye, at, cores)
    // Seen from about twice its range, faded in over the last share of that.
    const d = state.camera.position.distanceTo(centre)
    const far = SEEN_FROM_R * R
    const near = far * (1 - FADE_SHARE)
    let seen = d >= far ? 0 : d <= near ? 1 : (far - d) / (far - near)
    if (rampKey) seen *= wellField.rampOf(rampKey, performance.now())
    if (ghost) seen = GHOST
    const on = seen > 0.002
    if (g.visible !== on) g.visible = on
    mirror.shown = on && !ghost
    if (!on) return
    mirror.centre.copy(centre)
    mirror.rc = rc
    ;(coreMat.uniforms.uCentre.value as Vector3).copy(centre)
    // The marks in the metal are measured in gibsons: how many to a drawing unit at this zoom. None on the ghost, and
    // fewer on a core too small to carry them.
    coreMat.uniforms.uGib.value = 1 / k
    coreMat.uniforms.uDetail.value = ghost ? 0 : surfaceAmount(coreRadiusOf(n))
    if (latticeFor.current !== n) { (coreMat.uniforms.uLattice.value as Vector4).fromArray(latticeOf(coreRadiusOf(n))); latticeFor.current = n }
    // The ball's mesh, finer for a larger core, so what is drawn is what you stand on (scene/wellCore.ts coreGeometry).
    const ball = coreGeometry(coreRadiusOf(n))
    if (c.geometry !== ball) c.geometry = ball
    // Inside the core: the swirl, faded as you go under the surface, and with the well as the camera goes far from it.
    const ins = inside.current
    if (ins) {
      const k2 = depth * seen
      const show = k2 > 0.002
      if (ins.visible !== show) ins.visible = show
      if (show) {
        const u = insideMat.uniforms
        u.uInside.value = k2
        u.uTime.value = state.clock.elapsedTime
        const res = u.uRes.value as number[]
        res[0] = state.gl.domElement.width
        res[1] = state.gl.domElement.height
      }
    }
    // Close to the core, on it or about to be, its rim and ring fade out: the ground underfoot is dark, and the ring is
    // the bent light a well shows from outside.
    const away = d / rc
    const outside = away >= NEAR_TO ? 1 : away <= NEAR_FROM ? 0 : (away - NEAR_FROM) / (NEAR_TO - NEAR_FROM)
    c.scale.setScalar(rc)
    ;(coreMat.uniforms.uFade as { value: number }).value = ghost ? GHOST : Math.min(1, seen * 1.5)
    r.scale.setScalar(rc * half)
    r.quaternion.copy(state.camera.quaternion)
    ;(ringMat.uniforms.uFade as { value: number }).value = seen * outside
    if (r.visible !== outside > 0) r.visible = outside > 0
  })
  return (
    <group ref={group} visible={false}>
      <mesh ref={core} geometry={first} material={coreMat} raycast={() => {}} />
      <mesh ref={inside} geometry={first} material={insideMat} raycast={() => {}} renderOrder={9} visible={false} frustumCulled={false} />
      <mesh ref={ring} geometry={RING_GEOMETRY} material={ringMat} raycast={() => {}} renderOrder={2} />
    </group>
  )
}

/** A touch screen: the phone's smaller mirror (scene/wellMirror.ts SIZE_TOUCH). */
function touch(): boolean {
  try { return typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches } catch { return false }
}

/** The one live reflection (scene/wellMirror.ts): mounted while any well is listed here, its target made once. With the
 * wild wells on, scene/WildWells.tsx mounts it instead, for placed and wild cores alike, so one mirror serves both. */
export function WellMirror(): null {
  const gl = useThree((s) => s.gl)
  const kit = useMemo(() => makeMirrorKit(touch()), [])
  useEffect(() => () => { kit.target.dispose() }, [kit])
  useFrame((state) => { mirrorFrame(kit, gl, state.scene, state.camera, state.size.height) })
  return null
}

/** The wells pulling here, in this plane, and the placing card's ghost. */
export function GravityWells({ axes }: { axes: ViewAxes }): JSX.Element | null {
  const owners = useGravityWells((s) => s.owners)
  const off = useGravityWells((s) => s.off)
  const placing = useGravityWells((s) => s.placing)
  const plane = useCyberspace((s) => s.anchorPlane)
  const tutorial = useTutorial((s) => s.active)
  // The silver's sky turned as the scene's sky stands (scene/goldEnv.ts GOLD_SKY_FRAME, shared with the gold blocks).
  useEffect(() => { setGoldSkyAxes(axes) }, [axes])
  if (tutorial) return null
  // Every well of the room in this plane: each one hides itself, frame by frame, from where you are now (WellLook: from
  // twice its range), so a well pulling you is always drawn, however far you have come since this rendered.
  const shown: Well[] = owners.flatMap((o) => (off.has(o.owner) ? [] : o.wells.filter((w) => w.plane === plane)))
  if (shown.length === 0 && !placing) return null
  return (
    <>
      {shown.length > 0 && !wildWellsOn() && <WellMirror />}
      {shown.length > 0 && <WellCurrent axes={axes} />}
      {shown.map((w) => <WellLook key={wellKey(w)} at={w.at} cores={w.cores} axes={axes} rampKey={wellKey(w)} />)}
      {placing && placing.plane === plane && <WellLook key="ghost" at={placing.at} cores={1} axes={axes} rampKey={null} ghost />}
    </>
  )
}
