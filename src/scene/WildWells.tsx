/**
 * WildWells.tsx - wild gravity wells in the scene (WILD-WELLS-PLAN.md §3), behind `?wildwells=1`: off, nothing here
 * is mounted.
 *
 * | Part | Look |
 * |---|---|
 * | the core | a placed well's polished silver ball (scene/wellCore.ts, scene/silverEnv.ts), cracked where a placed one is cut into panels: jagged crags, some with an orange to red ember in them, every well its own way (scene/wellCrags.ts; a pair's two cores apart, a nearer copy as its original), at its true size, where its orbit puts it now |
 * | the ring | the placed wells' faint pale ring, facing you; for a few seconds after each new Bitcoin block it brightens softly and fades back (owner, 2026-12-25: the look only) |
 * | the lens | the sky behind the core bent round it, a dark ring of nothing hugging the core (scene/WildLens.tsx): drawn after the scene, so only what lies behind the well moves |
 * | its size, from far off | the ring's quad tells it (lib/gravityWell/farSize.ts, scene/GravityWells.tsx WELL_RING_FRAGMENT; owner, 2026-12-27): a small well a modest ring or two, a large one and a giant a brighter, wider ring with fainter rings beyond and a soft violet halo reaching many core radii out; a core too small to see keeps a least size by its size, an ember at its heart. Within about a reach nothing of this shows |
 * | far off | while the core is under 3 pixels across, a pale point, never brighter than the brightest stars; past four reaches, its tail (where it was over the last twelfth of a lap: lib/wildWells/tail.ts; owner, 2026-12-27: "the tail on wells should show where it has been") as a thin line from the core's edge, brightest there and fading to nothing into the past |
 * | inside the core | the placed wells' dark swirl over the picture |
 *
 * Seen from twice the size's plain sight (lib/wildWells SIGHT), fading in from there; past what the camera reaches it
 * is drawn nearer at a smaller size along the same line, so it looks the same. Nothing glows and nothing blooms
 * (CRISP_LINE_BLEND). Every frame writes a few numbers in place: nothing allocated in a frame.
 */

import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { AdditiveBlending, BackSide, BufferAttribute, BufferGeometry, Group, Line, Matrix4, Mesh, Points, ShaderMaterial, Vector3, Vector4, type PerspectiveCamera } from 'three'
import type { ViewAxes } from '../lib/space'
import { SIGHT, stateAt, wildKey, type WildWell } from '../lib/wildWells/wildWells'
import { TAIL_POINTS, tailInto } from '../lib/wildWells/tail'
import { wildWellsOn } from '../lib/wildWells/switch'
import { startWildWells, useWildWells } from '../store/useWildWells'
import { wildClock } from '../store/wildClock'
import { useCyberspace } from '../store/useCyberspace'
import { useTutorial } from '../store/useTutorial'
import { drawnAnchor, drawnScale, originMatrix } from './TerrainLayer'
import { silverUniforms } from './silverEnv'
import { CORE_VERTEX, coreFragment, coreGeometry, surfaceAmount } from './wellCore'
import { latticeOf } from './wellSurface'
import { WELL_CRAGS, cragsOf } from './wellCrags'
import { CRISP_LINE_BLEND } from './shardFaces'
import { WellMirror, HEART_EMBER, INSIDE_FRAGMENT, INSIDE_FROM, INSIDE_TO, INSIDE_VERTEX, NEAR_FROM, NEAR_TO, RING_AT, RING_GEOMETRY, RING_HALF, RING_VERTEX, WELL_RING_FRAGMENT, ringFar, ringUniforms } from './GravityWells'
import { farSign } from '../lib/gravityWell/farSize'
import { keepOutOfViews } from './portalRegistry'
import { lensSlot, type LensSlot } from './wildLensRegistry'
import { registerMirrorWell, type MirrorWell } from './wellMirror'
import { dropWellMark, wellMarkOf } from './wellMarkRegistry'

const CORE_FRAGMENT = coreFragment(WELL_CRAGS)

/** What a core's cracks are seeded by: the well's own id (a nearer copy's original, so it looks the same), and a pair's second core apart from its first. */
export function cragIdOf(well: WildWell, member: 0 | 1): string {
  const id = /^near:(.*)@[^@]*$/.exec(well.id)?.[1] ?? well.id
  return member === 1 ? `${id}/1` : id
}

