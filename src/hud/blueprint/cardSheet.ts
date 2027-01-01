/**
 * cardSheet.ts - a held blueprint card as EXAMINE draws it: what a finder sees of it, its maker's own view, and the
 * words round them. For the list's rows and tiles (BlueprintsModal.tsx) and for every sheet a card opens
 * (ExamineSteps.tsx).
 */

import { useProfile } from '../../hooks/useProfile'
import { nameLabel } from '../../lib/nameLabel'
import type { BlueprintCard } from '../../lib/blueprint/blueprintDb'
import { cellsFromBytes, finderView, fromBase64, fullView, readRecord, type FinderView, type RecordView } from '../../lib/blueprint/format'
import { GAME_MAKER, MARKER_CARD_ID, gameNoDeploy, gamePrizeName, gameRequires, isGameCard } from '../../lib/blueprint/gameCard'
import { blueprintMark } from '../../lib/blueprint/itemMark'
import { useCyberspace } from '../../store/useCyberspace'
import { usePrizeFaces } from '../../terrain/PrizeIcon'
import type { ExamineBlueprint, ExamineMaker } from './ExamineSheet'
import { useMarkerSizes } from './markerSheet'

/** A card read for drawing: its record, what a finder sees, and for its maker the whole arrangement. */
export interface CardViews {
  record: RecordView
  finder: FinderView
  /** The maker's own view, every block shown; null for a card you found. */
  full: FinderView | null
}

/** The whole arrangement from the maker's secret, or null when there is none or it does not fit its box. */
export function makerView(secret: BlueprintCard['secret']): FinderView | null {
  if (!secret) return null
  const bytes = fromBase64(secret.cells)
  if (!bytes) return null
  const cells = cellsFromBytes(bytes)
  const [x, y, z] = secret.size
  if (cells.length !== x * y * z || !cells.some((id) => id > 0)) return null
  return fullView({ size: [x, y, z], cells })
}

/** Each card's views, read once per card (a card changed is a new object, read again): the list and a hotbar slot share them. */
const viewsKept = new WeakMap<BlueprintCard, CardViews | null>()

/** A card as the rows, tiles and hotbar slots draw it, or null when its record does not read (it is then not listed). */
export function cardViews(card: BlueprintCard): CardViews | null {
  if (viewsKept.has(card)) return viewsKept.get(card)!
  const record = readRecord(card.record)
  const views = record ? { record, finder: finderView(record), full: card.source === 'made' ? makerView(card.secret) : null } : null
  viewsKept.set(card, views)
  return views
}

/** How the game is named as a blueprint's maker. */
export const GAME_MAKER_NAME = 'ONOSENDAI'

/** A maker's name as words: the game, "you", their display name, or a short npub. */
export function makerLabel(pubkey: string, me: string, name: string | null | undefined): string {
  return pubkey === GAME_MAKER ? GAME_MAKER_NAME : nameLabel(pubkey, me, name ?? undefined)
}

/** A card's EXAMINE sheet: what a finder gets, and for your own the switch to every block. */
export function useCardSheet(card: BlueprintCard, views: CardViews): { bp: ExamineBlueprint; maker?: ExamineMaker } {
  const makerName = useProfile(card.record.pubkey === GAME_MAKER ? null : card.record.pubkey)?.name
  const me = useCyberspace((s) => s.identity.pubkey)
  const prize = views.record.sheet.prize
  const faces = usePrizeFaces(card, views.record)
  // FINDER on your own shows what a finder gets, MAKER what you have.
  const isMine = !!views.full
  const game = isGameCard(card)
  const sheetPrize: ExamineBlueprint['prize'] = { reveal: prize.reveal, text: prize.text, views: views.record.views, name: views.record.prizeName, slot: isMine ? faces.finder : faces.holder }
  // The Region Marker's blueprint carries all seven of its sizes (hud/blueprint/markerSheet.tsx).
  const sizes = useMarkerSizes(game && card.record.id === MARKER_CARD_ID, sheetPrize)
  return {
    maker: views.full ? { view: views.full, prizeName: views.record.prizeName, slot: faces.holder } : undefined,
    bp: {
      name: views.record.title,
      maker: makerLabel(card.record.pubkey, me, makerName),
      mark: blueprintMark(card),
      game,
      gamePrize: game ? gamePrizeName(card.record.id) : undefined,
      what: game ? gameNoDeploy(card) : undefined,
      requires: game ? gameRequires(card.record.id) : undefined,
      description: prize.text ?? '',
      view: views.finder,
      prize: sheetPrize,
      sizes: sizes ?? undefined,
      lock: views.record.sheet.lock,
      height: views.record.sheet.height,
      drawnAt: card.record.created_at,
      revision: 1,
    },
  }
}
