/**
 * StashModals.tsx - the Stash's Bags and Bag Contents modals, the Hide a
 * Message composer, Hide Cashu, the Forge a Key and Seal a Chest composers (Keys and
 * Chests B1 §3.1), Place Audio (DECK-0007) and Plant a Seed: the composers the
 * BAG's MAKE opens (hud/BagMake.tsx), over the bag. State in hud/stash.ts;
 * mounted once at the app root.
 *
 * It lends the BAG its SHARDS › FEED body (BagFeed: everyone's published
 * shards, the SHARD FEED window's body before the window went), as the menu
 * lends ITEMS and BLUEPRINTS (terrain/bagPanels.ts).
 */

import { useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { formatCellSize } from 'sno-core/scale'
import { cashuLabel } from '../lib/cashu'
import { againHideable, hideAgainAsks, inItsBag, movable, useShards, type MyDeployment } from '../store/useShards'
import { movePlaced } from '../store/useBuilder'
import { useCashu, cashuStateLabel } from './useCashu'
import { bagsOf, depName, goToDeployment, openFeedObjectInWorkshop, useStash, type Bag } from './stash'
import { PublishSwitch } from './PublishSwitch'
import { useEscape } from '../hooks/useEscape'
import { MessageCompose } from './MessageCompose'
import { CashuCompose } from './CashuCompose'
import { useVisualViewport } from '../hooks/useVisualViewport'
import { KeyCompose } from './KeyCompose'
import { SeedCompose } from './SeedCompose'
import { ChestCompose } from './ChestCompose'
import { AudioCompose } from './AudioCompose'
import { ItemIcon, distinctKinds } from './ItemIcon'
import { FeedList } from './FeedList'
import { Explanation } from './Explanation'
import { ShardThumb } from './ShardThumb'
import { GitFork, Pencil, Sparkles } from 'lucide-react'
import type { FeedObject } from 'sno-core/feed'
import { useCyberspace } from '../store/useCyberspace'
import { usePublicShard } from '../store/usePublicShard'
import { GoArrow } from './ui/GoArrow'
import { ModalClose } from './ui/ModalClose'
import { lendBagPanel } from '../terrain/bagPanels'
import { noteRefused, useBagOpen } from '../terrain/bagOpen'
import { placeFromBag } from '../terrain/bagPlace'
import './BagMake'

export const BAG_EXPLAINER =
  'A bag is a collection of one or more messages, objects, or cashu tokens encrypted to (hidden at) a location. All users can see a bag exists but they have no information about where to find it. Bags are opened automatically by attempting decryption with all your collected Region Keys.'

/**
 * The stash's windows over the bag (the Stashed bags list, a bag, a deployment): one card, Esc closing it.
 * `fitKeyboard`: the window keeps to the part of the screen that shows, above a phone's keyboard
 * (hooks/useVisualViewport), with `cardClass` laying it out to fit (HIDE CASHU: its PLACE row stays in sight).
 */
function Shell({ title, onClose, children, cardClass, fitKeyboard = false }: { title: string; onClose: () => void; children: React.ReactNode; cardClass?: string; fitKeyboard?: boolean }): JSX.Element {
  // Escape closes it as a tap outside does (arkinox, 2026-10-01). One Shell
  // serves all three views, so moving between them keeps its place.
  useEscape('modal', true, onClose)
  const overlay = useRef<HTMLDivElement>(null)
  useVisualViewport(overlay, fitKeyboard)
  return createPortal(
    <div ref={overlay} className="modal" role="dialog" aria-modal="true" aria-label={title} onPointerDown={onClose}>
      <div className={cardClass ? `modal__card login stash-modal ${cardClass}` : 'modal__card login stash-modal'} onPointerDown={(e) => e.stopPropagation()}>
        <div className="login__head">
          <h2 className="modal__title">{title}</h2>
          <ModalClose onClose={onClose} />
        </div>
        {children}
      </div>
    </div>,
    document.body,
  )
}

/** One bag as a row: what is in it, how big a region it is sealed to, whether it is out. */
export function BagRow({ bag, onOpen }: { bag: Bag; onOpen: () => void }): JSX.Element {
  // One icon per kind in the bag, the oldest item's kind first; how many
  // items there are is on the line below.
  const kinds = distinctKinds(bag.items.map((d) => ({ type: d.type, coin: d.type === 'message' && /cashu[AB]/.test(d.text ?? '') })))
  const first = depName(bag.items[0])
  return (
    <li className="shards__row shards__row--deployed">
      <button className="shards__goto" onClick={onOpen} title="See what is in this bag">
        {/* One line inside the row: the first item's name is cut with an ellipsis, never "+ N more" (owner, 2026-11-14). */}
        <span className="avatars__who bagrow__title">
          <span className="shards__type shards__type--bag">{kinds.map((k) => <ItemIcon key={`${k.type}:${k.coin}`} type={k.type} coin={k.coin} size={12} />)}</span>
          <span className="bagrow__name">{first}</span>
          {bag.items.length > 1 && <span className="bagrow__more">{` + ${bag.items.length - 1} more`}</span>}
        </span>
        <span className="shards__meta">
          {bag.height === 0 ? 'exact gibson' : formatCellSize(bag.height)} · {bag.items.length} item{bag.items.length === 1 ? '' : 's'} · {bag.published ? 'LIVE' : 'LOCAL'}{bag.plane === 1 ? ' · ideaspace' : ''}
        </span>
      </button>
      <span className="shards__goto-hint" aria-hidden="true"><GoArrow /></span>
    </li>
  )
}

/**
 * One deployment in its bag: tap it to fly there and open its card. MOVE,
 * on anything of yours that can move (useShards movable), brings BUILD up on
 * it where it stands, as MOVE or EDIT on its card does (useBuilder movePlaced).
 */
function ItemRow({ d, onGo, onMove }: { d: MyDeployment; onGo: () => void; onMove: () => void }): JSX.Element {
  const cashu = useCashu(d.type === 'message' ? d.text : null)
  const coin = cashu.found
  const me = useCyberspace((s) => s.identity.pubkey)
  const [hiding, setHiding] = useState(false)
  const [why, setWhy] = useState<string | null>(null)
  const lostKeys = useShards((s) => s.lostKeys)
  const [asking, setAsking] = useState(false)
  const canAgain = useShards((s) => againHideable(d, s.mine))
  // GONE FROM ITS BAG (useShards `goneFrom`): moved or removed from another
  // device, or dropped by a stale rewrite. Not drawn, never written back;
  // HIDE AGAIN hides a fresh copy where it was, FORGET drops this device's
  // record. A key, a chest or a cashu message asks first: it may stand
  // somewhere else already, and a copy duplicates a key or a token.
  if (!inItsBag(d)) {
    const again = (): void => {
      if (hideAgainAsks(d) && !asking) { setAsking(true); return }
      setAsking(false); setHiding(true); setWhy(null)
      void useShards.getState().hideAgain(d.eventId).then((w) => { setHiding(false); setWhy(w) })
    }
    return (
      <li className="shards__row shards__row--deployed shards__row--gone">
        <span className="shards__goto shards__goto--gone">
          <span className="avatars__who">
            <ItemIcon className={`shards__type shards__type--${coin ? 'cashu' : d.type}`} type={d.type} coin={coin} size={12} />
            {coin ? 'cashu token' : depName(d)}
          </span>
          <span className="shards__meta shards__meta--gone">GONE FROM ITS BAG</span>
          {asking && <span className="shards__meta shards__meta--gone" role="status">MAY ALREADY BE ELSEWHERE</span>}
          {why && <span className="shards__meta shards__meta--gone" role="status">{why}</span>}
          {why && lostKeys && <button className="shards__move" onClick={() => { useShards.getState().archiveLost(); setWhy('ARCHIVED') }} title="File the key away in ITEMS under ARCHIVED, then FORGET">ARCHIVE</button>}
        </span>
        {canAgain && <button className="shards__move" disabled={hiding} onClick={again} title="Hide a fresh copy where it was">{hiding ? 'HIDING…' : asking ? 'HIDE ANOTHER' : 'HIDE AGAIN'}</button>}
        {asking
          ? <button className="shards__move" onClick={() => setAsking(false)}>CANCEL</button>
          : <button className="shards__move" disabled={hiding} onClick={() => setWhy(useShards.getState().forgetRow(d.eventId))} title="Drop it from this list. Nothing is published">FORGET</button>}
      </li>
    )
  }
  return (
    <li className="shards__row shards__row--deployed">
      <button className="shards__goto" onClick={onGo} title="Fly to it and see its record">
        {d.shard && <ShardThumb shard={d.shard} />}
        <span className="avatars__who">
          <ItemIcon className={`shards__type shards__type--${coin ? 'cashu' : d.type}`} type={d.type} coin={coin} size={12} />
          {coin ? (cashu.token ? cashuLabel(cashu.token) : 'cashu token') : depName(d)}
        </span>
        <span className="shards__meta">
          {d.type === 'message' ? (coin ? 'cashu token' : 'message') : d.type === 'shard' ? 'object' : d.type}{d.published ? ' · LIVE' : ' · LOCAL'}
          {coin && <> · <span className={`shards__cashu shards__cashu--${cashu.state}`}>{cashuStateLabel(cashu.state)}</span></>}
        </span>
      </button>
      {!d.published && <PublishSwitch lookupId={d.lookupId} published={false} />}
      {movable(d, me) && <button className="shards__move" onClick={onMove} title="Place it somewhere else: BUILD comes up on it where it stands">MOVE</button>}
      <span className="shards__goto-hint" aria-hidden="true"><GoArrow /></span>
    </li>
  )
}

/** The size of the icons on the feed's buttons, matched to their 8px capitals. */
const ICON = 12

/**
 * PLACE A COPY from SHARDS › FEED: the object lined up as a copy where you aim (at the look target in MAIN, VIEW's
 * cursor in VIEW), through the bag's own PLACE (terrain/bagPlace.ts), so the bag closes for the cards and DONE or
 * CANCEL brings it back on FEED as it was. Why not, or null.
 */
export function placeCopyFromFeed(object: FeedObject): string | null {
  return placeFromBag('shards', () => {
    useShards.getState().startDeployObject(object)
    return useShards.getState().pending !== null ? null : 'That could not be placed.'
  })
}

/**
 * PLACE A COPY and OPEN IN WORKSHOP (REMIX on someone else's) on a feed tile. ADD TO LIST arrives with SNO
 * lists (PR 4); a disabled button until then would only be noise.
 */
function FeedActions({ object }: { object: FeedObject }): JSX.Element {
  const me = useCyberspace((s) => s.identity.pubkey)
  const own = object.pubkey === me
  // Why not is said in the bag's line over the list, for a moment.
  const use = (): void => noteRefused(placeCopyFromFeed(object))
  const remix = (): void => openFeedObjectInWorkshop(object, me)
  return (
    <>
      <button className="feed__act" onClick={use} title="Place it where you aim, as a copy that credits its author"><Sparkles size={ICON} strokeWidth={2.25} aria-hidden />PLACE A COPY</button>
      <button className="feed__act" onClick={remix} title={own ? 'Open it in your workshop under its own address, so PUBLISH edits it in place' : 'Copy it into your workshop as your own, still credited'}>{own ? <Pencil size={ICON} strokeWidth={2.25} aria-hidden /> : <GitFork size={ICON} strokeWidth={2.25} aria-hidden />}{own ? 'OPEN IN WORKSHOP' : 'REMIX'}</button>
    </>
  )
}

/**
 * SHARDS › FEED in the BAG: everyone's published shards, newest first, searched by the bag's own search
 * (terrain/BagShards.tsx). A tap opens a shard's card; PLACE A COPY and REMIX on each tile.
 */
export function BagFeed(): JSX.Element {
  const query = useBagOpen((s) => s.query)
  return (
    <div className="bagfeed">
      <FeedList onOpen={(o) => usePublicShard.getState().open(o)} actions={(o) => <FeedActions object={o} />} query={query} scrollName="shard-feed" />
      {/* EXPLAIN in the bag's chamfered look, as its chips (styles.css .bagfeed .explain__pill). */}
      <Explanation pillClassName="chamfered">
        Everyone&apos;s published objects, newest first. Tap one to open its card: who made it, its reactions and comments. PLACE A COPY puts one where you aim as a copy that credits its author (LIVE LINK on the placing cards follows their edits instead). REMIX copies it into your workshop as your own, still credited. A tile with a price is for sale by its author through a key service: its shape stays sealed until someone buys it, so it cannot be placed or remixed here. BUY opens the seller&apos;s page in a new tab, and the domain beside it is where that page is.
      </Explanation>
    </div>
  )
}

lendBagPanel('feed', BagFeed)

export function StashModals(): JSX.Element | null {
  const { bags, bag, message, cashu, key, chest, chestEdit, audio, seed } = useStash()
  const mine = useShards((s) => s.mine)
  const close = useStash.getState().close
  const all = bagsOf(mine)
  const placedDoor = useShards((s) => s.pending?.type === 'chest' && !!s.pending.door)
  const editedDoor = !!chestEdit && mine.find((d) => d.eventId === chestEdit.eventId)?.chest?.door !== undefined

  if (bag !== null) {
    const b = all.find((x) => x.lookupId === bag)
    if (!b) return null
    return (
      <Shell title="Bag contents" onClose={close}>
        <p className="login__note">
          {b.items.length} item{b.items.length === 1 ? '' : 's'} sealed to {b.height === 0 ? 'one exact gibson' : `a ${formatCellSize(b.height)} region`}. Tap one to fly to it and see its record.
        </p>
        <ul className="avatars__list">
          {b.items.map((d) => <ItemRow key={d.eventId} d={d} onGo={() => { close(); goToDeployment(d) }} onMove={() => { close(); movePlaced(d.eventId) }} />)}
        </ul>
        <button className="secret__act login__act" onClick={() => useStash.getState().openBags()}>ALL BAGS</button>
      </Shell>
    )
  }
  if (bags) {
    return (
      <Shell title={`Stashed bags (${all.length})`} onClose={close}>
        <p className="login__note">{BAG_EXPLAINER}</p>
        {all.length === 0 ? <p className="login__note">Nothing hidden yet.</p> : (
          <ul className="avatars__list">
            {all.map((b) => <BagRow key={b.lookupId} bag={b} onOpen={() => useStash.getState().openBag(b.lookupId)} />)}
          </ul>
        )}
      </Shell>
    )
  }
  if (message) {
    return (
      <Shell title="Hide a message" onClose={close}>
        <p className="login__note">Write the message, then aim it: it lands where you aim, and the cards that come next set how far away someone can be and still find it. Placing does not move your avatar.</p>
        <MessageCompose onDone={close} />
      </Shell>
    )
  }
  if (cashu) {
    return (
      <Shell title="Hide cashu" onClose={close} cardClass="stash-modal--cashu" fitKeyboard>
        <CashuCompose onDone={close} />
      </Shell>
    )
  }
  // No paragraph on either: what an item or a chest is lives in the tooltips
  // and the ITEMS panel's EXPLAIN (the standing rule).
  if (key) {
    return (
      <Shell title="Forge an item" onClose={close}>
        <KeyCompose onDone={close} />
      </Shell>
    )
  }
  if (chest) {
    // Closing the modal of a chest being placed goes back to the hide bar, the draft kept on it (ChestCompose MOVE).
    return (
      <Shell title={placedDoor ? 'Seal a door' : 'Seal a chest'} onClose={() => { if (useShards.getState().deployStatus === 'working') return; useShards.getState().unplaceChest(); close() }}>
        <ChestCompose onDone={close} />
      </Shell>
    )
  }
  if (chestEdit) {
    return (
      <Shell title={editedDoor ? 'Edit door' : chestEdit.fields ? 'Edit chest' : 'Add to chest'} onClose={() => { if (useStash.getState().chestSaving) return; close() }}>
        <ChestCompose key={chestEdit.eventId} onDone={close} target={{ mode: 'edit', eventId: chestEdit.eventId, fields: chestEdit.fields }} />
      </Shell>
    )
  }
  if (audio) {
    return (
      <Shell title="Place audio" onClose={close}>
        <AudioCompose onDone={close} />
      </Shell>
    )
  }
  if (seed) {
    return (
      <Shell title="Plant a seed" onClose={close}>
        <SeedCompose onDone={close} />
      </Shell>
    )
  }
  return null
}
