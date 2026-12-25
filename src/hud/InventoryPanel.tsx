/**
 * InventoryPanel.tsx: ITEMS, what this identity holds (Keys and Chests B1 §3.3).
 *
 * The third of the three bag panels: HIDDEN BAGS (later), DISCOVERED BAGS
 * (opened where it stands) and this one, what you hold, kept per identity in
 * IndexedDB (store/useInventory.ts). The keypair items you hold first
 * (arkinox, 2026-10-10: "keys ARE items", so the panel is ITEMS and the
 * forged thing is an item; the TypeScript names keep saying key): each with
 * its picture when it has one (ItemFace), its name, who forged it, where it
 * was found and when, and which DISCOVERED chests it opens, computed from the
 * lock tags of chests seen. Then what was taken out of chests: coins with the
 * Cashu card and its mint state, shards with MOVE TO WORKSHOP, messages, and
 * chests, which open here as they do where they were found. COPY puts an item
 * on the clipboard as text (`cyberspace-key:` and its event) and PASTE reads
 * one back, so an item crosses devices. DELETE takes an item off this
 * identity's list after a confirmation naming it and saying what is lost
 * (arkinox, 2026-11-01: "I can't delete items"). It publishes and retracts
 * nothing, and the item can be found and TAKEN again. DELETE is only on an
 * ARCHIVED row, red, in its ACTIONS, and only the confirmation removes
 * anything (owner, 2026-11-14: "Delete should only happen after
 * confirmation from a red DELETE button in the archive item's actions. No
 * X Buttons"). Nothing under MINE or INVENTORY deletes; ARCHIVE first. An item you forged can be PUBLISHED to the ITEM FEED (a kind
 * 33340 listing, lib/itemListing.ts): its name, picture and public key, never
 * its private key, so anyone can seal a chest to it (arkinox, 2026-10-13).
 * The confirmation says it cannot be taken back. PLACE puts a new instance
 * of something you made where you aim, with every setting it has: an item
 * (the same key), a message or a sound, never what was found or taken from
 * someone else (arkinox, 2026-11-06; useShards placeCopyOf). It is the BAG's
 * PLACE, beside EQUIP, on the line over the list once a row is tapped
 * (terrain/BagPick.tsx). ARCHIVE
 * files a row away under ARCHIVED, the second view in KEY ITEMS or OTHER
 * LOOT, beside MINE or INVENTORY, and UNARCHIVE brings it back (arkinox,
 * 2026-11-06). An archived key still opens and seals what it did; DELETE of
 * the last copy of a key your chests or doors are sealed to is refused, and
 * offers ARCHIVE instead.
 *
 * Each row shows one ACTIONS button, and its actions open in a line under
 * the row (arkinox, 2026-11-12: "make a single 'Actions' button per item that
 * reveals all these actions. Right now this is too much clutter"). One row's
 * actions are open at a time; Escape or a tap outside the row closes them.
 * A tap on the row itself picks it for EQUIP and PLACE (or, in a bag opened
 * for an empty hotbar slot, equips it there: terrain/bagPlace.ts).
 * LISTED is said on the row's line, not as a button: it is not an action.
 *
 * The panel itself is three buttons side by side, OTHER LOOT, KEY ITEMS and
 * BLUEPRINTS, each with its lucide icon over a grid of its newest (owner,
 * 2026-11-14: "My list of these items is getting too long and I think we
 * need to consolidate it just like we did with the other menu panels"). The
 * lists themselves live in the BAG (owner, 2026-12-05: "I want the Bag modal
 * to replace the BUILD overlay. You should be able to see all of the things
 * you have"; unified BAG plan, PR 5): a button or a tile opens the bag on its
 * ITEMS tab (OTHER LOOT and KEY ITEMS are its chips: BagItems, ItemsBody) or
 * its BLUEPRINTS tab (blueprint/BlueprintsModal.tsx; design page
 * craft-design/block-uses 4). The rows, their ACTIONS, ARCHIVED and PASTE are
 * there, and KEY ITEMS also has FEED, the published key items not yet found.
 * There is no X on a row and no CLEAR ALL (owner, 2026-11-14: "I'm afraid to
 * press Clear All ... get rid of it").
 */

import { nameLabel } from '../lib/nameLabel'
import { fetchRef } from '../lib/parts'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react'
import { create } from 'zustand'
import { ConfirmModal } from './ConfirmModal'
import { useEscape } from '../hooks/useEscape'
import { useItemFeed } from '../store/useItemFeed'
import { Key, Sparkles, type LucideIcon } from 'lucide-react'
import { useProfile } from '../hooks/useProfile'
import { cashuLabel, readCashuToken } from '../lib/cashu'
import { hasNftLink } from '../lib/nftLink'
import { ItemThumb, heldThumbProps } from './ItemThumb'
import { MessageFace } from './MessageThumb'
import { Copyable, HeldRowLine } from './HeldRowLine'
import { KeyListingRow } from './KeyListingRow'
import { ChipTabs, type ChipTab } from './ui/ChipTabs'
import { inLootTab, lootTabs, type LootTab } from '../lib/lootTabs'
import { SavedMelodyRows } from './melody/SavedMelodyRows'
import { useSavedMelodies } from '../store/savedMelodies'
import { chestsOpenedBy, heldKeypairs, isKeyItem, keyText, splitPanels, type HeldItem } from '../lib/inventory'
import { regionLabel } from '../lib/loot'
import { provenanceOf } from '../lib/provenance'
import { safeNpub } from '../lib/npub'
import { formatAgo, formatStamp } from '../lib/time'
import { useCyberspace } from '../store/useCyberspace'
import { useTutorial } from '../store/useTutorial'
import { useInventory } from '../store/useInventory'
import { itemStillNeeded, useShards } from '../store/useShards'
import { useWorkshop } from '../store/useWorkshop'
import { MessageText } from './CashuCard'
import { AudioCard } from './AudioCard'
import { itemLineage } from '../lib/hidden'
import { Explanation } from './Explanation'
import { ChestBlock, Unsigned } from './ItemRows'
import { KeyInfo, KeyItemModal, type KeyInfoSource } from './KeyItemInfo'
import { ItemsGrid, NEW_MARK } from './ItemsGrid'
import { isNewItem, type ItemsKind } from '../lib/itemsSeen'
import { useItemsSeen } from '../store/useItemsSeen'
import { heldBagAuthor, isGuideKey, subjectOfHeld, subjectOfWorldItem } from '../lib/commentSubjects'
import { useCashu, cashuStateLabel } from './useCashu'
import { useMutes } from '../store/useMutes'
import { hidesThing } from '../lib/muteList'
import { BlockButton, MuteItemButton } from './BlockButton'
import { searchListings } from '../lib/itemListing'
import { BackupTrouble, RelayTrouble } from './RelayTrouble'
import { leaveModals } from './modalStack'
import { BLUEPRINTS_ICON, BLUEPRINTS_LABEL } from './blueprint/BlueprintsModal'
import { BlueprintsGrid } from './blueprint/BlueprintsGrid'
import { ResourcesSection } from './ResourcesSection'
import { useBlueprints } from '../store/useBlueprints'
import { startHeld } from '../store/hotbarPlace'
import { useBagOpen, type ItemsChip } from '../terrain/bagOpen'
import { itemEntry, placeFromBag, useBagRow, useRowGrab } from '../terrain/bagPlace'
import { openBagOn } from '../terrain/openBag'
import { BagPick } from '../terrain/BagPick'
import { lendBagPanel, lendSlotArt } from '../terrain/bagPanels'
import { CyberspaceLinkText } from './CyberspaceLinkText'

