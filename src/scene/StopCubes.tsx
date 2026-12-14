/**
 * StopCubes.tsx - the hyperjumps themselves, drawn the way v1 drew them: a
 * bright yellow rotating cube, one gibson along each edge.
 *
 * The StopField's points say "there are stops over there"; a cube says "you
 * are AT a stop". One gibson is 2^-scaleExp render cells, so the cube is only
 * honestly visible near gibson scale; smaller than that it is held at a fixed
 * size ON SCREEN (lib/markerSize.ts), so a stop you have flown to never
 * vanishes into a subpixel and never swells into a billboard at 2^84, where a
 * floor in cells used to fill the view (arkinox, 2026-10-15). With Earth
 * framed whole (coarser than 2^49) the destination's size is twice the
 * hyperjump dot it marks, never wider than the planet's radius on screen
 * (lib/hyperspace/earthDots.ts destCubePx; owner, 2026-12-10).
 *
 * At small scales (2^33 and finer) a block is a cube one cell across, never
 * under one gibson (lib/hyperspace/blockCube.ts; owner, 2026-12-11): the
 * selected block, however it was selected (a tap in the scene, the scrubber, a
 * destination), bright yellow, glowing and spinning; every other block near
 * gold, still and unlit by the bloom, the same size. In a wide view, where one
 * cell is under 16 px on screen, the cube is held at 16 px instead, the
 * selected block's marker. Coarser than the cells, the blocks keep the look
 * they had: the selected one the yellow marker, the fleet its orange one.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { markSceneTapHandled } from '../hooks/useCanvasTap'
// TAP_SLOP_PX: a block keeps the tap a shard round it leaves it (TapTarget stopTakesTap), and the canvas's own.
import { STOP_TAP, TAP_SLOP_PX } from './TapTarget'
import { useFrame, useThree, type ThreeEvent } from '@react-three/fiber'
import { Group, Mesh, NormalBlending, Vector3, type MeshBasicMaterial, type Object3D, type PerspectiveCamera } from 'three'
import { xyzToCoord } from 'cyberspace-core'
import { GRID_RADIUS, markerCentre, type ViewAxes } from '../lib/space'
import { alignedOrigin, useCyberspace } from '../store/useCyberspace'
import { getStopByHeight, getStopIndex, useHyperspace } from '../store/useHyperspace'
import { nearestStops } from '../lib/hyperspace/station'
import { LANDFALL_DETAIL_SCALE_MAX, stopsDrawn, type Stop } from '../lib/hyperspace/stops'
import { selectStopInScene, stopPlane, stopPosition } from '../hud/HyperspacePanel'
import { WorldLabel } from './WorldLabel'
import { DEST_CUBE_PX, FLEET_CUBE_PX, markerSide, projScaleOf } from '../lib/markerSize'
import { BLOCK_CUBE_MIN_PX, BLOCK_CUBE_SCALE_MAX, blockCubeShown, blockCubeSide } from '../lib/hyperspace/blockCube'
import { selectedBlockOf } from '../hud/LineScrubber'
import { CRISP_LINE_BLEND } from './shardFaces'
import { destCubePx, planetRadiusPx } from '../lib/hyperspace/earthDots'
import { earthInRender } from './Earth'
import { useStopMarks } from '../store/useStopMarks'
import { useDrawReach } from './buildZoom'
import { blockRaycast, blockReachPx, nearerBlockUnder, reachYields } from './blockTap'
import { behindEarth } from '../lib/earthBody'
import { earthOccluderOn } from '../lib/earthSurface'
import { fingerInput } from '../hooks/useFingerInput'

/** The fleet: toned-down bitcoin orange. Only the chosen destination gets
 * v1's bright HYPERJUMP yellow, glowing and spinning, so one cube in the
 * scene means "this is where you are going" and nothing else competes. */
const CUBE_COLOR = '#f7931a'
const DEST_COLOR = '#ffff00'
/** The selected cube over the planet draws after the see-through layers round it, the landfall dots among them. */
const PICKED_OVER_ORDER = 2
/** A block that is not selected, drawn as its cell-sized cube at small scales: gold, still, and no glow (owner,
 * 2026-12-11: "a more golden, non-glowing cube that isnt rotating, but still the same size"). */
