/**
 * PortraitFovLens.tsx: gives the main view's camera the vertical angle the
 * Field of view (portrait) setting asks for (store/portraitFov.ts lensFov):
 * the angle across that was chosen (with no choice, the widest this screen
 * allows), while the screen is taller than wide, off Cyberspace TV.
 * Everywhere else it puts the camera back to FOV.
 *
 * The one place the main camera's angle changes outside the upright stream,
 * which keeps its own PortraitLens (Scene.tsx) and never mounts this. Worked
 * out again on every resize and every change in Settings, so the view
 * changes as the slider moves. Everything that reads the camera's angle
 * (the far dots, the culls, taps, the framings) reads `camera.fov`, so it
 * follows. It also tells the Settings row the canvas's size, which sets
 * the slider's ends and the angles it shows (useSceneSize).
 */

import { useLayoutEffect } from 'react'
import { useThree } from '@react-three/fiber'
import type { PerspectiveCamera } from 'three'
import { useTv } from '../store/useTv'
import { isBroadcast } from '../lib/tv/broadcast'
import { lensFov, noteLensFov, noteSceneSize, usePortraitAcross } from '../store/portraitFov'

export function PortraitFovLens(): null {
  const camera = useThree((s) => s.camera) as PerspectiveCamera
  const width = useThree((s) => s.size.width)
  const height = useThree((s) => s.size.height)
  const tv = useTv((s) => s.on)
  const across = usePortraitAcross()
  useLayoutEffect(() => {
    if (!camera.isPerspectiveCamera || !(height > 0)) return
    noteSceneSize(width, height)
    const fov = lensFov(across, width / height, tv || isBroadcast())
    noteLensFov(fov)
    if (camera.fov === fov) return
    camera.fov = fov
    camera.updateProjectionMatrix()
  }, [camera, width, height, tv, across])
  return null
}
