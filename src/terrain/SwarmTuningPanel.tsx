/**
 * SwarmTuningPanel.tsx - the preview's swarm sliders and aiming wall
 * (DESIGN-2026-12-16 §2.5; lib/swarm/swarmTuning.ts holds the numbers). Drawn
 * only while the preview's swarm grant is on (lib/swarm/swarmGrant.ts:
 * ?swarm=1 on a Vercel preview or a dev build, never production) and the pod
 * is the chosen slot. A small sliders button by the hotbar's end opens it;
 * WALL builds the aiming wall in front of you (LOCAL only, store/useTerrain.ts
 * testWall); RESET puts every number back.
 *
 * The card never runs off the screen (owner, 2026-12-17, his foldable: the lower sliders out of reach): it is held to
 * the room from its top to just over the hotbar (or the screen's foot), and its sliders scroll inside it, WALL and
 * RESET always at its foot. On a short screen it
 * starts higher, so it always has CARD_MIN of room. A finger dragged up or down anywhere on it scrolls; dragged
 * across a slider, it moves the slider (styles.css .swarm-tune__card, touch-action).
 */

import { useLayoutEffect, useRef, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { RotateCcw, SlidersHorizontal, BrickWall } from 'lucide-react'
import { useSwarmTuning, TUNING_SLIDERS } from '../lib/swarm/swarmTuning'
import { swarmGranted } from '../lib/swarm/swarmGrant'
import { useTerrain } from '../store/useTerrain'
import { isPod } from '../lib/terrain/terrainDb'

/** The least room the card is given, px: on a short screen it starts higher to have it. */
const CARD_MIN = 220
/** Room kept between the card and the hotbar or the screen's foot, and over its top, px. */
const CARD_GAP = 8

/** Hold the open card to the room it has: from its top to just over the hotbar, scrolling inside. */
function useCardRoom(card: RefObject<HTMLDivElement>, open: boolean): void {
  useLayoutEffect(() => {
    const el = card.current
    if (!el || !open) return
    const fit = (): void => {
      el.style.marginTop = '0px'
      const top = el.getBoundingClientRect().top
      const bar = document.querySelector('.terrain-hotbar')?.getBoundingClientRect()
      const foot = (bar && bar.height > 0 ? Math.min(bar.top, window.innerHeight) : window.innerHeight) - CARD_GAP
      const start = foot - top >= CARD_MIN ? top : Math.max(CARD_GAP, foot - CARD_MIN)
      el.style.marginTop = `${Math.round(start - top)}px`
      el.style.maxHeight = `${Math.max(0, Math.round(foot - start))}px`
    }
    fit()
    window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
  }, [card, open])
}

export function SwarmTuningPanel(): JSX.Element | null {
  const pod = useTerrain((s) => isPod(s.inventory.hotbar[s.inventory.slot]))
  const open = useSwarmTuning((s) => s.open)
  const tuning = useSwarmTuning((s) => s.tuning)
  const scatter = useSwarmTuning((s) => s.scatter)
  const panel = useSwarmTuning((s) => s.panel)
  const kick = useSwarmTuning((s) => s.kick)
  const hit = useSwarmTuning((s) => s.hit)
  const card = useRef<HTMLDivElement>(null)
  useCardRoom(card, open && pod)
  if (!pod || !swarmGranted()) return null
  const set = useSwarmTuning.getState().set
  // On the page itself, so the open card is over the MOVE stick (styles.css .swarm-tune.is-open), not under it.
  return createPortal(
    <div className={`swarm-tune${open ? ' is-open' : ''}`}>
      <button type="button" className="swarm-tune__toggle chamfered" onClick={() => useSwarmTuning.getState().setOpen(!open)} aria-expanded={open} aria-label="Swarm tuning" title="Swarm tuning (preview only)">
        <SlidersHorizontal size={15} strokeWidth={2} aria-hidden />
      </button>
      {open && (
        <div ref={card} className="swarm-tune__card chamfered" role="group" aria-label="Swarm tuning">
          {/* The sliders scroll inside the card (its line stays put); WALL and RESET stay at its foot. */}
          <div className="swarm-tune__rows">
          {TUNING_SLIDERS.map((sl) => {
            const value = sl.key === 'scatter' ? scatter : sl.key in panel ? panel[sl.key as keyof typeof panel] : sl.key in kick ? kick[sl.key as keyof typeof kick] : sl.key in hit ? hit[sl.key as keyof typeof hit] : tuning[sl.key as keyof typeof tuning]
            return (
              <label key={sl.key} className="swarm-tune__row">
                <span className="swarm-tune__name">{sl.label}</span>
                <input type="range" min={sl.min} max={sl.max} step={sl.step} value={value} onChange={(e) => set({ [sl.key]: Number(e.target.value) })} />
                <span className="swarm-tune__value">{sl.step < 0.1 ? value.toFixed(2) : value}</span>
              </label>
            )
          })}
          </div>
          <div className="swarm-tune__acts">
            <button type="button" className="swarm-tune__btn" onClick={() => useTerrain.getState().testWall()}><BrickWall size={13} strokeWidth={2} aria-hidden />WALL</button>
            <button type="button" className="swarm-tune__btn" onClick={() => useSwarmTuning.getState().reset()}><RotateCcw size={13} strokeWidth={2} aria-hidden />RESET</button>
          </div>
        </div>
      )}
    </div>,
    document.body,
  )
}