/** How a held item came to be held, in a word for the row. */
const SOURCE: Record<HeldItem['source'], string> = { forged: 'forged by you', found: 'found', taken: 'taken', pasted: 'pasted' }

/**
 * Where a held item was obtained (arkinox, 2026-10-30: "a record of where
 * the item was obtained and to View the chest where it was found or the
 * coordinate"): the chest it came out of with VIEW CHEST, or the place it
 * was found with VIEW, its coordinate to copy, and when it was taken. Each
 * VIEW frames the place as every other VIEW does. The record is this
 * identity's own inventory row (lib/provenance.ts).
 */
export function Provenance({ item }: { item: HeldItem }): JSX.Element | null {
  const p = provenanceOf(item)
  if (!p) return null
  // Out into the world: the BAG (and anything over it) closes, so it does not cover the place (modalStack).
  const view = (label: string): void => { leaveModals(); useCyberspace.getState().viewAt(p.at, p.plane, label.toUpperCase(), 0, { item: true }) }
  const where = `${regionLabel(p.height)} · ${p.plane === 0 ? 'dataspace' : 'ideaspace'}`
  return (
    <>
      {p.chest
        ? <><dt>Found in</dt><dd>chest “{p.chest.name}” <button className="chest__act" onClick={() => view(p.chest!.name)} title="Fly to the chest it came out of">VIEW CHEST</button></dd></>
        : <><dt>Found at</dt><dd>{where} <button className="chest__act" onClick={() => view(item.name)} title="Fly to where it was found">VIEW</button></dd></>}
      {p.chest && <><dt>Where</dt><dd>{where}</dd></>}
      {p.coordinate && <Copyable label="Coordinate" value={p.coordinate} title={p.coordinate} />}
      <dt>{item.source === 'forged' ? 'Forged' : 'Taken'}</dt><dd title={formatStamp(p.when)}>{formatAgo(p.when)}</dd>
    </>
  )
}

/** The PUBLISH confirmation (arkinox, 2026-10-13: "appropriate warnings about irreversibility"). */
const LISTING_WARNING = [
  'Publishing lists this item in the ITEM FEED: its name, picture, description and public key go to your relays, and anyone can then seal a chest to it.',
  '',
  'The item itself stays secret. Its private key is not published, and only people who hold the item can open what is sealed to it.',
  '',
  'This cannot be undone. You can ask relays to delete the listing later, but relays and other people may already have kept copies, and chests sealed to this item stay sealed to it. Treat it as permanent.',
].join('\n')

/** DELETE on a row no longer archived: refused, never done. */
const NOT_ARCHIVED = 'Archive it first. Only an archived item can be deleted.'

/**
 * What the DELETE confirmation says is lost, by kind (owner, 2026-11-14):
 * plain words, the money first. A Cashu coin not known to be redeemed is
 * sats; a message with an NFT claim link may be an NFT; a key item is its
 * secret key. Nothing is published or retracted by any of them.
 */
export function deleteWarning(item: Pick<HeldItem, 'type' | 'text'>, coinState?: string): string {
  const back = 'It comes back only if you find it and TAKE it again.'
  if (item.type === 'key') return `Its secret key leaves this device. COPY it first if you want a way back. ${back}`
  if (item.type === 'message' && readCashuToken(item.text ?? null).raw !== null) {
    if (coinState === 'redeemed') return `This coin is already redeemed. ${back}`
    if (coinState === 'unclaimed') return 'This coin is not redeemed. Deleting it loses the sats. Open its CARD and redeem it first.'
    return 'This coin may not be redeemed. If it is not, deleting it loses the sats. Open its CARD and check first.'
  }
  if (item.type === 'message' && hasNftLink(item.text)) return 'This message holds an NFT claim link. If you have not claimed it, deleting it loses the NFT.'
  if (item.type === 'chest') return `This chest and anything still sealed in it leave your ITEMS, coins and their sats included. ${back}`
  return `It leaves your ITEMS on this device. ${back}`
}

/** ARCHIVE, or UNARCHIVE on a row already filed away: the row moves between INVENTORY and ARCHIVED. */
export function ArchiveButton({ item }: { item: Pick<HeldItem, 'id' | 'archived'> }): JSX.Element {
  return item.archived
    ? <button className="chest__act" onClick={() => useInventory.getState().unarchive(item.id)} title="Back to MINE or INVENTORY">UNARCHIVE</button>
    : <button className="chest__act" onClick={() => useInventory.getState().archive(item.id)} title="File it away under ARCHIVED. It still opens what it opens">ARCHIVE</button>
}

/**
 * DELETE, red, and its confirmation, naming the item and saying what is lost
 * (deleteWarning). Nothing goes until DELETE FOREVER in the confirmation;
 * CANCEL, Escape or a tap outside keeps it. Drawn only on an ARCHIVED row
 * (KeyRow, TakenRow), and checked again against the store at each step,
 * so a row unarchived meanwhile is refused, never deleted. The last copy of
 * a key one of your chests or doors is sealed to is refused, naming them
 * (useShards itemStillNeeded).
 */
export function DeleteItem({ item, asking = false, coinState }: { item: Pick<HeldItem, 'id' | 'name'> & Partial<HeldItem>; asking?: boolean; coinState?: string }): JSX.Element {
  const filedAway = (): boolean => !!useInventory.getState().items[item.id]?.archived
  const [confirming, setConfirming] = useState(asking)
  const [busy, setBusy] = useState(false)
  const [refusal, setRefusal] = useState<string | null>(null)
  const ask = (): void => {
    if (!filedAway()) { setRefusal(NOT_ARCHIVED); return }
    const why = item.type && item.event ? itemStillNeeded({ id: item.id, type: item.type, key: item.key, name: item.name, event: item.event, place: item.place ?? null }, useShards.getState().mine, useInventory.getState().items, useCyberspace.getState().identity.pubkey) : null
    setRefusal(why)
    if (!why) setConfirming(true)
  }
  const remove = async (): Promise<void> => {
    if (!filedAway()) { setConfirming(false); setRefusal(NOT_ARCHIVED); return }
    setBusy(true)
    setRefusal(null)
    const gone = await useInventory.getState().remove(item.id)
    setBusy(false)
    // Gone, this row has left the list with it, or it is still drawn (another identity's row of the same id): the confirmation closes either way.
    if (gone) { setConfirming(false); return }
    setConfirming(false)
    setRefusal('Could not delete it from this device. It is still held.')
  }
  return (
    <>
      <button className="chest__act chest__act--danger" onClick={ask} title="Delete it from this device. Asks first">DELETE</button>
      {refusal && <span className="held__refusal" role="status">{refusal}</span>}
      {confirming && (
        <ConfirmModal
          title={`Delete \u201c${item.name}\u201d?`}
          body={deleteWarning({ type: item.type ?? 'key', text: item.text }, coinState)}
          confirmLabel="DELETE FOREVER"
          cancelLabel="CANCEL"
          danger
          busy={busy}
          onConfirm={() => void remove()}
          onCancel={() => setConfirming(false)}
        />
      )}
    </>
  )
}