const GOLD_COLOR = '#d4a017'
/** At most this many cubes; the point field carries the rest. */
const MAX_CUBES = 24
/** The anti-clump filter's floor on a cube's footprint, in cells (only the filter; drawn size is in pixels). */
const MIN_CELLS = 0.15
/** How long a fleet cube takes to fade in, in seconds. They used to pop:
 * the anti-clump filter releases them as you zoom, and a cube appearing
 * from nothing read as an event rather than a neighbour coming into view. */
const FADE_SECONDS = 0.3
/** The fleet's resting opacity. */
const FLEET_OPACITY = 0.75
const REACH = GRID_RADIUS * 8

/**
 * Size a cube from its own depth: one cell, never under a gibson, while that
 * is shown (lib/hyperspace/blockCube.ts), and otherwise the marker held at
 * `px` on screen (lib/markerSize.ts). Says which. Allocation-free, for useFrame.
 */
function fitCube(
  child: { getWorldPosition: (v: Vector3) => Vector3; scale: Vector3 },
  eye: Vector3, scratch: Vector3, scaleExp: number, trueSide: number, px: number, projScale: number,
): boolean {
  const depth = eye.distanceTo(child.getWorldPosition(scratch))
  const cube = blockCubeShown(scaleExp, depth, projScale)
  child.scale.setScalar(cube ? blockCubeSide(scaleExp) : markerSide(trueSide, px, depth, projScale))
  return cube
}

/** The gold cube's blend: its colour written with no alpha, so the bloom passes it by (shardFaces.ts). */
const GOLD_BLEND = CRISP_LINE_BLEND
/** The fleet marker's own blend, as it always was. */
const FLEET_BLEND = { blending: NormalBlending } as const

/**
 * A tap on a block's cube (its own faces or the wider net, blockTap.ts): selects the block, unless the press travelled
 * past the tap slop (a drag), another block under the same tap lies nearer the ray on screen (that one has it), or the
 * cube was met only by its reach and another target claims the tap (a coin, a star, a shard round the block: theirs).
 */
function tapCube(e: ThreeEvent<MouseEvent>, height: number): void {
  if (e.delta > TAP_SLOP_PX) return
  const own = e.intersections.find((i) => i.object === e.object)
  if (nearerBlockUnder(e.intersections, e.object, own)) return
  if (reachYields(e.intersections, e.object, own, e.ray)) return
  e.stopPropagation()
  markSceneTapHandled()
  selectStopInScene(height)
}

