/**
 * BagShards.tsx - the BAG's SHARDS tab (owner, 2026-12-05: "Add a Shards tab that shows your whole workshop inventory
 * and has a search bar. the folder tabs in the blueprint selector would be handy").
 *
 * Every shard in the workshop (store/useWorkshop.ts: the workshop is this device's, shared by every identity used on
 * it; the hotbar it equips into is kept per npub), newest first as every shard
 * list draws them (hud/ShardFolders.tsx useNewestFirst), as tiles of the shared 80px chamfered picture
 * (hud/ItemThumb.tsx). Over them, pinned while the tiles scroll: the search, which filters by name as you type, and
 * the folder chips the blueprint tool's prize picker has (hud/FolderChips.tsx). A tap on a tile EQUIPs it into the
 * chosen slot, as a tap on a block in MINING does (owner, 2026-12-10), by the bag's one EQUIP (terrain/bagPlace.ts
 * equipFromBag: store/useTerrain.ts toSlot, the same HeldEntry an EQUIP button sends), and the bag stays open; opened
 * any other way than for a slot, it picks the tile too, for PLACE in the line over the tiles (terrain/BagPick.tsx),
 * which has NEW at its left (a new shard in the workshop) and no EQUIP.
 * A tile held (or dragged with a mouse) and let go over a hotbar slot is EQUIP into that slot, by the same function
 * (terrain/bagDrag.ts).
 *
 * Two chips over the search (unified BAG plan, PR 6): MINE, the workshop's shards as above, and FEED, everyone's
 * published shards (hud/StashModals.tsx BagFeed, lent through terrain/bagPanels.ts: the SHARD FEED window's body, the
 * window gone), searched by the same search; the folders are MINE's only.
 *
 * The chip, the search and the folder stay how the player left them until the player changes them, a reload too (owner,
 * 2026-12-21; terrain/shardsKept.ts): only clearing the search or tapping ALL resets them, never Escape.
 *
 * A big workshop stays quick: the tiles are drawn a page at a time, the next page as the end of the list comes near
 * (no button, nothing moves), and each picture is drawn only once its tile is near the visible part of the list
 * (hud/ShardThumb.tsx).
 */

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ShardModel } from 'sno-core/shards'
import { useTerrain } from '../store/useTerrain'
import { reusableBlank, useWorkshop } from '../store/useWorkshop'
import { useShardFolders } from '../store/useShardFolders'
import { modelEditedAt, modelRef, useNewestFirst } from '../hud/ShardFolders'
import { FolderChips, chipWhileRead, folderFilter } from '../hud/FolderChips'
import { SearchField, Highlight } from '../hud/ui/SearchField'
import { ItemThumb } from '../hud/ItemThumb'
import { scrollRootOf } from '../hud/ShardThumb'
import { matches, searchKey } from '../lib/shardSearch'
import { folderOf, pathOf } from '../lib/shardFolders'
import { equipTarget, slotOf, type HeldEntry } from '../lib/terrain/hotbarSlots'
import { noteShardOrder, showSource, useBagOpen, type ShardsSource } from './bagOpen'
import { forgetSlotPick, useSlotPick } from './SlotStrip'
import { equipFromBag } from './bagPlace'
import { useBagPanels } from './bagPanels'
import './shardsKept'
import { bagDragProps, useLifted } from './bagDrag'
import { BagPick } from './BagPick'
import { ChipTabs, type ChipTab } from '../hud/ui/ChipTabs'
import { needWorkshop, workshopReading } from '../store/workshopStorage'

/** SHARDS' two chips, MINE then FEED. */
export const SHARDS_SOURCES: ReadonlyArray<{ id: ShardsSource; word: string; title: string }> = [
  { id: 'mine', word: 'MINE', title: 'Your shards, from your workshop' },
  { id: 'feed', word: 'FEED', title: "Everyone's published shards" },
]

