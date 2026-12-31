/**
 * material-pictures.entry.ts - the page scripts/material-pictures.mjs opens: every crafted material's loose piece
 * (src/lib/materials/craft/one.ts onePiece), in its real metal and glass (src/terrain/craftMaterial.ts), drawn twice:
 *
 *   iso      as it stands in one cell of the blueprint's isometric drawing (src/lib/blueprint/draw.ts isoRaw), on the
 *            sheet that drawing lays over the cell (src/lib/materials/pieceIso.ts sheet). Clear behind.
 *   picture  on its own for the hotbar, the bag and the cards: one camera and one light for all, framed by the piece's
 *            own corners so it fills the square. Clear behind.
 *   views    as its blueprint shows its prize (src/lib/blueprint/prizeViews.ts projectPrizePoint): facing the sun, from
 *            above, from +X and isometric, each fitted to its square.
 *
 * Every picture has the same second light, straight behind the piece, a touch under it (so a top face seen aslant stays dark): the mirror shows it only where a
 * face turns away from the eye, so a dark piece has a thin bright rim against a dark slot.
 *
 * Nothing here names a material or knows a shape: the list is every block id the craft code calls crafted, and the
 * framing reads the piece's corners. A new or changed piece needs only the script run again.
 */

import { Color, DoubleSide, FloatType, Matrix3, Matrix4, Mesh, MeshBasicMaterial, OrthographicCamera, Quaternion, Scene, Vector3, WebGLRenderer, WebGLRenderTarget } from 'three'
import { KINDS } from '../src/lib/terrain/blocks'
import { crafted, fieldOf } from '../src/lib/materials/craft/cells'
import { onePiece, pieceCorners } from '../src/lib/materials/craft/one'
import { buildCraft, type CraftPiece } from '../src/lib/materials/craft/build'
import { clearTable } from '../src/lib/terrain/blocks'
import { ISO_PAD, ISO_SHEET, isoSheetPoint } from '../src/lib/materials/pieceIso'
import { craftMark, craftMaterials, craftMeshes } from '../src/terrain/craftMaterial'

interface Out { id: number; name: string; iso: string; picture: string; views: Record<string, string>; triangles: number }
const W = window as unknown as { __pictures?: Out[]; __err?: string; __meta?: unknown }
const q = new URLSearchParams(location.search)
/** Pixels to a block's edge on the iso sheet (a 32 point cell at three pixels a point), and the picture's side. */
const UNIT = Number(q.get('unit') ?? 96), SIDE = Number(q.get('side') ?? 128)
/** Where the picture's eye is from the piece (the piece's own axes), and how much of the square the piece fills. */
const EYE = (q.get('eye') ?? '1,0.8,1.25').split(',').map(Number) as [number, number, number]
const FILL = Number(q.get('fill') ?? 0.85)
/**
 * How bright the mirror's sky, the key light and the ground are (craftMaterial.ts CraftLook), and how much light makes
 * white. The pieces are drawn by their own material as numbers of light, as the world draws them, and only then
 * given a screen's curve: so dark metal stays dark with its bright edges, and glass is smoke over the dark behind it.
 */
const LOOK = (q.get('look') ?? '0.6,1.1,0.3').split(',').map(Number) as [number, number, number]
const EXPOSE = Number(q.get('expose') ?? 1)
/** The dark a piece of glass is seen against, as light: a slot's ground. */
const GROUND = (q.get('ground') ?? '0.003,0.005,0.008').split(',').map(Number) as [number, number, number]
/**
 * How far the eye is from the piece, in tile sides. The picture is drawn without perspective, but the mirror is worked out
 * from where the eye is: near, a flat face shows a sweep of sky from light to dark, as it does in the world; far, one flat tone.
 */