/** What tapKeepsActions reads of a tapped element. */
interface Tapped { closest: (selector: string) => { classList: { contains: (name: string) => boolean } } | null }

/**
 * Whether a tap leaves row `id`'s ACTIONS open: a tap in the row, or in a
 * confirmation it opened (a modal of its own). A tap anywhere else closes
 * them, the rest of the BAG around the row included.
 */
export function tapKeepsActions(target: Tapped | null, id: string): boolean {
  if (!target) return false
  if (target.closest(`[data-actions-row="${id}"]`)) return true
  const modal = target.closest('.modal')
  return !!modal && !modal.classList.contains('items-modal')
}

/** Which row's ACTIONS are open: one at a time across ITEMS, so opening another closes the last. */
export const useOpenActions = create<{ open: string | null }>(() => ({ open: null }))

/**
 * A row's ACTIONS button and the labelled line of actions it opens under
 * the row. Closed again by its button, by Escape (before the BAG it is in,
 * being opened after it, focus going back to ACTIONS), by a tap outside the
 * row (a click, so a scroll on a phone leaves it open), the rest of the bag
 * included, never by a tap in a
 * confirmation it opened, and when the row leaves the list or stops being
 * drawn (`shown`).
 */
export function useRowActions(id: string, name: string, shown = true): { button: JSX.Element; group: (acts: ReactNode) => JSX.Element | null; close: () => void; open: boolean } {
  const open = useOpenActions((s) => s.open === id) && shown
  const close = useCallback((): void => { if (useOpenActions.getState().open === id) useOpenActions.setState({ open: null }) }, [id])
  const gid = `held-actions-${id}`
  useEscape('modal', open, () => {
    const focused = typeof document === 'undefined' ? null : document.activeElement
    // Looked up before it closes, and by id, never a selector: a game blueprint's row key holds '/' and ':', which no
    // '#' selector takes (it threw here).
    const inside = !!focused && !!document.getElementById(gid)?.contains(focused)
    close()
    if (inside) document.getElementById(`${gid}-toggle`)?.focus()
  })
  useEffect(() => {
    if (!open || typeof document === 'undefined') return
    const tap = (e: MouseEvent): void => {
      if (!tapKeepsActions(e.target instanceof Element ? e.target : null, id)) close()
    }
    document.addEventListener('click', tap, true)
    return () => document.removeEventListener('click', tap, true)
  }, [open, id, close])
  useEffect(() => close, [close])
  return {
    button: <button id={`${gid}-toggle`} className={`chest__act ${open ? 'is-on' : ''}`} onClick={() => useOpenActions.setState({ open: open ? null : id })} aria-expanded={open} aria-controls={open ? gid : undefined} aria-label={`Actions for ${name}`} title={`What you can do with ${name}`}>ACTIONS</button>,
    group: (acts) => (open ? <span className="held__menu" id={gid} role="group" aria-label={`Actions for ${name}`}>{acts}</span> : null),
    close,
    open,
  }
}

/**
 * What a held key item's card (INFO) shows: who hid it, and the thread of the
 * bag it was found in, the one its card there opens (lib/commentSubjects).
 * The very item standing in the world here (yours, or found here) names its
 * card's thread itself. Null for a row with no key.
 */
function useHeldKeyInfo(item: HeldItem): KeyInfoSource | null {
  const me = useCyberspace((s) => s.identity.pubkey)
  const bagAuthor = useShards((s) => heldBagAuthor(item, { discovered: s.discovered, mine: s.mine, me }))
  const standing = useShards((s) => !!s.discovered[item.id] || s.mine.some((d) => d.eventId === item.id))
  return useMemo((): KeyInfoSource | null => {
    if (!item.key) return null
    const world = standing ? useShards.getState().secretByEvent(item.id) : null
    const hider = world?.author ?? bagAuthor
    const guide = !!item.place?.guide || isGuideKey(hider)
    const subject = guide ? null : world ? subjectOfWorldItem(world) : subjectOfHeld(item, bagAuthor)
    return { id: item.id, event: item.event, key: item.key, forger: item.author, verified: item.verified, hider, guide, subject, ...(item.place?.keyHex ? { keyHex: item.place.keyHex } : {}) }
  }, [item, bagAuthor, standing])
}

/** A key item's card opened from its tile in the grid, over the menu; the item is seen once it opens. */
function HeldKeyCard({ item, onClose }: { item: HeldItem; onClose: () => void }): JSX.Element | null {
  const info = useHeldKeyInfo(item)
  useEffect(() => { if (seenIsFor(item.owner)) useItemsSeen.getState().markItem(item) }, [item])
  return info ? <KeyItemModal info={info} onClose={onClose} /> : null
}

/** Whether the seen record shown is `owner`'s and has been read: only then may it be marked, so nothing is marked seen for the wrong identity or over a record not yet read. */
function seenIsFor(owner: string): boolean {
  const s = useItemsSeen.getState()
  return s.ready && !!owner && s.owner === owner
}

/** NEW on a row of a list opened with it unseen (owner, 2026-11-26), as its tile wore it. */
export function NewChip(): JSX.Element {
  return <span className="item__chip items-new__chip" title="Not looked at before you opened this list">{NEW_MARK}</span>
}

/**
 * A row a grid tile was tapped for: scrolled to the middle of the list and
 * lit a moment, so the eye lands on it. The browser only: a test has no layout.
 */
function useFocusedRow(focused: boolean): RefObject<HTMLLIElement> {
  const ref = useRef<HTMLLIElement>(null)
  useEffect(() => {
    if (focused) ref.current?.scrollIntoView?.({ block: 'center' })
  }, [focused])
  return ref
}

/**
 * A held keypair item: its picture or the kind's icon, name, who forged it, where and when, what it opens, and ACTIONS:
 * DETAILS, INFO, COPY, PUBLISH, ARCHIVE, and DELETE once archived. A tap on the row picks it for the BAG's PLACE and
 * EQUIP, or equips it straight into the slot the bag was opened for (terrain/bagPlace.ts useBagRow).
 */
