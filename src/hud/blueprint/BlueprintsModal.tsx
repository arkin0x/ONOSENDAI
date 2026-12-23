/**
 * BlueprintsModal.tsx - the BAG's BLUEPRINTS: the blueprints this identity
 * holds, and the prizes its builds made (design page craft-design/block-uses,
 * section 4 and 4.5). Once a window of its own, now the body of the bag's
 * BLUEPRINTS tab (unified BAG plan, PR 5; terrain/bagPanels.ts), opened by
 * the menu's third button or one of its tiles (BlueprintsGrid) on that tab.
 *
 * Tabs, as the design page has them (FEED comes later):
 * - TOOLS, MATERIALS, SHARDS: the blueprints you obtained, by what they make (gameCard.ts makesOf): the game's own are
 *   tools and materials, every player's is a shard's (owner, 2026-12-23: "I want the new tabs to be thus: Tools,
 *   materials, shards, obtained, my designs (created), built").
 * - OBTAINED: all of them, the game's own and those you found, in the world, a chest or behind a door.
 * - MY DESIGNS: the blueprints you made. The picture shows the whole arrangement;
 *   EXAMINE opens on what a finder gets, with a switch to every block.
 *   (The ids stay 'held' and 'mine'.)
 * - BUILT: prizes from your smashes still waiting to be taken, each with
 *   TAKE, then the blueprints you have built and how many times.
 * - ARCHIVED, once something is filed away, at the left of the line under the tabs, so the tabs stay two rows of three
 *   on a phone and nothing moves as it comes and goes: UNARCHIVE brings it back, and
 *   DELETE, red, deletes it (owner, 2026-12-03: "a proper way to delete a
 *   blueprint out of the archive"). DELETE is only ever on an ARCHIVED row
 *   and asks first: a confirmation naming the blueprint and saying what is
 *   lost, and only DELETE FOREVER there removes it (BlueprintDelete, as
 *   ITEMS' DeleteItem; owner taste: "DELETE only from the archive, red,
 *   behind a confirmation that says what is lost"). It is checked again at
 *   each step, so a row unarchived meanwhile is refused. The card leaves this
 *   identity's blueprints on this device, a tombstone kept in its place
 *   (store/useBlueprints.ts remove), and a hotbar slot pointing at it
 *   empties; nothing in the world moves and no record is retracted. The
 *   game's own cards are never deleted (the inventory would only give them
 *   back): their archived row says so instead.
 *   ARCHIVE and DELETE FOREVER each leave a line in the row's place for a few
 *   seconds with UNDO, so a stray tap costs nothing: UNDO after a delete puts
 *   the card back exactly as it was, and its hotbar slot if still empty.
 *
 * Each row: the 80px chamfered smoke model, the title, who made it and who
 * left it there, its three settings in one short line, and its actions:
 * EXAMINE, PUT IN A CHEST and ARCHIVE (archived: EXAMINE, UNARCHIVE and
 * DELETE). On a wide screen they sit on the row
 * itself; on a phone (under 520px) one ACTIONS button opens them under the
 * row (InventoryPanel useRowActions: one row's actions open at a time across
 * ITEMS). Never both. A tap on the row picks it for the bag's EQUIP and
 * PLACE, or equips it straight into the slot the bag was opened for
 * (terrain/bagPlace.ts useBagRow); the game's own is never placed.
 *
 * Opening the list is looking at it: every card in it is seen (NEW, kept per
 * identity by store/useItemsSeen). The rows that were NEW when it opened
 * keep saying so while it stays open.
 */

