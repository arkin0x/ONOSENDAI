/**
 * TrackCourse.tsx - the test courses drawn, all three stacked (lib/track/mesh.ts), where scene/trackRide.ts lays it: on a preview's
 * `?track=1` only, on this device only. Each frame it is put where the course is in render space, and each piece shows
 * the level its distance from the camera asks (near, mid or far: TRACK-KIT.md section 8), the near distance halved on a
 * touch screen. Display only: nothing here is tapped or published.
 *
 * With the track builder (`?trackbuilder=1`, store/trackBuilder.ts) the course is the track being built, drawn again as
 * it changes: each laid piece is kept by what it is and where it lies (trackRide.ts placedKey), so a change builds only
 * the pieces it moved, and a piece the builder has picked is hidden (the builder draws it lit instead). The levels are
 * chosen from the builder's camera while it is up.
 *
 * Riding a closed glass ring, the other glass is drawn quiet so your own tube reads clearly (lib/track/tubeDim.ts).
 */

import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { Group, Vector3, type PerspectiveCamera } from 'three'
import { buildCourseView, dropPieceViews, NEAR_G, pieceViews, setLevels, showLevel, trackMaterials, trackUniforms, type PieceView, type TrackMaterials } from '../lib/track/mesh'
import { trackStack } from '../lib/track/stack'
import { liftView } from '../lib/track/liftMesh'
import { trackBraidInside } from '../lib/track/switch'
import { trackBuilderOn } from '../lib/track/builder/flag'
import { useTrackBuilder } from '../store/trackBuilder'
import { placeCourse, placedKey, track } from './trackRide'
import { builderCamAt, builderCamOn } from './trackBuilderCam'
import { touchScreen } from './renderBudget'
import { dimTargets, easeDims, type DimRider } from '../lib/track/tubeDim'
import type { Placed } from '../lib/track/course'

const camLocal = new Vector3()
const camV: [number, number, number] = [0, 0, 0]
let dimOut = new Float32Array(64)
const riderNow: DimRider = { piece: 0, s: 0, face: 'top' }

/**
 * The other glass drawn quiet while you ride a closed glass ring (lib/track/tubeDim.ts), in the seat and behind; never
 * with the track builder's overview up, nor off the course. After setLevels, so it tests only the glass that shows.
 */
function quietOtherGlass(placed: readonly Placed[], views: PieceView[], dt: number): void {
  const r = track.rider
  const b = useTrackBuilder.getState()
  const rider = track.riding && r.mode === 'road' && !b.open && !builderCamOn() ? Object.assign(riderNow, { piece: r.piece, s: r.s, face: r.face }) : null
  if (dimOut.length < views.length) dimOut = new Float32Array(views.length * 2)
  camV[0] = camLocal.x; camV[1] = camLocal.y; camV[2] = camLocal.z
  dimTargets(placed, rider, camV, views, dimOut)
  easeDims(views, dimOut, dt)
}

export function TrackCourse(): JSX.Element | null {
  return trackBuilderOn() ? <BuiltCourse /> : <TestCourses />
}

function TestCourses(): JSX.Element | null {
  const shared = useMemo(() => trackUniforms(), [])
  // Every course at once, stacked (lib/track/stack.ts): The Glassworks above, The Meridian, The Gauntlet below.
  const stack = useMemo(() => trackStack(trackBraidInside()), [])
  const view = useMemo(() => buildCourseView(stack, shared), [stack, shared])
  // The LIFT between two stacked courses (UNDERTOW's: lib/track/lift.ts), drawn with them.
  const lifts = useMemo(() => { const l = liftView(trackStack(trackBraidInside())); if (l) view.group.add(l.group); return l }, [view])
  useEffect(() => () => view.dispose(), [view])
  useEffect(() => () => lifts?.dispose(), [lifts])
  useEffect(() => {
    view.group.matrixAutoUpdate = false
    view.group.visible = false
    for (const m of view.group.children) m.raycast = () => undefined
  }, [view])
  useFrame((state, dt) => {
    const g = view.group
    if (!placeCourse()) { g.visible = false; return }
    g.visible = true
    g.matrix.copy(track.M)
    g.matrixWorldNeedsUpdate = true
    lifts?.tick(state.clock.elapsedTime)
    camLocal.copy(state.camera.position).applyMatrix4(track.inv)
    shared.uCam.value.copy(camLocal)
    const cam = state.camera as PerspectiveCamera
    const fov = cam.isPerspectiveCamera ? cam.fov : 50
    const h = Math.max(1, state.size.height * state.viewport.dpr)
    // A pixel's size at a distance of one, in course gibsons (the far lines' least width).
    shared.uPix.value = (2 * Math.tan((fov * Math.PI) / 360)) / h / Math.max(1e-9, track.M.getMaxScaleOnAxis())
    const held = track.shot?.level
    if (held) for (const v of view.pieces) showLevel(v, held)
    else setLevels(view.pieces, camLocal, touchScreen() ? NEAR_G / 2 : NEAR_G)
    quietOtherGlass(stack.placed, view.pieces, dt)
  })
  return <primitive object={view.group} />
}