/** MINE and FEED as the bag's buttons that act as tabs (hud/ui/ChipTabs.tsx), the look every row under the bag's tabs shares. */
const SOURCE_TABS: ReadonlyArray<ChipTab<ShardsSource>> = SHARDS_SOURCES.map((c) => ({ id: c.id, label: c.word, title: c.title }))

/**
 * NEW (and MAKE's NEW SHARD before it): the workshop on a shard with nothing in it yet, made by the workshop's
 * create (store/useWorkshop.ts freshShard): lined up with blocks, its DRAW automatic. An empty one already there is
 * used rather than another made, but only one made that way and still untouched (useWorkshop reusableBlank): an
 * older empty shard is never rewritten, and would open without LINE UP WITH BLOCKS or automatic DRAW.
 */
export function newShard(): void {
  const ws = useWorkshop.getState()
  if (workshopReading()) { ws.openWorkshop(); return }
  const blank = ws.shards.find(reusableBlank)
  ws.openWorkshop(blank?.id ?? ws.create())
}

/** NEW, at the left of PLACE's line on MINE (owner, 2026-12-10: "a 'NEW' cyan button ... will take you to a new shard in the workshop"). */
function NewShardButton(): JSX.Element {
  return <button type="button" className="bagpick__btn bagpick__new chamfered" title="Make a new shard in the workshop" onClick={(ev) => { ev?.currentTarget?.blur?.(); newShard() }}>NEW</button>
}

/** How many tiles are drawn at first, and how many more each time the end of the list comes near. */
export const SHARDS_PAGE = 48

/** A shard with nothing in it: there is nothing to hold, so its tile cannot go in a slot. */
const emptyShard = (s: ShardModel): boolean => s.vertices.length === 0 && (s.parts?.length ?? 0) === 0

/** What a tile puts in a slot: the very entry TO SLOT sends (SlotStrip.tsx ToSlotButton), or null for an empty shard. */
export function shardEntry(s: ShardModel): HeldEntry | null {
  return emptyShard(s) ? null : { kind: 'shard', id: s.id, name: s.name }
}

/**
 * EQUIP from a tile: into the bag's slot (opened for a slot), or into `slot` (the one it was dropped on:
 * terrain/bagDrag.ts). True when it went in; a refusal is said as blocks' are.
 */
export function shardToSlot(entry: HeldEntry, slot?: number): boolean {
  return equipFromBag('shards', entry, slot)
}

/**
 * A tap on a tile: EQUIP into the chosen slot, as a tap on a block in MINING puts it there (owner, 2026-12-10: "clicking
 * on a shard should automatically put it into my selected hotbar slot and do the equip animation; blocks already behave
 * this way"), by the bag's one EQUIP (equipFromBag), with the same slot rules as a block's tap
 * (lib/terrain/hotbarSlots.ts equipTarget): the slot tapped while the bag is open, else the chosen one; a tool in the
 * chosen slot sends it to the shard's own slot or the first empty one instead, and gives way only when the bar is full
 * (it stays yours, to equip again from the bag). What the slot held stays in the bag; the slot's outline closes in on
 * it. Already in that slot, nothing happens (no save, no outline again). Opened any other way than for a slot, it is
 * picked too, so PLACE puts it in the world (terrain/BagPick.tsx); a second tap keeps it picked.
 */
export function tapShard(s: ShardModel, entry: HeldEntry): void {
  const forSlot = useBagOpen.getState().forSlot
  if (forSlot) useBagOpen.setState({ pick: null })
  const inv = useTerrain.getState().inventory
  const at = equipTarget(inv, entry, useSlotPick.getState().slot)
  if (slotOf(inv, entry) !== at && shardToSlot(entry)) forgetSlotPick()
  const was = useBagOpen.getState().pick
  if (!forSlot && !(was?.tab === 'shards' && was.key === s.id)) useBagOpen.setState({ pick: { tab: 'shards', key: s.id, name: s.name || 'Shard', entry } })
}

