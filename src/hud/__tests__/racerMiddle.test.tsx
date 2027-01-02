/**
 * racerMiddle.test.tsx - the shared racer controls (hud/HoverPads.tsx): a craft's own middle control over LOOK, keyed by
 * its kind (AUTO AIRBRAKE on every racer), in the seat's colours; a kind with none draws nothing there.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { RACER_MIDDLE, RacerMiddle } from '../HoverPads'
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

describe('a racer\'s middle control', () => {
  it('draws the kind\'s own control in the slot, in its colours', () => {
    RACER_MIDDLE.testcraft = () => <span className="float-rocker">FLOAT</span>
    const html = renderToStaticMarkup(<RacerMiddle kind="testcraft" rgb="255, 60, 90" />)
    expect(html).toContain('class="racer-middle"')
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
