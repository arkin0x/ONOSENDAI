/**
 * BadgeMedal.tsx - a badge's picture: the BADGES rows in the Bag (hud/BadgesPanel.tsx, 36px) and the NEXT card
 * (hud/NextChip.tsx, 64px).
 *
 * The picture is the rung's own `art` (lib/ladder/rungs.ts; the approved flat pictograms, lib/ladder/badgeArt.ts): a
 * whole badge with its frame drawn in, so it stands on its own, unframed here. Earned and the goal show it in full. A
 * rung further on shows it locked: at half light in greyscale (option B, the default), or the shared padlock badge
 * (option A, lib/ladder/badgeArt.ts LOCKED_LOOK). A rung with no art falls back to the lucide Award in the house's
 * chamfered medal (gold once earned, the house cyan while it is the goal) and a lock further on.
 */

import { Award, Lock } from 'lucide-react'
import type { LadderRung } from '../lib/ladder/rungs'
import { LOCKED_LOOK, lockedArtUrl } from '../lib/ladder/badgeArt'

export type MedalState = 'earned' | 'goal' | 'later'

/** The medal's two sizes in px: a BADGES row's, and the NEXT card's. */
const BOX: Record<'row' | 'card', number> = { row: 36, card: 64 }
/** The lucide fallback's size inside the chamfered medal. */
const ICON: Record<'row' | 'card', number> = { row: 20, card: 34 }

export function BadgeMedal({ rung, state, size = 'row' }: { rung: LadderRung; state: MedalState; size?: 'row' | 'card' }): JSX.Element {
  const Art = rung.art
  if (Art) {
    const locked = state === 'later'
    const padlock = locked && LOCKED_LOOK === 'padlock' ? lockedArtUrl() : null
    return (
      <span className={`badges__medal badges__medal--${size} badges__medal--art`} data-art="own" data-state={state} aria-hidden>
        {padlock
          ? <img src={padlock} width={BOX[size]} height={BOX[size]} className="badges__art" alt="" draggable={false} />
          : <Art size={BOX[size]} className={`badges__art${locked ? ' badges__art--locked' : ''}`} />}
      </span>
    )
  }
  return (
    <span className={`badges__medal badges__medal--${size} chamfered`} data-art="none" data-state={state} aria-hidden>
      {state === 'later'
        ? <Lock size={size === 'card' ? 26 : 16} strokeWidth={2} />
        : <Award size={ICON[size]} strokeWidth={2} />}
    </span>
  )
}
