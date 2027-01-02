/**
 * draw.ts - a blueprint drawn on a 2D canvas: the isometric model, the three
 * views along the axes, a section through one layer, the XYZ compass and the
 * black sun (design page craft-design/block-uses, 4.1 and 4.6).
 *
 * Every drawer takes a CanvasRenderingContext2D and draws in the context's
 * current transform, so a caller scales for the screen's pixel ratio once and
 * a test passes a stand-in that records the calls. Nothing here reads the
 * page, except the tile picture cache at the end (TILE_IMAGES), which does
 * nothing where there is no Image.
 *
 * World axes, always (4.1), and drawn as the game shows them (CYBERSPACE_V2
 * §11.1, left-handed): facing the black sun (+Z) with +Y up, +X is on the
 * right. Every picture here is a view a player could really see, so a chiral
 * build is never drawn as its mirror image (axis audit, 2026-11-27):
 * - isometric: from the (+X, +Y, -Z) corner, behind and to the right of a
 *   player facing the sun. +X runs right and down the screen, +Z right and
 *   up (the sun beyond the build), +Y straight up; the faces seen are a
 *   block's top, its -Z face (left) and its +X face (right);
 * - from above: looking down -Y, +X right, +Z up, the sun at the top edge (the
 *   game's own top-down view, lib/space.ts topDownQuaternion);
 * - facing the sun ('z'): from the -Z side looking along +Z, +X right, +Y up,
 *   the sun behind the build;
 * - from +X ('x'): looking along -X, +Y up, +Z on the right.
 *
 * A revealed block draws with its real tile on each face it shows; a hidden
 * one as dark grey smoke drifting inside its cell, so the volume reads but
 * not the block.
 */

import { KINDS, blockKind, isMade, type BlockKind } from '../terrain/blocks'
import { tileUrl } from '../terrain/tiles'
import { materialsOn } from '../materials/released'
import { materialTint, type MaterialTint } from '../materials/materialTints'
import { isoSheetPlace, onPieceIso, pieceIso } from '../materials/pieceIso'
import { cellAt, cellIndex, type FinderView } from './format'

/** cos 30 degrees: the isometric grid's horizontal step. */
export const ISO_C = Math.cos(Math.PI / 6)
/** How far apart the layers float when fully exploded, in blocks between one layer and the next. */
export const EXPLODE_GAP = 0.75
/**
 * The black sun beside the isometric drawing (owner, 2026-11-27: not so far it
 * floats free, not so close it touches the box). The dotted line runs from the
 * build's +Z face along +Z for this share of the box's longest on-screen
 * extent, at least SUN_LINE_MIN css px past the box; the sun's glow keeps at
 * least SUN_GAP css px clear of the box. Sizes follow the drawing, so tiny and
 * big builds read the same.
 */
const SUN_LINE_SHARE = 0.6
const SUN_LINE_MIN = 48
const SUN_GAP = 16
/** The sun's radius as a share of the box's longest extent, and its glow (ring and blur) as a multiple of the radius. */
const SUN_R_SHARE = 0.06
const SUN_R_MIN = 5
const SUN_HALO = 1.9

/** The compass's colours: the app's 3D compass (scene/Compass3D.tsx). */
export const AXIS_COLOR = { X: '#ff4444', Y: '#44ff44', Z: '#4488ff' } as const
/** The black sun as it reads on screen (Compass3D SUN_CORE and SUN_GLOW; the scene colour is #9258d1). */
export const SUN_CORE = '#e8acff'
export const SUN_GLOW = '#d48cff'

/** A view along one axis, named for it, or the one from its other side ('-x': from -X, '-y': from below, '-z': from the sun's side). */
export type AxisView = 'x' | 'y' | 'z' | '-x' | '-y' | '-z'
/** Which view a compass is turned to match ('-iso': the isometric view from the opposite corner). */
export type CompassOrientation = 'iso' | '-iso' | AxisView

/** Block tile pictures, by block id and face (0 top, 1 side, 2 bottom); null until loaded, when the drawing uses flat colours. */
export interface TileImages {
  get(id: number, face: number): CanvasImageSource | null
  /**
   * The block a cell of `id` shows now, where it is not `id` itself: a guide's "any block" cell cycling (CYCLING_TILES,
   * WELL_CORE_TILES), so a material it lands on is drawn as every material is, its tinted cell and its piece.
   */
  shown?(id: number): number
}

export interface IsoOpts {
  /** The box to draw into, in the context's units: `size` wide and `height` (default `size`) tall. */
  x: number
  y: number
  size: number
  height?: number
  /** The smoke's drift, in seconds of slow motion. */
  smokePhase?: number
  /**
   * 0 assembled to 1 apart: the layers float apart along +Y. When given (even
   * 0), the drawing keeps room for the layers fully apart, so an animation
   * never rescales it.
   */
  exploded?: number
  /** The view given is a turned one (turnView), seen from the opposite corner: the black sun stands on the near left. */
  turned?: boolean
  /** The front quarter removed (the +X, -Z quarter, nearest the viewer). */
  cutaway?: boolean
  /** A floor grid under the box and a +Z arrow on it to the black sun. */
  floor?: boolean
  /** Room kept clear in the top-left corner for a compass of this radius (css px), so the drawing never runs under it. */
  compass?: number
  tiles?: TileImages
  /**
   * The crafted materials' pieces, one picture a material (materials/pieceIso.ts), laid over their tinted cells; the
   * game's own when left out, and `false` for none (the tinted cells alone).
   */
  pieces?: false | { get(id: number): CanvasImageSource | null }
}

/** Where the isometric drawing sits: `u` pixels to a block's edge, the origin's screen point, the gap per layer, and the box's depth along Z. */
export interface IsoLayout {
  u: number
  ox: number
  oy: number
  gap: number
  sz: number
  /** Where the floor's line and black sun go, in raw (unscaled) units; with `floor` only. */
  sun?: SunPlace
}

type Size = readonly [number, number, number]
type Pt = [number, number]

/** The black sun's line and disc, in raw units (multiply by u and add the origin for screen). */
interface SunPlace { a: Pt; b: Pt; s: Pt; r: number; font: number }

/** A world point's screen offset in blocks, before scale: +X right and down, +Z right and up, +Y up (from the (+X, +Y, -Z) corner). */
function isoRaw(X: number, Y: number, Z: number): Pt {
  return [(X + Z) * ISO_C, (X - Z) / 2 - Y]
}

/** The box's corners in raw units, with the room its layers need fully apart. */
function isoBox([sx, sy, sz]: Size, gap: number): Pt[] {
  const top = sy + Math.max(0, sy - 1) * gap
  const box: Pt[] = []
  for (const X of [0, sx]) for (const Y of [0, top]) for (const Z of [0, sz]) box.push(isoRaw(X, Y, Z))
  return box
}

/** What the box, and the black sun with its label if drawn, take up in raw units. */
function isoExtent(box: Pt[], sun?: SunPlace): { minX: number; minY: number; w: number; h: number } {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity
  const take = (px: number, py: number): void => { minX = Math.min(minX, px); maxX = Math.max(maxX, px); minY = Math.min(minY, py); maxY = Math.max(maxY, py) }
  for (const [px, py] of box) take(px, py)
  if (sun) {
    const g = sun.r * SUN_HALO
    take(sun.s[0] - g, sun.s[1] - g); take(sun.s[0] + g, sun.s[1] + g)
    // The "+Z" label to the sun's right: two characters of the label's font.
    take(sun.s[0] + sun.r * 1.8 + sun.font * 1.4, sun.s[1] + sun.font * 0.6)
  }
  return { minX, minY, w: maxX - minX, h: maxY - minY }
}

