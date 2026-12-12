/**
 * useOffer.test.ts - the one action the next commit takes, as the button
 * names it, and the HOSAKA card being asked for per cursor.
 */

import { describe, expect, it } from 'vitest'

;(globalThis as { window?: unknown }).window ??= globalThis

import { nextAction, nextActionFor, offerNeed, offerViewFor, offloadFromFor, routeCeilings, useOffer } from '../useOffer'
import { useCyberspace } from '../useCyberspace'
import { useCalibration } from '../../lib/calibration'
import { PAYMENT_SECONDS, offloadFrom, walkSeconds } from '../../lib/crossover'
import { experienceRatio, useExperience } from '../../lib/experience'
import { cloudHopsSold } from '../../lib/hosaka'
import { planSummary } from '../../lib/movePlan'
import { OFFER_LEAD_BEYOND, actionsOf, offerLead } from '../../lib/offer'

const at = (x: bigint): { x: bigint; y: bigint; z: bigint } => ({ x, y: 0n, z: 0n })
const CAPS = { max_hop_height: 27, max_sidestep_height: 29 }
// A machine that hops to 2^17 and sidesteps to 2^24, as the defaults say.
const next = (cursorX: bigint, limits: typeof CAPS | null = CAPS) => nextActionFor(at(0n), at(cursorX), 0, 17, 24, limits)

describe('nextActionFor', () => {
  it('is nothing with the cursor on the avatar', () => {
    expect(next(0n)).toBeNull()
  })
  it('hops to a cursor within the machine ceiling', () => {
    expect(next(1n << 10n)?.action).toBe('hop')
  })
  it('names a step of the way when the cursor is beyond one hop but a local walk exists', () => {
    const a = next(1n << 22n)
    expect(a && ['hop-to-boundary', 'sidestep'].includes(a.action)).toBe(true)
    expect(a?.step).not.toBeNull()
  })
  it('is OFFLOAD from the start when any step of the way is HOSAKA\'s, with the next step still this machine\'s', () => {
    // An h26 boundary on the way: above the local sidestep ceiling, within HOSAKA's hop cap.
    const a = next(1n << 25n)
    expect(a?.action).toBe('offload')
    expect(a?.step?.source).toBe('local')   // the hop to the boundary is this machine's
    expect(next(1n << 25n, null)?.action).toBe('offload')
    const atWall = (limits: typeof CAPS | null) => nextActionFor(at((1n << 25n) - 1n), at(1n << 25n), 0, 17, 24, limits)
    expect(atWall(CAPS)?.action).toBe('offload')
    expect(atWall(CAPS)?.step?.source).toBe('cloud')
    // HOSAKA has not said what it can: the press asks.
    expect(atWall(null)?.action).toBe('offload')
    expect(atWall(null)?.step).toBeNull()
  })
  it('is TOO FAR past every cap', () => {
    // An h31 boundary: above HOSAKA's sidestep cap too.
    expect(next(1n << 30n)?.action).toBe('too-far')
    expect(next(1n << 30n)?.step).toBeNull()
  })
})

describe('the request', () => {
  it('is per cursor, and NOT NOW clears it', () => {
    useOffer.getState().request('a:b:c:0')
    expect(useOffer.getState().requestedFor).toBe('a:b:c:0')
    useOffer.getState().dismiss('a:b:c:0')
    expect(useOffer.getState().requestedFor).toBeNull()
    expect(useOffer.getState().dismissedFor).toBe('a:b:c:0')
  })
})

// The owner's phone, 2026-12-09: this machine hops to 2^18 and sidesteps to 2^24, HOSAKA hops to 2^30 and sidesteps to
// 2^31, and the move crosses one h20 wall. Locally that is hop to the wall, sidestep, hop on (3 steps); under LOOT
// (the default profile) HOSAKA takes over one above this machine's hop ceiling and hops it outright (1 step).
const HIS_CAPS = { max_hop_height: 30, max_sidestep_height: 31, hop_proof_version: 2 }
const HIS_FROM = at(1n << 18n)
const HIS_TO = at((1n << 19n) + 5n)
const lootFrom = (hop: number, sidestep: number, limits: typeof HIS_CAPS) =>
  offloadFrom('loot', { hopCeiling: hop, sidestepCeiling: sidestep, cloudHop: cloudHopsSold(limits), provider: null, signerKind: 'local' })

