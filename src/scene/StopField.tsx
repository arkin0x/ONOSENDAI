/**
 * StopField.tsx — every stop on the hyperspace line, as a point you can pick.
 *
 * DECK-0001: every Bitcoin block is a stop. A merkle root with plane bit 1 is
 * a port in ideaspace at the root's own coordinate; plane bit 0 has fallen to
 * Earth as a landfall on the WGS84 surface. Nobody chose any of these
 * positions, which is why seeing them all at once matters: the cloud IS the
 * shape proof of work has scattered through the space. From a bird's-eye of
 * the whole cube the ports are a uniform dust; snapped to Earth the landfalls
 * shrink-wrap the planet.
 *
 * Placement follows the house rule exactly: pointCentre against the anchor's
 * aligned origin, fixed-point bigint deltas, never a coordinate through
 * Number. One GL_POINTS draw for the whole cloud, colored per vertex
 * (landfall warm-blue EARTH, port purple SIDESTEP), and clicking a point
 * selects that stop as the ride's destination.
 *
 * The cloud reads straight off the columnar index: the kind byte first (a
 * port is plane 1, a landfall plane 0, so the plane filter never has to
 * decode the wrong half of the line), then the cached per-row decode
 * (xyzAt de-interleaves each row once, ever). No Stop objects are
 * materialized here — a million of them per rebuild is exactly what the
 * columnar index exists to avoid — so picks carry heights, not stops.
 *
 * From 2^49 down, with the focus on a point on Earth, the landfall field is
 * cut to the sphere of interest (interest.ts): only the stops inside a
 * sphere of 2^(scaleExp + 5) gibsons around the focus are candidates, the
 * same thousand-point budget as the open view is spent among them by the
 * same identity sample (SPHERE_MAX_POINTS), and the one nearest the centre
 * is always drawn. The cull is exact, in fixed point, on the same
 * coordinate the placement uses; the cover that bounds the scan is
 * ballCoverageRuns. The density label under the ring says how many of the
 * stops inside made the cut.
 *
 * In ideaspace the same idea is a cube (interest.ts portCube): every port
 * inside the aligned cube of height scaleExp + 3 around the view is a
 * candidate, the same thousand-point identity sample is spent among them,
 * the port nearest the view is always drawn, and a label under the cube
 * says how many of its ports are shown. The cover is one exact prefix range
 * of the sorted view (cubeRun). The open view's sample keeps drawing the
 * ports outside the cube as before (arkinox, 2026-10-15).
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import { markSceneTapHandled } from '../hooks/useCanvasTap'
// TAP_SLOP_PX: the same tap-vs-drag slop as TapTarget and the canvas (useCanvasTap), so a drifting tap a shard round
// a block leaves it is the block's, not lost.
import { STOP_TAP, TAP_SLOP_PX } from './TapTarget'
import { useFrame, useThree, type ThreeEvent } from '@react-three/fiber'
import { BufferGeometry, Color, Float32BufferAttribute, Points, Vector3, type Intersection, type Mesh, type PerspectiveCamera, type PointsMaterial, type Ray, type Raycaster } from 'three'
import { GRID_RADIUS, OCCUPANCY_SCALE_MAX, cellCentre, cellDelta, originShift, pointCentre, type Position, type ViewAxes } from '../lib/space'
import { ACCENT, SIDESTEP } from '../lib/palette'
import { heightAt, kindIsPort, stopAt, xyzAt } from '../lib/hyperspace/compactIndex'
import { ballCoverageRuns, coverageRuns, cubeRun, nearestPortToView } from '../lib/hyperspace/station'
import { cubeSelection, interestSphere, isqrt, portCube, portCubeLabel, sphereDistance2, sphereSelection } from '../lib/hyperspace/interest'
import { formatDistance } from 'sno-core/scale'
import { WorldLabel } from './WorldLabel'
import { FLEET_CUBE_PX, markerSide, projScaleOf } from '../lib/markerSize'
import {
  FINGER_REACH_PX, MARK_DOT_PX, SPHERE_DOT_PX, capToPlanet, earthDotPx, earthDotSpacingPx, earthDotsDrawn, landfallDotPx,
  earthDotsStandDown, landfallFingerReachPx, landfallMouseReachPx, markCubePx, planetRadiusPx, priorityOrder,
} from '../lib/hyperspace/earthDots'
import { blockedNearer } from './TapOccluder'
import type { TapJudge } from './TapTarget'
import { SPRITE_TAP } from './sprites/spriteTap'
import { useStopMarks } from '../store/useStopMarks'
import { drawnSet, hashHeight, projectedPopulation, sampleThreshold } from '../lib/hyperspace/sample'
import { alignedOrigin, useCyberspace } from '../store/useCyberspace'
import { getStopIndex, useHyperspace } from '../store/useHyperspace'
import { selectStopInScene } from '../hud/HyperspacePanel'
import { stopCoordExact, stopsDrawn } from '../lib/hyperspace/stops'
import { coordToXyz } from 'cyberspace-core'
import { fingerInput } from '../hooks/useFingerInput'
import { earthInRender } from './Earth'
import { drawOverHorizon, useHorizonTest, wasNear } from './horizonMarks'


/** Same reach as WorldMessages and the sector cage: beyond this a stop is off-grid at this scale. */
const REACH = GRID_RADIUS * 8

/**
 * Hard ceiling on points actually built. The chain is near a million blocks;
 * a full-cube view puts half of them (one plane's worth) in range at once, and
 * even the 120k the cap used to allow painted the whole of ideaspace
 * wall-to-wall at the top of the ladder: a solid pink block, not a field. A
 * thousand reads as what it is, stops scattered through a space, and it is
 * the number arkinox chose to start from. Past the cap the field keeps the
 * stops whose hashed heights sort smallest (sample.ts): deterministic per
 * block and nested as the line grows, so the sample fills in and thins at
 * the margin but never reshuffles. The positions are hash-uniform, so a
 * height-keyed subset is as unbiased a sample as any.
 */
export const MAX_POINTS = 1_000

/**
 * The budget inside a sphere of interest: the same thousand as the open view.
 *
 * It was twenty thousand, sized above the whole ball cover so that inside
 * the sphere you saw everything there was and the label read "133 of 133".
 * That was right where a sphere holds a few hundred stops and wrong where it
 * holds thousands: at 2^49 the sphere around a point on Earth held 13,076
 * landfalls, every one drawn at five pixels under the bloom, and the frame
 * was a solid orange sheet with the ring, the labels and the planet gone
 * behind it; 2^48 held 3,276 and was a wall too. From 2^47 down, with a few
 * hundred inside, it read (arkinox, 2026-09-24). The readable density is
 * therefore the budget, and it is the same number the open view was sized
 * to: a thousand dots is a field, whatever zoom it is drawn at. The label
 * keeps telling the truth, "1,000 of 13,076", because `inside` is counted,
 * not projected (ADMIT_ALL below). The cover is still decoded whole; the cap
 * throws away dots that were paid for, and that is cheaper than a frame
 * nobody can read.
 *
 * One constant for the whole regime, deliberately NOT a function of the
 * sphere's size. drawnSet is nested in the budget as well as in the
 * candidates, so a budget that shrank as you zoomed in would re-deal the
 * sample at every step, which is the churn the identity sampler exists to
 * prevent. A single number keeps nesting trivially true, because a smaller
 * sphere's candidates are a subset of a larger one's and the budget did not
 * move.
 */
