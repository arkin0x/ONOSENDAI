/** What others are told of your ship (ownBody.ts): which one, how hard it pushes, and that it stands parked when the camera lets go of you. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ABOARD, ON_FOOT } from '../../../lib/live/message'
import { shipFlight } from '../../../lib/ships/flight'
import { SAILFIN, SHIP_KINDS, SKIFF } from '../../../lib/ships/shipDef'
import { walkBody, walkFacing } from '../../../lib/walkEye'
import { useCyberspace } from '../../../store/useCyberspace'
import { useShip } from '../../../store/useShip'
import { forgetOwnBody, ownBody } from '../ownBody'

let ms = 1_000
const frame = (): NonNullable<ReturnType<typeof ownBody>> => { ms += 50; const b = ownBody(ms, ms); if (!b) throw new Error('nothing told of'); return b }

beforeEach(() => { useCyberspace.setState({ genesisId: 'b'.repeat(64), walking: true, scaleExp: 0 }) })
afterEach(() => {
  useShip.setState({ seated: null, step: 0 })
  Object.assign(shipFlight, { step: 0, burn: 0, fuelEmpty: false })
  walkFacing.valid = false
  walkBody.identity()
  forgetOwnBody()
})

describe('your ship, as others are told of it', () => {
  it('is the kind you sit in, its throttle step and its afterburner', () => {
    for (const kind of SHIP_KINDS) {
      useShip.setState({ seated: kind }); shipFlight.step = 2; shipFlight.burn = 0.5
      expect(frame()).toMatchObject({ mode: ABOARD, ship: [kind.id, 2, 50], item: '' })
    }
  })
  it('points where you look, up and down with it', () => {
    useShip.setState({ seated: SAILFIN })
    walkFacing.valid = true
    Object.assign(walkFacing.forward, { x: 0, y: 0.5, z: Math.sqrt(0.75) })
    const { look } = frame()
    expect(look[1]).toBeCloseTo(0.5, 5)
    expect(Math.hypot(...look)).toBeCloseTo(1, 5)
  })
  it('stands parked, its nose where it was, when the camera lets go of you', () => {
    useShip.setState({ seated: SKIFF }); shipFlight.step = 1
    walkFacing.valid = true
    Object.assign(walkFacing.forward, { x: 0, y: -0.6, z: 0.8 })
    const flown = frame()
    shipFlight.step = 0
    walkFacing.valid = false
    // A free VIEW of your own: the seat is kept there (store/useShip.ts).
    const { viewing } = useCyberspace.getState()
    useCyberspace.setState({ walking: false, viewing: () => true })
    const parked = frame()
    expect(parked).toMatchObject({ mode: ABOARD, ship: [SKIFF.id, 0, 0] })
    expect(parked.look).toEqual(flown.look)
    useShip.setState({ seated: null })
    useCyberspace.setState({ viewing })
    expect(frame()).toMatchObject({ mode: ON_FOOT, ship: null })
  })
  it('burns nothing once its tank is dry, whatever its throttle says', () => {
    useShip.setState({ seated: SAILFIN })
    Object.assign(shipFlight, { step: 3, burn: 0.4, fuelEmpty: true })
    expect(frame().ship).toEqual([SAILFIN.id, 0, 0])
  })
})
