/**
 * stash.ts - bags, and the Stash's modals (Bags, Bag Contents and the composers MAKE opens).
 *
 * A bag is everything this identity hid at one place: the items sealed to one
 * region at one height travel as one event (spec §7.6), filed under one lookup
 * id. The deployment list is per item; the Stash shows bags, so the items are
 * grouped here by lookup id, newest bag first.
 *
 * The modals live in their own small store, mounted at the app root, because
 * what they open from closes while a deploy runs, and a deploy started from the
 * BAG and then cancelled comes back to it (arkinox, 2026-09-26; the BAG's way
 * back, terrain/bagOpen.ts `returnTo`).
 */

import { create } from 'zustand'
import type { ChestDraft, DeployPending, MyDeployment } from '../store/useShards'
import { fillingChest, useShards } from '../store/useShards'
import { useCyberspace } from '../store/useCyberspace'
import { hiddenLabel } from '../lib/hidden'
import type { FeedObject } from 'sno-core/feed'
import { useWorkshop } from '../store/useWorkshop'
import { usePublished } from '../store/usePublished'
import { ownObjectCredit } from '../lib/published'
import { reopenBagLater, useBagOpen, type BagView } from '../terrain/bagOpen'
import { onTourStandDown } from '../store/tourBuilds'
import { leaveModals } from './modalStack'

export interface Bag {
  lookupId: string
  items: MyDeployment[]
  height: number
  plane: 0 | 1
  /** Newest item's created_at: what orders bags. */
  at: number
  /** Every item is on a relay. */
  published: boolean
}

/** The deployments grouped into bags by lookup id, newest bag first, newest item first inside each. */
export function bagsOf(mine: MyDeployment[]): Bag[] {
  const by = new Map<string, MyDeployment[]>()
  for (const d of mine) {
    const list = by.get(d.lookupId)
    if (list) list.push(d)
    else by.set(d.lookupId, [d])
  }
  const bags: Bag[] = []
  for (const [lookupId, items] of by) {
    items.sort((a, b) => b.createdAt - a.createdAt)
    bags.push({
      lookupId,
      items,
      height: items[0].height,
      plane: items[0].plane as 0 | 1,
      at: items[0].createdAt,
      published: items.every((d) => d.published),
    })
  }
  return bags.sort((a, b) => b.at - a.at)
}

export function depName(d: MyDeployment): string {
  return d.type === 'shard' ? d.shard?.name ?? 'object' : hiddenLabel(d, 24)
}

/**
 * Fly the scene to one deployment and open it as a tap on it in the scene
 * would: the item modal (SecretModal), which names its kind correctly and
 * stands at the top of the screen (arkinox, 2026-10-10: the record called a
 * key a shard and sat at the bottom). Its wire facts, relays and TEST
 * DISCOVERY, are in that modal's event data (arkinox, 2026-10-20: the
 * separate wire record folded into it), and its LOCAL / LIVE switch under
 * the preview (arkinox, 2026-10-29). The bag modal closes so the item modal
 * is what is seen.
 */
export function goToDeployment(d: MyDeployment): void {
  const unit = d.type === 'shard' ? d.shard?.unit ?? 0 : 0
  useStash.setState(NONE_OPEN)
  // Out into the world: the BAG it was opened from (MAKE's PLACED BY YOU) goes too, so the item's card is what is seen.
  leaveModals()
  useCyberspace.getState().viewAt({ x: BigInt(d.at.x), y: BigInt(d.at.y), z: BigInt(d.at.z) }, d.plane, depName(d), unit, { item: true })
  useShards.getState().selectSecret(d.eventId)
}

/**
 * A published object into your workshop: OPEN IN WORKSHOP for your own,
 * REMIX for someone else's (the Shard Feed's tile and the published shard's
 * card, arkinox 2026-11-14). Closes the Stash's modals; the caller closes
 * any card stacked over them.
 */
export function openFeedObjectInWorkshop(object: FeedObject, me: string): void {
  const ws = useWorkshop.getState()
  let id: string
  if (object.pubkey === me) {
    // Your own object comes back under its `d`, as snocrash's adopt brings
    // one back, so PUBLISH edits it in place rather than publishing a second
    // copy beside it. The model already here is the one to edit: the relay's
    // copy may be older than it. A remix of yours keeps the credit it was
    // published with, so republishing it does not drop the original author
    // (review of snocrash #35, 2026-10-15); a credit to yourself is not one.
    const credit = ownObjectCredit(object.event.tags, me)
    id = ws.shards.some((s) => s.id === object.d) ? object.d : ws.importShard(object.shard, credit, object.d)
    usePublished.getState().learn([object.event])
  } else {
    id = ws.importShard(object.shard, { address: object.address, relay: object.seen?.[0] })
  }
  useStash.getState().close()
  ws.openWorkshop(id)
}

