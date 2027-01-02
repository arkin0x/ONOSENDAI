/** What others are told of your ship (ownBody.ts): which one, how hard it pushes, and that it stands parked when the camera lets go of you. */
import { Quaternion, Vector3 } from 'three'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ABOARD, ON_FOOT } from '../../../lib/live/message'
import { shipFlight } from '../../../lib/ships/flight'
import { SAILFIN, SHIP_KINDS, SKIFF } from '../../../lib/ships/shipDef'
import { walkBody, walkEye, walkFacing } from '../../../lib/walkEye'
import { useCyberspace } from '../../../store/useCyberspace'
import { useShip } from '../../../store/useShip'
import { forgetOwnBody, ownBody } from '../ownBody'
import { viewWithUp } from '../../../lib/materials/mossWalls'
import { wellView } from '../../../store/wellHold'
import { resetShipAttForTest, shipAtt, shipAttSet } from '../../../store/shipAttitude'

let ms = 1_000
const { viewing, view } = useCyberspace.getState()
const frame = (): NonNullable<ReturnType<typeof ownBody>> => { ms += 50; const b = ownBody(ms, ms); if (!b) throw new Error('nothing told of'); return b }

/** The camera lets go of you: a free VIEW of your own, where the seat is kept (store/useShip.ts). */
const letGo = (standing: ReturnType<typeof useCyberspace.getState>['standing'] = null): void => useCyberspace.setState({ walking: false, viewing: () => true, standing })

beforeEach(() => { useCyberspace.setState({ genesisId: 'b'.repeat(64), walking: true, scaleExp: 0 }) })
afterEach(() => {
  useCyberspace.setState({ viewing, view, standing: null })
  walkEye.set(0, 0, 0)
  useShip.setState({ seated: null, step: 0 })
  Object.assign(shipFlight, { step: 0, burn: 0, fuelEmpty: false })
  walkFacing.valid = false
  walkBody.identity()
  forgetOwnBody()
  resetShipAttForTest()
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
  it('a flying ship is told as it flies: upside down, rolled or nose straight up, its nose and its top as they are', () => {
    useShip.setState({ seated: SAILFIN })
    shipAtt.on = true
    const s = Math.SQRT1_2
    for (const [nose, top] of [[[0, 0, 1], [0, -1, 0]], [[0, 1, 0], [0, 0, -1]], [[s, 0, s], [0, 1, 0]], [[0, 0, -1], [1, 0, 0]]] as Array<[number[], number[]]>) {
      shipAttSet(nose, top)
      const f = frame()
      expect(f.attitude).toBe(true)
      for (let i = 0; i < 3; i++) { expect(f.look[i]).toBeCloseTo(nose[i], 6); expect(f.up[i]).toBeCloseTo(top[i], 6) }
    }
    // Parked when the camera lets go: the attitude it had, still whole.
    letGo()
    const parked = frame()
    expect(parked.attitude).toBe(true)
    expect(parked.up[0]).toBeCloseTo(1, 6)
    // Out of it, on foot: upright, and no top told.
    shipAtt.on = false
    useShip.setState({ seated: null })
    useCyberspace.setState({ walking: true })
    const foot = frame()
    expect(foot.attitude).toBe(false)
  })
  it('stands parked, its nose where it was, when the camera lets go of you', () => {
    useShip.setState({ seated: SKIFF }); shipFlight.step = 1
    walkFacing.valid = true
    Object.assign(walkFacing.forward, { x: 0, y: -0.6, z: 0.8 })
    const flown = frame()
    shipFlight.step = 0
    walkFacing.valid = false
    letGo()
    const parked = frame()
    expect(parked).toMatchObject({ mode: ABOARD, ship: [SKIFF.id, 0, 0] })
    expect(parked.look).toEqual(flown.look)
    useShip.setState({ seated: null })
    expect(frame()).toMatchObject({ mode: ON_FOOT, ship: null })
  })
  it.each([['in your ship', SAILFIN, ABOARD], ['on foot', null, ON_FOOT]] as const)('stands where you stopped, not at your chain head, %s, and does not leap as the rest lands', (_, seated, mode) => {
    const head = useCyberspace.getState().position, stood = { ...head, x: head.x + 64n }
    useShip.setState({ seated })
    walkEye.set(64, 0, 0)
    frame()
    letGo(stood)
    expect(frame()).toMatchObject({ mode, origin: stood })
    for (const by of [16n, 40n]) {
      useCyberspace.setState({ position: { ...head, x: head.x + by } })
      expect(frame()).toMatchObject({ mode, origin: stood, jump: 0 })
    }
    useCyberspace.setState({ position: { ...stood }, standing: null })
    expect(frame()).toMatchObject({ mode, origin: stood, jump: 0 })
    useCyberspace.setState({ position: head })
  })
  it('keeps its top where it was, flown with the view upside down', () => {
    useCyberspace.setState({ view: new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), Math.PI) })
    useShip.setState({ seated: SKIFF })
    walkFacing.valid = true
    Object.assign(walkFacing.forward, { x: 0, y: 0, z: -1 })
    const flown = frame()
    expect(flown.up[1]).toBeCloseTo(-1, 5)
    letGo()
    expect(frame().up).toEqual(flown.up)
    useShip.setState({ seated: null })
    expect(frame().up).toEqual([0, 1, 0])
  })
  it('burns nothing once its tank is dry, whatever its throttle says', () => {
    useShip.setState({ seated: SAILFIN })
    Object.assign(shipFlight, { step: 3, burn: 0.4, fuelEmpty: true })
    expect(frame().ship).toEqual([SAILFIN.id, 0, 0])
  })
})

describe('your up, as others are told of it, so they stand you out from what you stand on', () => {
  afterEach(() => { wellView.turned = false; wellView.up[0] = 0; wellView.up[1] = 1; wellView.up[2] = 0 })
  it('on a Mossweave wall or ceiling: the face the view was turned to', () => {
    for (const [axis, dir] of [['x', 1], ['z', -1], ['y', -1]] as const) {
      useCyberspace.setState({ view: viewWithUp(view, { axis, dir }) })
      const want = [0, 0, 0]; want['xyz'.indexOf(axis)] = dir
      frame().up.forEach((n, i) => expect(n, `${dir > 0 ? '+' : '-'}${axis}`).toBeCloseTo(want[i], 5))
    }
  })
  it("on a gravity well's curve: the well's own up there", () => {
    wellView.turned = true; wellView.up[0] = 0.6; wellView.up[1] = 0; wellView.up[2] = 0.8
    const { up } = frame()
    expect(up).toEqual([0.6, 0, 0.8])
  })
})
