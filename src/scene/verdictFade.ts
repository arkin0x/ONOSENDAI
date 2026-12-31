/**
 * verdictFade.ts - the fade of a proven break's move, kept up to date for an avatar (the curve: lib/verdictFade.ts).
 */

import { useEffect, useState } from 'react'
import { FADE_STEPS, VERDICT_FADE_MS, verdictFadeAt } from '../lib/verdictFade'

export { FADE_STEPS, verdictFadeAt }

/**
 * The fade now, stepped on a timer while it changes (FADE_STEPS a fade), so it needs no render loop and costs nothing
 * once done; 1 with no `startedAt`.
 */
export function useVerdictFade(mode: 'out' | 'in', startedAt: number | undefined): number {
  const [, redraw] = useState(0)
  const share = startedAt === undefined ? 1 : verdictFadeAt(mode, startedAt, Date.now())
  const done = startedAt === undefined || (mode === 'out' ? share <= 0 : share >= 1)
  useEffect(() => {
    if (done) return
    const t = setTimeout(() => redraw((n) => n + 1), VERDICT_FADE_MS / FADE_STEPS)
    return () => clearTimeout(t)
  })
  return share
}