/** The margin kept round an isometric drawing. */
export const isoPad = (w: number, h = w): number => Math.max(1, Math.min(w, h) * 0.05)

/**
 * The canvas for an isometric drawing whose build (its layers apart when `exploded` is given) fills `room`, at `maxU`
 * pixels to a block's edge at most: the black sun and the compass get room of their own beyond it.
 */
export function isoCanvas(size: Size, room: { w: number; h: number; maxU: number }, opts: Pick<IsoOpts, 'exploded' | 'floor' | 'compass' | 'turned'>): { w: number; h: number } {
  const box = isoBox(size, opts.exploded === undefined ? 0 : EXPLODE_GAP)
  const b = isoExtent(box)
  const u = Math.min(room.maxU, room.w / b.w, room.h / b.h)
  const e = isoExtent(box, opts.floor ? placeSun(size, box, u, opts.turned) : undefined)
  // isoPad's margin, 5% of the shorter side with the margin counted in, is an eighteenth of what is drawn.
  const pad = (Math.min(e.w, e.h) * u) / 18
  let w = Math.ceil(e.w * u + 2 * pad), h = Math.ceil(e.h * u + 2 * pad)
  for (let k = 0; k < 40 && isoLayout(size, { ...opts, x: 0, y: 0, size: w, height: h }).u < u * 0.99; k++) { w += 6; h += 6 }
  return { w, h }
}

/** The scale and placement that fit the box (and its floor and exploded room) into the drawing's room. */
export function isoLayout(size: Size, opts: Pick<IsoOpts, 'x' | 'y' | 'size' | 'height' | 'exploded' | 'floor' | 'compass' | 'turned'>): IsoLayout {
  const sz = size[2]
  const gap = opts.exploded === undefined ? 0 : EXPLODE_GAP
  const box = isoBox(size, gap)
  const height = opts.height ?? opts.size
  const pad = isoPad(opts.size, height)
  const fit = (sun?: SunPlace, shrink = 1): { u: number; minX: number; minY: number; w: number; h: number } => {
    const b = isoExtent(box, sun)
    return { u: Math.max(0.01, shrink * Math.min((opts.size - 2 * pad) / b.w, (height - 2 * pad) / b.h)), ...b }
  }
  let f = fit()
  let sun: SunPlace | undefined
  if (opts.floor) {
    // The pixel minimums depend on the scale and the scale on the sun's room, so settle them together.
    for (let k = 0; k < 6; k++) { sun = placeSun(size, box, f.u, opts.turned); f = fit(sun) }
    sun = placeSun(size, box, f.u, opts.turned)
    f = fit(sun)
  }
  // A compass in the top-left corner: shrink the drawing until the box's outline keeps clear of it.
  if (opts.compass) {
    const R = opts.compass + 6, c: Pt = [opts.x + pad + opts.compass, opts.y + pad + opts.compass]
    const H = hull(box)
    for (let shrink = 1; shrink > 0.5; shrink -= 0.03) {
      const g = fit(sun, shrink)
      const ox = opts.x + (opts.size - g.w * g.u) / 2 - g.minX * g.u, oy = opts.y + (height - g.h * g.u) / 2 - g.minY * g.u
      const local: Pt = [(c[0] - ox) / g.u, (c[1] - oy) / g.u]
      f = g
      if (!inConvex(H, local[0], local[1]) && distToPolygon(H, local) * g.u >= R) break
    }
  }
  const { u, minX, minY, w, h } = f
  return {
    u,
    ox: opts.x + (opts.size - w * u) / 2 - minX * u,
    oy: opts.y + (height - h * u) / 2 - minY * u,
    gap,
    sz,
    sun,
  }
}

/** The black sun's line and disc for a box, at scale u (css px per block), in raw units. */
function placeSun(size: Size, box: Pt[], u: number, turned = false): SunPlace {
  const [sx, , sz] = size
  const H = hull(box)
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity
  for (const [x, y] of H) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y) }
  const extent = Math.max(maxX - minX, maxY - minY)
  // Turned, the build's +Z face is the near one on the left, and +Z runs down to the left.
  const a = isoRaw(sx / 2, 0, turned ? 0 : sz), way = turned ? -1 : 1
  const dl = Math.hypot(ISO_C, 0.5), d: Pt = [way * ISO_C / dl, -way * 0.5 / dl]
  const at = (t: number): Pt => [a[0] + d[0] * t, a[1] + d[1] * t]
  // Where the line leaves the box's outline.
  let lo = 0, hi = extent * 2 + 1
  for (let k = 0; k < 40; k++) { const m = (lo + hi) / 2; if (inConvex(H, ...at(m))) lo = m; else hi = m }
  const exit = hi
  const r = Math.max(SUN_R_MIN / u, extent * SUN_R_SHARE)
  const len = Math.max(extent * SUN_LINE_SHARE, SUN_LINE_MIN / u)
  let t = exit + len + r * SUN_HALO
  // However the line crosses the outline, the glow stays SUN_GAP clear of it.
  for (let k = 0; k < 200 && distToPolygon(H, at(t)) - r * SUN_HALO < SUN_GAP / u; k++) t += 2 / u
  return { a, b: at(t - r * SUN_HALO), s: at(t), r, font: Math.max(10 / u, r * 1.3) }
}

/** The distance from a point outside a convex polygon to its outline. */
function distToPolygon(P: Pt[], p: Pt): number {
  let best = Infinity
  for (let i = 0; i < P.length; i++) {
    const a = P[i], b = P[(i + 1) % P.length]
    const ex = b[0] - a[0], ey = b[1] - a[1]
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * ex + (p[1] - a[1]) * ey) / (ex * ex + ey * ey || 1)))
    best = Math.min(best, Math.hypot(p[0] - a[0] - ex * t, p[1] - a[1] - ey * t))
  }
  return best
}

/** A world point (in blocks, the box's own frame) on the screen; `lift` raises it along +Y without moving it in depth. */
export function isoPoint(L: IsoLayout, X: number, Y: number, Z: number, lift = 0): Pt {
  const [px, py] = isoRaw(X, Y + lift, Z)
  return [L.ox + px * L.u, L.oy + py * L.u]
}

/** The same build turned half round about Y: drawn isometric with `turned`, it is seen from the (-X, +Y, +Z) corner, the back. */
export function turnView(view: FinderView): FinderView {
  const [sx, , sz] = view.size
  const from = (i: number): number => { const [x, y, z] = cellAt(view.size, i); return cellIndex(view.size, sx - 1 - x, y, sz - 1 - z) }
  return { ...view, occupied: view.occupied.map((_, i) => view.occupied[from(i)]), revealed: new Map([...view.revealed].map(([i, id]) => [from(i), id])) }
}

/** Whether a cell is in the front quarter a cutaway removes: the (+X, -Z) quarter, nearest the viewer. */
function inCut(size: Size, x: number, z: number): boolean {
  return x >= size[0] / 2 && z < size[2] / 2
}

/**
 * The occupied cells the isometric view draws, back to front (painter's
 * order): by x + y - z (nearer the (+X, +Y, -Z) corner is nearer), then lower layers first. On the block grid two cells
 * with the same sum never overlap on screen; an exploded view only lifts the
 * higher layers further from the ones in front of them.
 */