function KeyRow({ item, opens, fresh = false, focused = false }: { item: HeldItem; opens: number; fresh?: boolean; focused?: boolean }): JSX.Element {
  const me = useCyberspace((s) => s.identity.pubkey)
  const can = itemEntry(item, me)
  const bag = useBagRow('items', item.id, item.name, can.entry, can.why, focused)
  // Its picture is its drag handle onto the hotbar, only for what you made (terrain/bagPlace.ts useRowGrab).
  const grab = useRowGrab('items', can.entry, bag.tap)
  const profile = useProfile(item.author || null)
  const who = nameLabel(item.author, me, profile?.name)
  const [open, setOpen] = useState(false)
  const [copied, setCopied] = useState(false)
  const copy = (): void => {
    void navigator.clipboard?.writeText(keyText(item)).then(() => {
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1400)
    })
  }
  const pubkey = item.key?.itemPubkey ?? ''
  // PUBLISH TO ITEM FEED: only on an item you forged, signed as yours.
  const mine = item.author === me && item.verified && !!item.key
  useItemFeed((s) => s.listings)
  const listed = mine && useItemFeed.getState().listedBy(pubkey, me)
  const busy = useItemFeed((s) => s.publishing === pubkey)
  const [confirming, setConfirming] = useState(false)
  const [refusal, setRefusal] = useState<string | null>(null)
  const actions = useRowActions(item.id, item.name)
  const info = useHeldKeyInfo(item)
  const focusRef = useFocusedRow(focused)
  const list = async (): Promise<void> => {
    if (!item.key) return
    setRefusal(null)
    const why = await useItemFeed.getState().publish(item.key)
    setConfirming(false)
    if (why) setRefusal(why)
  }
  return (
    // Laid out as an OTHER LOOT row (HeldRowLine): the picture at the Shard
    // Feed's size, the name on its own line, where and when under it, what
    // it opens and LISTED as chips, ACTIONS under the words on the right, so
    // it never squeezes the name (owner, 2026-11-15).
    <li ref={focusRef} className={`secrets__row held__row held__row--item${focused ? ' held__row--focus' : ''}${bag.picked ? ' is-picked' : ''}`} data-actions-row={item.id} role="button" aria-pressed={bag.picked} tabIndex={0} onClick={bag.onClick} onKeyDown={bag.onKeyDown}>
      <ItemThumb {...heldThumbProps(item)} className={grab.className || undefined} handle={grab.props} />
      <HeldRowLine
        name={item.name}
        source={item.source === 'forged' ? 'forged by you' : `forged by ${who}`}
        how={item.source === 'forged' ? 'hidden' : SOURCE[item.source]}
        at={item.at}
        chips={<>
          {fresh && <NewChip />}
          {opens > 0 && <span className="item__chip secrets__found" title="Discovered chests whose lock is this item">opens {opens} chest{opens === 1 ? '' : 's'}</span>}
          {listed && <span className="item__chip secrets__found" title="Listed in the ITEM FEED: anyone can seal a chest to it">LISTED</span>}
          {item.archived && <span className="item__chip item__chip--dim" title="Filed away under ARCHIVED. It still opens what it opens">ARCHIVED</span>}
          {!item.verified && <Unsigned />}
        </>}
      />
      <span className="held__acts">{actions.button}</span>
      {actions.group(
        <>
          <button className={`chest__act ${open ? 'is-on' : ''}`} onClick={() => setOpen((o) => !o)} aria-expanded={open}>DETAILS</button>
          {info && <KeyInfo info={info} />}
          <button className={`chest__act ${copied ? 'is-on' : ''}`} onClick={copy} title="Copy the item as text, to paste into ITEMS on another device">{copied ? 'COPIED' : 'COPY'}</button>
          {mine && !listed && (
            <button className="chest__act" disabled={busy} onClick={() => setConfirming(true)} title="Publish this item to the ITEM FEED so anyone can seal a chest to it">{busy ? 'LISTING…' : 'PUBLISH'}</button>
          )}
          <ArchiveButton item={item} />
          {item.archived && <DeleteItem item={item} />}
        </>,
      )}
      {refusal && <span className="held__refusal" role="status">{refusal}</span>}
      {confirming && (
        <ConfirmModal
          title={`Publish “${item.name}” to the ITEM FEED?`}
          body={<span className="modal__pre">{LISTING_WARNING}</span>}
          confirmLabel="PUBLISH ITEM"
          cancelLabel="CANCEL"
          danger
          busy={busy}
          onConfirm={() => void list()}
          onCancel={() => setConfirming(false)}
        />
      )}
      {open && (
        <div className="held__details">
          <dl>
            <Copyable label="item" value={safeNpub(pubkey)} title={safeNpub(pubkey)} />
            <Copyable label="hex" value={pubkey} title={pubkey} />
            <dt>Forged by</dt><dd>{who}</dd>
            <Provenance item={item} />
            {item.key?.about && <><dt>About</dt><dd>{item.key.about}</dd></>}
          </dl>
        </div>
      )}
    </li>
  )
}

/**
 * The two buttons of the ITEMS panel and the modals they open (owner,
 * 2026-11-14): their words, and the lucide icon drawn before them ("Dont use
 * emojis, use appropriate lucide icons").
 */
export const KEY_ITEMS_LABEL = 'KEY ITEMS'
export const OTHER_LOOT_LABEL = 'OTHER LOOT'
export const KIND_ICON: Record<'keys' | 'loot', LucideIcon> = { keys: Key, loot: Sparkles }
/** Over the key items you hold: the second half of arkinox's heading (2026-11-09), its first half now the modal's title. */
export const KEY_ITEMS_NOTE = 'MAY UNLOCK DOORS OR CHESTS'
export const NO_KEY_ITEMS = 'No key items yet.'
export const NO_OTHER_LOOT = 'No other loot yet.'
/**
 * KEY ITEMS > FEED, in a line (owner, 2026-11-14: "a list of items that can
 * be used to lock doors and chests that have been publicly published", and
 * "make it clear in the key items feed that the user still needs to find
 * those items").
 */
export const FEED_LINE = 'Published key items. Find one to hold it, or lock a door or chest to one.'

/** A button's words: its label and how many, 0 included ("KEY ITEMS · 3"). */
export function kindLabel(label: string, count: number): string {
  return `${label} · ${count}`
}

/** How many rows show PLACE IT, ready (TakenRow). */
export const usePlaceIt = create<{ ready: number }>(() => ({ ready: 0 }))

/** How long MOVED INTO WORKSHOP stays in a row's place before the row leaves the list (arkinox, 2026-10-11). */
export const MOVED_NOTICE_MS = 5000

/**
 * How long the row stays with PLACE IT once the move has finished (review of #1093: a flat five seconds from the
 * press could end before the copy was even made). During the tour it stays until the tour's step moves on instead.
 */
export const PLACE_IT_MS = 30_000

/**
 * The row leaves the list once its move is done and PLACE IT has had its time: PLACE_IT_MS after the copy was made,
 * or, while the tour is on, when its step moves on. A move that failed leaves after MOVED_NOTICE_MS. Held by the
 * stores, not the row, so it happens even when the menu closes first.
 */
export function clearMovedLater(id: string, made: boolean): void {
  const clear = (): void => useInventory.getState().clearTaken([id])
  const t = useTutorial.getState()
  if (!made || !t.active) { window.setTimeout(clear, made ? PLACE_IT_MS : MOVED_NOTICE_MS); return }
  const step = t.index
  const stop = useTutorial.subscribe((n) => {
    if (n.active && n.index === step) return
    stop()
    clear()
  })
}

/**
 * A taken audio's moderation row: MUTE THIS AUDIO always (its id is its own,
 * or its lineage), BLOCK AUTHOR only when its author is a fact. A chest's
 * unsigned entry names an author it may not be (review of #465): blocking
 * that claim would block someone who never made it. Never on your own.
 */
export function takenAudioModeration(item: Pick<HeldItem, 'id' | 'author' | 'verified' | 'event'>, me: string, close: () => void): ReactNode {
  if (item.author === me) return undefined
  return (
    <>
      <MuteItemButton id={itemLineage(item.event) ?? item.id} label="MUTE THIS AUDIO" onMuted={close} />
      {item.verified && <BlockButton pubkey={item.author} onBlocked={close} />}
    </>
  )
}

/**
 * Something taken out of a chest: a coin, a shard, a message or a chest,
 * with what each can do. A shard MOVES into the workshop: the row turns
 * into MOVED INTO WORKSHOP with PLACE IT, and leaves the list once the move
 * is done and PLACE IT has had its time (clearMovedLater; arkinox, 2026-10-11). No X (owner, 2026-11-14): ARCHIVE is in its
 * ACTIONS, and only an archived row has DELETE, which asks first and says
 * when a coin's sats would be lost.
 */
