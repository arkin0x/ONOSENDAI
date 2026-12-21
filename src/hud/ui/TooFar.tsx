/**
 * TooFar.tsx: how a control that answers only where a thing is (store/onSite.ts)
 * says it does not: dimmed where it stands, and the reason in place of a line
 * that is there already, since a phone shows no titles.
 */

import type { ReactNode } from 'react'
import type { Reach } from '../../store/onSite'

export const TOO_FAR = 'Too far away'
/** While your chain is on its way, so where you stand is not known yet. */
export const FINDING_YOU = 'Finding you'

/** A control's title: why it does not answer, else what it does. */
export const titleAt = (at: Reach, does: string): string => (at === 'away' ? TOO_FAR : at === 'reading' ? FINDING_YOU : does)

/**
 * A line, or why the control beside it does not answer, in its place. `why` draws the reason among words that stay.
 * All are laid out and one is shown, so it takes the same space in every state.
 */
export function OrTooFar({ at, why = (words) => words, children }: { at: Reach; why?: (words: string) => ReactNode; children: ReactNode }): JSX.Element {
  const off = (is: Reach): true | undefined => at !== is || undefined
  return <span className="ortoofar"><span data-off={off('here')}>{children}</span><span data-off={off('away')}>{why(TOO_FAR)}</span><span data-off={off('reading')}>{why(FINDING_YOU)}</span></span>
}
