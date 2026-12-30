/**
 * TrackLapHud.tsx - the test course's lap timer (scene/trackRide.ts, lib/track/lap.ts), while you ride it: the running
 * lap large, the last and the best under it, in the Hornet's own HUD style (Monaspace, white over the scene, its yellow
 * for a new best). No instruction text: the gate's lit line starts and ends a lap. Written straight onto the page a few
 * times a second, never through React. Display only: it takes no touch.
 */

import { useEffect, useRef, useState } from 'react'
import { History, Timer, Trophy } from 'lucide-react'
import { lapText } from '../lib/track/lap'
import { trackOn } from '../lib/track/switch'
import { trackLapNow } from '../scene/trackRide'
import { useShip } from '../store/useShip'
import './trackLapHud.css'

/** How often it is written, ms. */
const EVERY_MS = 50
/** How long a lap just finished shows lit, ms. */
const NEW_MS = 2500

export function TrackLapHud(): JSX.Element | null {
  const seated = useShip((s) => !!s.seated?.ground)
  const [riding, setRiding] = useState(false)
  const now = useRef<HTMLSpanElement>(null), last = useRef<HTMLSpanElement>(null), best = useRef<HTMLSpanElement>(null), box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!trackOn() || !seated) { setRiding(false); return }
    let wasLast: number | null = null, litAt = 0
    const write = (): void => {
      const l = trackLapNow()
      setRiding(l.riding)
      if (!l.riding) return
      const put = (el: HTMLSpanElement | null, t: string): void => { if (el && el.textContent !== t) el.textContent = t }
      put(now.current, lapText(l.now))
      put(last.current, lapText(l.last))
      put(best.current, lapText(l.best))
      if (l.last !== null && l.last !== wasLast) { wasLast = l.last; litAt = performance.now() }
      const lit = performance.now() - litAt < NEW_MS && wasLast !== null
      box.current?.classList.toggle('is-new', lit)
      box.current?.classList.toggle('is-best', lit && l.best === l.last)
      box.current?.classList.toggle('is-idle', l.now === null)
    }
    write()
    const id = setInterval(write, EVERY_MS)
    return () => clearInterval(id)
  }, [seated])
  if (!trackOn() || !seated || !riding) return null
  return (
    <div ref={box} className="track-lap chamfered is-idle" role="status" aria-label="Lap times" aria-live="off">
      <div className="track-lap__now"><Timer size={13} strokeWidth={2.25} aria-label="This lap" /><span ref={now}>-:--.--</span></div>
      <div className="track-lap__row">
        <span className="track-lap__last"><History size={11} strokeWidth={2.25} aria-label="Last lap" /><span ref={last}>-:--.--</span></span>
        <span className="track-lap__best"><Trophy size={11} strokeWidth={2.25} aria-label="Best lap" /><span ref={best}>-:--.--</span></span>
      </div>
    </div>
  )
}