export function isoOrder(view: FinderView, cutaway = false): number[] {
  const out: number[] = []
  const sum: number[] = []
  const ys: number[] = []
  view.occupied.forEach((occ, i) => {
    if (!occ) return
    const [x, y, z] = cellAt(view.size, i)
    if (cutaway && inCut(view.size, x, z)) return
    out.push(i)
    sum[i] = x + y + (view.size[2] - 1 - z)
    ys[i] = y
  })
  return out.sort((a, b) => sum[a] - sum[b] || ys[a] - ys[b] || a - b)
}

/** Whether cell `i` is drawn as smoke: a block stands there and which one is not known. The one rule for the drawings' squares and the counts of them. */
export const isSmoke = (view: FinderView, i: number): boolean => view.occupied[i] && !view.revealed.has(i)

/** How many occupied cells the finder sees as smoke. */
export function hiddenCount(view: FinderView): number {
  let n = 0
  view.occupied.forEach((occ, i) => { if (occ && isSmoke(view, i)) n++ })
  return n
}

/** How many cells are occupied. */
export function blockCount(view: FinderView): number {
  let n = 0
  for (const occ of view.occupied) if (occ) n++
  return n
}

/** A fast stable hash to 0..1, for the smoke's blobs. */
function h01(a: number, b: number): number {
  let h = Math.imul((a * 374761393 + b * 668265263) | 0, 1274126177)
  h ^= h >>> 13
  h = Math.imul(h, 1103515245)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

const fract = (v: number): number => v - Math.floor(v)

/**
 * One face of smoke: the unit square mapped by (e1, e2) from `o`. A dark
 * translucent haze with two soft blobs drifting through it, wrapping at the
 * edges so the drift never jumps.
 */
function smokeFace(ctx: CanvasRenderingContext2D, o: Pt, e1: Pt, e2: Pt, shade: number, phase: number, seed: number): void {
  ctx.save()
  ctx.transform(e1[0], e1[1], e2[0], e2[1], o[0], o[1])
  ctx.beginPath()
  ctx.rect(0, 0, 1, 1)
  ctx.clip()
  ctx.fillStyle = 'rgba(34, 38, 48, 0.66)'
  ctx.fillRect(-0.01, -0.01, 1.02, 1.02)
  for (let k = 0; k < 2; k++) {
    const cx = fract(h01(seed, k) + phase * (0.05 + 0.03 * k))
    const cy = fract(h01(seed, k + 7) + phase * (0.035 - 0.02 * k))
    const r = 0.42 + 0.2 * h01(seed, k + 3)
    const l = 120 + Math.floor(50 * h01(seed, k + 5))
    for (const dx of cx > 0.5 ? [0, -1] : [0, 1]) {
      for (const dy of cy > 0.5 ? [0, -1] : [0, 1]) {
        const g = ctx.createRadialGradient(cx + dx, cy + dy, 0, cx + dx, cy + dy, r)
        g.addColorStop(0, `rgba(${l}, ${l + 6}, ${l + 16}, 0.34)`)
        g.addColorStop(1, `rgba(${l}, ${l + 6}, ${l + 16}, 0)`)
        ctx.fillStyle = g
        ctx.fillRect(cx + dx - r, cy + dy - r, 2 * r, 2 * r)
      }
    }
  }
  if (shade) { ctx.fillStyle = `rgba(0, 0, 0, ${shade})`; ctx.fillRect(-0.01, -0.01, 1.02, 1.02) }
  ctx.strokeStyle = 'rgba(200, 212, 230, 0.3)'
  ctx.lineWidth = 0.035
  ctx.strokeRect(0, 0, 1, 1)
  ctx.restore()
}

/** One face of a revealed block: its tile, or its flat colour until the tile loads, darkened by `shade`. */
function tileFace(ctx: CanvasRenderingContext2D, img: CanvasImageSource | null, kind: BlockKind, o: Pt, e1: Pt, e2: Pt, shade: number, solid = false): void {
  ctx.save()
  ctx.transform(e1[0], e1[1], e2[0], e2[1], o[0], o[1])
  if (kind.clear && !solid) ctx.globalAlpha = 0.74
  // A material's picture is smooth lines, not the 16 by 16 pixels rock is.
  if (isMade(kind.id)) ctx.imageSmoothingEnabled = true
  // A material's picture is clear behind: it stands on its tint here as in the isometric drawing.
  const tint = img ? materialTint(kind.id) : null
  if (tint) { ctx.fillStyle = tint.face; ctx.fillRect(-0.01, -0.01, 1.02, 1.02) }
  if (img) ctx.drawImage(img, -0.01, -0.01, 1.02, 1.02)
  else { ctx.fillStyle = kind.color; ctx.fillRect(-0.01, -0.01, 1.02, 1.02) }
  if (shade) { ctx.fillStyle = `rgba(0, 0, 0, ${shade})`; ctx.fillRect(-0.01, -0.01, 1.02, 1.02) }
  ctx.globalAlpha = kind.glow ? 0.7 : 0.35
  ctx.strokeStyle = kind.edge
  ctx.lineWidth = 0.04
  ctx.strokeRect(0, 0, 1, 1)
  ctx.restore()
}

/**
 * One face of a crafted material's cell: no tile, a quiet flat face in the material's tint (materials/materialTints.ts)
 * darkened by `shade`, and a clean outline in its colour, so each cell says one material and neighbours stay apart.
 */
function tintFace(ctx: CanvasRenderingContext2D, tint: MaterialTint, clear: boolean, o: Pt, e1: Pt, e2: Pt, shade: number): void {
  ctx.save()
  ctx.transform(e1[0], e1[1], e2[0], e2[1], o[0], o[1])
  if (clear) ctx.globalAlpha = GLASS_FILL
  ctx.fillStyle = tint.face
  ctx.fillRect(-0.01, -0.01, 1.02, 1.02)
  if (shade) { ctx.fillStyle = `rgba(0, 0, 0, ${shade})`; ctx.fillRect(-0.01, -0.01, 1.02, 1.02) }
  ctx.globalAlpha = TINT_EDGE
  ctx.strokeStyle = tint.edge
  ctx.lineWidth = 0.05
  ctx.strokeRect(0, 0, 1, 1)
  ctx.restore()
}
/** How strong a tinted cell's outline is (rock's is 0.35), and the shades of its three faces: further apart than rock's, since no tile tells them apart. */
const TINT_EDGE = 0.8
/** How filled a clear material's cell is: enough to count as a cell, with what is behind it still showing a little. */
const GLASS_FILL = 0.9
const TINT_SHADE = { top: 0, z: 0.3, x: 0.52 }
/** How wide a material's icon stands in its cell (materialTints.ts `icon`), in blocks: inside the box's outline, a hexagon 2 cos 30 wide and 2 tall. */
export const ICON_SIDE = 1.3
/** Where a material's icon goes in a cell whose middle is drawn at `c`, `u` pixels to a block: its top left and size. */
export function iconPlace(c: readonly [number, number], u: number): [number, number, number, number] {
  const s = ICON_SIDE * u
  return [c[0] - s / 2, c[1] - s / 2, s, s]
}
/**
 * A small cell, in the drawing's own units (points) to a block: under it a buried cell is not outlined, and a piece is
 * drawn from a copy made small once (smallPiece), so a thumbnail never shrinks the full picture cell by cell.
 */
export const PIECE_MIN_UNIT = 14
/** How wide the small copy of a piece is, in pixels: enough for a cell under PIECE_MIN_UNIT at twice the pixel ratio. */
const SMALL_PIECE_PX = 64
const smallPieces = new WeakMap<object, CanvasImageSource>()
/** A piece's picture made small once, smoothly, for cells under PIECE_MIN_UNIT; the picture itself where there is no canvas. */
function smallPiece(img: CanvasImageSource): CanvasImageSource {
  const had = smallPieces.get(img)
  if (had) return had
  const w = Number((img as HTMLImageElement).naturalWidth ?? 0), h = Number((img as HTMLImageElement).naturalHeight ?? 0)
  if (typeof document === 'undefined' || !(w > SMALL_PIECE_PX) || !(h > 0)) return img
  const cv = document.createElement('canvas')
  cv.width = SMALL_PIECE_PX
  cv.height = Math.max(1, Math.round((h * SMALL_PIECE_PX) / w))
  const c = cv.getContext('2d')
  if (!c) return img
  c.imageSmoothingEnabled = true
  c.imageSmoothingQuality = 'high'
  c.drawImage(img, 0, 0, cv.width, cv.height)
  smallPieces.set(img, cv)
  return cv
}
/** How strong the outline of a cell is that no face of shows from this side, drawn through what covers it. */
const BURIED_LINE = 0.6

/**
 * A cell in lines, in `color`: its outline and the three edges that meet at its near top corner. `o` is its low corner
 * (0, 0, 0) on screen, `u` the drawing's units to a block.
 */
function cellLines(ctx: CanvasRenderingContext2D, color: string, o: Pt, u: number): void {
  const c = ISO_C * u, h = u / 2
  ctx.strokeStyle = color
  ctx.beginPath()
  ctx.moveTo(o[0], o[1]); ctx.lineTo(o[0] + c, o[1] + h); ctx.lineTo(o[0] + 2 * c, o[1]); ctx.lineTo(o[0] + 2 * c, o[1] - u)
  ctx.lineTo(o[0] + c, o[1] - u - h); ctx.lineTo(o[0], o[1] - u); ctx.closePath()
  ctx.moveTo(o[0] + c, o[1] - u + h); ctx.lineTo(o[0] + c, o[1] + h)
  ctx.moveTo(o[0] + c, o[1] - u + h); ctx.lineTo(o[0], o[1] - u)
  ctx.moveTo(o[0] + c, o[1] - u + h); ctx.lineTo(o[0] + 2 * c, o[1] - u)
  ctx.stroke()
}

/** The shades of a block's top, its -Z face (left) and its +X face (right). */
const SHADE = { top: 0, z: 0.22, x: 0.4 }

/**
 * The isometric drawing of the box: revealed cells as cubes with their real
 * tiles (a crafted material as a cell in its tint with its piece on it),
 * hidden ones as smoke, back to front, inside a faint outline of the box. Faces against a drawn neighbour are skipped (a clear block's
 * neighbours keep theirs, since they show through it).
 */
export function drawIso(ctx: CanvasRenderingContext2D, view: FinderView, opts: IsoOpts): void {
  const size = view.size
  const [sx, sy, sz] = size
  const L = isoLayout(size, opts)
  const e = Math.min(1, Math.max(0, opts.exploded ?? 0))
  const phase = opts.smokePhase ?? 0
  const tiles = opts.tiles ?? TILE_IMAGES
  const order = isoOrder(view, opts.cutaway)
  const drawn = new Set(order)
  // Every size shows the pieces: each is the block it places (2.73.0), so it reads as that block even in a list's thumbnail.
  const pieces = opts.pieces === false ? null : opts.pieces ?? PIECE_IMAGES
  const small = L.u < PIECE_MIN_UNIT
  const lw = Math.max(0.75, L.u * 0.035)

  ctx.save()
  ctx.imageSmoothingEnabled = false
  ctx.lineCap = 'round'

  const line = (a: Pt, b: Pt): void => { ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke() }
  if (opts.floor) {
    ctx.strokeStyle = 'rgba(160, 220, 255, 0.16)'
    ctx.lineWidth = lw
    for (let i = 0; i <= sx; i++) line(isoPoint(L, i, 0, 0), isoPoint(L, i, 0, sz))
    for (let j = 0; j <= sz; j++) line(isoPoint(L, 0, 0, j), isoPoint(L, sx, 0, j))
    // From the build's +Z face, a dotted line along +Z to the black sun just beyond the box (see placeSun).
    const sp = L.sun ?? placeSun(size, [...[0, sx].flatMap((X) => [0, sy].flatMap((Y) => [0, sz].map((Z) => isoRaw(X, Y, Z))))], L.u)
    const scr = (q: Pt): Pt => [L.ox + q[0] * L.u, L.oy + q[1] * L.u]
    const a = scr(sp.a), b = scr(sp.b)
    ctx.strokeStyle = 'rgba(212, 140, 255, 0.85)'
    const rr = sp.r * L.u
    ctx.lineWidth = Math.max(1, rr * 0.16)
    ctx.setLineDash([Math.max(2, rr * 0.5), Math.max(2, rr * 0.4)])
    line(a, b)
    ctx.setLineDash([])
    const d: Pt = [b[0] - a[0], b[1] - a[1]]
    const len = Math.hypot(d[0], d[1]) || 1
    const ux = d[0] / len, uy = d[1] / len, hs = Math.max(3, rr * 0.7)
    ctx.fillStyle = 'rgba(212, 140, 255, 0.9)'
    ctx.beginPath()
    ctx.moveTo(b[0] + ux * hs, b[1] + uy * hs)
    ctx.lineTo(b[0] - uy * hs * 0.6, b[1] + ux * hs * 0.6)
    ctx.lineTo(b[0] + uy * hs * 0.6, b[1] - ux * hs * 0.6)
    ctx.closePath()
    ctx.fill()
    const s = scr(sp.s)
    const r = sp.r * L.u
    drawBlackSun(ctx, s[0], s[1], r)
    ctx.font = `600 ${Math.round(sp.font * L.u)}px ui-monospace, monospace`
    ctx.fillStyle = SUN_CORE
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    ctx.fillText('+Z', s[0] + r * 1.8, s[1])
  }

  // The box's three back edges, behind everything.
  ctx.strokeStyle = 'rgba(160, 220, 255, 0.22)'
  ctx.lineWidth = lw
  ctx.setLineDash([lw * 3, lw * 3])
  const O = isoPoint(L, 0, 0, sz)
  line(O, isoPoint(L, sx, 0, sz)); line(O, isoPoint(L, 0, sy, sz)); line(O, isoPoint(L, 0, 0, 0))
  ctx.setLineDash([])

  const covers = (j: number): boolean => {
    if (!drawn.has(j)) return false
    const id = view.revealed.get(j)
    return id === undefined || !blockKind(id)?.clear
  }
  /** Whether the cell at a place is a pane of crafted glass, drawn. */
  const veils = (x: number, y: number, z: number): boolean => {
    if (x < 0 || y < 0 || z < 0 || x >= sx || y >= sy || z >= sz) return false
    const j = cellIndex(size, x, y, z), id = drawn.has(j) ? view.revealed.get(j) : undefined
    return id !== undefined && !!materialTint(id) && !!blockKind(id)?.clear
  }
  // Known cells no face of which shows from this side, to be outlined through what covers them; and those that show one.
  const buried: Array<[number, Pt, string]> = []
  const shown = new Set<number>()
  for (const i of order) {
    const [X, Y, Z] = cellAt(size, i)
    const lift = e * Y * L.gap
    // The faces a viewer at the (+X, +Y, -Z) corner sees: the top, the -Z face (left) and the +X face (right).
    const top = Y + 1 >= sy || !covers(cellIndex(size, X, Y + 1, Z)) || e > 0
    const zf = Z === 0 || !covers(cellIndex(size, X, Y, Z - 1))
    const xf = X + 1 >= sx || !covers(cellIndex(size, X + 1, Y, Z))
    const p = (a: number, b: number, c: number): Pt => isoPoint(L, a, b, c, lift)
    const T = p(X, Y + 1, Z), TX = p(X + 1, Y + 1, Z), TZ = p(X, Y + 1, Z + 1)
    const dX: Pt = [TX[0] - T[0], TX[1] - T[1]]
    const dZ: Pt = [TZ[0] - T[0], TZ[1] - T[1]]
    const down: Pt = [0, L.u]
    const kept = view.revealed.get(i)
    const id = kept !== undefined && tiles.shown ? tiles.shown(kept) : kept
    if (id === undefined) {
      const seed = X * 7 + Y * 131 + Z * 29
      if (top) smokeFace(ctx, T, dX, dZ, SHADE.top, phase, seed)
      if (zf) smokeFace(ctx, T, dX, down, SHADE.z, phase + 3, seed + 1)
      if (xf) smokeFace(ctx, TX, dZ, down, SHADE.x, phase + 6, seed + 2)
    } else {
      const kind = blockKind(id)
      if (!kind) continue
      const tint = materialTint(id)
      // A face behind a pane of crafted glass is open but hardly seen (the pane is nearly solid, its piece on it): a
      // cell with no other open face is outlined as a buried one is.
      const veiled = !(top && !(e === 0 && veils(X, Y + 1, Z))) && !(zf && !veils(X, Y, Z - 1)) && !(xf && !veils(X + 1, Y, Z))
      if (!top && !zf && !xf) { if (L.u >= PIECE_MIN_UNIT) buried.push([i, p(X, Y, Z), tint?.edge ?? kind.edge]); else continue }
      else if (veiled && L.u >= PIECE_MIN_UNIT) buried.push([i, p(X, Y, Z), tint?.edge ?? kind.edge])
      else shown.add(i)
      if (!top && !zf && !xf) continue
      if (tint) {
        if (top) tintFace(ctx, tint, !!kind.clear, T, dX, dZ, TINT_SHADE.top)
        if (zf) tintFace(ctx, tint, !!kind.clear, T, dX, down, TINT_SHADE.z)
        if (xf) tintFace(ctx, tint, !!kind.clear, TX, dZ, down, TINT_SHADE.x)
        // The piece itself on its cell, where any of the cell shows and it is large enough to read; or, for a piece too
        // thin to tell there (materialTints.ts `icon`), its picture upright in the middle of the box.
        const img = (top || zf || xf) && pieces ? pieces.get(id) : null
        if (img) {
          const at = tint.icon ? iconPlace(p(X + 0.5, Y + 0.5, Z + 0.5), L.u) : isoSheetPlace(p(X, Y, Z), L.u)
          ctx.save()
          ctx.imageSmoothingEnabled = true
          ctx.imageSmoothingQuality = 'high'
          ctx.drawImage(small ? smallPiece(img) : img, at[0], at[1], at[2], at[3])
          ctx.restore()
        }
        continue
      }
      if (top) tileFace(ctx, tiles.get(id, 0), kind, T, dX, dZ, SHADE.top)
      if (zf) tileFace(ctx, tiles.get(id, 1), kind, T, dX, down, SHADE.z)
      if (xf) tileFace(ctx, tiles.get(id, 1), kind, TX, dZ, down, SHADE.x)
    }
  }

  // In a build large enough to read (14 points a cell): what is inside and of another material than anything it
  // touches that shows (a core wrapped in other blocks, not the middle of a slab whose edge is seen) is a faint outline
  // in its own colour, so it is found without the cutaway.
  if (buried.length) {
    // A buried cell joined, through cells of its own material, to one that shows is told by that one.
    const told = new Set<number>()
    const queue = [...shown]
    for (let q = 0; q < queue.length; q++) {
      const j = queue[q], id = view.revealed.get(j), [x, y, z] = cellAt(size, j)
      for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
        const nx = x + dx, ny = y + dy, nz = z + dz
        if (nx < 0 || ny < 0 || nz < 0 || nx >= sx || ny >= sy || nz >= sz) continue
        const k = cellIndex(size, nx, ny, nz)
        if (told.has(k) || shown.has(k) || !drawn.has(k) || view.revealed.get(k) !== id) continue
        told.add(k); queue.push(k)
      }
    }
    ctx.save()
    ctx.globalAlpha = BURIED_LINE
    ctx.lineWidth = Math.max(0.75, L.u * 0.04)
    ctx.lineJoin = 'round'
    ctx.setLineDash([L.u * 0.09, L.u * 0.07])
    for (const [i, o, color] of buried) if (!told.has(i)) cellLines(ctx, color, o, L.u)
    ctx.restore()
  }

  // The nine edges in front, faint, over the build: the cage it sits in (every edge but the three at the far corner, (0, 0, sz)).
  ctx.strokeStyle = 'rgba(160, 220, 255, 0.26)'
  ctx.lineWidth = lw
  const P = (a: number, b: number, c: number): Pt => isoPoint(L, a, b, c)
  line(P(sx, 0, sz), P(sx, sy, sz)); line(P(sx, 0, sz), P(sx, 0, 0))
  line(P(0, sy, sz), P(sx, sy, sz)); line(P(0, sy, sz), P(0, sy, 0))
  line(P(0, 0, 0), P(sx, 0, 0)); line(P(0, 0, 0), P(0, sy, 0))
  line(P(sx, sy, 0), P(0, sy, 0)); line(P(sx, sy, 0), P(sx, 0, 0)); line(P(sx, sy, 0), P(sx, sy, sz))
  ctx.restore()
}