const DIST = Number(q.get('dist') ?? 2.2)
/** A piece narrower than this share of its length is a hair in a small tile: it is shown as the crossing of three it makes with a neighbour on every side, from so close that the tile is CLOSE blocks across. */
const THIN = Number(q.get('thin') ?? 0.25), CLOSE = Number(q.get('close') ?? 1.15)
/** The mirrors: blocks turned about their own upright axis, by the best of TURNS turns, until a bright face and a dark one show (Chromeblade). */
const TURN = (q.get('turn') ?? '65').split(',').filter(Boolean).map(Number), TURNS = 24
const FORMAT = q.get('format') ?? 'image/webp', QUALITY = Number(q.get('quality') ?? 0.8)
/** The light behind: how bright, and where it stands from the piece as the picture is seen (right, up, toward the eye). */
const RIM = Number(q.get('rim') ?? 8), BEHIND = (q.get('behind') ?? '0,-0.1,-1').split(',').map(Number) as [number, number, number]
/** Where the material's own key light stands in its sky (craftMaterial.ts env). */
const KEY_AT = new Vector3(-0.5016, 0.622, 0.6019)
/** The side of a prize view's picture, and how finely it is kept. */
/** How much of its picture a hair fills, from the end of one arm to the end of the one across. */
const HAIR_FILL = Number(q.get('hairfill') ?? 0.92)
const VIEW = Number(q.get('view') ?? 256), VIEW_QUALITY = Number(q.get('viewquality') ?? 0.62)

const frame = (): Promise<void> => new Promise((r) => requestAnimationFrame(() => r()))

