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
 * of something you made at the build cursor, with every setting it has: an
 * item (the same key), a message or a sound, never what was found or taken
 * from someone else (arkinox, 2026-11-06; useShards placeCopyOf). ARCHIVE
 * files a row away under ARCHIVED, the second view in the KEY ITEMS or
 * OTHER LOOT modal, beside MINE or INVENTORY, and UNARCHIVE brings it back (arkinox,
 * 2026-11-06). An archived key still opens and seals what it did; DELETE of
 * the last copy of a key your chests or doors are sealed to is refused, and
 * offers ARCHIVE instead.
 *
 * Each row shows one ACTIONS button, and its actions open in a line under
 * the row (arkinox, 2026-11-12: "make a single 'Actions' button per item that
 * reveals all these actions. Right now this is too much clutter"). One row's
 * actions are open at a time; Escape or a tap outside the row closes them.
 * LISTED is said on the row's line, not as a button: it is not an action.
 *
 * The panel itself is two buttons side by side, KEY ITEMS and OTHER LOOT,
 * each with its lucide icon and opening a modal of that kind alone (owner,
 * 2026-11-14: "My list of these items is getting too long and I think we
 * need to consolidate it just like we did with the other menu panels"). The
 * rows, their ACTIONS, ARCHIVED and PASTE are in those modals (ItemsModal),
 * and KEY ITEMS also has FEED, the published key items not yet found. A
 * third button, BLUEPRINTS, opens the blueprints held and the prizes built
 * (blueprint/BlueprintsModal.tsx; design page craft-design/block-uses 4). There
 * is no X on a row and no CLEAR ALL (owner, 2026-11-14: "I'm afraid to press
 * Clear All ... get rid of it").
 */

import { nameLabel } from '../lib/nameLabel'
import { fetchRef } from '../lib/parts'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react'
import { create } from 'zustand'
import { ConfirmModal } from './ConfirmModal'
import { useEscape } from '../hooks/useEscape'
import { useItemFeed } from '../store/useItemFeed'
import { Key, Sparkles, type LucideIcon } from 'lucide-react'
import { useProfile } from '../hooks/useProfile'
import { cashuLabel, readCashuToken } from '../lib/cashu'
import { hasNftLink } from '../lib/nftLink'
import { ItemThumb } from './ItemThumb'
import { Copyable, HeldRowLine } from './HeldRowLine'
import { KeyListingRow } from './KeyListingRow'
import { ModalClose } from './ui/ModalClose'
import { TabStrip } from './ui/TabStrip'
import { inLootTab, lootTabs, type LootTab } from '../lib/lootTabs'
import { chestsOpenedBy, heldKeypairs, isKeyItem, keyText, splitPanels, type HeldItem } from '../lib/inventory'
import { regionLabel } from '../lib/loot'
import { provenanceOf } from '../lib/provenance'
import { safeNpub } from '../lib/npub'
import { formatAgo, formatStamp } from '../lib/time'
import { useCyberspace } from '../store/useCyberspace'
import { useTutorial } from '../store/useTutorial'
import { useInventory } from '../store/useInventory'
import { itemStillNeeded, placeCopyOf, useShards } from '../store/useShards'
import { useWorkshop } from '../store/useWorkshop'
import { MessageText } from './CashuCard'
import { AudioCard } from './AudioCard'
import { itemLineage } from '../lib/hidden'
import { SlotStrip, ToSlotButton } from '../terrain/SlotStrip'
import type { HeldEntry } from '../lib/terrain/hotbarSlots'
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
import { Stacked, leaveModals, useModalStack } from './modalStack'
import { setMenuOpen } from '../hooks/useMenuOpen'
import { BLUEPRINTS_ICON, BLUEPRINTS_LABEL, BlueprintsModal, useBlueprintsModal } from './blueprint/BlueprintsModal'
import { BlueprintsGrid } from './blueprint/BlueprintsGrid'
import { ResourcesSection } from './ResourcesSection'
import { useBlueprints } from '../store/useBlueprints'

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
  // Out into the world: the ITEMS modal (and anything under it) closes, so it does not cover the place (modalStack).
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

/**
 * PLACE on a row of your own make (useShards placeCopyOf): a new instance at
 * the build cursor, BUILD mode coming up on it. Nothing for anything else.
 */
function PlaceButton({ item, onRefused }: { item: HeldItem; onRefused: (why: string | null) => void }): JSX.Element | null {
  const me = useCyberspace((s) => s.identity.pubkey)
  if (typeof placeCopyOf(item, me) === 'string') return null
  const place = (): void => {
    const why = useShards.getState().placeFromItems(item.id)
    onRefused(why)
    // Lined up at the build cursor: the modal goes, so the scene it is placed in is in view.
    if (!why) leaveModals()
  }
  return <button className="chest__act" onClick={place} title="Place a new instance of it at the build cursor, with every setting it has">PLACE</button>
}

/**
 * What TO SLOT puts on the hotbar from a row of your own make (the same rule
 * as PLACE: placeCopyOf), or null; PLACE HERE from that slot in VIEW opens the
 * deploy cards at the view's cursor (store/hotbarPlace.ts).
 */
function useSlotEntry(item: HeldItem): HeldEntry | null {
  const me = useCyberspace((s) => s.identity.pubkey)
  if (item.archived || typeof placeCopyOf(item, me) === 'string') return null
  return { kind: 'item', id: item.id, name: item.name }
}

/** TO SLOT n, an action in the row's line (the strip of slots goes under the line, a group of its own: ItemSlots). */
function ToSlotItem({ item }: { item: HeldItem }): JSX.Element | null {
  const entry = useSlotEntry(item)
  return entry ? <ToSlotButton entry={entry} act /> : null
}

/** The nine slots under the row's actions, its own labelled group, so a slot is never read as one of the row's actions. */
function ItemSlots({ item }: { item: HeldItem }): JSX.Element | null {
  const entry = useSlotEntry(item)
  return entry ? <div className="held__slots"><SlotStrip entry={entry} /></div> : null
}

/** What tapKeepsActions reads of a tapped element. */
interface Tapped { closest: (selector: string) => { classList: { contains: (name: string) => boolean } } | null }

/**
 * Whether a tap leaves row `id`'s ACTIONS open: a tap in the row, or in a
 * confirmation it opened (a modal of its own). A tap anywhere else closes
 * them, the rest of the KEY ITEMS or OTHER LOOT modal around the row included.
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
 * the row. Closed again by its button, by Escape (before the KEY ITEMS or
 * OTHER LOOT modal it is in, being opened after it, focus going back to
 * ACTIONS), by a tap outside the row (a click, so a scroll on a phone leaves
 * it open), the rest of that modal included, never by a tap in a
 * confirmation it opened, and when the row leaves the list or stops being
 * drawn (`shown`).
 */
export function useRowActions(id: string, name: string, shown = true): { button: JSX.Element; group: (acts: ReactNode) => JSX.Element | null; close: () => void; open: boolean } {
  const open = useOpenActions((s) => s.open === id) && shown
  const close = useCallback((): void => { if (useOpenActions.getState().open === id) useOpenActions.setState({ open: null }) }, [id])
  const gid = `held-actions-${id}`
  useEscape('modal', open, () => {
    const focused = typeof document === 'undefined' ? null : document.activeElement
    close()
    if (focused?.closest?.(`#${gid}`)) document.getElementById(`${gid}-toggle`)?.focus()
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
    return { id: item.id, event: item.event, key: item.key, forger: item.author, verified: item.verified, hider, guide, subject }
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

/** A held keypair item: its picture or the kind's icon, name, who forged it, where and when, what it opens, and ACTIONS: DETAILS, INFO, COPY, PLACE, PUBLISH, ARCHIVE, and DELETE once archived. */
function KeyRow({ item, opens, fresh = false, focused = false }: { item: HeldItem; opens: number; fresh?: boolean; focused?: boolean }): JSX.Element {
  const me = useCyberspace((s) => s.identity.pubkey)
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
    <li ref={focusRef} className={`secrets__row held__row held__row--item${focused ? ' held__row--focus' : ''}`} data-actions-row={item.id}>
      <ItemThumb type="key" image={item.key?.image} model={item.key?.model} />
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
          <PlaceButton item={item} onRefused={setRefusal} />
          <ToSlotItem item={item} />
          {mine && !listed && (
            <button className="chest__act" disabled={busy} onClick={() => setConfirming(true)} title="Publish this item to the ITEM FEED so anyone can seal a chest to it">{busy ? 'LISTING…' : 'PUBLISH'}</button>
          )}
          <ArchiveButton item={item} />
          {item.archived && <DeleteItem item={item} />}
        </>,
      )}
      {actions.open && <ItemSlots item={item} />}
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

/** How many rows show PLACE IT, ready (TakenRow): the tour's build step points at it (tutorial/buildRoute.ts). */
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
  const [moved, setMoved] = useState(false)
  const [refusal, setRefusal] = useState<string | null>(null)
  const { raw, token } = readCashuToken(item.type === 'message' ? item.text : null)
  const cashu = useCashu(raw ? item.text : null)
  const coin = raw !== null
  const label = coin ? (token ? cashuLabel(token) : 'cashu token') : item.name
  // Never open behind MOVED INTO WORKSHOP, so Escape is not spent on it.
  const actions = useRowActions(item.id, label, !moved)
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
  // moved, lined up at the cursor at once, as the workshop's DEPLOY lines one up; the menu shuts so the world is in view.
  const placeMoved = (): void => {
    if (!movedId) return
    useShards.getState().startDeployShard(movedId)
    leaveModals()
    setMenuOpen(false)
  }
  // Counted while this row's PLACE IT is ready, for the tour (usePlaceIt).
  useEffect(() => {
    if (!movedId) return
    usePlaceIt.setState((p) => ({ ready: p.ready + 1 }))
    return () => usePlaceIt.setState((p) => ({ ready: Math.max(0, p.ready - 1) }))
  }, [movedId])
  if (moved) {
    return (
      <li className="secrets__row held__row held__row--moved" role="status">
        <span className="held__moved">MOVED INTO WORKSHOP</span>
        <button className="chest__act held__place" disabled={!movedId} onClick={placeMoved} title="Place it in the world at the cursor">PLACE IT</button>
      </li>
    )
  }
  return (
    // Laid out as a key item row (HeldRowLine), the same picture size for every kind (owner, 2026-11-15).
    <li ref={focusRef} className={`secrets__row held__row held__row--loot${focused ? ' held__row--focus' : ''}`} data-actions-row={item.id} data-kind={item.type}>
      <ItemThumb type={item.type} coin={coin} shard={item.type === 'shard' ? item.shard : undefined} audio={item.type === 'audio' ? item.audio : undefined} />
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
          <PlaceButton item={item} onRefused={setRefusal} />
          <ToSlotItem item={item} />
          <ArchiveButton item={item} />
          {item.archived && <DeleteItem item={{ ...item, name: label }} coinState={coin ? cashu.state : undefined} />}
        </>,
      )}
      {actions.open && <ItemSlots item={item} />}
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
          <MessageText text={item.text ?? ''} tags={item.event?.tags} words={(t) => <blockquote className="secret__message">{t}</blockquote>} />
        </div>
      )}
      {item.type === 'chest' && item.chest && <div className="held__contents" ref={setContents} />}
    </li>
  )
}

