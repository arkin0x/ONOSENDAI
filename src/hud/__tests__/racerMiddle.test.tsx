/**
 * racerMiddle.test.tsx - the shared racer controls (hud/HoverPads.tsx): a craft's own control under DRIVE, keyed by
 * its kind (AUTO AIRBRAKE on every racer), in the seat's colours; a kind with none draws nothing there.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { HOVER_UNDER as RACER_MIDDLE, HoverUnder as RacerMiddle, driveHeight, DH_LEAST } from '../HoverPads'
import { resetAutoAirbrakeForTest, setAutoAirbrake } from '../../store/autoAirbrake'
import { setFingerInput } from '../../hooks/useFingerInput'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
  }
}

afterEach(() => { delete RACER_MIDDLE.testcraft })

describe('a racer\'s control under DRIVE', () => {
  it('draws the kind\'s own control in the slot, in its colours', () => {
    RACER_MIDDLE.testcraft = () => <span className="float-rocker">FLOAT</span>
    const html = renderToStaticMarkup(<RacerMiddle kind="testcraft" rgb="255, 60, 90" />)
    expect(html).toContain('class="hover-under"')
    expect(html).toContain('--stick-rgb:255, 60, 90')
    expect(html).toContain('FLOAT')
  })
  it('draws nothing for a kind with none, or out of a seat', () => {
    expect(renderToStaticMarkup(<RacerMiddle kind="hornet" />)).toBe('')
    expect(renderToStaticMarkup(<RacerMiddle kind={null} />)).toBe('')
  })
  it('every racer has AUTO AIRBRAKE there: on where fingers drive, off with keys and a mouse, kept per device', () => {
    resetAutoAirbrakeForTest()
    setFingerInput(false)
    for (const k of ['undertow', 'apsis', 'nocturne']) {
      const html = renderToStaticMarkup(<RacerMiddle kind={k} />)
      expect(html).toContain('AUTO<br/>AIRBRAKE')
      expect(html).toContain('aria-checked="false"')
    }
    setFingerInput(true)
    expect(renderToStaticMarkup(<RacerMiddle kind="undertow" />)).toContain('aria-checked="true"')
    setAutoAirbrake(false)
    expect(renderToStaticMarkup(<RacerMiddle kind="undertow" />)).toContain('aria-checked="false"')
    expect(localStorage.getItem('onosendai:autoAirbrake')).toBe('0')
    resetAutoAirbrakeForTest()
    setFingerInput(false)
  })
})

describe('DRIVE in a vehicle\'s column', () => {
  it('is drawn whole where LOOK leaves it room, shorter by just what is missing, never under its least', () => {
    expect(driveHeight(800, 120)).toBe(236)
    expect(driveHeight(300, 64)).toBe(300 - 64 - 8)
    expect(driveHeight(200, 64)).toBe(DH_LEAST)
    expect(driveHeight(800, null)).toBe(236)
  })
})

