/**
 * TooFar.tsx: how a control that answers only where a thing is (store/onSite.ts)
 * says it does not: dimmed where it stands, and "Too far away" in place of a
 * line that is there already, since a phone shows no titles.
 */

import type { ReactNode } from 'react'
import type { Reach } from '../../store/onSite'

export const TOO_FAR = 'Too far away'

/** A control's title: why not when you are too far, else what it does. */
export const titleAt = (at: Reach, does: string): string => (at === 'away' ? TOO_FAR : does)

/** A line, or `far` in its place when you are too far. Both are laid out and one is shown, so it takes the same space either way. */
export function OrTooFar({ at, far = TOO_FAR, children }: { at: Reach; far?: ReactNode; children: ReactNode }): JSX.Element {
  const away = at === 'away'
  return <span className="ortoofar"><span data-off={away || undefined}>{children}</span><span data-off={!away || undefined}>{far}</span></span>
}
