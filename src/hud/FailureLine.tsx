/**
 * FailureLine.tsx - a ride, a paid move or a key that did not happen: what happened, where your sats are, RESUME when
 * what you paid for only waits for you, and a ✕. Its words are the store's (store/useToast.ts `failure`).
 *
 * A card over the scene, never a line of the stack: it takes no room there, so nothing moves as it comes and goes, with
 * the chips folded or not. It stands under the arrow, or where that is on a control, the blueprint card or the middle of
 * the screen, in the nearest clear place (hud/cardPlace.ts). Until its ✕, or 30 s.
 */

import { useEffect, useMemo, useRef, type CSSProperties } from 'react'
import { TriangleAlert } from 'lucide-react'
import { cloudBusy, useCyberspace } from '../store/useCyberspace'
import { toastClockMs, useToast, type Failure } from '../store/useToast'
import { useCardPlace, type CardPlan, type CardSize } from './cardPlace'
import { ModalClose } from './ui/ModalClose'

/** How many lines `words` take, `wide` letters to a line. */
export function linesOf(words: string, wide: number): number {
  let lines = 1, at = 0
  for (const w of words.split(' ')) {
    if (at > 0 && at + 1 + w.length > wide) { lines++; at = w.length } else at += (at > 0 ? 1 : 0) + w.length
  }
  return lines
}

/** The card's box for its words, wide and narrow (.failurecard in styles.css: the letters, the lines, the room round them). */
export function failureSizes(f: Pick<Failure, 'label' | 'meta' | 'resume'>): CardSize[] {
  return [280, 236].map((w) => {
    const text = w - 79
    return { w, h: Math.max(46, 16 + 14 * linesOf(f.label, Math.floor(text / 6.7)) + 3 + 14 * linesOf(f.meta, Math.floor(text / 6.9)) + (f.resume ? 32 : 0)) }
  })
}

/** The move goes on: its route when that waits, else the paid move kept for where you stand. */
function resume(): void {
  useToast.getState().dismissFailure()
  const cs = useCyberspace.getState()
  if (cs.plan?.status === 'paused') cs.resumePlan()
  else if (!cloudBusy(cs)) void cs.resumeCloudJob(true)
}

export function FailureLine(): JSX.Element | null {
  const failure = useToast((s) => s.failure)
  const line = useRef<HTMLDivElement>(null)
  // The middle of the screen is kept clear outright.
  const plan = useMemo<CardPlan>(() => ({ sizes: failure ? failureSizes(failure) : [], middle: 28, yields: '.bp-unlock' }), [failure])
  useEffect(() => {
    useToast.setState({ cardOnPage: true })
    return () => useToast.setState({ cardOnPage: false })
  }, [])
  const { spot, dx, dy } = useCardPlace(line, failure !== null, plan)
  if (!failure) return null
  const size = plan.sizes[spot?.size ?? 0]!
  const moved = spot !== null && !spot.home
  return (
    <div ref={line} className={`failureline${moved ? ' is-moved' : ''}`} style={{ '--card-dx': `${dx}px`, '--card-dy': `${dy}px`, '--card-w': `${size.w}px`, '--card-h': `${size.h}px` } as CSSProperties}>
      <FailureCard key={failure.id} failure={failure} />
    </div>
  )
}

export function FailureCard({ failure }: { failure: Failure }): JSX.Element {
  const provider = useCyberspace((s) => s.cloud.provider)
  const ms = toastClockMs(failure)
  useEffect(() => {
    if (ms === null) return
    const timer = window.setTimeout(() => useToast.getState().dismissFailure(), ms)
    return () => window.clearTimeout(timer)
  }, [ms])
  return (
    <div className="failurecard hudplate chamfered" role="alert">
      {failure.mark === 'hosaka'
        ? <img className="failurecard__mark" src={provider?.logo ?? '/hosaka-mark.png'} alt="" width={308} height={334} decoding="async" />
        : <TriangleAlert className="failurecard__mark" size={18} strokeWidth={2} aria-hidden />}
      <div className="failurecard__text">
        <p className="failurecard__what">{failure.label}</p>
        <p className="failurecard__why">{failure.meta}</p>
        {failure.resume && <button className="failurecard__act chamfered" onClick={resume}>RESUME</button>}
      </div>
      <ModalClose onClose={() => useToast.getState().dismissFailure()} />
    </div>
  )
}