export const SPHERE_MAX_POINTS = MAX_POINTS

/**
 * The landfall shell needs its own, far smaller budget. Ports fill a volume,
 * so 120k of them read as dust; landfalls crowd one planet's surface, and at
 * any zoom that shows the globe a generous budget paints it solid orange.
 * An identity-hash sample down to this many, each a fraction of the planet's
 * size on screen and fewer still on a tiny planet (earthDots.ts), keeps the
 * crust reading as individual dots at every zoom.
 */
const MAX_LANDFALL_POINTS = 5_000

/**
 * Raycast threshold for GL_POINTS, in render units. Points have no surface, so
 * picking is "within this distance of the ray"; a third of a cell reads as
 * "I clicked that dot" without making neighbours ambiguous.
 */
const PICK_THRESHOLD = 0.35

/**
 * The least a dot takes a tap within, on screen, CSS pixels: a fingertip (owner, 2026-12-07: "Earth hyperjump anchors
 * can't be tapped"; PICK_THRESHOLD alone was about 5px across at VIEW's distance from Earth, so most taps fell through
 * to the globe or the cursor). Within this a dot nearest the ray still wins (StopField `pick`), so a neighbour is not
 * taken for it. Earth's landfalls take their own (earthDots.ts landfallFingerReachPx): none while they crowd the
 * globe, 22 px in the sphere of interest.
 */
export const PICK_MIN_PX = FINGER_REACH_PX

/** Earth in render space, for fingerPick: its centre and radius in cells. */
export interface Globe { centre: [number, number, number]; radius: number }

/**
 * The dots' own raycast. With a finger (hooks/useFingerInput.ts), a dot takes a tap within PICK_THRESHOLD of the ray
 * or `reach()` CSS pixels on screen at its depth (PICK_MIN_PX unless given), whichever is wider, and never one the
 * planet hides: the wider net would otherwise reach a dot on Earth's far side past the limb (review of the fix: the
 * globe's own hit, drawn on its back faces, comes after such a dot). With a mouse, Points' own raycast, as before,
 * unless `mouseReach` is given: then a mouse takes a dot within that many CSS pixels on screen and no farther, with no
 * floor in cells, and never one the planet hides (Earth's landfalls: the dot and 3 px around it, review of #1216).
 * `screenHeight` is the canvas's CSS height; an orthographic camera keeps Points' own. While `standDown()` the dots
 * take no tap at all, finger or mouse: Earth's dots while they crowd the open globe, so the tap reaches the globe and
 * picks the place (owner, 2026-12-10; a mouse at 2^53 on a desktop had the same trouble, every click on the globe a
 * random landfall). Only the dots drawn are taken (Points honours the draw range, which thins a tiny planet's).
 */
export function fingerPick(
  screenHeight: number, finger: () => boolean, globe: () => Globe | null,
  reach: () => number = () => PICK_MIN_PX, standDown: () => boolean = () => false,
  mouseReach?: () => number,
): (this: Points, raycaster: Raycaster, hits: Intersection[]) => void {
  return function raycast(this: Points, raycaster: Raycaster, hits: Intersection[]): void {
    if (standDown()) return
    const cam = raycaster.camera as PerspectiveCamera | undefined
    const byFinger = finger()
    if ((!byFinger && !mouseReach) || !cam || !(cam as { isPerspectiveCamera?: boolean }).isPerspectiveCamera || !(screenHeight > 0)) {
      Points.prototype.raycast.call(this, raycaster, hits)
      return
    }
    const reachPx = byFinger ? reach() : mouseReach!()
    // A finger never takes less than Points' own threshold; a mouse takes exactly its reach on screen.
    const floor = byFinger ? PICK_THRESHOLD : 0
    // Render units per CSS pixel at distance 1.
    const perPx = (2 * Math.tan((cam.fov * Math.PI) / 360)) / screenHeight
    const geometry = this.geometry
    if (!geometry.boundingSphere) geometry.computeBoundingSphere()
    const sphere = geometry.boundingSphere!
    const o = raycaster.ray.origin
    const far = o.distanceTo(this.localToWorld(sphere.center.clone())) + sphere.radius
    const prev = raycaster.params.Points.threshold
    const found: Intersection[] = []
    raycaster.params.Points.threshold = Math.max(floor, reachPx * perPx * far)
    try {
      Points.prototype.raycast.call(this, raycaster, found)
    } finally {
      raycaster.params.Points.threshold = prev
    }
    const earth = globe()
    const at = geometry.getAttribute('position')
    for (const h of found) {
      if ((h.distanceToRay ?? 0) > Math.max(floor, reachPx * perPx * h.distance)) continue
      // The dot itself, in the world (h.point is the ray's point nearest it, not the dot).
      if (earth && h.index !== undefined && hiddenBy(earth, o, dotAt.fromBufferAttribute(at, h.index).applyMatrix4(this.matrixWorld))) continue
      hits.push(h)
    }
  }
}

/** Earth in the current view's render space, read from the store at a tap. */
function earthNow(): Globe | null {
  const cs = useCyberspace.getState()
  return earthInRender(cs.anchor, cs.scaleExp, cs.anchorPlane, cs.axes())
}

const dotAt = new Vector3()
/** The destination's dot in the world, for its horizon test each frame. */
const markDotAt = new Vector3()
const claimAt = new Vector3()

/**
 * Whether a star, a coin or a message (a tap target that opens something: one with no `aimAt`, ViewTapLayer
 * opensUnder) would take this tap too, so a dot under the same finger leaves it to that (owner, 2026-12-10). Never a
 * sprite: it is the last in line, and a dot under the same tap has it (sprites/spriteTap.ts SPRITE_TAP). R3F's
 * `intersections` hold everything under the tap; a target counts where it claims the tap (its own judge), in front of
 * any blocks, and not behind the planet, whose own hit, drawn on its back faces, would come after it.
 */
export function opensUnderTap(intersections: ReadonlyArray<Intersection>, ray: Ray, earth: Globe | null): boolean {
  for (const i of intersections) {
    const judge = i.object.userData?.tapJudge as TapJudge | undefined
    if (!judge || i.object.userData.aimAt || i.object.userData.tapPriority === SPRITE_TAP) continue
    const claim = judge(ray, i.distance)
    if (!claim || blockedNearer(intersections, claim.distance)) continue
    if (earth && hiddenBy(earth, ray.origin, ray.at(claim.distance, claimAt))) continue
    return true
  }
  return false
}

/** Whether a point `distance` along a tap's ray is behind the planet or under its ground: what stands there is not seen (a sprite's light, sprites/spriteTap.ts). */
export function behindEarth(ray: Ray, distance: number): boolean {
  const earth = earthNow()
  return earth !== null && hiddenBy(earth, ray.origin, ray.at(distance, claimAt))
}