describe('the HOSAKA card plans the route the button named', () => {
  it('counts the paid hop when OFFLOAD comes from the profile, and says this machine could walk it', () => {
    const from = lootFrom(18, 24, HIS_CAPS)
    expect(nextActionFor(HIS_FROM, HIS_TO, 0, 18, 24, HIS_CAPS, from)?.action).toBe('offload')
    // Without the profile's take-over height (the card before the fix): the slow local walk, nothing for HOSAKA.
    const before = offerViewFor(HIS_FROM, HIS_TO, 0, 18, 24, HIS_CAPS)
    expect(before?.verdict).toMatchObject({ tier: 'cloud', tallestWall: 20, cloudSteps: 0, steps: 3 })
    // With it, as the button: HOSAKA hops it, 1 of 1, which is what the invoice says after ESTIMATE.
    const view = offerViewFor(HIS_FROM, HIS_TO, 0, 18, 24, HIS_CAPS, from)
    expect(view?.verdict).toMatchObject({ tier: 'cloud', tallestWall: 20, cloudSteps: 1, steps: 1 })
    const route = planSummary(HIS_FROM, HIS_TO, routeCeilings(18, 24, HIS_CAPS, from))
    expect(view?.verdict).toMatchObject({ cloudSteps: route.cloudSteps, steps: route.steps })
    // This machine can make it itself, only slower: the lead says so, with the local walk's length.
    expect(view?.localFeasible).toBe(true)
    expect(view?.localSteps).toBe(3)
    const lead = offerLead(view!.localFeasible ? view!.localSteps : null, view!.localStepsCapped)
    expect(lead).toBe('Your machine can make this move itself in 3 steps. HOSAKA can do it faster, in seconds to minutes. Paid via bitcoin lightning.')
    expect(offerLead(1)).toBe('Your machine can make this move itself in 1 step. HOSAKA can do it faster, in seconds to minutes. Paid via bitcoin lightning.')
    expect(lead).not.toMatch(/capacity/)
    expect(lead).not.toMatch(/\u2014/)
  })

  it('keeps the old lead when no local route exists', () => {
    // An h26 wall: above this machine's h24 sidestep, so nothing local crosses it.
    const view = offerViewFor(at(0n), at(1n << 25n), 0, 17, 24, HIS_CAPS, lootFrom(17, 24, HIS_CAPS))
    expect(view?.localFeasible).toBe(false)
    expect(view?.localSteps).toBeNull()
    expect(view?.verdict.cloudSteps).toBeGreaterThan(0)
    expect(offerLead(view!.localFeasible ? view!.localSteps : null, view!.localStepsCapped)).toBe(OFFER_LEAD_BEYOND)
  })

  it('reads the same from the stores as the store\'s own route does for the same ceilings', () => {
    useCalibration.setState({ hopHeight: 18, sidestepHeight: 24 })
    useCyberspace.setState({
      position: HIS_FROM, cursor: HIS_TO, plane: 0, headPlane: 0, exploreIndex: null, spectate: null, focus: null, transit: null,
      cloud: { ...useCyberspace.getState().cloud, limits: { ...HIS_CAPS, hop_min_msats: 0, deposit_min_msats: 0, deposit_max_msats: 0, invoice_ttl_seconds: 600 }, provider: null },
      cloudPrefs: { ...useCyberspace.getState().cloudPrefs, mode: 'auto', profile: 'loot' },
    })
    expect(nextAction()?.action).toBe('offload')
    const need = offerNeed()
    expect(need?.verdict).toMatchObject({ cloudSteps: 1, steps: 1 })
    // The commit's ceilings (useCyberspace cloudCeilings): the route the invoice counts.
    const cal = useCalibration.getState()
    const s = useCyberspace.getState()
    const storeFrom = offloadFrom(s.cloudPrefs.profile, {
      hopCeiling: Math.min(20, cal.hopHeight), sidestepCeiling: cal.sidestepHeight, cloudHop: cloudHopsSold(HIS_CAPS),
      provider: null, signerKind: s.signerKind, cantorMsByHeight: cal.cantorMsByHeight, sha256PerSec: cal.sha256PerSec, experience: experienceRatio(),
    })
    const invoice = planSummary(HIS_FROM, HIS_TO, { hop: Math.min(20, cal.hopHeight), sidestep: cal.sidestepHeight, cloudHop: cloudHopsSold(HIS_CAPS), cloudSidestep: 31, offloadFrom: storeFrom })
    expect(need?.verdict).toMatchObject({ cloudSteps: invoice.cloudSteps, steps: invoice.steps })
  })
})