/** The convex hull of points (monotone chain), counter-clockwise on screen. */
function hull(pts: Pt[]): Pt[] {
  const s = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const cross = (o: Pt, a: Pt, b: Pt): number => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
  const lower: Pt[] = [], upper: Pt[] = []
  for (const p of s) { while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 1e-9) lower.pop(); lower.push(p) }
  for (const p of s.reverse()) { while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 1e-9) upper.pop(); upper.push(p) }
  return lower.slice(0, -1).concat(upper.slice(0, -1))
}

/** Point in a convex polygon (either winding). */
function inConvex(pts: Pt[], x: number, y: number): boolean {
  let sign = 0
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length]
    const c = (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0])
    if (c === 0) continue
    const s = c > 0 ? 1 : -1
    if (sign === 0) sign = s
    else if (s !== sign) return false
  }
  return true
}

/**
 * The front-most occupied cell under a point of the isometric drawing drawn
 * with the same options, or null: each drawn cube's outline (a hexagon),
 * tested back to front, the last hit wins.
 */
export function isoHit(view: FinderView, opts: IsoOpts, px: number, py: number): number | null {
  const L = isoLayout(view.size, opts)
  const e = Math.min(1, Math.max(0, opts.exploded ?? 0))
  let hit: number | null = null
  for (const i of isoOrder(view, opts.cutaway)) {
    const [X, Y, Z] = cellAt(view.size, i)
    const lift = e * Y * L.gap
    const p = (a: number, b: number, c: number): Pt => isoPoint(L, a, b, c, lift)
    // The cube's outline on screen: the hull of its eight corners.
    const corners: Pt[] = []
    for (const a of [X, X + 1]) for (const b of [Y, Y + 1]) for (const c of [Z, Z + 1]) corners.push(p(a, b, c))
    if (inConvex(hull(corners), px, py)) hit = i
  }
  return hit
}

