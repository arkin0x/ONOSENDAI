/**
 * DiscoveredPanel.tsx: HIDDEN and DISCOVERED, the two bag lists.
 *
 * A bag (kind:33330) on the relay is in one of three states for this identity,
 * and each state has a panel (Keys and Chests B1, ruling 14): HIDDEN, the bag
 * is on the relay and your keys have not opened it; DISCOVERED, your keys have
 * opened it where it stands; ITEMS (InventoryPanel), you took something from it.
 * The first two share one list shape, so they share this module.
 *
 * Every row is a bag: who hid it, the size of the region it is encrypted to,
 * when, how much, and the riddle if there is one. Where a bag is stays hidden
 * until hints land (the spec amendment is in progress); HIDDEN answers the
 * question a newcomer asks first, whether there is anything out there at all.
 * A DISCOVERED row also shows what was in it, one icon per kind, and tapping a bag opens
 * its record (LootDetail), where its messages, shards, coins, keys and chests
 * are listed, with OPEN and TAKE on a chest (ItemRows). Your own bags are
 * marked YOURS. Each panel shows the four newest; VIEW MORE opens the whole
 * list in an overlay that scrolls, so the menu column stays short.
 *
 * Until 2026-10-09 the one list was called LOOT and showed every bag with the
 * opened ones marked, and its header counted both at once ("1 found, 10
 * hidden"), which read as nothing (arkinox). Now each panel counts one thing.
 */

import { findCashuToken } from '../lib/cashu'
import { Box, Sparkles } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { refreshLoot, sectorFirst, useLoot } from '../hooks/useLoot'
import { BackupTrouble, RelayTrouble } from './RelayTrouble'
import { bagReading, messagePreview, type PlacedEntry } from '../lib/hidden'
import { NFT_WORDS, replaceNftLinks } from '../lib/nftLink'
import { useBagReadingsVersion } from '../hooks/useBagReadings'
import { formatBytes, regionLabel, type LootItem } from '../lib/loot'
import { CYBERSPACE_RELAY } from '../lib/relay'
import { formatAgo, formatStamp } from '../lib/time'
import { useCyberspace } from '../store/useCyberspace'
import { useLootView } from '../store/useLootView'
import { findHidden, useShards } from '../store/useShards'
import { useMutes } from '../store/useMutes'
import { auroraMuteKey, hidesThing, NOTHING_MUTED, type Muted } from '../lib/muteList'
import { ProfileBadge } from './ProfileBadge'
import { Explanation } from './Explanation'
import { ItemIcon, distinctKinds, type ItemKind } from './ItemIcon'
import { useNearbyLoot } from '../hooks/useNearbyLoot'
import { useEscape } from '../hooks/useEscape'
import { everyWhileVisible } from '../lib/whileVisible'
import { ModalClose } from './ui/ModalClose'

/** Rows a panel shows before VIEW MORE takes over. */
const SHOWN = 4

/**
 * What else a reading says beyond what was read (spec §7.6 Reading): that the
 * bag names more than was fetched, and that entries were refused. Said
 * whether or not anything in the bag reads: a bag of 900 references that
 * shows 1,024 items still holds more.
 */
function beyondRead(r: { skipped?: number; refused?: number } | undefined): string {
  if (!r) return ''
  const more = r.skipped ? `. ${r.skipped} more not fetched` : ''
  const refused = r.refused ? `. ${r.refused} refused` : ''
  return `${more}${refused}`
}

/** Why an opened bag shows no items: the reading's word, for a tooltip. */
export function unreadableTitle(bagId: string): string {
  const r = bagReading(bagId)
  if (!r) return 'Opened'
  if (r.opaque) return 'Opened: this bag holds something other than a list of items'
  if (r.entries === 0) return `Opened: nothing inside${beyondRead(r)}`
  const unread = r.entries - r.readable
  const notRead = unread > 0 ? `${r.readable === 0 ? `none of its ${r.entries} entries` : `${unread} of its ${r.entries} entries`} ${r.readable === 0 ? 'can' : 'cannot'} be read by this client` : ''
  // A standing Aurora is read, but seen in the room's sky, not as an item (DECK-0010 §8.8).
  if (r.auroras) return `Opened: an Aurora, seen in this room's sky${notRead ? `. ${notRead[0].toUpperCase()}${notRead.slice(1)}` : ''}${beyondRead(r)}`
  return `Opened: ${notRead || 'nothing here to show'}${beyondRead(r)}`
}