describe('the take-over height under TIME', () => {
  // A machine whose sidestep is slow (10k hashes a second), so crossing an h20 wall on foot takes a while; HOSAKA
  // says every hop takes half that walk less the payment. Taken at its word, the paid hop is quicker and OFFLOAD
  // buys it. Once this identity's jobs have run four times over HOSAKA's estimates, the walk is quicker after all.
  const HIS_LIMITS = { ...HIS_CAPS, hop_min_msats: 0, deposit_min_msats: 0, deposit_max_msats: 0, invoice_ttl_seconds: 600 }
  const setUp = (ratio: number | null) => {
    useCalibration.setState({ hopHeight: 18, sidestepHeight: 24, sha256PerSec: 10_000, cantorMsByHeight: undefined })
    const walk = walkSeconds(20, { hopCeiling: 18, sidestepCeiling: 24, cloudHop: 30, cantorMsByHeight: null, sha256PerSec: 10_000, ladder: null, signerKind: 'local' })
    expect(walk).toBeGreaterThan(PAYMENT_SECONDS)
    const ladder = [{ max_height: 30, est_seconds: (walk - PAYMENT_SECONDS) / 2 }]
    useCyberspace.setState({
      position: HIS_FROM, cursor: HIS_TO, plane: 0, headPlane: 0, exploreIndex: null, spectate: null, focus: null, transit: null, signerKind: 'local',
      cloud: { ...useCyberspace.getState().cloud, limits: HIS_LIMITS, provider: { pricing: { hop: ladder } } as never },
      cloudPrefs: { ...useCyberspace.getState().cloudPrefs, mode: 'auto', profile: 'time' },
    })
    const sample = (actual: number) => ({ estimated: 10, actual, height: 20, action: 'hop', at: 1 })
    useExperience.setState({ samples: ratio === null ? [] : [sample(10 * ratio), sample(10 * ratio)] })
  }
  // The commit's own offloadFrom (useCyberspace cloudCeilings), with the experience it passes.
  const storeFrom = () => {
    const cal = useCalibration.getState()
    const s = useCyberspace.getState()
    return offloadFrom(s.cloudPrefs.profile, {
      hopCeiling: Math.min(20, cal.hopHeight), sidestepCeiling: cal.sidestepHeight, cloudHop: cloudHopsSold(HIS_LIMITS),
      provider: s.cloud.provider ?? null, signerKind: s.signerKind, cantorMsByHeight: cal.cantorMsByHeight, sha256PerSec: cal.sha256PerSec, experience: experienceRatio(),
    })
  }
  const shared = () => {
    const cal = useCalibration.getState()
    const s = useCyberspace.getState()
    return offloadFromFor(s.cloudPrefs.profile, cal.hopHeight, cal.sidestepHeight, HIS_LIMITS, {
      provider: s.cloud.provider ?? null, signerKind: s.signerKind, cantorMsByHeight: cal.cantorMsByHeight, sha256PerSec: cal.sha256PerSec, experience: experienceRatio(),
    })
  }
  const storeRoute = () => {
    const cal = useCalibration.getState()
    return planSummary(HIS_FROM, HIS_TO, { hop: Math.min(20, cal.hopHeight), sidestep: cal.sidestepHeight, cloudHop: cloudHopsSold(HIS_LIMITS), cloudSidestep: 31, offloadFrom: storeFrom() })
  }

  it('buys the hop on HOSAKA\'s word, and the button, the card and the commit agree', () => {
    setUp(null)
    expect(shared()).toBe(storeFrom())
    expect(storeFrom()).toBeLessThanOrEqual(20)
    expect(nextAction()?.action).toBe('offload')
    expect(offerNeed()?.verdict).toMatchObject({ cloudSteps: 1, steps: 1 })
    expect(offerNeed()?.verdict).toMatchObject({ cloudSteps: storeRoute().cloudSteps, steps: storeRoute().steps })
  })

  it('walks once HOSAKA\'s jobs have run slower than it says, and all three still agree', () => {
    setUp(4)
    expect(experienceRatio()).toBe(4)
    expect(shared()).toBe(storeFrom())
    expect(storeFrom()).toBeGreaterThan(20)
    expect(nextAction()?.action).not.toBe('offload')
    expect(storeRoute().cloudSteps).toBe(0)
    // The card is not offered for a walk the button takes itself; its count, if read, is the commit's.
    const need = offerNeed()
    expect(need?.verdict).toMatchObject({ cloudSteps: storeRoute().cloudSteps, steps: storeRoute().steps })
    useExperience.setState({ samples: [] })
  })
})

describe('the count', () => {
  it('is singular when the total is one', () => {
    expect(actionsOf(1, 1)).toBe('1 of 1 action')
    expect(actionsOf(0, 3)).toBe('0 of 3 actions')
    expect(actionsOf(2, 2)).toBe('2 of 2 actions')
  })
})