import { useEffect, useMemo, useRef, useState, type CSSProperties, type RefObject } from 'react'
import { Archive, Hammer, PackageCheck, Pin, PinOff, Rocket, DraftingCompass, Sparkles, Trash2, Undo2 } from 'lucide-react'
import { isShipPrize } from '../../lib/ships/shipDef'
import { fromPayload } from 'sno-core/shards'
import { useProfile } from '../../hooks/useProfile'
import { keepOwnTable } from '../../lib/carried'
import { nameLabel } from '../../lib/nameLabel'
import { formatAgo, formatStamp } from '../../lib/time'
import { blueprintSeenAs, isNewBlueprint } from '../../lib/itemsSeen'
import type { BlueprintCard, ToyRow } from '../../lib/blueprint/blueprintDb'
import {
  cellsFromBytes, finderView, fromBase64, fullView, readRecord,
  type FinderView, type RecordView,
} from '../../lib/blueprint/format'
import { takeToy } from '../../lib/blueprint/smashRun'
import { GAME_MAKER, gameNoDeploy, gamePrizeName, gameRequires, isGameCard, makesOf, isAuroraPrize, isBlockPrize, isFlarePrize, isMissilePrize, isPodPrize, isQuarryPrize, isSalvagePrize, isVoidsirenPrize, toolWhat, toolsFirst } from '../../lib/blueprint/gameCard'
import { flareModel } from '../../lib/flare/flareModel'
import { quarryModelNow, useQuarryModel } from '../../lib/blueprint/quarryModel'
import { podModelNow, usePodModel } from '../../lib/blueprint/podModel'
import { salvageArt } from '../../terrain/salvageArt'
import voidsirenIcon from '../../assets/voidsiren.png'
import { auroraModelNow, useAuroraModel } from '../../lib/aurora/auroraModel'
import { BLUEPRINT_MARKS, blueprintMark, type BlueprintMark } from '../../lib/blueprint/itemMark'
import type { HeldEntry } from '../../lib/terrain/hotbarSlots'
import { useBagOpen, type BlueprintsList } from '../../terrain/bagOpen'
import { BAG_ARCHIVED, putBlueprintInChestFromBag, useBagRow, useRowGrab } from '../../terrain/bagPlace'
import { BagPick } from '../../terrain/BagPick'
import { ChipTabs, type ChipTab } from '../ui/ChipTabs'
import { lendBagPanel, lendSlotArt } from '../../terrain/bagPanels'
import { GAME_NOT_DELETED, NOT_ARCHIVED, useBlueprints, type Removed } from '../../store/useBlueprints'
import { ConfirmModal } from '../ConfirmModal'
import { useCyberspace } from '../../store/useCyberspace'
import { useItemsSeen } from '../../store/useItemsSeen'
import { ItemThumb } from '../ItemThumb'
import { Swatch } from '../../terrain/Swatch'
import { CardPrizeCorner, usePrizeFaces } from '../../terrain/PrizeIcon'
import { NewChip, useOpenActions, useRowActions } from '../InventoryPanel'
import { Chamfer, THUMB_PX } from '../ui/Chamfer'
import { BlueprintModel } from './BlueprintModel'
import { BlueprintGrid, BlueprintKind } from '../ItemRows'
import { ExamineSheet, constructionWords, materialsWords, prizeShort, type KeptScroll } from './ExamineSheet'
import { pinBlueprint, unpinBlueprint, usePinnedBlueprint } from '../../store/pinnedBlueprint'

/** Why the game's own blueprint is not placed, in the bag's line (its row says the whole of it). */
const BAG_GAME_CARD = "Everyone has this one: it isn't placed."

/** The panel's third button and the modal's title. */
export const BLUEPRINTS_LABEL = 'BLUEPRINTS'
export const BLUEPRINTS_ICON = DraftingCompass
export const NO_BLUEPRINTS = 'No blueprints yet.'
export const NO_MINE = 'None of your own yet. Make one in BUILD with the BLUEPRINT tool.'
export const NO_HELD = 'None found yet. Blueprints wait in the world, in chests and behind doors.'
export const NO_BUILT = 'Nothing built yet. Build a blueprint and smash it.'

export type BlueprintsTab = BlueprintsList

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

/**
 * A card's summary as a finder sees it, in the sheet's words and order:
 * MATERIALS, CONSTRUCTION, PRIZE.
 */
export function settingsParts(v: Pick<CardViews, 'record' | 'finder'>, game = false, gamePrize?: string, requires?: string): Array<[string, string]> {
  const total = v.finder.occupied.reduce((n, o) => n + (o ? 1 : 0), 0)
  const known = v.finder.revealed.size
  return [
    ['MATERIALS', materialsWords(known, total - known)],
    ['CONSTRUCTION', constructionWords(v.record.sheet.lock, v.record.sheet.height, game)],
    ['PRIZE', prizeShort(v.record.sheet.prize.reveal, !!v.record.prizeName, gamePrize)],
    // What the prize needs to work (the missile's: the Swarm Pod; gameCard.ts gameRequires).
    ...(requires ? [['REQUIRES', requires] as [string, string]] : []),
  ]
}

/** The summary in one line: "MATERIALS 45 known / 2 unknown · CONSTRUCTION May be built anywhere. · PRIZE Hints only". */
export function settingsLine(v: Pick<CardViews, 'record' | 'finder'>, game = false, gamePrize?: string, requires?: string): string {
  return settingsParts(v, game, gamePrize, requires).map(([k, w]) => `${k} ${w}`).join(' · ')
}

/** Which tab a card is looked for under: an obtained one by what it makes, or OBTAINED, which has them all, where that is not known. */
export function tabOf(card: Pick<BlueprintCard, 'source' | 'archived' | 'rowKey' | 'record'>): BlueprintsTab {
  if (card.archived) return 'archived'
  return card.source === 'made' ? 'mine' : makesOf(card) ?? 'held'
}

/** The tabs in their order (owner, 2026-12-23), and what each says when it is empty. BUILT has its own words. */
const LISTS: ReadonlyArray<{ id: Exclude<BlueprintsTab, 'archived'>; label: string; none: string }> = [
  { id: 'tools', label: 'TOOLS', none: NO_BLUEPRINTS },
  { id: 'materials', label: 'MATERIALS', none: NO_BLUEPRINTS },
  { id: 'shards', label: 'SHARDS', none: NO_HELD },
  { id: 'held', label: 'OBTAINED', none: NO_HELD },
  { id: 'mine', label: 'MY DESIGNS', none: NO_MINE },
  { id: 'built', label: 'BUILT', none: NO_BUILT },
]

/** How the game is named as a blueprint's maker. */
export const GAME_MAKER_NAME = 'ONOSENDAI'

