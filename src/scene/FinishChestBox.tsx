/**
 * FinishChestBox.tsx: says where the tutorial's finish chest is on the screen (store/finishChestBox.ts), so no card stands
 * over it. Drawn among the chest's own look (scene/ChestLooks.tsx), in its frame: sized, turned and placed with it.
 */
import { useEffect, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { Matrix4, Vector4, type Group } from 'three'
import { screenBox, setFinishChestBox, type Seen } from '../store/finishChestBox'
import type { LookBounds } from './LookMark'
import { PROJECTOR_PRIORITY } from './TargetProjector'

const corner = new Vector4()
const toScreen = new Matrix4()

/** `loot`: how high and how far to each side what floats over it reaches, in the look's own units; none, 0. */
export function FinishChestBox({ bounds, loot }: { bounds: readonly LookBounds[]; loot: { top: number; side: number } }): JSX.Element {
  const at = useRef<Group>(null)
  useFrame(({ camera, size }) => {
    const g = at.current
    if (!g) return
    // As drawn in this frame: the rig may have moved both since the last one was (scene/TargetProjector.tsx).
    g.updateWorldMatrix(true, false)
    camera.updateMatrixWorld()
    const min = [0, 1, 2].map((k) => Math.min(...bounds.map((b) => b.min[k]!), ...(k === 1 ? [] : [-loot.side])))
    const max = [0, 1, 2].map((k) => Math.max(...bounds.map((b) => b.max[k]!), k === 1 ? loot.top : loot.side))
    toScreen.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(g.matrixWorld)
    const corners: Seen[] = []
    for (let c = 0; c < 8; c++) {
      corner.set(c & 1 ? max[0]! : min[0]!, c & 2 ? max[1]! : min[1]!, c & 4 ? max[2]! : min[2]!, 1).applyMatrix4(toScreen)
      corners.push([corner.x, corner.y, corner.w])
    }
    setFinishChestBox(screenBox(corners, { left: size.left, top: size.top, w: size.width, h: size.height }))
  }, PROJECTOR_PRIORITY)
  useEffect(() => () => setFinishChestBox(null), [])
  return <group ref={at} />
}
