/**
 * NextChip.tsx - NEXT: the milestone ladder's goal now, left of the fold arrow under the top-left chip stack (MILESTONE-LADDER-2026-12-11
 * part 3; the rungs are lib/ladder/rungs.ts, the record store/useLadder.ts).
 *
 * WHAT IT SHOWS (owner, 2026-12-19: "I'd like the chip in the HUD to be a small "NEXT" chip with a blue dot"; then, on
 * the preview: "i want the next chip to be the same size vertically as the fold chip and I want the next chip to sit left
 * of the fold chip. the text should match the CHAIN text in size, color, etc. the blue dot should be on the top right like
 * the fold chip's dot when something is active"). The word NEXT on the fold arrow's plate (its height, its 6px chamfer,
 * the HUD plate's line and glass), in the CHAIN chip's letters (9px mono, 0.16em, white with the dark edge), and a small
 * blue diamond on its top right corner where the arrow carries its amber one. Nothing else: no name, no sentence, no
 * count (owner rule: no instruction text in the HUD). The diamond shows whenever the chip does, since the chip is only
 * there while a goal is. One fixed size whatever the goal is, so nothing moves when it changes.
 *
 * THE CARD ("Tapping it opens it up into a full goal detail: picture, name, directions, with a small button to "open
 * badges" which takes you to the badges spot"). A tap opens a compact card under the chip, laid over what is under it
 * (styles.css .hudpanel), as XOR BITS' grid is: the badge's picture (the rung's art, else the Award in the house cyan),
 * its name, its directions (the rung's one line), and OPEN BADGES, which opens the Bag on BADGES (openBagOn('badges')).
 * The shared ✕, Esc, a tap outside or the chip again close it. It is one of the status panels (hud/statusPanels.ts):
 * opening it closes the CHAIN explorer, NEARBY and the rest, and theirs close it. Only a press that began on the
 * card's button presses it (hooks/usePressGuard.ts useFreshPress), so the tap that opened the card never also opens the Bag.
 *
 * WHERE. On the fold arrow's row, left of it (App.tsx .foldrow): the stack's last line but the OPEN, HYPERSPACE and
 * blueprint lines under the arrow. It folds away with the chips: it slides off the left with them (the last of them)
 * while the arrow glides up and left into the corner (hud/ChipFold.tsx prepareMove), and comes back the same way. While
 * the card is open every other chip in the stack is out of sight, as with every panel opened from the stack (styles.css
 * "One chip open"), so the card never lies over a notice or the NEW BLUEPRINT line under the arrow.
 *
 * KEEPS ITS ROOM, unseen, in BUILD, region mode and a game (the times it steps aside most often), so the arrow beside it
 * never moves as they come and go (owner rule: no layout jumps). Its room goes only when there is no goal (every rung
 * earned, or no identity yet), and folded.
 *
 * THE MOMENT. A rung earned with the chip on screen: the word decodes (lib/decode.ts decodeText, as KEY FOUND's words
 * resolve), the line flaring once; the chip's size holds. No toast, nothing near the reticle. Under reduced motion the
 * word simply stays. A screen reader hears the badge earned and the next goal.
 *
 * HIDDEN in the tutorial and the /demo tour (the arrow is not offered there either, so neither is its row), BUILD,
 * region mode and a game; on TV and in the no-HUD mode the whole stack is. Once every rung is earned it is gone for good.
 */

import { showBadgesView } from './badgesView'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Award } from 'lucide-react'
import { decodeText, seedOf, TEXT_DECODE_MS } from '../lib/decode'
import { currentRung } from '../lib/ladder/ladder'
import type { LadderRung } from '../lib/ladder/rungs'
import { endLadderDecode, ladderRungs, useLadder } from '../store/useLadder'
import { useTutorial } from '../store/useTutorial'
import { useDemo } from '../store/useDemo'
import { useBuilder } from '../store/useBuilder'
import { useRegion } from '../store/useRegion'
import { useGame } from '../store/useGame'
import { useReducedMotion } from '../hooks/useReducedMotion'
import { useEscape } from '../hooks/useEscape'
import { openBagOn } from '../terrain/openBag'
import { setStatusPanel, useCloseOnOutsideTap, usePanelTop, useStatusPanelOpen } from './statusPanels'
import { ModalClose } from './ui/ModalClose'
import { BadgeMedal } from './BadgeMedal'
import { useFreshPress } from '../hooks/usePressGuard'

/** The chip's one word. */
export const NEXT_WORD = 'NEXT'