export function TakenRow({ item, fresh = false, focused = false }: { item: HeldItem; fresh?: boolean; focused?: boolean }): JSX.Element {
  const [open, setOpen] = useState(false)
  const focusRef = useFocusedRow(focused)
  const [details, setDetails] = useState(false)
  const me = useCyberspace((s) => s.identity.pubkey)
  const can = itemEntry(item, me)
  const [moved, setMoved] = useState(false)
  const [refusal, setRefusal] = useState<string | null>(null)
  const { raw, token } = readCashuToken(item.type === 'message' ? item.text : null)
  const cashu = useCashu(raw ? item.text : null)
  const coin = raw !== null
  const label = coin ? (token ? cashuLabel(token) : 'cashu token') : item.name
  // Never open behind MOVED INTO WORKSHOP, so Escape is not spent on it.
  const actions = useRowActions(item.id, label, !moved)
  const bag = useBagRow('items', item.id, label, can.entry, can.why, focused)
  // Its picture is its drag handle onto the hotbar, only for what you made (terrain/bagPlace.ts useRowGrab).
  const grab = useRowGrab('items', can.entry, bag.tap)
  // A chest's contents are listed across the whole row, under its words and ACTIONS, as DISCOVERED NEARBY lists them (ChestBlock contentsIn).
  const [contents, setContents] = useState<HTMLElement | null>(null)
  // The workshop copy's id once the move has it, for PLACE IT.
  const [movedId, setMovedId] = useState<string | null>(null)
  const moveToWorkshop = (): void => {
    if (!item.shard || moved) return
    actions.close()
    // Its carried parts keyed under you, so your copy keeps them when you hide it (R15).
    // A split build's sealed pieces come too, each a shard of yours (useWorkshop takeShard).
    void useWorkshop.getState().takeShard(item.shard, fetchRef).then(
      (r) => { setMovedId(r.id); clearMovedLater(item.id, true) },
      () => clearMovedLater(item.id, false),
    )
    setMoved(true)
  }
  // PLACE IT (owner, 2026-12-03: only MAIN and VIEW, PLACE from the inventory; PROPOSAL-v2.md phase 5): the shard just
  // moved, lined up at the cursor at once as the BAG's PLACE lines a shard up (terrain/bagPlace.ts: the tour's guard,
  // the bag put away so the world is in view, and DONE or CANCEL back to ITEMS).
  const placeMoved = (): void => {
    if (!movedId) return
    setRefusal(placeFromBag('items', () => startHeld({ kind: 'shard', id: movedId, name: item.name })))
  }
  // Counted while this row's PLACE IT is ready (usePlaceIt).
  useEffect(() => {
    if (!movedId) return
    usePlaceIt.setState((p) => ({ ready: p.ready + 1 }))
    return () => usePlaceIt.setState((p) => ({ ready: Math.max(0, p.ready - 1) }))
  }, [movedId])
  if (moved) {
    return (
      <li className="secrets__row held__row held__row--moved" role="status">
        <span className="held__moved">MOVED INTO WORKSHOP</span>
        <button className="chest__act held__place" disabled={!movedId} onClick={placeMoved} title="Place it in the world where you aim">PLACE IT</button>
        {refusal && <span className="held__refusal" role="status">{refusal}</span>}
      </li>
    )
  }
  return (
    // Laid out as a key item row (HeldRowLine), the same picture size for every kind (owner, 2026-11-15).
    <li ref={focusRef} className={`secrets__row held__row held__row--loot${focused ? ' held__row--focus' : ''}${bag.picked ? ' is-picked' : ''}`} data-actions-row={item.id} data-kind={item.type} role="button" aria-pressed={bag.picked} tabIndex={0} onClick={bag.onClick} onKeyDown={bag.onKeyDown}>
      <ItemThumb {...heldThumbProps(item, coin)} className={grab.className || undefined} handle={grab.props} />
      {item.type === 'chest' && item.chest
        ? <ChestBlock id={item.id} chest={item.chest} author={item.author} verified={item.verified} place={item.place} sealer={item.verified ? item.event.pubkey : undefined} contentsIn={contents} />
        : (
          <HeldRowLine
            name={label}
            source={item.from ? `from “${item.from.chestName}”` : SOURCE[item.source]}
            at={item.at}
            chips={<>
              {fresh && <NewChip />}
              {coin && <span className={`item__chip shards__cashu shards__cashu--${cashu.state}`}>{cashuStateLabel(cashu.state)}</span>}
              {item.archived && <span className="item__chip item__chip--dim" title="Filed away under ARCHIVED">ARCHIVED</span>}
              {!item.verified && <Unsigned />}
            </>}
          />
        )}
      <span className="held__acts">{actions.button}</span>
      {actions.group(
        <>
          {item.type === 'shard' && <button className="chest__act held__move" onClick={moveToWorkshop} title="Move this model into your workshop">MOVE TO WORKSHOP</button>}
          {item.type === 'message' && <button className={`chest__act ${open ? 'is-on' : ''}`} onClick={() => setOpen((o) => !o)} aria-expanded={open}>{coin || hasNftLink(item.text) ? 'CARD' : 'READ'}</button>}
          {item.type === 'audio' && item.audio && <button className={`chest__act ${open ? 'is-on' : ''}`} onClick={() => setOpen((o) => !o)} aria-expanded={open} title="Play it or save it">LISTEN</button>}
          {item.place && <button className={`chest__act ${details ? 'is-on' : ''}`} onClick={() => setDetails((d) => !d)} aria-expanded={details}>DETAILS</button>}
          <ArchiveButton item={item} />
          {item.archived && <DeleteItem item={{ ...item, name: label }} coinState={coin ? cashu.state : undefined} />}
        </>,
      )}
      {refusal && <span className="held__refusal" role="status">{refusal}</span>}
      {details && (
        <div className="held__details">
          <dl><Provenance item={item} /></dl>
        </div>
      )}
      {open && item.type === 'audio' && item.audio && (
        <div className="held__details">
          <AudioCard
            id={`held:${item.id}`}
            triggerId={itemLineage(item.event) ?? item.id}
            audio={item.audio}
            who={{ authors: [item.author], ids: [item.id, itemLineage(item.event)] }}
            moderation={takenAudioModeration(item, me, () => setOpen(false))}
          />
        </div>
      )}
      {open && item.type === 'message' && (
        <div className="held__details">
          <MessageText text={item.text ?? ''} tags={item.event?.tags} from={null} words={(t) => <blockquote className="secret__message"><CyberspaceLinkText text={t} /></blockquote>} />
        </div>
      )}
      {item.type === 'chest' && item.chest && <div className="held__contents" ref={setContents} />}
    </li>
  )
}

export type { ItemsKind }

/** How many FEED rows are drawn at first, and how many more each time the end scrolls into view. */
export const FEED_PAGE = 100

