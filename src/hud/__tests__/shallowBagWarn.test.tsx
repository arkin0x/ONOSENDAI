/**
 * The shallow bag warning (arkinox, 2026-10-19: "i think when hiding a bag we
 * need a clear warning if the depth is <13"). Discovery computes heights 0 to
 * SCAN_MAX_HEIGHT wherever a view stops, so a bag hidden there is found by
 * anyone viewing its region. On the deploy bar the status line says so
 * (FOUND BY anyone viewing here) through SCAN_MAX_HEIGHT, and one height above
 * it says FOUND BY whoever knows this spot, with the past-height sentence as
 * its tooltip (the deploy cards, owner 2026-11-30); the publish confirmation
 * of a shallow LOCAL bag says the same.
 */
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { SCAN_MAX_HEIGHT } from '../../store/useShards'
import { SHALLOW_WARN, shallowBag, shallowExplain } from '../../lib/shallowBag'
import { PAST_HEIGHT_LINE, StatusLine } from '../DeployBar'
import { stripFor, type StripInput } from '../deploy/strip'
import { PublishBody } from '../PublishSwitch'

/** A machine that computes well past discovery's reach, and one that stops at it. */
const FAST = SCAN_MAX_HEIGHT + 8
const SLOW = SCAN_MAX_HEIGHT

/** Attribute-escaped, as React writes a title. */
const attr = (s: string): string => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;')

/** The deploy bar's status line for a plain hide at this height (DeployBar stripFor's inputs, nothing else wrong). */
const NOTHING_WRONG: StripInput = { lookRefusal: null, objectRefusal: null, bagRefusal: null, placedHere: false, roomName: null, chestName: null, cardsLocal: null, leftRegion: false, cut: null, outside: null, shallow: false, shallowTitle: '', pastTitle: PAST_HEIGHT_LINE }
const warnings = (height: number, intoChest = false, localMax = FAST): string =>
  renderToStaticMarkup(<StatusLine strip={stripFor({ ...NOTHING_WRONG, chestName: intoChest ? 'Cache' : null, shallow: shallowBag(height), shallowTitle: shallowExplain(localMax) })} />)

describe('shallowBag', () => {
  it('is every height discovery computes, and none past it', () => {
    expect(shallowBag(0)).toBe(true)
    expect(shallowBag(SCAN_MAX_HEIGHT)).toBe(true)
    expect(shallowBag(SCAN_MAX_HEIGHT + 1)).toBe(false)
  })
})

describe('the status line on the deploy bar', () => {
  it('at SCAN_MAX_HEIGHT says anyone viewing here can find it, its explanation the tooltip', () => {
    const html = warnings(SCAN_MAX_HEIGHT)
    expect(html).toContain('dstrip--amber')
    expect(html).toContain('FOUND BY')
    expect(html).toContain('anyone viewing here')
    expect(html).toContain(`title="${attr(shallowExplain(FAST))}"`)
    expect(html).not.toContain('whoever knows this spot')
  })

  it('at SCAN_MAX_HEIGHT + 1 says only whoever knows the spot finds it, the past-height sentence its tooltip', () => {
    const html = warnings(SCAN_MAX_HEIGHT + 1)
    expect(html).not.toContain('anyone viewing here')
    expect(html).toContain('whoever knows this spot')
    expect(html).toContain(`title="${attr(PAST_HEIGHT_LINE)}"`)
    expect(PAST_HEIGHT_LINE).toContain(`Past height ${SCAN_MAX_HEIGHT}`)
  })

  it('says neither while a shard is aimed into a chest, at any height: it is for the chest', () => {
    for (const h of [SCAN_MAX_HEIGHT, SCAN_MAX_HEIGHT + 1]) {
      const html = warnings(h, true)
      expect(html).toContain('FOR CHEST')
      expect(html).not.toContain('FOUND BY')
    }
  })

  it('says going deeper needs HOSAKA on a machine whose own ceiling discovery already reaches', () => {
    const html = warnings(SCAN_MAX_HEIGHT, false, SLOW)
    expect(html).toContain(`title="${attr(shallowExplain(SLOW))}"`)
    expect(shallowExplain(SLOW)).toContain(`height ${SCAN_MAX_HEIGHT + 1} or more`)
    expect(shallowExplain(SLOW)).toContain('needs HOSAKA')
    expect(shallowExplain(SCAN_MAX_HEIGHT + 1)).not.toContain('HOSAKA')
  })

  it('says height, as the row it warns about does, with the numbers from SCAN_MAX_HEIGHT', () => {
    const tip = shallowExplain(FAST)
    expect(tip).toContain(`height ${SCAN_MAX_HEIGHT} or less`)
    expect(tip).toContain(`height ${SCAN_MAX_HEIGHT + 1} or more`)
    expect(tip.toLowerCase()).not.toContain('depth')
  })
})

describe('PublishBody', () => {
  it('adds the chip line for a shallow LOCAL bag going LIVE', () => {
    const html = renderToStaticMarkup(<PublishBody height={SCAN_MAX_HEIGHT} />)
    expect(html).toContain('pubswitch__shallow')
    expect(html).toContain(SHALLOW_WARN)
  })

  it('leaves it out past SCAN_MAX_HEIGHT, and when the height is unknown', () => {
    for (const height of [SCAN_MAX_HEIGHT + 1, null]) {
      const html = renderToStaticMarkup(<PublishBody height={height} />)
      expect(html).toContain('Anyone who computes the region')
      expect(html).not.toContain(SHALLOW_WARN)
    }
  })
})
