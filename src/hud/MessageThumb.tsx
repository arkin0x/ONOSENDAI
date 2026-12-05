/**
 * MessageThumb.tsx - a hidden message's picture in a row of ITEMS: what a message looks like in the world, the same
 * for every one (owner, 2026-12-05 evening: "the message icon should be an image of what a message in the world
 * actually looks like, but it can be a static image and the same for every one").
 *
 * The world draws a message as a sealed letter with a ring of glyphs turning round it (scene/LetterField.tsx, under
 * the shared rulebook lib/hiddenLook.ts). This is that look held still and drawn once, as a picture: the folded sheet
 * one wide and 98/150 of that tall (LETTER_ASPECT), hanging at the letter's -6 degree tilt, in the shared face colour
 * with the bright unread outline and the flap's fold; the hexagonal wax seal at the flap's point (one colour for every
 * message, since it stands for none in particular); and the ring at the shared radius, 24 glyphs set on the circle
 * foot to the letter as the shader sets them (capitals, digits, katakana and now and then a block texture), in the
 * HUD's cyan, brighter where the idle wave's two crests stand. Lines and glyphs glow a little, as the scene's do;
 * the face does not.
 *
 * It is an SVG made once, here, from those numbers, and shown as an image (a data URL) in the 80px chamfered frame
 * every row picture wears: no canvas, no scene, nothing redrawn.
 */

import { HIDDEN_FACE, OUTLINE_UNREAD, RING_COLOUR, RING_OPACITY, RING_RADIUS } from '../lib/hiddenLook'
import { Chamfer, THUMB_PX } from './ui/Chamfer'

/** The letter's height for a width of 1 (scene/LetterField.tsx LETTER_ASPECT; not imported, so three stays out). */
const ASPECT = 98 / 150
/** The tilt it hangs at, degrees (scene/LetterField.tsx TILT). */
const TILT_DEG = -6
/** A glyph's size for a letter 1 wide (scene/LetterField.tsx GLYPH_SIZE). */
const GLYPH = 0.18
/** The ring's glyphs, one fixed set (lib/glyphRing RING_CHARS: katakana, capitals and digits, a block now and then). */
const GLYPHS = Array.from('オノセ7KンダイR▒4アZ0ウエX3カキ9ク▓M')
/** The seal's wax: one warm colour for every message. */
const WAX = '#ffb85c'
/** The ink pressed into the wax (lib/hiddenLook SEAL_INK). */
const INK = '#140d03'

/** The picture's side, in its own units (the frame's pixels at THUMB_PX). */
const SIDE = 80
/** The letter's width in the picture: the ring, at RING_RADIUS of it, then fills the frame with a little air. */
const W = 44

function picture(): string {
  const c = SIDE / 2
  const h = W * ASPECT
  // The sheet in a W by h box, corners cut as the HUD's letter has them (hud/LetterSeal.tsx PAPER, scaled).
  const sx = W / 150
  const sy = h / 98
  const pt = (x: number, y: number): string => `${(x * sx - W / 2).toFixed(2)},${(y * sy - h / 2).toFixed(2)}`
  const paper = [[12, 0], [150, 0], [150, 86], [138, 98], [0, 98], [0, 12]].map(([x, y]) => pt(x, y)).join(' ')
  const flap = [[0, 12], [75, 58], [150, 0]].map(([x, y]) => pt(x, y)).join(' ')
  // The seal at the flap's point: the hexagon, pointed top and bottom.
  const [fx, fy] = pt(75, 58).split(',').map(Number)
  const sr = W * 0.12
  const hex = [-90, -30, 30, 90, 150, 210].map((d) => `${(fx + sr * Math.cos((d * Math.PI) / 180)).toFixed(2)},${(fy + sr * Math.sin((d * Math.PI) / 180)).toFixed(2)}`).join(' ')
  const inner = [-90, -30, 30, 90, 150, 210].map((d) => `${(fx + sr * 0.55 * Math.cos((d * Math.PI) / 180)).toFixed(2)},${(fy + sr * 0.55 * Math.sin((d * Math.PI) / 180)).toFixed(2)}`).join(' ')
  // The ring: each glyph on the circle, its foot to the letter; the idle wave's two crests a little brighter.
  const r = RING_RADIUS * W
  const size = GLYPH * W
  const glyphs = GLYPHS.map((g, i) => {
    const a = (i / GLYPHS.length) * Math.PI * 2 - Math.PI / 2
    const x = c + Math.cos(a) * r
    const y = c + Math.sin(a) * r
    const wave = 0.5 + 0.5 * Math.sin(2 * a + 0.6)
    const o = (RING_OPACITY.unread * (0.62 + 0.38 * wave)).toFixed(2)
    const turn = ((a * 180) / Math.PI + 90).toFixed(1)
    return `<text x="${x.toFixed(2)}" y="${y.toFixed(2)}" transform="rotate(${turn} ${x.toFixed(2)} ${y.toFixed(2)})" fill-opacity="${o}">${g}</text>`
  }).join('')
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SIDE} ${SIDE}" width="${SIDE}" height="${SIDE}">`
    + '<defs><filter id="g" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="1.1" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>'
    + `<g filter="url(#g)" fill="${RING_COLOUR}" font-family="'Monaspace Krypton', ui-monospace, monospace" font-size="${size.toFixed(2)}" font-weight="700" text-anchor="middle" dominant-baseline="central">${glyphs}</g>`
    + `<g transform="translate(${c} ${c + 1}) rotate(${TILT_DEG})">`
    + `<polygon points="${paper}" fill="${HIDDEN_FACE}"/>`
    + `<g filter="url(#g)" fill="none" stroke="${OUTLINE_UNREAD}" stroke-width="1.4" stroke-linejoin="round"><polygon points="${paper}"/><polyline points="${flap}"/></g>`
    + `<polygon points="${hex}" fill="${WAX}" stroke="rgba(255,255,255,0.75)" stroke-width="0.7"/>`
    + `<polygon points="${inner}" fill="none" stroke="${INK}" stroke-opacity="0.55" stroke-width="0.8"/>`
    + '</g></svg>'
  return `data:image/svg+xml,${encodeURIComponent(svg)}`
}

/** The message's picture, made once. */
export const MESSAGE_PICTURE = picture()

/** A message's row picture: the world's sealed letter in its glyph ring, in the 80px chamfered frame. */
export function MessageThumb({ size = THUMB_PX }: { size?: number }): JSX.Element {
  return (
    <Chamfer className="itemthumb messagethumb" size={size}>
      <img className="messagethumb__pic" src={MESSAGE_PICTURE} alt="" width={size} height={size} draggable={false} />
    </Chamfer>
  )
}