/**
 * KEY ITEMS > FEED: the published key items (kind 33340 listings, the ITEM
 * FEED a chest or door lock picks from), read fresh when it opens, newest
 * first, searchable by name. Never your own listings, nothing by someone
 * blocked or muted, and never a key item you hold: one you have found is in
 * MINE (or ARCHIVED) only, matched by its keypair as ITEMS matches keys, so
 * a renamed or re-listed copy is still the one you hold (owner, 2026-11-14).
 * The read is one page of the relays' newest (useItemFeed); the rows are
 * drawn a hundred at a time, more as the end scrolls into view.
 */
function FeedList({ held, scroller }: { held: ReadonlySet<string>; scroller: RefObject<HTMLDivElement | null> }): JSX.Element {
  const listings = useItemFeed((s) => s.listings)
  const loading = useItemFeed((s) => s.loading)
  const trouble = useItemFeed((s) => s.trouble)
  const muted = useMutes((s) => s.muted)
  const me = useCyberspace((s) => s.identity.pubkey)
  const [q, setQ] = useState('')
  const [shownCount, setShownCount] = useState(FEED_PAGE)
  useEffect(() => { void useItemFeed.getState().load() }, [])
  const feed = useMemo(
    () => searchListings(listings, q).filter((l) => l.lister !== me && !held.has(l.itemPubkey) && !hidesThing(muted, { authors: [l.lister], ids: [l.id] }, me)),
    [listings, q, muted, me, held],
  )
  const end = useRef<HTMLLIElement | null>(null)
  useEffect(() => {
    if (!end.current || typeof IntersectionObserver === 'undefined') return
    const seen = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) setShownCount((n) => n + FEED_PAGE)
    }, { root: scroller.current, rootMargin: '200px' })
    seen.observe(end.current)
    return () => seen.disconnect()
  }, [feed.length, shownCount, scroller])
  return (
    <>
      <input className="avatars__input" value={q} onChange={(e) => { setQ(e.target.value); setShownCount(FEED_PAGE) }} placeholder="Search items by name" aria-label="Search the feed" />
      {trouble && !loading && <RelayTrouble trouble={trouble} onRetry={() => void useItemFeed.getState().load()} />}
      {!loading && <BackupTrouble onRetry={() => void useItemFeed.getState().load()} />}
      <ul className="secrets__list held__list">
        {feed.length === 0 && !(trouble && !loading && listings.length === 0) && (
          <li className="secrets__empty">{loading ? 'Reading the item feed…' : q.trim() ? 'No listed item matches.' : 'No one else has listed a key item yet.'}</li>
        )}
        {feed.slice(0, shownCount).map((l) => <KeyListingRow key={l.itemPubkey} listing={l} held={false} />)}
        {feed.length > shownCount && <li ref={end} className="secrets__empty" aria-hidden>…</li>}
      </ul>
    </>
  )
}

/**
 * The BAG's ITEMS, one kind at a time (lib/inventory.ts isKeyItem has the rule): what were the KEY ITEMS and OTHER
 * LOOT windows, now the body of the bag's ITEMS tab (unified BAG plan, PR 5), under its two chips (BagItems). A
 * confirmation, a profile or anything else opened from a row stacks over the bag, and Escape steps back one at a time.
 * Its list scrolls inside the bag, under the chips, the kinds and the views, which stand still.
 *
 * KEY ITEMS has MINE, the key items you hold with their ACTIONS, PASTE under them (an item copied as text is a key
 * item), FEED, the published key items you have not found (owner, 2026-11-14: "Put a mine and feed button filters at
 * the top of the key items modal"), and ARCHIVED once a key item is filed away. OTHER LOOT has INVENTORY, the rest of
 * what you hold, and ARCHIVED likewise. No CLEAR ALL (owner, 2026-11-14).
 *
 * OTHER LOOT has a tab per kind along its top (owner, 2026-12-05: "other loot modal needs a tab for each item type to
 * keep them separate. first tab should be ALL which has everything as is currently"): ALL, then each kind held with how
 * many (lib/lootTabs.ts), over INVENTORY or ARCHIVED, whichever is shown. A kind with none has no tab. The tab chosen
 * stays while it is shown; it opens on ALL. The bag's card keeps its height whatever is shown, so a short tab never
 * pulls anything up the screen. Last, under INVENTORY, MELODY: the melodies saved from playing the Voidsiren (owner,
 * 2026-12-25; hud/melody/SavedMelodyRows.tsx), not items, so listed there alone.
 *
 * A row a menu tile was tapped for (terrain/bagOpen.ts `focus`) is lit, scrolled to and picked, its ACTIONS open.
 */
