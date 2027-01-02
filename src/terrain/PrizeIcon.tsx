/**
 * PrizeIcon.tsx - a blueprint carries the hotbar icon of what it makes (owner, 2026-12-23: "whole plate looks like this
 * in the world but it has this icon in the hot bar", "Maybe every blueprint should show the hot bar preview of what it
 * builds unless that is secret"): in the bottom right corner of its picture (PrizeCorner), and on EXAMINE beside how the
 * prize looks in the world (hud/blueprint/ExamineSheet.tsx). The slot is the hotbar's own, drawn small and still.
 *
 * WHAT IT SHOWS (prizeFaces), and only from what this device already has: nothing is fetched, opened or unsealed for it.
 * - The game's own: the block, tool or ship in its slot. Missiles sit on the Swarm Pod's slot and a Salvage in the bag, so
 *   neither has a slot of its own: the same frame holds the picture each already has, the missiles' from their card and a
 *   Salvage's from the bag (owner, 2026-12-23: every blueprint shows what it makes).
 * - A shard you have by building it: that very item, as its slot shows it.
 * - A prize its maker shows in pictures: the picture in the record. An outline stays that outline, where it can be read
 *   so small.
 * - Your own blueprint: the shard you sealed, where this device noted which one it was (BlueprintCard.prizeFrom).
 * Any other prize is not known: the same slot with a question mark (owner, 2026-12-23: "a little hot bar picture of a
 * question mark in the same style as the other pictures"), one picture for them all, so it never says even what kind of
 * thing it is. Once the blueprint is built, the real icon takes its place.
 */

import { useRef, type CSSProperties, type ReactNode } from 'react'
import { fromPayload, type ShardModel } from 'sno-core/shards'
import unknownPrize from '../assets/unknown-prize.svg'
import { useTerrain } from '../store/useTerrain'
import { useBlueprints } from '../store/useBlueprints'
import { useInventory } from '../store/useInventory'
import { keepOwnTable } from '../lib/carried'
import type { NostrEvent } from '../lib/events'
import type { HeldItem } from '../lib/inventory'
import type { BlueprintCard, ToyRow } from '../lib/blueprint/blueprintDb'
import { PRIZE_VIEWS_SHOWN, type PrizeReveal, type RecordView } from '../lib/blueprint/format'
import ammoCanIcon from '../assets/ammo-can.png'
import { AMMO_CAN_CARD_ID } from '../lib/ships/ammoCan'
import { AURORA_CARD_ID, MARKER_CARD_ID, BATTERY_CARD_ID, COMPILER_CARD_ID, MISSILE_CARD_ID, POD_CARD_ID, QUARRY_CARD_ID, QUARRY_PLUS_CARD_ID, SALVAGE_CARD_IDS, VOIDSIREN_CARD_ID, isGameCard } from '../lib/blueprint/gameCard'
import { materialByCard } from '../lib/materials/materialRecipes'
import { shipByCard } from '../lib/ships/shipDef'
import { SALVAGE_TIERS } from '../lib/salvage/salvage'
import { AURORA_ID, MARKER_ID, COMPILER_ID, POD_ID, QUARRY_ID, QUARRY_PLUS_ID } from '../lib/terrain/terrainDb'
import { VOIDSIREN_ID } from '../lib/voidsiren/item'
import type { HeldEntry } from '../lib/terrain/hotbarSlots'
import { useWorkshop } from '../store/useWorkshop'
import { ShardThumb } from '../hud/ShardThumb'
import { ItemFace, slotKind } from './ItemFace'
import { HeldFace, SLOT_ART_PX } from './HeldFace'
import { salvageArt } from './salvageArt'
import { fitStyle, readsInSlot, useSlotFit } from './slotFit'

/** What stands in a prize's slot: a hotbar entry, something held, a shard waiting to be taken, the maker's own picture of it (`outline`: its silhouette alone), the game's picture of what has no slot of its own, or not known. */
export type PrizeFace =
  | { kind: 'entry'; id: number; /** A Region Marker of this size, whatever the hotbar holds (its blueprint's sizes). */ tier?: number }
  | { kind: 'held'; e: HeldEntry }
  | { kind: 'shard'; shard: ShardModel }
  | { kind: 'picture'; src: string; outline: boolean }
  | { kind: 'slotless'; src: string }
  | { kind: 'unknown' }

/** The one face of every prize not known. */
export const UNKNOWN_FACE: PrizeFace = { kind: 'unknown' }

/** The side a SlotIcon's slot is laid out at, a wide screen's hotbar slot (styles.css --terrain-slot), then scaled whole to `size`. */
const SLOT_PX = 40