/** One cell of a view along an axis: the first block met, and how many empty cells deep it sits. */
export interface AxisCell {
  col: number
  row: number
  index: number
  depth: number
}

/**
 * A view along an axis as a grid: for each cell of the picture, the first
 * occupied cell met looking in, or null. From above ('y', looking down -Y):
 * columns X, rows Z from +Z at the top (the sun at the top edge). Facing the
 * sun ('z', from the -Z side looking along +Z): columns X, rows Y from the
 * top, the first block met counting from z = 0. From +X ('x', looking along
 * -X): columns Z with +Z on the right, rows Y from the top. From the other
 * side of each ('-y', '-z', '-x') the rows stay and the columns run the other
 * way, as they do for someone standing there.
 */
export function axisGrid(view: FinderView, axis: AxisView): { cols: number; rows: number; cells: Array<AxisCell | null> } {
  const [sx, sy, sz] = view.size
  const { along, other } = axisOf(axis)
  const cols = along === 'x' ? sz : sx
  const rows = along === 'y' ? sz : sy
  const deep = along === 'x' ? sx : along === 'y' ? sy : sz
  // The high side is met first from +X and from above; facing the sun, the low one.
  const fromHigh = (along === 'z') === other
  const cells: Array<AxisCell | null> = []
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const c = other ? cols - 1 - col : col, r = rows - 1 - row
      let found: AxisCell | null = null
      for (let depth = 0; depth < deep && !found; depth++) {
        const d = fromHigh ? deep - 1 - depth : depth
        const index = along === 'x' ? cellIndex(view.size, d, r, c) : along === 'y' ? cellIndex(view.size, c, d, r) : cellIndex(view.size, c, r, d)
        if (view.occupied[index]) found = { col, row, index, depth }
      }
      cells.push(found)
    }
  }
  return { cols, rows, cells }
}

