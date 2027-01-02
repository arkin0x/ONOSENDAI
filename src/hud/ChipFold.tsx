/**
 * ChipFold.tsx: the arrow chip under the top-left stack (owner, 2026-11-26:
 * "lets add a new chip button that goes under all the other chips ... the
 * button simply has a left arrow. tapping it swipes all the chips off the
 * left of the screen and unloads them. only the arrow chip remains, and it
 * reverses direction via fade so its now in the top leftmost corner and
 * pressing it again will load and slide all the chips back onto the
 * screen"). He said "top right"; the stack is the top-left one, which is
 * where the arrow says it ends up.
 *
 * WHAT GOES. Every chip in the row, the statuses and the toasts is
 * unmounted once it has slid away (App renders none while the phase is
 * `hidden`), so none of them renders, subscribes or runs a timer. Nothing
 * any chip shows lives in the chip: the chain, notifications, finds and
 * toasts are in their stores, so a chip mounted again draws what is true
 * now. A toast waits while they are away, as it waits while the menu covers
 * the stack.
 *
 * THE MOTION, one phase at a time (useChipFoldPhase):
 *
 * | Phase | Chips | Arrow |
 * |---|---|---|
 * | shown | at rest | right under the lowest chip, pointing left (InstrumentStack.tsx liftFoldArrow) |
 * | leaving | slide off the left, top first, fading | glides up to the corner, the point turns right |
 * | hidden | unmounted | alone in the corner, pointing right |
 * | arriving | mounted, held off the left, unseen (one frame) | held in the corner while it is now laid out under them |
 * | entering | slide back in, top first | glides down under them, the point turns left |
 *
 * The glide is the arrow translated by how far its place in the stack is
 * from the stack's top (`--fold-dy`, from offsetTop, which a transform does
 * not move): on the way up it travels while the chips leave, and the moment
 * they unmount it is already where the layout puts it, so its translate
 * drops to nothing with no transition and nothing moves. On the way back
 * the same distance is where it starts. With reduced motion asked for, the
 * chips and the arrow fade instead (styles.css).
 *
 * KEPT PER IDENTITY in IndexedDB (store/chipsFold.ts). U on a keyboard does
 * the same (hooks/useKeyboard.ts). Not during the tutorial or the /demo
 * tour, which teach with chips by name (App).
 *
 * THE LOOK (owner, 2026-12-03: "I want every hud element to have the same
 * style"): the status row's chip, the HUD plate (styles.css .hudplate: the
 * house chamfer, the thin cyan line, the dark glass, no glow), a white
 * chevron pointing the way the chips go, turning by a fade. A small amber
 * diamond on the folded plate when something waits behind it: unread
 * notifications, or a chip that stops you (RELOAD TO MOVE, a broken chain, a
 * stalled signer, a game left open, TERRAIN's CHUNK LOCK).
 *
 * WHAT STAYS (owner, 2026-12-03: "if the fold arrow is folded, the entire
 * BUILD interface is hidden - I think it needs to be shown no matter what"):
 * the fold takes only the status row, the notices and the toasts. The return
 * group, a mode's working bars (BUILD's bar, a view's RETURN, region mode's
 * chip), stays mounted and glides up to the top with the arrow under it.
 */

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { toggleChipsFolded } from '../store/chipsFold'
import { fitRowNow, liftFoldArrow } from './InstrumentStack'
import { useUnread } from './Notifications'
import { useSignerStuck } from './SignerControls'
import { useGameAway } from './GameChip'
import { useChainStop } from '../hooks/useChainStop'
import { useCyberspace } from '../store/useCyberspace'
import { useVersionGate } from '../lib/versionGate'
import { useStayLock } from '../terrain/stayLock'

export type FoldPhase = 'shown' | 'leaving' | 'hidden' | 'arriving' | 'entering'

/** One chip's slide, and the step between one chip and the next, top first. */
export const FOLD_SLIDE_MS = 240
export const FOLD_STAGGER_MS = 22
/** Chips after the sixth go with the sixth: the whole move stays near a third of a second. */
export const FOLD_STAGGER_MAX = 5
/** The fade that stands in for the slide with reduced motion. */
export const FOLD_FADE_MS = 180

/** How long a move takes from the tap until the chips are gone (or at rest). */
export function foldMoveMs(reduced: boolean): number {
  return reduced ? FOLD_FADE_MS : FOLD_SLIDE_MS + FOLD_STAGGER_MS * FOLD_STAGGER_MAX
}