const Unknown = (): JSX.Element => <img className="terrain-slot__unknown" src={unknownPrize} alt="" draggable={false} />

/** A picture or a waiting shard in the slot's art box, fitted by the shape's longest side as a held shard's is (slotFit.ts). */
function SlotArt({ children, of }: { children: ReactNode; of: unknown }): JSX.Element {
  const box = useRef<HTMLSpanElement>(null)
  const fit = useSlotFit(box, of)
  // An outline too thin to make out here says nothing: the question mark.
  if (typeof of === 'string' && fit && !readsInSlot(of)) return <Unknown />
  return <span ref={box} className={fit ? 'terrain-slot__art is-fitted' : 'terrain-slot__art'} data-art="shard" style={fitStyle(fit)}>{children}</span>
}

function Face({ face }: { face: PrizeFace }): JSX.Element {
  const inv = useTerrain((s) => s.inventory)
  if (face.kind === 'entry') return <ItemFace id={face.id} inv={inv} markerTier={face.tier} />
  if (face.kind === 'held') return <HeldFace e={face.e} />
  if (face.kind === 'shard') return <SlotArt of={face.shard}><ShardThumb shard={face.shard} size={SLOT_ART_PX} className="terrain-slot__thumb" /></SlotArt>
  if (face.kind === 'unknown') return <Unknown />
  if (face.kind === 'slotless') return <img className="terrain-slot__slotless" src={face.src} alt="" draggable={false} />
  return <SlotArt of={face.outline ? face.src : face}><span className="shardthumb terrain-slot__thumb"><img src={face.src} alt="" draggable={false} /></span></SlotArt>
}

/**
 * The slot holding `face` as a still picture, `size` CSS pixels a side: the hotbar's own frame and icon, laid out as the
 * hotbar lays them out and scaled as one, with no number and no count.
 */
export function SlotIcon({ face, size, className }: { face: PrizeFace; size: number; className?: string }): JSX.Element {
  const kind = face.kind === 'entry' ? slotKind(face.id) : face.kind === 'unknown' ? [] : face.kind === 'slotless' ? ['terrain-slot--quarry'] : ['terrain-slot--held']
  return (
    <span className={`slot-icon${className ? ` ${className}` : ''}`} data-slot-icon={face.kind === 'entry' ? face.id : face.kind} style={{ width: size, height: size, '--slot-icon-k': size / SLOT_PX } as CSSProperties} aria-hidden>
      <span className={['terrain-slot', ...kind].join(' ')}><Face face={face} /></span>
    </span>
  )
}

/** The hotbar entry a game blueprint's prize becomes, by its card, or null. */
function gameEntry(id: string | undefined): number | null {
  if (id === COMPILER_CARD_ID) return COMPILER_ID
  if (id === QUARRY_CARD_ID) return QUARRY_ID
  if (id === QUARRY_PLUS_CARD_ID) return QUARRY_PLUS_ID
  if (id === POD_CARD_ID) return POD_ID
  if (id === AURORA_CARD_ID) return AURORA_ID
  if (id === MARKER_CARD_ID) return MARKER_ID
  if (id === VOIDSIREN_CARD_ID) return VOIDSIREN_ID
  return materialByCard(id)?.id ?? shipByCard(id)?.itemId ?? null
}

/** The picture of a game prize that has no slot of its own, by its card, or null: a Salvage's from the bag, the missiles' as their card shows them. */
function slotlessFace(id: string, views: RecordView['views']): PrizeFace | null {
  const tier = SALVAGE_TIERS.find((t) => SALVAGE_CARD_IDS[t] === id)
  const src = tier ? salvageArt(tier) : id === MISSILE_CARD_ID || id === BATTERY_CARD_ID ? views.iso : id === AMMO_CAN_CARD_ID ? ammoCanIcon : undefined
  return src ? { kind: 'slotless', src } : null
}

/** What a record itself shows of its prize: the maker's picture or outline, the corner view first; not known for a hidden or a described one. */
export function shownFace(reveal: PrizeReveal, views: RecordView['views']): PrizeFace {
  const v = reveal === 'render' || reveal === 'silhouette' ? (['iso', ...PRIZE_VIEWS_SHOWN] as const).find((k) => views[k]) : undefined
  return v ? { kind: 'picture', src: views[v]!, outline: reveal === 'silhouette' } : UNKNOWN_FACE
}

/** A waiting prize's shard, read once per prize. */
const toyShards = new WeakMap<ToyRow, ShardModel | null>()
function toyShard(toy: ToyRow): ShardModel | null {
  if (!toyShards.has(toy)) {
    const s = toy.prize.type === 'sno' ? fromPayload(toy.prize.payload, toy.rowKey) : null
    toyShards.set(toy, s ? keepOwnTable(s, toy.maker) : null)
  }
  return toyShards.get(toy)!
}