/**
 * The shards that show for a search and a folder, in the order given. A shard matches by its name, or by the name of
 * any folder it is in (`folders`: its folders' names from the top down), as the workshop's search shows everything in a
 * folder whose name matches (lib/shardSearch.ts; owner, 2026-12-07: "temple" found nothing in temple-kit).
 */
export function shardsShown(list: readonly ShardModel[], query: string, inside: (s: ShardModel) => boolean, folders: (s: ShardModel) => readonly string[] = () => []): ShardModel[] {
  const key = searchKey(query)
  return list.filter((s) => inside(s) && (matches(s.name || '', key) || folders(s).some((name) => matches(name, key))))
}

export function BagShards(): JSX.Element {
  const shards = useWorkshop((s) => s.shards)
  // The library is read when something shows it (boot.tsx).
  useEffect(() => { needWorkshop() }, [])
  // Held in the order it was left in on the way back from a placement (bagOpen `order`), else newest first.
  const held = useBagOpen((s) => s.order)
  const list: ShardModel[] = useNewestFirst(shards, modelRef, modelEditedAt, held)
  useEffect(() => { noteShardOrder(list.map(modelRef)); return () => noteShardOrder(null) }, [list])
  const tree = useShardFolders((s) => s.tree)
  const query = useBagOpen((s) => s.query)
  // A chip kept from before filters nothing while the folders are not read (hud/FolderChips.tsx).
  const folder = chipWhileRead(useShardFolders((s) => s.storage), useBagOpen((s) => s.folder))
  const source = useBagOpen((s) => s.source)
  const Feed = useBagPanels((s) => s.feed)
  // The folder and every folder under it, once per tree and chip; the search looks inside the folder chosen.
  const within = useMemo(() => folderFilter(tree, folder), [tree, folder])
  const shown = useMemo(() => shardsShown(list, query, (s) => within(modelRef(s)), (s) => pathOf(tree, folderOf(tree, modelRef(s)))), [list, query, tree, within])
  const shownIds = useMemo(() => new Set(shown.map((s) => s.id)), [shown])
  const feed = source === 'feed'
  return (
    <div className={`bagshards bagshards--${source}`}>
      {/* Over the tiles, standing still while they scroll under it: MINE and FEED, the search, then MINE's folders. */}
      <div className="bagshards__bar">
        <ChipTabs tabs={SOURCE_TABS} value={source} onChange={showSource} label="Whose shards" className="bagshards__sources" tabClass="bagshards__source" dataName="source" />
        {(feed || list.length > 0) && (
          <SearchField keeps className="bagshards__search" value={query} onChange={(q) => useBagOpen.setState({ query: q, pick: null })} placeholder={feed ? 'Search the feed' : 'Search your shards'} label={feed ? 'Search the feed by name' : 'Search your shards by name'} />
        )}
        {!feed && list.length > 0 && <FolderChips value={folder} onChange={(f) => useBagOpen.setState({ folder: f, pick: null })} rowClass="bagshards__chips" chipClass="bagshards__chip chamfered" />}
      </div>
      {/* NEW at the line's left, PLACE for the tile picked at its right, while it is among them (a search or a folder that
          hides it lets go of it). No EQUIP: a tap on a tile equips it, as a tap on a block does. On FEED, no line. */}
      <BagPick tab="shards" shown={(key) => shownIds.has(key)} lead={<NewShardButton />} equip={false} />
      {/* What scrolls: the tiles alone (or the feed), fading out at the bar's edge (styles.css .bagshards__scroll). */}
      <div className="bagshards__scroll">
        {feed
          ? Feed ? <Feed /> : null
          : list.length === 0
            ? <p className="terrain-sheet__empty">No shards yet: NEW makes one, or place one from the FEED.</p>
            : shown.length === 0
              ? <p className="terrain-sheet__empty">{query.trim() ? 'No shard or folder by that name here.' : 'Nothing in this folder.'}</p>
              // Keyed on what is asked, so a new search or folder starts again from the first page, at the top.
              : <ShardTiles key={`${folder ?? ''}\u0000${searchKey(query)}`} shown={shown} query={query} />}
      </div>
    </div>
  )
}

