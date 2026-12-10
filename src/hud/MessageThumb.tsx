/**
 * MessageThumb.tsx - a hidden message's picture where the owner meant it: a row of ITEMS, a chest's contents, the
 * hotbar (owner, 2026-12-05 evening: "the message icon should be an image of what a message in the world actually
 * looks like, but it can be a static image and the same for every one"). Elsewhere (MAKE's tiles, a card's own
 * corner) a message keeps its line icon, as its neighbours have theirs.
 *
 * The world's sealed letter in its glyph ring, held still, made once into image files so it looks the same on every
 * device (src/assets/message-picture.png; drawn and written by hud/__tests__/messagePicture.bake.test.tsx). Small (the
 * menu's 48px grid, a hotbar slot), the ring would be a blur of dots: there the picture is the letter alone, larger
 * (message-picture-small.png). Shown as an image in the chamfered frame every row picture wears; nothing redrawn.
 */

import picture from '../assets/message-picture.png'
import pictureSmall from '../assets/message-picture-small.png'
import { Chamfer, THUMB_PX, type ChamferHandle } from './ui/Chamfer'

/** The picture, letter and ring; and the letter alone, for small frames. */
export const MESSAGE_PICTURE: string = picture
export const MESSAGE_PICTURE_SMALL: string = pictureSmall

/** Below this many pixels the ring does not read: the letter alone. */
export const SMALL_PX = 64

/** Which picture a frame `size` pixels across shows. */
export function messagePictureFor(size: number): string {
  return size < SMALL_PX ? MESSAGE_PICTURE_SMALL : MESSAGE_PICTURE
}

/** A message's row picture, in the 80px chamfered frame (or `size`); `className` and `handle` on the frame (a row's picture as its drag handle: terrain/bagPlace.ts useRowGrab). */
export function MessageThumb({ size = THUMB_PX, className, handle }: { size?: number; className?: string; handle?: ChamferHandle }): JSX.Element {
  return (
    <Chamfer className={className ? `itemthumb messagethumb ${className}` : 'itemthumb messagethumb'} size={size} {...handle}>
      <img className="messagethumb__pic" src={messagePictureFor(size)} alt="" width={size} height={size} draggable={false} />
    </Chamfer>
  )
}

/**
 * The picture alone, no frame, for a hotbar slot's face. `small`: the letter alone whatever `size` it is drawn at (a
 * slot draws its picture at SLOT_ART_PX for a sharp 2x screen, but shows it far smaller than the ring reads at).
 */
export function MessageFace({ size, className, small = false }: { size: number; className?: string; small?: boolean }): JSX.Element {
  return <img className={className ? `messageface ${className}` : 'messageface'} src={small ? MESSAGE_PICTURE_SMALL : messagePictureFor(size)} alt="" width={size} height={size} draggable={false} aria-hidden="true" />
}
