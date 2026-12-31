/**
 * useStarred.ts - the Starred Places list (lib/starred.ts), one identity's
 * own, kept on this device under its pubkey (store/personalLists.ts): a new
 * or different identity starts with none, and each finds its own again when
 * it logs back in here (owner ruling, 2026-11-19: "my starred places ...
 * should be cleared out if i roll a new npub, but be restored if i login with
 * arkinox again"). The list builds before kept once per device goes to the
 * identity signed in when it is first read. Every change is written straight
 * back; a storage that cannot be written leaves the list working for this
 * visit.
 *
 * Two short-lived things ride along, neither of them stored:
 * - `removed`: the place just taken off from SAVED (terrain/SavedPlaces.tsx),
 *   kept whole for UNDO_MS so its row can say so with UNDO, as a removed
 *   saved chunk's does (store/starredChunks.ts). A place here is on this
 *   device only, so UNDO is the only way back.
 * - `selected`: the place whose star was tapped in the scene, while its
 *   card is open (StarredPlaceCard.tsx).
 */

import { create } from 'zustand'
import { addPlace, cleanNickname, cleanPlaces, isStarred, legacyPlaces, placeKey, removePlace, unionPlaces, withGlyph, type StarredPlace, type StarSpot } from '../lib/starred'
import { personalList } from './personalLists'
import type { RecentView } from '../lib/viewAt'
import { UNDO_MS, setPlaceTarget, useStarredChunks } from './starredChunks'
import { noteAdded, noteRemoved } from './listLedger'

type PlaceRef = Pick<RecentView, 'input' | 'plane'>

interface StarredState {
  places: StarredPlace[]
  /** Star a spot: it goes to the top of the list, replacing an earlier copy of the same place. */
  add: (spot: StarSpot, scaleExp?: number) => void
  /** Take a place off the list, matched on its text and plane. */
  remove: (entry: PlaceRef) => void
  /** Star the spot, or take it off when it is already starred. Says which happened. */
  toggle: (spot: StarSpot, scaleExp?: number) => 'added' | 'removed'
  /** Give a place a nickname, cleaned (cleanNickname); an empty one takes the nickname away. */
  rename: (entry: PlaceRef, typed: string) => void
  /** Keep a place's cairn with it: the cairn's event id (lib/starred.ts `glyph`); null takes it away. */
  setGlyph: (entry: PlaceRef, id: string | null) => void
  /** The place just taken off with UNDO offered (`removeUndoable`), until `until` (ms); null when there is none. */
  removed: { place: StarredPlace; until: number } | null
  /** Take a place off the list and keep it for UNDO for UNDO_MS. Returns whether one was taken. */
  removeUndoable: (entry: PlaceRef, now?: number) => boolean
  /** UNDO: the place just removed back as it was (its name, zoom and date). Returns whether one came back. */
  undoRemove: () => boolean
  /** UNDO's time is up: the removal holds. */
  expireUndo: (now?: number) => void
  /** The place whose scene star was tapped, or null. */
  selected: PlaceRef | null
  select: (entry: PlaceRef | null) => void
}

const find = (list: StarredPlace[], e: PlaceRef): StarredPlace | undefined =>
  list.find((p) => p.input === e.input && p.plane === e.plane)

export const STARRED_LIST = 'starred-places'

export const useStarred = create<StarredState>((set, get) => {
  const commit = (places: StarredPlace[]): void => {
    set({ places })
    starredList.save(places)
  }
  return {
    places: [],
    add: (spot, scaleExp) => {
      const place: StarredPlace = { input: spot.input, label: spot.label, plane: spot.plane, at: Date.now() }
      if (scaleExp !== undefined) place.scaleExp = scaleExp
      // A place's cairn is the place's, whenever it was starred: starred again, it keeps the one it had.
      const had = find(get().places, place)?.glyph
      const next = had ? withGlyph(place, had) : place
      commit(addPlace(get().places, next))
      // Kept as starred now, over any removal before (store/listLedger.ts: the player record on every device).
      noteAdded(STARRED_LIST, starredList.owner(), placeKey(next), next)
    },
    remove: (entry) => {
      commit(removePlace(get().places, entry))
      // Taken off for good, the moment it is (store/listLedger.ts): no later star, sync or full list brings it back.
      noteRemoved(STARRED_LIST, starredList.owner(), placeKey(entry))
      // The HUD target on a place that left the list ends, as a removed chunk's does: nothing would be left to switch it off.
      setPlaceTarget(placeKey(entry), false)
      const { selected } = get()
      if (selected && selected.input === entry.input && selected.plane === entry.plane) set({ selected: null })
    },
    toggle: (spot, scaleExp) => {
      if (isStarred(get().places, spot)) { get().remove(spot); return 'removed' }
      get().add(spot, scaleExp)
      return 'added'
    },
    rename: (entry, typed) => {
      const nickname = cleanNickname(typed)
      commit(get().places.map((p) => {
        if (p.input !== entry.input || p.plane !== entry.plane) return p
        const { nickname: _old, ...rest } = p
        return nickname ? { ...rest, nickname } : rest
      }))
    },
    setGlyph: (entry, id) => {
      const had = find(get().places, entry)
      if (!had) return
      const next = withGlyph(had, id)
      if (next.glyph === had.glyph) return
      commit(get().places.map((p) => (p === had ? next : p)))
    },
    removed: null,
    removeUndoable: (entry, now = Date.now()) => {
      const place = find(get().places, entry)
      if (!place) return false
      get().remove(place)
      set({ removed: { place, until: now + UNDO_MS } })
      return true
    },
    undoRemove: () => {
      const r = get().removed
      if (!r) return false
      set({ removed: null })
      if (find(get().places, r.place)) return false
      commit([...get().places, r.place].sort((a, b) => b.at - a.at))
      noteAdded(STARRED_LIST, starredList.owner(), placeKey(r.place), r.place)
      return true
    },
    expireUndo: (now = Date.now()) => {
      const r = get().removed
      if (r && now >= r.until) set({ removed: null })
    },
    selected: null,
    select: (entry) => set({ selected: entry ? { input: entry.input, plane: entry.plane } : null }),
  }
})

/** Whose list the store shows now: an UNDO lasts across a re-read of the same identity's list, never a switch. */
let shownOwner = ''

/** The list of an identity put on screen: read from the device, or arrived from another one. */
export function showPlaces(places: StarredPlace[], owner: string): void {
  const { selected, removed } = useStarred.getState()
  // Another identity's list: the last one's UNDO is not for it. The same identity's list read again (another tab, a
  // reload of the stored list) keeps it (review of #1095).
  const same = owner === shownOwner
  shownOwner = owner
  // A place that was the HUD target and is gone from the list (removed on another device): its target goes with it.
  const target = useStarredChunks.getState().place
  if (target && !places.some((p) => placeKey(p) === target)) setPlaceTarget(target, false)
  useStarred.setState({
    places,
    removed: same ? removed : null,
    selected: selected && find(places, selected) ? selected : null,
  })
}

/**
 * Whose list is shown follows the identity (store/personalStart.ts). A
 * card stays up only while its place is on the list
 * shown, so a switch closes the old identity's, and drops its UNDO.
 */
export const starredList = personalList<StarredPlace[]>({
  name: STARRED_LIST,
  legacy: legacyPlaces,
  clean: cleanPlaces,
  empty: [],
  merge: unionPlaces,
  show: showPlaces,
})