/** Which axis a view looks along, and whether from its other side. */
function axisOf(axis: AxisView): { along: 'x' | 'y' | 'z'; other: boolean } {
  return axis === '-x' ? { along: 'x', other: true } : axis === '-y' ? { along: 'y', other: true } : axis === '-z' ? { along: 'z', other: true } : { along: axis, other: false }
}

export interface FlatOpts {
  /** The box to draw into: `size` wide and `height` (default `size`) tall; the grid is centred in it. */
  x: number
  y: number
  size: number
  height?: number
  smokePhase?: number
  tiles?: TileImages
}

/** A grid's cell size and origin inside the box. Whole pixels when the cells are big enough to show it. */
function flatLayout(cols: number, rows: number, opts: FlatOpts): { c: number; ox: number; oy: number } {
  const h = opts.height ?? opts.size
  let c = Math.min(opts.size / cols, h / rows)
  if (c >= 6) c = Math.floor(c)
  return { c, ox: opts.x + (opts.size - c * cols) / 2, oy: opts.y + (h - c * rows) / 2 }
}

/** The face every flat drawing shows, from above too: the picture the parts list and the bag have (tileUrl). */
const FLAT_FACE = 1
/** How dark the deepest block of a view along an axis is drawn: light enough that each block keeps its own look. */
const DEEPEST_SHADE = 0.3

/** The edge of a flat drawing's grid, so where a block sits in it can be counted from the side. */
function gridEdge(ctx: CanvasRenderingContext2D, ox: number, oy: number, w: number, h: number): void {
  ctx.strokeStyle = 'rgba(160, 220, 255, 0.5)'
  ctx.lineWidth = 1
  ctx.strokeRect(ox + 0.5, oy + 0.5, w - 1, h - 1)
}

/** One square cell: the block's own picture, solid (or its flat colour) if revealed, smoke if hidden. */
function flatCell(ctx: CanvasRenderingContext2D, view: FinderView, index: number, px: number, py: number, c: number, phase: number, tiles: TileImages, seed: number): void {
  if (isSmoke(view, index)) { smokeFace(ctx, [px, py], [c, 0], [0, c], 0, phase, seed); return }
  const kept = view.revealed.get(index)!
  const id = tiles.shown ? tiles.shown(kept) : kept
  const kind = blockKind(id)
  if (kind) tileFace(ctx, tiles.get(id, FLAT_FACE), kind, [px, py], [c, 0], [0, c], 0, true)
}

/** The view along an axis (axisGrid): each cell the first block met, darker the deeper it sits. */
export function drawAxisView(ctx: CanvasRenderingContext2D, view: FinderView, axis: AxisView, opts: FlatOpts): void {
  const g = axisGrid(view, axis)
  const { c, ox, oy } = flatLayout(g.cols, g.rows, opts)
  const tiles = opts.tiles ?? TILE_IMAGES
  const [sx, sy, sz] = view.size
  const deepest = Math.max(1, { x: sx, y: sy, z: sz }[axisOf(axis).along] - 1)
  ctx.save()
  ctx.imageSmoothingEnabled = false
  g.cells.forEach((cell, k) => {
    const col = k % g.cols, row = Math.floor(k / g.cols)
    const px = ox + col * c, py = oy + row * c
    if (cell) {
      flatCell(ctx, view, cell.index, px, py, c, (opts.smokePhase ?? 0) + col * 0.7 + row * 1.3, tiles, col * 5 + row * 11)
      if (cell.depth) { ctx.fillStyle = `rgba(2, 10, 24, ${DEEPEST_SHADE * Math.sqrt(cell.depth / deepest)})`; ctx.fillRect(px, py, c, c) }
    }
    ctx.strokeStyle = cell ? 'rgba(234, 246, 255, 0.55)' : 'rgba(160, 220, 255, 0.2)'
    ctx.lineWidth = 1
    ctx.strokeRect(px + 0.5, py + 0.5, c - 1, c - 1)
  })
  gridEdge(ctx, ox, oy, g.cols * c, g.rows * c)
  ctx.restore()
}

/**
 * A section through one layer, seen from above (as 'y': X across, +Z up, the
 * sun at the top edge): its blocks, and any sealed hollow (enclosedEmpty)
 * marked with a dashed red square.
 */
export function drawSection(ctx: CanvasRenderingContext2D, view: FinderView, layer: number, opts: CutOpts): void {
  const [sx, , sz] = view.size
  drawPlane(ctx, view, sx, sz, (col, row) => [col, layer, sz - 1 - row], opts)
}

/** An upright cut one block thick: along Z at one X, seen as from +X ('x'), or along X at one Z, seen as facing the sun ('z'). */
export interface UprightCut { seen: 'x' | 'z'; at: number }

