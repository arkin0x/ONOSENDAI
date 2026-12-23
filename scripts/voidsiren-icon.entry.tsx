/**
 * voidsiren-icon.entry.tsx: the page side of scripts/voidsiren-icon.mjs: the Voidsiren's hotbar picture
 * (src/assets/voidsiren.png) from the model held in the game (src/lib/voidsiren/model.ts), in its own material, on
 * nothing. Seen from over its tines, turned a little, so its fan, its pearls and its frame are told apart at 34 px.
 * Drawn four times over and brought down, so its edges are smooth. Nothing in the app loads it.
 */
import { Group, Mesh, PerspectiveCamera, Scene, Vector3, WebGLRenderer } from 'three'
import { voidsirenGeometry, voidsirenParts } from '../src/lib/voidsiren/model'
import { bakeSky, newMoving, noiseTexture, voidsirenMaterial } from '../src/lib/voidsiren/material'

const q = new URLSearchParams(location.search)
const num = (k: string, d: number): number => (q.has(k) ? Number(q.get(k)) : d)
const W = window as unknown as { __icon?: string; __err?: string }
const SIZE = num('size', 192), OVER = 4

/** Brought down by halves, so every pixel of the big drawing counts. */
function small(big: HTMLCanvasElement): string {
  let from = big
  for (let s = big.width / 2; s >= SIZE; s /= 2) {
    const c = document.createElement('canvas')
    c.width = c.height = s
    const g = c.getContext('2d')!
    g.imageSmoothingEnabled = true
    g.imageSmoothingQuality = 'high'
    g.drawImage(from, 0, 0, s, s)
    from = c
  }
  return from.toDataURL('image/png')
}

try {
  const gl = new WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true })
  gl.setPixelRatio(1)
  gl.setSize(SIZE * OVER, SIZE * OVER)
  document.body.appendChild(gl.domElement)
  const moving = newMoving()
  moving.uUp.value = 1
  const body = voidsirenGeometry(voidsirenParts(q.has('far')))
  body.computeBoundingBox()
  const middle = body.boundingBox!.getCenter(new Vector3()), mesh = new Mesh(body, voidsirenMaterial(moving, bakeSky(gl), noiseTexture(), true))
  mesh.position.copy(middle).negate()
  mesh.frustumCulled = false
  const turned = new Group(), scene = new Scene(), cam = new PerspectiveCamera(24, 1, 0.1, 100)
  turned.rotation.set(num('tilt', 1.0), num('yaw', 0), num('roll', -0.62), 'ZXY')
  turned.position.set(num('x', 0), num('y', 0), 0)
  turned.add(mesh)
  scene.add(turned)
  cam.position.set(0, 0, 14 * num('k', 1))
  gl.render(scene, cam)
  W.__icon = small(gl.domElement)
} catch (e) { W.__err = String((e as Error)?.stack ?? e) }
