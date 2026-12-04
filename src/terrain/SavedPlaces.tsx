/**
 * SavedPlaces.tsx - SAVED's PLACES tab and the one action at SAVED's top
 * (owner, 2026-12-03: "the star in the MAIN mode opens saved chunks, but in
 * view mode the star lets you bookmark a coordinate. We need to have both
 * things accessible"; terrain/SavedChunks.tsx draws the sheet).
 *
 * THE ACTION AT THE TOP changes with where you are:
 *   - MAIN (TERRAIN): SAVE THIS CHUNK, the chunk you stand in, with its card
 *     as it is counted now (store/starredChunks.ts starChunkWhy, as the survey
 *     card's star). REMOVE THIS CHUNK once it is saved, with UNDO in its row.
 *   - Anywhere else: SAVE THIS COORD, the spot at the center of the screen
 *     (lib/starred.ts starSpot: the cursor, or the view's focus), as the star
 *     beside CHAT did; the new row then asks for a nickname in place.
 *     REMOVE THIS COORD once it is saved. Dim, saying why, while the spot is
 *     your avatar.
 *   Saving shows the tab it went to.
 *
 * THE PLACES, newest first, one fixed height each, in CHUNKS' look: the
 * plane, the name (nickname, else the label it was starred under), when, and
 * on the right the arrow and how many chunks away (lib/terrain/starredChunk.ts
 * whereAt, from the live camera). Two actions on the right, as a chunk's GO
 * and TARGET (owner, 2026-12-03: "GO/plot for places"): GO is VIEW there, at
 * the zoom it was starred at (from MAIN, VIEW opens as the bottom row's VIEW
 * does, so the lit VIEW comes back); PLOT sets GOAL there (store/useGoal.ts
 * planTo), as NAVIGATE does for a chunk. A tap on the row renames it in
 * place, as a chunk's row opens its view with RENAME; in the rename row,
 * REMOVE (first, away from keep and cancel) takes it off the list, and its row
 * stays as one line with UNDO for a while, as a removed chunk's does. REMOVE
 * THIS COORD does the same. GO also puts the place at the top of RECENT and in
 * the View panel's field, as a tap in the POSITION panel's list does.
 */

import { useEffect, useState } from 'react'
import { Check, Eye, MapPin, Navigation, Star, Trash2, Undo2, X } from 'lucide-react'
import type { Plane } from 'cyberspace-core'
import { Chamfer } from '../hud/ui/Chamfer'
import { leaveModals } from '../hud/modalStack'
import { useCyberspace } from '../store/useCyberspace'
import { useGoal } from '../store/useGoal'
import { useStarred } from '../store/useStarred'
import { useTerrain } from '../store/useTerrain'
import { useBuilder } from '../store/useBuilder'
import { BRIEF_TOAST_MS, useToast } from '../store/useToast'
import { refreshSnapshot, starChunkWhy, unstarChunk, useStarredChunks } from '../store/starredChunks'
import { currentPadMode } from '../store/padMode'
import { openViewAt } from '../store/viewToggle'
import { NICKNAME_MAX, isStarred, placeName, starSpot, starredWhen, type StarredPlace } from '../lib/starred'
import { addRecentView, canonicalViewAt, parseViewAt } from '../lib/viewAt'
import { useViewDraft } from '../store/viewDraft'
import { chunkKey, chunkOf } from '../lib/terrain/coords'
import { snapshotOf, whereAt, type Facing, type Where } from '../lib/terrain/starredChunk'
import { cardFor } from './surveyCard'
import { closeSavedChunks, showSavedTab } from './savedChunksUi'
import { Arrow, rowDistance } from './SavedChunks'

type Head = { x: bigint; y: bigint; z: bigint }

const keyOf = (p: Pick<StarredPlace, 'plane' | 'input'>): string => `${p.plane}:${p.input}`

