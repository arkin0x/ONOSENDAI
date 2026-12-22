/**
 * SwarmTuningPanel.tsx - the preview's swarm sliders and aiming wall
 * (DESIGN-2026-12-16 §2.5; lib/swarm/swarmTuning.ts holds the numbers). Drawn
 * only while the preview's swarm grant is on (lib/swarm/swarmGrant.ts:
 * ?swarm=1 on a Vercel preview or a dev build, never production) and the pod
 * is the chosen slot. Its sliders button and card sit top left, just under the chips' column (owner, 2026-12-18: "move
 * the missile settings on preview up under the chips. it's overlapping the wasd"), placed by useTuneRoom: pushed down
 * past anything in their way there, the card held to the room down to the first control below it across its width
 * (the MOVE pad and its keys, the touch keys, the hotbar) or the screen's foot, its rows scrolling inside. WALL builds
 * the aiming wall in front of you (LOCAL only, store/useTerrain.ts testWall); RESET puts every number back. At the top
 * of its rows, the missiles' numbers (lib/swarm/swarmStats.ts): this volley and this session, fired, landed, how many
 * cleared nothing or under 5, the blocks cleared a missile, and why the ones that cleared nothing did. A finger dragged
 * up or down anywhere on it scrolls; dragged across a slider, it moves the slider (styles.css .swarm-tune__card,
 * touch-action).
 */

