/**
 * PortraitFovSetting.tsx: Settings > Interface > Field of view (portrait), a
 * slider of the angle across the view takes while the screen is taller than
 * wide (store/portraitFov.ts; owner, 2026-12-05: "there isn't as much on
 * screen as i think there should be").
 *
 * The slider is in degrees across, 25 to 100; the number beside it says the
 * angle across in white and, under it, the angle from top to bottom it makes
 * on this screen held upright. With no choice made it sits at today's look,
 * FOV's angle across at this screen's shape, and RESET goes back there. A
 * move changes the view at once (scene/PortraitFovLens.tsx). The row keeps
 * its size whatever the numbers, and RESET stays in place, dimmed when there
 * is nothing to reset.
 */

import { useEffect, useState } from 'react'
import { RotateCcw } from 'lucide-react'
import { FOV, acrossFov, verticalFov } from '../scene/camera'
import { PORTRAIT_FOV_MAX, PORTRAIT_FOV_MIN, PORTRAIT_FOV_STEP, setPortraitAcross, usePortraitAcross } from '../store/portraitFov'

export const PORTRAIT_FOV_TITLE = 'Field of view (portrait)'
export const PORTRAIT_FOV_HINT = 'Higher shows more around you.'
export const PORTRAIT_FOV_ROW = 'view-portrait-fov'

/** The screen's shape held upright: its short side over its long side; 9 by 19.5 where there is no window. */
function uprightAspect(): number {
  if (typeof window === 'undefined' || !(window.innerWidth > 0) || !(window.innerHeight > 0)) return 9 / 19.5
  return Math.min(window.innerWidth, window.innerHeight) / Math.max(window.innerWidth, window.innerHeight)
}

function useUprightAspect(): number {
  const [aspect, setAspect] = useState(uprightAspect)
  useEffect(() => {
    const on = (): void => setAspect(uprightAspect())
    window.addEventListener('resize', on)
    return () => window.removeEventListener('resize', on)
  }, [])
  return aspect
}

export function PortraitFovSetting(): JSX.Element {
  const across = usePortraitAcross()
  const aspect = useUprightAspect()
  const shown = across ?? Math.round(acrossFov(FOV, aspect))
  const tall = Math.round(across === null ? FOV : verticalFov(across, aspect))
  return (
    <div className="ui-field pfov" role="group" aria-labelledby={`${PORTRAIT_FOV_ROW}-title`}>
      <span className="ui-field__text">
        <label className="ui-field__label" id={`${PORTRAIT_FOV_ROW}-title`} htmlFor={PORTRAIT_FOV_ROW}>{PORTRAIT_FOV_TITLE}</label>
        <span className="ui-field__hint">{PORTRAIT_FOV_HINT}</span>
      </span>
      <div className="pfov__controls">
        <input
          id={PORTRAIT_FOV_ROW}
          className="pfov__range"
          type="range"
          min={PORTRAIT_FOV_MIN}
          max={PORTRAIT_FOV_MAX}
          step={PORTRAIT_FOV_STEP}
          value={shown}
          onChange={(e) => setPortraitAcross(Number(e.target.value))}
          aria-valuetext={`${shown} degrees across, ${tall} degrees tall`}
        />
        <output className="pfov__value" htmlFor={PORTRAIT_FOV_ROW}>
          <span className="pfov__across">{shown}°</span>
          <span className="pfov__tall">{tall}° tall</span>
        </output>
        <button type="button" className="cham-btn pfov__reset" disabled={across === null} onClick={() => setPortraitAcross(null)}>
          <RotateCcw size={12} aria-hidden="true" />
          RESET
        </button>
      </div>
    </div>
  )
}
