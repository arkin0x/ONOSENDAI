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
 * | from far off | the ring's own quad tells the well's size (lib/gravityWell/farSize.ts; owner, 2026-12-27): a larger well's ring is brighter and wider with fainter rings beyond it, and from 8 cores up a soft violet halo reaches many core radii out, fading to nothing with no edge. Within about a third of its range nothing of this shows |
 *
 * Both come in as the camera comes within about twice the well's radius, fade with the well's own 2 s ramp
 * (lib/gravityWell/wellField.ts), and never bloom (shardFaces.ts CRISP_LINE_BLEND; from far off the ring's quad
 * keeps the alpha under it, as NO_BLOOM_BLEND, so whatever glows behind the halo keeps its glow).
 *
 * Every frame reads the camera and writes a few numbers in place: nothing allocated in a frame.
 */

import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { BackSide, OneFactor, ZeroFactor, Group, Matrix4, Mesh, PlaneGeometry, ShaderMaterial, Vector2, Vector3, Vector4, type PerspectiveCamera } from 'three'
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
import { RING_FAINT, RING_OUT, RING_SOFT, farShare, farSign, floorScale, grandeur, type FarSign } from '../lib/gravityWell/farSize'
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
/** The ring's quad reaches past the ring by a little, so its soft edge is whole: this far from the centre, core radii. */
export const RING_HALF = RING_AT + RING_WIDTH * 4
/** The far sign's colours: the halo's violet at its heart and at its rim, a placed well's cool heart and a wild one's ember. */
export const HALO_VIOLET: readonly [number, number, number] = [0.5, 0.3, 0.98]
export const HALO_RIM: readonly [number, number, number] = [0.2, 0.12, 0.62]
export const HEART_COOL: readonly [number, number, number] = [0.62, 0.86, 1]
export const HEART_EMBER: readonly [number, number, number] = [1, 0.44, 0.13]
/** The thinnest a far ring's line is drawn, pixels. */
const LINE_PX = 1.1

const v3 = (c: readonly number[]): string => `vec3(${c.map((x) => x.toFixed(3)).join(', ')})`
/**
 * The ring's quad, for placed and wild wells alike. The quad spans -1..1 and uHalf core radii each way. Near (uFar 0)
 * it is the one faint pale ring at RING_AT core radii, as ever. From far off (uFar up to 1; lib/gravityWell/farSize.ts)
 * the same quad carries the well's size: the ring brighter and wider (uGain, uWide), one or two ripples beyond it
 * (uRings in all; each further out, fainter and softer: RING_OUT, RING_FAINT, RING_SOFT), a soft violet halo out to uHalo.x core radii that fades to nothing with no edge (a little
 * noise in it, so the gradient never shows as bands), and where the core itself is too small to see a soft warm or
 * cool glow at its heart (uHeart). uBlock brightens the ring alone after a new block (wild wells).
 *
 * A pixel pays for three rings, one gradient and one more exponential: no loop, no texture, and nothing where
 * the far sign is off. No pow, no trigonometry, every division held off zero (BUILDER-RULES, black squares).
 */
export const WELL_RING_FRAGMENT = `
uniform float uFade;
uniform float uHalf;
uniform float uFar;
uniform float uRings;
uniform float uGain;
uniform float uWide;
uniform float uBlock;
uniform vec2 uHalo;
uniform vec4 uHeart;
varying vec2 vP;
void main() {
  float r = length(vP) * uHalf;
  float w = max(mix(${RING_WIDTH.toFixed(3)}, uWide, uFar), 1e-4);
  float d0 = (r - ${RING_AT.toFixed(3)}) / w;
  float d1 = (r - ${(RING_AT + RING_OUT[1]).toFixed(3)}) / (w * ${RING_SOFT[1].toFixed(3)});
  float d2 = (r - ${(RING_AT + RING_OUT[2]).toFixed(3)}) / (w * ${RING_SOFT[2].toFixed(3)});
  float ripples = step(1.5, uRings) * ${RING_FAINT[1].toFixed(3)} * exp(-min(d1 * d1 * 2.5, 40.0)) + step(2.5, uRings) * ${RING_FAINT[2].toFixed(3)} * exp(-min(d2 * d2 * 2.5, 40.0));
  float band = exp(-min(d0 * d0 * 2.5, 40.0)) + uFar * ripples;
  float inner = smoothstep(${(RING_AT * 0.55).toFixed(3)}, ${RING_AT.toFixed(3)}, r) * (1.0 - smoothstep(${RING_AT.toFixed(3)}, ${RING_HALF.toFixed(3)}, r)) * 0.1;
  float ringA = (band + inner) * mix(${RING_ALPHA.toFixed(3)}, uGain, uFar) * uFade * uBlock;
  float far = uFar * uFade * (1.0 + 0.12 * (uBlock - 1.0));
  float h = clamp(1.0 - r / max(uHalo.x, 1e-3), 0.0, 1.0);
  float haloA = h * (0.22 + 0.78 * h) * uHalo.y * far;
  float heartA = exp(-min(r * r * 0.28, 40.0)) * uHeart.a * far;
  float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5;
  haloA = max(haloA + n * (1.5 / 255.0) * step(0.0005, haloA), 0.0);
  float a = clamp(ringA + haloA + heartA, 0.0, 1.0);
  if (a < 0.002) discard;
  vec3 col = (vec3(0.86, 0.9, 0.96) * ringA + mix(${v3(HALO_RIM)}, ${v3(HALO_VIOLET)}, h) * haloA + uHeart.rgb * heartA) / max(ringA + haloA + heartA, 1e-4);
  gl_FragColor = vec4(col, a);
}`

