/**
 * brawlerRound11.test.tsx - the Brawler, round 11 (owner, 2026-12-29, after flying the combined build): the WORK PAD's
 * button held through its warm-up (its bar filling, the ring at the cross), the pad marker beside UTILITY that goes when
 * a menu opens, held weapons aiming on when the camera falls back into the cockpit, and the cockpit's two strafe lights
 * lit only while sliding their way while the hull's red side lights stay lit. Nothing here sends anything.
 */

const win = Object.assign(new EventTarget(), { setInterval, clearInterval, setTimeout, clearTimeout })
;(globalThis as { window?: unknown }).window = (globalThis as { window?: unknown }).window ?? win
if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
    key: () => null,
    get length() { return mem.size },
  }
}

import '../../../../test/materialsOn'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('../../../../terrain/HeldCompiler', () => ({ HeldCompiler: () => null }))

import { createElement } from 'react'
import { mount, settled, type Host, type Mounted } from '../../../../test/elementRoot'
import { SeatWeaponTools } from '../../../../terrain/TerrainView'
import { HOLDS } from '../../../../terrain/HoldRing'
import { HOLD_ACTIONS } from '../../../../terrain/holdProgress'
import { BRAWLER } from '../../shipDef'
import { useShip } from '../../../../store/useShip'
import { resetSeatWeaponForTest, toggleWeaponMenu, holdFire, useSeatGun } from '../../../../store/useSeatWeapon'
import { closeUtilityMenu, releaseWorkPad, resetSeatUtilityForTest, toggleUtilityMenu, usePadHold, useUtilityMenu, useWorkPad } from '../../../../store/useSeatUtility'
import { seatAimOf, useFollowView } from '../../../../store/followView'
import * as packed from '../brawlerData'
import { setBrawlerDataForTest } from '../data'
import { LIGHT, brawlerParts } from '../model'
import { DASH_LEVEL, GLOW_FROM, SIDE_LEVEL, buildBrawlerLights } from '../lights'

const seat = (on: boolean): void => { useShip.setState({ seated: on ? BRAWLER : null }) }
const byClass = (m: Mounted, cls: string): Host | undefined => m.all().find((h) => String(h.props.className ?? '').split(' ').includes(cls))
const ev = { preventDefault() {}, stopPropagation() {}, pointerId: 1, pointerType: 'touch', currentTarget: { releasePointerCapture() {}, setPointerCapture() {} } }
const down = (h: Host): void => { (h.props.onPointerDown as (e: unknown) => void)(ev) }
const up = (h: Host): void => { (h.props.onPointerUp as (e: unknown) => void)(ev) }
const padOut = (): void => { useWorkPad.setState({ placed: { kind: BRAWLER.id, at: { x: 0n, y: 0n, z: 0n }, plane: 0, down: { axis: 'y', dir: -1 }, fwd: [0, 0, -1], side: 16 } }) }

afterEach(() => {
  seat(false)
  resetSeatUtilityForTest()
  resetSeatWeaponForTest()
  useFollowView.setState({ on: false, outside: false, away: false })
  vi.useRealTimers()
})

describe('the WORK PAD: a 2 s warm-up to set it down, stowed at once', () => {
  it('its button held: the warm-up runs on its bar and the ring at the cross; let go sooner, nothing is set down and the menu stays', async () => {
    seat(true)
    const m = await mount(createElement(SeatWeaponTools, { holds: BRAWLER.weapon!, utility: BRAWLER.utility!, theme: BRAWLER.seatButtons, keys: BRAWLER.seatKeys }))
    try {
      toggleUtilityMenu()
      await settled()
      const pad = (): Host => byClass(m, 'terrain-act--pad')!
      down(pad())
      await settled()
      expect(usePadHold.getState().since).not.toBeNull()
      expect(usePadHold.getState().ms).toBe(2000)
      expect(String(pad().props.className)).toContain('is-holding')
      expect((pad().props.style as Record<string, string>)['--hold-ms']).toBe('2000ms')
      expect(m.all().some((h) => String(h.props.className ?? '').includes('terrain-act__bar') && m.all().indexOf(h) > m.all().indexOf(pad()))).toBe(true)
      // A tap elsewhere while it warms folds nothing.
      const { foldUtilityOnTap } = await import('../../../../store/useSeatUtility')
      foldUtilityOnTap({ closest: () => null } as unknown as EventTarget)
      expect(useUtilityMenu.getState().open).toBe(true)
      up(pad())
      await settled()
      expect(usePadHold.getState().since).toBeNull()
      expect(useWorkPad.getState().placed).toBeNull()
      expect(useUtilityMenu.getState().open).toBe(true)
      expect(String(pad().props.className)).not.toContain('is-holding')
    } finally { await m.unmount() }
  })

  it('held the full 2 s it asks to set the pad down (no field here: nothing, and no warm-up left); with the pad out, a press stows it at once', async () => {
    vi.useFakeTimers()
    seat(true)
    const { holdWorkPad } = await import('../../../../store/useSeatUtility')
    expect(holdWorkPad(0)).toBe('warming')
    vi.advanceTimersByTime(1999)
    expect(usePadHold.getState().since).toBe(0)
    vi.advanceTimersByTime(1)
    expect(usePadHold.getState().since).toBeNull()
    expect(releaseWorkPad()).toBe(false)
    // Out: stowed as it is pressed, no warm-up.
    padOut()
    expect(holdWorkPad()).toBe('stowed')
    expect(useWorkPad.getState().placed).toBeNull()
    expect(usePadHold.getState().since).toBeNull()
  })

  it('out of the seat during the warm-up: it ends, and nothing is set down', async () => {
    vi.useFakeTimers()
    seat(true)
    const { holdWorkPad } = await import('../../../../store/useSeatUtility')
    holdWorkPad()
    seat(false)
    expect(usePadHold.getState().since).toBeNull()
    vi.advanceTimersByTime(5000)
    expect(useWorkPad.getState().placed).toBeNull()
  })

  it('the ring at the cross has the warm-up, in the pad\'s colour', () => {
    expect(HOLDS.some((h) => h.action === HOLD_ACTIONS.workpad)).toBe(true)
    expect(HOLD_ACTIONS.workpad.label).toBe('WORK PAD')
  })
})

