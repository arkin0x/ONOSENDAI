/**
 * panelMotion.test.ts - the held launch panel's states (owner, 2026-12-16):
 * idle, the cover opening over the spin-up with a slight overshoot, armed,
 * flashing on each missile, closing from wherever it was when let go
 * (mid-open included); reduced motion opens fast with no overshoot and holds
 * a steady glow.
 */

import { describe, expect, it } from 'vitest'
import { BUTTON_STEADY, COVER_CLOSE_MS, COVER_OPEN_REDUCED_MS, PanelMotion, easeOutBack, type PanelInput } from '../panelMotion'
import { LAUNCH_EVERY_MS, LAUNCH_SPINUP_MS } from '../swarmRules'

const idle: PanelInput = { phase: 'idle', since: null, firingAt: null, lastLaunchAt: null, ammo: 10, reduced: false }

describe('the held launch panel', () => {
  it('idle: shut, dark', () => {
    expect(new PanelMotion().step(idle, 0)).toEqual({ state: 'idle', cover: 0, toggle: 0, light: 0, button: 0 })
  })

  it('opening: the cover swings open over the 3 s spin-up, overshooting a little before it seats; still dark', () => {
    const m = new PanelMotion()
    const at = (t: number) => m.step({ ...idle, phase: 'spinning', since: 0 }, t)
    expect(at(0).cover).toBeCloseTo(0)
    const mid = at(LAUNCH_SPINUP_MS / 2)
    expect(mid.state).toBe('opening')
    expect(mid.cover).toBeGreaterThan(0.5)
    expect(mid.light).toBe(0)
    expect(mid.button).toBe(0)
    let peak = 0
    for (let t = 0; t <= LAUNCH_SPINUP_MS; t += 30) peak = Math.max(peak, at(t).cover)
    expect(peak).toBeGreaterThan(1)
    expect(peak).toBeLessThan(1.15)
    expect(at(LAUNCH_SPINUP_MS).cover).toBeCloseTo(1)
    expect(easeOutBack(1)).toBeCloseTo(1)
  })

  it('armed: open, toggle flipped, light on; the button dark until a missile leaves', () => {
    const p = new PanelMotion().step({ ...idle, phase: 'firing', firingAt: 3000 }, 3010)
    expect(p).toMatchObject({ state: 'armed', cover: 1, toggle: 1, light: 1, button: 0 })
  })

  it('firing: the button flashes on each missile, so on the 200 ms beat', () => {
    const m = new PanelMotion()
    const at = (last: number, t: number) => m.step({ ...idle, phase: 'firing', firingAt: 3000, lastLaunchAt: last }, t)
    const on = at(3000, 3000).button
    const off = at(3000, 3000 + LAUNCH_EVERY_MS - 1).button
    expect(on).toBeCloseTo(1)
    expect(off).toBeLessThan(0.3)
    expect(at(3200, 3200).button).toBeCloseTo(1)
    expect(at(3200, 3200).state).toBe('firing')
  })

  it('at 0 missiles the cover can open, but no missile leaves, so the button never flashes', () => {
    const m = new PanelMotion()
    expect(m.step({ ...idle, ammo: 0, phase: 'spinning', since: 0 }, 2000).cover).toBeGreaterThan(0.5)
    const armed = m.step({ ...idle, ammo: 0, phase: 'firing', firingAt: 3000, lastLaunchAt: null }, 3000)
    expect(armed.button).toBe(0)
  })

  it('closing: let go, the cover returns shut from where it was, the light and the button off at once', () => {
    const m = new PanelMotion()
    m.step({ ...idle, phase: 'firing', firingAt: 3000, lastLaunchAt: 3000 }, 3050)
    const c = m.step(idle, 4000)
    expect(c.state).toBe('closing')
    expect(c.cover).toBeCloseTo(1)
    expect(c.light).toBe(0)
    expect(c.button).toBe(0)
    expect(m.step(idle, 4000 + COVER_CLOSE_MS / 2).cover).toBeLessThan(1)
    expect(m.step(idle, 4000 + COVER_CLOSE_MS).state).toBe('idle')
    expect(m.step(idle, 4000 + COVER_CLOSE_MS).cover).toBe(0)
  })

  it('let go mid-open: it closes from that point, never from fully open', () => {
    const m = new PanelMotion()
    const part = m.step({ ...idle, phase: 'spinning', since: 0 }, 600).cover
    expect(part).toBeGreaterThan(0.1)
    expect(part).toBeLessThan(0.9)
    const c = m.step(idle, 600)
    expect(c.state).toBe('closing')
    expect(c.cover).toBeCloseTo(part)
    expect(m.step(idle, 600 + COVER_CLOSE_MS * 0.5).cover).toBeLessThan(part)
  })

  it('reduced motion: opens fast with no overshoot, and holds a steady glow while firing', () => {
    const m = new PanelMotion()
    let peak = 0
    for (let t = 0; t <= LAUNCH_SPINUP_MS; t += 10) peak = Math.max(peak, m.step({ ...idle, reduced: true, phase: 'spinning', since: 0 }, t).cover)
    expect(peak).toBeLessThanOrEqual(1)
    expect(m.step({ ...idle, reduced: true, phase: 'spinning', since: 0 }, COVER_OPEN_REDUCED_MS).cover).toBeCloseTo(1)
    const a = m.step({ ...idle, reduced: true, phase: 'firing', firingAt: 0, lastLaunchAt: 0 }, 0).button
    const b = m.step({ ...idle, reduced: true, phase: 'firing', firingAt: 0, lastLaunchAt: 0 }, 150).button
    expect(a).toBe(BUTTON_STEADY)
    expect(b).toBe(BUTTON_STEADY)
  })
})