/** The two upright cuts through the middle: lengthwise, along the longer of X and Z (Z when they are even), then crosswise. */
export function middleCuts([sx, , sz]: Size): { lengthwise: UprightCut; crosswise: UprightCut } {
  const alongZ: UprightCut = { seen: 'x', at: Math.floor(sx / 2) }, alongX: UprightCut = { seen: 'z', at: Math.floor(sz / 2) }
  return sz >= sx ? { lengthwise: alongZ, crosswise: alongX } : { lengthwise: alongX, crosswise: alongZ }
}

/** An upright cut drawn flat, as a layer is: its blocks, and any sealed hollow it passes through. */
export function drawUpright(ctx: CanvasRenderingContext2D, view: FinderView, cut: UprightCut, opts: CutOpts): void {
  const [sx, sy, sz] = view.size
  if (cut.seen === 'x') drawPlane(ctx, view, sz, sy, (col, row) => [cut.at, sy - 1 - row, col], opts)
  else drawPlane(ctx, view, sx, sy, (col, row) => [col, sy - 1 - row, cut.at], opts)
}

type CutOpts = FlatOpts & { hollow?: ReadonlySet<number> }

/** One slab of cells drawn flat: `at` says which cell stands at a column and a row of the picture. */
function drawPlane(ctx: CanvasRenderingContext2D, view: FinderView, cols: number, rows: number, at: (col: number, row: number) => [number, number, number], opts: CutOpts): void {
  const { c, ox, oy } = flatLayout(cols, rows, opts)
  const tiles = opts.tiles ?? TILE_IMAGES
  ctx.save()
  ctx.imageSmoothingEnabled = false
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const [x, y, z] = at(col, row)
      const i = cellIndex(view.size, x, y, z)
      const px = ox + col * c, py = oy + row * c
      if (view.occupied[i]) flatCell(ctx, view, i, px, py, c, (opts.smokePhase ?? 0) + x + z, tiles, x * 3 + z * 7 + y * 13)
      else if (opts.hollow?.has(i)) {
        ctx.strokeStyle = 'rgba(255, 90, 126, 0.75)'
        ctx.lineWidth = 1
        ctx.setLineDash([3, 2])
        const inset = Math.max(1.5, c * 0.15)
        ctx.strokeRect(px + inset, py + inset, c - 2 * inset, c - 2 * inset)
        ctx.setLineDash([])
      }
      ctx.strokeStyle = view.occupied[i] ? 'rgba(234, 246, 255, 0.5)' : 'rgba(160, 220, 255, 0.2)'
      ctx.lineWidth = 1
      ctx.strokeRect(px + 0.5, py + 0.5, c - 1, c - 1)
    }
  }
  gridEdge(ctx, ox, oy, cols * c, rows * c)
  ctx.restore()
}

/** ONOSENDAI's black sun: a bright violet ring round a black centre, with a soft violet glow. */
export function drawBlackSun(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number): void {
  ctx.save()
  ctx.beginPath()
  ctx.arc(cx, cy, r * 1.35, 0, Math.PI * 2)
  ctx.strokeStyle = 'rgba(212, 140, 255, 0.3)'
  ctx.lineWidth = Math.max(1, r * 0.4)
  ctx.stroke()
  ctx.shadowColor = SUN_GLOW
  ctx.shadowBlur = r * 1.4
  ctx.beginPath()
  ctx.arc(cx, cy, r, 0, Math.PI * 2)
  ctx.fillStyle = '#000000'
  ctx.fill()
  ctx.lineWidth = Math.max(1.4, r * 0.26)
  ctx.strokeStyle = SUN_CORE
  ctx.stroke()
  ctx.restore()
}

/**
 * Each axis's direction on screen in each view; null where it runs straight
 * in or out of the picture: +X toward the viewer in 'x' (a ring round a dot),
 * +Z away from the viewer in 'z' (the black sun, straight ahead). These match the drawings: the isometric one and the three views.
 */
export const COMPASS_DIRS: Readonly<Record<CompassOrientation, Readonly<Record<'X' | 'Y' | 'Z', Pt | null>>>> = {
  iso: { X: [ISO_C, 0.5], Y: [0, -1], Z: [ISO_C, -0.5] },
  z: { X: [1, 0], Y: [0, -1], Z: null },
  y: { X: [1, 0], Y: null, Z: [0, -1] },
  x: { X: null, Y: [0, -1], Z: [1, 0] },
  '-iso': { X: [-ISO_C, -0.5], Y: [0, -1], Z: [-ISO_C, 0.5] },
  '-z': { X: [-1, 0], Y: [0, -1], Z: null },
  '-y': { X: [-1, 0], Y: null, Z: [0, -1] },
  '-x': { X: null, Y: [0, -1], Z: [-1, 0] },
}

/**
 * The XYZ compass (X red, Y green, Z blue) with the black sun past +Z,
 * turned to match a view. An axis pointing at the viewer is a ring round a
 * dot with its sign (+X, or -X from the other side); facing the sun, the ring
 * is the black sun itself, as the app's compass draws it end on.
 */
export function drawCompass(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, orientation: CompassOrientation): void {
  const D = COMPASS_DIRS[orientation]
  const L = r * 0.52
  ctx.save()
  ctx.beginPath()
  ctx.arc(cx, cy, r, 0, Math.PI * 2)
  ctx.fillStyle = 'rgba(2, 8, 18, 0.72)'
  ctx.fill()
  ctx.strokeStyle = 'rgba(234, 246, 255, 0.28)'
  ctx.lineWidth = Math.max(1, r * 0.025)
  ctx.stroke()
  ctx.font = `700 ${Math.max(7, Math.round(r * 0.24))}px ui-monospace, monospace`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.lineCap = 'round'
  // Draw the axes pointing down the screen last, so the nearer ones sit on top.
  const axes = (['X', 'Y', 'Z'] as const).slice().sort((a, b) => (D[a]?.[1] ?? 2) - (D[b]?.[1] ?? 2))
  for (const ax of axes) {
    const d = D[ax]
    const col = AXIS_COLOR[ax]
    if (!d) {
      if (orientation === 'z') { drawBlackSun(ctx, cx, cy, r * 0.17); continue }
      ctx.beginPath()
      ctx.arc(cx, cy, r * 0.13, 0, Math.PI * 2)
      ctx.strokeStyle = col
      ctx.lineWidth = Math.max(1.2, r * 0.05)
      ctx.stroke()
      ctx.beginPath()
      ctx.arc(cx, cy, r * 0.045, 0, Math.PI * 2)
      ctx.fillStyle = col
      ctx.fill()
      ctx.fillText(`${orientation === '-x' || orientation === '-y' ? '\u2212' : '+'}${ax}`, cx + r * 0.3, cy - r * 0.26)
      continue
    }
    const ex = cx + d[0] * L, ey = cy + d[1] * L
    ctx.strokeStyle = col
    ctx.lineWidth = Math.max(1.4, r * 0.06)
    ctx.beginPath()
    ctx.moveTo(cx, cy)
    ctx.lineTo(ex, ey)
    ctx.stroke()
    const hs = r * 0.15, nx = -d[1], ny = d[0]
    ctx.fillStyle = col
    ctx.beginPath()
    ctx.moveTo(ex + d[0] * hs, ey + d[1] * hs)
    ctx.lineTo(ex + nx * hs * 0.6, ey + ny * hs * 0.6)
    ctx.lineTo(ex - nx * hs * 0.6, ey - ny * hs * 0.6)
    ctx.closePath()
    ctx.fill()
    if (ax === 'Z') drawBlackSun(ctx, cx + d[0] * (L + r * 0.33), cy + d[1] * (L + r * 0.33), r * 0.1)
    else ctx.fillText(ax, cx + d[0] * (L + r * 0.3), cy + d[1] * (L + r * 0.3))
  }
  ctx.restore()
}

