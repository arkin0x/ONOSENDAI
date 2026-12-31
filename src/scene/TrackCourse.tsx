/**
 * TrackCourse.tsx - the test courses drawn, all three stacked (lib/track/mesh.ts), where scene/trackRide.ts lays it: on a preview's
 * `?track=1` only, on this device only. Each frame it is put where the course is in render space, and each piece shows
 * the level its distance from the camera asks (near, mid or far: TRACK-KIT.md section 8), the near distance halved on a
 * touch screen. Display only: nothing here is tapped or published.
 */

import { useEffect, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import { Vector3, type PerspectiveCamera } from 'three'
import { buildCourseView, NEAR_G, setLevels, showLevel, trackUniforms } from '../lib/track/mesh'
import { trackStack } from '../lib/track/stack'
import { trackBraidInside } from '../lib/track/switch'
import { placeCourse, track } from './trackRide'
import { touchScreen } from './renderBudget'

const camLocal = new Vector3()

export function TrackCourse(): JSX.Element | null {
  const shared = useMemo(() => trackUniforms(), [])
  // Every course at once, stacked (lib/track/stack.ts): The Glassworks above, The Meridian, The Gauntlet below.
  const view = useMemo(() => buildCourseView(trackStack(trackBraidInside()), shared), [shared])
  useEffect(() => () => view.dispose(), [view])
  useEffect(() => {
    view.group.matrixAutoUpdate = false
    view.group.visible = false
    for (const m of view.group.children) m.raycast = () => undefined
  }, [view])
  useFrame((state) => {
    const g = view.group
    if (!placeCourse()) { g.visible = false; return }
    g.visible = true
    g.matrix.copy(track.M)
    g.matrixWorldNeedsUpdate = true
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
  })
  return <primitive object={view.group} />
}
