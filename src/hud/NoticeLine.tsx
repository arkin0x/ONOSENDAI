/**
 * NoticeLine.tsx - the one notice line under the status row (owner,
 * 2026-12-03: "steady states stay quiet; what needs you shows as one notice
 * line under the row").
 *
 * Each part of the HUD that has something to say puts it on the board
 * (setNotice, by its own id): the chain (hud/ChainExplorer.tsx), publishing
 * (hud/ChainStatus.tsx) and the hyperspace line (hud/LineScrubber.tsx). The
 * line shows the most important one, and "+N" beside it when there are more;
 * a tap on "+N" lists them all, one under another, and a tap on it again (or
 * on any notice) folds the list back to one. So a short screen (a phone on
 * its side) never has two notices pushing the fold arrow and the toasts down
 * onto the MOVE stick and the tools.
 *
 * Two notices that say the same thing show once: publishing's "moves paused,
 * no answer" says what the chain's "not checked" says, and Fluid WALK's own
 * paused note (beside the chip) says what "catching up" says.
 *
 * Every notice is a 44px button in its colour: a tap, or Enter or Space,
 * does what its words say.
 */

import { setStatusPanel, useStatusPanelOpen } from './statusPanels'
import { memo, useCallback, useEffect } from 'react'
import type { LucideIcon } from 'lucide-react'
import { create } from 'zustand'
import { noCallout } from '../hooks/useRepeatable'
import { useCyberspace } from '../store/useCyberspace'
import { useFluidWalk } from '../store/fluidSwitch'

/** One notice: what it says, how it reads to a screen reader, its colour and icon, and what a tap does. */
export interface Notice {
  words: string
  label: string
  tone: 'warn' | 'info' | 'bad'
  Icon: LucideIcon
  press: () => void
  /** Lower comes first. */
  rank: number
  /** What it is, so two that say the same thing show once (noticesShown). */
  kind: string
  /** The action a tap takes, set apart after the words (PUBLISH): the fact, then its one action. */
  act?: string
}

interface NoticeBoard {
  items: Record<string, Notice>
}

export const useNotices = create<NoticeBoard>(() => ({ items: {} }))

/** Put a notice on the board under `id`, or take it off with null. A notice that says the same as before changes nothing. */
export function setNotice(id: string, notice: Notice | null): void {
  const items = useNotices.getState().items
  const was = items[id]
  if (!notice) {
    if (!was) return
    const next = { ...items }
    delete next[id]
    useNotices.setState({ items: next })
    return
  }
  if (was && was.words === notice.words && was.label === notice.label && was.tone === notice.tone && was.rank === notice.rank && was.kind === notice.kind && was.Icon === notice.Icon && was.act === notice.act) {
    // The same words: keep the newest press (it may close over newer state) without a render.
    was.press = notice.press
    return
  }
  useNotices.setState({ items: { ...items, [id]: notice } })
}

/**
 * The notices to show, most important first, with the ones another already
 * says taken out: "not checked" while publishing says its moves are paused for
 * no answer, "catching up" while Fluid WALK's paused note says so, and moves
 * not published while publishing says they wait for a relay (with why).
 */
export function noticesShown(items: Record<string, Notice>, fluidPaused: boolean): Notice[] {
  const all = Object.values(items)
  const kinds = new Set(all.map((n) => n.kind))
  return all
    .filter((n) => !(n.kind === 'unchecked' && kinds.has('held')))
    .filter((n) => !(n.kind === 'stuck' && kinds.has('waiting')))
    .filter((n) => !(n.kind === 'catching' && fluidPaused))
    .sort((a, b) => a.rank - b.rank)
}

/** One notice's button: 44px, its colour, its icon and words; a press does what it says. */
const NoticeButton = memo(function NoticeButton({ n, after }: { n: Notice; after?: () => void }): JSX.Element {
  const go = (): void => { n.press(); after?.() }
  return (
    <button
      type="button"
      className={`hudnotice hudnotice--${n.tone} chamfered`}
      {...noCallout}
      onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); go() }}
      onClick={(e) => { if (e.detail === 0) go() }}
      aria-label={n.label}
    >
      <n.Icon className="hudnotice__icon" size={12} strokeWidth={2.25} aria-hidden />
      <span className="hudnotice__words">{n.words}</span>
      {n.act && <span className="hudnotice__act">{n.act}</span>}
    </button>
  )
})

export function NoticeLine(): JSX.Element | null {
  const items = useNotices((s) => s.items)
  const paused = useFluidWalk((s) => s.paused)
  const walking = useCyberspace((s) => s.walking)
  const fluidPaused = paused && walking
  // One status-row panel open at a time (hud/statusPanels.ts): the +N list counts as one.
  const open = useStatusPanelOpen('notices')
  const fold = useCallback(() => setStatusPanel('notices', false), [])
  const shown = noticesShown(items, fluidPaused)
  // The list gone (nothing more to show): it is no longer the open panel.
  const listed = shown.length > 1
  useEffect(() => { if (!listed && open) setStatusPanel('notices', false) }, [listed, open])
  // Unmounted (the chips folded away), the list is closed, as it was when it lived in the line.
  useEffect(() => () => setStatusPanel('notices', false), [])
  if (shown.length === 0) return null
  const more = shown.length - 1
  const toggle = (): void => setStatusPanel('notices', !open)
  return (
    <div className={`hudnotices${open && more > 0 ? ' is-open' : ''}`} role="status" aria-live="polite">
      <div className="hudnotices__first">
        <NoticeButton n={shown[0]} after={fold} />
        {more > 0 && (
          <button
            type="button"
            className="hudnotices__more chamfered"
            {...noCallout}
            onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); toggle() }}
            onClick={(e) => { if (e.detail === 0) toggle() }}
            aria-expanded={open}
            aria-label={open ? 'Show one notice' : `${more} more ${more === 1 ? 'notice' : 'notices'}`}
          >{open ? '-' : `+${more}`}</button>
        )}
      </div>
      {/* The rest, laid over what is under the line (styles.css .hudpanel), so nothing moves as the list opens. */}
      {open && more > 0 && (
        <div className="hudnotices__rest hudplate hudpanel chamfered">
          {shown.slice(1).map((n) => <NoticeButton key={n.kind + n.words} n={n} after={fold} />)}
        </div>
      )}
    </div>
  )
}
