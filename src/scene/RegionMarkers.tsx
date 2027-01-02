/**
 * RegionMarkers.tsx - the Region Markers standing in the room you are in, each its own tier's model (lib/marker/markerModel.ts:
 * the Grid's is the Tablet Disc) at its own tier's stand (lib/marker/markerStand.ts; the Nexus and the Sector overhang
 * their neighbours), in the gibson its entry's `C` names (DECK-0010 §8.19.4), as the Aurora's machine stands (scene/AuroraSky.tsx Stone).
 * Each stands in its default orientation (owner, 2026-12-31: "just leave it in the default orientation for now"; turning
 * toward you is kept behind FACE_VIEWER, off). Yours, and every other you have not muted or set aside for this visit; only in the plane you stand in and within 256
 * gibsons of the drawn anchor. Nothing at all while the Marker is off, or during the tutorial. A tier's model is read
 * only once a Marker of that tier is drawn.
 */

import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { Group, Matrix4, Vector3 } from 'three'
import { useMarkerModel } from '../lib/marker/markerModel'
import { easeAngle, faceToward, markerStandOf } from '../lib/marker/markerStand'
import { markerOn } from '../lib/marker/markerFlag'
import { ShardMesh } from './ShardMesh'
import type { Position, ViewAxes } from '../lib/space'
import { useMarkers } from '../store/useMarkers'
import { useCyberspace } from '../store/useCyberspace'
import { useTutorial } from '../store/useTutorial'
import { drawnAnchor, drawnScale, originMatrix } from './TerrainLayer'

/** How near the drawn anchor a Marker is drawn, gibsons on each axis (the Aurora's machine's 256). */
const MARKER_NEAR = 256n
const near = (a: Position, b: Position): boolean => {
  const d = (x: bigint, y: bigint): bigint => (x > y ? x - y : y - x)
  return d(a.x, b.x) < MARKER_NEAR && d(a.y, b.y) < MARKER_NEAR && d(a.z, b.z) < MARKER_NEAR
}

/** Whether a Marker turns its carved face toward you (owner, 2026-12-31: off, "just leave it in the default orientation for now"). */
const FACE_VIEWER = false

/** How fast a Marker turns to follow you round it, seconds (an ease, never a snap after the first frame). */
const TURN_TAU_S = 0.35

/**
 * One Marker standing in its gibson, its carved face and Lens turned toward whoever looks at it, as a sign is read.
 * Drawn as the world draws a shard (its faces kept out of the bloom, as the design's renders were drawn), not `lit`,
 * whose faces bloom white across the marble and wash out the carving.
 */
function Standing({ at, axes, tier }: { at: Position; axes: ViewAxes; tier: number }): JSX.Element | null {
  // Its tier's model, read the first time one of that tier stands here.
  const model = useMarkerModel(true, tier)
  const stand = markerStandOf(tier)
  const group = useRef<Group>(null)
  const turn = useRef<Group>(null)
  const yaw = useRef<number | null>(null)
  const m = useMemo(() => new Matrix4(), [])
  const inv = useMemo(() => new Matrix4(), [])
  const eye = useMemo(() => new Vector3(), [])
  useFrame((state, delta) => {
    const g = group.current
    if (!g) return
    originMatrix(at, axes, drawnScale(), m)
    g.matrix.copy(m)
    g.matrixWorldNeedsUpdate = true
    const t = turn.current
    if (!t) return
    if (!FACE_VIEWER) {
      t.rotation.y = 0
      return
    }
    // The eye in the gibson's own frame, whatever the view's axes do to it.
    g.updateWorldMatrix(true, false)
    eye.setFromMatrixPosition(state.camera.matrixWorld).applyMatrix4(inv.copy(g.matrixWorld).invert())
    const want = faceToward(eye.x - 0.5, eye.z - 0.5)
    if (want === null) return
    const k = yaw.current === null ? 1 : 1 - Math.exp(-Math.min(Math.max(delta, 0), 0.1) / TURN_TAU_S)
    yaw.current = easeAngle(yaw.current ?? want, want, k)
    t.rotation.y = yaw.current
  })
  if (!model) return null
  return (
    <group ref={group} matrixAutoUpdate={false}>
      <group ref={turn} position={[0.5, stand.lift, 0.5]} scale={stand.scale}>
        <ShardMesh shard={model} world />
      </group>
    </group>
  )
}

/**
 * The Markers standing near, in this plane: every tier's (store/useMarkers.ts drawn: the rooms you stand in, and the
 * public tiers' signs whose records pass), mutes and set-asides already left out there. A Marker stands in its own
 * gibson, so two of one owner never share one: each is keyed by its owner, tier and place.
 */
export function RegionMarkers({ axes }: { axes: ViewAxes }): JSX.Element | null {
  const drawn = useMarkers((s) => s.drawn)
  const plane = useCyberspace((s) => s.anchorPlane)
  const tutorial = useTutorial((s) => s.active)
  const on = markerOn() && !tutorial
  if (!on) return null
  const anchor = drawnAnchor()
  const shown = drawn.filter((a) => a.plane === plane && near(a.at, anchor))
  if (shown.length === 0) return null
  return <>{shown.map((a) => <Standing key={`${a.owner}:${a.tier ?? 12}:${a.c}`} at={a.at} axes={axes} tier={a.tier ?? 12} />)}</>
}
