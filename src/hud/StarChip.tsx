/**
 * StarChip.tsx - the star that stands where the folded CHAT chip sits
 * whenever the spot at the center of the screen is not your avatar
 * (lib/starred.ts starSpot says which spot that is).
 *
 * Pressing it opens SAVED on PLACES (terrain/SavedChunks.tsx), whose action
 * at the top is SAVE THIS COORD for that spot, and REMOVE THIS COORD once it
 * is saved (owner, 2026-12-03: one sheet for saved chunks and saved
 * coordinates, from either star). Filled while the spot is already starred.
 */

import { Star } from 'lucide-react'
import { useCyberspace } from '../store/useCyberspace'
import { useStarred } from '../store/useStarred'
import { isStarred, placeName, starSpot } from '../lib/starred'
import { openSaved } from '../terrain/savedChunksUi'

export function StarChip({ guardRef }: { guardRef?: (el: HTMLElement | null) => void } = {}): JSX.Element | null {
  // A string, not the spot object: a fresh object on every store change would
  // re-render forever. The spot itself is read again from the state below.
  const spotKey = useCyberspace((s) => { const sp = starSpot(s); return sp ? `${sp.plane}|${sp.input}|${sp.label}` : '' })
  const places = useStarred((s) => s.places)
  if (!spotKey) return null
  const spot = starSpot(useCyberspace.getState())
  if (!spot) return null
  const starred = isStarred(places, spot)
  const name = placeName(places.find((p) => p.input === spot.input && p.plane === spot.plane) ?? spot)
  return (
    <button
      ref={guardRef}
      className={`chip chatdock__chip starchip chamfered ${starred ? 'is-starred' : ''}`}
      onClick={() => openSaved('places')}
      aria-label={starred ? `Saved: ${name}. Open your saved places` : `Save ${name}, or open your saved places`}
      title={starred ? 'Saved. Open SAVED' : 'SAVED: save this coord, or open your saved places and chunks'}
    >
      <Star className="starchip__glyph" size={13} strokeWidth={2.25} fill={starred ? 'currentColor' : 'none'} aria-hidden />
    </button>
  )
}
