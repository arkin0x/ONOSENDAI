/**
 * RegionMarkers.tsx - the Region Markers standing in the room you are in, each the Tablet Disc (lib/marker/markerModel.ts)
 * in the gibson its entry's `C` names (DECK-0010 §8.19.4), as the Aurora's machine stands (scene/AuroraSky.tsx Stone).
 * Each stands in its default orientation (owner, 2026-12-31: "just leave it in the default orientation for now"; turning
 * toward you is kept behind FACE_VIEWER, off). Yours, and every other you have not muted or set aside for this visit; only in the plane you stand in and within 256
 * gibsons of the drawn anchor. Nothing at all while the Marker is off, or during the tutorial.
 */

import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { Group, Matrix4, Vector3 } from 'three'
import type { ShardModel } from 'sno-core/shards'
import { useMarkerModel } from '../lib/marker/markerModel'
import { MARKER_LIFT, MARKER_SCALE, easeAngle, faceToward } from '../lib/marker/markerStand'
import { markerOn } from '../lib/marker/markerFlag'
import { ShardMesh } from './ShardMesh'
import type { Position, ViewAxes } from '../lib/space'
import { useMarkers, markerMuted } from '../store/useMarkers'
import { useCyberspace } from '../store/useCyberspace'
import { useTutorial } from '../store/useTutorial'
import { useMutes } from '../store/useMutes'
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
function Standing({ at, axes, model }: { at: Position; axes: ViewAxes; model: ShardModel }): JSX.Element {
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
  return (
    <group ref={group} matrixAutoUpdate={false}>
      <group ref={turn} position={[0.5, MARKER_LIFT, 0.5]} scale={MARKER_SCALE}>
        <ShardMesh shard={model} world />
      </group>
    </group>
  )
}

/** The Markers standing near, in this plane. */
export function RegionMarkers({ axes }: { axes: ViewAxes }): JSX.Element | null {
  const standing = useMarkers((s) => s.standing)
  const off = useMarkers((s) => s.off)
  const lookupId = useMarkers((s) => s.room?.lookupId ?? '')
  const me = useCyberspace((s) => s.identity.pubkey)
  const plane = useCyberspace((s) => s.anchorPlane)
  const muted = useMutes((s) => s.muted)
  const tutorial = useTutorial((s) => s.active)
  const on = markerOn() && !tutorial
  const model = useMarkerModel(on && standing.length > 0)
  if (!on || !model) return null
  const anchor = drawnAnchor()
  const shown = standing.filter((a) => a.plane === plane && near(a.at, anchor) && (a.owner === me || (!off.has(a.owner) && !markerMuted(a.owner, lookupId, muted))))
  if (shown.length === 0) return null
  return <>{shown.map((a) => <Standing key={a.owner} at={a.at} axes={axes} model={model} />)}</>
}