/**
 * The empty cells sealed inside the build: those no path of empty cells
 * (through faces) connects to the outside of the box.
 */
export function enclosedEmpty(view: FinderView): Set<number> {
  const [sx, sy, sz] = view.size
  const px = sx + 2, py = sy + 2, pz = sz + 2
  const seen = new Uint8Array(px * py * pz)
  const at = (x: number, y: number, z: number): number => x + px * (z + pz * y)
  const solidAt = (x: number, y: number, z: number): boolean =>
    x >= 1 && x <= sx && y >= 1 && y <= sy && z >= 1 && z <= sz && view.occupied[cellIndex(view.size, x - 1, y - 1, z - 1)]
  const stack: Array<[number, number, number]> = [[0, 0, 0]]
  seen[0] = 1
  while (stack.length) {
    const [x, y, z] = stack.pop()!
    for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
      const a = x + dx, b = y + dy, c = z + dz
      if (a < 0 || b < 0 || c < 0 || a >= px || b >= py || c >= pz) continue
      const k = at(a, b, c)
      if (seen[k] || solidAt(a, b, c)) continue
      seen[k] = 1
      stack.push([a, b, c])
    }
  }
  const out = new Set<number>()
  view.occupied.forEach((occ, i) => {
    if (occ) return
    const [x, y, z] = cellAt(view.size, i)
    if (!seen[at(x + 1, y + 1, z + 1)]) out.add(i)
  })
  return out
}

/**
 * The occupied cells with another block between them and every side of the box but its underside. The sheet draws
 * the build from above, from -Z and from +X (and the isometric from that corner); nothing looks up at it. So a block
 * that would show only from below is as hidden as one sealed in (the Aurora's Glowcore, at the centre of its bottom
 * layer under the Auroric; owner, 2026-12-18: "the aurora blueprint is missing the cutaway so you can't see the
 * glowcore"). The other three sides still count as showing a block, as they always have.
 */
export function buriedCells(view: FinderView): Set<number> {
  const size = view.size
  const out = new Set<number>()
  view.occupied.forEach((occ, i) => {
    if (!occ) return
    const p = cellAt(size, i)
    for (let axis = 0; axis < 3; axis++) {
      for (const dir of [-1, 1]) {
        // From below: no view.
        if (axis === 1 && dir === -1) continue
        let clear = true
        const q: [number, number, number] = [p[0], p[1], p[2]]
        for (q[axis] += dir; q[axis] >= 0 && q[axis] < size[axis]; q[axis] += dir) {
          if (view.occupied[cellIndex(size, q[0], q[1], q[2])]) { clear = false; break }
        }
        if (clear) return
      }
    }
    out.add(i)
  })
  return out
}

/** Whether the build has an inside worth a cutaway: a sealed hollow, or blocks no outside view shows. */
export function hasInterior(view: FinderView): boolean {
  return enclosedEmpty(view).size > 0 || buriedCells(view).size > 0
}

/**
 * Whether EXAMINE shows the cutaway panel (a section through every layer, then the model with its front quarter cut
 * away): for a build with an inside, and for every game blueprint whatever its shape. A game recipe is built from its
 * sheet, so its layers are always drawn, even where every block also shows from outside (owner, 2026-12-19: "the
 * missile battery blueprint is missing the layers cutaways"; the battery is a solid 2 by 4 by 2, every block on its
 * surface, and so were the Compiler and the Missile).
 */
export function showsCutaway(view: FinderView, game = false): boolean {
  return game || hasInterior(view)
}

/* ---------- Tile pictures, loaded once ---------- */

const images = new Map<string, HTMLImageElement>()
const listeners = new Set<() => void>()
let notifying = false

/** How long the any-block cell shows each block, ms. */
export const ANY_CYCLE_MS = 900

function reducedMotion(): boolean {
  try { return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches } catch { return false }
}

function loaded(): void {
  if (notifying) return
  notifying = true
  setTimeout(() => { notifying = false; for (const fn of [...listeners]) fn() }, 0)
}

/**
 * The block tiles as images (tiles.ts tileUrl), each made and loaded once for
 * the page. `get` answers null until a picture has loaded (the drawing uses
 * flat colours meanwhile); `onLoad` hears when more have loaded, batched, to
 * draw again.
 */
export const TILE_IMAGES: TileImages & { onLoad(fn: () => void): () => void } = {
  get(id: number, face: number): CanvasImageSource | null {
    const kind = blockKind(id)
    if (!kind || typeof Image === 'undefined') return null
    const key = `${kind.id}:${face}`
    let img = images.get(key)
    if (!img) {
      const url = tileUrl(kind, face)
      if (!url) return null
      img = new Image()
      img.onload = loaded
      img.src = url
      images.set(key, img)
    }
    return img.complete && img.naturalWidth > 0 ? img : null
  },
  onLoad(fn: () => void): () => void {
    listeners.add(fn)
    return () => { listeners.delete(fn) }
  },
}

/** The materials' pieces for the isometric drawing (materials/pieceIso.ts); a picture that loads later is heard by `TILE_IMAGES.onLoad`. */
const PIECE_IMAGES = { get: (id: number): CanvasImageSource | null => { hearPieces(); return pieceIso(id) } }
let hearing = false
function hearPieces(): void { if (!hearing) { hearing = true; onPieceIso(loaded) } }

/**
 * The tiles for the beacon flare's guide blueprint alone (lib/flare/flareRecipe.ts isFlareGuideView): its centre, the
 * unknown id (255, never placed) standing for "a block of your choice", cycles slowly through the known blocks while
 * the picture is drawn again; still under reduced motion, as the hatched unknown tile. Every other picture draws 255
 * as the hatched tile, as it always has.
 */
/** The kinds a player could put there: the materials only where they can be made. */
const anyKinds = (): readonly BlockKind[] => (materialsOn() ? KINDS : ROCK_KINDS)
const ROCK_KINDS = KINDS.filter((k) => !isMade(k.id))

export const CYCLING_TILES: TileImages = {
  shown(id: number): number {
    if (id !== 255 || reducedMotion()) return id
    const any = anyKinds()
    return any[Math.floor(Date.now() / ANY_CYCLE_MS) % any.length].id
  },
  get(id: number, face: number): CanvasImageSource | null {
    return TILE_IMAGES.get(CYCLING_TILES.shown!(id), face)
  },
}

/** The six Well Cores, 72 to 77 (lib/gravityWell/wellCore.ts WELL_CORES; checked by test). */
export const WELL_CORE_IDS: readonly number[] = [72, 73, 74, 75, 76, 77]
/**
 * The tiles for the Gravity Well's guide alone (lib/gravityWell/wellItem.ts isWellGuideView): its middle, the unknown id
 * standing for "a Well Core of your choice", cycles slowly through the six; still under reduced motion, hatched.
 */
export const WELL_CORE_TILES: TileImages = {
  shown(id: number): number {
    return id === 255 && !reducedMotion() ? WELL_CORE_IDS[Math.floor(Date.now() / ANY_CYCLE_MS) % WELL_CORE_IDS.length] : id
  },
  get(id: number, face: number): CanvasImageSource | null {
    return TILE_IMAGES.get(WELL_CORE_TILES.shown!(id), face)
  },
}