/** The next frame, or a timer where there are no frames (tests). */
function nextFrame(cb: () => void): () => void {
  if (typeof requestAnimationFrame === 'function') {
    let inner = 0
    const outer = requestAnimationFrame(() => { inner = requestAnimationFrame(cb) })
    return () => { cancelAnimationFrame(outer); cancelAnimationFrame(inner) }
  }
  const t = setTimeout(cb, 16)
  return () => clearTimeout(t)
}

/**
 * The stack's phase for `folded`: a fold is `leaving` then `hidden`, an
 * unfold `arriving` then `entering` then `shown`. A tap mid-move turns it
 * round from where it is. It starts at rest, with no move, on a load.
 */
export function useChipFoldPhase(folded: boolean, reduced: boolean): FoldPhase {
  const [phase, setPhase] = useState<FoldPhase>(folded ? 'hidden' : 'shown')
  useEffect(() => {
    if (folded) {
      if (phase === 'shown' || phase === 'arriving' || phase === 'entering') setPhase('leaving')
      return
    }
    // Still on the page mid-leave: they turn round where they are.
    if (phase === 'leaving') setPhase('entering')
    else if (phase === 'hidden') setPhase('arriving')
  }, [folded, phase])
  useEffect(() => {
    if (phase === 'arriving') return nextFrame(() => setPhase('entering'))
    if (phase !== 'leaving' && phase !== 'entering') return
    const t = setTimeout(() => setPhase(phase === 'leaving' ? 'hidden' : 'shown'), foldMoveMs(reduced))
    return () => clearTimeout(t)
  }, [phase, reduced])
  return phase
}

/** The chips themselves: the stack's groups' children, the boxes that slide (a mode's working bars excepted). */
const CHIPS = ':scope > .instruments__group:not(.instruments__group--return) > *'
/** A mode's working bars (BUILD's, a view's RETURN): they never fold, they glide up to the top while the row is away. */
const KEPT = ':scope > .instruments__group--return > *'
/** NEXT, the milestone ladder's chip, left of the arrow on the fold row (hud/NextChip.tsx). */
const NEXT = ':scope > .foldrow > .nextchip-wrap'

/**
 * Number the chips top first for the stagger, and set how far the arrow and
 * the working bars glide. Folded, the bars stand at the stack's top (the row
 * that was over them gone) and the arrow under them, the stack's gap between;
 * with none, the arrow alone in the corner. The same distances serve both
 * ways: leaving they are where the row still is, arriving where it is again.
 */
/**
 * Where `els` stand in `stack` with nothing else drawn (the chips folded): one after another from the corner, side by
 * side, onto a new row where the next would pass the stack's room across (its max-width; styles.css .instruments), the
 * stack's column gap between on a row and its row gap between rows. Offsets in the stack, as offsetLeft / offsetTop.
 */
export function foldedPlaces(els: readonly HTMLElement[], stack: HTMLElement): { left: number; top: number }[] {
  const cs = typeof getComputedStyle === 'function' ? getComputedStyle(stack) : null
  const across = cs ? parseFloat(cs.columnGap) || 0 : 0
  const down = cs ? parseFloat(cs.rowGap) || 0 : 0
  const room = (cs ? parseFloat(cs.maxWidth) : NaN) || stack.clientWidth || Infinity
  // A row's chips stand centered on it where the stack says so (a vehicle's, styles.css .app--vehicle .instruments).
  const centered = cs?.alignItems === 'center'
  const out: { left: number; top: number }[] = []
  const rows: Array<{ at: number[]; hs: number[]; line: number }> = []
  let x = 0, y = 0, row = { at: [] as number[], hs: [] as number[], line: 0 }
  for (const el of els) {
    const w = el.offsetWidth, h = el.offsetHeight
    if (x > 0 && x + w > room) { rows.push(row); y += row.line + down; x = 0; row = { at: [], hs: [], line: 0 } }
    row.at.push(out.length); row.hs.push(h)
    out.push({ left: x, top: y })
    x += w + across
    row.line = Math.max(row.line, h)
  }
  rows.push(row)
  if (centered) for (const r of rows) r.at.forEach((k, i) => { out[k].top += (r.line - r.hs[i]) / 2 })
  return out
}