/**
 * An opened bag with items: how many, how many in each plane when it holds
 * both (one bag holds a region and its twin, spec §7.6 Planes), what stands
 * placed in it (a Region Marker), and what the reading says beyond them
 * (beyondRead).
 */
export function openedTitle(bagId: string, count: number, planes?: { data: number; idea: number }, placed: readonly PlacedEntry[] = []): string {
  const split = planes && planes.data > 0 && planes.idea > 0 ? ` (${planes.data} in dataspace, ${planes.idea} in ideaspace)` : ''
  const held = count > 0 ? [`${count} items${split}`] : []
  const marker = placed.find((p) => p.kind === 'marker')
  const what = [...held, ...(marker ? [`a Region Marker, ${marker.title}`] : [])]
  return `Opened: ${what.join(' and ')}${beyondRead(bagReading(bagId))}`
}

/**
 * What stands placed in a bag (lib/hidden PlacedEntry), as its row and record
 * list it: a Region Marker, unless you muted that Marker in its room
 * (DECK-0010 §8.19.8, `marker` tags: owner and the room's lookup id, which is
 * the bag's own) or its owner. Your own is never muted.
 */
export function placedIn(it: Pick<LootItem, 'bagId' | 'lookupId'>, muted: Muted = NOTHING_MUTED, me = ''): PlacedEntry[] {
  return (bagReading(it.bagId)?.placed ?? []).filter((p) => p.owner === me || (!muted.pubkeys.has(p.owner) && !(p.kind === 'marker' && muted.markers?.has(auroraMuteKey(p.owner, it.lookupId)))))
}

type Mode = 'hidden' | 'discovered'

/** The bags on the relay your keys have not opened. */
export function HiddenPanel(): JSX.Element {
  return <BagList mode="hidden" />
}

/**
 * The rows one panel lists: the opened bags in DISCOVERED, the rest in
 * HIDDEN. While the /demo tour curates its district (useShards curated),
 * only the curators' bags, here as in the scene: on a desktop these panels
 * stay open beside it, with each bag's author and riddle (review of #364).
 */
export function shownBags(items: LootItem[], opened: ReadonlySet<string>, mode: Mode, curated: readonly string[] | null, muted: Muted = NOTHING_MUTED, me = ''): LootItem[] {
  // A bag by someone blocked is not listed, nor one muted by its id (store/useMutes).
  return items.filter((it) => opened.has(it.bagId) === (mode === 'discovered') && (!curated || curated.includes(it.author)) && !hidesThing(muted, { authors: [it.author], ids: [it.bagId] }, me))
}

/** The bags on the relay your keys have opened, where they stand. */
export function DiscoveredPanel(): JSX.Element {
  return <BagList mode="discovered" />
}