/** Whether the line from the eye `o` to `p` passes inside the globe (a hair under its radius, so a dot on the near crust stays seen). */
function hiddenBy(g: Globe, o: Vector3, p: Vector3): boolean {
  const [cx, cy, cz] = g.centre
  const dx = p.x - o.x, dy = p.y - o.y, dz = p.z - o.z
  const len2 = dx * dx + dy * dy + dz * dz
  if (!(len2 > 0)) return false
  const t = Math.max(0, Math.min(1, ((cx - o.x) * dx + (cy - o.y) * dy + (cz - o.z) * dz) / len2))
  const qx = o.x + dx * t - cx, qy = o.y + dy * t - cy, qz = o.z + dz * t - cz
  const r = g.radius * 0.99
  return qx * qx + qy * qy + qz * qz < r * r
}

/**
 * Main-thread budget per build slice, in milliseconds. The scan chips away
 * between frames instead of blocking: rows are processed in small batches,
 * and when the budget is spent the loop yields through setTimeout so input
 * and rendering run before the next slice.
 */
const SLICE_MS = 12

/**
 * While the bulk sync churns, a rebuild is only worth its cost when the line
 * grew substantially: the cloud's shape is hash-uniform, so 10k more dots in
 * a field of half a million are invisible. Total index size is the cheap
 * proxy for "stops in range" — positions are uniform, so range population
 * grows in proportion.
 */
/**
 * Headroom between the sample's target size and the hard buffer cap, so
 * ordinary sampling noise never trips the cap. See the note at drawnSet.
 */
const HARD_CAP_SLACK = 1.1

/**
 * The identity prefilter switched off: every row in the cover is decoded.
 * Inside the sphere the prefilter cannot be sized, because the population
 * it would be sized against (the stops inside) is only known after the
 * decode it exists to avoid, and the cover is already small: at 2^49,
 * where the sphere is largest, ballCoverageRuns bounds it to a few tens of
 * thousands of rows, decoded once and cached in the index for good.
 */
export const ADMIT_ALL = 0x1_0000_0000

/** DEV only: the previous rebuild's drawn set, for the eviction counter. */
let lastDrawn: { frameKey: string; set: Set<number> } | null = null

const REBUILD_MIN_GROWTH = 50_000
const REBUILD_GROWTH_FRACTION = 0.15

/** Per-vertex colors: landfalls in Earth's blue, ports in ideaspace purple. */
// Landfalls read as embers of bitcoin orange on the globe; the old EARTH
// blue made scrubbed stops look selected when nothing was.
const LANDFALL_COLOR = new Color('#b06f14')
// Half the sidestep purple: ports are pixel-sized and unlit under a bloom that
// treats anything bright as a light, and a field of thousands at full purple
// blew the whole ideaspace view out.
const PORT_COLOR = new Color(SIDESTEP).multiplyScalar(0.45)

interface Props {
  axes: ViewAxes
}

interface Built {
  geometry: BufferGeometry
  /** Parallel to the geometry's vertices, so a picked index maps to its stop's height. */
  heights: number[]
  /** The aligned origin the positions were computed against; the render
   * rebases the whole cloud by originShift when the anchor has since moved. */
  origin: Position
  /** The anchor at build time, for measuring how far the view has drifted. */
  anchor: Position
  /** Plane, zoom and axes of the build. A mismatch is a different frame
   * entirely: those positions are never drawn, and a rebuild starts. */
  frameKey: string
  /** The rebuildVersion the rows were read at. */
  version: number
  /** The sphere of interest the rows were cut to ('' for none): a different
   * sphere at the same frame is a different field. */
  sphereKey: string
  /** Inside the sphere, the landfall nearest its centre, with the exact
   * distance in gibsons; always drawn (interest.ts). The port nearest the
   * view is not the build's: it follows the view (NearestPort below). */
  nearest: { height: number; distance: bigint } | null
  /** In ideaspace, the port cube's density label and where it sits (interest.ts portCube). */
  cubeLabel: { text: string; at: [number, number, number] } | null
}

/** The render position of a drawn stop, by height, or null when it is not in this build. */
function vertexOf(built: Built, height: number): [number, number, number] | null {
  for (let i = 0; i < built.heights.length; i++) {
    if (built.heights[i] === height) {
      const p = built.geometry.getAttribute('position')
      return [p.getX(i), p.getY(i), p.getZ(i)]
    }
  }
  return null
}

/** A one-point geometry for a marker over a dot, released when it moves. */
function usePointGeometry(at: [number, number, number] | null): BufferGeometry | null {
  const geometry = useMemo(() => {
    if (!at) return null
    const g = new BufferGeometry()
    g.setAttribute('position', new Float32BufferAttribute(new Float32Array(at), 3))
    return g
  }, [at])
  useEffect(() => () => { geometry?.dispose() }, [geometry])
  return geometry
}

/**
 * The NEAREST stop, called out as a cube in its own colour instead of a flat
 * square of pixels (arkinox, 2026-10-15): `px` on screen, a half gibson when
 * that is larger. A port's is the fleet's size (StopCubes FLEET_CUBE_PX); a
 * landfall's is twice its dot, never wider than the planet's radius on screen
 * (earthDots.ts markCubePx; owner, 2026-12-10). No click handler: the dot
 * beneath is the stop, and clicking it selects it like any other.
 */
function NearestCube({ at, gibson, axes, px = () => FLEET_CUBE_PX }: { at: [number, number, number]; gibson: number; axes: ViewAxes; px?: () => number }): JSX.Element {
  const mesh = useRef<Mesh>(null)
  const scratch = useMemo(() => new Vector3(), [])
  // Wider than the horizon solid is deep: drawn whole on the near side, hidden past it (horizonMarks.ts).
  const horizon = useHorizonTest(axes)
  useFrame(({ camera, size }) => {
    const m = mesh.current
    if (!m) return
    const projScale = projScaleOf(size.height, (camera as PerspectiveCamera).fov ?? 55)
    const depth = camera.position.distanceTo(m.getWorldPosition(scratch))
    m.scale.setScalar(markerSide(gibson * 0.5, px(), depth, projScale))
    horizon.look(camera.position)
    drawOverHorizon(m, horizon.nearSide(scratch, wasNear(m)))
  })
  return (
    <mesh ref={mesh} position={at} raycast={() => null}>
      <boxGeometry args={[1, 1, 1]} />
      <meshBasicMaterial color={ACCENT} transparent opacity={0.85} toneMapped={false} fog={false} />
    </mesh>
  )
}

/**
 * The dot the tap means among a cloud's hits (StopField pick): the one nearest the ray itself, among the hits up to the
 * first solid thing in front (the Earth occluder) or other tap target. A shard's tap target met first is not solid
 * there: it has left the tap to the block it stands in (TapTarget yieldsToStops, stopTakesTap). Pure.
 */