/** A maker's name as words: the game, "you", their display name, or a short npub. */
function makerLabel(pubkey: string, me: string, name: string | null | undefined): string {
  return pubkey === GAME_MAKER ? GAME_MAKER_NAME : nameLabel(pubkey, me, name ?? undefined)
}

/** A person's name over a blueprint: ONOSENDAI for the game's own (no profile is looked up), "you", their display name, or a short npub. */
export function Who({ pubkey }: { pubkey: string }): JSX.Element {
  const me = useCyberspace((s) => s.identity.pubkey)
  const profile = useProfile(pubkey && pubkey !== me && pubkey !== GAME_MAKER ? pubkey : null)
  return <>{makerLabel(pubkey, me, profile?.name)}</>
}

/**
 * The mark of a blueprint that makes a tool or a material (lib/blueprint/itemMark BLUEPRINT_MARKS): a small chamfered
 * tab with its icon in the picture's top right corner, inside the Chamfer: an orange hammer, or a material's own.
 * Its picture's outline takes the same colour by `itemChamfer`.
 */
export function ItemTab({ mark }: { mark: BlueprintMark | null }): JSX.Element | null {
  if (!mark) return null
  const { Icon } = BLUEPRINT_MARKS[mark]
  return <span className="bp-item-tab" aria-hidden="true"><Icon size={11} strokeWidth={2.5} /></span>
}

/** What a blueprint's picture and its row wear for its mark: the outline's class, the colour for the CSS, and how it is said. */
export function itemChamfer(card: Pick<BlueprintCard, 'prizeKind' | 'source'>, className = ''): { className: string; mark: BlueprintMark | null; item: boolean; said: string; style: CSSProperties } {
  const mark = blueprintMark(card)
  return {
    className: `${className}${mark ? ' bp-item' : ''}`.trim(), mark, item: mark === 'tool', said: mark ? `, ${BLUEPRINT_MARKS[mark].said}` : '',
    style: { '--bp-mark': BLUEPRINT_MARKS[mark ?? 'tool'].color } as CSSProperties,
  }
}

/** Below this width a row's actions fold behind one ACTIONS button. */
export const NARROW_QUERY = '(max-width: 519.98px)'
/** How long ARCHIVE's UNDO stays, in the row's place. */
export const UNDO_MS = 6000

function narrowNow(): boolean {
  try { return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(NARROW_QUERY).matches } catch { return false }
}

/** Whether the screen is a phone's width, following it as it turns. */
export function useNarrow(): boolean {
  const [narrow, setNarrow] = useState(narrowNow)
  useEffect(() => {
    let mq: MediaQueryList | null = null
    try { mq = typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(NARROW_QUERY) : null } catch { mq = null }
    if (!mq) return
    const on = (): void => setNarrow(mq?.matches ?? false)
    on()
    mq.addEventListener?.('change', on)
    return () => mq?.removeEventListener?.('change', on)
  }, [])
  return narrow
}

/**
 * EXAMINE for a card held: what a finder gets, and for your own the switch to
 * every block. BLUEPRINTS' rows and the BLUEPRINT tool's first page open this.
 */
export function BlueprintExamine({ card, views, onClose, keep }: { card: BlueprintCard; views: CardViews; onClose: () => void; keep?: KeptScroll }): JSX.Element {
  const makerName = useProfile(card.record.pubkey === GAME_MAKER ? null : card.record.pubkey)?.name
  const me = useCyberspace((s) => s.identity.pubkey)
  const prize = views.record.sheet.prize
  const faces = usePrizeFaces(card, views.record)
  // FINDER on your own shows what a finder gets, MAKER what you have.
  const isMine = !!views.full
  return (
    <ExamineSheet
      onClose={onClose}
      keep={keep}
      maker={views.full ? { view: views.full, prizeName: views.record.prizeName, slot: faces.holder } : undefined}
      bp={{
        name: views.record.title,
        maker: makerLabel(card.record.pubkey, me, makerName),
        mark: blueprintMark(card),
        game: isGameCard(card),
        gamePrize: isGameCard(card) ? gamePrizeName(card.record.id) : undefined,
        what: isGameCard(card) ? gameNoDeploy(card) : undefined,
        requires: isGameCard(card) ? gameRequires(card.record.id) : undefined,
        description: prize.text ?? '',
        view: views.finder,
        prize: { reveal: prize.reveal, text: prize.text, views: views.record.views, name: views.record.prizeName, slot: isMine ? faces.finder : faces.holder },
        lock: views.record.sheet.lock,
        height: views.record.sheet.height,
        drawnAt: card.record.created_at,
        revision: 1,
      }}
    />
  )
}

/** Where your own blueprint's record is, in the DELETE confirmation: on the relays, only here, or not known (sealed before this was kept). */
export function recordWhere(published: boolean | undefined): string {
  if (published === true) return 'Its record stays on the relays, so it can still be built.'
  if (published === false) return 'It was never published, so this is the only copy.'
  return 'If its record was published, it stays on the relays, so it can still be built.'
}

/**
 * What the DELETE confirmation says is lost (owner taste: "a confirmation
 * that says what is lost"). Your own takes its whole arrangement and its key
 * with it, and says whether its record is on the relays or this is the only
 * copy; a found one can be found again. Nothing in the world moves and no
 * record is taken back.
 */
