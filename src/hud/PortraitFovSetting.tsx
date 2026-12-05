/**
 * PortraitFovSetting.tsx: Settings > Interface > Field of view (portrait), a
 * slider of the angle across the view takes while the screen is taller than
 * wide (store/portraitFov.ts; owner, 2026-12-05: "there isn't as much on
 * screen as i think there should be").
 *
 * The slider is in degrees across and runs only as far as the camera can
 * really go on this screen held upright (acrossRange, worked out live from
 * the scene canvas's shape): about 25 to 76 on a 412 by 915 phone, so no
 * stretch of it is dead. The number beside it is the angle across the camera
 * really gets, in white, and under it the angle from top to bottom
 * (realAngles): a choice made on another screen that this one cannot show is
 * held at the edge, and the number says the held angle. With no choice made
 * it sits at today's look, FOV's angle across at this screen's shape, and
 * RESET goes back there. A move changes the view at once
 * (scene/PortraitFovLens.tsx).
 *
 * While the canvas is as wide as tall or wider (a computer, a phone held
 * sideways) the view keeps its usual angle: a short note says the setting is
 * for the phone held upright, and the slider is dimmed but still moves, so
 * the choice can be made ahead. The row keeps its size whatever the numbers,
 * and RESET stays in place, dimmed when there is nothing to reset.
 */

import { useEffect, useState, type CSSProperties } from 'react'
import { RotateCcw, Smartphone } from 'lucide-react'
import { PORTRAIT_FOV_STEP, acrossRange, realAngles, setPortraitAcross, uprightOf, usePortraitAcross, useSceneSize } from '../store/portraitFov'

export const PORTRAIT_FOV_TITLE = 'Field of view (portrait)'
export const PORTRAIT_FOV_HINT = 'Higher shows more around you.'
export const PORTRAIT_FOV_WIDE_NOTE = 'Applies while your phone is upright.'
export const PORTRAIT_FOV_ROW = 'view-portrait-fov'

/** The window's size, until the scene canvas has said its own; 0 by 0 where there is no window. */
function windowSize(): { width: number; height: number } {
  if (typeof window === 'undefined') return { width: 0, height: 0 }
  return { width: window.innerWidth, height: window.innerHeight }
}

/** The scene canvas's size (PortraitFovLens notes it), else the window's, kept as either changes. */
function useScreenSize(): { width: number; height: number } {
  // Subscribed for the redraw, read from the store itself (as usePortraitAcross reads its record).
  useSceneSize((s) => s.width)
  useSceneSize((s) => s.height)
  const scene = useSceneSize.getState()
  const [win, setWin] = useState(windowSize)
  useEffect(() => {
    const on = (): void => setWin(windowSize())
    window.addEventListener('resize', on)
    return () => window.removeEventListener('resize', on)
  }, [])
  return scene.width > 0 && scene.height > 0 ? scene : win
}

export function PortraitFovSetting(): JSX.Element {
  const across = usePortraitAcross()
  const { width, height } = useScreenSize()
  const upright = uprightOf(width, height)
  const wide = width > 0 && height > 0 && width >= height
  const range = acrossRange(upright)
  const real = realAngles(across, upright)
  const frac = range.max > range.min ? Math.min(1, Math.max(0, (real.across - range.min) / (range.max - range.min))) : 0
  return (
    <div className={`ui-field pfov${wide ? ' is-wide' : ''}`} role="group" aria-labelledby={`${PORTRAIT_FOV_ROW}-title`}>
      <span className="ui-field__text">
        <label className="ui-field__label" id={`${PORTRAIT_FOV_ROW}-title`} htmlFor={PORTRAIT_FOV_ROW}>{PORTRAIT_FOV_TITLE}</label>
        <span className="ui-field__hint">{PORTRAIT_FOV_HINT}</span>
        {wide && (
          <span className="pfov__note">
            <Smartphone size={12} strokeWidth={2.25} aria-hidden="true" />
            {PORTRAIT_FOV_WIDE_NOTE}
          </span>
        )}
      </span>
      <div className="pfov__controls">
        <input
          id={PORTRAIT_FOV_ROW}
          className="ui-range pfov__range"
          type="range"
          min={range.min}
          max={range.max}
          step={PORTRAIT_FOV_STEP}
          value={real.across}
          style={{ '--frac': frac } as CSSProperties}
          onChange={(e) => setPortraitAcross(Number(e.target.value))}
          aria-valuetext={`${real.across} degrees across, ${real.tall} degrees tall`}
        />
        <output className="pfov__value" htmlFor={PORTRAIT_FOV_ROW}>
          <span className="pfov__across">{real.across}°</span>
          <span className="pfov__tall">{real.tall}° tall</span>
        </output>
        <button type="button" className="cham-btn pfov__reset" disabled={across === null} onClick={() => setPortraitAcross(null)}>
          <RotateCcw size={12} aria-hidden="true" />
          RESET
        </button>
      </div>
    </div>
  )
}
