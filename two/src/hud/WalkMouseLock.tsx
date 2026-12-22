/**
 * WalkMouseLock.tsx - WALK captures the mouse on a desktop, as TERRAIN does
 * (owner, 2026-11-30: "Can we make WALK mode capture the mouse like Terrain
 * mode?"), through the same claim (hooks/useMouseLock.ts): the same enter
 * and exit, the same look as a drag on the scene, the same Esc.
 *
 * No cross and no dot: WALK keeps its screen clean (owner, 2026-11-30:
 * "WALK is more experiential and peaceful, not a work mode like TERRAIN").
 * So nothing is aimed while captured: a click frees the mouse and does
 * nothing else, and the pointer is back to tap a shard, a door or a chest as
 * ever; a tap on open scene takes the mouse again (App's scene tap,
 * recaptureOnTap). Nearby, the pad's keys (JUMP, DOWN and its GRAVITY face,
 * the plane, STOP) and every other key work captured or not.
 *
 * The hint is one calm line low in the middle that fades in and out: the
 * first capture says how to free the mouse, and a moment after it is freed
 * (or when the browser would not capture it) it says how to look again. Its
 * place is always kept, so nothing moves.
 *
 * Mounted always: the claim follows WALK (and steps aside while TERRAIN's
 * own claim is on), never a menu or a modal, so closing one never captures
 * the mouse by itself; the next click on the scene does.
 */

import { useEffect, useRef, useState } from 'react'
import { Mouse } from 'lucide-react'
import { useCyberspace } from '../store/useCyberspace'
import { useTerrain } from '../store/useTerrain'
import { useTutorial } from '../store/useTutorial'
import { useWorkshop } from '../store/useWorkshop'
import { useGame } from '../store/useGame'
import { FREED_HINT, LOCKED_HINT, lockBusy, useMouseLock, useMouseLockClaim } from '../hooks/useMouseLock'

/** How long a hint stays before it fades, in milliseconds. */
export const WALK_LOCK_HINT_MS = 3200

/**
 * WALK's own reasons to leave the mouse free: a tutorial run (its boxes are
 * pressed), the workshop's bench, a game's world.
 */
export function walkLockBusy(): boolean {
  return useTutorial.getState().active || useWorkshop.getState().open || useGame.getState().session !== null
}

export function WalkMouseLock(): JSX.Element | null {
  const walking = useCyberspace((s) => s.walking)
  const terrain = useTerrain((s) => s.active)
  const on = walking && !terrain
  // The line's words, kept while it fades out, and whether it shows.
  const [hint, setHint] = useState<{ text: string; shown: boolean }>({ text: FREED_HINT, shown: false })
  const timer = useRef<number | undefined>(undefined)
  const hide = (): void => { window.clearTimeout(timer.current); setHint((h) => (h.shown ? { ...h, shown: false } : h)) }
  const show = (text: string): void => {
    setHint({ text, shown: true })
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(hide, WALK_LOCK_HINT_MS)
  }
  useMouseLockClaim(on, {
    busy: walkLockBusy,
    freeOnClick: true,
    onLocked: (first) => { if (first) show(LOCKED_HINT); else hide() },
  })
  const wanted = useMouseLock((s) => s.wanted)
  const locked = useMouseLock((s) => s.locked)
  // Freed (Esc, a click) or never captured: how to look again, unless a menu or a panel is what took the pointer.
  useEffect(() => {
    if (!on || !wanted || locked) return
    const t = window.setTimeout(() => { if (!useMouseLock.getState().locked && !lockBusy()) show(FREED_HINT) }, 250)
    return () => window.clearTimeout(t)
  }, [on, wanted, locked]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => window.clearTimeout(timer.current), [])
  if (!on || !wanted) return null
  return (
    <div className="walklock" role="status">
      <span className={`walklock__hint${hint.shown ? ' is-shown' : ''}`} aria-hidden={!hint.shown || undefined}>
        <Mouse size={12} strokeWidth={1.75} aria-hidden />
        {hint.text}
      </span>
    </div>
  )
}