/** How often a frame of glyphs is drawn while decoding, ms (as the find ceremony's). */
const FRAME_MS = 40

/** The next frame, or a sixtieth of a second where there are no frames (a test). */
function nextFrame(cb: () => void): void {
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => cb())
  else setTimeout(cb, 16)
}

/** Whether the NEXT chip stands aside now (see HIDDEN above). */
export function useNextChipAway(): boolean {
  const tutorial = useTutorial((s) => s.active)
  const touring = useDemo((s) => s.active)
  const building = useBuilder((s) => s.active)
  const regionOn = useRegion((s) => s.active)
  const inGame = useGame((s) => s.session !== null)
  return tutorial || touring || building || regionOn || inGame
}

/** The card closed. */
const closeCard = (): void => setStatusPanel('next', false)

/** OPEN BADGES: the card closed and the Bag opened on BADGES. */
export function openBadges(): void {
  closeCard()
  // The ladder's list, whichever of the two was left showing (hud/badgesView.ts).
  showBadgesView('badges')
  openBagOn('badges')
}

/** The goal in full, under the chip: its picture, its name, its directions, and OPEN BADGES. */
function GoalCard({ goal }: { goal: LadderRung }): JSX.Element {
  const panelTop = usePanelTop()
  // The tap that opened the card never presses its button (hooks/usePressGuard.ts useFreshPress).
  useFreshPress('.nextcard', true)
  return (
    <div ref={panelTop} className="nextcard hudplate hudpanel chamfered" role="group" aria-label={`Next badge: ${goal.title}`}>
      <BadgeMedal rung={goal} state="goal" size="card" />
      <div className="nextcard__text">
        <div className="nextcard__top">
          <span className="nextcard__name">{goal.title}</span>
          <ModalClose onClose={closeCard} title="Close (Esc)" />
        </div>
        <p className="nextcard__goal">{goal.goal}</p>
        <button type="button" className="nextcard__open chamfered" onClick={openBadges}>
          <Award size={13} strokeWidth={2.25} aria-hidden />
          OPEN BADGES
        </button>
      </div>
    </div>
  )
}

export function NextChip(): JSX.Element | null {
  const owner = useLadder((s) => s.owner)
  const progress = useLadder((s) => s.progress)
  const decode = useLadder((s) => s.decode)
  const away = useNextChipAway()
  const reduced = useReducedMotion()
  const rungs = ladderRungs()
  const goal = currentRung(rungs, progress)
  // A goal to show: the chip keeps its room. Not stood aside: it is seen and takes a tap.
  const present = !!owner && !!goal
  const shown = present && !away
  const open = useStatusPanelOpen('next') && shown
  const [frame, setFrame] = useState(0)
  const [heard, setHeard] = useState('')
  const lastHeard = useRef<number | null>(null)
  const wrap = useRef<HTMLDivElement | null>(null)

  // Stood aside, or every rung earned, the card goes with the chip; and unmounted (the chips folded away), as the others do.
  useEffect(() => { if (!shown) closeCard() }, [shown])
  useEffect(() => () => closeCard(), [])
  // The open card is a chip on the Escape stack (arkinox, 2026-10-01); a tap anywhere outside the chip and card closes it.
  useEscape('chip', open, closeCard)
  const close = useCallback(closeCard, [])
  useCloseOnOutsideTap(wrap, open, close)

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

  if (!present || !goal) return null
  const t = playing && decode ? (performance.now() - decode.at) / TEXT_DECODE_MS : 1
  const word = t >= 1 ? NEXT_WORD : decodeText(NEXT_WORD, t, seedOf(goal.id), frame)
  return (
    <div ref={wrap} className={`nextchip-wrap${open ? ' is-open' : ''}${shown ? '' : ' is-away'}`} aria-hidden={shown ? undefined : true}>
      <button
        type="button"
        className={`nextchip${playing ? ' is-decoding' : ''}${open ? ' is-open' : ''}`}
        onClick={() => setStatusPanel('next', !open)}
        aria-expanded={open}
        tabIndex={shown ? undefined : -1}
        title="Next badge"
        aria-label={`Next badge: ${goal.title}`}
      >
        <span className="nextchip__plate hudplate chamfered" aria-hidden />
        <span className="nextchip__word" aria-hidden>{word}</span>
        <span className="nextchip__pip" aria-hidden />
        <span className="sr-only" role="status">{heard}</span>
      </button>
      {open && <GoalCard goal={goal} />}
    </div>
  )
}
