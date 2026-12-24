/**
 * failureLine.test.tsx - the card of a ride, a paid move or a key that did not happen (hud/FailureLine.tsx): its words,
 * a ✕, RESUME only where what was paid for waits, and a box with room for every line of it.
 */
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it } from 'vitest'
import { FailureCard, failureSizes, linesOf } from '../FailureLine'
import { RideReasons } from '../HyperspacePanel'
import { FAILURE_MS, toastClockMs, useToast, type FailureWords } from '../../store/useToast'

const RIDE: FailureWords = { about: 'ride', label: 'YOUR RIDE DID NOT HAPPEN', meta: 'HOSAKA did not finish it. Your sats are back on your HOSAKA balance.', mark: 'hosaka' }
const drawn = (words: FailureWords): string => {
  useToast.getState().fail(words)
  return renderToStaticMarkup(<FailureCard failure={useToast.getState().failure!} />)
}
afterEach(() => useToast.setState({ toast: null, failure: null }))

describe('the card of what did not happen', () => {
  it('says what and where the sats are, with a ✕, for 30 s', () => {
    const html = drawn(RIDE)
    expect(html).toContain('YOUR RIDE DID NOT HAPPEN')
    expect(html).toContain('Your sats are back on your HOSAKA balance.')
    expect(html).toContain('✕')
    expect(html).not.toContain('RESUME')
    expect(toastClockMs(useToast.getState().failure!)).toBe(FAILURE_MS)
  })

  it('RESUME where the paid move only waits for you', () => {
    expect(drawn({ about: 'move', label: 'NOT SIGNED', meta: 'It is paid for and kept.', mark: 'hosaka', resume: true })).toContain('>RESUME<')
  })

  it('room for every line: words that wrap make it taller, never cut', () => {
    expect([linesOf('one two', 7), linesOf('one two', 6), linesOf('', 5)]).toEqual([1, 2, 1])
    const [wide, narrow] = failureSizes(RIDE)
    expect({ wide, narrow }).toEqual({ wide: { w: 280, h: 75 }, narrow: { w: 236, h: 103 } })
    expect(failureSizes({ ...RIDE, resume: true })[0]!.h).toBe(wide!.h + 32)
  })

  it('the ride\'s panel leaves it to the card while that is on the page, and says it under an open menu', () => {
    const c = { inGame: false, noMove: null, progress: null, rideIssue: null, zeroRide: null, onLine: true, ready: true, sync: { error: null }, destination: 5, tapPicks: 0, ownChain: true, atStop: false, line: null, rideError: 'the reason', hosakaRiding: false, cloud: { rideError: null } } as never
    // Static markup reads the store's first state.
    const was = { ...useToast.getInitialState() }
    const panel = (cardOnPage: boolean): string => {
      useToast.getState().fail(RIDE)
      Object.assign(useToast.getInitialState(), { failure: useToast.getState().failure, cardOnPage })
      try { return renderToStaticMarkup(<RideReasons c={c} />) } finally { Object.assign(useToast.getInitialState(), was) }
    }
    expect(panel(true)).not.toContain('the reason')
    expect(panel(false)).toContain('the reason')
  })
})
