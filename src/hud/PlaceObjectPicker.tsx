/**
 * PlaceObjectPicker.tsx - PLACE OBJECT: choose something to place at the
 * build cursor.
 *
 * Built around a list of sources, each a tab: MINE (your models) and FEED
 * (everyone's published objects, the Shard Feed). SNO lists (PR 4) become one
 * more entry in SOURCES. FEED opens first when you have no models of your
 * own, since that is where there is something to place (arkinox, 2026-10-08).
 *
 * A tap on a FEED object lines it up exactly as one of your models: the
 * deploy bar, the height fitted to it, size and turns. It goes out as a copy
 * that credits its author, or with LIVE LINK by reference (ruling B1).
 *
 * The empty state is something to act on: pick from the FEED, or OPEN
 * WORKSHOP, which leaves BUILD mode the way EXIT does and opens the workshop,
 * where a model is made and its DEPLOY brings you straight back.
 *
 * The modal grows to the screen's height as the list needs, and a search box
 * sits pinned under the list, one for both tabs (arkinox, 2026-11-16): MINE
 * filters through the folders (hud/ShardFolders, lib/shardSearch.ts), FEED
 * filters its list by name. The search is kept when the tab changes.
 */

import { useState } from 'react'
import type { ShardModel } from 'sno-core/shards'
import { useWorkshop } from '../store/useWorkshop'
import { useBuilder } from '../store/useBuilder'
import { useStash } from './stash'
import { FeedList } from './FeedList'
import { Explanation } from './Explanation'
import { ShardFolders, modelEditedAt, modelName, modelRef, useNewestFirst, type RowKit } from './ShardFolders'
import { SlotStrip, ToSlotButton, slotDragProps, useSlotKeys } from '../terrain/SlotStrip'
import type { HeldEntry } from '../lib/terrain/hotbarSlots'
import { ShardThumb } from './ShardThumb'
import { useScrollMemory } from '../hooks/useScrollMemory'
import { useShardFolders } from '../store/useShardFolders'
import { SearchField } from './ui/SearchField'

/** Where objects to place come from. */
export type SourceId = 'mine' | 'feed'

const SOURCES: Array<{ id: SourceId; label: string }> = [
  { id: 'mine', label: 'MINE' },
  { id: 'feed', label: 'FEED' },
]

/** The tab PLACE OBJECT opens on: FEED when you have no models yet, else MINE. */
export function defaultSource(models: readonly ShardModel[]): SourceId {
  return models.length === 0 ? 'feed' : 'mine'
}

/** Leave BUILD mode as EXIT does, and open the workshop to make a model. */
export function openWorkshopFromPicker(): void {
  useStash.getState().close()
  useBuilder.getState().exit()
  useWorkshop.getState().openWorkshop()
}

export function PlaceObjectPicker(): JSX.Element {
  // The tab, the search and the folds it tapped are the stash's (hud/stash.ts),
  // so CANCEL and DONE bring the modal back as it was left; the tab is the
  // one last picked from, else MINE, or FEED with no models.
  const picked = useStash((s) => s.pickTab)
  // With no tab kept, the one it opened on, not one that changes under you as models load.
  const [opened] = useState<SourceId>(() => defaultSource(useWorkshop.getState().shards))
  const source: SourceId = picked ?? opened
  const setSource = useStash.getState().setPickTab
  const query = useStash((s) => s.pickQuery)
  const setQuery = useStash.getState().setPickQuery
  const hasModels = useWorkshop((s) => s.shards.length > 0)
  return (
    <div className="objpick__body">
      <div className="objpick__tabs" role="tablist">
        {SOURCES.map((s) => (
          <button key={s.id} role="tab" aria-selected={source === s.id} className={`objpick__tab ${source === s.id ? 'is-on' : ''}`} onClick={() => setSource(s.id)}>{s.label}</button>
        ))}
      </div>
      {source === 'mine' && <ModelsSource toFeed={() => setSource('feed')} query={query} />}
      {source === 'feed' && (
        <>
          <FeedList onPick={(o) => useStash.getState().deployObject(o)} query={query} scrollName="place-object-feed" />
          <Explanation>
            <ul className="objpick__explain">
              <li>A pick goes out as a copy: it stays exactly as you placed it.</li>
              <li>The copy credits its author.</li>
              <li>LIVE LINK instead follows the author&apos;s edits.</li>
            </ul>
          </Explanation>
        </>
      )}
      {(source === 'feed' || hasModels) && (
        <SearchField
          className="objpick__search"
          holdHeight
          value={query}
          onChange={setQuery}
          placeholder={source === 'mine' ? 'Search shards and folders' : 'Search the feed'}
          label={source === 'mine' ? 'Search your shards and folders' : 'Search the feed'}
        />
      )}
    </div>
  )
}

