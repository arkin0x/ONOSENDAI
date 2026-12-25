/**
 * SavedPlaces.tsx - SAVED's PLACES tab and the one action at SAVED's top
 * (owner, 2026-12-03: "the star in the MAIN mode opens saved chunks, but in
 * view mode the star lets you bookmark a coordinate. We need to have both
 * things accessible"; terrain/SavedChunks.tsx draws the sheet).
 *
 * THE TWO ACTIONS AT THE TOP, in a band of their own above the tabs (owner,
 * 2026-12-19), side by side, half each (owner, 2026-12-03:
 * "the SAVE THIS CHUNK button should be 50%/50% with a SAVE THIS COORDINATE
 * button"), both always there, for where you are (terrain/savedActs.ts
 * hereOf: the spot at the center of the screen while it is off your avatar,
 * else the gibson you stand on):
 *   - SAVE THIS CHUNK, the chunk it is in, with its card as it is counted now
 *     (store/starredChunks.ts starChunkWhy, as the survey card's star).
 *     REMOVE THIS CHUNK once it is saved, with UNDO in its row.
 *   - SAVE THIS COORD, the coordinate itself; the new row then asks for a
 *     nickname in place. REMOVE THIS COORD once it is saved, with UNDO.
 *   Saving shows the tab it went to.
 *
 * THE PLACES, newest first, one fixed height each (a place with glyphs
 * taller by their strip), in CHUNKS' look: the
 * plane, the name (nickname, else the label it was starred under), when, and
 * on the right the arrow and how many chunks away (lib/terrain/starredChunk.ts
 * whereAt, from the live camera). The place where you are wears the gold
 * outline. Three actions on the right, TARGET, GLYPH then VIEW. TARGET (owner,
 * 2026-12-24) is a chunk's own button: the marker on screen at the coordinate,
 * with the distance, on and off; there is one target, so it takes a chunk's
 * off and a chunk's takes it off (store/starredChunks.ts). GLYPH (owner, 2026-12-19;
 * terrain/SavedGlyph.tsx) finds or makes the place's cairn, signed by a key of
 * its own and never by you, keeps it with the place, and shows its six glyphs
 * in a strip under the row (a tap on them copies their /G/ link) with a
 * picture to download; pressed again it hides the strip, and later shows the
 * same cairn again, never a new one. VIEW (owner, 2026-12-03; PLOT gone,
 * 2026-12-06: "Pressing the view button is what I wanted anyway and all you
 * have to do is hold hop to get there"; terrain/savedActs.ts): VIEW there, at
 * the zoom it was starred at, the cursor on it and HOP HERE ready (from MAIN,
 * VIEW opens as the bottom row's VIEW does, so the lit VIEW comes back). A
 * tap on the row renames it in place, as a chunk's row opens its view with
 * RENAME; in the rename row,
 * REMOVE (first, away from keep and cancel) takes it off the list, and its row
 * stays as one line with UNDO for a while, as a removed chunk's does. REMOVE
 * THIS COORD does the same. VIEW also puts the place at the top of RECENT and in
 * the View panel's field, as a tap in the POSITION panel's list does.
 */

import { useEffect, useState } from 'react'
import { Box, Check, MapPin, Trash2, Undo2, X } from 'lucide-react'
import { Chamfer } from '../hud/ui/Chamfer'
import { useCyberspace } from '../store/useCyberspace'
import { useStarred } from '../store/useStarred'
import { BRIEF_TOAST_MS, useToast } from '../store/useToast'
import { refreshSnapshot, setPlaceTarget, starChunkWhy, unstarChunk, useStarredChunks } from '../store/starredChunks'
import { NICKNAME_MAX, isStarred, placeKey, placeName, starredWhen, type StarredPlace } from '../lib/starred'
import { addRecentView, canonicalViewAt, parseViewAt } from '../lib/viewAt'
import { useViewDraft } from '../store/viewDraft'
import { chunkOf } from '../lib/terrain/coords'
import { snapshotOf, whereAt, type Facing, type Where } from '../lib/terrain/starredChunk'
import { cardFor } from './surveyCardState'
import { showSavedTab } from './savedChunksUi'
import { viewThere } from './savedActs'
import { hereOf, useHere } from './savedHere'
import { Arrow, GlyphAct, TargetAct, ViewAct, rowDistance } from './SavedChunks'
import { GlyphStrip, placeGlyphUrl, pressGlyphPlace, useGlyph } from './SavedGlyph'

type Head = { x: bigint; y: bigint; z: bigint }

const keyOf = placeKey