describe('the pad marker beside UTILITY', () => {
  it('shows while the seat\'s pad is out; gone while UTILITY or HARDPOINT is open; never without a pad', async () => {
    seat(true)
    const m = await mount(createElement(SeatWeaponTools, { holds: BRAWLER.weapon!, utility: BRAWLER.utility!, theme: BRAWLER.seatButtons, keys: BRAWLER.seatKeys }))
    const mark = (): boolean => m.all().some((h) => h.props['data-pad-mark'] !== undefined)
    try {
      expect(mark()).toBe(false)
      padOut()
      await settled()
      expect(mark()).toBe(true)
      // A lucide icon alone, no words.
      const chip = m.all().find((h) => h.props['data-pad-mark'] !== undefined)!
      expect(String(chip.props.className)).toContain('seat-pad-mark')
      toggleUtilityMenu()
      await settled()
      expect(mark()).toBe(false)
      closeUtilityMenu()
      await new Promise((r) => setTimeout(r, 250))
      await settled()
      expect(mark()).toBe(true)
      toggleWeaponMenu()
      await settled()
      expect(mark()).toBe(false)
    } finally { await m.unmount() }
  })
})

describe('weapons held when the camera falls back into the cockpit', () => {
  it('VIEW behind a ship aims from the ship while the camera is out, and through the camera at the eye once it slid back in for want of room', () => {
    expect(seatAimOf(true, true, true, true)).toBe('ship')
    // The camera squeezed back into the cockpit: VIEW is still on, so the tools "rest", but the seat aims on.
    expect(seatAimOf(true, true, true, false)).toBe('camera')
    // First person: through the camera.
    expect(seatAimOf(true, false, false, false)).toBe('camera')
    // On its way back after VIEW is closed, or not in a seat: nothing.
    expect(seatAimOf(true, true, false, true)).toBeNull()
    expect(seatAimOf(false, false, true, true)).toBeNull()
  })

  it('FIRE stays held as the camera comes in and goes out again', () => {
    seat(true)
    holdFire(5)
    useFollowView.setState({ on: true, outside: true, away: true })
    useFollowView.setState({ outside: false, away: false })
    expect(useSeatGun.getState().since).toBe(5)
    useFollowView.setState({ outside: true, away: true })
    expect(useSeatGun.getState().since).toBe(5)
  })
})

describe('the strafe lights', () => {
  beforeAll(() => setBrawlerDataForTest(packed as never))
  afterAll(() => setBrawlerDataForTest(null))
  const kinds = (g: ReturnType<ReturnType<typeof brawlerParts>['lights']['geometry']>): Map<number, number> => {
    const fx = g.getAttribute('aFx')
    const out = new Map<number, number>()
    for (let i = 0; i < fx.count; i += 3) { const k = Math.round(fx.getW(i)); out.set(k, (out.get(k) ?? 0) + 1) }
    return out
  }

  it('from the seat, the sill\'s two are DASH and the shoulder stones SIDE; outside, no DASH', () => {
    const seatK = kinds(brawlerParts('seat').lights.geometry())
    expect(seatK.get(LIGHT.DASH)).toBe(48)
    expect(seatK.get(LIGHT.SIDE)).toBe(48)
    const outK = kinds(brawlerParts('outside').lights.geometry())
    expect(outK.get(LIGHT.DASH) ?? 0).toBe(0)
    expect(outK.get(LIGHT.SIDE)).toBe(48)
  })

  it('DASH is an ember until you slide its way and blooms then; SIDE is always lit (round 10, as it is)', () => {
    expect(SIDE_LEVEL).toEqual({ rest: 1.2, slide: 1.0 })
    expect(DASH_LEVEL.rest * 0.6).toBeLessThan(GLOW_FROM)
    expect((DASH_LEVEL.rest + DASH_LEVEL.slide) * 0.6).toBeGreaterThanOrEqual(1)
    const l = buildBrawlerLights(brawlerParts('seat').lights)
    const frag = (l.mesh.material as unknown as { fragmentShader: string }).fragmentShader
    expect(frag).toContain(`is(${LIGHT.DASH.toFixed(1)})) { level = ${DASH_LEVEL.rest.toFixed(2)} + ${DASH_LEVEL.slide.toFixed(2)} * clamp(uStrafe * vSide`)
    // Only SIDE and GATHER never sleep: DASH sleeps with the ship.
    expect(frag).toMatch(/bool always = is\(3\.0\) \|\| is\(8\.0\);/)
    l.dispose()
  })
})