export function blueprintDeleteWarning(card: Pick<BlueprintCard, 'source' | 'published'>): string {
  if (card.source === 'made') {
    return `It leaves your blueprints on this device, with its whole arrangement and its key. Copies you placed in the world stay where they are, and everyone who took one keeps theirs. ${recordWhere(card.published)} You can only place it again if you find a copy of it in the world.`
  }
  return 'It leaves your blueprints on this device. Copies in the world stay where they are, so you can find it and take it again.'
}

/**
 * DELETE, red, and its confirmation (ITEMS' DeleteItem, InventoryPanel.tsx):
 * drawn only on an archived row, and the store asked again at each step, so
 * a card unarchived meanwhile is refused, never deleted. Nothing goes until
 * DELETE FOREVER; CANCEL, Escape, the ✕ or a tap outside keeps it.
 * `onDeleted` is told what went, so the list can offer UNDO.
 */
export function BlueprintDelete({ card, name, onDeleted }: { card: Pick<BlueprintCard, 'rowKey' | 'source' | 'published'>; name: string; onDeleted?: (removed: Removed) => void }): JSX.Element {
  const filedAway = (): boolean => !!useBlueprints.getState().cards.find((c) => c.rowKey === card.rowKey)?.archived
  const [confirming, setConfirming] = useState(false)
  const [refusal, setRefusal] = useState<string | null>(null)
  const ask = (): void => {
    if (!filedAway()) { setRefusal(NOT_ARCHIVED); return }
    setRefusal(null)
    setConfirming(true)
  }
  const remove = (): void => {
    if (!filedAway()) { setConfirming(false); setRefusal(NOT_ARCHIVED); return }
    const out = useBlueprints.getState().remove(card.rowKey)
    setConfirming(false)
    if ('refused' in out) { setRefusal(out.refused); return }
    onDeleted?.(out)
  }
  return (
    <>
      <button className="chest__act chest__act--danger" onClick={ask} title="Delete it from this device. Asks first">DELETE</button>
      {refusal && <span className="held__refusal" role="status">{refusal}</span>}
      {confirming && (
        <ConfirmModal
          title={`Delete \u201c${name}\u201d?`}
          body={blueprintDeleteWarning(card)}
          confirmLabel="DELETE FOREVER"
          cancelLabel="CANCEL"
          danger
          onConfirm={remove}
          onCancel={() => setConfirming(false)}
        />
      )}
    </>
  )
}

/** A row a tile was tapped for: scrolled to the middle of the list, so the eye lands on it. */
function useFocused(focused: boolean): RefObject<HTMLLIElement> {
  const ref = useRef<HTMLLIElement>(null)
  useEffect(() => { if (focused) ref.current?.scrollIntoView?.({ block: 'center' }) }, [focused])
  return ref
}

/**
 * One blueprint: its smoke model, its words and settings, and its actions.
 * `onArchive` is told after ARCHIVE files it away, and `onDelete` after
 * DELETE FOREVER, so the list can offer UNDO.
 */