export function ItemsBody({ kind }: { kind: ItemsKind }): JSX.Element {
  const items = useInventory((s) => s.items)
  const discovered = useShards((s) => s.discovered)
  // Nothing by someone blocked, or muted by its id, is listed (store/useMutes); never what you forged.
  const muted = useMutes((s) => s.muted)
  const me = useCyberspace((s) => s.identity.pubkey)
  const { keys, taken, archived } = useMemo(
    () => splitPanels([], Object.values(items).filter((it) => !hidesThing(muted, { authors: [it.author], ids: [it.id, itemLineage(it.event)] }, me))).loot,
    [items, muted, me],
  )
  const archivedHere = useMemo(() => archived.filter((it) => isKeyItem(it) === (kind === 'keys')), [archived, kind])
  // Every keypair held, archived too, muted or not: a key item you hold is never in FEED.
  const held = useMemo(() => heldKeypairs(items), [items])
  // Which DISCOVERED chests each item opens, from the lock tags of chests seen.
  const chests = useMemo(() => Object.values(discovered).filter((h) => h.type === 'chest' && h.chest).map((h) => ({ id: h.eventId, chest: h.chest! })), [discovered])
  // Whether your forged items are already listed is read from the ITEM FEED,
  // once a session, and only when you hold something you forged.
  const forgedAny = kind === 'keys' && keys.some((k) => k.author === me && k.verified)
  useEffect(() => { if (forgedAny && useItemFeed.getState().readAt === 0) void useItemFeed.getState().load() }, [forgedAny])

  const scroller = useRef<HTMLDivElement | null>(null)
  const [view, setView] = useState<'mine' | 'feed' | 'archived'>('mine')
  const showing = view === 'archived' && archivedHere.length === 0 ? 'mine' : view
  const [paste, setPaste] = useState('')
  const [note, setNote] = useState<string | null>(null)
  const doPaste = (): void => {
    const r = useInventory.getState().paste(paste)
    setNote(r.ok ? (r.already ? `Already in your ITEMS: ${r.item?.name}.` : `Held: ${r.item?.name}.`) : r.reason ?? 'Not an item.')
    if (r.ok) setPaste('')
  }

  // Opening the list is looking at it (owner, 2026-11-26): every row in it is seen. Which were NEW
  // when it opened is kept for as long as it stays open, so each still says NEW here.
  // Marked only once this identity's record has been read (seenIsFor); the NEW rows are taken then too.
  const mineHere = kind === 'keys' ? keys : taken
  const holder = useInventory((s) => s.owner)
  const seenReady = useItemsSeen((s) => s.ready && !!holder && s.owner === holder)
  const fresh = useRef<Set<string> | null>(null)
  if (fresh.current === null && seenReady) {
    const { seen } = useItemsSeen.getState()
    fresh.current = new Set(mineHere.filter((it) => isNewItem(seen, it)).map((it) => it.id))
  }
  useEffect(() => { if (seenReady && seenIsFor(holder)) useItemsSeen.getState().markKind(kind, mineHere) }, [seenReady, holder, kind, mineHere])
  // A tile tapped for one row: that row lit, scrolled to, its ACTIONS open and their button focused; asked once.
  const [focus] = useState(() => useBagOpen.getState().focus ?? null)
  useEffect(() => {
    if (!focus) return
    useBagOpen.setState({ focus: null })
    useOpenActions.setState({ open: focus })
    if (typeof document !== 'undefined') document.getElementById?.(`held-actions-${focus}-toggle`)?.focus?.()
  }, [focus])
  const isFresh = (id: string): boolean => fresh.current?.has(id) ?? false

  const listed = showing === 'archived' ? archivedHere : mineHere
  // OTHER LOOT's kinds: the tab chosen, or ALL once it has nothing left in it (its last row archived, or ARCHIVED shown).
  const [kindTab, setKindTab] = useState<LootTab>('all')
  const melodies = useSavedMelodies((s) => (kind === 'loot' && showing === 'mine' ? s.melodies.length : 0))
  const kindTabs = useMemo(() => (kind === 'loot' ? lootTabs(listed, melodies) : []), [kind, listed, melodies])
  const kindShown: LootTab = kindTabs.some((t) => t.id === kindTab) ? kindTab : 'all'
  // A fallback is remembered: SEEDS emptied then refilled (ARCHIVED shown) does not light again by itself.
  if (kindShown !== kindTab) setKindTab(kindShown)
  const rows = kind === 'loot' ? inLootTab(listed, kindShown) : listed
  // A kind or a view that hides the row picked lets go of it: EQUIP and PLACE never act on a row not on screen.
  const chooseKind = (id: LootTab): void => {
    setKindTab(id)
    useBagOpen.setState({ pick: null })
    if (scroller.current) scroller.current.scrollTop = 0
  }
  const row = (it: HeldItem): JSX.Element => (isKeyItem(it)
    ? <KeyRow key={it.id} item={it} opens={it.key ? chestsOpenedBy(it.key, chests).length : 0} fresh={isFresh(it.id)} focused={it.id === focus} />
    : <TakenRow key={it.id} item={it} fresh={isFresh(it.id)} focused={it.id === focus} />)
  // MINE, FEED and ARCHIVED (KEY ITEMS), or INVENTORY and ARCHIVED (OTHER LOOT, once something is archived): buttons
  // acting as tabs in SHARDS' MINE and FEED look, as every row under the bag's tabs is (hud/ui/ChipTabs.tsx; owner,
  // 2026-12-10: "the only tabs will be top level; the rest will be buttons acting as tabs").
  const views = useMemo((): Array<ChipTab<typeof view>> => {
    const out: Array<ChipTab<typeof view>> = [kind === 'keys' ? { id: 'mine', label: 'MINE', count: keys.length } : { id: 'mine', label: 'INVENTORY', count: taken.length }]
    if (kind === 'keys') out.push({ id: 'feed', label: 'FEED' })
    if (archivedHere.length > 0) out.push({ id: 'archived', label: 'ARCHIVED', count: archivedHere.length })
    return out
  }, [kind, keys.length, taken.length, archivedHere.length])
  const chooseView = (id: typeof view): void => {
    setView(id)
    useBagOpen.setState({ pick: null })
    if (scroller.current) scroller.current.scrollTop = 0
  }
  // The list both rows of tabs show: named by the row nearest it.
  const panelId = kind === 'loot' ? 'loot-kinds-panel' : 'items-views-panel'
  const labelledBy = kind === 'loot' ? `loot-kinds-tab-${kindShown}` : `items-views-tab-${showing}`
  return (
    <div className={`bagitems__kind items-modal items-modal--${kind}`} aria-label={kind === 'keys' ? 'Key items' : 'Other loot'}>
      {kind === 'loot' && <ChipTabs tabs={kindTabs} value={kindShown} onChange={chooseKind} label="Kinds of loot" idBase="loot-kinds" className="items-modal__kinds" />}
      {(kind === 'keys' || archivedHere.length > 0) && (
        <ChipTabs tabs={views} value={showing} onChange={chooseView} label={kind === 'keys' ? 'Key items to show' : 'Loot to show'} idBase="items-views" panelId={panelId} className="items-modal__views" />
      )}
      {/* EQUIP and PLACE for the row picked, right over the rows, while it is among them; FEED's rows are only
          listings, so there only the line's place is kept, and the list stands where MINE's does. */}
      <BagPick tab="items" feed={showing === 'feed'} shown={(id) => rows.some((r) => r.id === id)} />
      <div className="items-modal__scroll" ref={scroller} id={panelId} role="tabpanel" aria-labelledby={labelledBy}>
        {showing === 'feed' ? (
          <>
            <p className="items-modal__note">{FEED_LINE}</p>
            <FeedList held={held} scroller={scroller} />
          </>
        ) : (
          <>
            {showing === 'mine' && kind === 'keys' && keys.length > 0 && <p className="items-modal__lead">{KEY_ITEMS_NOTE}</p>}
            <ul className="secrets__list held__list">
              {kind === 'loot' && kindShown === 'melody' ? <SavedMelodyRows /> : (
                <>
                  {rows.length === 0 && <li className="secrets__empty">{kind === 'keys' ? NO_KEY_ITEMS : NO_OTHER_LOOT}</li>}
                  {rows.map(row)}
                </>
              )}
            </ul>
          </>
        )}
      </div>
      {kind === 'keys' && showing === 'mine' && (
        <>
          {/* An item from another device, as COPY wrote it. The prefix is the wire format and keeps its name. */}
          <form className="loot__paste" onSubmit={(e) => { e.preventDefault(); doPaste() }}>
            <input className="avatars__input" value={paste} onChange={(e) => { setPaste(e.target.value); setNote(null) }} placeholder="cyberspace-key:…" spellCheck={false} autoComplete="off" aria-label="An item as text" />
            <button className="avatars__go" type="submit" disabled={!paste.trim()} title="Hold an item copied from ITEMS on another device">PASTE</button>
          </form>
          {note && <p className="notice" role="status">{note}</p>}
        </>
      )}
    </div>
  )
}

/** How many rows each chip of the BAG's ITEMS holds (archived not counted, as the menu's buttons count them). */
function useItemCounts(): { keys: HeldItem[]; taken: HeldItem[] } {
  const items = useInventory((s) => s.items)
  const muted = useMutes((s) => s.muted)
  const me = useCyberspace((s) => s.identity.pubkey)
  return useMemo(
    () => splitPanels([], Object.values(items).filter((it) => !hidesThing(muted, { authors: [it.author], ids: [it.id, itemLineage(it.event)] }, me))).loot,
    [items, muted, me],
  )
}

/** ITEMS' two chips: KEY ITEMS first, then OTHER LOOT (owner, 2026-12-05 evening: "key items should be first, then OTHER LOOT"). */
const ITEMS_CHIPS: ReadonlyArray<{ id: ItemsChip; label: string }> = [{ id: 'keys', label: KEY_ITEMS_LABEL }, { id: 'loot', label: OTHER_LOOT_LABEL }]

/**
 * The BAG's ITEMS tab (unified BAG plan, PR 5): two chips, KEY ITEMS and OTHER LOOT with how many each holds, in the
 * chamfered look of SHARDS' MINE and FEED, right under the bag's tabs (owner, 2026-12-05 evening: "other loot and key
 * items tabs should be directly at the top below the main tabs"), over that kind's list (ItemsBody). The chip chosen stays while the bag is
 * open and comes back with it after a placement (terrain/bagOpen.ts). Lent to the bag (terrain/bagPanels.ts).
 */
