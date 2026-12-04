/**
 * savedChunksUi.ts - whether SAVED is open, on which tab, and which saved
 * chunk it shows (terrain/SavedChunks.tsx draws it; store/starredChunks.ts
 * keeps the chunks, store/useStarred.ts the places).
 *
 * SAVED has two tabs (owner, 2026-12-03: "maybe it brings up the saved chunks
 * model and this model does double duty as a saved coordinate model as
 * well"): CHUNKS, the chunks you starred, and PLACES, the coordinates you
 * starred. MAIN's star (terrain/TerrainDock.tsx), T and G + Space open or
 * close it on the tab for where you are: PLACES when you are on a saved place,
 * else CHUNKS (owner, 2026-12-03: "If you are on a saved coord, the saved
 * modal should default to the coords tab"; terrain/savedHere.ts tabHere). The
 * star beside CHAT (hud/StarChip.tsx) opens PLACES. MINING's SAVED CHUNKS
 * button opens CHUNKS; the survey card's "Saved" line opens it at that chunk.
 * Nothing else is remembered between openings.
 */

import { create } from 'zustand'
import { useStarred } from '../store/useStarred'
import { tabHere } from './savedHere'

/** SAVED's two tabs. */
export type SavedTab = 'chunks' | 'places'

interface SavedChunksUi {
  open: boolean
  /** The saved chunk being viewed (its key), or null for the list. */
  view: string | null
  /** The tab shown. */
  tab: SavedTab
}

export const useSavedChunksUi = create<SavedChunksUi>(() => ({ open: false, view: null, tab: 'chunks' }))

/** Open SAVED on CHUNKS: the list, or one saved chunk's view. */
export function openSavedChunks(view: string | null = null): void {
  useSavedChunksUi.setState({ open: true, view, tab: 'chunks' })
}

/** Open SAVED on a tab, at its list. */
export function openSaved(tab: SavedTab): void {
  useSavedChunksUi.setState({ open: true, view: null, tab })
}

/** Show the other tab, at its list. */
export function showSavedTab(tab: SavedTab): void {
  useSavedChunksUi.setState({ tab, view: null })
}

/** Back from a saved chunk's view to the list. */
export function backToList(): void {
  useSavedChunksUi.setState({ view: null })
}

export function closeSavedChunks(): void {
  if (useSavedChunksUi.getState().open) useSavedChunksUi.setState({ open: false, view: null })
}

/** T, G + Space and MAIN's star: SAVED on the tab for where you are when it is closed (tabHere); closed when it is open. */
export function toggleSavedChunks(): void {
  if (useSavedChunksUi.getState().open) closeSavedChunks()
  else openSaved(tabHere(useStarred.getState().places))
}

/** A star: SAVED on `tab` when it is closed; closed when it is open. */
export function toggleSaved(tab: SavedTab): void {
  if (useSavedChunksUi.getState().open) closeSavedChunks()
  else openSaved(tab)
}