export function BlueprintRow({ card, views, fresh = false, focused = false, onArchive, onDelete }: { card: BlueprintCard; views: CardViews; fresh?: boolean; focused?: boolean; onArchive?: () => void; onDelete?: (removed: Removed) => void }): JSX.Element {
  const narrow = useNarrow()
  const actions = useRowActions(card.rowKey, views.record.title, narrow)
  const ref = useFocused(focused)
  const [examining, setExamining] = useState(false)
  const [refusal, setRefusal] = useState<string | null>(null)
  // Your own shows the whole arrangement; a found one what a finder sees.
  const view = views.full ?? views.finder
  const name = views.record.title
  // PUT IN A CHEST: a new chest lined up with the card inside, from the bag as PLACE is (closed, and back after).
  const putInChest = (): void => {
    setRefusal(null)
    const why: unknown = putBlueprintInChestFromBag(card, name)
    if (typeof why === 'string' && why) setRefusal(why)
  }
  const archive = (on: boolean): void => {
    actions.close()
    useBlueprints.getState().archive(card.rowKey, on)
    if (on) onArchive?.()
  }
  const game = isGameCard(card)
  // The one blueprint held to hand (store/pinnedBlueprint.ts): ` or the button left of BAG shows it. Never an archived one.
  const pinned = usePinnedBlueprint((s) => s.rowKey === card.rowKey) && !card.archived
  const pin = (): void => { actions.close(); if (pinned) unpinBlueprint(); else pinBlueprint(card.rowKey) }
  // What the bag's EQUIP and PLACE act on (terrain/BagPick.tsx): never an archived card, never the game's own.
  const slotEntry: HeldEntry | null = !card.archived && !game ? { kind: 'blueprint', id: card.rowKey, name } : null
  const bag = useBagRow('blueprints', card.rowKey, name, slotEntry, card.archived ? BAG_ARCHIVED : game ? BAG_GAME_CARD : undefined, focused)
  // Its picture is its drag handle onto the hotbar, by the row's own EQUIP and guards (terrain/bagPlace.ts useRowGrab).
  const grab = useRowGrab('blueprints', slotEntry, bag.tap)
  const thumb = itemChamfer(card, `bp-items__thumb ${grab.className}`)
  const acts = (
    <>
      <button className="chest__act" onClick={() => setExamining(true)} title="Every clue on one drafting sheet">EXAMINE</button>
      {!card.archived && (
        <button className={`chest__act bp-items__pin${pinned ? ' is-on' : ''}`} aria-pressed={pinned} onClick={pin} title={pinned ? 'Unpin it' : 'Pin it to hand (`)'}>
          {pinned ? <PinOff size={12} strokeWidth={2.25} aria-hidden /> : <Pin size={12} strokeWidth={2.25} aria-hidden />}{pinned ? 'UNPIN' : 'PIN'}
        </button>
      )}
      {!card.archived && !game && <button className="chest__act" onClick={putInChest} title="Put a copy in a new chest of yours">PUT IN A CHEST</button>}
      {/* The game's own is never deleted (it would only come back): a plain line says so where DELETE would be. */}
      {card.archived && game && <span className="bp-items__gameline">{GAME_NOT_DELETED}</span>}
      {card.archived
        ? <button className="chest__act" onClick={() => archive(false)} title="Back to its list">UNARCHIVE</button>
        : <button className="chest__act" onClick={() => archive(true)} title="File it away under ARCHIVED. UNDO brings it straight back">ARCHIVE</button>}
      {card.archived && !game && <BlueprintDelete card={card} name={name} onDeleted={(r) => { actions.close(); onDelete?.(r) }} />}
    </>
  )
  return (
    <li ref={ref} className={`secrets__row held__row held__row--loot bp-items__row bp-row${focused ? ' held__row--focus' : ''}${bag.picked ? ' is-picked' : ''}`} style={thumb.style} data-actions-row={card.rowKey} data-blueprint={card.rowKey} data-item={thumb.item || undefined} data-mark={thumb.mark ?? undefined} role="button" aria-pressed={bag.picked} tabIndex={0} onClick={bag.onClick} onKeyDown={bag.onKeyDown}>
      <Chamfer className={thumb.className} decorative={false} {...grab.props}>
        <BlueprintModel view={view} size={THUMB_PX} label={`${views.full ? `${name}: every block, as you made it` : `${name}: as a finder sees it`}${thumb.said}`} />
        <ItemTab mark={thumb.mark} />
        <CardPrizeCorner card={card} record={views.record} size={THUMB_PX} />
      </Chamfer>
      <span className="item__line held__line">
        <span className="item__name" title={name}>{name}</span>
        {/* What its prize does, on the game's own, from the start and whole (owner, 2026-12-23: "we need to show that up front right away"). */}
        {game && <span className="bp-items__what">{gameNoDeploy(card)}</span>}
        <span className="item__meta held__meta">
          <span className="held__src"><BlueprintKind />{' · '}by <Who pubkey={card.record.pubkey} /></span>
          <span className="held__age">{' · '}<span title={formatStamp(card.at)}>{formatAgo(card.at)}</span></span>
        </span>
        {/* On a line of its own, so neither name is cut to make room for the other. */}
        {card.leftBy && <span className="item__meta held__meta"><span className="held__src">left here by <Who pubkey={card.leftBy} /></span></span>}
        <span className="bp-items__settings">
          {settingsParts(views, game, game ? gamePrizeName(card.record.id) : undefined, game ? gameRequires(card.record.id) : undefined).map(([k, w], i) => (
            <span className="bp-items__set" key={k}>{i > 0 && ' · '}<b>{k}</b> {w}</span>
          ))}
        </span>
        <span className="held__chips">
          {fresh && <NewChip />}
          {pinned && <span className="item__chip bp-items__pinned" title="Pinned (`)">PINNED</span>}
          {!!card.built && <span className="item__chip secrets__found" title="Times you have built it">BUILT {card.built === 1 ? 'ONCE' : `${card.built} TIMES`}</span>}
          {card.archived && <span className="item__chip item__chip--dim" title="Filed away under ARCHIVED">ARCHIVED</span>}
        </span>
      </span>
      {narrow ? (
        <>
          <span className="held__acts">{actions.button}</span>
          {actions.group(acts)}
        </>
      ) : <span className="held__acts bp-items__acts" role="group" aria-label={`Actions for ${name}`}>{acts}</span>}
      {refusal && <span className="held__refusal" role="status">{refusal}</span>}
      {examining && <BlueprintExamine card={card} views={views} onClose={() => setExamining(false)} />}
      <BlueprintGrid />
    </li>
  )
}

/** A prize's model, when it is a shard. */
function prizeModel(toy: ToyRow): ReturnType<typeof fromPayload> | null {
  if (isQuarryPrize(toy.prize)) return quarryModelNow()
  if (isPodPrize(toy.prize)) return podModelNow()
  if (isAuroraPrize(toy.prize)) return auroraModelNow()
  if (isFlarePrize(toy.prize)) return flareModel(toy.prize.block)
  if (toy.prize.type !== 'sno') return null
  const s = fromPayload(toy.prize.payload, toy.rowKey)
  return s ? keepOwnTable(s, toy.maker) : null
}