export function BagItems(): JSX.Element {
  const chip = useBagOpen((s) => s.itemsChip)
  const { keys, taken } = useItemCounts()
  const storage = useInventory((s) => s.storage)
  return (
    <div className="bagitems">
      <div className="bagshards__bar bagitems__chiprow">
        <ChipTabs
          tabs={ITEMS_CHIPS.map((c) => ({ id: c.id, label: kindLabel(c.label, c.id === 'keys' ? keys.length : taken.length), icon: KIND_ICON[c.id] }))}
          value={chip}
          onChange={(id) => { if (id !== useBagOpen.getState().itemsChip) useBagOpen.setState({ itemsChip: id, pick: null }) }}
          label="Kinds of items"
          className="bagitems__chips"
          tabClass="bagitems__chip"
          dataName="chip"
        />
        {/* Beside the chips, never one of them: what is held lasts this session only (IndexedDB could not be opened). */}
        {storage === 'memory' && <span className="tag bagitems__session" title="IndexedDB could not be opened; what you hold lasts this session only">THIS SESSION</span>}
      </div>
      <ItemsBody key={chip} kind={chip} />
    </div>
  )
}

lendBagPanel('items', BagItems)

/**
 * An item's picture in a hotbar slot: the very picture its row of ITEMS shows (heldThumbProps; owner, 2026-12-05: a
 * key item's artwork, a sound's waveform), drawn by the row's own renderer and its caches (a model fetched and measured
 * once per address, a shard's picture drawn once per shape), nothing drawn every frame. Lent to the hotbar
 * (terrain/bagPanels.ts lendSlotArt), so it never loads ITEMS itself. The fallback when the item is gone.
 */
function ItemSlotArt({ id, size, fallback }: { id: string; size: number; fallback: JSX.Element }): JSX.Element {
  const item = useInventory((s) => s.items[id])
  if (!item) return fallback
  // A message holding a coin shows the coin, as its row does (TakenRow).
  const coin = readCashuToken(item.type === 'message' ? item.text : null).raw !== null
  // Any other message: the world's sealed letter, the small one (the letter alone), as #1156 drew it in a slot.
  if (item.type === 'message' && !coin) return <MessageFace size={size} small className="terrain-slot__thumb" />
  return <ItemThumb {...heldThumbProps(item, coin)} size={size} className="slotart__frame" />
}

lendSlotArt('item', ItemSlotArt)

/**
 * ITEMS in the menu: buttons over previews (owner, 2026-11-14: "I want to have everything replaced with two buttons
 * ... My list of these items is getting too long"), each with how many it holds, 0 included. Each opens the BAG on its
 * tab (unified BAG plan, PR 5: the lists live only in the bag): OTHER LOOT and KEY ITEMS on ITEMS with that chip,
 * BLUEPRINTS on BLUEPRINTS. Side by side, a third of the width each, as CREATE's row of buttons is and with its
 * classes, a lucide icon before the words (owner, 2026-11-14: "Dont use emojis"). Archived rows are not counted.
 * THIS SESSION stays in the head when storage could not be opened, since then nothing held outlasts the page.
 */
function KindButton({ kind, label }: { kind: ItemsKind | 'blueprints'; label: string }): JSX.Element {
  const Icon = kind === 'blueprints' ? BLUEPRINTS_ICON : KIND_ICON[kind]
  const [name, count] = label.split(' · ')
  const open = (): void => {
    if (kind === 'blueprints') openBagOn('blueprints')
    else openBagOn('items', { chip: kind })
  }
  return (
    <button className={`avatars__go shards__compose-open items-kinds__go items-kinds__go--${kind}`} onClick={open} title={`Open ${name} in your bag`}>
      <Icon className="shards__build-icon" size={13} strokeWidth={2.5} aria-hidden />
      {/* The name over its count, always two lines, so three buttons side by side never cut the count off. */}
      <span className="items-kinds__label"><span className="items-kinds__name">{name}</span>{count !== undefined && <span className="items-kinds__count"><span className="items-kinds__dot"> · </span>{count}</span>}</span>
    </button>
  )
}

export function InventoryPanel(): JSX.Element {
  const items = useInventory((s) => s.items)
  const storage = useInventory((s) => s.storage)
  const muted = useMutes((s) => s.muted)
  const self = useCyberspace((s) => s.identity.pubkey)
  const blueprints = useBlueprints((s) => s.cards.reduce((n, c) => n + (c.archived ? 0 : 1), 0))
  // A key item's tile opens its card (KeyItemModal) over the menu; a loot tile, its row in the BAG's OTHER LOOT, picked.
  const [card, setCard] = useState<HeldItem | null>(null)
  const openTile = useCallback((it: HeldItem): void => {
    if (isKeyItem(it) && it.key) setCard(it)
    else openBagOn('items', { chip: isKeyItem(it) ? 'keys' : 'loot', focus: it.id })
  }, [])
  const { keys, taken } = useMemo(
    () => splitPanels([], Object.values(items).filter((it) => !hidesThing(muted, { authors: [it.author], ids: [it.id, itemLineage(it.event)] }, self))).loot,
    [items, muted, self],
  )
  return (
    <section className="panel panel--loot">
      <header className="panel__head">
        {/* ITEMS (arkinox, 2026-10-10): what you hold. The CSS classes still say loot. */}
        <h2>Items</h2>
        {storage === 'memory' && <span className="loot__tags"><span className="tag" title="IndexedDB could not be opened; what you hold lasts this session only">THIS SESSION</span></span>}
      </header>
      {/* OTHER LOOT on the left, KEY ITEMS in the middle, BLUEPRINTS on the right, each button over its own grid (owner, 2026-11-26: "left side is loot"). */}
      <div className="shards__modes items-kinds">
        <KindButton kind="loot" label={kindLabel(OTHER_LOOT_LABEL, taken.length)} />
        <KindButton kind="keys" label={kindLabel(KEY_ITEMS_LABEL, keys.length)} />
        <KindButton kind="blueprints" label={kindLabel(BLUEPRINTS_LABEL, blueprints)} />
      </div>
      <div className="items-grids">
        <ItemsGrid kind="loot" items={taken} empty={NO_OTHER_LOOT} onOpen={openTile} onMore={() => openBagOn('items', { chip: 'loot' })} />
        <ItemsGrid kind="keys" items={keys} empty={NO_KEY_ITEMS} onOpen={openTile} onMore={() => openBagOn('items', { chip: 'keys' })} />
        <BlueprintsGrid />
      </div>
      {/* MINING: what you carry, a preview here whose tap opens the BAG's MINING (owner, 2026-11-30: "People are confused that there's two different inventories"). */}
      <ResourcesSection />
      {card && <HeldKeyCard item={card} onClose={() => setCard(null)} />}
      <Explanation>Everything here lives in your BAG: tap a button or a tile to open it there, where you can PLACE it in the world or EQUIP it on your hotbar. Key items open doors and chests. Other loot is everything you've taken from chests. Blueprints: build one and smash it for its prize. Mining holds your blocks and tools.</Explanation>
    </section>
  )
}
