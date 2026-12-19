/**
 * ItemThumb.tsx - the one picture a row of ITEMS starts with, KEY ITEMS and
 * OTHER LOOT alike, in the chamfered frame at the Shard Feed's size (owner,
 * 2026-11-15: "I dont like that it is a different sized picture than the
 * items. Make all pictures/icons the size of the shard sizes").
 *
 * - A shard shows its rendered picture (ShardThumb), and so does anything
 *   handed one (a seed's bloom as grown, in DISCOVERED NEARBY).
 * - A key item that wears a model (lib/itemModel.ts) shows the model's
 *   picture once it has arrived; until then, and when it cannot, its own
 *   picture if it has one, else its icon.
 * - A key item with its own picture and no model shows that picture, pixel
 *   art, filling the frame.
 * - A hidden message handed its seal (`letter`) shows the folded letter with
 *   its seal in its author's colour, whole until read, broken after
 *   (LetterSeal LetterThumb; owner, 2026-11-26).
 * - Hidden audio handed its file (`audio`) shows its waveform (WaveBars
 *   WaveThumb; direction 7, Voice line).
 * - A message that is not a coin, where the caller asks for it (`picture`:
 *   ITEMS' rows, a chest's contents, the menu's grid), shows what a message
 *   looks like in the world, the sealed letter in its glyph ring, the same
 *   picture for every one (MessageThumb; owner, 2026-12-05 evening);
 *   elsewhere (MAKE's tiles) its line icon, as its neighbours have.
 * - Everything else (a coin, DNA, a seed, a chest, a sound with no file)
 *   shows its kind's lucide icon, large and centred, in its kind's colour.
 */

import { useEffect, useRef, useState } from 'react'
import type { ShardModel } from 'sno-core/shards'
import type { HiddenType } from '../lib/hidden'
import type { HeldItem } from '../lib/inventory'
import type { ItemWear } from '../lib/itemModel'
import { heldWear } from '../lib/inventory'
import { isPictureUri } from '../lib/itemPicture'
import { useItemModel } from '../hooks/useItemModel'
import { ItemIcon } from './ItemIcon'
import { ShardThumb, scrollRootOf, watchNear } from './ShardThumb'
import { Chamfer, THUMB_PX, type ChamferHandle } from './ui/Chamfer'
import { LetterThumb } from './LetterSeal'
import { WaveThumb } from './WaveBars'
import { MessageThumb } from './MessageThumb'

/** How big a kind's icon is drawn inside the frame: big enough to read as the picture, with air around it. */
export const THUMB_ICON_PX = 36

interface Props {
  type: HiddenType
  /** For a message: whether it carries a Cashu token, which is the coin. */
  coin?: boolean
  shard?: ShardModel | null
  image?: string
  model?: ItemWear | null
  /** The frame's side in CSS pixels: THUMB_PX, but for a chest's contents squeezed into a narrow column (ItemRows CHEST_INLINE_PX). */
  size?: number
  /**
   * Ask for a key item's model only once the frame comes near the visible
   * part of the box it scrolls in, as a shard's picture is asked for
   * (ShardThumb): the ITEMS grids sit in the menu, which opens often, and a
   * model no relay has is asked for again by every mount.
   */
  lazy?: boolean
  /** For a message that is not a coin: its seal, drawn as the folded letter. */
  letter?: { colour: string; initial: string; broken: boolean }
  /** For hidden audio: the file, drawn as its waveform. */
  audio?: { hash: string }
  /** For a message that is not a coin: the world's sealed letter as a picture, rather than the line icon. */
  picture?: boolean
  /** Added to the frame's classes (a hotbar slot's picture, a row's picture lifted). */
  className?: string
  /** Handlers on the frame: a row's picture as its drag handle onto the hotbar (terrain/bagPlace.ts useRowGrab). */
  handle?: ChamferHandle
  /**
   * A shard of your workshop: its pieces drawn from there first (hud/ShardThumb.tsx `own`), as the workshop's MENU
   * draws them, so a composite whose pieces no relay holds is not placeholder boxes (BAG SHARDS' MINE tiles).
   */
  own?: boolean
}