async function main(): Promise<void> {
  const canvas = document.createElement('canvas')
  document.body.style.cssText = 'margin:0;background:#111'
  document.body.appendChild(canvas)
  const gl = new WebGLRenderer({ canvas, antialias: false, alpha: true, premultipliedAlpha: false })
  gl.setPixelRatio(1)
  // The pieces' own materials, as the world and the hand draw them: light as numbers, not yet a picture.
  const wear = craftMaterials({ look: { env: LOOK[0], key: LOOK[1], earth: LOOK[2] } })
  // The same pieces lit by the light behind alone: its sky turned so the key light stands there.
  const rim = craftMaterials({ look: { env: 0, key: RIM, earth: 0 } })
  const behind = new Matrix3().setFromMatrix4(new Matrix4().makeRotationFromQuaternion(new Quaternion().setFromUnitVectors(new Vector3(...BEHIND).normalize(), KEY_AT.clone().normalize())))
  const flat = new MeshBasicMaterial({ color: 0xffffff, side: DoubleSide })
  const scene = new Scene()
  // It looks down -Z at a sheet in X and Y; the piece is turned onto that sheet.
  const camera = new OrthographicCamera(0, 1, 1, 0, -8000, 8000)
  const out: Out[] = []
  const turned: Record<number, number> = {}
  let hairSpan: number[] = []
  /** Light to a screen's value: the screen's own curve, with a soft shoulder so a highlight keeps its colour. */
  const curve = (v: number): number => { const e = v * EXPOSE, t = e < 0.6 ? e : 0.6 + 0.4 * (1 - Math.exp(-(e - 0.6) / 0.4)); return 255 * (t <= 0.0031308 ? 12.92 * t : 1.055 * Math.pow(t, 1 / 2.4) - 0.055) }
  let tones: [number, number] = [0, 0]
  const shot = async (w: number, h: number, place: Matrix4, meshes: Mesh[], scale: number, quality = QUALITY): Promise<string> => {
    const W2 = w * scale, H2 = h * scale
    gl.setSize(W2, H2, false)
    camera.left = -w / 2; camera.right = w / 2; camera.top = h / 2; camera.bottom = -h / 2; camera.position.set(w / 2, h / 2, Math.max(w, h) * DIST); camera.updateProjectionMatrix(); camera.updateMatrixWorld()
    for (const m of meshes) { m.matrixAutoUpdate = false; m.matrix.copy(place); m.matrixWorldNeedsUpdate = true; m.frustumCulled = false; m.onBeforeRender = () => wear.turnTo(m) }
    // The mirror's sky is baked a little at a time after the first draw (craftMaterial.ts takeSky): until it is in, the
    // metal wears its simple look, which is no picture of the piece.
    const simple = (): boolean => wear.solid.uniforms.uSimple?.value !== 0
    const light = new WebGLRenderTarget(W2, H2, { type: FloatType, stencilBuffer: true }), cover = new WebGLRenderTarget(W2, H2)
    gl.setRenderTarget(light); gl.setClearColor(new Color(GROUND[0], GROUND[1], GROUND[2]), 1)
    for (let i = 0; i < 1200 && (simple() || i < 3); i++) { gl.clear(); gl.render(scene, camera); await frame() }
    if (simple()) throw new Error('the sky was never baked: the pieces would be drawn in their simple look')
    // The light, over the dark of a slot (glass is smoke over that dark, mixed as light, as in the world).
    gl.clear(); gl.render(scene, camera)
    const lit = new Float32Array(W2 * H2 * 4); gl.readRenderTargetPixels(light, 0, 0, W2, H2, lit)
    // The light behind, added as light: what the pieces show of it, less what they show with it out (their own glow, already counted).
    if (RIM > 0) {
      const own = meshes.map((m) => m.material)
      for (const m of meshes) {
        m.material = craftMark(m)?.glass ? rim.glass : rim.solid
        m.onBeforeRender = () => { rim.turnTo(m); (rim.solid.uniforms.uTurn.value as Matrix3).premultiply(behind) }
      }
      gl.setClearColor(0x000000, 1)
      const pass = (key: number): Float32Array => {
        rim.solid.uniforms.uKey.value = rim.glass.uniforms.uKey.value = key
        gl.clear(); gl.render(scene, camera)
        const px = new Float32Array(W2 * H2 * 4); gl.readRenderTargetPixels(light, 0, 0, W2, H2, px); return px
      }
      const withIt = pass(RIM), without = pass(0)
      for (let i = 0; i < lit.length; i++) if (i % 4 !== 3) lit[i] += Math.max(0, withIt[i] - without[i])
      meshes.forEach((m, i) => { m.material = own[i]; m.onBeforeRender = () => wear.turnTo(m) })
    }
    // Where the piece is.
    gl.setRenderTarget(cover); gl.setClearColor(0x000000, 0); gl.clear()
    scene.overrideMaterial = flat; gl.render(scene, camera); scene.overrideMaterial = null
    const on = new Uint8Array(W2 * H2 * 4); gl.readRenderTargetPixels(cover, 0, 0, W2, H2, on)
    gl.setRenderTarget(null); light.dispose(); cover.dispose()
    // Brought down as light, each pixel the mean of what the piece covers of it, then given the screen's curve.
    const small = document.createElement('canvas'); small.width = w; small.height = h
    const c = small.getContext('2d')!, image = c.createImageData(w, h)
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let r = 0, g = 0, b = 0, n = 0
      for (let sy = 0; sy < scale; sy++) for (let sx = 0; sx < scale; sx++) {
        // The target's rows run up.
        const at = 4 * (x * scale + sx + W2 * (H2 - 1 - (y * scale + sy)))
        if (on[at + 3] < 128) continue
        r += lit[at]; g += lit[at + 1]; b += lit[at + 2]; n++
      }
      const o = 4 * (x + w * y)
      if (n) { image.data[o] = curve(r / n); image.data[o + 1] = curve(g / n); image.data[o + 2] = curve(b / n); image.data[o + 3] = Math.round(255 * n / (scale * scale)) }
    }
    c.putImageData(image, 0, 0)
    // How much of the piece is bright and how much dark, for choosing a turn.
    let bright = 0, dark = 0, all = 0
    for (let i = 0; i < image.data.length; i += 4) { if (image.data[i + 3] < 128) continue; all++; const l = (image.data[i] * 0.2126 + image.data[i + 1] * 0.7152 + image.data[i + 2] * 0.0722) / 255; if (l > 0.62) bright++; else if (l < 0.16) dark++ }
    tones = all ? [bright / all, dark / all] : [0, 0]
    // Kept well within a record's limit for a picture (lib/blueprint/format.ts VIEW_MAX_CHARS, half of it): a busy piece is
    // encoded a little softer until it fits.
    let url = small.toDataURL(FORMAT, quality)
    for (let q2 = quality - 0.06; url.length > 8192 && q2 > 0.2; q2 -= 0.06) url = small.toDataURL(FORMAT, q2)
    return url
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

    // picture: turned to the eye, then fitted by what its own corners cover there, so every piece fills the same share of its tile.
    const eye = new Vector3(...EYE).normalize()
    const { centre } = pieceCorners(piece)
    // The piece turned about its own upright axis by `yaw` first: it lies at any angle in the world.
    const lookAt = (yaw: number): Matrix4 => new Matrix4().lookAt(eye, new Vector3(0, 0, 0), new Vector3(0, 1, 0)).invert()
      .multiply(new Matrix4().makeTranslation(centre[0], centre[1], centre[2])).multiply(new Matrix4().makeRotationY(yaw)).multiply(new Matrix4().makeTranslation(-centre[0], -centre[1], -centre[2]))
    const span = (pc: CraftPiece, look: Matrix4): { cx: number; cy: number; w: number; h: number } => {
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity
      for (const cnr of pieceCorners(pc).corners) { const v = new Vector3(cnr[0], cnr[1], cnr[2]).applyMatrix4(look); x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); y0 = Math.min(y0, v.y); y1 = Math.max(y1, v.y) }
      return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, w: x1 - x0, h: y1 - y0 }
    }
    const fitted = (pc: CraftPiece, look: Matrix4, side: number): Matrix4 => {
      const sp = span(pc, look), k = (side * FILL) / Math.max(sp.w, sp.h)
      return new Matrix4().makeTranslation(side / 2, side / 2, 0).multiply(new Matrix4().makeScale(k, k, k)).multiply(new Matrix4().makeTranslation(-sp.cx, -sp.cy, 0)).multiply(look)
    }
    let yaw = 0
    if (TURN.includes(kind.id)) {
      // A mirror shows what it is only when one broad face catches the bright sky and the one beside it stays dark: the turn that shows most of both.
      let best = -1
      for (let i = 0; i < TURNS; i++) {
        const y = (i / TURNS) * Math.PI * 2
        await shot(48, 48, fitted(piece, lookAt(y), 48), meshes, 2)
        const score = Math.min(tones[0], tones[1]) + 0.1 * (tones[0] + tones[1])
        if (score > best) { best = score; yaw = y }
      }
    }
    let look = lookAt(yaw), pic = fitted(piece, look, SIDE), shown = meshes
    let hairPic: Mesh[] | null = null
    const sp0 = span(piece, look)
    if (Math.min(sp0.w, sp0.h) < THIN * Math.max(sp0.w, sp0.h)) {
      // A hair: the crossing it makes with one of its own on each of its six sides, as players meet it.
      const cross = buildCraft(fieldOf(3, [0, 0, 0], (cx, cy, cz) => (Math.abs(cx - 1) + Math.abs(cy - 1) + Math.abs(cz - 1) <= 1 ? kind.id : 0)), clearTable())
      if (cross && cross !== 'blocks') {
        for (const m of meshes) scene.remove(m)
        shown = craftMeshes(cross, wear); for (const m of shown) scene.add(m)
        look = new Matrix4().lookAt(eye, new Vector3(0, 0, 0), new Vector3(0, 1, 0)).invert()
        // Its picture is the middle one alone, as it stands among the others: the joint and every arm to its own end at
        // the cell's face, all inside the picture. (The prize's views show the same middle one, whole.)
        const middle = craftMeshes(cross, wear)
        let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity
        const v = new Vector3(), e = 0.02, inCell = (n: number): boolean => n >= 1 - e && n <= 2 + e
        for (const m of middle) {
          const at = m.geometry.getAttribute('position'), index = m.geometry.index!, keep: number[] = []
          for (let t = 0; t < index.count; t += 3) {
            const tri = [index.getX(t), index.getX(t + 1), index.getX(t + 2)]
            if (!tri.every((c) => inCell(at.getX(c)) && inCell(at.getY(c)) && inCell(at.getZ(c)))) continue
            keep.push(...tri)
            for (const c of tri) { v.fromBufferAttribute(at, c).applyMatrix4(look); x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); y0 = Math.min(y0, v.y); y1 = Math.max(y1, v.y) }
          }
          hairSpan.push(index.count / 3, keep.length / 3)
          m.geometry.setIndex(keep)
        }
        const k = (SIDE * HAIR_FILL) / Math.max(x1 - x0, y1 - y0)
        hairPic = middle
        pic = new Matrix4().makeTranslation(SIDE / 2, SIDE / 2, 0).multiply(new Matrix4().makeScale(k, k, k)).multiply(new Matrix4().makeTranslation(-(x0 + x1) / 2, -(y0 + y1) / 2, 0)).multiply(look)
      }
    }
    if (hairPic) { for (const m of shown) scene.remove(m); for (const m of hairPic) scene.add(m) }
    const picUrl = await shot(SIDE, SIDE, pic, hairPic ?? shown, 3)
    turned[kind.id] = Math.round((yaw * 180) / Math.PI)

    // views: the prize as its blueprint's sheet looks at it, the rows of each the picture's right, up and nearness in the piece's axes.
    // A hair is the middle one of its crossing here too, whole: the joint and every arm to its own end, inside each view.
    const views: Record<string, string> = {}, c = Math.cos(Math.PI / 6), hair = shown !== meshes
    for (const [name, rows] of [['z', [1, 0, 0, 0, 1, 0, 0, 0, -1]], ['y', [1, 0, 0, 0, 0, 1, 0, 1, 0]], ['x', [0, 0, 1, 0, 1, 0, 1, 0, 0]], ['iso', [c, 0, c, -0.5, 1, 0.5, d, d, -d]]] as const) {
      const r = rows as readonly number[]
      const look = new Matrix4().set(r[0], r[1], r[2], 0, r[3], r[4], r[5], 0, r[6], r[7], r[8], 0, 0, 0, 0, 1)
      let at = fitted(piece, look, VIEW)
      if (hairPic) {
        let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity
        const v = new Vector3()
        for (const m of hairPic) {
          const pos = m.geometry.getAttribute('position'), index = m.geometry.index!
          for (let t = 0; t < index.count; t++) { v.fromBufferAttribute(pos, index.getX(t)).applyMatrix4(look); x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); y0 = Math.min(y0, v.y); y1 = Math.max(y1, v.y) }
        }
        const k = (VIEW * FILL) / Math.max(x1 - x0, y1 - y0)
        at = new Matrix4().makeTranslation(VIEW / 2, VIEW / 2, 0).multiply(new Matrix4().makeScale(k, k, k)).multiply(new Matrix4().makeTranslation(-(x0 + x1) / 2, -(y0 + y1) / 2, 0)).multiply(look)
      }
      views[name] = await shot(VIEW, VIEW, at, hairPic ?? shown, 3, VIEW_QUALITY)
    }
    if (hairPic) for (const m of hairPic) { scene.remove(m); m.geometry.dispose() }
    if (hair) for (const m of shown) { scene.remove(m); m.geometry.dispose() }
    out.push({ id: kind.id, name: kind.name, iso: isoUrl, picture: picUrl, views, triangles })
    for (const m of meshes) { scene.remove(m); m.geometry.dispose() }
  }
  W.__meta = { hairSpan, turned, look: LOOK, expose: EXPOSE, dist: DIST, unit: UNIT, side: SIDE, pad: ISO_PAD, sheet: ISO_SHEET, eye: EYE, fill: FILL, format: FORMAT }
  W.__pictures = out
}
main().catch((e: unknown) => { W.__err = String((e as Error)?.stack ?? e) })
