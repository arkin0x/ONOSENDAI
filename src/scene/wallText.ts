/**
 * wallText.ts - words written on a glowing wall in the world, readable when
 * you look straight at them (owner, 2026-12-27: "the h13+ boundary walls
 * don't let you look at the text on them directly, or it rearranges the text
 * so it's never in the center of your field of view (reticle) and it's kinda
 * annoying").
 *
 * The words sit still on the wall. A label is written once in each cell of a
 * staggered grid (each other row shifted half a cell along), and the grid is
 * fixed to the wall's own gibsons: the same labels in the same places
 * whoever looks, from wherever, however they turn. Nothing about a label
 * depends on where you look, so the one you turn to stays whole under the
 * reticle. Only which way its words read (left to right and upright from
 * your side) follows you, decided for a whole wall with a little
 * hysteresis, and turning a label over keeps it in its own box.
 *
 * Made for every wall that writes words (scene/HxWall.tsx's "h17 BOUNDARY"
 * is the first): glyphAtlas draws any set of glyphs, once per set, in the
 * in-world typeface; WALL_TEXT_GLSL lays the grid out and reads the atlas in
 * a fragment shader; wallTextAnchor and readsFlipped are the numbers a frame
 * writes to it. labelCentre is the shader's grid in TypeScript, for tests.
 */

import { CanvasTexture, LinearFilter, LinearMipmapLinearFilter, type Texture } from 'three'
import { WORLD_FONT } from '../lib/font'

/**
 * A glyph's cell in an atlas, pixels: a glyph's advance (0.6em in Monaspace)
 * plus the HUD's uppercase letter spacing (0.18em, styles.css), and 1.3em
 * tall, room round each glyph for its glow.
 */
export const GLYPH_PX = 84
export const CELL_W = Math.round(GLYPH_PX * (0.6 + 0.18))
export const CELL_H = Math.round(GLYPH_PX * 1.3)
/** The glow round each glyph, pixels of the atlas (canvas shadow blur). */
const GLOW_PX = 9
/** The in-world typeface's family, as styles.css names it for WORLD_FONT. */
export const WORLD_FAMILY = 'Monaspace Krypton'
/** The stand-in when the typeface cannot be had (styles.css --mono), and how long to wait for the typeface before using it, ms. */
const FALLBACK_FAMILY = 'ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, monospace'
export const FONT_WAIT_MS = 3000
/** Which way a wall's words read turns over only past this much (the dot of its axis with the screen's): no flicker seen edge on. */
export const FLIP_HYSTERESIS = 0.08

/** A label's box on a wall, gibsons (along, up), for `chars` characters with cells `height` gibsons tall: the type is height / 1.3 tall. */
export function wallTextBox(chars: number, height: number): [number, number] {
  return [chars * height * CELL_W / CELL_H, height]
}

/**
 * The centre of the label whose cell holds the wall point (u, v), gibsons in
 * the grid's own frame (the wall point plus wallTextAnchor): a cell of
 * `tile` (along, up), each other row shifted half a cell along. The same sum
 * as WALL_TEXT_GLSL's wallTextCentre, written into `out`.
 */
export function labelCentre(u: number, v: number, tile: readonly [number, number], out: [number, number] = [0, 0]): [number, number] {
  const row = Math.floor(v / tile[1])
  // GLSL's mod: x - y * floor(x / y), never negative.
  const shift = (row - 2 * Math.floor(row / 2)) * 0.5 * tile[0]
  out[0] = (Math.floor((u - shift) / tile[0]) + 0.5) * tile[0] + shift
  out[1] = (row + 0.5) * tile[1]
  return out
}

/**
 * How far along one axis the label grid is shifted in a frame whose origin
 * is gibson `origin` on that axis: origin mod `period` (the grid repeats
 * every `period` gibsons, a whole number). Added to a wall point in the
 * frame, it puts every label at the same gibsons of the wall whatever the
 * frame's origin, so a label never moves when the frame does. Worked when
 * the origin changes, never per frame.
 */
export function wallTextAnchor(origin: bigint, period: number): number {
  const p = BigInt(period)
  return Number(((origin % p) + p) % p)
}

/**
 * Whether a wall's words read turned over along one of its axes: `dot` is
 * that axis's dot with the screen's right (or up), `was` the last answer
 * (0 or 1). Turns over only past FLIP_HYSTERESIS, so a wall seen edge on
 * never flickers between the two.
 */
export function readsFlipped(was: number, dot: number): 0 | 1 {
  return was > 0.5 ? (dot < FLIP_HYSTERESIS ? 1 : 0) : (dot < -FLIP_HYSTERESIS ? 1 : 0)
}