/** Where a saved place is from you, as a saved chunk's whereabouts are told. */
export function placeWhere(p: StarredPlace, head: Head, plane: number, facing?: Facing): Where | null {
  const t = parseViewAt(p.input, p.plane)
  if (!t) return null
  return whereAt(head, plane, t.position, chunkOf(t.position.x, t.position.y, t.position.z, p.plane), facing)
}

/**
 * VIEW: the place in VIEW, at the zoom it was starred at, the cursor on it and HOP HERE ready, as a tap on it in the
 * POSITION panel's STARRED PLACES goes: the place goes to the top of RECENT and into the panel's VIEW field. From
 * MAIN, VIEW opens as the bottom row's VIEW does (terrain/savedActs.ts viewThere).
 */
export function goToPlace(p: StarredPlace): boolean {
  const t = parseViewAt(p.input, p.plane)
  if (!t) return false
  const name = placeName(p)
  viewThere(t.position, t.plane, name, p.scaleExp ?? t.scaleExp, name !== t.label)
  useViewDraft.getState().setText(p.input)
  addRecentView({ input: canonicalViewAt(p.input), label: name, plane: t.plane })
  return true
}

/**
 * SAVED's top: SAVE THIS CHUNK and SAVE THIS COORD side by side, half each, both for where you are (hereOf). Each
 * reads REMOVE once what it saves is saved. `onAdded` hears a place just starred, for its nickname.
 */
export function SaveHere({ onAdded }: { onAdded: (key: string) => void }): JSX.Element {
  const here = useHere()
  const places = useStarred((s) => s.places)
  const entries = useStarredChunks((s) => s.entries)
  // The flare a save plays on its button: bumped so it plays again.
  const [flare, setFlare] = useState<{ on: 'chunk' | 'coord'; n: number } | null>(null)
  const flareOn = (on: 'chunk' | 'coord'): JSX.Element | null => (flare?.on === on ? <span key={flare.n} className="saved-here__flare" aria-hidden="true" /> : null)
  const play = (on: 'chunk' | 'coord'): void => setFlare((f) => ({ on, n: (f?.n ?? 0) + 1 }))

  const key = here.chunk
  const chunkSaved = entries.some((e) => e.c === key)
  const saveChunk = (): void => {
    showSavedTab('chunks')
    if (useStarredChunks.getState().entries.some((e) => e.c === key)) { unstarChunk(key); return }
    const why = starChunkWhy(key, undefined)
    if (why === 'full') { useToast.getState().show({ label: 'No room left in your saved chunks', meta: 'They fill one private record. Remove one to save this one.', mark: 'star', ms: BRIEF_TOAST_MS }); return }
    if (why === 'no-identity') { useToast.getState().show({ label: 'Sign in to save chunks', meta: 'A saved chunk is kept for the identity you are signed in as.', mark: 'star', ms: BRIEF_TOAST_MS }); return }
    play('chunk')
    // Its card as it is counted now, kept with the star once it is read (never a write to the relay by itself).
    void cardFor(key).then((c) => { if (c) refreshSnapshot(key, snapshotOf(c.card, c.at)) }, () => {})
  }

  const coordSaved = isStarred(places, here.spot)
  const saveCoord = (): void => {
    const now = hereOf().spot
    showSavedTab('places')
    // REMOVE THIS COORD leaves the row as one line with UNDO (a place here is on this device only, and the button was
    // SAVE a moment ago, so a double tap must not lose it).
    if (isStarred(useStarred.getState().places, now)) { useStarred.getState().removeUndoable(now); return }
    useStarred.getState().add(now, useCyberspace.getState().scaleExp)
    const name = placeName(useStarred.getState().places.find((p) => p.input === now.input && p.plane === now.plane) ?? now)
    play('coord')
    useToast.getState().show({ label: 'Added to your Starred Places', meta: name, mark: 'star', ms: BRIEF_TOAST_MS })
    onAdded(keyOf(now))
  }

  return (
    <div className="saved-heres" role="group" aria-label="Save where you are">
      <button type="button" className={`cham-btn saved-here${chunkSaved ? ' is-saved' : ''}`} onClick={saveChunk} aria-pressed={chunkSaved} title={chunkSaved ? 'Take this chunk off your saved chunks (UNDO follows)' : 'Save the chunk you are in, with its card'}>
        {/* The box (owner, 2026-12-19: "the icon for save this chunk should be a lucide-box icon"). */}
        <Box size={15} strokeWidth={2.25} aria-hidden />
        <span className="saved-here__words">{chunkSaved ? 'REMOVE THIS CHUNK' : 'SAVE THIS CHUNK'}</span>
        {flareOn('chunk')}
      </button>
      <button type="button" className={`cham-btn saved-here${coordSaved ? ' is-saved' : ''}`} onClick={saveCoord} aria-pressed={coordSaved} title={coordSaved ? 'Take this coordinate off your saved places (UNDO follows)' : `Save ${here.spot.label}`}>
        <MapPin size={15} strokeWidth={2.25} aria-hidden />
        <span className="saved-here__words">{coordSaved ? 'REMOVE THIS COORD' : 'SAVE THIS COORD'}</span>
        {flareOn('coord')}
      </button>
    </div>
  )
}

