/**
 * TrackBuilderScene.tsx - what the track builder draws in the scene (store/trackBuilder.ts), on a preview's
 * `?trackbuilder=1` only: the ghost of the next piece snapped on the open socket (the kit's own road and its glass,
 * see-through and breathing), a close lit green, and a picked piece lit yellow. It also renders the palette's thumbnails from the real
 * pieces, once per kit, a few a frame (scene/trackBuilderThumbs.ts). Display only: nothing is published.
 */

import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Group, Mesh, type Material, type Matrix4 } from 'three'
import { layCourse, type CourseStep } from '../lib/track/course'
import { stepCourseSteps, type BuildStep } from '../lib/track/builder/build'
import { ghostGlassMaterial, ghostMaterial, trackUniforms } from '../lib/track/mesh'
import { ghostPiece } from './trackBuilderGhost'
import { ghostSteps, openSocket, useTrackBuilder } from '../store/trackBuilder'
import { placeCourse, track } from './trackRide'
import { builderCamAt } from './trackBuilderCam'
import { renderThumbs, thumbsLeft } from './trackBuilderThumbs'
import { KIT_IDS } from '../lib/track/builder/kits'

/** The ghost's light: the next piece, a close, the piece picked to replace. */
const TINT = { next: '#8ff7ff', close: '#5dffa0', picked: '#ffd23a' }

function steps(kit: Parameters<typeof stepCourseSteps>[0], list: readonly BuildStep[]): CourseStep[] {
  const out: CourseStep[] = []
  for (const st of list) out.push(...stepCourseSteps(kit, st))
  return out
}

export function TrackBuilderScene(): JSX.Element | null {
  const { gl } = useThree()
  const shared = useMemo(() => trackUniforms(), [])
  const mats = useMemo(() => ({ next: ghostMaterial(shared, TINT.next), close: ghostMaterial(shared, TINT.close), picked: ghostMaterial(shared, TINT.picked) }), [shared])
  // A piece's glass (a tube, the Pane, the Drop) is drawn apart from its road, in glass: its ghost too.
  const glass = useMemo(() => ({ next: ghostGlassMaterial(shared, TINT.next), close: ghostGlassMaterial(shared, TINT.close), picked: ghostGlassMaterial(shared, TINT.picked) }), [shared])
  const group = useMemo(() => { const g = new Group(); g.name = 'track-builder-ghost'; g.matrixAutoUpdate = false; g.renderOrder = 4; return g }, [])
  const shown = useRef('')
  useEffect(() => () => { for (const m of [...Object.values(mats), ...Object.values(glass)]) m.dispose(); clear(group) }, [mats, glass, group])
  useFrame((state) => {
    const s = useTrackBuilder.getState()
    // Every kit's start piece first (the kit sheet's pictures), then the kit being built, then the next with pictures to make.
    if (s.open) {
      const starts = KIT_IDS.filter((k) => thumbsLeft(k, true))
      if (starts.length) for (const k of starts) renderThumbs(gl, k, true)
      else { const own = s.build?.kit ?? 'hornet'; renderThumbs(gl, own); const next = KIT_IDS.find((k) => k !== own && thumbsLeft(k)); if (next) renderThumbs(gl, next) }
    }
    if (!s.open || !s.build || !placeCourse()) { group.visible = false; return }
    // What to draw, as a key: rebuilt only when it changes.
    const at = openSocket(s)
    const ghost = ghostSteps(s)
    const key = `${s.version}|${s.cursor}|${s.group}|${s.item}|${s.closeAt}|${s.flip}|${s.mirror}`
    if (key !== shown.current) {
      shown.current = key
      clear(group)
      if (at && ghost.length) { const k = s.group === 'close' ? 'close' : 'next'; add(group, s.build.kit, ghost, at, mats[k], glass[k]) }
      if (s.cursor !== null && s.laid) {
        // The picked piece, lit where it lies.
        for (let i = 0; i < s.laid.course.placed.length; i++) {
          if (s.laid.stepOf[i] !== s.cursor) continue
          ghostPiece(group, s.laid.course.placed[i], mats.picked, glass.picked)
        }
      }
    }
    group.visible = true
    group.matrix.copy(track.M)
    group.matrixWorldNeedsUpdate = true
    if (builderCamAt.valid) shared.uCam.value.copy(builderCamAt.p)
    else shared.uCam.value.copy(state.camera.position).applyMatrix4(track.inv)
    // Breathing, slowly: seen against any road, never a flicker.
    const t = state.clock.elapsedTime
    mats.next.uniforms.uGhost.value = 0.5 + 0.5 * Math.sin(t * 3.2)
    mats.close.uniforms.uGhost.value = 0.55 + 0.45 * Math.sin(t * 3.2)
    mats.picked.uniforms.uGhost.value = 0.6 + 0.4 * Math.sin(t * 4)
    for (const k of ['next', 'close', 'picked'] as const) glass[k].uniforms.uGhost.value = mats[k].uniforms.uGhost.value
  })
  return <primitive object={group} />
}

function add(group: Group, kit: Parameters<typeof stepCourseSteps>[0], list: readonly BuildStep[], at: Matrix4, mat: Material, glassMat: Material): void {
  const c = layCourse({ id: 'ghost', name: 'ghost', startS: 0, steps: steps(kit, list) }, at)
  for (const pl of c.placed) ghostPiece(group, pl, mat, glassMat)
}

function clear(group: Group): void {
  for (const c of [...group.children]) { c.removeFromParent(); (c as Mesh).geometry?.dispose() }
}
