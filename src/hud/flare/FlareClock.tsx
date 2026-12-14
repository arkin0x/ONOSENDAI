/**
 * FlareClock.tsx - a flare's time left as small mm:ss digits (lib/flare/
 * flareClock.ts), in the flare chip, its list and its notification.
 *
 * It ticks once a second by writing its own text, never through React, so
 * nothing else in the HUD draws again for it. No label: the digits alone,
 * and the time in the label for a reader.
 */

import { useEffect, useRef } from 'react'
import { flareClock } from '../../lib/flare/flareClock'

export function FlareClock({ expiresAt, className = '' }: { expiresAt: number; className?: string }): JSX.Element {
  const ref = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const tick = (): void => {
      const t = flareClock(expiresAt, Date.now())
      if (el.textContent !== t) el.textContent = t
    }
    tick()
    // On the second's turn, so the digits change with every other clock on the page.
    let timer: ReturnType<typeof setInterval> | null = null
    const start = setTimeout(() => { tick(); timer = setInterval(tick, 1000) }, 1000 - (Date.now() % 1000))
    return () => { clearTimeout(start); if (timer !== null) clearInterval(timer) }
  }, [expiresAt])
  return <span ref={ref} className={`flare-clock${className ? ` ${className}` : ''}`}>{flareClock(expiresAt, Date.now())}</span>
}