/** A prize waiting to be taken: its picture, name, maker, and TAKE. */
export function PrizeRow({ toy }: { toy: ToyRow }): JSX.Element {
  // The Quarry Charge's model is read on first use: drawn once it is in (quarryModel.ts).
  const quarry = useQuarryModel(isQuarryPrize(toy.prize))
  // The Swarm Pod's Hex Hive the same way (podModel.ts).
  const pod = usePodModel(isPodPrize(toy.prize))
  // And the Aurora's Sky Projector (lib/aurora/auroraModel.ts).
  const aurora = useAuroraModel(isAuroraPrize(toy.prize))
  const shard = useMemo(() => prizeModel(toy), [toy, quarry, pod, aurora])
  const [refusal, setRefusal] = useState<string | null>(null)
  const tool = toy.prize.type !== 'sno'
  return (
    <li className="secrets__row held__row held__row--loot bp-items__row bp-items__row--prize" data-prize={toy.rowKey}>
      {shard
        ? <ItemThumb type="shard" shard={shard} />
        : <Chamfer className="bp-items__thumb">{isBlockPrize(toy.prize) ? <Swatch id={toy.prize.block} size={44} /> : isSalvagePrize(toy.prize) ? <img className="terrain-kind__salvage-art" src={salvageArt(toy.prize.tier)} alt="" aria-hidden draggable={false} /> : isVoidsirenPrize(toy.prize) ? <img className="terrain-kind__salvage-art" src={voidsirenIcon} alt="" aria-hidden draggable={false} /> : isAuroraPrize(toy.prize) ? <Sparkles className="bp-items__tool" size={34} strokeWidth={1.5} aria-hidden /> : isPodPrize(toy.prize) || isMissilePrize(toy.prize) || isShipPrize(toy.prize) ? <Rocket className="bp-items__tool" size={34} strokeWidth={1.5} aria-hidden /> : <Hammer className="bp-items__tool" size={34} strokeWidth={1.5} aria-hidden />}</Chamfer>}
      <span className="item__line held__line">
        <span className="item__name" title={toy.name}>{toy.name}</span>
        <span className="item__meta held__meta">
          <span className="held__src">by {toy.maker === 'game' ? 'a starter recipe' : <Who pubkey={toy.maker} />}</span>
          <span className="held__age">{' · built '}<span title={formatStamp(toy.made)}>{formatAgo(toy.made)}</span></span>
        </span>
        <span className="bp-items__settings">{tool ? toolWhat(toy.prize) : 'A shard. TAKE puts it in OTHER LOOT.'}</span>
      </span>
      <span className="held__acts">
        <button className="chest__act bp-items__take" onClick={() => { void takeToy(toy.rowKey).then((ok) => { if (!ok) setRefusal('This prize could not be taken.') }) }} title="Take it into your ITEMS">
          <PackageCheck size={12} strokeWidth={2.25} aria-hidden />TAKE
        </button>
      </span>
      {refusal && <span className="held__refusal" role="status">{refusal}</span>}
    </li>
  )
}

/**
 * A card just archived or deleted: where its row was, so UNDO can take its place, and whose it was (the line is
 * that identity's alone). A delete keeps what went (store/useBlueprints.ts Removed), so UNDO puts back exactly that.
 */
interface Undo { rowKey: string; owner: string; name: string; list: BlueprintsTab; index: number; removed?: Removed }

/** The line a card leaves when it is archived or deleted: what happened, and UNDO. */
function UndoLine({ undo, onUndo }: { undo: Undo; onUndo: (u: Undo) => void }): JSX.Element {
  const Icon = undo.removed ? Trash2 : Archive
  return (
    <li className="secrets__row bp-items__undo" data-undo={undo.rowKey} role="status">
      <Icon className="bp-items__undo-icon" size={16} strokeWidth={2} aria-hidden />
      <span className="bp-items__undo-words"><b title={undo.name}>{undo.name}</b> {undo.removed ? 'is deleted.' : 'is filed under ARCHIVED.'}</span>
      <button className="chest__act bp-items__undo-go" onClick={() => onUndo(undo)} title={undo.removed ? 'Put it back as it was' : 'Bring it straight back'}><Undo2 size={12} strokeWidth={2.25} aria-hidden />UNDO</button>
    </li>
  )
}

/** A card with what it draws, or nothing when its record does not read. */
interface Listed { card: BlueprintCard; views: CardViews }

/**
 * Every card that reads: the tool blueprints first (gameCard.ts TOOL_CARD_ORDER; owner, 2026-12-17: "tool blueprints
 * should be prioritized over all others"), then the rest newest first. `newest` lists them all newest first, for
 * ITEMS' grid of your newest blueprints.
 */
export function useListedCards(order: 'tools' | 'newest' = 'tools'): Listed[] {
  const cards = useBlueprints((s) => s.cards)
  return useMemo(() => {
    const out: Listed[] = []
    for (const card of [...cards].sort((a, b) => (order === 'tools' ? toolsFirst(a, b) : 0) || b.at - a.at)) {
      const views = cardViews(card)
      if (views) out.push({ card, views })
    }
    return out
  }, [cards, order])
}