type V3 = { x: number; y: number; z: number }
/** How far toward the view the patch's centre is nudged before asking which way up it reads (see wallFlips). */
const VIEW_NUDGE = 0.25

/**
 * Which way a patch of words reads, both axes at once, into `flip` (its x and y, 0 or 1, the last answer coming in):
 * `u` and `v` the wall's along and up axes in the world (unit), `toPatch` from the eye to the patch's centre, `right`
 * and `up` the camera's (unit).
 *
 * Up is which way `v` runs on screen at the patch, not against the camera's up: a floor under a level eye, whose axes
 * are both square to the camera's up, still reads with its far side up. The centre is nudged a little along the view
 * first, so a patch at your side (its centre out of sight) reads as its part in front of you does.
 *
 * Along follows from up and the side of the wall the eye is on, so the words are never mirrored. Against the camera's
 * right alone, a wall you look along (its along axis square to the right: the walls to your sides as you walk straight
 * down an axis) answered neither way, and the hysteresis kept whatever an earlier view (the size survey's orbit, or
 * another face in the same slot) had left, mirrored as often as not. Held as it was with the eye in the wall's plane.
 */
export function wallFlips(flip: { x: number; y: number }, u: V3, v: V3, toPatch: V3, right: V3, up: V3): void {
  const dl = Math.hypot(toPatch.x, toPatch.y, toPatch.z)
  if (dl < 1e-9) return
  const dx = toPatch.x / dl, dy = toPatch.y / dl, dz = toPatch.z / dl
  // Which way is up on screen at the patch: right x (toward the patch), plus the nudge along the view (right x forward = up).
  let ax = right.y * dz - right.z * dy + VIEW_NUDGE * up.x
  let ay = right.z * dx - right.x * dz + VIEW_NUDGE * up.y
  let az = right.x * dy - right.y * dx + VIEW_NUDGE * up.z
  const al = Math.hypot(ax, ay, az) || 1
  ax /= al; ay /= al; az /= al
  // The wall's face (u x v) toward the eye, or away.
  const nx = u.y * v.z - u.z * v.y, ny = u.z * v.x - u.x * v.z, nz = u.x * v.y - u.y * v.x
  const side = -(nx * dx + ny * dy + nz * dz)
  if (Math.abs(side) < 1e-4) return
  const fy = readsFlipped(flip.y, v.x * ax + v.y * ay + v.z * az)
  flip.y = fy
  flip.x = (side < 0) !== (fy === 1) ? 1 : 0
}

/**
 * The grid and the atlas in a fragment shader (needs fwidth and textureGrad).
 *
 * wallTextCentre(g, tile): the centre of the label whose cell holds g, the
 * wall point in the grid's frame (labelCentre). wallTextUv(g, centre, box,
 * flip): g in that label's box, 0 to 1 across, read left to right and
 * upright (flip turns it over in its own box, as readsFlipped says).
 * wallTextInside(t): 1 inside the box, 0 out. wallTextInk(atlas, glyph, t,
 * chars, count): the atlas (count glyphs) at glyph number `glyph` for the
 * character slot t falls in of a `chars`-long label; red the strokes, green
 * their glow. Its mip level is from the label's own smooth coordinate, never
 * from the atlas coordinate (it jumps between glyphs): no seam, no shimmer
 * at a slant. wallTextSlot(t, chars): the character slot, 0 to chars - 1.
 */
export const WALL_TEXT_GLSL = /* glsl */ `
  vec2 wallTextCentre(vec2 g, vec2 tile) {
    float row = floor(g.y / tile.y);
    float shift = mod(row, 2.0) * 0.5 * tile.x;
    return vec2((floor((g.x - shift) / tile.x) + 0.5) * tile.x + shift, (row + 0.5) * tile.y);
  }
  vec2 wallTextUv(vec2 g, vec2 centre, vec2 box, vec2 flip) {
    vec2 t = (g - centre) / box + 0.5;
    t.x = mix(t.x, 1.0 - t.x, flip.x);
    t.y = mix(t.y, 1.0 - t.y, flip.y);
    return t;
  }
  float wallTextInside(vec2 t) {
    return step(0.0, t.x) * step(t.x, 1.0) * step(0.0, t.y) * step(t.y, 1.0);
  }
  float wallTextSlot(vec2 t, float chars) {
    return clamp(floor(t.x * chars), 0.0, chars - 1.0);
  }
  vec2 wallTextInk(sampler2D atlas, float glyph, vec2 t, float chars, float count) {
    vec2 uv = vec2((glyph + fract(clamp(t.x, 0.0, 0.9999) * chars)) / count, clamp(t.y, 0.0, 1.0));
    vec2 tc = vec2(t.x * chars / count, t.y);
    return textureGrad(atlas, uv, dFdx(tc), dFdy(tc)).rg;
  }
`

