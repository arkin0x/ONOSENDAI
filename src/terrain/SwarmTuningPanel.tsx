/**
 * SwarmTuningPanel.tsx - the preview's swarm sliders and aiming wall
 * (DESIGN-2026-12-16 §2.5; lib/swarm/swarmTuning.ts holds the numbers). Drawn
 * only while the preview's swarm grant is on (lib/swarm/swarmGrant.ts:
 * ?swarm=1 on a Vercel preview or a dev build, never production) and the pod
 * is the chosen slot. A small sliders button by the hotbar's end opens it;
 * WALL builds the aiming wall in front of you (LOCAL only, store/useTerrain.ts
 * testWall); RESET puts every number back.
 */

import { RotateCcw, SlidersHorizontal, BrickWall } from 'lucide-react'
import { useSwarmTuning, TUNING_SLIDERS } from '../lib/swarm/swarmTuning'
import { swarmGranted } from '../lib/swarm/swarmGrant'
import { useTerrain } from '../store/useTerrain'
import { isPod } from '../lib/terrain/terrainDb'

export function SwarmTuningPanel(): JSX.Element | null {
  const pod = useTerrain((s) => isPod(s.inventory.hotbar[s.inventory.slot]))
  const open = useSwarmTuning((s) => s.open)
  const tuning = useSwarmTuning((s) => s.tuning)
  const scatter = useSwarmTuning((s) => s.scatter)
  const panel = useSwarmTuning((s) => s.panel)
  const kick = useSwarmTuning((s) => s.kick)
  if (!pod || !swarmGranted()) return null
  const set = useSwarmTuning.getState().set
  return (
    <div className={`swarm-tune${open ? ' is-open' : ''}`}>
      <button type="button" className="swarm-tune__toggle chamfered" onClick={() => useSwarmTuning.getState().setOpen(!open)} aria-expanded={open} aria-label="Swarm tuning" title="Swarm tuning (preview only)">
        <SlidersHorizontal size={15} strokeWidth={2} aria-hidden />
      </button>
      {open && (
        <div className="swarm-tune__card chamfered" role="group" aria-label="Swarm tuning">
          {TUNING_SLIDERS.map((sl) => {
            const value = sl.key === 'scatter' ? scatter : sl.key in panel ? panel[sl.key as keyof typeof panel] : sl.key in kick ? kick[sl.key as keyof typeof kick] : tuning[sl.key as keyof typeof tuning]
            return (
              <label key={sl.key} className="swarm-tune__row">
                <span className="swarm-tune__name">{sl.label}</span>
                <input type="range" min={sl.min} max={sl.max} step={sl.step} value={value} onChange={(e) => set({ [sl.key]: Number(e.target.value) })} />
                <span className="swarm-tune__value">{sl.step < 0.1 ? value.toFixed(2) : value}</span>
              </label>
            )
          })}
          <div className="swarm-tune__acts">
            <button type="button" className="swarm-tune__btn" onClick={() => useTerrain.getState().testWall()}><BrickWall size={13} strokeWidth={2} aria-hidden />WALL</button>
            <button type="button" className="swarm-tune__btn" onClick={() => useSwarmTuning.getState().reset()}><RotateCcw size={13} strokeWidth={2} aria-hidden />RESET</button>
          </div>
        </div>
      )}
    </div>
  )
}