function ModelsSource({ toFeed, query }: { toFeed: () => void; query: string }): JSX.Element {
  const shards = useWorkshop((s) => s.shards)
  // On the way back from a pick, the order it was picked from (hud/stash.ts `pickOrder`).
  const held = useStash((s) => s.pickOrder)
  const list: ShardModel[] = useNewestFirst(shards, modelRef, modelEditedAt, held)
  // Back where it was scrolled to after a deploy is canceled or placed, as the workshop's MENU is.
  const foldersRead = useShardFolders((s) => s.storage !== 'loading')
  const listScroll = useScrollMemory('place-object-mine', foldersRead)
  const folds = useStash((s) => s.pickFolds)
  if (list.length === 0) {
    return (
      <div className="objpick__empty">
        <p className="login__note">You have no models yet. Pick one from the FEED to start building, or make your own in the WORKSHOP.</p>
        <div className="objpick__emptyacts">
          <button className="secret__act login__act objpick__workshop" onClick={toFeed}>FEED</button>
          <button className="secret__act login__act objpick__workshop" onClick={openWorkshopFromPicker}>OPEN WORKSHOP</button>
        </div>
      </div>
    )
  }
  return (
    <>
      <p className="login__note">Choose one of your models. You aim and place it next; CANCEL or DONE brings you back here. EQUIP puts it on your hotbar, in the lit slot.</p>
      {/* The hotbar's nine slots, small: the lit one receives TO SLOT; a tap changes it, a row dropped on one goes there (terrain/SlotStrip.tsx). */}
      <SlotStrip />
      <ul className="objpick__list" ref={listScroll}>
        <ShardFolders items={list} refOf={modelRef} nameOf={modelName} query={query} keptFolds={{ folds, set: useStash.getState().setPickFolds }} row={(s, f) => <PickRow key={s.id} s={s} f={f} list={list} />} />
      </ul>
    </>
  )
}

/** One of your models in MINE: a tap places it; TO SLOT puts it on the hotbar; with a mouse a number key over it, or a drag onto a slot, does too. */
function PickRow({ s, f, list }: { s: ShardModel; f: RowKit; list: ShardModel[] }): JSX.Element {
  const empty = s.vertices.length === 0 && (s.parts?.length ?? 0) === 0
  const entry: HeldEntry | null = empty ? null : { kind: 'shard', id: s.id, name: s.name }
  const keys = useSlotKeys(entry)
  // The folder drag (ShardFolders) and the hotbar's ride on one drag: either target reads its own type.
  const drag = entry ? { ...f.drag, ...slotDragProps(entry, f.drag.onDragStart) } : f.drag
  return (
    <li {...drag} {...keys} className="objpick__item">
      <button className="objpick__row" disabled={empty} onClick={() => useStash.getState().deployModel(s.id, list.map(modelRef))} title={empty ? 'Nothing in it to place yet' : `Place "${s.name}"`}>
        <ShardThumb shard={s} />
        <span className="objpick__name">{f.mark(s.name)}</span>
        <span className="objpick__meta">{empty ? 'EMPTY' : `${s.vertices.length} v · ${s.faces.length} f${s.parts?.length ? ` · ${s.parts.length} obj` : ''}`}</span>
      </button>
      {/* EQUIP and the folder button together, so on a narrow phone they go under the row as one (styles.css). */}
      <span className="objpick__acts">
        {entry && <ToSlotButton entry={entry} className="objpick__toslot" />}
        {f.tool}
      </span>
    </li>
  )
}