/** The ring's uniforms, as a well near at hand has them: the far sign off. */
export function ringUniforms(heart: readonly [number, number, number]): Record<string, { value: unknown }> {
  return {
    uFade: { value: 0 }, uHalf: { value: RING_HALF }, uFar: { value: 0 }, uRings: { value: 1 }, uGain: { value: RING_ALPHA }, uWide: { value: RING_WIDTH },
    uBlock: { value: 1 }, uHalo: { value: new Vector2(0, 0) }, uHeart: { value: new Vector4(heart[0], heart[1], heart[2], 0) },
  }
}

/**
 * The far sign for this frame, written into the ring's uniforms: `away` is how many core radii off the camera is,
 * `truePx` the core's radius on screen, pixels. Returns how many core radii (as drawn) the quad's half side must be:
 * RING_HALF near, where nothing is changed. A few numbers, nothing allocated.
 *
 * The blend goes with it (coordinator's ruling, 2026-12-27: close up exactly as it was): near, the ring is the crisp
 * line it always was (CRISP_LINE_BLEND: never bloomed whatever lies under it); far off it keeps the alpha under it
 * (NO_BLOOM_BLEND), so whatever glows behind the wide halo keeps its glow.
 */
export interface RingMaterial { uniforms: Record<string, { value: unknown }>; blendDstAlpha: number | null }
export function ringFar(mat: RingMaterial, sign: FarSign, core: number, away: number, truePx: number): number {
  const u = mat.uniforms
  const far = farShare(away)
  u.uFar.value = far
  // Blend state alone, read at each draw: no program is made again.
  mat.blendDstAlpha = far > 0 ? OneFactor : ZeroFactor
  if (far <= 0) { u.uHalf.value = RING_HALF; return RING_HALF }
  const grow = 1 + (floorScale(truePx, core) - 1) * far
  const px = Math.max(truePx * grow, 1e-3)
  u.uHalf.value = sign.half
  u.uRings.value = sign.rings
  u.uGain.value = sign.ringAlpha
  u.uWide.value = Math.max(sign.ringWidth, LINE_PX / px)
  ;(u.uHalo.value as Vector2).set(sign.haloReach, sign.haloAlpha)
  // The heart only where the core is drawn smaller than its sign: at its true size the core itself is there.
  ;(u.uHeart.value as Vector4).w = (0.26 + 0.22 * grandeur(core)) * (1 - 1 / grow)
  return sign.half * grow
}

/** One well's look: its core and ring, placed and faded each frame. */
export function WellLook({ at, cores, axes, rampKey, ghost = false }: { at: Position; cores: number; axes: ViewAxes; rampKey: string | null; ghost?: boolean }): JSX.Element {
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
  // The ring's quad, and from far off the sign of the well's size in it (lib/gravityWell/farSize.ts).
  const ringMat = useMemo(() => new ShaderMaterial({
    vertexShader: RING_VERTEX, fragmentShader: WELL_RING_FRAGMENT,
    uniforms: ringUniforms(HEART_COOL),
    // Never bloomed (CRISP_LINE_BLEND tags it so); from far off ringFar lets what glows behind the halo keep its glow.
    transparent: true, depthWrite: false, toneMapped: false, fog: false, ...CRISP_LINE_BLEND,
  }), [])
  const sign = useMemo(() => farSign(coreRadiusOf(cores), RING_AT, RING_HALF), [cores])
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
    // From far off the ring's quad carries the well's size; the ghost never does.
    const cam = state.camera as PerspectiveCamera
    const truePx = ((rc / Math.max(d, 1e-6)) / Math.tan((cam.fov * Math.PI) / 360)) * (state.size.height / 2)
    r.scale.setScalar(rc * (ghost ? RING_HALF : ringFar(ringMat, sign, coreRadiusOf(n), away, truePx)))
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