/** Where a saved place is from you, as a saved chunk's whereabouts are told. */
export function placeWhere(p: StarredPlace, head: Head, plane: number, facing?: Facing): Where | null {
  const t = parseViewAt(p.input, p.plane)
  if (!t) return null
  return whereAt(head, plane, t.position, chunkOf(t.position.x, t.position.y, t.position.z, p.plane), facing)
}

/** Which save the top action makes: the chunk you stand in (MAIN), or the spot at the center of the screen. */
export function saveContext(): 'chunk' | 'coord' {
  return currentPadMode() === 'terrain' ? 'chunk' : 'coord'
}

/**
 * GO: VIEW the place, at the zoom it was starred at, as a tap on it in the POSITION panel's STARRED PLACES goes: the
 * place goes to the top of RECENT and into the panel's VIEW field. From MAIN, VIEW opens as the bottom row's VIEW
 * does (store/viewToggle.ts openViewAt).
 */
export function goToPlace(p: StarredPlace): boolean {
  const t = parseViewAt(p.input, p.plane)
  if (!t) return false
  closeSavedChunks()
  leaveModals()
  const name = placeName(p)
  openViewAt(t.position, t.plane, name, p.scaleExp ?? t.scaleExp, { named: name !== t.label })
  useViewDraft.getState().setText(p.input)
  addRecentView({ input: canonicalViewAt(p.input), label: name, plane: t.plane })
  return true
}

/** PLOT: GOAL there, signing nothing, as NAVIGATE does for a saved chunk. */
export function plotPlace(p: StarredPlace): boolean {
  const t = parseViewAt(p.input, p.plane)
  if (!t) return false
  closeSavedChunks()
  leaveModals()
  useGoal.getState().planTo(t.position, p.plane as Plane, placeName(p))
  return true
}

/** The action at SAVED's top. `onAdded` hears a place just starred, for its nickname. */
export function SaveHere({ head, plane, onAdded }: { head: Head; plane: number; onAdded: (key: string) => void }): JSX.Element {
  // Read again on every change that moves what it would save.
  useTerrain((s) => s.active)
  useBuilder((s) => s.active)
  const spotKey = useCyberspace((s) => { const sp = starSpot(s); return sp ? `${sp.plane}|${sp.input}` : '' })
  useCyberspace((s) => s.focus)
  const places = useStarred((s) => s.places)
  const entries = useStarredChunks((s) => s.entries)
  // The flare a save plays on the button (the star beside CHAT's, before SAVED): bumped so it plays again.
  const [flare, setFlare] = useState(0)
  const ctx = saveContext()
  const flareEl = flare > 0 ? <span key={flare} className="saved-here__flare" aria-hidden="true" /> : null

  if (ctx === 'chunk') {
    const key = chunkKey(chunkOf(head.x, head.y, head.z, plane))
    const saved = entries.some((e) => e.c === key)
    const press = (): void => {
      showSavedTab('chunks')
      if (saved) { unstarChunk(key); return }
      const why = starChunkWhy(key, undefined)
      if (why === 'full') { useToast.getState().show({ label: 'No room left in your saved chunks', meta: 'They fill one private record. Remove one to save this one.', mark: 'star', ms: BRIEF_TOAST_MS }); return }
      if (why === 'no-identity') { useToast.getState().show({ label: 'Sign in to save chunks', meta: 'A saved chunk is kept for the identity you are signed in as.', mark: 'star', ms: BRIEF_TOAST_MS }); return }
      setFlare((n) => n + 1)
      // Its card as it is counted now, kept with the star once it is read (never a write to the relay by itself).
      void cardFor(key).then((c) => { if (c) refreshSnapshot(key, snapshotOf(c.card, c.at)) }, () => {})
    }
    return (
      <button type="button" className={`cham-btn saved-here${saved ? ' is-saved' : ''}`} onClick={press} aria-pressed={saved}>
        <Star size={16} strokeWidth={2.25} fill={saved ? 'currentColor' : 'none'} aria-hidden />
        <span className="saved-here__words">{saved ? 'REMOVE THIS CHUNK' : 'SAVE THIS CHUNK'}</span>
        {flareEl}
      </button>
    )
  }

  const spot = spotKey ? starSpot(useCyberspace.getState()) : null
  const saved = !!spot && isStarred(places, spot)
  const press = (): void => {
    const now = starSpot(useCyberspace.getState())
    if (!now) return
    showSavedTab('places')
    // REMOVE THIS COORD leaves the row as one line with UNDO (a place here is on this device only, and the button was
    // SAVE a moment ago, so a double tap must not lose it).
    if (isStarred(useStarred.getState().places, now)) { useStarred.getState().removeUndoable(now); return }
    useStarred.getState().add(now, useCyberspace.getState().scaleExp)
    const name = placeName(useStarred.getState().places.find((p) => p.input === now.input && p.plane === now.plane) ?? now)
    setFlare((n) => n + 1)
    useToast.getState().show({ label: 'Added to your Starred Places', meta: name, mark: 'star', ms: BRIEF_TOAST_MS })
    onAdded(keyOf(now))
  }
  return (
    <button
      type="button"
      className={`cham-btn saved-here${saved ? ' is-saved' : ''}`}
      onClick={press}
      disabled={!spot}
      aria-pressed={saved}
      title={spot ? spot.label : 'Move the cursor or the view off your avatar, then save the coord at the center of the screen'}
    >
      <Star size={16} strokeWidth={2.25} fill={saved ? 'currentColor' : 'none'} aria-hidden />
      <span className="saved-here__words">{saved ? 'REMOVE THIS COORD' : 'SAVE THIS COORD'}</span>
      {!spot && <span className="saved-here__why">Move the cursor off your avatar first</span>}
      {flareEl}
    </button>
  )
}

