/**
 * GravityWells.tsx - gravity wells in the scene (DECK-0010 §8.12; the owner's ruling of 2026-12-16, decision 5 A: a
 * faint lensing ring and the dark core, visible from about twice the range, no text).
 *
 * Each well pulling here (store/useGravityWells.ts: in this plane, not set aside), and the placing card's ghost
 * (hud/WellPlaceCard.tsx), is drawn at the centre of its gibson as
 *
 * | Part | Look |
 * |---|---|
 * | the core | a solid sphere of the core's radius (r_c = cores gibsons), near black, with a thin pale rim where it turns away from you: something there, not a light |
 * | the ring | a thin pale ring about it, facing you, faint: light bent round the core. No glow, no pulse, no text |
 *
 * Both come in as the camera comes within about twice the well's radius, fade with the well's own 2 s ramp
 * (lib/gravityWell/wellField.ts), and never bloom (shardFaces.ts CRISP_LINE_BLEND, NO_BLOOM_BLEND).
 *
 * Every frame reads the camera and writes a few numbers in place: nothing allocated in a frame.
 */

import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { Group, Matrix4, Mesh, PlaneGeometry, ShaderMaterial, SphereGeometry, Vector3 } from 'three'
import type { Position, ViewAxes } from '../lib/space'
import { useCyberspace } from '../store/useCyberspace'
import { useTutorial } from '../store/useTutorial'
import { useGravityWells, wellPlaceChoice } from '../store/useGravityWells'
import { wellField } from '../store/wellHold'
import { coreRadiusOf, placementKey, radiusOf, type Well } from '../lib/gravityWell/wellRules'
import { CRISP_LINE_BLEND } from './shardFaces'
import { drawnAnchor, drawnScale, originMatrix } from './TerrainLayer'

/** How far a well is seen from, in its radii: about twice its range (decision 5 A). */
export const SEEN_FROM_R = 2
/** Its fade in, over the last share of that: fully drawn from SEEN_FROM_R x (1 - FADE_SHARE) in. */
const FADE_SHARE = 0.25
/** Within NEAR_TO core radii of the centre the rim and ring fade, gone by NEAR_FROM: standing on the core, it is dark. */
const NEAR_FROM = 1.6
const NEAR_TO = 3
/** The ring's middle and width, in core radii. */
const RING_AT = 2.2
const RING_WIDTH = 0.12
/** How faint the ring is at its brightest: over the dark, about a fifteenth of white. */
const RING_ALPHA = 0.07
/** The ghost's share of a well's look while the card is open. */
const GHOST = 0.45

const CORE_GEOMETRY = new SphereGeometry(1, 40, 20)
const RING_GEOMETRY = new PlaneGeometry(2, 2)

const CORE_VERTEX = `
varying vec3 vN;
varying vec3 vV;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vN = normalize(normalMatrix * normal);
  vV = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}`
