/**
 * material-pictures.entry.ts - the page scripts/material-pictures.mjs opens: every crafted material's loose piece
 * (src/lib/materials/craft/one.ts onePiece), in its real metal and glass (src/terrain/craftMaterial.ts), drawn twice:
 *
 *   iso      as it stands in one cell of the blueprint's isometric drawing (src/lib/blueprint/draw.ts isoRaw), on the
 *            sheet that drawing lays over the cell (src/lib/materials/pieceIso.ts sheet). Clear behind.
 *   picture  on its own for the hotbar, the bag and the cards: one camera and one light for all, framed by the piece's
 *            own corners so it fills the square. Clear behind.
 *
 * Nothing here names a material or knows a shape: the list is every block id the craft code calls crafted, and the
 * framing reads the piece's corners. A new or changed piece needs only the script run again.
 */

import { Matrix4, Mesh, OrthographicCamera, Scene, Vector3, WebGLRenderer } from 'three'
import { KINDS } from '../src/lib/terrain/blocks'
import { crafted } from '../src/lib/materials/craft/cells'
import { onePiece, pieceCorners } from '../src/lib/materials/craft/one'
import { ISO_PAD, ISO_SHEET, isoSheetPoint } from '../src/lib/materials/pieceIso'
import { HAND_LOOK, craftMaterials, craftMeshes } from '../src/terrain/craftMaterial'

interface Out { id: number; name: string; iso: string; picture: string; triangles: number }
const W = window as unknown as { __pictures?: Out[]; __err?: string; __meta?: unknown }
const q = new URLSearchParams(location.search)
/** Pixels to a block's edge on the iso sheet (a 32 point cell at three pixels a point), and the picture's side. */
const UNIT = Number(q.get('unit') ?? 96), SIDE = Number(q.get('side') ?? 128)
/** Where the picture's eye is from the piece (the piece's own axes), and how much of the square the piece fills. */
const EYE = (q.get('eye') ?? '1,0.8,-1.25').split(',').map(Number) as [number, number, number]
const FILL = Number(q.get('fill') ?? 0.92)
const FORMAT = q.get('format') ?? 'image/webp', QUALITY = Number(q.get('quality') ?? 0.92)

const frame = (): Promise<void> => new Promise((r) => requestAnimationFrame(() => r()))

async function main(): Promise<void> {
  const canvas = document.createElement('canvas')
  document.body.style.cssText = 'margin:0;background:#111'
  document.body.appendChild(canvas)
  const gl = new WebGLRenderer({ canvas, antialias: true, alpha: true, premultipliedAlpha: false, preserveDrawingBuffer: true })
  gl.setPixelRatio(1); gl.setClearColor(0x000000, 0)
  const wear = craftMaterials({ look: HAND_LOOK, direct: true })
  const scene = new Scene()
  // It looks down -Z at a sheet in X and Y; the piece is turned onto that sheet.
  // Far back, so the metal's mirror sees the piece from one side, as the drawing does.
  const camera = new OrthographicCamera(0, 1, 1, 0, 1, 8000)
  const out: Out[] = []
  const shot = async (w: number, h: number, place: Matrix4, meshes: Mesh[], scale: number): Promise<string> => {
    gl.setSize(w * scale, h * scale, false)
    camera.left = -w / 2; camera.right = w / 2; camera.top = h / 2; camera.bottom = -h / 2; camera.position.set(w / 2, h / 2, 4000); camera.updateProjectionMatrix(); camera.updateMatrixWorld()
    for (const m of meshes) { m.matrixAutoUpdate = false; m.matrix.copy(place); m.matrixWorldNeedsUpdate = true; m.frustumCulled = false; m.onBeforeRender = () => wear.turnTo(m) }
    // The mirror's sky is baked a little at a time after the first draw (craftMaterial.ts takeSky): until it is in, the
    // metal wears its simple look, which is no picture of the piece.
    const simple = (): boolean => wear.solid.uniforms.uSimple?.value !== 0
    for (let i = 0; i < 1200 && (simple() || i < 3); i++) { gl.render(scene, camera); await frame() }
    if (simple()) throw new Error('the sky was never baked: the pieces would be drawn in their simple look')
    gl.render(scene, camera)
    // Drawn larger and brought down, so thin rims keep their light at the size they are kept at.
    const small = document.createElement('canvas'); small.width = w; small.height = h
    const c = small.getContext('2d')!; c.imageSmoothingEnabled = true; c.imageSmoothingQuality = 'high'; c.drawImage(canvas, 0, 0, w, h)
    return small.toDataURL(FORMAT, QUALITY)
  }
  for (const kind of KINDS) {
    if (!crafted(kind.id)) continue
    const piece = onePiece(kind.id)
    if (!piece) continue
    const meshes = craftMeshes(piece, wear)
    for (const m of meshes) scene.add(m)
    const triangles = meshes.reduce((s, m) => s + (m.geometry.index?.count ?? 0) / 3, 0)

    // iso: a point of the cell goes where the blueprint's drawing puts it on the sheet; the third row is its depth, nearer the eye the larger.
    const o = isoSheetPoint(0, 0, 0), x = isoSheetPoint(1, 0, 0), y = isoSheetPoint(0, 1, 0), z = isoSheetPoint(0, 0, 1)
    const iw = Math.round(ISO_SHEET.w * UNIT), ih = Math.round(ISO_SHEET.h * UNIT), d = Math.SQRT1_2
    // The sheet's y runs down; the camera's up.
    const iso = new Matrix4().set(
      (x[0] - o[0]) * UNIT, (y[0] - o[0]) * UNIT, (z[0] - o[0]) * UNIT, o[0] * UNIT,
      -(x[1] - o[1]) * UNIT, -(y[1] - o[1]) * UNIT, -(z[1] - o[1]) * UNIT, ih - o[1] * UNIT,
      d * UNIT, d * UNIT, -d * UNIT, 0,
      0, 0, 0, 1)
    const isoUrl = await shot(iw, ih, iso, meshes, 3)

    // picture: turned to the eye, then fitted by its own corners.
    const { centre, corners } = pieceCorners(piece)
    const eye = new Vector3(...EYE).normalize()
    const look = new Matrix4().lookAt(eye, new Vector3(0, 0, 0), new Vector3(0, 1, 0)).invert()
    let half = 1e-6
    for (const cnr of corners) { const v = new Vector3(cnr[0] - centre[0], cnr[1] - centre[1], cnr[2] - centre[2]).applyMatrix4(look); half = Math.max(half, Math.abs(v.x), Math.abs(v.y)) }
    const k = (SIDE * FILL) / (2 * half)
    const pic = new Matrix4().makeTranslation(SIDE / 2, SIDE / 2, 0).multiply(new Matrix4().makeScale(k, k, k)).multiply(look).multiply(new Matrix4().makeTranslation(-centre[0], -centre[1], -centre[2]))
    const picUrl = await shot(SIDE, SIDE, pic, meshes, 3)

    out.push({ id: kind.id, name: kind.name, iso: isoUrl, picture: picUrl, triangles })
    for (const m of meshes) { scene.remove(m); m.geometry.dispose() }
  }
  W.__meta = { unit: UNIT, side: SIDE, pad: ISO_PAD, sheet: ISO_SHEET, eye: EYE, fill: FILL, format: FORMAT }
  W.__pictures = out
}
main().catch((e: unknown) => { W.__err = String((e as Error)?.stack ?? e) })