/** The track builder's course: its pieces built as they are laid, kept while they stay where they are. */
function BuiltCourse(): JSX.Element | null {
  const shared = useMemo(() => trackUniforms(), [])
  const group = useMemo(() => { const g = new Group(); g.name = 'track-built'; g.matrixAutoUpdate = false; g.visible = false; return g }, [])
  const mats = useMemo<TrackMaterials>(() => trackMaterials(shared), [shared])
  const kept = useRef(new Map<string, PieceView[]>())
  const list = useRef<PieceView[]>([])
  const byPiece = useRef<PieceView[][]>([])
  const seen = useRef(-1)
  useEffect(() => () => {
    for (const v of kept.current.values()) dropPieceViews(v)
    kept.current.clear()
    mats.mat.dispose(); mats.far.dispose(); mats.glass.dispose()
  }, [mats])
  useFrame((state, dt) => {
    if (!placeCourse()) { group.visible = false; return }
    const c = track.course
    if (!c) { group.visible = false; return }
    if (seen.current !== track.version) {
      seen.current = track.version
      const next = new Map<string, PieceView[]>()
      const all: PieceView[] = [], per: PieceView[][] = []
      for (const pl of c.placed) {
        const k = placedKey(pl)
        let v = next.get(k) ?? kept.current.get(k)
        if (v && v[0].pl !== pl) for (const x of v) x.pl = pl
        if (!v) v = pieceViews(pl, mats, group)
        for (const x of v) for (const m of [x.near, x.mid, x.far, x.glassNear, x.glassMid]) if (m) m.raycast = () => undefined
        next.set(k, v)
        all.push(...v)
        per.push(v)
      }
      for (const [k, v] of kept.current) if (!next.has(k)) dropPieceViews(v)
      kept.current = next
      list.current = all
      byPiece.current = per
      for (const v of all) v.level = null
    }
    group.visible = true
    group.matrix.copy(track.M)
    group.matrixWorldNeedsUpdate = true
    if (builderCamOn() && builderCamAt.valid) camLocal.copy(builderCamAt.p)
    else camLocal.copy(state.camera.position).applyMatrix4(track.inv)
    shared.uCam.value.copy(camLocal)
    const cam = state.camera as PerspectiveCamera
    const fov = cam.isPerspectiveCamera ? cam.fov : 50
    const h = Math.max(1, state.size.height * state.viewport.dpr)
    shared.uPix.value = (2 * Math.tan((fov * Math.PI) / 360)) / h / Math.max(1e-9, track.M.getMaxScaleOnAxis())
    const held = track.shot?.level
    if (held) for (const v of list.current) showLevel(v, held)
    else setLevels(list.current, camLocal, touchScreen() ? NEAR_G / 2 : NEAR_G)
    quietOtherGlass(c.placed, list.current, dt)
    // The piece the builder has picked is drawn by the builder, lit (scene/TrackBuilderScene.tsx).
    const s = useTrackBuilder.getState()
    if (s.open && s.cursor !== null && s.laid) {
      for (let i = 0; i < byPiece.current.length; i++) if (s.laid.stepOf[i] === s.cursor) for (const v of byPiece.current[i]) { v.near.visible = v.mid.visible = v.far.visible = false; if (v.glassNear) v.glassNear.visible = false; if (v.glassMid) v.glassMid.visible = false; v.level = null }
    }
  })
  return <primitive object={group} />
}