function BagList({ mode }: { mode: Mode }): JSX.Element {
  const { items, status, trouble, sector } = useLoot()
  const [more, setMore] = useState(false)
  // The VIEW MORE list is a modal: Escape closes it as a tap outside does (arkinox, 2026-10-01).
  useEscape('modal', more, () => setMore(false))
  const me = useCyberspace((s) => s.identity.pubkey)
  const discovered = useShards((s) => s.discovered)
  const muted = useMutes((s) => s.muted)
  // What each opened bag holds: how many items, and one icon per kind in it
  // (ItemIcon), the oldest item's kind first, a coin apart from a message.
  const kinds = useMemo(() => {
    const by = new Map<string, (ItemKind & { at: number; plane: 0 | 1 })[]>()
    for (const h of Object.values(discovered)) {
      // A muted thing is not counted; a bag with nothing else left still reads opened (below).
      if (findHidden(h, muted, me)) continue
      const list = by.get(h.bagId) ?? []
      list.push({ at: h.createdAt, type: h.type, coin: h.type === 'message' && findCashuToken(h.text) !== null, plane: h.plane })
      by.set(h.bagId, list)
    }
    const out = new Map<string, { count: number; kinds: ItemKind[]; planes: { data: number; idea: number } }>()
    for (const [bag, list] of by) out.set(bag, { count: list.length, kinds: distinctKinds(list.sort((a, b) => a.at - b.at)), planes: { data: list.filter((x) => x.plane === 0).length, idea: list.filter((x) => x.plane === 1).length } })
    return out
  }, [discovered, muted, me])
  // A bag is opened when a key of ours decrypted it, whether or not anything in
  // it could be read: an opened bag with nothing readable is not hidden.
  const readingsVersion = useBagReadingsVersion()
  const opened = useMemo(
    () => new Set([...kinds.keys(), ...items.filter((it) => bagReading(it.bagId) !== undefined).map((it) => it.bagId)]),
    // readingsVersion is what changes bagReading's answers.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [kinds, items, readingsVersion],
  )
  const nearbyCount = useNearbyLoot().length
  // One state per panel: the opened bags here, the rest there.
  const curated = useShards((s) => s.curated)
  // HIDDEN BAGS lists your sector's bags first, then the rest as before (owner, 2026-11-14).
  const shown = useMemo(() => {
    const rows = shownBags(items, opened, mode, curated, muted, me)
    if (mode !== 'hidden') return rows
    const { here, elsewhere } = sectorFirst(rows, sector)
    return [...here, ...elsewhere]
  }, [items, opened, mode, curated, muted, me, sector])
  /** How many of `shown`, from the top, are in your sector (HIDDEN BAGS only). */
  const hereCount = useMemo(() => (mode === 'hidden' && sector !== null ? shown.filter((it) => it.sector === sector).length : 0), [shown, mode, sector])
  const [now, setNow] = useState(() => Date.now() / 1000)
  useEffect(() => {
    return everyWhileVisible(() => setNow(Date.now() / 1000), 10_000)
  }, [])
  const relayName = CYBERSPACE_RELAY.replace('wss://', '')
  // "Bags" in the title (arkinox, 2026-10-10): every row is a bag, and the
  // word says so before the explanation does.
  const title = mode === 'discovered' ? 'Discovered bags' : 'Hidden bags'
  // A relay that did not answer is not zero bags: the count says it does not know.
  const n = trouble && items.length === 0 ? '?' : String(shown.length)
  const count = status === 'loading'
    ? 'LOADING'
    : mode === 'discovered' ? `${n} OPENED` : `${n} HIDDEN`
  const countTitle = mode === 'discovered'
    ? 'Bags on the relay your keys have opened'
    : 'Bags on the relay your keys have not opened yet'

  // The kinds a row shows: its items', then what stands placed in it (a Region Marker); null for none.
  const held = (it: LootItem): ItemKind[] | null => {
    const shown = [...(kinds.get(it.bagId)?.kinds ?? []), ...distinctKinds(placedIn(it, muted, me).map((p) => ({ type: p.kind, coin: false })))]
    return shown.length > 0 ? shown : null
  }
  const open = (it: LootItem): void => { setMore(false); useLootView.getState().select(it) }
  const row = (it: LootItem): JSX.Element => (
    <li key={it.key} className="loot__row">
      <button className="loot__open" onClick={() => open(it)} title="Open this bag's record">
        <div className="loot__top">
          <ProfileBadge pubkey={it.author} tappable nested />
          {it.author === me && <span className="avatars__you">YOURS</span>}
          {held(it) !== null
            ? <span className="tag tag--live loot__kinds" title={openedTitle(it.bagId, kinds.get(it.bagId)?.count ?? 0, kinds.get(it.bagId)?.planes, placedIn(it, muted, me))}>{!kinds.has(it.bagId) && bagReading(it.bagId)?.auroras ? <Sparkles size={10} strokeWidth={2.25} aria-hidden /> : null}{held(it)?.map((k) => <ItemIcon key={`${k.type}:${k.coin}`} type={k.type} coin={k.coin} size={10} />)}</span>
            : opened.has(it.bagId) && (bagReading(it.bagId)?.auroras
              // A standing Aurora: never the empty mark, the sky's own.
              ? <span className="tag tag--live loot__kinds" title={unreadableTitle(it.bagId)}><Sparkles size={10} strokeWidth={2.25} aria-hidden /></span>
              : <span className="tag loot__kinds" title={unreadableTitle(it.bagId)}>∅</span>)}
          <span className="avatars__when" title={formatStamp(it.createdAt)}>{formatAgo(it.createdAt, now)}</span>
        </div>
        {/* A cube first when the hider named the sector, then the height as
            hN, the region's size (the same height as a length), and the bytes
            (arkinox, 2026-10-10). */}
        <div className="loot__meta">
          {it.sector !== null && <Box className="loot__sector" size={12} strokeWidth={2.25} aria-label="The hider named the sector" />}
          {it.height !== null && <>h{it.height} · </>}
          {regionLabel(it.height)} · {formatBytes(it.bytes)}
        </div>
        {it.riddle && <div className="loot__riddle" title={replaceNftLinks(it.riddle, NFT_WORDS)}>“{messagePreview(it.riddle, 90)}”</div>}
      </button>
    </li>
  )

  /**
   * Rows under group headings when any are in your sector: THIS SECTOR, then
   * ELSEWHERE for the rest (a bag without a hint is always elsewhere). With
   * none here, the plain list, as before.
   */
  const grouped = (rows: LootItem[]): JSX.Element[] => {
    if (hereCount === 0) return rows.map(row)
    const out: JSX.Element[] = []
    rows.forEach((it, i) => {
      if (i === 0) out.push(<li key="group:here" className="loot__group" title="Bags whose hider named the sector you stand in">THIS SECTOR</li>)
      if (i === hereCount) out.push(<li key="group:elsewhere" className="loot__group" title="Every other bag, newest first">ELSEWHERE</li>)
      out.push(row(it))
    })
    return out
  }

  return (
    <section className="panel panel--loot">
      <header className="panel__head">
        <h2>{title}</h2>
        <span className="loot__tags">
          <span className={`tag ${mode === 'discovered' && shown.length > 0 ? 'tag--live' : ''}`} title={countTitle}>{count}</span>
        </span>
      </header>

      {trouble
        ? <RelayTrouble trouble={trouble} onRetry={refreshLoot} />
        : status === 'error' && <p className="notice">Could not reach {relayName}.</p>}
      <BackupTrouble onRetry={refreshLoot} />

      <ul className="avatars__list loot__list">
        {grouped(shown.slice(0, SHOWN))}
        {status === 'ready' && !trouble && shown.length === 0 && (
          <li className="avatars__empty">
            {mode === 'discovered'
              ? 'Nothing opened yet.'
              : items.length === 0 ? 'Nothing hidden on the relay yet.' : 'Nothing left unopened.'}
          </li>
        )}
      </ul>
      {/* Doors under the list: what is decrypted where you stand (DISCOVERED
          only), and the rest of the list. A button is not a tag, so neither
          lives in the header. */}
      <div className={`loot__actions ${mode === 'discovered' && shown.length > SHOWN ? '' : 'loot__actions--one'}`}>
        {mode === 'discovered' && (
          <button className="avatars__more" onClick={() => useShards.getState().setNearbyOpen(true)} title="What has been decrypted in the region you stand in">NEARBY {nearbyCount}</button>
        )}
        {shown.length > SHOWN && (
          <button className="avatars__more" onClick={() => setMore(true)}>VIEW MORE ({shown.length - SHOWN})</button>
        )}
      </div>

      {mode === 'hidden'
        ? (
          <Explanation>
            Identities can encrypt messages, 3D objects (shards), bitcoin (cashu
            ecash), keypair items and chests by location. These encrypted bundles
            are called "bags" and might have clues as to where they can be found.
            The size is the area wherein the bag can be found; larger is more work
            to decrypt but easier to find, smaller is less work to decrypt but
            harder to find. Bags whose hider named the sector you stand in come
            first. A bag moves to DISCOVERED BAGS the moment your keys open it.
          </Explanation>
        )
        : (
          <Explanation>
            Bags your keys have opened. Tap one for what was in it: messages,
            shards, coins, keypair items and chests. A chest opens here with an
            item from your ITEMS, and TAKE moves what you want into ITEMS.
          </Explanation>
        )}

      {/* Through a portal: the panel's backdrop-filter makes it a stacking context, under the panels below it. */}
      {more && createPortal(
        <div className="modal" role="dialog" aria-modal="true" aria-label={`All ${title.toLowerCase()}`} onPointerDown={() => setMore(false)}>
          <div className="modal__card modal__card--list" onPointerDown={(e) => e.stopPropagation()}>
            <header className="panel__head">
              <h2>{title}</h2>
              <span className="tag" title={countTitle}>{count}</span>
              {/* The ✕ on the title's line, as every modal has it; no CLOSE at the bottom (owner, 2026-11-15). */}
              <ModalClose onClose={() => setMore(false)} />
            </header>
            <ul className="avatars__list avatars__list--all loot__list">{grouped(shown)}</ul>
          </div>
        </div>,
        document.body,
      )}
    </section>
  )
}