interface StashModals {
  bags: boolean
  /** The bag whose contents are open, by lookup id. */
  bag: string | null
  /** The Builder's HIDE MESSAGE composer. */
  message: boolean
  /** The HIDE CASHU composer: a token pasted, lined up as the message that carries it (hud/CashuCompose.tsx). */
  cashu: boolean
  /** The FORGE AN ITEM composer (Keys and Chests B1 §3.1; the item is a keypair, so the name says key). */
  key: boolean
  /** The chest modal for the chest just placed (SEAL A CHEST, then PLACE CHEST: useShards placeChest). */
  chest: boolean
  /** The chest or door modal on one of yours already hidden: EDIT (its name and lock too) or ADD (a chest's contents). */
  chestEdit: { eventId: string; fields: boolean } | null
  /** SAVE on a chest of yours is running: the modal stays, so what it answers can be read. */
  chestSaving: boolean
  /** The PLACE AUDIO composer (DECK-0007). */
  audio: boolean
  /** The SEED composer (DECK-0008). */
  seed: boolean
  /** The DNA SEED's composer opens on, by its listed name (a seed slot's PLACE: store/hotbarPlace.ts), or null for the first. */
  seedPick: string | null
  /**
   * A shard is being aimed into a chest from the SEAL A CHEST composer
   * (arkinox, 2026-10-10): the composer comes back when the aim ends,
   * signed or canceled alike, with the draft (useBuilder `itemDraft`).
   */
  returnToChest: boolean
  /**
   * Where DONE goes (owner, 2026-12-02: "change the Cancel button to Done.
   * When you hit Done, it should return to the Place an object modal and
   * retain your search and filtered results"; that list is the BAG now):
   * where CANCEL went before the first placement. Set when that placement
   * lines a copy up, dropped when the copy ends any other way (leaving BUILD
   * mode, EDIT, the mode ending).
   */
  doneTo: DoneTo | null
  /** AIM on a shard in the chest composer: the composer closes, the shard is lined up, the composer comes back after. */
  aimIntoChest: (draft: ChestDraft, contentIndex: number) => void
  openBags: () => void
  openBag: (lookupId: string) => void
  /** Write a message to hide at the build cursor. */
  openMessage: () => void
  /** Paste a cashu token to hide where you aim. */
  openCashu: () => void
  /** Forge a key to hide at the build cursor. */
  openKey: () => void
  /** EDIT or ADD on a chest of yours. */
  openChestEdit: (eventId: string, fields: boolean) => void
  /** Hide audio at the build cursor (DECK-0007). */
  openAudio: () => void
  /** Plant a seed at the build cursor (DECK-0008), on the DNA listed by that name when given. */
  openSeed: (pick?: string) => void
  close: () => void
}

/** Where DONE goes: the workshop on the model, the BAG as it was (MAKE, SHARDS' MINE or FEED, ITEMS...), or nowhere (the bar only closes). */
export type DoneTo = { to: 'workshop'; shardId: string } | { to: 'bag'; view: BagView }

/** Every modal closed: what each open sets before opening its own. */
const NONE_OPEN = { bags: false, bag: null, message: false, cashu: false, key: false, chest: false, chestEdit: null, audio: false, seed: false, seedPick: null }

export const useStash = create<StashModals>((set) => ({
  bags: false,
  bag: null,
  message: false,
  cashu: false,
  key: false,
  chest: false,
  chestEdit: null,
  chestSaving: false,
  audio: false,
  seed: false,
  seedPick: null,
  returnToChest: false,
  doneTo: null,
  openBags: () => set({ ...NONE_OPEN, bags: true }),
  openBag: (lookupId) => set({ ...NONE_OPEN, bag: lookupId }),
  openMessage: () => set({ ...NONE_OPEN, message: true }),
  openCashu: () => set({ ...NONE_OPEN, cashu: true }),
  openKey: () => set({ ...NONE_OPEN, key: true }),
  openChestEdit: (eventId, fields) => set({ ...NONE_OPEN, chestEdit: { eventId, fields } }),
  openAudio: () => set({ ...NONE_OPEN, audio: true }),
  openSeed: (pick) => set({ ...NONE_OPEN, seed: true, seedPick: pick ?? null }),
  close: () => set(NONE_OPEN),
  aimIntoChest: (draft, contentIndex) => {
    set({ chest: false, returnToChest: true })
    useShards.getState().startDeployIntoChest(draft, contentIndex)
  },
}))

