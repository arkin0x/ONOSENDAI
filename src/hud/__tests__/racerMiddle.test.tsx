/**
 * racerMiddle.test.tsx - the shared racer controls (hud/HoverPads.tsx): a craft's own middle control over LOOK, keyed by
 * its kind (APSIS's FLOAT rocker), in the seat's colours; a kind with none draws nothing there.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { RACER_MIDDLE, RacerMiddle } from '../HoverPads'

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
    expect(renderToStaticMarkup(<RacerMiddle kind="undertow" />)).toBe('')
    expect(renderToStaticMarkup(<RacerMiddle kind={null} />)).toBe('')
  })
})
