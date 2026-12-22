/**
 * StarredPlaceCard.tsx - what a tap on a starred place's star in the scene
 * opens, the way a tap on a coin or a message opens that item: the place's
 * name, its plane, its coordinate and when it was starred, a field to rename
 * it, and two answers. VIEW looks at it, centered, at the zoom it was starred
 * at, the cursor coming along as with any VIEW. UNSTAR takes it off the list,
 * which takes its star out of the scene, and the card stays a moment to offer
 * UNDO, as SAVED's rows do (review of #1095). A tap outside the card, or
 * Escape, just closes it.
 */

import { useEffect, useState } from 'react'
import { axesLabel, NICKNAME_MAX, placeName, placePosition, sceneLabel, starredWhen, type StarredPlace } from '../lib/starred'
import { useCyberspace } from '../store/useCyberspace'
import { useStarred } from '../store/useStarred'
import { ConfirmModal } from './ConfirmModal'

/**
 * Look at a starred place: VIEW, at the zoom it was starred at. VIEWING says
 * its name, unless that name is only its axes (sceneLabel).
 */
export function viewStarred(place: StarredPlace): void {
  const position = placePosition(place.input)
  if (position) useCyberspace.getState().viewAt(position, place.plane, placeName(place), place.scaleExp, { named: sceneLabel(place) !== null })
}

export function StarredPlaceCard(): JSX.Element | null {
  const selected = useStarred((s) => s.selected)
  const place = useStarred((s) => (s.selected ? s.places.find((p) => p.input === s.selected!.input && p.plane === s.selected!.plane) : undefined))
  const [text, setText] = useState('')
  useEffect(() => { setText(place?.nickname ?? '') }, [place?.input, place?.plane, place?.nickname])
  // UNSTAR's place while its UNDO lasts: the card says it was removed, with UNDO and CLOSE, until the store lets it go.
  const [unstarred, setUnstarred] = useState<StarredPlace | null>(null)
  const removed = useStarred((s) => s.removed)
  const undoable = unstarred !== null && removed !== null && removed.place.input === unstarred.input && removed.place.plane === unstarred.plane
  useEffect(() => {
    if (!removed) return
    const t = setTimeout(() => useStarred.getState().expireUndo(), Math.max(0, removed.until - Date.now()))
    return () => clearTimeout(t)
  }, [removed])
  useEffect(() => { if (unstarred && !undoable) setUnstarred(null) }, [unstarred, undoable])

  if (undoable) {
    const gone = unstarred!
    const close = (): void => setUnstarred(null)
    return (
      <ConfirmModal
        cardClassName="starcard"
        title={`★ ${placeName(gone)}`}
        danger={false}
        confirmLabel="UNDO"
        cancelLabel="CLOSE"
        onConfirm={() => { useStarred.getState().undoRemove(); close() }}
        onCancel={close}
        onBackdrop={close}
        body={<p className="starcard__meta">Removed from your Starred Places.</p>}
      />
    )
  }
  if (!selected || !place) return null
  const close = (): void => useStarred.getState().select(null)
  const name = placeName(place)
  return (
    <ConfirmModal
      cardClassName="starcard"
      title={`★ ${name}`}
      danger={false}
      confirmLabel="VIEW"
      cancelLabel="UNSTAR"
      onConfirm={() => { viewStarred(place); close() }}
      onCancel={() => {
        if (useStarred.getState().removeUndoable(place)) setUnstarred(place)
      }}
      onBackdrop={close}
      body={(
        <>
          <p className="starcard__meta">
            A starred place in {place.plane === 0 ? 'dataspace' : 'ideaspace'}, starred {starredWhen(place.at, Date.now())}.
          </p>
          <p className="starcard__coord" title={place.input}>{axesLabel(place.input)}</p>
          <form
            className="starcard__rename"
            onSubmit={(e) => { e.preventDefault(); useStarred.getState().rename(place, text) }}
          >
            <span className="legend__label">Nickname</span>
            <span className="starname__row">
              <input
                className="avatars__input"
                value={text}
                onChange={(e) => setText(e.target.value)}
                maxLength={NICKNAME_MAX}
                placeholder={place.label}
                aria-label="Nickname"
                autoComplete="off"
                spellCheck={false}
                enterKeyHint="done"
              />
              <button className="avatars__go" type="submit" disabled={text.trim() === (place.nickname ?? '')}>SAVE</button>
            </span>
          </form>
        </>
      )}
    />
  )
}