/** The tiles, a page at a time: the next page joins as the end of the list comes near. */
function ShardTiles({ shown, query }: { shown: ShardModel[]; query: string }): JSX.Element {
  const [count, setCount] = useState(SHARDS_PAGE)
  const end = useRef<HTMLLIElement>(null)
  const grid = useRef<HTMLUListElement>(null)
  const more = count < shown.length
  // A new search or folder (this list is keyed on them) starts at the top, the first tiles under the bar.
  useLayoutEffect(() => {
    const scroller = grid.current?.parentElement
    if (scroller) scroller.scrollTop = 0
  }, [])
  useEffect(() => {
    const el = end.current
    if (!el || !more) return
    // With no way to watch the scroll (an old browser), the whole list at once.
    if (typeof IntersectionObserver === 'undefined') { setCount(shown.length); return }
    const io = new IntersectionObserver((seen) => { if (seen.some((e) => e.isIntersecting)) setCount((n) => n + SHARDS_PAGE) }, { root: scrollRootOf(el), rootMargin: '400px' })
    io.observe(el)
    return () => io.disconnect()
  }, [more, count, shown.length])
  return (
    <ul ref={grid} className="bagshards__grid" aria-label="Your shards">
      {shown.slice(0, count).map((s) => <ShardTile key={s.id} s={s} entry={shardEntry(s)} query={query} />)}
      {more && <li ref={end} className="bagshards__more" aria-hidden />}
    </ul>
  )
}

/**
 * One shard: its picture, its name, and where it is on the bar. A tap equips it (the bag for a slot) or picks it; held
 * (or dragged with a mouse) onto a hotbar slot, it is equipped there (terrain/bagDrag.ts). The tile names what it
 * carries (data-held-*).
 */
function ShardTile({ s, entry, query }: { s: ShardModel; entry: HeldEntry | null; query: string }): JSX.Element {
  const inv = useTerrain((st) => st.inventory)
  const forSlot = useBagOpen((st) => st.forSlot)
  const picked = useBagOpen((st) => !st.forSlot && st.pick?.tab === 'shards' && st.pick.key === s.id)
  const at = entry ? slotOf(inv, entry) : -1
  const on = at >= 0 && at === inv.slot
  const name = s.name || 'Shard'
  const status = !entry ? 'Nothing in it yet' : at >= 0 ? `In slot ${at + 1}` : ''
  const lifted = useLifted((l) => l.kind === 'held' && l.entry.kind === 'shard' && l.entry.id === s.id)
  return (
    <li className={`bagshard${on ? ' is-on' : ''}${picked ? ' is-picked' : ''}`} data-held-kind={entry?.kind} data-held-id={entry?.id}>
      <button
        type="button"
        className={`terrain-kind bagshard__hit${lifted ? ' is-lifted' : ''}`}
        disabled={!entry}
        aria-pressed={forSlot ? on : picked}
        aria-label={!entry ? `${name}: nothing in it yet` : `${name}: equip it`}
        title={!entry ? 'Nothing in it to place or equip yet' : 'Equip it in your hotbar'}
        onClick={(ev) => { ev?.currentTarget?.blur?.(); if (entry) tapShard(s, entry) }}
        {...bagDragProps(entry && { kind: 'held', entry }, (slot) => { if (entry) shardToSlot(entry, slot) }, () => { if (entry) tapShard(s, entry) })}
      >
        {/* Your workshop's shard: its pieces from there first, as in its hotbar slot (owner, 2026-12-15). */}
        <ItemThumb type="shard" shard={s} own />
        <span className="terrain-kind__name bagshard__name"><Highlight text={name} query={query} /></span>
        {/* One line kept for it whether it says anything or not, so tiles line up and nothing moves as it changes. */}
        <span className="bagshard__status">{status}</span>
      </button>
    </li>
  )
}
