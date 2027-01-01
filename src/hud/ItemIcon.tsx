/**
 * ItemIcon.tsx: the one icon each kind of hidden thing wears in the HUD.
 *
 * Until 2026-10-10 a kind was drawn two ways. Every row and badge used a text
 * glyph from lib/hidden's hiddenGlyph (a diamond for a shard, a pencil for a
 * message, a Bitcoin sign for a coin, a key, a square for a chest), and the
 * Stash's four composer buttons used lucide icons, so one menu showed two
 * key icons and two message icons at once (arkinox, 2026-10-10, from a
 * screenshot: "Update it everywhere with the lucide pyramid icon. Replace the
 * message icon likewise with lucide scroll-text. I like the key icon in the
 * button better. Use that everywhere for keys."). Now a kind has one lucide
 * icon, named here and nowhere else: Pyramid, ScrollText, Bitcoin, KeyRound,
 * Vault and Music (hidden audio, 2026-10-23) are imported from lucide-react
 * only by this file, and Signpost, a placed Region Marker, is shared with the
 * Marker's own chip (MarkerChip), and
 * __tests__/itemIcon.test.ts reads the sources under src/hud to keep it so.
 *
 * The scene is not the HUD: WorldMessages and ShardGhost draw their labels
 * as text into canvas textures, where an SVG has no place, so they keep
 * their text glyphs.
 *
 * The icon is decoration beside a label, never the label itself, so it is
 * aria-hidden and takes the text's color through currentColor. The size
 * matches the type beside it. The stroke is 2.25, which reads at 11 to 14px;
 * a caller beside an icon drawn heavier (the Stash buttons' Rss and Wrench
 * at 2.5) passes that instead.
 */

import { Bitcoin, Dna, DraftingCompass, KeyRound, Music, Pyramid, ScrollText, Signpost, Sprout, Vault, type LucideIcon } from 'lucide-react'
import type { HiddenType, PlacedKind } from '../lib/hidden'
import { isPictureUri } from '../lib/itemPicture'

/**
 * What a bag row can show: a hidden thing that is taken, or a placed one that is read where it stands (a Region
 * Marker, lib/hidden PlacedKind).
 */
export type ShownKind = HiddenType | PlacedKind

/** A kind as a row shows it: a message that carries a Cashu token is a coin, apart from a message. */
export interface ItemKind {
  type: ShownKind
  coin: boolean
}

/** The lucide icon for a kind of hidden thing. A message with a Cashu token in it is the coin. */
export function itemIconOf(type: ShownKind, coin = false): LucideIcon {
  // A placed Region Marker (DECK-0010 §8.19): the Signpost its chip and sheet wear (MarkerChip).
  if (type === 'marker') return Signpost
  if (type === 'message') return coin ? Bitcoin : ScrollText
  if (type === 'key') return KeyRound
  if (type === 'chest') return Vault
  // Hidden audio is a music note (arkinox, 2026-10-23), in the world inside the note's blue box.
  if (type === 'audio') return Music
  // A seed (DECK-0008) is a sprout: what grows from it is its bloom.
  if (type === 'seed') return Sprout
  // A DNA taken out of a chest (DECK-0008 §8.1): what a seed is planted from.
  if (type === 'dna') return Dna
  // A blueprint card (DECK-0010 §7): the drafting compass the BLUEPRINT tool wears.
  if (type === 'blueprint') return DraftingCompass
  return Pyramid
}

/**
 * Each kind in a list of items once, in the order first seen: what a bag row
 * shows of its contents. One icon per kind, not one per item, because icons
 * are wider than the glyphs were and the item count is on the row already.
 */
export function distinctKinds(items: readonly ItemKind[]): ItemKind[] {
  const out: ItemKind[] = []
  for (const it of items) {
    const coin = it.type === 'message' && it.coin
    if (!out.some((k) => k.type === it.type && k.coin === coin)) out.push({ type: it.type, coin })
  }
  return out
}

interface Props {
  type: ShownKind
  /** For a message: whether it carries a Cashu token, which draws the coin instead. */
  coin?: boolean
  /** Width and height, in CSS pixels. */
  size?: number
  strokeWidth?: number
  /** Added after `item-icon`, for the color the row gives its mark. */
  className?: string
}

export function ItemIcon({ type, coin = false, size = 13, strokeWidth = 2.25, className }: Props): JSX.Element {
  const Icon = itemIconOf(type, coin)
  return <Icon className={className ? `item-icon ${className}` : 'item-icon'} size={size} strokeWidth={strokeWidth} aria-hidden />
}

/**
 * An item's own picture where its kind's icon would stand, at the icon's
 * size, or the icon when it has none (arkinox, 2026-10-10: "Display the image
 * itself for the item icon in the ITEMS panel"). The parser admits only a
 * data URI (lib/itemPicture pictureOf), and this checks once more, so no
 * other scheme reaches an <img> src from here whatever a stored row holds.
 * Drawn pixelated and rounded by `.item-pic` (styles.css, beside .item-icon).
 */
export function ItemFace({ image, type, coin = false, size = 13, strokeWidth = 2.25, className }: Props & { image?: string }): JSX.Element {
  if (image && isPictureUri(image)) return <img className={className ? `item-pic ${className}` : 'item-pic'} src={image} width={size} height={size} alt="" aria-hidden />
  return <ItemIcon type={type} coin={coin} size={size} strokeWidth={strokeWidth} className={className} />
}