/** ITEMS by the blueprint each prize came from, read once per change of ITEMS, so a long list looks each card up. */
const prizesOf = new WeakMap<object, Map<string, Array<[string, HeldItem]>>>()
function prizes(items: Record<string, HeldItem>): Map<string, Array<[string, HeldItem]>> {
  let m = prizesOf.get(items)
  if (!m) {
    m = new Map()
    for (const [id, it] of Object.entries(items)) {
      const from = it.from?.chestId
      if (!from?.startsWith('blueprint:') || !it.shard) continue
      m.set(from, [...(m.get(from) ?? []), [id, it]])
    }
    prizesOf.set(items, m)
  }
  return m
}

/** The shard `card` made, where it was built: the prize still waiting, or the item it became. Another record of the same blocks holds another prize, so its maker and its time are matched too (smashRun.ts prizeEvent). */
function builtFace(card: Pick<BlueprintCard, 'lookup' | 'record'>, items: Record<string, HeldItem>, toys: readonly ToyRow[]): PrizeFace | null {
  const got = prizes(items).get(`blueprint:${card.lookup}`)?.find(([, it]) => it.event.pubkey === card.record.pubkey && it.event.created_at === card.record.created_at)
  if (got) return { kind: 'held', e: { kind: 'item', id: got[0] } }
  const toy = toys.find((t) => t.record?.id === card.record.id && t.prize.type === 'sno')
  const shard = toy ? toyShard(toy) : null
  return shard ? { kind: 'shard', shard } : null
}

/** What a card's prize is in the hotbar: for whoever holds it, and as the record alone shows it to a finder; null where a known prize has no picture yet. */
export interface PrizeFaces { holder: PrizeFace | null; finder: PrizeFace | null }

export function prizeFaces(card: Pick<BlueprintCard, 'source' | 'lookup' | 'record' | 'prizeFrom'>, record: RecordView, have: { items: Record<string, HeldItem>; toys: readonly ToyRow[]; shards: ReadonlyArray<{ id: string }> }): PrizeFaces {
  const { reveal } = record.sheet.prize
  if (isGameCard(card)) {
    // The beacon flare's guide keeps its prize hidden: its centre block decides which flare it is.
    const id = gameEntry(card.record.id)
    const face: PrizeFace | null = reveal === 'hidden' ? UNKNOWN_FACE : id === null ? slotlessFace(card.record.id, record.views) : { kind: 'entry', id }
    return { holder: face, finder: face }
  }
  const finder = shownFace(reveal, record.views)
  const built = builtFace(card, have.items, have.toys)
  if (built || reveal === 'render') return { holder: built ?? finder, finder }
  const e = card.source === 'made' ? card.prizeFrom : undefined
  const kept = !!e && (e.kind === 'shard' ? have.shards.some((s) => s.id === e.id) : e.kind === 'item' && !!have.items[e.id])
  return { holder: e && kept ? { kind: 'held', e } : finder, finder }
}

/** prizeFaces for a card on screen, following what is held. */
export function usePrizeFaces(card: BlueprintCard, record: RecordView): PrizeFaces {
  const items = useInventory((s) => s.items)
  const toys = useBlueprints((s) => s.toys)
  const shards = useWorkshop((s) => s.shards)
  return prizeFaces(card, record, { items, toys, shards })
}

/** The holder's face for a card met in the world, a chest or a list: by the copy you hold, if any, so what you made or built shows as it does in your bag. Null while its record does not read. */
export function useRecordFace(record: NostrEvent | undefined, read: RecordView | null): PrizeFace | null {
  const held = useBlueprints((s) => (record ? s.cards.find((c) => c.record.id === record.id) : undefined))
  const items = useInventory((s) => s.items)
  const toys = useBlueprints((s) => s.toys)
  const shards = useWorkshop((s) => s.shards)
  if (!record || !read) return null
  return prizeFaces(held ?? { source: 'found', lookup: read.lookup, record }, read, { items, toys, shards }).holder
}

/** The slot icon in the bottom right corner of a blueprint's picture, about a third of its side; nothing where a known prize has no picture yet. */
export function PrizeCorner({ face, size }: { face: PrizeFace | null; size: number }): JSX.Element | null {
  return face && <SlotIcon face={face} size={Math.max(16, Math.round(size * 0.36))} className="slot-icon--corner" />
}

/** PrizeCorner for a card held. */
export function CardPrizeCorner({ card, record, size }: { card: BlueprintCard; record: RecordView; size: number }): JSX.Element | null {
  return <PrizeCorner face={usePrizeFaces(card, record).holder} size={size} />
}