/**
 * The BAG's BLUEPRINTS tab: its tabs (LISTS), then the list. The list chosen stays while the bag is open and comes back
 * with it after a placement (terrain/bagOpen.ts `blueprintsList`); otherwise it opens on the list with the card a menu
 * tile or a NEW BLUEPRINT chip was tapped for, or the one picked before a placement, else your own design just made, else
 * the first with a NEW card, else the first with something in it. In each list the NEW ones
 * stand first for that visit, so several earned at once are found together. Lent to the bag (terrain/bagPanels.ts).
 */
export function BagBlueprints(): JSX.Element {
  const listed = useListedCards()
  const toys = useBlueprints((s) => s.toys)
  const owner = useBlueprints((s) => s.owner)
  const by = useMemo(() => {
    const t: Record<BlueprintsTab, Listed[]> = { tools: [], materials: [], shards: [], held: [], mine: [], built: [], archived: [] }
    for (const l of listed) {
      const tab = tabOf(l.card)
      t[tab].push(l)
      // OBTAINED has every one obtained, whatever tab it stands in by what it makes.
      if (tab !== 'held' && tab !== 'mine' && tab !== 'archived') t.held.push(l)
      if (!l.card.archived && l.card.built) t.built.push(l)
    }
    return t
  }, [listed])
  // A tile tapped for one card: asked once (terrain/bagOpen.ts `focus`).
  const [focus] = useState(() => useBagOpen.getState().focus ?? null)
  // The row whose list it opens on: that tile's, or the one still picked on the way back from a placement.
  const [aim] = useState(() => { const { pick } = useBagOpen.getState(); return focus ?? (pick?.tab === 'blueprints' ? pick.key : null) })
  const chosen = useBagOpen((s) => s.blueprintsList)
  const [first] = useState<BlueprintsTab>(() => {
    const s = useItemsSeen.getState(), isNew = (l: Listed): boolean => s.ready && s.owner === owner && isNewBlueprint(s.seen, l.card)
    if (by.mine.some(isNew)) return 'mine'
    const order = LISTS.map((t) => t.id)
    return order.find((t) => t !== 'built' && by[t].some(isNew)) ?? order.find((t) => by[t].length > 0 || (t === 'built' && toys.length > 0)) ?? 'tools'
  })
  // The tile's card's list, looked for until it is found (a card read a moment after the bag opens still gets its
  // list), then kept: a card archived from there does not take the list with it.
  const focusTab = useRef<BlueprintsTab | null>(null)
  if (aim && focusTab.current === null) {
    const f = listed.find((l) => l.card.rowKey === aim)
    if (f) focusTab.current = tabOf(f.card)
  }
  const tab = chosen ?? focusTab.current ?? first
  const setTab = (t: BlueprintsTab): void => useBagOpen.setState({ blueprintsList: t, pick: null })
  // ARCHIVE's and DELETE's UNDO: a line where the row was, for a few seconds, for the identity whose card it was.
  // Another identity switched to never sees it (and it is let go: below).
  const [undoKept, setUndo] = useState<Undo | null>(null)
  const undo = undoKept && undoKept.owner === owner ? undoKept : null
  // The last archived card deleted: ARCHIVED stays while its UNDO line is up, so nothing jumps away under the finger.
  const deleting = !!undo?.removed && undo.list === 'archived'
  // ARCHIVED emptied while shown: the list its last card went back to.
  const lastFiled = useRef<string | null>(null)
  if (by.archived.length > 0) lastFiled.current = by.archived[0].card.rowKey
  const back = listed.find((l) => l.card.rowKey === lastFiled.current)
  const showing: BlueprintsTab = tab === 'archived' && by.archived.length === 0 && !deleting ? (back ? tabOf(back.card) : 'tools') : tab

  // Opening the list is looking at it: every card is seen, once this identity's record has been read.
  const me = owner || useCyberspace.getState().identity.pubkey
  const seenReady = useItemsSeen((s) => s.ready && !!me && s.owner === me)
  const fresh = useRef<Set<string> | null>(null)
  if (fresh.current === null && seenReady) {
    const { seen } = useItemsSeen.getState()
    fresh.current = new Set(listed.filter((l) => isNewBlueprint(seen, l.card)).map((l) => l.card.rowKey))
  }
  useEffect(() => {
    if (!seenReady) return
    useItemsSeen.getState().markKind('blueprints', listed.map((l) => blueprintSeenAs(l.card)))
    useBlueprints.getState().markSeen()
  }, [seenReady, listed])
  // A tile tapped for one row: its ACTIONS open and their button focused.
  useEffect(() => {
    if (!focus) return
    useBagOpen.setState({ focus: null })
    useOpenActions.setState({ open: focus })
    if (typeof document !== 'undefined') document.getElementById?.(`held-actions-${focus}-toggle`)?.focus?.()
  }, [focus])

  useEffect(() => {
    if (!undoKept) return
    const t = setTimeout(() => setUndo((u) => (u === undoKept ? null : u)), UNDO_MS)
    return () => clearTimeout(t)
  }, [undoKept])
  // An identity switch lets the line go: switching back does not bring an UNDO for a moment long past.
  useEffect(() => { setUndo((u) => (u && u.owner !== owner ? null : u)) }, [owner])
  const undoLast = (u: Undo): void => {
    if (u.removed) useBlueprints.getState().restore(u.removed)
    else useBlueprints.getState().archive(u.rowKey, false)
    setUndo(null)
  }
  const row = (l: Listed, index: number, list: BlueprintsTab): JSX.Element => (
    <BlueprintRow
      key={l.card.rowKey}
      card={l.card}
      views={l.views}
      fresh={fresh.current?.has(l.card.rowKey) ?? false}
      focused={l.card.rowKey === focus}
      onArchive={() => setUndo({ rowKey: l.card.rowKey, owner: l.card.owner, name: l.views.record.title, list, index })}
      onDelete={(removed) => setUndo({ rowKey: l.card.rowKey, owner: l.card.owner, name: l.views.record.title, list, index, removed })}
    />
  )
  /** A tab's rows, with the UNDO line in the place of the row just filed away (still archived) or deleted (still gone). */
  const rowsOf = (list: BlueprintsTab): JSX.Element[] => {
    const isNew = (l: Listed): number => Number(fresh.current?.has(l.card.rowKey) ?? false)
    const out = [...by[list]].sort((a, b) => isNew(b) - isNew(a)).map((l, i) => row(l, i, list))
    const shown = undo && (undo.removed ? !listed.some((l) => l.card.rowKey === undo.rowKey) : by.archived.some((l) => l.card.rowKey === undo.rowKey))
    if (undo && undo.list === list && shown) {
      out.splice(Math.min(undo.index, out.length), 0, <UndoLine key={`undo-${undo.rowKey}`} undo={undo} onUndo={undoLast} />)
    }
    return out
  }
  // Buttons acting as tabs, in SHARDS' MINE and FEED look, as ITEMS' rows are (hud/ui/ChipTabs.tsx; owner, 2026-12-10:
  // "convert CREATED, OBTAINED, BUILT tabs to buttons like on SHARDS' MINE and FEED buttons").
  const lists: Array<ChipTab<BlueprintsTab>> = LISTS.map(({ id, label }) => ({ id, label, count: by[id].length + (id === 'built' ? toys.length : 0) }))
  const filed = by.archived.length > 0 || deleting ? (
    <button type="button" id="bp-lists-tab-archived" className={`bagshards__chip chiptabs__tab chamfered bp-lists__tab${showing === 'archived' ? ' is-on' : ''}`} aria-pressed={showing === 'archived'} onClick={() => setTab('archived')}>
      <span className="chiptabs__word">ARCHIVED</span>{' '}<span className="chiptabs__count">{by.archived.length}</span>
    </button>
  ) : undefined
  return (
    <div className="bagitems bagitems--blueprints items-modal items-modal--blueprints" aria-label="Blueprints">
      <ChipTabs tabs={lists} value={showing} onChange={setTab} label="Blueprints to show" idBase="bp-lists" className="items-modal__views bp-lists" tabClass="bp-lists__tab" />
      {/* EQUIP and PLACE for the row picked, right over the rows. */}
      <BagPick tab="blueprints" lead={filed} shown={(key) => by[showing].some((l) => l.card.rowKey === key)} />
      <div className="items-modal__scroll" id="bp-lists-panel" role="tabpanel" aria-labelledby={`bp-lists-tab-${showing}`}>
        {showing === 'built' ? (
          <>
            {toys.length > 0 && <span className="legend__label">WAITING TO BE TAKEN</span>}
            {toys.length > 0 && <ul className="secrets__list held__list">{toys.map((t) => <PrizeRow key={t.rowKey} toy={t} />)}</ul>}
            {by.built.length > 0 && <span className="legend__label">YOU HAVE BUILT</span>}
            <ul className="secrets__list held__list">
              {toys.length === 0 && by.built.length === 0 && !(undo && undo.list === 'built') && <li className="secrets__empty">{NO_BUILT}</li>}
              {rowsOf('built')}
            </ul>
          </>
        ) : (
          <ul className="secrets__list held__list">
            {by[showing].length === 0 && !(undo && undo.list === showing) && <li className="secrets__empty">{LISTS.find((t) => t.id === showing)?.none ?? NO_BLUEPRINTS}</li>}
            {rowsOf(showing)}
          </ul>
        )}
      </div>
    </div>
  )
}

lendBagPanel('blueprints', BagBlueprints)

/**
 * A blueprint's picture in a hotbar slot (owner, 2026-12-05: "blueprint in the hotbar should have a proper image
 * preview"): the model its BLUEPRINTS row shows (your own every block, a found one as a finder sees it), by the row's
 * own renderer, drawn once and still (no drifting smoke, nothing every frame), from the card's views read once
 * (cardViews). Lent to the hotbar (terrain/bagPanels.ts lendSlotArt). The fallback when the card is gone.
 */
function BlueprintSlotArt({ id, size, fallback }: { id: string; size: number; fallback: JSX.Element }): JSX.Element {
  const card = useBlueprints((s) => s.cards.find((c) => c.rowKey === id))
  const views = card ? cardViews(card) : null
  if (!card || !views) return fallback
  return (
    <Chamfer className="slotart__frame" size={size}>
      <BlueprintModel view={views.full ?? views.finder} size={size} still />
    </Chamfer>
  )
}

lendSlotArt('blueprint', BlueprintSlotArt)
