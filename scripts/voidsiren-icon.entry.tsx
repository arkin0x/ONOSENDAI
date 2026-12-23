/**
 * voidsiren-icon.entry.tsx: the page side of scripts/voidsiren-icon.mjs: the Voidsiren's hotbar picture
 * (src/assets/voidsiren.png) from the model held in the game (src/lib/voidsiren/model.ts), in its own material, on
 * nothing. Seen from over its tines, turned a little, so its fan, its pearls and its frame are told apart at 34 px.
 * With `view=iso|x|y|z` it is the blueprint card's picture from there instead (lib/blueprint/prizeViews.ts
 * projectPrizePoint), the whole of it in the square, as a webp short enough for a card (src/lib/voidsiren/pictures.ts).
 * Drawn four times over and brought down, so its edges are smooth. Nothing in the app loads it.
 */
import { VIEW_MAX_CHARS } from '../src/lib/blueprint/format'
import { Group, Mesh, PerspectiveCamera, Scene, Vector3, WebGLRenderer } from 'three'
import { voidsirenGeometry, voidsirenParts } from '../src/lib/voidsiren/model'
import { bakeSky, newMoving, noiseTexture, voidsirenMaterial } from '../src/lib/voidsiren/material'

const q = new URLSearchParams(location.search)
const num = (k: string, d: number): number => (q.has(k) ? Number(q.get(k)) : d)
const W = window as unknown as { __icon?: string; __err?: string }
const VIEW = q.get('view') as 'iso' | 'x' | 'y' | 'z' | null
const SIZE = num('size', VIEW ? 256 : 192), OVER = 4
/** Where each of the card's pictures is seen from, and which way is up in it. */
const FROM = { iso: [[1, 1, 1], [0, 1, 0]], x: [[1, 0, 0], [0, 1, 0]], y: [[0, 1, 0], [0, 0, -1]], z: [[0, 0, 1], [0, 1, 0]] } as const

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
  if (!VIEW) return from.toDataURL('image/png')
  for (let quality = 0.95; quality > 0.3; quality -= 0.03) { const url = from.toDataURL('image/webp', quality); if (url.length <= VIEW_MAX_CHARS) return url }
  throw new Error('too long at every quality')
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
  if (VIEW) {
    turned.rotation.set(0, 0, 0)
    turned.position.set(0, 0, 0)
    cam.up.fromArray(FROM[VIEW][1])
    cam.position.fromArray(FROM[VIEW][0]).setLength(40)
    cam.lookAt(0, 0, 0)
    scene.updateMatrixWorld(true)
    // Closed in on it: its corners as the camera sees them, the middle of them in the middle, 6% free at the sides.
    const at = body.getAttribute('position'), v = new Vector3(), lo = [Infinity, Infinity], hi = [-Infinity, -Infinity]
    cam.updateMatrixWorld(true)
    for (let i = 0; i < at.count; i++) {
      v.fromBufferAttribute(at, i).applyMatrix4(mesh.matrixWorld).project(cam)
      lo[0] = Math.min(lo[0], v.x); hi[0] = Math.max(hi[0], v.x); lo[1] = Math.min(lo[1], v.y); hi[1] = Math.max(hi[1], v.y)
    }
    const side = Math.max(hi[0] - lo[0], hi[1] - lo[1]) * 1.12, px = SIZE * OVER
    cam.setViewOffset(px, px, ((lo[0] + hi[0] - side) / 2 + 1) * px / 2, (1 - (lo[1] + hi[1] + side) / 2) * px / 2, side * px / 2, side * px / 2)
  }
  gl.render(scene, cam)
  W.__icon = small(gl.domElement)
} catch (e) { W.__err = String((e as Error)?.stack ?? e) }