/** Past this, drawing units, a well is drawn nearer along the same line at a smaller size (the camera's far plane is 6,000). */
export const FAR_DRAW = 4000
/** Within plain sight it is whole; beyond, faint (this share), fading to nothing at twice the sight. */
const FAINT = 0.45
/** Under this many pixels across, the pale point marks it. */
const POINT_UNDER_PX = 3
/** The point's size, pixels, and its colour: pale, a little cool, under the brightest stars. */
const POINT_PX = 2.5
/** The tail (lib/wildWells/tail.ts: TAIL_SHARE of a lap behind, TAIL_POINTS points), only past this many reaches away. */
const PATH_POINTS = TAIL_POINTS
const PATH_FROM_REACHES = 4
/** The tail's brightest, at the well, fading to nothing at its oldest. */
const PATH_ALPHA = 0.32
/** A new block: the ring comes up over BLOCK_RISE_S, back down over BLOCK_FALL_S, at most this many times brighter. */
const BLOCK_RISE_S = 0.6
const BLOCK_FALL_S = 3.4
const BLOCK_GAIN = 1.6

/** How much brighter the ring is `s` seconds after a block (0: as ever). */
export function blockGlow(s: number): number {
  if (!(s >= 0)) return 0
  if (s < BLOCK_RISE_S) { const t = s / BLOCK_RISE_S; return t * t * (3 - 2 * t) }
  const t = (s - BLOCK_RISE_S) / BLOCK_FALL_S
  if (t >= 1) return 0
  const u = 1 - t
  return u * u * (3 - 2 * u)
}

/** How seen a well is from `d` gibsons off, for its size: whole in plain sight, faint beyond, gone at twice it. */
export function seenAt(d: number, tier: number): number {
  const s = SIGHT[tier]
  if (d <= s * 0.9) return 1
  if (d <= s) return 1 - ((d - s * 0.9) / (s * 0.1)) * (1 - FAINT)
  if (d >= 2 * s) return 0
  const t = (d - s) / s
  return FAINT * (1 - t) * (1 - t)
}

const POINT_VERTEX = `
uniform float uSize;
void main() {
  gl_Position = projectionMatrix * modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  gl_PointSize = uSize;
}`
const POINT_FRAGMENT = `
uniform float uFade;
void main() {
  vec2 c = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(c, c);
  float a = clamp((1.0 - r2) * uFade, 0.0, 1.0);
  if (a < 0.004) discard;
  gl_FragColor = vec4(vec3(0.79, 0.83, 0.89), a);
}`

const PATH_VERTEX = `
attribute float aFade;
varying float vFade;
void main() {
  vFade = aFade;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`
const PATH_FRAGMENT = `
uniform float uFade;
varying float vFade;
void main() {
  float f = clamp(vFade, 0.0, 1.0);
  float a = clamp(f * f * uFade * ${PATH_ALPHA.toFixed(3)}, 0.0, 1.0);
  if (a < 0.003) discard;
  gl_FragColor = vec4(vec3(0.62, 0.86, 0.92), a);
}`