function prepareMove(arrow: HTMLElement): void {
  // The arrow stands in the fold row beside NEXT (App.tsx .foldrow; hud/NextChip.tsx), or alone in the stack.
  const parent = arrow.parentElement
  const stack = parent?.classList?.contains('foldrow') ? parent.parentElement : parent
  if (!stack || typeof stack.querySelectorAll !== 'function') return
  // The arrow's place under the lowest chip as it is now, before it is read. On the way back the row has only just
  // been drawn again: it is fitted first (tight, its held height), as it will be a moment later, or the arrow would
  // start from where an unfitted row puts it and glide in from above the screen.
  const row = stack.querySelector?.<HTMLElement>('.statusrow')
  if (row) fitRowNow(row)
  liftFoldArrow(stack)
  const chips = [...stack.querySelectorAll<HTMLElement>(CHIPS)]
  chips.forEach((el, i) => el.style.setProperty('--chip-i', String(Math.min(i, FOLD_STAGGER_MAX))))
  // NEXT, left of the arrow on its row, slides away with the chips, the last of them.
  stack.querySelector<HTMLElement>(NEXT)?.style.setProperty('--chip-i', String(Math.min(chips.length, FOLD_STAGGER_MAX)))
  const kept = [...stack.querySelectorAll<HTMLElement>(KEPT)].filter((el) => el.offsetHeight > 0)
  // Folded, the kept bars and then the arrow stand across from the stack's corner as the stack lays them (styles.css
  // .instruments: side by side, a new row where the room runs out): each glides from where it is to that place.
  const at = foldedPlaces([...kept, arrow], stack)
  kept.forEach((el, i) => {
    el.style.setProperty('--fold-dx', `${at[i].left - el.offsetLeft}px`)
    el.style.setProperty('--fold-dy', `${at[i].top - el.offsetTop}px`)
  })
  const target = at[kept.length].top
  arrow.style.setProperty('--fold-dy', `${target - arrow.offsetTop}px`)
  // And left by what stands before it now (NEXT beside it, chips on its row): folded, NEXT is unmounted and the arrow is
  // after the kept bars, or in the corner. Leaving it glides there as NEXT slides off; arriving it is held there while
  // NEXT is laid out again on its left, then glides back.
  arrow.style.setProperty('--fold-dx', `${at[kept.length].left - arrow.offsetLeft}px`)
  // The OPEN chip and a block's HYPERSPACE under the arrow (hud/ShardOfferChip.tsx, hud/LineScrubber.tsx) never fold
  // either: they glide with the arrow.
  stack.querySelectorAll?.<HTMLElement>(':scope > .shardoffer-line, :scope > .blockchip-line').forEach((el) => el.style.setProperty('--fold-dy', `${target - arrow.offsetTop}px`))
  // The held start is laid out before the next frame lets it go.
  void arrow.offsetWidth
}

/**
 * Whether a chip that stops you is up: RELOAD TO MOVE, a broken chain, a
 * stalled signer, a game left open, or TERRAIN's CHUNK LOCK. The folded
 * blade shows a pip for them (with news), and No HUD steps aside for them
 * (App.tsx, hud/noHud.ts), since each needs its chip to be answered.
 */
export function useChipStops(): boolean {
  const stop = useChainStop()
  const spectating = useCyberspace((s) => s.spectate !== null)
  const blocked = useVersionGate((s) => s.verdict === 'blocked' || s.savesBlocked)
  const stuck = useSignerStuck()
  const inGame = useGameAway()
  // TERRAIN's CHUNK LOCK (terrain/ChunkLockChip.tsx): the edge holds you, and its UNLOCK is behind the blade (J still lets go).
  const owner = useCyberspace((c) => c.identity.pubkey || 'local')
  const locked = useStayLock((s) => !!s.locks[owner])
  const broken = !!stop && !spectating && !(stop.source === 'relay' && stop.stop.kind === 'tall')
  return broken || blocked || stuck || inGame || locked
}

export function ChipFold({ phase, folded }: { phase: FoldPhase; folded: boolean }): JSX.Element {
  const ref = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => {
    const arrow = ref.current
    if (arrow && (phase === 'leaving' || phase === 'arriving')) prepareMove(arrow)
  }, [phase])
  // What waits behind the folded blade: news, and the chips that stop you (useChipStops).
  const unread = useUnread()
  const stops = useChipStops()
  const waiting = folded && (unread > 0 || stops)
  const label = folded ? 'Show status chips' : 'Hide status chips'
  return (
    <button
      ref={ref}
      className={`chipfold${folded ? ' chipfold--out' : ''}`}
      onClick={toggleChipsFolded}
      onContextMenu={(e) => e.preventDefault()}
      aria-label={label}
      aria-expanded={!folded}
      aria-keyshortcuts="U"
      title={`${label} (U)`}
    >
      <span className="chipfold__plate hudplate chamfered" aria-hidden="true">
        <span className="chipfold__body">
          <span className="chipfold__icons">
            <ChevronLeft className="chipfold__icon chipfold__icon--l" size={16} strokeWidth={2.5} />
            <ChevronRight className="chipfold__icon chipfold__icon--r" size={16} strokeWidth={2.5} />
          </span>
          <span className="chipfold__key">U</span>
        </span>
      </span>
      {waiting && <span className="chipfold__pip" aria-hidden="true" />}
    </button>
  )
}