const CORE_FRAGMENT = `
uniform float uFade;
uniform float uRim;
varying vec3 vN;
varying vec3 vV;
void main() {
  float edge = 1.0 - clamp(dot(normalize(vN), normalize(vV)), 0.0, 1.0);
  float rim = pow(edge, 7.0) * 0.1 * uRim;
  vec3 c = vec3(0.004, 0.005, 0.008) + vec3(0.72, 0.78, 0.86) * rim;
  gl_FragColor = vec4(c, uFade);
}`
const RING_VERTEX = `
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
    vertexShader: CORE_VERTEX, fragmentShader: CORE_FRAGMENT, uniforms: { uFade: { value: 0 }, uRim: { value: 1 } },
    transparent: ghost, depthWrite: !ghost, toneMapped: false, fog: false, ...CRISP_LINE_BLEND,
  }), [ghost])
  // The ring's quad reaches past the ring by a little, so its soft edge is whole: the ring at RING_AT core radii.
  const half = RING_AT + RING_WIDTH * 4
  const ringMat = useMemo(() => new ShaderMaterial({
    vertexShader: RING_VERTEX, fragmentShader: RING_FRAGMENT,
    uniforms: { uFade: { value: 0 }, uAt: { value: RING_AT / half }, uWidth: { value: RING_WIDTH / half } },
    // Never bloomed (CRISP_LINE_BLEND tags it so): a faint ring, no glow.
    transparent: true, depthWrite: false, toneMapped: false, fog: false, ...CRISP_LINE_BLEND,
  }), [half])
  useEffect(() => () => { coreMat.dispose(); ringMat.dispose() }, [coreMat, ringMat])
  const m = useMemo(() => new Matrix4(), [])
  const centre = useMemo(() => new Vector3(), [])
  // Where the centre is drawn, worked out again only when the drawing's anchor or zoom changes: none in a frame.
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
    // Seen from about twice its range, faded in over the last share of that.
    const d = state.camera.position.distanceTo(centre)
    const far = SEEN_FROM_R * R
    const near = far * (1 - FADE_SHARE)
    let seen = d >= far ? 0 : d <= near ? 1 : (far - d) / (far - near)
    if (rampKey) seen *= wellField.rampOf(rampKey, performance.now())
    if (ghost) seen = GHOST
    const on = seen > 0.002
    if (g.visible !== on) g.visible = on
    if (!on) return
    // Close to the core, on it or about to be, its rim and ring fade out: the ground underfoot is dark, and the ring is
    // the bent light a well shows from outside.
    const away = d / rc
    const outside = away >= NEAR_TO ? 1 : away <= NEAR_FROM ? 0 : (away - NEAR_FROM) / (NEAR_TO - NEAR_FROM)
    c.scale.setScalar(rc)
    ;(coreMat.uniforms.uFade as { value: number }).value = ghost ? GHOST : Math.min(1, seen * 1.5)
    ;(coreMat.uniforms.uRim as { value: number }).value = outside
    r.scale.setScalar(rc * half)
    r.quaternion.copy(state.camera.quaternion)
    ;(ringMat.uniforms.uFade as { value: number }).value = seen * outside
    if (r.visible !== outside > 0) r.visible = outside > 0
  })
  return (
    <group ref={group} visible={false}>
      <mesh ref={core} geometry={CORE_GEOMETRY} material={coreMat} raycast={() => {}} />
      <mesh ref={ring} geometry={RING_GEOMETRY} material={ringMat} raycast={() => {}} renderOrder={2} />
    </group>
  )
}

/** How near the drawn anchor a well is drawn at all, gibsons on each axis: the largest well seen from twice its range. */
const DRAWN_NEAR = BigInt(SEEN_FROM_R * radiusOf(32) + 64)
const near = (a: Position, b: Position): boolean => {
  const d = (x: bigint, y: bigint): bigint => (x > y ? x - y : y - x)
  return d(a.x, b.x) < DRAWN_NEAR && d(a.y, b.y) < DRAWN_NEAR && d(a.z, b.z) < DRAWN_NEAR
}

/** The wells pulling here, in this plane, and the placing card's ghost. */
export function GravityWells({ axes }: { axes: ViewAxes }): JSX.Element | null {
  const owners = useGravityWells((s) => s.owners)
  const off = useGravityWells((s) => s.off)
  const placing = useGravityWells((s) => s.placing)
  const plane = useCyberspace((s) => s.anchorPlane)
  const tutorial = useTutorial((s) => s.active)
  if (tutorial) return null
  const anchor = drawnAnchor()
  const shown: Well[] = owners.flatMap((o) => (off.has(o.owner) ? [] : o.wells.filter((w) => w.plane === plane && near(w.at, anchor))))
  if (shown.length === 0 && !placing) return null
  return (
    <>
      {shown.map((w) => <WellLook key={`${placementKey(w)}|${w.strength}`} at={w.at} cores={w.cores} axes={axes} rampKey={`${placementKey(w)}|${w.strength}`} />)}
      {placing && placing.plane === plane && <WellLook key="ghost" at={placing.at} cores={1} axes={axes} rampKey={null} ghost />}
    </>
  )
}