/** One member of one wild well: its core, ring, point and path, placed and faded each frame. */
function WildLook({ well, member, axes }: { well: WildWell; member: 0 | 1; axes: ViewAxes }): JSX.Element {
  const group = useRef<Group>(null)
  const core = useRef<Mesh>(null)
  const ring = useRef<Mesh>(null)
  const inside = useRef<Mesh>(null)
  const point = useRef<Points>(null)
  const path = useRef<Line>(null)
  const rc = well.core
  const cragId = cragIdOf(well, member)
  const coreMat = useMemo(() => new ShaderMaterial({
    vertexShader: CORE_VERTEX, fragmentShader: CORE_FRAGMENT,
    uniforms: { uFade: { value: 0 }, uReflOn: { value: 0 }, uRefl: { value: null }, uReflD: { value: 1 }, uCentre: { value: new Vector3() }, uGib: { value: 1 }, uDetail: { value: 0 }, uLattice: { value: new Vector4().fromArray(latticeOf(rc)) }, uCrag: { value: new Vector4().fromArray(cragsOf(cragId, rc)) }, ...silverUniforms() },
    transparent: false, depthWrite: true, toneMapped: false, fog: false, ...CRISP_LINE_BLEND,
  }), [rc, cragId])
  // The ring's quad, and from far off the sign of the well's size in it (lib/gravityWell/farSize.ts), an ember at its heart.
  const ringMat = useMemo(() => new ShaderMaterial({
    vertexShader: RING_VERTEX, fragmentShader: WELL_RING_FRAGMENT,
    uniforms: ringUniforms(HEART_EMBER),
    transparent: true, depthWrite: false, toneMapped: false, fog: false, ...CRISP_LINE_BLEND,
  }), [])
  const sign = useMemo(() => farSign(rc, RING_AT, RING_HALF), [rc])
  const insideMat = useMemo(() => new ShaderMaterial({
    vertexShader: INSIDE_VERTEX, fragmentShader: INSIDE_FRAGMENT,
    uniforms: { uInside: { value: 0 }, uTime: { value: 0 }, uRes: { value: [1, 1] } },
    side: BackSide, transparent: true, depthWrite: false, depthTest: false, toneMapped: false, fog: false, ...CRISP_LINE_BLEND,
  }), [])
  const pointMat = useMemo(() => new ShaderMaterial({
    vertexShader: POINT_VERTEX, fragmentShader: POINT_FRAGMENT,
    uniforms: { uFade: { value: 0 }, uSize: { value: POINT_PX } },
    transparent: true, depthWrite: false, toneMapped: false, fog: false, ...CRISP_LINE_BLEND,
  }), [])
  const pathMat = useMemo(() => new ShaderMaterial({
    vertexShader: PATH_VERTEX, fragmentShader: PATH_FRAGMENT,
    uniforms: { uFade: { value: 0 } },
    transparent: true, depthWrite: false, toneMapped: false, fog: false, ...CRISP_LINE_BLEND, blending: AdditiveBlending,
  }), [])
  const pointGeo = useMemo(() => new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array(3), 3)), [])
  const pathGeo = useMemo(() => {
    const g = new BufferGeometry()
    g.setAttribute('position', new BufferAttribute(new Float32Array(PATH_POINTS * 3), 3))
    const fade = new Float32Array(PATH_POINTS)
    for (let i = 0; i < PATH_POINTS; i++) fade[i] = 1 - i / (PATH_POINTS - 1)
    g.setAttribute('aFade', new BufferAttribute(fade, 1))
    return g
  }, [])
  const ball = useMemo(() => coreGeometry(rc), [rc])
  const pathLine = useMemo(() => new Line(pathGeo, pathMat), [pathGeo, pathMat])
  useEffect(() => () => { coreMat.dispose(); ringMat.dispose(); insideMat.dispose(); pointMat.dispose(); pathMat.dispose(); pointGeo.dispose(); pathGeo.dispose() }, [coreMat, ringMat, insideMat, pointMat, pathMat, pointGeo, pathGeo])
  useEffect(() => (inside.current ? keepOutOfViews(inside.current) : undefined), [])
  // The placed wells' live reflection (scene/wellMirror.ts), so a wild core is the same dark mirror ball: written each
  // frame, and out of it while drawn nearer than it stands (far off, too small to reflect anyway).
  const mirror = useMemo<MirrorWell>(() => ({ group: null, centre: new Vector3(), rc: 0, shown: false, mat: coreMat }), [coreMat])
  useEffect(() => {
    mirror.group = group.current
    return registerMirrorWell(mirror)
  }, [mirror])
  // The lens's slot for this member (scene/WildLens.tsx reads them all).
  const slot = useMemo<LensSlot>(() => lensSlot(), [])
  // Where it is on screen for the HUD's mark over a watched well (hud/WatchedWellMarks.tsx): the first core of a pair.
  const markId = cragIdOf(well, 0)
  const mark = useMemo(() => (member === 0 ? wellMarkOf(markId) : null), [member, markId])
  useEffect(() => (mark ? () => dropWellMark(markId) : undefined), [mark, markId])
  useEffect(() => () => { slot.free() }, [slot])

  const m = useMemo(() => new Matrix4(), [])
  const o = useMemo(() => new Vector3(), [])
  const ex = useMemo(() => new Vector3(), [])
  const ey = useMemo(() => new Vector3(), [])
  const ez = useMemo(() => new Vector3(), [])
  const centre = useMemo(() => new Vector3(), [])
  const drawn = useMemo(() => new Vector3(), [])
  const scratch = useMemo(() => ({ p: new Float64Array(6), v: new Float64Array(6), q: new Float64Array(6), qv: new Float64Array(6), ndc: new Vector3(), tail: new Float64Array(PATH_POINTS * 3) }), [])
  const placedFor = useRef<{ anchor: unknown; zoom: number; axes: ViewAxes | null }>({ anchor: null, zoom: NaN, axes: null })
  useFrame((state) => {
    const g = group.current, c = core.current, r = ring.current, pt = point.current, ln = path.current
    if (!g || !c || !r || !pt || !ln) return
    const zoom = drawnScale()
    const k = 1 / 2 ** zoom
    const anchor = drawnAnchor()
    const was = placedFor.current
    if (was.anchor !== anchor || was.zoom !== zoom || was.axes !== axes) {
      // The region's base corner in the drawing's frame, and the drawing's own axes, a gibson long each.
      originMatrix({ x: well.bx, y: well.by, z: well.bz }, axes, zoom, m)
      o.set(0, 0, 0).applyMatrix4(m)
      ex.set(1, 0, 0).applyMatrix4(m).sub(o)
      ey.set(0, 1, 0).applyMatrix4(m).sub(o)
      ez.set(0, 0, 1).applyMatrix4(m).sub(o)
      was.anchor = anchor; was.zoom = zoom; was.axes = axes
    }
    const now = wildClock.now()
    const { p, v } = scratch
    stateAt(well, now, p, v)
    const j = 3 * member
    centre.copy(o).addScaledVector(ex, p[j]).addScaledVector(ey, p[j + 1]).addScaledVector(ez, p[j + 2])
    const cam = state.camera as PerspectiveCamera
    const d = cam.position.distanceTo(centre)
    const dG = d / k
    const seen = seenAt(dG, well.tier)
    const on = seen > 0.002
    if (g.visible !== on) g.visible = on
    slot.strength = 0
    mirror.shown = false
    if (mark) mark.seen = 0
    if (!on) return
    // Past what the camera reaches: nearer along the same line, smaller by as much.
    const s = d > FAR_DRAW ? FAR_DRAW / d : 1
    drawn.copy(centre).sub(cam.position).multiplyScalar(s).add(cam.position)
    g.position.copy(drawn)
    const rcDraw = rc * k * s
    mirror.shown = s === 1
    mirror.centre.copy(drawn)
    mirror.rc = rcDraw
    ;(coreMat.uniforms.uCentre.value as Vector3).copy(drawn)
    coreMat.uniforms.uGib.value = 1 / (k * s)
    coreMat.uniforms.uDetail.value = s < 1 ? 0 : surfaceAmount(rc)
    coreMat.uniforms.uFade.value = Math.min(1, seen * 1.5)
    c.scale.setScalar(rcDraw)
    // How big it is on screen: its radius, pixels.
    const tanHalf = Math.tan((cam.fov * Math.PI) / 360)
    const thc = Math.asin(Math.min(1, rc / Math.max(dG, 1e-6)))
    const px = (Math.tan(thc) / tanHalf) * (state.size.height / 2)
    // The ring, faded as you come onto the core, brighter after a block.
    const away = dG / rc
    const outside = away >= NEAR_TO ? 1 : away <= NEAR_FROM ? 0 : (away - NEAR_FROM) / (NEAR_TO - NEAR_FROM)
    const glow = blockGlow((performance.now() - useWildWells.getState().blockAt) / 1000)
    r.scale.setScalar(rcDraw * ringFar(ringMat, sign, rc, away, px))
    r.quaternion.copy(cam.quaternion)
    ringMat.uniforms.uFade.value = seen * outside
    ringMat.uniforms.uBlock.value = 1 + BLOCK_GAIN * glow
    if (r.visible !== outside > 0) r.visible = outside > 0
    // Too small to see as a ball: the pale point.
    const showPoint = px * 2 < POINT_UNDER_PX
    if (pt.visible !== showPoint) pt.visible = showPoint
    if (showPoint) pointMat.uniforms.uFade.value = 0.85 * seen
    // Its tail, where it has been, far enough off that it never clutters a close view: from the core's edge, brightest
    // there, fading into the past.
    const showPath = dG > PATH_FROM_REACHES * well.reach
    if (ln.visible !== showPath) ln.visible = showPath
    if (showPath) {
      const arr = (pathGeo.attributes.position as BufferAttribute).array as Float32Array
      const t = scratch.tail
      tailInto(well, member, now, rc, t, scratch)
      for (let i = 0; i < PATH_POINTS; i++) {
        const dx = t[3 * i] * s, dy = t[3 * i + 1] * s, dz = t[3 * i + 2] * s
        arr[3 * i] = ex.x * dx + ey.x * dy + ez.x * dz
        arr[3 * i + 1] = ex.y * dx + ey.y * dy + ez.y * dz
        arr[3 * i + 2] = ex.z * dx + ey.z * dy + ez.z * dz
      }
      ;(pathGeo.attributes.position as BufferAttribute).needsUpdate = true
      pathGeo.computeBoundingSphere()
      pathMat.uniforms.uFade.value = seen
    }
    // Inside its core (gravity off, floating in): the placed wells' swirl.
    const ins = inside.current
    if (ins) {
      const depth = Math.max(0, Math.min(1, (INSIDE_FROM - dG / rc) / (INSIDE_FROM - INSIDE_TO)))
      const show = depth > 0.002
      if (ins.visible !== show) ins.visible = show
      if (show) {
        const u = insideMat.uniforms
        u.uInside.value = depth * depth * (3 - 2 * depth)
        u.uTime.value = state.clock.elapsedTime
        const res = u.uRes.value as number[]
        res[0] = state.gl.domElement.width
        res[1] = state.gl.domElement.height
      }
    }
    // The lens: where it is on screen, how big, how strong. None standing on it, and none behind you.
    scratch.ndc.copy(drawn).project(cam)
    const ahead = scratch.ndc.z < 1 && scratch.ndc.z > -1
    slot.x = scratch.ndc.x * 0.5 + 0.5
    slot.y = scratch.ndc.y * 0.5 + 0.5
    slot.r = Math.tan(thc) / (2 * tanHalf)
    slot.dist = d * s
    slot.reach = rcDraw
    slot.strength = ahead ? seen * outside : 0
    if (mark) { mark.x = slot.x; mark.y = slot.y; mark.r = slot.r; mark.seen = ahead ? seen : 0 }
  })
  return (
    <group ref={group} visible={false}>
      <mesh ref={core} geometry={ball} material={coreMat} raycast={() => {}} />
      <mesh ref={inside} geometry={ball} material={insideMat} raycast={() => {}} renderOrder={9} visible={false} frustumCulled={false} />
      <mesh ref={ring} geometry={RING_GEOMETRY} material={ringMat} raycast={() => {}} renderOrder={2} />
      <points ref={point} geometry={pointGeo} material={pointMat} raycast={() => {}} visible={false} frustumCulled={false} />
      <primitive object={pathLine} ref={path} raycast={() => {}} visible={false} frustumCulled={false} />
    </group>
  )
}

/** The wild wells round you, in this plane: each hides itself, frame by frame, from where you are now. */
export function WildWells({ axes }: { axes: ViewAxes }): JSX.Element | null {
  const on = wildWellsOn()
  useEffect(() => { if (on) startWildWells() }, [on])
  const wells = useWildWells((s) => s.wells)
  const plane = useCyberspace((s) => s.anchorPlane)
  const tutorial = useTutorial((s) => s.active)
  if (!on) return null
  // The one mirror for placed and wild cores alike (scene/GravityWells.tsx leaves it to this with the switch on): kept
  // in the tutorial too, where no wild well is, for any placed well it shows.
  if (tutorial) return <WellMirror />
  const shown = wells.filter((w) => w.plane === plane)
  return (
    <>
      <WellMirror />
      {shown.flatMap((w) => (w.pair ? [0, 1] as const : [0] as const).map((m) => <WildLook key={wildKey(w, m)} well={w} member={m} axes={axes} />))}
    </>
  )
}
