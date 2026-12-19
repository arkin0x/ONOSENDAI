/**
 * savedHere.ts - where you are, for SAVED, and whether it is saved (owner, 2026-12-03: "The STAR button in MAIN
 * should only be yellow if the chunk you are in or the coordinate you are on is saved ... If you are on a saved
 * coord, the saved modal should default to the coords tab").
 *
 * WHERE YOU ARE (hereOf): the spot at the center of the screen while it is off your avatar (VIEW's cursor, the
 * view's focus), else the gibson you stand on. It is what SAVE THIS CHUNK and SAVE THIS COORD save, what a star
 * lights for, what SAVED outlines, and the tab SAVED opens on.
 *
 * One rule for every star that opens SAVED (MAIN's star, terrain/TerrainDock.tsx; VIEW's star): hereSaved, or the
 * hook useHereSaved, says whether to light it and which tab to open.
 *
 * Nothing here imports SAVED's own stores at run time (terrain/savedChunksUi.ts reads tabHere from here).
 */

import { isStarred, placeSpot, starSpot, type StarSource, type StarSpot, type StarredPlace } from '../lib/starred'
import { chunkKey, chunkOf } from '../lib/terrain/coords'
import { useCyberspace, ownStand } from '../store/useCyberspace'
import { useStarredChunks } from '../store/starredChunks'
import { useStarred } from '../store/useStarred'
import type { SavedTab } from './savedChunksUi'
import type { Position } from '../lib/space'

/** Where you are, for SAVED: the coordinate as a spot to star, and the chunk it is in. */
export interface Here {
  spot: StarSpot
  /** The chunk's key (lib/terrain/coords.ts chunkKey). */
  chunk: string
}

type HereSource = StarSource & { walking: boolean; standing?: Position | null }

/**
 * The spot at the center of the screen while it is off your avatar, else the gibson you stand on (WALK's while
 * walking). Cheap enough for a store selector: its text is made once per place (lib/starred.ts).
 */
export function hereSpot(s: HereSource = useCyberspace.getState()): StarSpot {
  return starSpot(s) ?? placeSpot(ownStand(s), s.headPlane)
}

/** hereSpot, and the chunk it is in. */
export function hereOf(s: HereSource = useCyberspace.getState()): Here {
  const spot = hereSpot(s)
  const p = spot.position
  return { spot, chunk: chunkKey(chunkOf(p.x, p.y, p.z, spot.plane)) }
}

/** The tab SAVED opens on by itself: PLACES when where you are is a saved place, else CHUNKS (owner, 2026-12-03). */
export function tabHere(places: readonly StarredPlace[], here: Here = hereOf()): SavedTab {
  return isStarred(places as StarredPlace[], here.spot) ? 'places' : 'chunks'
}

/** Whether where you are is saved, as a chunk, as a place, either (`saved`: light the star), and the tab to open. */
export interface HereSaved {
  saved: boolean
  chunk: boolean
  place: boolean
  tab: SavedTab
}

/** hereSaved's answer for where you are, the saved chunks' keys and the saved places. */
export function hereSaved(keys: ReadonlySet<string> = useStarredChunks.getState().keys, places: readonly StarredPlace[] = useStarred.getState().places, here: Here = hereOf()): HereSaved {
  const chunk = keys.has(here.chunk)
  const place = isStarred(places as StarredPlace[], here.spot)
  return { saved: chunk || place, chunk, place, tab: place ? 'places' : 'chunks' }
}

/** Where you are as SAVED reads it, read again whenever it moves. */
export function useHere(): Here {
  useCyberspace((s) => { const h = hereSpot(s); return `${h.plane}|${h.input}` })
  return hereOf(useCyberspace.getState())
}

/** hereSaved, live: again whenever where you are moves or a chunk or place is saved or removed. For a star's gold. */
export function useHereSaved(): HereSaved {
  const here = useHere()
  const keys = useStarredChunks((s) => s.keys)
  const places = useStarred((s) => s.places)
  return hereSaved(keys, places, here)
}
