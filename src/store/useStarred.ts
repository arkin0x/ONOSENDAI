/**
 * useStarred.ts - the Starred Places list (lib/starred.ts), one identity's
 * own: a new or different identity starts with none, and each finds its own
 * again when it logs back in (owner ruling, 2026-11-19: "my starred places ...
 * should be cleared out if i roll a new npub, but be restored if i login with
 * arkinox again").
 *
 * SYNCED (owner, 2026-12-12: "wednesday: we should sync saved chunks and
 * coordinates"). The list is kept by store/starredChunks.ts, in the same
 * private record as your saved chunks, so every device signed in as you lists
 * the same places: local first, per identity, written with the saved chunks'
 * writes and under their limits, and nothing written in LOCAL, in the
 * tutorial or with sync off. This store is still the list the app draws, with
 * the same actions; `places` follows the record, so a place starred, renamed
 * or removed on another device shows here once a sync brings it.
 *
 * The places each identity kept on this device before (store/personalLists.ts
 * `starred-places`, and the device-wide list builds before that kept) are
 * read once more through `starredList` and folded into that identity's record
 * once (starredChunks.ts migratePlaces). That old list is never written or
 * deleted again (owner: never delete local data).
 *
 * BEFORE THE IDENTITY IS KNOWN. Until store/starredChunks.ts knows who is
 * signed in (the app still starting while the identity is already restored,
 * a signer still answering), a star is kept here (`unowned`), and folded into
 * the record of the identity that arrives, never replaced by that record's
 * list: a place that only exists here is never taken away by a read (the
 * owner's test of #1292, 2026-12-16: "starring doesn't sync"; a star made in
 * that moment vanished when the record arrived and was never written).
 *
 * Two short-lived things ride along, neither of them stored:
 * - `removed`: the place just taken off from SAVED (terrain/SavedPlaces.tsx),
 *   kept whole for UNDO_MS so its row can say so with UNDO, as a removed
 *   saved chunk's does (store/starredChunks.ts).
 * - `selected`: the place whose star was tapped in the scene, while its
 *   card is open (StarredPlaceCard.tsx).
 */

import { create } from 'zustand'
import { addPlace, cleanNickname, cleanPlaces, isStarred, legacyPlaces, removePlace, unionPlaces, type StarredPlace, type StarSpot } from '../lib/starred'
import { personalList } from './personalLists'
import type { RecentView } from '../lib/viewAt'
import { UNDO_MS, keepsPlaces, migratePlaces, renamePlace, restorePlace, starPlace, unstarPlace, useStarredChunks } from './starredChunks'

type PlaceRef = Pick<RecentView, 'input' | 'plane'>

interface StarredState {
  places: StarredPlace[]
  /**
   * Star a spot: it goes to the top of the list, replacing an earlier copy of
   * the same place. False, with nothing changed, when the record it is synced
   * in has no room left for it (store/starredChunks.ts starPlaceWhy); callers
   * that only star may ignore it.
   */
  add: (spot: StarSpot, scaleExp?: number) => boolean
  /** Take a place off the list, matched on its text and plane. */
  remove: (entry: PlaceRef) => void
  /** Star the spot, or take it off when it is already starred. Says which happened ('full': not starred, no room left). */
  toggle: (spot: StarSpot, scaleExp?: number) => 'added' | 'removed' | 'full'
  /** Give a place a nickname, cleaned (cleanNickname); an empty one takes the nickname away. */
  rename: (entry: PlaceRef, typed: string) => void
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

/**
 * The places starred while the engine knew no identity (keepsPlaces false),
 * as this store shows them: folded into the record of the identity that
 * arrives (the subscription below). While nobody is known, this is the list.
 */
let unowned: StarredPlace[] = []

export const useStarred = create<StarredState>((set, get) => {
  /** Nobody known yet: the list here is the only copy, kept for the identity that arrives. */
  const keepHere = (places: StarredPlace[]): void => { unowned = places; set({ places }) }
  return {
    places: useStarredChunks.getState().places,
    add: (spot, scaleExp) => {
      const place: StarredPlace = { input: spot.input, label: spot.label, plane: spot.plane, at: Date.now() }
      if (scaleExp !== undefined) place.scaleExp = scaleExp
      // Kept in the record, which shows it here (the subscription below); no identity known yet: here, for the one that arrives.
      if (keepsPlaces()) return starPlace(place)
      // Newer than every place here, as the record makes it (starPlaceWhy), so the order is the same once folded in.
      const newest = get().places.reduce((m, p) => Math.max(m, p.at), -1)
      if (place.at <= newest) place.at = newest + 1
      keepHere(addPlace(get().places, place))
      return true
    },
    remove: (entry) => {
      if (keepsPlaces()) unstarPlace(entry)
      else keepHere(removePlace(get().places, entry))
      const { selected } = get()
      if (selected && selected.input === entry.input && selected.plane === entry.plane) set({ selected: null })
    },
    toggle: (spot, scaleExp) => {
      if (isStarred(get().places, spot)) { get().remove(spot); return 'removed' }
      return get().add(spot, scaleExp) ? 'added' : 'full'
    },
    rename: (entry, typed) => {
      const nickname = cleanNickname(typed)
      if (keepsPlaces()) { renamePlace(entry, nickname); return }
      keepHere(get().places.map((p) => {
        if (p.input !== entry.input || p.plane !== entry.plane) return p
        const { nickname: _old, ...rest } = p
        return nickname ? { ...rest, nickname } : rest
      }))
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
      if (keepsPlaces()) return restorePlace(r.place)
      keepHere([...get().places, r.place].sort((a, b) => b.at - a.at))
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
let shownOwner = useStarredChunks.getState().placesOwner

/**
 * The list follows the record (store/starredChunks.ts): a change here, in
 * another tab, or from another device, and a switch of identity. A card stays
 * up only while its place is on the list shown, so a switch closes the old
 * identity's, and drops its UNDO.
 */
useStarredChunks.subscribe((s, prev) => {
  if (s.places === prev.places && s.placesOwner === prev.placesOwner) return
  // The identity is known now: what was starred before it was is folded into its record, as it was (its date, zoom
  // and name), oldest first, before the record's list is shown, never dropped for it. Each fold shows itself (a
  // nested call of this); the list shown is then read afresh.
  if (s.placesOwner && unowned.length) {
    const held = unowned
    unowned = []
    for (const p of [...held].reverse()) restorePlace(p)
  }
  const { places, placesOwner } = useStarredChunks.getState()
  const { selected, removed } = useStarred.getState()
  // Another identity's list: the last one's UNDO is not for it. The same identity's list read again (another tab, a
  // sync) keeps it (review of #1095).
  const same = placesOwner === shownOwner
  shownOwner = placesOwner
  useStarred.setState({
    places,
    removed: same ? removed : null,
    selected: selected && find(places, selected) ? selected : null,
  })
})

/**
 * The places each identity kept on this device before they were synced, read
 * once more to fold them into its record (migratePlaces, once per identity).
 * Still a personal list so it is read for whoever is signed in
 * (store/personalStart.ts), and so the device-wide list builds before kept is
 * adopted as it always was; nothing here saves to it again, so it stays
 * exactly as it was left.
 */
export const starredList = personalList<StarredPlace[]>({
  name: STARRED_LIST,
  legacy: legacyPlaces,
  clean: cleanPlaces,
  empty: [],
  merge: unionPlaces,
  show: (places, owner) => { if (places.length) migratePlaces(owner, places) },
})