/**
 * DONE on a copy lined up after a placement (DeployBar, and Esc): the copy
 * stands down and you are back where the deploy came from (`doneTo`): the BAG
 * on the tab it came from (MAKE for a composer, SHARDS' MINE or FEED, ITEMS,
 * BLUEPRINTS) with its search, folder, chips and scroll as you left them, or
 * the workshop on the model. From anywhere else (the hotbar) the bar only
 * closes, and BUILD mode stays on.
 */
export function donePlacing(): void {
  const back = useStash.getState().doneTo
  // As CANCEL on a DEPLOY from the workshop: in the same write the mode the
  // deploy turned on ends and the bench opens on the model (useBuilder), so
  // nothing reads the deploy as over with the workshop shut in between.
  useShards.getState().cancelDeploy(false, back?.to === 'workshop' ? back.shardId : undefined)
  // Still lined up: a hide running, which finishes where it was placed.
  if (useShards.getState().pending !== null || !back) return
  if (back.to === 'bag') reopenBagLater(back.view, lined)
}

/** Something lined up or sending: the BAG waits rather than come back over it. */
function lined(): boolean {
  const s = useShards.getState()
  return s.pending !== null || s.deployStatus === 'working'
}

// The tour starting or ending (store/tourBuilds.ts): a placement from the BAG it stood down has no way back.
onTourStandDown(() => {
  if (useBagOpen.getState().returnTo === null) return false
  useBagOpen.setState({ returnTo: null })
  return true
})

// A deploy that ends without placing anything, started from the BAG (a tile's
// PLACE, or what MAKE made), returns to it; one that places, or any other
// ending, forgets, but for a door sealed from MAKE: what is placed next goes
// into its room, so MAKE comes back for it (the PLACE HERE chooser stood for
// the room before MAKE took its place). An aim into a chest returns to the
// composer either way: it placed nothing in the world, and the chest is still
// to be hidden.
// A placement lined up again (useShards `placedLast`) has placed: the return
// becomes DONE's (`doneTo`), so only DONE brings the modal back, never
// leaving BUILD mode or the mode ending under the copy.
// A chest placed first (R18): PLACE CHEST opens its modal, and the modal
// goes when the chest is no longer being filled (sealed and hidden, MOVE
// back to the bar, or canceled).
useShards.subscribe((s, prev) => {
  const now = fillingChest(s.pending)
  const was = fillingChest(prev.pending)
  // A seal that failed while being filled: its modal says why, whatever closed it meanwhile.
  if ((now && !was) || (now && s.deployStatus === 'error' && prev.deployStatus !== 'error')) useStash.setState({ ...NONE_OPEN, chest: true })
  else if (!now && was && useStash.getState().chest) useStash.setState({ chest: false })
})

useShards.subscribe((s, prev) => {
  if (s.pending !== null && s.deployStatus === 'done' && prev.deployStatus !== 'done') {
    const st = useStash.getState()
    // The first placement says where the deploy came from; the copies after it keep that.
    const from = prev.pending
    const bag = useBagOpen.getState().returnTo
    const doneTo: DoneTo | null = from?.type === 'shard' && from.from === 'workshop' ? { to: 'workshop', shardId: from.shardId }
      : bag ? { to: 'bag', view: bag }
        : st.doneTo
    useStash.setState({ doneTo })
    if (bag) useBagOpen.setState({ returnTo: null })
    return
  }
  // The copy ended, or something else was lined up in its place: DONE has nowhere to go back to.
  if (s.pending !== prev.pending && (s.pending === null || s.pending !== s.placedLast?.pending) && useStash.getState().doneTo !== null) useStash.setState({ doneTo: null })
  if (prev.pending === null || s.pending !== null) return
  if (useStash.getState().returnToChest) { useStash.setState({ ...NONE_OPEN, returnToChest: false, chest: true }); return }
  // CANCEL on something lined up from the BAG: the bag again, as it was (DONE after a placement goes by doneTo). A door
  // sealed from MAKE: MAKE again, for what goes into its room.
  const bag = useBagOpen.getState().returnTo
  if (bag) {
    useBagOpen.setState({ returnTo: null })
    if (s.deployStatus !== 'done' || (bag.tab === 'make' && doorSealed(prev.pending))) reopenBagLater(bag, lined)
  }
})

/** Whether a placement that just ended was a door being sealed (not a door moved): its room takes what is placed next. */
export function doorSealed(p: DeployPending | null): boolean {
  return p?.type === 'chest' && !!p.door && !p.move
}