/** PLACES: your starred coordinates. `naming` is the row just starred, asking for its nickname. */
export function PlacesList({ head, plane, facing, naming, onNamed }: { head: Head; plane: number; facing: Facing; naming: string | null; onNamed: () => void }): JSX.Element {
  const places = useStarred((s) => s.places)
  const removed = useStarred((s) => s.removed)
  const [editing, setEditing] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  // A place just saved asks for its nickname: a rename already open closes first, so the new row is the one asked.
  useEffect(() => { if (naming) { setEditing(null); setDraft('') } }, [naming])
  // UNDO goes once its time is up; the removal holds.
  useEffect(() => {
    if (!removed) return
    const t = setTimeout(() => useStarred.getState().expireUndo(), Math.max(0, removed.until - Date.now()))
    return () => clearTimeout(t)
  }, [removed])
  const now = Date.now()
  const renaming = naming ?? editing
  if (places.length === 0 && !removed) {
    return <p className="saved-empty">No saved places yet. Move the cursor or the view off your avatar, then press SAVE THIS COORD.</p>
  }
  const stop = (): void => { setEditing(null); setDraft(''); onNamed() }
  // A tap on another row while a just-saved place asks for its nickname: the prompt closes, keeping what was typed,
  // and the tap does what it says (review of #1095).
  const settleNaming = (): void => {
    if (!naming) return
    const asked = places.find((q) => keyOf(q) === naming)
    if (asked && draft.trim()) useStarred.getState().rename(asked, draft)
    stop()
  }
  // The place just removed stays where it was, as one line with UNDO, as a removed chunk's row does.
  const rows: Array<{ p: StarredPlace; gone: boolean }> = places.map((p) => ({ p, gone: false }))
  if (removed && !places.some((p) => keyOf(p) === keyOf(removed.place))) {
    rows.push({ p: removed.place, gone: true })
    rows.sort((a, b) => b.p.at - a.p.at)
  }
  return (
    <ul className="saved-list">
      {rows.map(({ p, gone }) => {
        if (gone) {
          return (
            <li key={`gone:${keyOf(p)}`}>
              <div className="saved-row saved-row--removed" role="status">
                <span className="saved-row__removed-words">Removed {placeName(p)}</span>
                <button type="button" className="cham-btn saved-undo" onClick={() => useStarred.getState().undoRemove()}><Undo2 size={13} strokeWidth={2.25} aria-hidden />UNDO</button>
              </div>
            </li>
          )
        }
        const name = placeName(p)
        const w = placeWhere(p, head, plane, facing)
        if (renaming === keyOf(p)) {
          const save = (): void => { useStarred.getState().rename(p, draft); stop() }
          return (
            <li key={keyOf(p)}>
              <form className="saved-row saved-row--edit" onSubmit={(ev) => { ev.preventDefault(); save() }}>
                {/* REMOVE first, away from keep and cancel; the row it leaves offers UNDO. */}
                <button type="button" className="cham-btn saved-act saved-act--row saved-act--remove" aria-label={`Remove ${name} from your saved places`} title="Remove it from your saved places (UNDO follows)" onClick={() => { useStarred.getState().removeUndoable(p); stop() }}><Trash2 size={16} strokeWidth={2.25} aria-hidden /></button>
                <input
                  className="saved-rename__input"
                  value={draft}
                  onChange={(ev) => setDraft(ev.target.value)}
                  onKeyDown={(ev) => { if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); stop() } }}
                  maxLength={NICKNAME_MAX}
                  placeholder={naming === keyOf(p) ? 'Nickname (optional)' : p.label}
                  aria-label={`Nickname for ${name}`}
                  autoComplete="off"
                  spellCheck={false}
                  enterKeyHint="done"
                  autoFocus
                />
                <button type="submit" className="cham-btn saved-act saved-act--row" aria-label="Keep this name" title="Keep this name"><Check size={16} strokeWidth={2.5} aria-hidden /></button>
                <button type="button" className="cham-btn saved-act saved-act--row" aria-label="Leave the name as it was" title="Leave the name as it was" onClick={stop}><X size={16} strokeWidth={2.5} aria-hidden /></button>
              </form>
            </li>
          )
        }
        return (
          <li key={keyOf(p)} className="saved-item">
            <button type="button" className="saved-row" onClick={() => { settleNaming(); setDraft(p.nickname ?? ''); setEditing(keyOf(p)) }} title={`${p.input}\nRename, or remove`} aria-label={`${name}: ${rowDistance(w)}. Rename or remove it`}>
              <Chamfer size={44}><MapPin size={20} strokeWidth={1.75} aria-hidden /></Chamfer>
              <span className="saved-row__text">
                <span className="saved-row__name">
                  <span className={`plane plane--${p.plane} viewat__plane`}>{p.plane === 0 ? 'D' : 'I'}</span>
                  <span className="saved-row__name-text">{name}</span>
                </span>
                <span className="saved-row__sub">{name !== p.label ? p.label : p.input}</span>
                <span className="saved-row__date">Saved {starredWhen(p.at, now)}</span>
              </span>
              <span className="saved-row__where">
                <Arrow w={w} />
                <span className="saved-row__dist">{rowDistance(w)}</span>
              </span>
            </button>
            <span className="saved-acts">
              <button type="button" className="cham-btn saved-act saved-act--row" onClick={() => { settleNaming(); goToPlace(p) }} aria-label={`Go to ${name} in VIEW`} title="GO: VIEW there, at the zoom it was saved at">
                <Eye size={16} strokeWidth={2.25} aria-hidden /><span className="saved-act__word">GO</span>
              </button>
              <button type="button" className="cham-btn saved-act saved-act--row" onClick={() => { settleNaming(); plotPlace(p) }} aria-label={`Plot a way to ${name}`} title="PLOT: set GOAL there">
                <Navigation size={16} strokeWidth={2.25} aria-hidden /><span className="saved-act__word">PLOT</span>
              </button>
            </span>
          </li>
        )
      })}
    </ul>
  )
}