export function nearestDot(intersections: ReadonlyArray<Pick<Intersection, 'object' | 'index' | 'distanceToRay'>>, self: unknown): number | undefined {
  let bestIndex: number | undefined
  let bestDist = Infinity
  for (const hit of intersections) {
    // The list is sorted by distance, so the first hit that is not a dot
    // is something solid in front of the rest (the Earth occluder): dots
    // beyond it are on the far side of the planet and not clickable, even
    // when one of them lines up with the ray better than any near dot.
    // A shard's tap target met first is not solid: it would have taken the tap, stopping it before it got here,
    // and has left it to the block it stands in (TapTarget yieldsToStops; the Cyber City's plaza round block 500,000).
    // Any other target (an avatar, a chest) still ends the dots, as before.
    if (hit.object !== self) {
      if (hit.object.userData?.yieldsToStops === true) continue
      break
    }
    if (hit.index === undefined) continue
    const d = hit.distanceToRay ?? 0
    if (d < bestDist) {
      bestDist = d
      bestIndex = hit.index
    }
  }
  return bestIndex
}

export function StopField({ axes }: Props): JSX.Element | null {
  // gl_PointSize is in drawing-buffer pixels, so a size meant as CSS pixels
  // has to carry the pixel ratio. Without this a 5px dot is 5 device pixels
  // on a phone whose buffer is twice the CSS size, which is half of what was
  // asked for and well under a touch target (arkinox, 2026-09-14).
  const dpr = useThree((s) => s.viewport.dpr)
  const anchor = useCyberspace((s) => s.anchor)
  const anchorPlane = useCyberspace((s) => s.anchorPlane)
  const scaleExp = useCyberspace((s) => s.scaleExp)
  const indexVersion = useHyperspace((s) => s.indexVersion)
  const syncStatus = useHyperspace((s) => s.sync.status)
  const destination = useHyperspace((s) => s.destination)
  const focus = useCyberspace((s) => s.focus)

  // The calm-down gate: while syncing, an indexVersion bump only triggers a
  // geometry rebuild when the stop count changed materially. The ref carries
  // the last version we honoured; honouring one updates it during render,
  // which is safe because the decision is idempotent for a given version.
  const gate = useRef({ version: -1, size: -1 })
  {
    const size = getStopIndex().size
    const g = gate.current
    if (g.version !== indexVersion) {
      const syncing = syncStatus === 'syncing' || syncStatus === 'loading-cache'
      const grownEnough =
        size - g.size >= Math.max(REBUILD_MIN_GROWTH, g.size * REBUILD_GROWTH_FRACTION)
      if (g.version === -1 || !syncing || grownEnough) {
        g.version = indexVersion
        g.size = size
      }
    }
  }
  const rebuildVersion = gate.current.version

  const [built, setBuilt] = useState<Built | null>(null)
  const builtRef = useRef<Built | null>(null)

  const frameKey = `${anchorPlane} ${scaleExp} ` +
    `${axes.right.axis}${axes.right.dir} ${axes.up.axis}${axes.up.dir} ${axes.out.axis}${axes.out.dir}`
  const anchorKey = `${anchor.x} ${anchor.y} ${anchor.z}`
  // The sphere of interest, when the zoom and the focus give one: landfalls
  // only, so it is never consulted for the port cloud.
  const sphere = anchorPlane === 0 ? interestSphere(focus, scaleExp) : null
  // Its ideaspace counterpart, the port cube: a different cube is a
  // different field, so it rides in the same key.
  const cube = portCube(anchor, anchorPlane, scaleExp)
  const sphereKey = sphere
    ? `${sphere.height} ${sphere.centre.x} ${sphere.centre.y} ${sphere.centre.z}`
    : cube ? `cube ${cube.height} ${cube.base.x} ${cube.base.y} ${cube.base.z}` : ''

  useEffect(() => {
    const job = { cancelled: false }

    // A pure translation of the anchor does not invalidate the geometry:
    // the render rebases the whole cloud by originShift. Rebuild only when
    // the frame itself changed, stops arrived, or the view has drifted far
    // enough into the REACH margin that fresh content is due. This is what
    // keeps clicking a block (which re-anchors the scene on it) from
    // blanking and rebuilding the field mid-burst.
    const cur = builtRef.current
    if (cur && cur.frameKey === frameKey && cur.version === rebuildVersion && cur.sphereKey === sphereKey) {
      const drift = Math.max(
        Math.abs(cellDelta(anchor.x, cur.anchor.x, scaleExp)),
        Math.abs(cellDelta(anchor.y, cur.anchor.y, scaleExp)),
        Math.abs(cellDelta(anchor.z, cur.anchor.z, scaleExp)),
      )
      if (drift < REACH / 4) return
    }
    // Positions from another frame cannot be shown while the rebuild runs;
    // a same-frame rebuild keeps the old cloud visible (rebased) instead.
    if (cur && cur.frameKey !== frameKey) {
      builtRef.current = null
      setBuilt(null)
    }

    const index = getStopIndex()
    const wantPort = anchorPlane === 1
    // Nothing to build where the stops are not drawn (landfalls above 2^60).
    if (!stopsDrawn(anchorPlane, scaleExp)) { useHyperspace.getState().fieldDone(0, null); return }
    const budget = wantPort ? MAX_POINTS : MAX_LANDFALL_POINTS
    /**
     * The one place a build ends. Reports what reached the GPU to the store
     * on the way through (useHyperspace.field), which is what lets the
     * HYPERSPACE tag say DRAWING while the slices run and READY when they
     * stop, and what feeds the density label under the ring. `inside` is the
     * exact count of stops in the sphere, or null when there was no sphere.
     */
    const commit = (next: Built | null, inside: number | null = null): void => {
      // `inside` is not optional in spirit when a sphere is up: the density
      // label under the ring has no honest number until one arrives, so it
      // says DRAWING instead, and a commit that leaves it null strands the
      // label there for good. Every empty path passes 0, because "nothing
      // inside the ring" is a real answer and the label should say so
      // (arkinox, 2026-09-14: "still says DRAWING HYPERJUMPS forever if none
      // are visible").
      if (job.cancelled) return
      useHyperspace.getState().fieldDone(next ? next.heights.length : 0, inside)
      builtRef.current = next
      setBuilt(next)
    }
    /** DEV: an empty build says so, rather than leaving the last one standing. */
    const reportEmpty = (): void => {
      if (!import.meta.env.DEV) return
      const w = window as unknown as { __stopField?: unknown }
      w.__stopField = {
        rendered: 0, inRange: 0, threshold: 0, runTotal: 0, planeTotal: 0,
        projected: 0, permCount: index.permCount, removed: 0, cappedBy: 'empty',
        sphere: sphere ? { height: sphere.height, inside: 0, nearest: null, nearestGibsons: null } : null,
      }
    }

    if (index.size === 0 || index.permCount === 0) {
      reportEmpty()
      commit(null, sphere ? 0 : null)
      return
    }

    // The sorted view bounds the scan to rows that can possibly be in range
    // (coverageRuns), so a spawn-scale build touches a handful of rows
    // instead of cold-decoding a million to keep none of them. That cold
    // decode, measured at ~7 microseconds a row, was the six-second boot
    // freeze once the index snapshot began delivering the whole line at
    // once, and the same freeze on VIEW NEAREST STOP.
    //
    // Inside the sphere the cover is the sphere's own (ballCoverageRuns):
    // the reach box at 2^49 is the whole hemisphere, and the point of the
    // sphere is to look at a small piece of it.
    const runs = sphere
      ? ballCoverageRuns(index, sphere.centre, sphere.radius)
      : coverageRuns(index, anchor.x, anchor.y, anchor.z, scaleExp, REACH + 2)
    let runTotal = 0
    for (const [runStart, runEnd] of runs) runTotal += runEnd - runStart
    if (runTotal === 0) {
      reportEmpty()
      commit(null, sphere ? 0 : null)
      return
    }

    // Filter BEFORE decoding, and by identity, not position: a block is a
    // candidate iff its hashed height clears a threshold sized to admit
    // about twice the point budget, which keeps a dense view's decode work
    // an order of magnitude under the population; drawnSet in finish()
    // lands the budget exactly. The old every-Nth stride re-dealt the whole
    // visible sample whenever the population grew or the perm re-sorted,
    // so the crust of Earth reshuffled on every growth rebuild during the
    // sync. A height's hash never changes, so now a drawn block stays
    // drawn (sample.ts has the nesting argument). Row ids are still copied
    // out up front because a background merge may re-sort perm between
    // slices; the rows themselves never move.
    // ...and size that threshold from the population the line will END at,
    // not the one loaded so far. A loaded-sized threshold is nested (no dot
    // moves, none returns) yet still evicts, because early in a sync it
    // draws a far more generous sample than the finished line can support
    // and every later rebuild thins it. Projected, the first frame already
    // draws the final sample, so loading only ever adds dots.
    //
    // Two things have to line up for that to hold, and both are ratios of
    // counts taken over the SAME population:
    //
    //  - permCount, not the sync's progress counter, is the denominator.
    //    runTotal is counted over the sorted view, so runTotal/permCount is
    //    the fraction of the line inside this window and nothing else.
    //    sync.loaded counts rows the view has not merged yet and headers not
    //    yet appended, so dividing by it understates the projection.
    //  - the count going in is IN-PLANE. The budget buys dots on one plane;
    //    the coverage cubes hold whatever is spatially near, and at a globe
    //    view that is every landfall and almost no port, since a port's
    //    coordinate is its merkle root and lands anywhere in the 2^85 space.
    //    Sizing off the raw run total therefore admitted roughly twice the
    //    budget, and drawnSet's cap, which is sized from kept.length and so
    //    moves on every rebuild, went back to being the working decimation.
    //    That is why the crust held until the sync passed the point where
    //    kept crossed the budget and then churned at the cut boundary: the
    //    dots well inside the cut stayed, the ones near it did not.
    //
    // Counting the plane costs one byte read per row and no coordinate
    // decode, which is why it can afford to run before the hash filter.
    // The port cube's own run, exact (cubeRun), and how many ports it holds.
    // Its rows are the cube's candidates and are left out of the open
    // sample below, which goes on drawing the ports around the cube.
    const cubeSpan: [number, number] = cube ? cubeRun(index, anchor.x, anchor.y, anchor.z, cube.height) : [0, 0]
    const inCube = (pos: number): boolean => pos >= cubeSpan[0] && pos < cubeSpan[1]
    let cubeTotal = 0
    for (let pos = cubeSpan[0]; pos < cubeSpan[1]; pos++) {
      if (kindIsPort(index, index.perm[pos])) cubeTotal++
    }
    let planeTotal = 0
    for (const [runStart, runEnd] of runs) {
      for (let pos = runStart; pos < runEnd; pos++) {
        if (inCube(pos)) continue
        if (kindIsPort(index, index.perm[pos]) === wantPort) planeTotal++
      }
    }
    planeTotal += cubeTotal
    if (planeTotal === 0) {
      reportEmpty()
      commit(null, sphere ? 0 : null)
      return
    }
    const total = useHyperspace.getState().sync.total
    const projected = projectedPopulation(planeTotal, index.permCount, total)
    const threshold = sphere ? ADMIT_ALL : sampleThreshold(projected - (cube ? projectedPopulation(cubeTotal, index.permCount, total) : 0), budget)
    const rows: number[] = []
    for (const [runStart, runEnd] of runs) {
      for (let pos = runStart; pos < runEnd; pos++) {
        if (inCube(pos)) continue
        const row = index.perm[pos]
        // The kind byte IS the plane bit. Matching it here shows one cloud
        // instead of superimposing two unrelated ones, and keeps the sample
        // sized against the population it is actually drawn from.
        if (kindIsPort(index, row) !== wantPort) continue
        if (hashHeight(heightAt(index, row)) < threshold) rows.push(row)
      }
    }
    // The cube's candidates after the open sample's, so `rows` from
    // `outside` on are the cube's. All of them when the cube holds no more
    // than the budget; otherwise the identity prefilter sized to the cube,
    // exactly as the open view sizes it, and drawnSet lands the budget.
    const outside = rows.length
    if (cube) {
      const cubeThreshold = cubeTotal <= SPHERE_MAX_POINTS
        ? ADMIT_ALL
        : sampleThreshold(projectedPopulation(cubeTotal, index.permCount, total), SPHERE_MAX_POINTS)
      for (let pos = cubeSpan[0]; pos < cubeSpan[1]; pos++) {
        const row = index.perm[pos]
        if (!kindIsPort(index, row)) continue
        if (hashHeight(heightAt(index, row)) < cubeThreshold) rows.push(row)
      }
    }
    const w = rows.length

    const origin = alignedOrigin(anchor, scaleExp)
    // At occupancy zooms (cells of about a meter and finer) the handful of
    // stops in range render from their EXACT coordinates, snapped to their
    // cells like the avatar: the float shortcut's nanometer error is tens
    // of gibsons, which at these zooms put the dot for the block you are
    // standing on visibly beside you. The coverage cull guarantees the
    // exact decimal derivations stay countable on one hand here.
    const occupancy = scaleExp <= OCCUPANCY_SCALE_MAX
    const kept: number[] = []
    const centres: number[] = []
    /** Parallel to kept inside the sphere: exact squared distance from its centre. */
    const d2s: bigint[] = []
    /** Parallel to kept: whether the row is one of the port cube's candidates. */
    const keptInCube: boolean[] = []
    const sphereR2 = sphere ? sphere.radius * sphere.radius : 0n
    let i = 0

    const finish = (): void => {
      if (kept.length === 0) {
        reportEmpty()
        commit(null, sphere ? 0 : null)
        return
      }
      // The drawn set, by identity. With the threshold sized from the
      // projected in-plane population this is a safety cap on the GPU, not
      // the working decimation, so it gets headroom: the threshold targets
      // the budget in EXPECTATION, and a sample of a few thousand out of
      // half a million lands a percent either side of it. Capping at exactly
      // the budget would trim that ordinary overshoot, and because the trim
      // is sized from kept.length it moves on every rebuild, which is the
      // reshuffle again for the dots nearest the cut. Ten percent of slack
      // is many sigma of sampling noise and still bounds the buffer.
      const keptHeights = kept.map((row) => heightAt(index, row))
      // Inside the sphere the candidates ARE the geometric cull, so drawnSet
      // at the port budget is the whole decimation, exact and nested
      // (interest.ts), with the nearest stop riding on top of it.
      let draw: Set<number>
      let nearest: Built['nearest'] = null
      let cubeDrawn = 0
      if (sphere) {
        const sel = sphereSelection(keptHeights, d2s, SPHERE_MAX_POINTS)
        draw = sel.drawn
        if (sel.nearest) nearest = { height: sel.nearest.height, distance: isqrt(sel.nearest.d2) }
      } else if (cube) {
        // Two samples, each nested in its own candidates: the open view's
        // around the cube, and the cube's own at the sphere's budget.
        const outsideHeights: number[] = []
        const cubeHeights: number[] = []
        for (let k = 0; k < kept.length; k++) (keptInCube[k] ? cubeHeights : outsideHeights).push(keptHeights[k])
        const sel = cubeSelection(outsideHeights, cubeHeights, Math.ceil(budget * HARD_CAP_SLACK), SPHERE_MAX_POINTS)
        draw = sel.drawn
        cubeDrawn = sel.cubeDrawn
      } else {
        draw = drawnSet(keptHeights, Math.ceil(budget * HARD_CAP_SLACK))
      }
      const count = draw.size
      const positions = new Float32Array(count * 3)
      const colors = new Float32Array(count * 3)
      const heights: number[] = new Array(count)
      // The open globe's dots are stored smallest identity hash first (earthDots.ts priorityOrder), so drawing the
      // first n of them on a tiny planet is always the same n dots (the draw range, set each frame below).
      let order: number[] = []
      for (let k = 0; k < kept.length; k++) if (draw.has(keptHeights[k])) order.push(k)
      if (!wantPort && !sphere) {
        const byPriority = priorityOrder(order.map((k) => keptHeights[k]))
        order = byPriority.map((j) => order[j])
      }
      let v = 0
      for (const k of order) {
        positions[v * 3] = centres[k * 3]
        positions[v * 3 + 1] = centres[k * 3 + 1]
        positions[v * 3 + 2] = centres[k * 3 + 2]
        // One plane per build, so the plane says the colour.
        const col = wantPort ? PORT_COLOR : LANDFALL_COLOR
        colors[v * 3] = col.r
        colors[v * 3 + 1] = col.g
        colors[v * 3 + 2] = col.b
        heights[v] = keptHeights[k]
        v++
      }
      const geometry = new BufferGeometry()
      geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
      geometry.setAttribute('color', new Float32BufferAttribute(colors, 3))
      // Same dev hook style as ShaderPointField: lets the browser harness
      // read what actually reached the GPU, decimation factor included.
      if (import.meta.env.DEV) {
        // Churn is the whole point of the sampler, so measure it rather than
        // eyeball it: a stable field evicts nothing, and any non-zero
        // `removed` here is a dot that was drawn and then taken away.
        // Only the sample's own churn counts: the same frame over the same
        // line. A line still syncing grows between rebuilds and rightly adds
        // and swaps stops; counting that reported "evicted 1 of 1" on every
        // view while the line synced (2026-10-15). The nearest port is drawn
        // apart from the field (NearestPort), so it is never in the set.
        const prev = lastDrawn
        let removed = 0
        const drawKey = `${frameKey} | ${sphereKey} | ${index.size}`
        if (prev && prev.frameKey === drawKey) for (const h of prev.set) if (!draw.has(h)) removed++
        lastDrawn = { frameKey: drawKey, set: draw }
        const w = window as unknown as { __stopField?: unknown; __stopFieldLog?: unknown[] }
        const entry = {
          rendered: count, inRange: kept.length, threshold, runTotal,
          planeTotal, projected, permCount: index.permCount, total, removed,
          cappedBy: kept.length > budget * HARD_CAP_SLACK ? 'cap' : 'threshold',
          sphere: sphere
            ? { height: sphere.height, inside: kept.length, nearest: nearest?.height ?? null, nearestGibsons: nearest?.distance.toString() ?? null }
            : null,
          cube: cube
            ? { height: cube.height, inside: cubeTotal, drawn: cubeDrawn }
            : null,
        }
        w.__stopField = entry
        const log = (w.__stopFieldLog ??= []) as unknown[]
        log.push(entry)
        if (removed > 0) console.warn(`[stopField] rebuild evicted ${removed} of ${prev?.set.size ?? 0} sampled dots`, entry)
      }
      // The cube's label, centred under it: the cube's middle, half a side down the screen.
      let cubeLabel: Built['cubeLabel'] = null
      if (cube) {
        const half = cube.height >= 85 ? 1n << 84n : 1n << BigInt(cube.height - 1)
        const mid = pointCentre({ x: cube.base.x + half, y: cube.base.y + half, z: cube.base.z + half }, origin, scaleExp, axes)
        const halfCells = 2 ** (Math.min(85, cube.height) - 1 - scaleExp)
        const text = portCubeLabel(cubeDrawn, cubeTotal, cube.height)
        if (text) cubeLabel = { text, at: [mid[0], mid[1] - halfCells - 0.6, mid[2]] }
      }
      commit({
        geometry,
        heights,
        origin,
        anchor: { ...anchor },
        frameKey,
        version: rebuildVersion,
        sphereKey,
        nearest,
        cubeLabel,
      }, sphere ? kept.length : null)
    }

    // Chip away between frames. The first slice runs synchronously, so the
    // common case after the coverage cull (a small view) commits in the same
    // React flush as the clear above and never flickers through an empty
    // frame.
    const slice = (): void => {
      if (job.cancelled) return
      const t0 = performance.now()
      while (i < w) {
        const batchEnd = Math.min(w, i + 1024)
        for (; i < batchEnd; i++) {
          const row = rows[i]
          const d = occupancy ? coordToXyz(stopCoordExact(stopAt(index, row))) : xyzAt(index, row)
          // The sphere's cull, exact: bigint squared distance against the
          // bigint squared radius, on the coordinate the placement itself
          // uses (the index's nanometer-true shortcut, or the decimal
          // derivation at occupancy zooms). Kept for the nearest pick.
          let d2 = 0n
          if (sphere) {
            d2 = sphereDistance2(sphere, d.x, d.y, d.z)
            if (d2 > sphereR2) continue
          }
          const c = occupancy ? cellCentre(d, origin, scaleExp, axes) : pointCentre(d, origin, scaleExp, axes)
          if (Math.abs(c[0]) > REACH || Math.abs(c[1]) > REACH || Math.abs(c[2]) > REACH) continue
          kept.push(row)
          centres.push(c[0], c[1], c[2])
          if (sphere) d2s.push(d2)
          keptInCube.push(i >= outside)
        }
        if (performance.now() - t0 >= SLICE_MS) {
          setTimeout(slice, 0)
          return
        }
      }
      finish()
    }
    // One flag flip per rebuild, not one per slice: the cloud on screen is
    // incomplete from here until commit.
    useHyperspace.getState().fieldBuilding()
    slice()

    // Cancelling is not finishing, so the flag has to come down here: the
    // successor may look at the drift and decide there is nothing to do, in
    // which case nobody would ever call commit and the tag would read
    // DRAWING forever. A successor that does rebuild raises it again
    // immediately, so the tag never flickers.
    return () => { job.cancelled = true; useHyperspace.getState().fieldSettled() }
    // The spatial deps ride in the keys on purpose: listing the objects too
    // would re-run the build on identity changes that changed nothing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rebuildVersion, frameKey, anchorKey, sphereKey])

  // GPU buffers are not garbage collected; release each one when replaced.
  useEffect(() => () => { built?.geometry.dispose() }, [built])

  // Points raycast by distance-to-ray, and the default threshold of 1 render
  // unit makes a click grab dots half a screen away. Scoped to this
  // component's lifetime and restored on unmount, because the raycaster is
  // shared by everything clickable in the Canvas.
  const raycaster = useThree((s) => s.raycaster)
  const screenHeight = useThree((s) => s.size.height)
  const dotRaycast = useMemo(() => fingerPick(screenHeight, fingerInput, earthNow), [screenHeight])
  // Earth in this frame's render space: the open globe's dot sizes, and the cap on the marks over a dot.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const globe = useMemo(() => earthInRender(anchor, scaleExp, anchorPlane, axes), [anchorKey, scaleExp, anchorPlane, axes])
  /**
   * What the last frame measured on screen: the planet's radius (CSS px; infinite with no planet), and on the open
   * globe how many dots are drawn and how far apart they lie. Read by the raycast at a tap and by the marks.
   */
  const onScreen = useRef({ radiusPx: Infinity, drawn: 0, spacingPx: Infinity, dotPx: SPHERE_DOT_PX })
  const inSphere = useRef(false)
  inSphere.current = sphere !== null
  // Earth's landfalls take a tap by their own rule (earthDots.ts): none while they crowd the open globe, a finger
  // across 44 px in the sphere of interest, a mouse within 3 px of the dot.
  const landfallRaycast = useMemo(
    () => fingerPick(
      screenHeight, fingerInput, earthNow,
      () => landfallFingerReachPx(inSphere.current),
      () => earthDotsStandDown(inSphere.current, onScreen.current.spacingPx),
      () => landfallMouseReachPx(onScreen.current.dotPx),
    ),
    [screenHeight],
  )
  const fieldPoints = useRef<Points>(null)
  const fieldMaterial = useRef<PointsMaterial>(null)
  const markMaterial = useRef<PointsMaterial>(null)
  const markPoints = useRef<Points>(null)
  // The destination's dot is wider than the horizon solid is deep, and a dot is drawn at its centre's depth: at the
  // limb the solid cut it. Drawn whole on the near side, hidden past it (horizonMarks.ts).
  const horizon = useHorizonTest(axes)
  const openGlobe = anchorPlane === 0 && sphere === null
  // Sized on screen every frame (owner item 13, 2026-12-10): a dot on the open globe is 1/60 of the planet's radius
  // there, 1 px to 3 px, and a tiny planet draws only its first dots by identity priority (the build's order), so they
  // cover at most a quarter of its disc; the destination's dot is never wider than the planet's radius.
  useFrame(({ camera, size }) => {
    // First, so a dot left drawn over the solid gets its depth test back wherever the solid is not drawn.
    const markDot = markPoints.current
    const markPos = markDot?.geometry.getAttribute('position')
    if (markDot && markPos && markPos.count > 0) {
      horizon.look(camera.position)
      drawOverHorizon(markDot, horizon.nearSide(markDotAt.fromBufferAttribute(markPos, 0).applyMatrix4(markDot.matrixWorld), wasNear(markDot)))
    }
    const m = onScreen.current
    const cam = camera as PerspectiveCamera
    if (!globe || !cam.isPerspectiveCamera) {
      m.radiusPx = Infinity
      m.spacingPx = Infinity
      m.dotPx = landfallDotPx(sphere !== null, scaleExp, Infinity)
      return
    }
    const [cx, cy, cz] = globe.centre
    const distance = Math.hypot(camera.position.x - cx, camera.position.y - cy, camera.position.z - cz)
    m.radiusPx = planetRadiusPx(globe.radius, distance, projScaleOf(size.height, cam.fov))
    m.dotPx = landfallDotPx(sphere !== null, scaleExp, m.radiusPx)
    const mark = markMaterial.current
    if (mark) mark.size = capToPlanet(MARK_DOT_PX, m.radiusPx) * dpr
    const pts = fieldPoints.current
    const mat = fieldMaterial.current
    if (!openGlobe || !pts || !mat) {
      m.spacingPx = Infinity
      return
    }
    const dot = earthDotPx(m.radiusPx)
    m.drawn = earthDotsDrawn(pts.geometry.getAttribute('position')?.count ?? 0, m.radiusPx, dot)
    m.spacingPx = earthDotSpacingPx(m.drawn, m.radiusPx)
    mat.size = dot * dpr
    pts.geometry.setDrawRange(0, m.drawn)
  })
  useEffect(() => {
    const prev = raycaster.params.Points.threshold
    raycaster.params.Points.threshold = PICK_THRESHOLD
    return () => { raycaster.params.Points.threshold = prev }
  }, [raycaster])

  // The chosen destination, re-marked in ACCENT. Found by height rather than
  // by identity because the destination can outlive a geometry rebuild.
  const highlight = useMemo(
    () => (built && destination !== null ? vertexOf(built, destination) : null),
    [built, destination],
  )
  const highlightGeometry = usePointGeometry(highlight)

  // The landfall nearest the sphere's centre: a marker over its own dot,
  // never a second dot (sphereSelection), and its name and distance.
  const nearestAt = useMemo(
    () => (built && built.nearest ? vertexOf(built, built.nearest.height) : null),
    [built],
  )
  // In ideaspace, the port nearest the view by straight-line distance
  // (station.ts nearestPortToView): found once per view, and drawn apart from
  // the field, so a view whose nearest port changes (above about 2^79, nearly
  // every step) moves the marker, never rebuilds the field (review of #585).
  const portNear = useMemo(
    () => (cube !== null && stopsDrawn(anchorPlane, scaleExp) ? nearestPortToView(getStopIndex(), anchor) : null),
    // The anchor rides in its key; the cube follows the anchor, plane and zoom.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [anchorKey, anchorPlane, scaleExp, cube !== null, rebuildVersion],
  )
  // Where it is in the frame on screen: against the current origin, as the
  // rebased field is, and nowhere when it is off the grid.
  const portNearAt = useMemo((): [number, number, number] | null => {
    if (!portNear) return null
    const origin = alignedOrigin(anchor, scaleExp)
    const c = scaleExp <= OCCUPANCY_SCALE_MAX ? cellCentre(portNear.at, origin, scaleExp, axes) : pointCentre(portNear.at, origin, scaleExp, axes)
    return Math.abs(c[0]) <= REACH && Math.abs(c[1]) <= REACH && Math.abs(c[2]) <= REACH ? c : null
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [portNear, anchorKey, scaleExp, axes])
  // The sample may have left it out: then it gets a dot of its own, clickable like the field's.
  const portNearSampled = !!portNear && !!built && built.heights.includes(portNear.stop.height)
  const portNearDot = usePointGeometry(portNearAt && !portNearSampled ? portNearAt : null)
  const portNearPicked = usePointGeometry(portNearAt && !portNearSampled && destination === portNear?.stop.height ? portNearAt : null)
  // Published for StopCubes, which leaves this stop to the NEAREST cube.
  const nearestHeight = built && built.frameKey === frameKey && stopsDrawn(anchorPlane, scaleExp)
    ? built.nearest?.height ?? (portNearAt ? portNear?.stop.height ?? null : null)
    : null
  useEffect(() => { useStopMarks.getState().setNearest(nearestHeight) }, [nearestHeight])
  useEffect(() => () => useStopMarks.getState().setNearest(null), [])

  if (!built || built.frameKey !== frameKey) return null
  if (!stopsDrawn(anchorPlane, scaleExp)) return null
  const portView = anchorPlane === 1
  // Rebase the cloud into the current frame: a re-anchor is a change of
  // origin, not of where the stops are.
  const rebase = originShift(built.origin, alignedOrigin(anchor, scaleExp), scaleExp, axes)

  // The NEAREST landfall's cube: twice its dot, never wider than the planet's radius on screen (owner, 2026-12-10).
  const landfallCubePx = markCubePx(landfallDotPx(true, scaleExp, Infinity), Infinity)
  const nearestCubePx = (): number => capToPlanet(landfallCubePx, onScreen.current.radiusPx)

  const pick = (e: ThreeEvent<MouseEvent>): void => {
    // An orbit-drag that happens to end on a dot is not a tap.
    if (e.delta > TAP_SLOP_PX) return
    // Points raycasting returns every dot within the threshold, sorted by
    // distance along the ray, so the event's own index is whichever
    // qualifying dot sits closest to the CAMERA. On the crowded landfall
    // shell that is routinely a neighbour of the dot under the pointer; the
    // dot the user means is the one nearest the ray itself.
    const bestIndex = nearestDot(e.intersections, e.eventObject)
    if (bestIndex === undefined) return
    const height = built.heights[bestIndex]
    if (height === undefined) return
    // A star, a coin or a message under the same tap has it (owner, 2026-12-10): leave the event to travel on to it.
    if (opensUnderTap(e.intersections, e.ray, globe)) return
    e.stopPropagation()
    markSceneTapHandled()
    selectStopInScene(height)
  }

  const pickNearest = (e: ThreeEvent<MouseEvent>): void => {
    if (e.delta > TAP_SLOP_PX || !portNear) return
    e.stopPropagation()
    markSceneTapHandled()
    selectStopInScene(portNear.stop.height)
  }

  return (
    <>
    <group position={rebase}>
      <points ref={fieldPoints} geometry={built.geometry} onClick={pick} raycast={portView ? dotRaycast : landfallRaycast} frustumCulled={false} userData={{ tapPriority: STOP_TAP }}>
        {/*
          Every dot is sized on screen (sizeAttenuation off). Ports: 3 px,
          like the terrain dust, so the cloud reads at every zoom instead of
          vanishing with distance. Landfalls on the open globe: 1/60 of the
          planet's radius on screen, 1 px to 3 px, set every frame above
          (earthDots.ts; owner item 13, 2026-12-10). They were world-sized,
          tuned through a desktop's 55 degree lens, and a phone's 120 degrees
          drew the planet a third the size under dots of the same size: a
          solid orange ball at 2^52. Inside a sphere of interest the field is
          a handful of navigation targets rather than a crust, a little
          larger, so every stop in the ring reads the same whatever its
          depth: 3 px at 2^49, where the open globe's cap hands over, rising
          to 5 px by 2^46 (interest.sphereDotScale), so zooming in never
          shrinks a dot. toneMapped and fog both off for the BlackSun
          reason: these colors are the encoding, and half the field sits
          beyond where the scene fog has already gone to black.
        */}
        <pointsMaterial
          ref={fieldMaterial}
          vertexColors
          size={(portView ? 3 : landfallDotPx(sphere !== null, scaleExp, onScreen.current.radiusPx)) * dpr}
          sizeAttenuation={false}
          transparent
          opacity={0.95}
          depthWrite={false}
          toneMapped={false}
          fog={false}
        />
      </points>
      {highlightGeometry && (
        <points ref={markPoints} geometry={highlightGeometry} frustumCulled={false}>
          {/* No click handler: a click on the marker should fall through to
              the dot beneath it rather than re-picking by a foreign index.
              Never wider than the planet's radius on screen (set every frame). */}
          <pointsMaterial
            ref={markMaterial}
            color={ACCENT}
            size={capToPlanet(MARK_DOT_PX, onScreen.current.radiusPx) * dpr}
            sizeAttenuation={false}
            transparent
            opacity={0.9}
            depthWrite={false}
            toneMapped={false}
            fog={false}
          />
        </points>
      )}
      {built.cubeLabel && (
        <WorldLabel text={built.cubeLabel.text} color={ACCENT} at={built.cubeLabel.at} px={11} opacity={0.9} align="center" />
      )}
      {nearestAt && built.nearest && (
        <>
          <NearestCube at={nearestAt} gibson={2 ** -scaleExp} axes={axes} px={nearestCubePx} />
          <WorldLabel
            text={`NEAREST · BLOCK ${built.nearest.height} · ${formatDistance(built.nearest.distance)}`}
            color={ACCENT}
            at={nearestAt}
            clear={{ trueSide: 2 ** -scaleExp * 0.5, minPx: landfallCubePx }}
            align="center"
            px={10}
            opacity={0.95}
          />
        </>
      )}
    </group>
    {/* The port nearest the view: in the current frame, outside the rebased field. */}
    {portNear && portNearAt && (
      <>
        {portNearDot && (
          // STOP_TAP: a shard the port stands in leaves it the tap (TapTarget stopTakesTap).
          <points geometry={portNearDot} onClick={pickNearest} raycast={dotRaycast} frustumCulled={false} userData={{ tapPriority: STOP_TAP }}>
            <pointsMaterial color={PORT_COLOR} size={3 * dpr} sizeAttenuation={false} transparent opacity={0.95} depthWrite={false} toneMapped={false} fog={false} />
          </points>
        )}
        {portNearPicked && (
          <points geometry={portNearPicked} frustumCulled={false}>
            <pointsMaterial color={ACCENT} size={9 * dpr} sizeAttenuation={false} transparent opacity={0.9} depthWrite={false} toneMapped={false} fog={false} />
          </points>
        )}
        <NearestCube at={portNearAt} gibson={2 ** -scaleExp} axes={axes} />
        <WorldLabel
          text={`NEAREST · BLOCK ${portNear.stop.height} · ${formatDistance(portNear.distance)}`}
          color={ACCENT}
          at={portNearAt}
          clear={{ trueSide: 2 ** -scaleExp * 0.5, minPx: FLEET_CUBE_PX }}
          align="center"
          px={10}
          opacity={0.95}
        />
      </>
    )}
    </>
  )
}
