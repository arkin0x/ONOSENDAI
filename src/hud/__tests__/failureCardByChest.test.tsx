/**
 * failureCardByChest.test.tsx: the tutorial's finish chest and the two cards that find their own place (hud/cardPlace.ts).
 *
 * The blueprint card keeps clear of the chest, and waits while the chest leaves it no room. The card of a ride that did
 * not happen (hud/FailureLine.tsx) must be read at once: it stands in its own place wherever the chest is.
 *
 * The cards' own code and the real hook, over a page of one stack at 390x844; only the line they measure is made here.
 */
import { createElement } from 'react'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const page = vi.hoisted(() => {
  const line = { offsetLeft: 0, offsetTop: 100, contains: () => false, closest: () => null, getBoundingClientRect: () => ({ left: 8, top: 156, right: 8, bottom: 156, width: 0, height: 0 }), parentElement: { getBoundingClientRect: () => ({ left: 8, top: 56, right: 200, bottom: 156, width: 192, height: 100 }) } }
  return { line: { current: line } }
})
vi.mock('../cardPlace', async (actual) => {
  const real = await actual<typeof import('../cardPlace')>()
  return { ...real, useCardPlace: (_line: unknown, due: boolean, plan?: import('../cardPlace').CardPlan) => real.useCardPlace(page.line as never, due, plan) }
})

import { CARD_SIZES, useCardPlace, type CardSpot } from '../cardPlace'
import { FailureLine } from '../FailureLine'
import { setFinishChestBox } from '../../store/finishChestBox'
import { useToast } from '../../store/useToast'
import { mount, settled, type Mounted } from '../../test/elementRoot'

const HOME = { left: 8, top: 156 }
/** The chest where both cards have their own place, and one that fills the screen. */
const OVER_HOME = { left: 0, top: 120, right: 300, bottom: 330 }
const EVERYWHERE = { left: 0, top: 0, right: 390, bottom: 844 }

let spot: CardSpot | null = null
/** Placed as the blueprint card is (hud/BlueprintUnlockChip.tsx): the hook with no plan of its own. */
function Blueprint(): null {
  spot = useCardPlace({ current: null }, true).spot
  return null
}
const moved = (m: Mounted): { moved: boolean; dx: unknown; dy: unknown } => {
  const line = m.all().find((h) => /failureline/.test(String(h.props.className)))!
  const style = line.props.style as Record<string, string>
  return { moved: /is-moved/.test(String(line.props.className)), dx: style['--card-dx'], dy: style['--card-dy'] }
}
const STILL = { moved: false, dx: '0px', dy: '0px' }
const chest = async (box: typeof OVER_HOME | null): Promise<void> => { setFinishChestBox(box); await settled(); await settled() }

beforeAll(() => {
  vi.stubGlobal('window', { innerWidth: 390, innerHeight: 844, setTimeout, clearTimeout, addEventListener: () => {}, removeEventListener: () => {}, matchMedia: () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }) })
  vi.stubGlobal('document', { querySelectorAll: () => [], querySelector: () => null, addEventListener: () => {}, removeEventListener: () => {}, body: null, activeElement: null })
  vi.stubGlobal('requestAnimationFrame', (f: () => void) => setTimeout(f, 0))
  vi.stubGlobal('cancelAnimationFrame', (n: ReturnType<typeof setTimeout>) => clearTimeout(n))
})
afterAll(() => { vi.unstubAllGlobals() })
beforeEach(() => {
  setFinishChestBox(null)
  useToast.getState().fail({ about: 'ride', label: 'YOUR RIDE DID NOT HAPPEN', meta: 'HOSAKA did not finish it. Your sats are back on your HOSAKA balance.', mark: 'hosaka' })
})
afterEach(() => { setFinishChestBox(null); useToast.setState({ toast: null, failure: null }) })

describe('by the tutorial\'s finish chest', () => {
  it('the chest where the cards stand: the failure card stays, the blueprint card moves off it', async () => {
    setFinishChestBox(OVER_HOME)
    const m = await mount(createElement(FailureLine)), b = await mount(createElement(Blueprint))
    expect(moved(m)).toEqual(STILL)
    expect(m.says('YOUR RIDE DID NOT HAPPEN')).toBe(true)
    expect(spot).toMatchObject({ home: false })
    const s = spot!, z = CARD_SIZES[s.size]!
    expect(s.left < OVER_HOME.right && s.left + z.w > OVER_HOME.left && s.top < OVER_HOME.bottom && s.top + z.h > OVER_HOME.top).toBe(false)
    await m.unmount(); await b.unmount()
  })

  it('a look round that brings the chest there, and away: the failure card never moves, the blueprint card goes', async () => {
    const m = await mount(createElement(FailureLine)), b = await mount(createElement(Blueprint))
    expect(spot).toMatchObject({ ...HOME, home: true })
    for (const box of [OVER_HOME, { ...OVER_HOME, left: 40 }, null]) {
      await chest(box)
      expect(moved(m)).toEqual(STILL)
      if (box === OVER_HOME) expect(spot).toMatchObject({ home: false })
    }
    await m.unmount(); await b.unmount()
  })

  it('no room beside the chest: the blueprint card waits until there is, the failure card is up all the while', async () => {
    setFinishChestBox(EVERYWHERE)
    const m = await mount(createElement(FailureLine)), b = await mount(createElement(Blueprint))
    expect(spot).toBeNull()
    expect(moved(m)).toEqual(STILL)
    expect(m.says('YOUR RIDE DID NOT HAPPEN')).toBe(true)
    await chest(null)
    expect(spot).toMatchObject({ ...HOME, home: true })
    expect(moved(m)).toEqual(STILL)
    await m.unmount(); await b.unmount()
  })
})