export function StopCubes({ axes }: { axes: ViewAxes }): JSX.Element | null {
  const anchor = useCyberspace((s) => s.anchor)
  const anchorPlane = useCyberspace((s) => s.anchorPlane)
  const scaleExp = useCyberspace((s) => s.scaleExp)
  const indexVersion = useHyperspace((s) => s.indexVersion)
  const scrubHeight = useHyperspace((s) => s.scrubHeight)
  const destination = useHyperspace((s) => s.destination)
  // StopField's NEAREST cube stands where that stop is; the fleet leaves it be, but at small scales.
  const nearestMarked = useStopMarks((s) => s.nearest)
  // The block selected by a tap in the scene: the one the HYPERSPACE chip names (LineScrubber BlockHyperspaceLine).
  const viewed = useHyperspace((s) => (s.viewOwned ? s.viewedStop : null))
  const selected = useCyberspace((s) => selectedBlockOf(viewed !== null, viewed, s.focus, s.cursor, s.anchorPlane))
  // At 2^33 and finer, every block near is a cube of the selected block's size (lib/hyperspace/blockCube.ts).
  const cellCubes = scaleExp <= BLOCK_CUBE_SCALE_MAX
  // With Earth framed whole the selected cube is twice the hyperjump dot it marks (1/60 of the planet's radius on
  // screen), never wider than that radius (owner, 2026-12-10); at 2^49 and finer, DEST_CUBE_PX as everywhere else.
  const globe = useMemo(() => earthInRender(anchor, scaleExp, anchorPlane, axes), [anchor, scaleExp, anchorPlane, axes])

  // As far as the fog's end needs (buildZoom.ts).
  const reach = useDrawReach((s) => Math.max(REACH, s.reach))
  const cubes = useMemo(() => {
    void indexVersion
    const index = getStopIndex()
    if (index.size === 0) return []
    if (!stopsDrawn(anchorPlane, scaleExp)) return []
    // On the landfall shell, far enough out, a cube is worse than nothing: it
    // is floored at MIN_CELLS to stay visible, and by 2^60 that floor is wider
    // than Earth itself, so the thing marking a place on the planet swallows
    // the planet. The field's dots carry the crust there, and the destination
    // keeps its own fixed-size accent marker in StopField, so nothing is lost
    // by standing the cubes down. Ideaspace is untouched: ports are sparse
    // landmarks in a volume and earn a cube at every zoom.
    if (anchorPlane === 0 && scaleExp > LANDFALL_DETAIL_SCALE_MAX) return []
    const origin = alignedOrigin(anchor, scaleExp)
    const anchorCoord = xyzToCoord(anchor.x, anchor.y, anchor.z, anchorPlane)
    const candidates: Stop[] = []
    const seen = new Set<number>()
    const consider = (stop: Stop | undefined): void => {
      if (!stop || seen.has(stop.height)) return
      seen.add(stop.height)
      candidates.push(stop)
    }
    // The stop being viewed, the chosen destination and the selected block always get a cube.
    consider(scrubHeight !== null ? getStopByHeight(scrubHeight) : undefined)
    consider(destination !== null ? getStopByHeight(destination) : undefined)
    consider(selected !== null ? getStopByHeight(selected) : undefined)
    // The nearest-stop fleet exists for ideaspace, where ports are sparse
    // landmarks worth making solid and clickable. On the landfall shell the
    // dots ARE the landmarks, and a fleet keyed on the anchor just trails
    // the selection around the globe; only the viewed stop and the
    // destination earn a marker there. At small scales every block near is
    // a gold cube in either plane (owner, 2026-12-11).
    if (anchorPlane === 1 || cellCubes) {
      for (const near of nearestStops(index, anchorCoord, MAX_CUBES * 2)) consider(near.stop)
    }

    // unnumbered: a block that gets a cube only at small scales, and then no number over it: a landfall's (the dots carry
    // the shell) and the NEAREST stop's (StopField's own marker and name stand there).
    const out: Array<{ stop: Stop; centre: [number, number, number]; unnumbered: boolean }> = []
    // A cube that would sit against one already placed adds nothing but
    // clutter: the point field already says stops are there, and a clump of
    // cubes around the selection reads as selection spill. The viewed stop
    // and the destination are considered first, so the fleet yields to them,
    // never the other way around.
    const minSep = Math.max(2 ** -scaleExp, MIN_CELLS) * 2.5
    const minSep2 = minSep * minSep
    for (const stop of candidates) {
      if (out.length >= MAX_CUBES) break
      if (stopPlane(stop) !== anchorPlane) continue
      const picked = stop.height === destination || stop.height === scrubHeight || stop.height === selected
      const unnumbered = !picked && (anchorPlane === 0 || stop.height === nearestMarked)
      if (unnumbered && !cellCubes) continue
      const centre = markerCentre(stopPosition(stop), origin, scaleExp, axes)
      if (Math.abs(centre[0]) > reach || Math.abs(centre[1]) > reach || Math.abs(centre[2]) > reach) continue
      let crowded = false
      for (const o of out) {
        const dx = centre[0] - o.centre[0]
        const dy = centre[1] - o.centre[1]
        const dz = centre[2] - o.centre[2]
        if (dx * dx + dy * dy + dz * dz < minSep2) {
          crowded = true
          break
        }
      }
      if (crowded) continue
      out.push({ stop, centre, unnumbered })
    }
    return out
  }, [indexVersion, anchor, anchorPlane, scaleExp, axes, scrubHeight, destination, selected, nearestMarked, reach, cellCubes])

  // A cube takes a tap within a fingertip of its middle on screen (blockTap.ts; owner, 2026-12-13: "its hard to tap on a
  // block because the plane-based tapping takes over"), never through Earth, and leaves it to a block nearer the ray.
  const screenHeight = useThree((s) => s.size.height)
  const globeRef = useRef(globe)
  globeRef.current = globe
  const cubeRaycast = useMemo(() => blockRaycast(() => screenHeight, () => blockReachPx(fingerInput()), () => globeRef.current), [screenHeight])

  // Behind the planet, a block shows nothing, its name included, until you orbit round to it (owner, 2026-12-13: "i
  // shouldnt be able to see blocks that are occluded by the wgs84"). The planet's depth hides most of a cube there
  // (Earth.tsx); this hides all of it, the part a big marker reaching over the limb kept too, and its label, which is
  // lifted clear of it on screen (WorldLabel occluder). The same test the tap net asks (blockRaycast).
  // From 2^40 up, where the planet has a far side its depth hides (the globe, or the ground's patch: earthOccluderOn).
  const occludes = earthOccluderOn(scaleExp)
  const occludesRef = useRef(occludes)
  occludesRef.current = occludes
  const occluder = useCallback(() => (occludesRef.current ? globeRef.current : null), [])
  const seen = useMemo(() => new Vector3(), [])
  const hideBehindEarth = (o: Object3D, eye: Vector3): void => {
    const gl = occluder()
    if (gl !== null) o.getWorldPosition(seen)
    const hidden = gl !== null && behindEarth(gl, eye.x, eye.y, eye.z, seen.x, seen.y, seen.z)
    if (o.visible === hidden) o.visible = !hidden
  }
  const spin = useRef<Group>(null)
  const fleet = useRef<Group>(null)
  // When each fleet cube first appeared, by height, for the fade-in. Kept
  // outside React state: it changes every frame while a cube fades and
  // nothing but the material needs to know.
  const born = useRef(new Map<number, number>())
  const scratch = useMemo(() => new Vector3(), [])
  // The gibson, in cells: the true edge of a stop cube at this zoom.
  const gibson = 2 ** -scaleExp
  useFrame(({ clock, camera, size }, dt) => {
    const projScale = projScaleOf(size.height, (camera as PerspectiveCamera).fov ?? 55)
    const g = spin.current
    if (g) {
      let destPx = DEST_CUBE_PX
      if (globe) {
        const [cx, cy, cz] = globe.centre
        const radiusPx = planetRadiusPx(globe.radius, Math.hypot(camera.position.x - cx, camera.position.y - cy, camera.position.z - cz), projScale)
        destPx = destCubePx(scaleExp, radiusPx)
      }
      for (const child of g.children) {
        hideBehindEarth(child, camera.position)
        child.rotation.y += dt * 0.9
        child.rotation.x += dt * 0.45
        child.userData.stopLook = fitCube(child, camera.position, scratch, scaleExp, gibson, destPx, projScale) ? 'cube' : 'marker'
      }
    }
    const f = fleet.current
    if (!f) return
    const now = clock.elapsedTime
    const present = new Set<number>()
    for (const child of f.children) {
      if (!(child instanceof Mesh)) continue
      hideBehindEarth(child, camera.position)
      // At small scales gold, at the selected block's size (one cell, or its marker's 16 px in a wide view); coarser,
      // the fleet's small orange marker as before.
      const cube = fitCube(child, camera.position, scratch, scaleExp, cellCubes ? gibson : gibson * 0.5, cellCubes ? BLOCK_CUBE_MIN_PX : FLEET_CUBE_PX, projScale)
      const gold = cellCubes
      child.userData.stopLook = gold ? (cube ? 'gold' : 'gold-marker') : 'marker'
      const material = child.material as MeshBasicMaterial
      if (material.userData.gold !== gold) {
        material.userData.gold = gold
        material.color.set(gold ? GOLD_COLOR : CUBE_COLOR)
        Object.assign(material, gold ? GOLD_BLEND : FLEET_BLEND)
      }
      const height = child.userData.height as number
      present.add(height)
      let t0 = born.current.get(height)
      if (t0 === undefined) { t0 = now; born.current.set(height, now) }
      const k = Math.min(1, (now - t0) / FADE_SECONDS)
      material.opacity = (gold ? 1 : FLEET_OPACITY) * k
    }
    for (const height of born.current.keys()) if (!present.has(height)) born.current.delete(height)
  })
  // The labels follow the cubes in after the fade rather than popping ahead
  // of them: one state update per batch, not one per frame.
  // Picked: the destination, the scrubbed block or the selected one, however it was selected: the yellow cube.
  const isPicked = (stop: Stop): boolean => stop.height === destination || stop.height === scrubHeight || stop.height === selected
  const fleetKey = cubes
    .filter(({ stop, unnumbered }) => !isPicked(stop) && !unnumbered)
    .map(({ stop }) => stop.height)
    .join(',')
  const [labelled, setLabelled] = useState('')
  useEffect(() => {
    const t = window.setTimeout(() => setLabelled(fleetKey), FADE_SECONDS * 1000)
    return () => window.clearTimeout(t)
  }, [fleetKey])
  const labelledSet = useMemo(() => new Set(labelled.split(',').filter(Boolean).map(Number)), [labelled])

  if (cubes.length === 0) return null
  // Unit cubes, scaled every frame to their size on screen (useFrame above).
  // The fleet reads smaller than the selected block: present, but never
  // competing with the one cube that means "this is where you are going".

  return (
    <>
      <group ref={fleet}>
        {cubes.map(({ stop, centre }) =>
          isPicked(stop) ? null : (
            <mesh
              key={stop.height}
              position={centre}
              // STOP_TAP: a shard the block stands in leaves it the tap (TapTarget stopTakesTap).
              userData={{ height: stop.height, tapPriority: STOP_TAP }}
              // Its faces, or a fingertip round its middle (blockTap.ts), and a block nearer the ray on screen has
              // the tap before it: a click selects THIS stop, never a neighbour the finger was nearer.
              raycast={cubeRaycast}
              onClick={(e) => tapCube(e, stop.height)}
            >
              <boxGeometry args={[1, 1, 1]} />
              <meshBasicMaterial color={CUBE_COLOR} transparent opacity={0} />
            </mesh>
          ),
        )}
      </group>
      {/* Each fleet cube says which block it is: the number the Hyperspace
          panel's nearest list shows, so cubes and list read against each
          other. Unlabelled, a clump of orange cubes around the selection
          was a mystery. */}
      {cubes
        .filter(({ stop, unnumbered }) => !isPicked(stop) && !unnumbered && labelledSet.has(stop.height))
        .map(({ stop, centre }) => (
          <WorldLabel
            key={`f${stop.height}`}
            text={String(stop.height)}
            color={CUBE_COLOR}
            at={centre}
            clear={cellCubes ? { trueSide: blockCubeSide(scaleExp), minPx: BLOCK_CUBE_MIN_PX } : { trueSide: gibson * 0.5, minPx: FLEET_CUBE_PX }}
            align="center"
            px={9}
            opacity={0.8}
            occluder={occluder}
          />
        ))}
      <group ref={spin}>
        {/* The scrubbed block earns the selected look too (yellow, spinning,
            no burst): stepping the line one block at a time on Earth needs
            the current block to stand out of the crowd. So does a block
            selected by a tap, with the scrubber shut (owner, 2026-12-11).
            Only the chosen destination keeps the label. */}
        {cubes.map(({ stop, centre }) =>
          isPicked(stop) ? (
            <mesh
              key={stop.height}
              position={centre}
              userData={{ height: stop.height, tapPriority: STOP_TAP }}
              raycast={cubeRaycast}
              onClick={(e) => tapCube(e, stop.height)}
              renderOrder={occludes ? PICKED_OVER_ORDER : 0}
            >
              <boxGeometry args={[1, 1, 1]} />
              {/* Whole over the planet: no depth test where the horizon test hides it (hideBehindEarth), so near the
                  limb it never sinks into the body, nor dips its corners into it as it spins. One flat colour, so
                  its own faces need no depth among themselves; drawn last (renderOrder, among the see-through), so
                  the landfall dots round it never draw over it either. */}
              <meshBasicMaterial key={occludes ? 'over' : 'in'} color={DEST_COLOR} toneMapped={false} depthTest={!occludes} transparent={occludes} />
            </mesh>
          ) : null,
        )}
      </group>
      {cubes
        .filter(({ stop }) => stop.height === destination)
        .map(({ stop, centre }) => (
          <WorldLabel
            key={`l${stop.height}`}
            text={`BLOCK ${stop.height}`}
            color={DEST_COLOR}
            at={centre}
            clear={{ trueSide: cellCubes ? blockCubeSide(scaleExp) : gibson, minPx: globe ? destCubePx(scaleExp, Infinity) : DEST_CUBE_PX }}
            align="center"
            px={11}
            opacity={0.95}
            occluder={occluder}
          />
        ))}
    </>
  )
}
