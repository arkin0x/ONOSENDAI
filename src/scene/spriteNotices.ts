/**
 * spriteNotices.ts - tells the CODEX's record (store/spriteWatch.ts) which of the sprites the scene drew were seen
 * (sprites/spriteNotice.ts has the rule), with what this scene has to stand in front of one: the blocks and the planet,
 * as for a tap on it (sprites/spriteTap.ts), and the page over the canvas: a panel, a card, the bag.
 */

import { Matrix4, Ray, Vector3, type Camera, type Fog, type Object3D } from 'three'
import { isSceneTarget } from '../hooks/useCanvasTap'
import { noteSpritesSeen, unseenSprite } from '../store/spriteWatch'
import { terrainSession } from '../store/useTerrain'
import type { ViewAxes } from '../lib/space'
import { behindEarth } from './StopField'
import { blockOcclusion } from './TerrainLayer'
import type { FieldOut, SpriteField } from './sprites/spriteField'
import type { SpriteNotice } from './sprites/spriteNotice'

/** As much of R3F's frame as is read. */
interface View { camera: Camera; scene: { fog: unknown }; size: { height: number }; gl: { domElement: HTMLCanvasElement } }

const ray = new Ray()
const eye = new Vector3()
const toClip = new Matrix4()

/** Whether the page has anything over the scene at (u, v) of its canvas. */
function covered(canvas: HTMLCanvasElement, u: number, v: number): boolean {
  if (typeof document === 'undefined' || typeof document.elementFromPoint !== 'function') return false
  const r = canvas.getBoundingClientRect()
  return !isSceneTarget(document.elementFromPoint(r.left + u * r.width, r.top + v * r.height))
}

/** The frame at `t` seconds has written `n` lights into `out`: now and then, whose they are is told. */
export function noteDrawn(notice: SpriteNotice, t: number, n: number, field: SpriteField, out: FieldOut, mesh: Object3D, axes: ViewAxes, view: View): void {
  if (n === 0 || !notice.due(t)) return
  const { camera } = view
  camera.getWorldPosition(eye)
  toClip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
  const fog = view.scene.fog as Fog | null
  const seen = notice.step(t, {
    count: n, head: out.head, tail: out.tail, look: out.look, seed: out.seed,
    idOf: (k) => field.spriteOf(k)?.id ?? null,
    matrix: mesh.matrixWorld.elements,
    toClip: toClip.elements,
    eye: [eye.x, eye.y, eye.z],
    pxPerUnit: view.size.height * 0.5 * camera.projectionMatrix.elements[5],
    fogNear: fog ? fog.near : 1e9,
    fogFar: fog ? fog.far : 2e9,
  }, unseenSprite, (x, y, z, u, v) => {
    if (covered(view.gl.domElement, u, v)) return true
    ray.origin.copy(eye)
    ray.direction.set(x, y, z).sub(eye)
    const distance = ray.direction.length()
    ray.direction.normalize()
    const block = blockOcclusion(terrainSession, axes, ray)
    return (block !== null && block < distance) || behindEarth(ray, distance)
  })
  if (seen.length > 0) noteSpritesSeen(seen)
}
