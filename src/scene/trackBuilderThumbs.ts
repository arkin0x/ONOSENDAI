/**
 * trackBuilderThumbs.ts - the track builder's palette thumbnails, rendered from the real pieces (the kit's own road and
 * its marks, and a tube's glass lit as the ghost lights it, lib/track/mesh.ts) by the scene's own renderer into a small target, a few a frame, once per kit for the
 * page. Each is a picture (a data URL) the palette shows in its 80 px chamfered frame. Nothing is stored or sent.
 */

import { create } from 'zustand'
import { Box3, Mesh, PerspectiveCamera, Scene, SRGBColorSpace, Vector3, WebGLRenderTarget, type WebGLRenderer } from 'three'
import { layCourse } from '../lib/track/course'
import { builderKit, itemSteps, type KitId } from '../lib/track/builder/kits'
import { ghostGlassMaterial, glassGeometry, pieceGeometry, trackMaterial, trackUniforms } from '../lib/track/mesh'

/** The thumbnails made so far, by kit and palette id (and the kit's start piece under its own id). */
export const useBuilderThumbs = create<Record<string, string>>(() => ({}))

/** The thumbnail's size in pixels (80 CSS px at twice the density). */
export const THUMB_PX = 160
/** How many are made in one frame. */
const PER_FRAME = 3

export const thumbKey = (kit: KitId, id: string): string => `${kit}:${id}`

let target: WebGLRenderTarget | null = null
const shared = trackUniforms()
let mat: ReturnType<typeof trackMaterial> | null = null
/** A piece's glass (the tubes, the Pane, the Drop), lit in the builder's light, full: as dark as the course draws it, it read as an empty frame. */
let glassMat: ReturnType<typeof ghostGlassMaterial> | null = null
const cam = new PerspectiveCamera(32, 1, 1, 20000)
const box = new Box3(), c = new Vector3(), sz = new Vector3(), dir = new Vector3()
let canvas: HTMLCanvasElement | null = null

/** What is still to be made for a kit: its start piece, then its palette in order. */
function todo(kit: KitId, startOnly = false): Array<{ id: string; steps: ReturnType<typeof itemSteps> }> {
  const k = builderKit(kit)
  const have = useBuilderThumbs.getState()
  const out: Array<{ id: string; steps: ReturnType<typeof itemSteps> }> = []
  if (!have[thumbKey(kit, k.start)]) out.push({ id: k.start, steps: [{ id: k.start }] })
  if (startOnly) return out
  for (const item of k.items) if (!have[thumbKey(kit, item.id)]) out.push({ id: item.id, steps: itemSteps(item, false, false) })
  return out
}

/** Whether a kit has thumbnails still to make (`startOnly`: its start piece's, the kit sheet's picture). */
export const thumbsLeft = (kit: KitId, startOnly = false): boolean => todo(kit, startOnly).length > 0

/** A few more of a kit's thumbnails, this frame (none once all are made); `startOnly`: its start piece's alone. */
export function renderThumbs(gl: WebGLRenderer, kit: KitId, startOnly = false): void {
  const list = todo(kit, startOnly)
  if (!list.length || typeof document === 'undefined') return
  target ??= new WebGLRenderTarget(THUMB_PX, THUMB_PX, { samples: 4 })
  target.texture.colorSpace = SRGBColorSpace
  mat ??= trackMaterial(shared)
  if (!glassMat) { glassMat = ghostGlassMaterial(shared, '#8ff7ff'); glassMat.uniforms.uGhost.value = 1 }
  canvas ??= document.createElement('canvas')
  canvas.width = canvas.height = THUMB_PX
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const prevTarget = gl.getRenderTarget()
  const prevAlpha = gl.getClearAlpha()
  const made: Record<string, string> = {}
  const px = new Uint8Array(THUMB_PX * THUMB_PX * 4)
  for (const job of list.slice(0, PER_FRAME)) {
    const course = layCourse({ id: 'thumb', name: 'thumb', startS: 0, steps: job.steps })
    const scene = new Scene()
    box.makeEmpty()
    for (const pl of course.placed) {
      const g = pieceGeometry(pl, 'near')
      g.computeBoundingBox()
      if (g.boundingBox) box.union(g.boundingBox)
      scene.add(new Mesh(g, mat))
      const gg = glassGeometry(pl, 'near')
      if (!gg) continue
      gg.computeBoundingBox()
      if (gg.boundingBox) box.union(gg.boundingBox)
      const sheet = new Mesh(gg, glassMat)
      sheet.renderOrder = 1
      scene.add(sheet)
    }
    box.getCenter(c); box.getSize(sz)
    const r = Math.max(8, sz.length() / 2)
    // From behind, to the right and above: the way it runs and how it turns, read at a glance.
    dir.set(0.55, 0.85, 0.75).normalize()
    const d = r / Math.sin((cam.fov * Math.PI) / 360) * 0.92
    cam.position.copy(c).addScaledVector(dir, d)
    cam.up.set(0, 1, 0)
    cam.lookAt(c)
    cam.near = Math.max(0.5, d - r * 2); cam.far = d + r * 2
    cam.updateProjectionMatrix()
    cam.updateMatrixWorld()
    shared.uCam.value.copy(cam.position)
    gl.setRenderTarget(target)
    gl.setClearAlpha(0)
    gl.clear(true, true, true)
    gl.render(scene, cam)
    gl.readRenderTargetPixels(target, 0, 0, THUMB_PX, THUMB_PX, px)
    // The glass is drawn premultiplied; a picture's pixels are not (an opaque road's are the same either way).
    for (let i = 0; i < px.length; i += 4) { const a = px[i + 3]; if (a > 0 && a < 255) for (let k = 0; k < 3; k++) px[i + k] = Math.min(255, Math.round((px[i + k] * 255) / a)) }
    const img = ctx.createImageData(THUMB_PX, THUMB_PX)
    // The target's rows run bottom up.
    for (let y = 0; y < THUMB_PX; y++) img.data.set(px.subarray((THUMB_PX - 1 - y) * THUMB_PX * 4, (THUMB_PX - y) * THUMB_PX * 4), y * THUMB_PX * 4)
    ctx.putImageData(img, 0, 0)
    made[thumbKey(kit, job.id)] = canvas.toDataURL('image/png')
    for (const m of scene.children) (m as Mesh).geometry.dispose()
  }
  gl.setRenderTarget(prevTarget)
  gl.setClearAlpha(prevAlpha)
  useBuilderThumbs.setState(made)
}