/**
 * One saved place: its row (a tap renames), GLYPH and VIEW in that order, and under them its glyphs once it has a
 * cairn (terrain/SavedGlyph.tsx). The row says its name and when it was saved; the shortened axes that stood under the
 * name are gone (owner, 2026-12-19: "the 3 sets of abbreviated numbers in the saved place row - this is useless,
 * remove it to free up space"). The whole coordinate is still the row's hover text.
 */
function PlaceRow({ p, w, here, when, targeted, onRename, onView, onGlyph, onTarget }: { p: StarredPlace; w: Where | null; here: boolean; when: string; targeted: boolean; onRename: () => void; onView: () => void; onGlyph: () => void; onTarget: () => void }): JSX.Element {
  const name = placeName(p)
  const url = placeGlyphUrl(p)
  const glyph = useGlyph(url)
  // The cairn kept with the place; LOCAL unless this device holds that very event and knows the canonical relay has it.
  const local = !!p.glyph && !(glyph.known?.event.id === p.glyph && glyph.known.published)
  // GLYPH shows and hides the strip; the cairn stays the place's either way.
  const shown = !!p.glyph && glyph.open
  return (
    <li className={`saved-item${shown ? ' has-glyph' : ''}`}>
      <button type="button" className={`saved-row saved-row--place${targeted ? ' is-guided' : ''}${here ? ' is-here' : ''}`} onClick={onRename} title={`${p.input}\nRename, or remove`} aria-label={`${name}: ${rowDistance(w)}. Rename or remove it`}>
        <Chamfer size={44}><MapPin size={20} strokeWidth={1.75} aria-hidden /></Chamfer>
        <span className="saved-row__text">
          <span className="saved-row__name">
            <span className={`plane plane--${p.plane} viewat__plane`}>{p.plane === 0 ? 'D' : 'I'}</span>
            <span className="saved-row__name-text">{name}</span>
          </span>
          <span className="saved-row__date">Saved {when}</span>
        </span>
        <span className="saved-row__where">
          <Arrow w={w} />
          <span className="saved-row__dist">{rowDistance(w)}</span>
        </span>
      </button>
      {/* TARGET, GLYPH, then VIEW, as on a chunk's row and with its very button (owner, 2026-12-24: "the saved places
          have an identical target button to the chunk target button"; 2026-12-19: "a GLYPH button left of the VIEW button"). */}
      <span className="saved-acts saved-acts--three">
        <TargetAct name={name} row on={targeted} onPress={onTarget} />
        <GlyphAct name={name} kept={!!p.glyph} open={shown} busy={glyph.busy} disabled={!url || (glyph.anyBusy && !glyph.open)} onPress={onGlyph} />
        <ViewAct name={name} row onPress={onView} />
      </span>
      {shown && p.glyph && <GlyphStrip id={p.glyph} local={local} name={name} />}
    </li>
  )
}

/** PLACES: your starred coordinates. `naming` is the row just starred, asking for its nickname. */
export function PlacesList({ head, plane, facing, naming, onNamed }: { head: Head; plane: number; facing: Facing; naming: string | null; onNamed: () => void }): JSX.Element {
  const places = useStarred((s) => s.places)
  const removed = useStarred((s) => s.removed)
  // The place set as the HUD TARGET (store/starredChunks.ts: one target, a chunk's or a place's).
  const target = useStarredChunks((s) => s.place)
  // The place where you are, outlined in gold (owner, 2026-12-03).
  const here = useHere().spot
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
    return <p className="saved-empty">No saved places yet. SAVE THIS COORD saves the gibson you stand on, or in VIEW the spot at the center of the screen.</p>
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
          <PlaceRow
            key={keyOf(p)}
            p={p}
            w={w}
            here={p.input === here.input && p.plane === here.plane}
            when={starredWhen(p.at, now)}
            targeted={target === keyOf(p)}
            onTarget={() => { settleNaming(); setPlaceTarget(keyOf(p), target !== keyOf(p)) }}
            onRename={() => { settleNaming(); setDraft(p.nickname ?? ''); setEditing(keyOf(p)) }}
            onView={() => { settleNaming(); goToPlace(p) }}
            onGlyph={() => { settleNaming(); void pressGlyphPlace(p) }}
          />
        )
      })}
    </ul>
  )
}