import { useLayoutEffect, useRef, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { RotateCcw, SlidersHorizontal, BrickWall } from 'lucide-react'
import { useSwarmTuning, TUNING_SLIDERS } from '../lib/swarm/swarmTuning'
import { swarmGranted } from '../lib/swarm/swarmGrant'
import { useTerrain } from '../store/useTerrain'
import { isPod } from '../lib/terrain/terrainDb'
import { WEAK_UNDER, perMissile, useSwarmStats, type StrikeTally } from '../lib/swarm/swarmStats'
import { PROFILE_WORD, SWARM_PROFILE_IDS, useSwarmProfile } from '../lib/swarm/swarmProfiles'

/** The numbers' rows: a label and each tally's figure. */
const STAT_ROWS: ReadonlyArray<[string, (t: StrikeTally) => string]> = [
  ['Fired', (t) => String(t.fired)],
  ['Fired SCATTER', (t) => String(t.by.scatter)],
  ['Fired FOCUS', (t) => String(t.by.focus)],
  ['Landed', (t) => String(t.landed)],
  ['Cleared 0', (t) => String(t.zero)],
  [`Under ${WEAK_UNDER}`, (t) => String(t.weak)],
  ['Blocks a missile', (t) => perMissile(t).toFixed(1)],
  ['0: empty or air', (t) => String(t.why.empty)],
  ['0: protected', (t) => String(t.why.protected)],
  ['0: locked', (t) => String(t.why.locked)],
  ['0: out of range', (t) => String(t.why.range)],
  ['0: other', (t) => String(t.why.other)],
]

/** The missiles' numbers, this volley and this session. */
function SwarmStats(): JSX.Element {
  const volley = useSwarmStats((s) => s.volley)
  const session = useSwarmStats((s) => s.session)
  return (
    <div className="swarm-tune__stats" role="table" aria-label="Missile numbers">
      <div className="swarm-tune__stat" role="row"><span role="columnheader" /><span role="columnheader">Volley</span><span role="columnheader">Session</span></div>
      {STAT_ROWS.map(([label, of]) => (
        <div key={label} className="swarm-tune__stat" role="row"><span role="rowheader">{label}</span><span role="cell">{of(volley)}</span><span role="cell">{of(session)}</span></div>
      ))}
    </div>
  )
}

/** Room kept round the panel: under the chips, over the controls below it, and to the screen's foot, px. */
export const TUNE_GAP = 8
/** The least room the card is given, px. */
const CARD_MIN = 120

/**
 * The controls the panel keeps clear of (owner, 2026-12-18: "move the missile settings on preview up under the chips.
 * it's overlapping the wasd"): every button, the MOVE pad and its keys, the look pad, the touch keys, the hotbar, the
 * minimap, the held things' plates.
 */
export const TUNE_AVOID = 'button, a[href], .walkstick, .walkstick-home, .walklook, .terrain-hotbar, .terrain-slot, .touchpad__key, .terrain-act, .routeov, .compass-3d:not(.compass-3d--hidden), .scanorbs > *, .scanvisor, .terrain-held, .hudplate, .statchip'

export interface Box { left: number; top: number; right: number; bottom: number }

/**
 * Where the panel goes: its top just under the chips' column (`chips`, the instrument stack's box) and at its left;
 * pushed down past anything in its way there; its foot just over the first control below it across its width, or the
 * screen's foot. `width` is the toggle and the open card together. Pure, for the tests.
 */
export function placeTune(chips: Box | null, avoid: readonly Box[], width: number, viewH: number): { left: number; top: number; foot: number } {
  const left = chips ? chips.left : 12
  const right = left + width
  let top = (chips ? chips.bottom : 12) + TUNE_GAP
  const across = avoid.filter((r) => r.left < right && r.right > left && r.bottom > r.top)
  // Anything across its width that the top lands on pushes it down (a few times over, for a stack of them).
  for (let k = 0; k < 4; k++) {
    const on = across.find((r) => r.top <= top && r.bottom > top - TUNE_GAP)
    if (!on) break
    top = on.bottom + TUNE_GAP
  }
  let foot = viewH - TUNE_GAP
  for (const r of across) if (r.top > top && r.top - TUNE_GAP < foot) foot = r.top - TUNE_GAP
  return { left, top: Math.round(top), foot: Math.round(Math.max(foot, top + CARD_MIN)) }
}

/** Hold the panel under the chips' column, its open card scrolling inside the room down to the first control below. */
function useTuneRoom(root: RefObject<HTMLDivElement>, card: RefObject<HTMLDivElement>, shown: boolean, open: boolean): void {
  useLayoutEffect(() => {
    const el = root.current
    if (!el || !shown) return
    const fit = (): void => {
      const chipsEl = document.querySelector('.instruments')
      const c = chipsEl?.getBoundingClientRect()
      const chips = c && c.height > 0 ? { left: c.left, top: c.top, right: c.right, bottom: c.bottom } : null
      const avoid: Box[] = []
      for (const e of document.querySelectorAll(TUNE_AVOID)) {
        if (el.contains(e) || (chipsEl && chipsEl.contains(e))) continue
        const r = e.getBoundingClientRect()
        // A layer over the whole view (the held things' canvas, the look pad) is no control in its way.
        if (r.width < 2 || r.height < 2 || r.height > window.innerHeight / 2) continue
        const st = getComputedStyle(e)
        if (st.visibility === 'hidden' || st.display === 'none' || Number(st.opacity) < 0.05) continue
        avoid.push({ left: r.left, top: r.top, right: r.right, bottom: r.bottom })
      }
      const width = el.getBoundingClientRect().width
      const at = placeTune(chips, avoid, width, window.innerHeight)
      el.style.left = `${at.left}px`
      el.style.top = `${at.top}px`
      if (card.current) card.current.style.maxHeight = `${Math.max(0, at.foot - at.top)}px`
    }
    fit()
    // The chips come and go (a notice, a chip folded), and the controls with the mode: placed again now and then.
    const every = window.setInterval(fit, 1000)
    window.addEventListener('resize', fit)
    return () => { window.clearInterval(every); window.removeEventListener('resize', fit) }
  }, [root, card, shown, open])
}

export function SwarmTuningPanel(): JSX.Element | null {
  const pod = useTerrain((s) => isPod(s.inventory.hotbar[s.inventory.slot]))
  const open = useSwarmTuning((s) => s.open)
  // The sliders show and change the profile in use (lib/swarm/swarmProfiles.ts), chosen at the card's top or by the chips.
  const profile = useSwarmProfile((s) => s.active)
  const values = useSwarmTuning((s) => s.profiles[profile])
  const tuning = values.tuning
  const scatter = values.scatter
  const salvage = useSwarmTuning((s) => s.salvage)
  const flyOn = useSwarmTuning((s) => s.flyOn)
  const panel = useSwarmTuning((s) => s.panel)
  const kick = useSwarmTuning((s) => s.kick)
  const root = useRef<HTMLDivElement>(null)
  const card = useRef<HTMLDivElement>(null)
  useTuneRoom(root, card, pod && swarmGranted(), open)
  if (!pod || !swarmGranted()) return null
  const set = useSwarmTuning.getState().set
  // On the page itself, so the open card is over the MOVE stick (styles.css .swarm-tune.is-open), not under it.
  return createPortal(
    <div ref={root} className={`swarm-tune${open ? ' is-open' : ''}`}>
      <button type="button" className="swarm-tune__toggle chamfered" onClick={() => useSwarmTuning.getState().setOpen(!open)} aria-expanded={open} aria-label="Swarm tuning" title="Swarm tuning (preview only)">
        <SlidersHorizontal size={15} strokeWidth={2} aria-hidden />
      </button>
      {open && (
        <div ref={card} className="swarm-tune__card chamfered" role="group" aria-label="Swarm tuning">
          {/* Whose numbers these are: the profile in use, switched here as by the chips over the hotbar. */}
          <div className="swarm-tune__profiles" role="group" aria-label="Profile">
            {SWARM_PROFILE_IDS.map((id) => (
              <button key={id} type="button" className={`swarm-tune__profile${id === profile ? ' is-on' : ''}`} aria-pressed={id === profile} onClick={() => useSwarmProfile.getState().choose(id)}>{PROFILE_WORD[id]}</button>
            ))}
          </div>
          {/* The sliders scroll inside the card (its line stays put); WALL and RESET stay at its foot. */}
          <div className="swarm-tune__rows">
          <SwarmStats />
          {TUNING_SLIDERS.map((sl) => {
            const value = sl.key === 'scatter' ? scatter : sl.key === 'fireEveryMs' ? values.fireEveryMs : sl.key === 'salvage' ? salvage : sl.key === 'flyOn' ? flyOn : sl.key in panel ? panel[sl.key as keyof typeof panel] : sl.key in kick ? kick[sl.key as keyof typeof kick] : tuning[sl.key as keyof typeof tuning]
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