/**
 * Which ITEMS modal is open: KEY ITEMS, OTHER LOOT, or neither. A store, so
 * the tutorial or a test can open one. `focus` is the row a grid tile was
 * tapped for, scrolled to with its ACTIONS open.
 */
export type { ItemsKind }
export const useItemsModal = create<{ open: ItemsKind | null; focus?: string | null }>(() => ({ open: null, focus: null }))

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
 * The modal a button of the panel opens, listing that kind alone
 * (lib/inventory.ts isKeyItem has the rule). Stacked (modalStack): over the
 * menu, which is there again when it closes by ✕, a tap outside or Escape;
 * a confirmation, a profile or anything else opened from a row stacks over
 * it, and Escape steps back one at a time. Its list scrolls inside it.
 *
 * KEY ITEMS has MINE, the key items you hold with their ACTIONS, PASTE
 * under them (an item copied as text is a key item), FEED, the published
 * key items you have not found (owner, 2026-11-14: "Put a mine and feed
 * button filters at the top of the key items modal"), and ARCHIVED once a
 * key item is filed away. OTHER LOOT has INVENTORY, the rest of what you
 * hold, and ARCHIVED likewise. No CLEAR ALL (owner, 2026-11-14).
 *
 * OTHER LOOT has a tab per kind along its top (owner, 2026-12-05: "other
 * loot modal needs a tab for each item type to keep them separate. first
 * tab should be ALL which has everything as is currently"): ALL, then each
 * kind held with how many (lib/lootTabs.ts), over INVENTORY or ARCHIVED,
 * whichever is shown. A kind with none has no tab. The tab chosen stays
 * while the modal is open; it opens on ALL. Switching between kinds holds
 * the card's height, so a short tab does not pull the ✕ and the tabs down
 * the screen; ALL, INVENTORY and ARCHIVED size the card as they always did.
 */
function ItemsModal({ kind }: { kind: ItemsKind }): JSX.Element {
  const items = useInventory((s) => s.items)
  const discovered = useShards((s) => s.discovered)
  // Nothing by someone blocked, or muted by its id, is listed (store/useMutes); never what you forged.
  const muted = useMutes((s) => s.muted)
  const me = useCyberspace((s) => s.identity.pubkey)
  const close = useCallback((): void => useItemsModal.setState({ open: null, focus: null }), [])
  useModalStack(true, close)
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
  // A tile tapped for one row: that row lit, scrolled to, its ACTIONS open and their button focused.
  const [focus] = useState(() => useItemsModal.getState().focus ?? null)
  useEffect(() => {
    if (!focus) return
    useOpenActions.setState({ open: focus })
    if (typeof document !== 'undefined') document.getElementById?.(`held-actions-${focus}-toggle`)?.focus?.()
  }, [focus])
  const isFresh = (id: string): boolean => fresh.current?.has(id) ?? false

  const listed = showing === 'archived' ? archivedHere : mineHere
  // OTHER LOOT's kinds: the tab chosen, or ALL once it has nothing left in it (its last row archived, or ARCHIVED shown).
  const [kindTab, setKindTab] = useState<LootTab>('all')
  const kindTabs = useMemo(() => (kind === 'loot' ? lootTabs(listed) : []), [kind, listed])
  const kindShown: LootTab = kindTabs.some((t) => t.id === kindTab) ? kindTab : 'all'
  // A fallback is remembered: SEEDS emptied then refilled (ARCHIVED shown) does not light again by itself.
  if (kindShown !== kindTab) setKindTab(kindShown)
  const rows = kind === 'loot' ? inLootTab(listed, kindShown) : listed
  const card = useRef<HTMLDivElement | null>(null)
  const lock = useSwitchLock(card)
  const chooseKind = (id: LootTab): void => {
    if (id !== kindShown) lock.hold()
    setKindTab(id)
    if (scroller.current) scroller.current.scrollTop = 0
  }
  // Only a switch between kinds holds the card's height: back on ALL, or INVENTORY and ARCHIVED, it is as it always was.
  useLayoutEffect(() => { if (kindShown === 'all') lock.release() }, [kindShown, lock])
  const chooseView = (id: typeof view): void => {
    lock.release()
    setView(id)
  }
  const row = (it: HeldItem): JSX.Element => (isKeyItem(it)
    ? <KeyRow key={it.id} item={it} opens={it.key ? chestsOpenedBy(it.key, chests).length : 0} fresh={isFresh(it.id)} focused={it.id === focus} />
    : <TakenRow key={it.id} item={it} fresh={isFresh(it.id)} focused={it.id === focus} />)
  const tab = (id: typeof view, label: string): JSX.Element => (
    <button className={`tag tag--tap ${showing === id ? 'is-on' : ''}`} role="tab" aria-selected={showing === id} onClick={() => chooseView(id)}>{label}</button>
  )
  const title = kind === 'keys' ? KEY_ITEMS_LABEL : OTHER_LOOT_LABEL
  const Icon = KIND_ICON[kind]
  return (
    <Stacked>
      <div className={`modal items-modal items-modal--${kind}`} role="dialog" aria-modal="true" aria-label={kind === 'keys' ? 'Key items' : 'Other loot'} onPointerDown={close}>
        <div className="modal__card secrets__box items-modal__card" ref={card} onPointerDown={(e) => e.stopPropagation()}>
          <header className="panel__head secrets__head">
            <h2 className="items-modal__title"><Icon className="items-modal__icon" size={14} strokeWidth={2.5} aria-hidden />{title}</h2>
            <ModalClose onClose={close} />
          </header>
          {kind === 'loot' && <TabStrip tabs={kindTabs} value={kindShown} onChange={chooseKind} label="Kinds of loot" idBase="loot-kinds" className="items-modal__kinds" />}
          {(kind === 'keys' || archivedHere.length > 0) && (
            <div className="held__views">
              <span className="held__tabs" role="tablist">
                {tab('mine', kind === 'keys' ? `MINE ${keys.length}` : `INVENTORY ${taken.length}`)}
                {kind === 'keys' && tab('feed', 'FEED')}
                {archivedHere.length > 0 && tab('archived', `ARCHIVED ${archivedHere.length}`)}
              </span>
            </div>
          )}
          <div className="items-modal__scroll" ref={scroller} {...(kind === 'loot' ? { id: 'loot-kinds-panel', role: 'tabpanel', 'aria-labelledby': `loot-kinds-tab-${kindShown}` } : {})}>
            {showing === 'feed' ? (
              <>
                <p className="items-modal__note">{FEED_LINE}</p>
                <FeedList held={held} scroller={scroller} />
              </>
            ) : (
              <>
                {showing === 'mine' && kind === 'keys' && keys.length > 0 && <span className="legend__label">{KEY_ITEMS_NOTE}</span>}
                <ul className="secrets__list held__list">
                  {rows.length === 0 && <li className="secrets__empty">{kind === 'keys' ? NO_KEY_ITEMS : NO_OTHER_LOOT}</li>}
                  {rows.map(row)}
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
      </div>
    </Stacked>
  )
}

/**
 * The card's height held while OTHER LOOT switches between kinds: `hold`, as
 * a kind tab is chosen, makes the tallest the card has been since its least
 * height, so a tab with fewer rows leaves the title, ✕ and tabs where they
 * were; `release` lets it be its own height again (back on ALL, or INVENTORY
 * and ARCHIVED chosen). Never taller than the modal's room (100%).
 */
function useSwitchLock(ref: RefObject<HTMLElement | null>): { hold: () => void; release: () => void } {
  const tallest = useRef(0)
  return useMemo(() => ({
    hold: (): void => {
      const el = ref.current
      if (!el || typeof el.getBoundingClientRect !== 'function') return
      tallest.current = Math.max(tallest.current, el.getBoundingClientRect().height)
      el.style.minHeight = `min(${Math.ceil(tallest.current)}px, 100%)`
    },
    release: (): void => {
      if (tallest.current === 0) return
      tallest.current = 0
      if (ref.current?.style) ref.current.style.minHeight = ''
    },
  }), [ref])
}

/**
 * ITEMS in the menu: buttons and nothing else (owner, 2026-11-14: "I
 * want to have everything replaced with two buttons ... My list of these
 * items is getting too long"), each with how many it holds, 0 included, each
 * opening its modal (ItemsModal). Side by side, half the width each, as
 * CREATE's row of buttons is and with its classes, a lucide icon before the
 * words (owner, 2026-11-14: "buttons should be 50/50 width, same relative
 * size as CREATE menu buttons. Dont use emojis"). Archived rows are not counted, as the old chip did
 * not count them. THIS SESSION stays in the head when storage could not be
 * opened, since then nothing held outlasts the page.
 */
function KindButton({ kind, label }: { kind: ItemsKind | 'blueprints'; label: string }): JSX.Element {
  const Icon = kind === 'blueprints' ? BLUEPRINTS_ICON : KIND_ICON[kind]
  const [name, count] = label.split(' · ')
  const open = (): void => {
    if (kind === 'blueprints') useBlueprintsModal.setState({ open: true, focus: null })
    else useItemsModal.setState({ open: kind, focus: null })
  }
  return (
    <button className={`avatars__go shards__compose-open items-kinds__go items-kinds__go--${kind}`} onClick={open} aria-haspopup="dialog">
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
  const open = useItemsModal((s) => s.open)
  const blueprintsOpen = useBlueprintsModal((s) => s.open)
  const blueprints = useBlueprints((s) => s.cards.reduce((n, c) => n + (c.archived ? 0 : 1), 0))
  // The menu unmounts this panel when it hides (an offer, a secret, a phone's BUILD): the modal goes with it, and does not come back by itself with the menu.
  useEffect(() => () => { useItemsModal.setState({ open: null, focus: null }); useBlueprintsModal.setState({ open: false, focus: null }) }, [])
  // A key item's tile opens its card (KeyItemModal) over the menu; a loot tile, its row in OTHER LOOT, which has no card of its own.
  const [card, setCard] = useState<HeldItem | null>(null)
  const openTile = useCallback((it: HeldItem): void => {
    if (isKeyItem(it) && it.key) setCard(it)
    else useItemsModal.setState({ open: isKeyItem(it) ? 'keys' : 'loot', focus: it.id })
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
        <ItemsGrid kind="loot" items={taken} empty={NO_OTHER_LOOT} onOpen={openTile} onMore={() => useItemsModal.setState({ open: 'loot', focus: null })} />
        <ItemsGrid kind="keys" items={keys} empty={NO_KEY_ITEMS} onOpen={openTile} onMore={() => useItemsModal.setState({ open: 'keys', focus: null })} />
        <BlueprintsGrid />
      </div>
      {/* RESOURCES: what you carry in TERRAIN, read-only here (owner, 2026-11-30: "People are confused that there's two different inventories"). */}
      <ResourcesSection />
      {open && <ItemsModal key={open} kind={open} />}
      {blueprintsOpen && <BlueprintsModal />}
      {card && <HeldKeyCard item={card} onClose={() => setCard(null)} />}
      <Explanation>Key items open doors and chests. Other loot is everything you've taken from chests. Blueprints: build one and smash it for its prize. Resources are your TERRAIN blocks and tools.</Explanation>
    </section>
  )
}
