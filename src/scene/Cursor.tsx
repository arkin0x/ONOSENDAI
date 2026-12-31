/**
 * Cursor.tsx - the uncommitted destination, and where the next commit lands.
 *
 * WASD moves this, not you. A commit takes one step toward it, the one the
 * COMMIT button names (useOffer), and the scene shows exactly that: a ghost
 * of the avatar, in the cursor's colour, standing where the step lands, with
 * the tether from the avatar ending on the ghost. When the step reaches the
 * cursor the ghost sits inside its cell; at a boundary this machine cannot
 * hop across the ghost stops at the leaf touching it, and the sidestep after
 * that leaves it one gibson past, however far the cursor has gone on. Amber
 * dashed is a hop, purple solid a sidestep, gold dashed HOSAKA's step; a red
 * dashed leg to the cursor, and no ghost, means nobody computes the way.
 * In VIEW no ghost stands in the cursor's cube (owner, 2026-12-22: "it hinders
 * looking at things like sprites"): only one that lands short of it is drawn,
 * and the line to the cursor ends at the cube's edge.
 * While a proof is computing the display locks to the committed target.
 */

import { useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { formatDistance } from 'sno-core/scale'
import { axisDistance } from '../lib/nearby'
import { WorldLabel } from './WorldLabel'
import {
  BufferGeometry,
  EdgesGeometry,
  IcosahedronGeometry,
  Float32BufferAttribute,
  Line,
  LineBasicMaterial,
  LineDashedMaterial,
  LineSegments,
  BoxGeometry,
} from 'three'
import { offloadFrom } from '../lib/crossover'
import { cloudHopsSold } from '../lib/hosaka'
import { useCalibration } from '../lib/calibration'
import { nextActionFor } from '../store/useOffer'
import { ACCENT, BUILD, DANGER, SIDESTEP, WARN } from '../lib/palette'
import { useBuilder } from '../store/useBuilder'
import { useRegion } from '../store/useRegion'
import { useShards } from '../store/useShards'
import { cubeAt } from '../lib/buildCursor'
import { cursorGlide } from '../lib/viewCamera'
/** Paid legs: the cloud's warm gold, the color the HUD uses for HOSAKA. */
const CLOUD = '#ffd27d'
import { aimCentres, placeCentre, type Position, type ViewAxes } from '../lib/space'
import {
  alignedOrigin,
  hopHome,
  hopPlane,
  samePosition,
  useCyberspace,
} from '../store/useCyberspace'
import { useScan } from '../store/useScan'
import { useHopHold } from '../store/hopHold'
import { AVATAR_REACH, avatarDrawnInView } from './avatarInView'
import { useDrawReach } from './buildZoom'
import { useCursorReadoutShown } from '../hud/CursorReadout'

/** Steps drawn in full; past this the tether ends in one red leg. */

/** The ghost's radius, in cells. */
const GHOST_R = 0.42

interface Props {
  axes: ViewAxes
}

type Pt = readonly [number, number, number]

/** Where the leg from `a` to `b` comes into the cube round `cell`; `b` itself when `a` is in it already or `b` is not. */
export function legToCube(a: Pt, b: Pt, cell: Pt): Pt {
  if (b.some((v, i) => Math.abs(v - cell[i]) > 0.5)) return b
  const t = Math.max(...a.map((v, i) => { const off = v - cell[i]; return Math.abs(off) <= 0.5 ? 0 : (cell[i] + Math.sign(off) * 0.5 - v) / (b[i] - v) }))
  return t === 0 ? b : [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
}

function makeDashedSegments(geometry: BufferGeometry, color: number | string): LineSegments {
  const legs = new LineSegments(
    geometry,
    new LineDashedMaterial({
      color,
      dashSize: 0.32,
      gapSize: 0.2,
      transparent: true,
      opacity: 0.9,
      toneMapped: false,
      depthTest: false,
    }),
  )
  legs.frustumCulled = false
  legs.renderOrder = 10
  return legs
}

function makeSolidSegments(geometry: BufferGeometry, color: number | string): LineSegments {
  const legs = new LineSegments(
    geometry,
    new LineBasicMaterial({ color, transparent: true, opacity: 0.95, toneMapped: false, depthTest: false }),
  )
  legs.frustumCulled = false
  legs.renderOrder = 10
  return legs
}

/** Fill a segments geometry from (from, to) pairs; hidden when there are none. */
function setSegments(legs: LineSegments, geometry: BufferGeometry, pairs: ReadonlyArray<readonly [Pt, Pt]>): void {
  const arr = new Float32Array(pairs.length * 6)
  pairs.forEach(([a, b], i) => {
    arr[i * 6] = a[0]; arr[i * 6 + 1] = a[1]; arr[i * 6 + 2] = a[2]
    arr[i * 6 + 3] = b[0]; arr[i * 6 + 4] = b[1]; arr[i * 6 + 5] = b[2]
  })
  // Replacing an attribute leaves the old one's GL buffer allocated until the
  // geometry is disposed; dispose first (the object stays usable and uploads
  // the new buffer on the next frame), or every cursor move leaked one.
  geometry.dispose()
  geometry.setAttribute('position', new Float32BufferAttribute(arr, 3))
  geometry.computeBoundingSphere()
  legs.computeLineDistances()
  legs.visible = pairs.length > 0
}

/** Move the final vertex of a segments geometry (the leg ending on the cursor). */
function setLastVertex(legs: LineSegments, geometry: BufferGeometry, b: Pt): void {
  const attr = geometry.getAttribute('position') as Float32BufferAttribute | undefined
  if (!attr || attr.count === 0) return
  const arr = attr.array as Float32Array
  const i = (attr.count - 1) * 3
  arr[i] = b[0]; arr[i + 1] = b[1]; arr[i + 2] = b[2]
  attr.needsUpdate = true
  legs.computeLineDistances()
}

function makeDashedLine(geometry: BufferGeometry): Line {
  const line = new Line(
    geometry,
    new LineDashedMaterial({
      dashSize: 0.32,
      gapSize: 0.2,
      transparent: true,
      opacity: 0.9,
      toneMapped: false,
      // The cursor can sit behind the slice plane (negative depth after a
      // rotation). It must never vanish there, so it ignores the depth
      // buffer and draws late.
      depthTest: false,
    }),
  )
  line.frustumCulled = false
  line.renderOrder = 10
  return line
}

function setSegment(line: Line, geometry: BufferGeometry, a: Pt, b: Pt, color: string): void {
  geometry.dispose()
  geometry.setAttribute('position', new Float32BufferAttribute([...a, ...b], 3))
  geometry.attributes.position.needsUpdate = true
  // Dash rendering needs per-vertex distances recomputed on every reshape.
  line.computeLineDistances()
  ;(line.material as LineDashedMaterial).color.set(color)
}

/** Move just the far end of a segment, in place, without reallocating. */
function setSegmentEnd(line: Line, geometry: BufferGeometry, b: Pt): void {
  const attr = geometry.attributes.position as Float32BufferAttribute | undefined
  if (!attr || attr.count < 2) return
  const arr = attr.array as Float32Array
  if (arr[3] === b[0] && arr[4] === b[1] && arr[5] === b[2]) return
  arr[3] = b[0]; arr[4] = b[1]; arr[5] = b[2]
  attr.needsUpdate = true
  line.computeLineDistances()
}

export function Cursor({ axes }: Props): JSX.Element | null {
  const position = useCyberspace((s) => s.position)
  const cursor = useCyberspace((s) => s.cursor)
  const pendingTarget = useCyberspace((s) => s.pendingTarget)
  const scaleExp = useCyberspace((s) => s.scaleExp)
  const anchor = useCyberspace((s) => s.anchor)
  const atHead = useCyberspace((s) => s.canDrive())
  const home = useCyberspace((s) => s.atHead())
  const walking = useCyberspace((s) => s.walking)
  // Looking at a focus the cursor cannot be used, so its size label would
  // just hang in the middle of the view.
  const focused = useCyberspace((s) => s.focus !== null)
  // BUILD mode rides the free view: the same cube, white and labeled, as
  // the build cursor (store/useBuilder.ts).
  const building = useBuilder((s) => s.active)
  // Region mode draws its own box and a spinning glyph (scene/RegionSelectBox.tsx),
  // so the free view's cursor cube stands down for it.
  const regionActive = useRegion((s) => s.active)
  // Placing something (the hide panel open): the cube's BUILD label is hidden,
  // as the panel already gives the step and the label lay across what
  // is being placed (owner, 2026-11-29: "the Name of the room we are in shows
  // up on it over the message text too").
  const placing = useShards((s) => s.pending !== null)
  // VIEW's cursor readout stands beside the cube and says its distance itself (hud/CursorReadout.tsx), so this label
  // gives way to it rather than lie under it.
  const readoutUp = useCursorReadoutShown()

  // In history there is no move being lined up, so no tether and no target
  // cell. The scale label stays, riding the anchor instead of the cursor.
  // In BUILD mode the cube is the build cursor, never a pending move's target
  // (lib/buildCursor.ts cubeAt).
  const target = cubeAt({ cursor, anchor, pendingTarget, canDrive: () => atHead }, building)
  // A plan, and its legs, only from your own head or your own VIEW: in a view
  // of history or someone else there is no move of yours to line up.
  // Your own VIEW is a place to hop from too (HOP HERE, store/hopHold.ts; owner, 2026-12-03: "when I hold space or the
  // HOP button, I don't see the arrow from my current position to the new position"): the same legs and ghost as at
  // your head, from your avatar to the view's cursor, while your avatar is drawn in the view (scene/avatarInView.ts),
  // and from anywhere while HOP HERE is held or its hop is being proved. Not with SCAN's visor on (Space scans there),
  // nor over a grown region or something being placed, which are not hops.
  const reach = useDrawReach((s) => Math.max(AVATAR_REACH, s.reach))
  const avatarNear = useCyberspace((s) => avatarDrawnInView(s, reach))
  const viewHome = useCyberspace((s) => !s.atHead() && hopHome(s))
  const holding = useHopHold((h) => h.phase === 'holding' || h.phase === 'done')
  const scanning = useScan((s) => s.active)
  const viewLegs = viewHome && !building && !scanning && !regionActive && !placing && (avatarNear || holding || pendingTarget !== null)
  const active = (home || viewLegs) && !samePosition(position, target)

  // The one action the next commit takes, exactly as the button names it
  // (useOffer): where it lands is where the ghost stands and where the tether
  // ends. The cursor may sit far beyond; the ghost says how far this commit
  // actually goes.
  // The plane the hop lands in: in a VIEW of the other plane, that one (hopPlane).
  const plane = useCyberspace(hopPlane)
  const hopCeil = useCalibration((s) => s.hopHeight)
  const sidestepCeil = useCalibration((s) => s.sidestepHeight)
  const limits = useCyberspace((s) => s.cloud.limits)
  const profile = useCyberspace((s) => s.cloudPrefs.profile)
  const provider = useCyberspace((s) => s.cloud.provider)
  const signerKind = useCyberspace((s) => s.signerKind)
  const cantorMsByHeight = useCalibration((s) => s.cantorMsByHeight)
  const sha256PerSec = useCalibration((s) => s.sha256PerSec)
  const from = offloadFrom(profile, { hopCeiling: hopCeil, sidestepCeiling: sidestepCeil, cloudHop: cloudHopsSold(limits), provider: provider ?? null, signerKind, cantorMsByHeight, sha256PerSec })
  const next = useMemo(
    () => (active ? nextActionFor(position, target, plane, hopCeil, sidestepCeil, limits, from) : null),
    [active, position, target, plane, hopCeil, sidestepCeil, limits, from],
  )

  // Screen-space endpoints, at cell CENTRES below the continuous range and at
  // true positions in it (placeCentre), where the avatar and the trail are.
  // The cell outline is the exception: it is the grid cell being aimed at,
  // always (aimCentres), so it fits the covering box and every other grid
  // box exactly.
  //
  // These used to come from which carries a half-cell bias: it was
  // written when a cell was drawn as a square anchored at its corner. Now the
  // cursor is a cube centred on its cell, and terrain points sit at integer cell
  // offsets, so that bias put the line's endpoint on the cube's face rather than
  // at its centre. The offset is 0.5 - 0.5/step, so it is invisible at scaleExp
  // 0 and grows to nearly half a cell by scaleExp 14.
  const points = useMemo(() => {
    const origin = alignedOrigin(anchor, scaleExp)
    const centre = (p: Position) => placeCentre(p, origin, scaleExp, axes)
    const a = centre(position)
    const aim = aimCentres(target, origin, scaleExp, axes)
    const b = aim.point
    const action = next?.action ?? null
    // Where this commit lands: the step's end, or the cursor itself when the
    // step is not known (HOSAKA's caps not answered yet) or the move is too
    // far, in which case the leg is red and there is no ghost.
    const landing = next?.step ? centre(next.step.to) : b
    const leg = [a, viewHome ? legToCube(a, landing, aim.cell) : landing] as const
    const onCursor = next?.step ? samePosition(next.step.to, target) : true
    // VIEW looks into the cursor's cube: no ghost with any of it in there.
    const hidden = viewHome && landing.every((v, i) => Math.abs(v - aim.cell[i]) < 0.5 + GHOST_R)
    // The leg is coloured by the step it draws, not by the button's word:
    // OFFLOAD can name a route whose first step is still this machine's hop.
    const src = next?.step?.source ?? null
    const kind = next?.step?.kind ?? null
    const localHop = src === 'local' && kind === 'hop'
    const cloud = src === 'cloud' || (action === 'offload' && !next?.step)
    return {
      a,
      b,
      hops: localHop ? [leg] : [],
      sidesteps: src === 'local' && kind === 'sidestep' ? [leg] : [],
      cloud: cloud ? [leg] : [],
      rest: action === 'too-far' ? leg : null,
      // A leg that ends on the cursor follows it within the frame.
      lastIsHop: localHop && onCursor,
      lastIsCloud: cloud && onCursor,
      ghost: action !== null && action !== 'too-far' && next?.step && !hidden ? landing : null,
      ghostOnCursor: onCursor,
      targetCell: aim.cell,
    }
  }, [position, target, next, scaleExp, axes, anchor, viewHome])

  const hopGeometry = useMemo(() => new BufferGeometry(), [])
  const sideGeometry = useMemo(() => new BufferGeometry(), [])
  const restGeometry = useMemo(() => new BufferGeometry(), [])
  const cloudGeometry = useMemo(() => new BufferGeometry(), [])
  const hopLegs = useMemo(() => makeDashedSegments(hopGeometry, WARN), [hopGeometry])
  const sideLegs = useMemo(() => makeSolidSegments(sideGeometry, SIDESTEP), [sideGeometry])
  const cloudLegs = useMemo(() => makeDashedSegments(cloudGeometry, CLOUD), [cloudGeometry])
  const restLeg = useMemo(() => makeDashedLine(restGeometry), [restGeometry])

  // A cube, not a square: the view orbits now, so the target cell has to read
  // as a volume from any angle rather than as a plane seen face-on.
  const cellOutline = useMemo(() => new EdgesGeometry(new BoxGeometry(1, 1, 1)), [])
  // The ghost: the avatar's own shape, faint, in the cursor's colour, standing
  // where this commit lands. Inside the cursor's cell when the commit goes all
  // the way; short of it at a boundary, or one gibson past one.
  const ghostShape = useMemo(() => new EdgesGeometry(new IcosahedronGeometry(GHOST_R, 1)), [])

  const targetColor = next?.action === 'too-far' ? DANGER : WARN

  useLayoutEffect(() => {
    setSegments(hopLegs, hopGeometry, points.hops)
    setSegments(sideLegs, sideGeometry, points.sidesteps)
    setSegments(cloudLegs, cloudGeometry, points.cloud)
    if (points.rest) {
      setSegment(restLeg, restGeometry, points.rest[0], points.rest[1], DANGER)
      restLeg.visible = true
    } else {
      restLeg.visible = false
    }
  }, [points, hopLegs, sideLegs, cloudLegs, restLeg, hopGeometry, sideGeometry, cloudGeometry, restGeometry])

  // The cursor's position is driven per frame, straight from the store, rather
  // than waiting for a React commit.
  //
  // The point field already magnifies terrain around uFocus this way, so before
  // this the two ran on different clocks: the gibsons swelled on the next frame
  // while the cube waited a render out, and every long frame widened the gap.
  // Reading both from the same store in the same frame makes them simultaneous
  // by construction rather than by luck. Only the cube, the label and the live
  // end of the tether move here; which legs exist and what color they are stay
  // in React, because those change with the plan, not with the cursor.
  const outline = useRef<LineSegments>(null)
  const ghost = useRef<LineSegments>(null)
  useFrame(() => {
    const s = useCyberspace.getState()
    const live = cubeAt(s, useBuilder.getState().active)
    const { cell, point: b } = aimCentres(live, alignedOrigin(s.anchor, s.scaleExp), s.scaleExp, axes)
    if (outline.current) {
      outline.current.position.set(cell[0], cell[1], cell[2])
      // VIEW's fly landing: the box glides to where the view now centres
      // before the cursor moves there (lib/viewCamera.ts cursorGlide).
      const g = cursorGlide
      if (g.share > 0 && g.from === s.cursor) {
        outline.current.position.x += g.dx * g.share
        outline.current.position.y += g.dy * g.share
        outline.current.position.z += g.dz * g.share
      }
    }
    if (ghost.current && points.ghostOnCursor) ghost.current.position.set(b[0], b[1], b[2])
    // The leg that ends on the cursor follows it within the frame.
    const end = viewHome ? legToCube(points.a, b, cell) : b
    if (restLeg.visible) setSegmentEnd(restLeg, restGeometry, end)
    else if (points.lastIsHop) setLastVertex(hopLegs, hopGeometry, end)
    else if (points.lastIsCloud) setLastVertex(cloudLegs, cloudGeometry, end)
  })

  // No lift. The group used to sit 0.04 of a cell out of the screen, a relic
  // of the flat grid this cursor was first drawn over, where it kept the square
  // above the plane. In a volume it only put the cube 0.04 of a cell off the
  // grid it stands on, against the covering box drawn on that same grid, and
  // it is not needed against z-fighting: everything here draws without a
  // depth test (arkinox, 2026-10-01: "it should fit exactly").
  // In WALK the cursor is the eye itself (store/useWalk.ts): a cube drawn
  // round the camera would only be lines across the view.
  if (walking) return null
  return (
    <group>
      {/*
        How far the cursor is from your avatar, riding the cursor itself, and
        shown once it has left the avatar's cell: parked on the avatar the
        answer is zero. It reads as the largest of the three axis distances,
        the same measure the presence chip and the Nearby Loot list use, so
        "12 km away" means the same thing everywhere. In history there is no
        cursor and the label rides the anchor, saying how far that link is
        from your head. The SCALE panel answers how big a cell is.
      */}
      {!focused && !readoutUp && (!home || active) && <WorldLabel
        text={formatDistance(axisDistance(target, position))}
        color={active ? targetColor : ACCENT}
        offset={[1.5, 0.7, 0]}
        opacity={active ? 1 : 0.75}
        follow={() => {
          const s = useCyberspace.getState()
          return placeCentre(
            cubeAt(s, useBuilder.getState().active),
            alignedOrigin(s.anchor, s.scaleExp), s.scaleExp, axes,
          )
        }}
      />}

      {active && (
        <>
          <primitive object={hopLegs} />
          <primitive object={sideLegs} />
          <primitive object={cloudLegs} />
          <primitive object={restLeg} />

          {/* Where this commit lands */}
          {points.ghost && (
            <lineSegments ref={ghost} name="landing-ghost" geometry={ghostShape} position={points.ghost} frustumCulled={false} renderOrder={10}>
              <lineBasicMaterial color={targetColor} toneMapped={false} transparent opacity={0.8} depthTest={false} />
            </lineSegments>
          )}

          {/* The cell the lined-up action targets */}
          <lineSegments ref={outline} name="cursor-cell" geometry={cellOutline} position={points.targetCell} frustumCulled={false} renderOrder={10}>
            <lineBasicMaterial color={targetColor} toneMapped={false} transparent opacity={0.85} depthTest={false} />
          </lineSegments>
        </>
      )}
      {/* The free view's own marker: the yellow cube on the cell you are
          looking at, which the pad moves with the view. In BUILD mode it is
          the build cursor: white, and labeled with the cell size it places
          at, which is the zoom, except while something is being placed. */}
      {!home && atHead && !active && !regionActive && (
        <lineSegments ref={outline} name="cursor-cell" geometry={cellOutline} position={points.targetCell} frustumCulled={false} renderOrder={10}>
          <lineBasicMaterial color={building ? BUILD : WARN} toneMapped={false} transparent opacity={building ? 0.95 : 0.85} depthTest={false} />
        </lineSegments>
      )}
      {building && atHead && !placing && (
        <WorldLabel
          text={`BUILD · 2^${scaleExp}`}
          color={BUILD}
          offset={[1.5, 0.7, 0]}
          opacity={0.9}
          follow={() => {
            const s = useCyberspace.getState()
            return placeCentre(s.cursor, alignedOrigin(s.anchor, s.scaleExp), s.scaleExp, axes)
          }}
        />
      )}
    </group>
  )
}
