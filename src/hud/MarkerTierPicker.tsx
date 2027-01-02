/**
 * MarkerTierPicker.tsx - the sizes on the Region Marker's placing card (hud/MarkerChip.tsx MarkerPlaceCard), the
 * owner's design of 2026-12-31: "when you pick a tier, I think we're going to need to zoom out to 3rd person and then to
 * the 2^x view and then outline it so the user sees the size. The pick interface can't go away during this, so they can
 * select other sizes to see it zoom to those."
 *
 * A row of the seven sizes, smallest first, each its marker's own picture (lib/marker/markerIcons.ts), its name and its
 * side. The Grid is chosen first. A size you hold no Marker big enough for stays in the row, dimmed with a lock, so the
 * bigger Markers are never hidden (owner, 2026-12-31: a Marker names its own tier or any smaller one). Tapping a size
 * chooses it, and the camera goes there (store/markerSurvey.ts): out of your eyes, up through the 2^x zoom until the
 * whole region is on screen, its outline drawn (scene/MarkerSurveyBox.tsx); another size goes from wherever the camera
 * is. The card never leaves while it does.
 *
 * Under the row, facts about the size chosen: its side; who can read the name it gives, public (amber, a globe) or
 * sealed (a lock), in the blueprint's READ BY words (owner, 2027-01-01: "somewhere here it should say that the amber
 * markers are public/globally visible"); for a public size (Lattice and
 * up, amber, as on the approved sheet) how long its proof takes on this device; the name the region has now, when it
 * has one you see, so you know you would be naming it over; and for a locked size, the Marker it needs. No instruction
 * text: facts only.
 */

import { Globe, Lock, Timer, Signpost } from 'lucide-react'
import { markerIconOf } from '../lib/marker/markerIcons'
import { isPublicTier, readByWords, tierLabelSide, tierName } from '../lib/marker/markerTiers'
import { cutTitle } from '../lib/marker/markerEntry'

/** One size as the card offers it. */
export interface TierChoice {
  tier: number
  /** Whether you can place this size here now: a free Marker of this size or bigger, or yours of this size standing in this region. */
  open: boolean
  /** The name this size's region has now, as you see it, or null. */
  named: string | null
  /** A public size's proof on this device: about how long, and whether a browser can make it at all. */
  proof: { seconds: number; browserCan: boolean } | null
}

/** A duration as the card says it: "about 5 s", "about 2 min", "about 13 h". */
export function aboutWords(seconds: number): string {
  if (seconds < 90) return `about ${Math.max(1, Math.round(seconds))} s`
  if (seconds < 90 * 60) return `about ${Math.round(seconds / 60)} min`
  return `about ${Math.round(seconds / 3600)} h`
}

/** The one line of facts under the row, for the size chosen. */
export function tierFacts(c: TierChoice): { line: string; reach: string; note: string | null; icon: 'lock' | 'timer' | 'name' | null } {
  const line = `${tierName(c.tier).toUpperCase()} · ${tierLabelSide(c.tier)} ON A SIDE`
  const reach = `${isPublicTier(c.tier) ? 'PUBLIC' : 'SEALED'} · ${readByWords(c.tier).replace(/\.$/, '').toUpperCase()}`
  if (!c.open) return { line, reach, note: `NEEDS A ${tierName(c.tier).toUpperCase()} REGION MARKER`, icon: 'lock' }
  if (c.proof && !c.proof.browserCan) return { line, reach, note: `PROOF OF WORK, DESKTOP ONLY, ${aboutWords(c.proof.seconds).toUpperCase()}`, icon: 'timer' }
  if (c.named) return { line, reach, note: `NOW ${cutTitle(c.named.toUpperCase(), 24)}`, icon: 'name' }
  if (c.proof) return { line, reach, note: `PROOF OF WORK, ${aboutWords(c.proof.seconds).toUpperCase()} ON THIS DEVICE`, icon: 'timer' }
  return { line, reach, note: null, icon: null }
}

export function MarkerTierPicker({ choices, chosen, onPick }: { choices: readonly TierChoice[]; chosen: number; onPick: (tier: number) => void }): JSX.Element {
  const c = choices.find((x) => x.tier === chosen) ?? choices[0]
  const facts = c ? tierFacts(c) : null
  return (
    <div className="markertiers">
      <div className="markertiers__row" role="radiogroup" aria-label="Size">
        {choices.map((x) => (
          <button
            key={x.tier}
            type="button"
            role="radio"
            aria-checked={x.tier === chosen}
            className={`markertier chamfered${x.tier === chosen ? ' is-on' : ''}${x.open ? '' : ' is-locked'}${isPublicTier(x.tier) ? ' is-public' : ''}`}
            onClick={() => onPick(x.tier)}
            title={`${tierName(x.tier)}, ${tierLabelSide(x.tier)} on a side`}
          >
            <img className="markertier__art" src={markerIconOf(x.tier)} alt="" aria-hidden draggable={false} />
            {!x.open && <Lock className="markertier__lock" size={10} strokeWidth={2.5} aria-hidden />}
            <span className="markertier__name">{tierName(x.tier).toUpperCase()}</span>
            <span className="markertier__side">{tierLabelSide(x.tier)}</span>
          </button>
        ))}
      </div>
      {facts && (
        <div className={`markertiers__facts${c && isPublicTier(c.tier) ? ' is-public' : ''}`} aria-live="polite">
          <span className="markertiers__line">{facts.line}</span>
          <span className="markertiers__reach">
            {c && isPublicTier(c.tier) ? <Globe size={10} strokeWidth={2.5} aria-hidden /> : <Lock size={10} strokeWidth={2.5} aria-hidden />}
            {facts.reach}
          </span>
          {/* Always the same height, so the card never moves as sizes are tried. */}
          <span className={`markertiers__note${facts.icon === 'lock' ? ' is-locked' : ''}`}>
            {facts.icon === 'lock' && <Lock size={10} strokeWidth={2.5} aria-hidden />}
            {facts.icon === 'timer' && <Timer size={10} strokeWidth={2.5} aria-hidden />}
            {facts.icon === 'name' && <Signpost size={10} strokeWidth={2.5} aria-hidden />}
            {facts.note ?? '\u00a0'}
          </span>
        </div>
      )}
    </div>
  )
}