/**
 * What a held item's picture is drawn from, the one place a row of ITEMS and a hotbar slot both read (owner,
 * 2026-12-05: the slot shows "the same picture its ITEMS row shows"): a key item its own picture or model; anything
 * else its kind, a shard's model, a sound's file; a message carrying a Cashu token is the coin (`coin`, as the row
 * reads it), any other message the world's sealed letter (`picture`, #1156).
 */
export function heldThumbProps(item: Pick<HeldItem, 'type' | 'key' | 'shard' | 'audio'> & Partial<Pick<HeldItem, 'event' | 'verified' | 'place'>>, coin = false): Pick<Props, 'type' | 'coin' | 'shard' | 'image' | 'model' | 'audio' | 'picture'> {
  // Its look or its model (DECK-0004 §2.5), as the world draws it.
  if (item.type === 'key') return { type: 'key', image: item.key?.image, model: heldWear(item) }
  return { type: item.type, coin, shard: item.type === 'shard' ? item.shard : undefined, audio: item.type === 'audio' ? item.audio : undefined, picture: item.type === 'message' && !coin }
}

function ModelThumb({ model, size, fallback }: { model: ItemWear; size: number; fallback: JSX.Element }): JSX.Element {
  const loaded = useItemModel(model)
  return loaded ? <ShardThumb shard={loaded.shard} size={size} /> : fallback
}

/** The model's picture once the frame has come near the visible part of its box; the fallback until then. Once near, it stays asked for. */
function NearModelThumb({ model, size, fallback }: { model: ItemWear; size: number; fallback: JSX.Element }): JSX.Element {
  const box = useRef<HTMLSpanElement>(null)
  const [near, setNear] = useState(false)
  useEffect(() => {
    const el = box.current
    if (!el || near) return
    if (typeof IntersectionObserver === 'undefined') { setNear(true); return }
    return watchNear(el, scrollRootOf(el), (n) => { if (n) setNear(true) })
  }, [near])
  if (near) return <ModelThumb model={model} size={size} fallback={fallback} />
  return <span ref={box} className="itemthumb__wait">{fallback}</span>
}

export function ItemThumb({ type, coin = false, shard, image, model, size = THUMB_PX, lazy = false, letter, audio, picture = false, className, handle, own: ownParts = false }: Props): JSX.Element {
  if (type === 'message' && !coin && letter) return <LetterThumb colour={letter.colour} initial={letter.initial} broken={letter.broken} size={size} className={className} handle={handle} />
  if (type === 'audio' && audio?.hash) return <WaveThumb audio={audio} size={size} className={className} handle={handle} />
  // A message (not a coin) where its picture is asked for: the world's sealed letter, the same picture for every one.
  if (type === 'message' && !coin && picture) return <MessageThumb size={size} className={className} handle={handle} />
  const kind = coin ? 'cashu' : type
  const icon = <ItemIcon className={`itemthumb__icon itemthumb__icon--${kind}`} type={type} coin={coin} size={Math.round(size * (THUMB_ICON_PX / THUMB_PX))} strokeWidth={1.75} />
  const own = image && isPictureUri(image) ? <img className="itemthumb__pic" src={image} alt="" width={size} height={size} draggable={false} /> : null
  const inner = shard
    ? <ShardThumb shard={shard} size={size} own={ownParts} />
    : model
      ? lazy ? <NearModelThumb model={model} size={size} fallback={own ?? icon} /> : <ModelThumb model={model} size={size} fallback={own ?? icon} />
      : own ?? icon
  return <Chamfer {...handle} className={className ? `itemthumb ${className}` : 'itemthumb'} size={size}>{inner}</Chamfer>
}
