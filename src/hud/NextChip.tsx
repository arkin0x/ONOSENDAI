/**
 * NextChip.tsx - NEXT: the milestone ladder's goal now, at the top of the top-left chip stack (MILESTONE-LADDER-2026-12-11
 * part 3, decisions 9 and 11; the rungs are lib/ladder/rungs.ts, the record store/useLadder.ts).
 *
 * WHAT IT SHOWS. A lucide Award and the goal's name in white, nothing else: no sentence, no instruction, no count (owner
 * rule: no instruction text in the HUD). What counts is one line in the BADGES panel, which a tap opens.
 *
 * WHERE. Right under the status row, in its group (App.tsx; hud/InstrumentStack.tsx), above the notice line: the
 * stack's first line under the row, which a notice coming or going never moves. It folds away with the row and the other
 * chips under the fold arrow. Its width is the longest rung name's, reserved, so nothing moves when the name changes.
 *
 * THE MOMENT. A rung earned with the chip on screen: its name decodes into the next rung's (lib/decode.ts decodeText,
 * as KEY FOUND's words resolve), the line flaring once. No toast, nothing near the reticle. Under reduced motion the
 * new name is simply there. A screen reader hears the badge earned and the next goal.
 *
 * HIDDEN in the tutorial (it keeps the chips its steps name: decision 10 is open), the /demo tour, BUILD, region mode
 * and a game; on TV and in the no-HUD mode the whole stack is. Once every rung is earned it is gone for good.
 */

import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { Award } from 'lucide-react'
import { decodeText, seedOf, TEXT_DECODE_MS } from '../lib/decode'
import { currentRung } from '../lib/ladder/ladder'
import { endLadderDecode, ladderRungs, useLadder } from '../store/useLadder'
import { useTutorial } from '../store/useTutorial'
import { useDemo } from '../store/useDemo'
import { useBuilder } from '../store/useBuilder'
import { useRegion } from '../store/useRegion'
import { useGame } from '../store/useGame'
import { useReducedMotion } from '../hooks/useReducedMotion'
import { openBadgesPanel } from './badgesOpen'

/** How often a frame of glyphs is drawn while decoding, ms (as the find ceremony's). */
const FRAME_MS = 40

/** The next frame, or a sixtieth of a second where there are no frames (a test). */
function nextFrame(cb: () => void): void {
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => cb())
  else setTimeout(cb, 16)
}

/** The widest name, in characters: the chip's reserved width. */
export const nameWidth = (): number => Math.max(...ladderRungs().map((r) => r.title.length))

/** Whether the NEXT chip stands aside now (see HIDDEN above). */
export function useNextChipAway(): boolean {
  const tutorial = useTutorial((s) => s.active)
  const touring = useDemo((s) => s.active)
  const building = useBuilder((s) => s.active)
  const regionOn = useRegion((s) => s.active)
  const inGame = useGame((s) => s.session !== null)
  return tutorial || touring || building || regionOn || inGame
}

export function NextChip(): JSX.Element | null {
  const owner = useLadder((s) => s.owner)
  const progress = useLadder((s) => s.progress)
  const decode = useLadder((s) => s.decode)
  const away = useNextChipAway()
  const reduced = useReducedMotion()
  const rungs = ladderRungs()
  const goal = currentRung(rungs, progress)
  const [frame, setFrame] = useState(0)
  const [heard, setHeard] = useState('')
  const lastHeard = useRef<number | null>(null)

  // The decode, while one is under way for the goal on screen: frames about twenty-five times a second, then it rests.
  const playing = !!decode && !reduced && decode.to === (goal?.id ?? null)
  useEffect(() => {
    if (!decode) return
    if (lastHeard.current !== decode.at) {
      lastHeard.current = decode.at
      const earned = rungs.find((r) => r.id === decode.from)
      setHeard(earned ? `Badge earned: ${earned.title}.${goal ? ` Next: ${goal.title}.` : ''}` : '')
    }
    if (!playing) { endLadderDecode(); return }
    let live = true
    let last = 0
    const tick = (): void => {
      if (!live) return
      const t = performance.now()
      if (t - decode.at >= TEXT_DECODE_MS) { endLadderDecode(); return }
      if (t - last >= FRAME_MS) { last = t; setFrame((f) => f + 1) }
      nextFrame(tick)
    }
    nextFrame(tick)
    return () => { live = false }
  }, [decode, playing, goal, rungs])

  if (!owner || !goal || away) return null
  const t = playing && decode ? (performance.now() - decode.at) / TEXT_DECODE_MS : 1
  const shown = t >= 1 ? goal.title : decodeText(goal.title, t, seedOf(goal.id), frame)
  return (
    <button
      type="button"
      className={`nextchip chamfered${playing ? ' is-decoding' : ''}`}
      style={{ '--next-ch': nameWidth() } as CSSProperties}
      onClick={() => openBadgesPanel()}
      title={`Next badge: ${goal.title}`}
      aria-label={`Next badge: ${goal.title}. Opens BADGES.`}
    >
      <Award className="nextchip__mark" size={15} strokeWidth={2.25} aria-hidden />
      <span className="nextchip__name" aria-hidden>{shown}</span>
      <span className="sr-only" role="status">{heard}</span>
    </button>
  )
}