interface Atlas { texture: Texture | null; drawn: boolean }
const atlases = new Map<string, Atlas>()

/** Whether the atlas for `glyphs` holds them yet: drawn in the in-world typeface once it loaded, or in the stand-in when it failed or was slow. */
export function glyphAtlasDrawn(glyphs: string): boolean {
  return atlases.get(glyphs)?.drawn ?? false
}

/**
 * The atlas for `glyphs`, one cell each in order, in the in-world typeface
 * (lib/font.ts WORLD_FONT, Monaspace Krypton, the one every scene label is
 * drawn in), made once per set of glyphs and shared by every wall using it:
 * the strokes in red, a soft glow round them in green, on black, so a shader
 * tints both with the wall's colour. Made at once and drawn as soon as the
 * typeface has loaded (in a monospace stand-in if it fails or is slow,
 * redrawn once when it comes); null where there is no canvas.
 */
export function glyphAtlas(glyphs: string): Texture | null {
  const had = atlases.get(glyphs)
  if (had) return had.texture
  const atlas: Atlas = { texture: null, drawn: false }
  atlases.set(glyphs, atlas)
  try {
    const c = typeof document !== 'undefined' ? document.createElement('canvas') : null
    const g = c?.getContext('2d')
    if (!c || !g) return null
    c.width = CELL_W * glyphs.length
    c.height = CELL_H
    const tex = new CanvasTexture(c)
    // Mipmapped, so a label seen at a slant or far off stays smooth; the shader picks the level from the label's own coordinate.
    tex.generateMipmaps = true
    tex.minFilter = LinearMipmapLinearFilter
    tex.magFilter = LinearFilter
    atlas.texture = tex
    // Drawn in the in-world typeface once it has loaded; in a monospace stand-in if it fails or is not in within
    // FONT_WAIT_MS (offline, blocked), so the labels never stay hidden, and again once if the typeface comes later.
    let drawnReal = false
    const draw = (real: boolean): void => {
      if (drawnReal) return
      drawnReal = real
      const font = real ? `400 ${GLYPH_PX}px "${WORLD_FAMILY}"` : `400 ${GLYPH_PX}px ${FALLBACK_FAMILY}`
      g.globalCompositeOperation = 'source-over'
      g.shadowBlur = 0
      g.fillStyle = '#000'
      g.fillRect(0, 0, c.width, c.height)
      g.font = font
      g.textAlign = 'center'
      g.textBaseline = 'middle'
      g.globalCompositeOperation = 'lighter'
      // The glow: green, blurred round each stroke.
      g.fillStyle = '#00ff00'
      g.shadowColor = '#00ff00'
      g.shadowBlur = GLOW_PX
      for (let i = 0; i < glyphs.length; i++) g.fillText(glyphs[i], CELL_W * i + CELL_W / 2, CELL_H / 2)
      // The strokes: red, sharp.
      g.shadowBlur = 0
      g.fillStyle = '#ff0000'
      for (let i = 0; i < glyphs.length; i++) g.fillText(glyphs[i], CELL_W * i + CELL_W / 2, CELL_H / 2)
      tex.needsUpdate = true
      atlas.drawn = true
    }
    const fonts = (document as Document & { fonts?: FontFaceSet }).fonts
    const face = `400 ${GLYPH_PX}px "${WORLD_FAMILY}"`
    if (!fonts) draw(false)
    else if (fonts.check(face) && [...fonts].some((f) => f.family.replace(/["']/g, '') === WORLD_FAMILY && f.status === 'loaded')) draw(true)
    else {
      const stand = (): void => { if (!atlas.drawn) draw(false) }
      const timer = setTimeout(stand, FONT_WAIT_MS)
      // styles.css's @font-face for the family, or the file itself when the sheet has none (lib/font.ts).
      fonts.load(face).then((got) => {
        if (got.length) return draw(true)
        const ff = new FontFace(WORLD_FAMILY, `url(${WORLD_FONT})`)
        return ff.load().then((f) => { fonts.add(f); draw(true) })
      }).then(() => clearTimeout(timer), () => { clearTimeout(timer); stand() })
    }
  } catch { atlas.texture = null }
  return atlas.texture
}
