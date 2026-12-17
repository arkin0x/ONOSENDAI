/**
 * panelMotion.test.ts - the held launch panel's states (owner, 2026-12-16):
 * idle, the cover opening over the spin-up with a slight overshoot, armed,
 * flashing on each missile, closing from wherever it was when let go
 * (mid-open included); reduced motion opens fast with no overshoot and holds
 * a steady glow.
 */

import { describe, expect, it } from 'vitest'
import { BUTTON_REST, BUTTON_STEADY, COVER_CLOSE_MS, COVER_OPEN_REDUCED_MS, PanelMotion, easeOutBack, type PanelInput, type PanelPose } from '../panelMotion'
import { LAUNCH_EVERY_MS, LAUNCH_SPINUP_MS, READY_LIGHT_MS } from '../swarmRules'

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

  it('ready: the button lights READY_LIGHT_MS (0.5 s) before the first missile, flashing on the beat; the cover and arming light keep their time', () => {
    expect(READY_LIGHT_MS).toBe(500)
    const m = new PanelMotion()
    const at = (t: number, more: Partial<PanelInput> = {}) => m.step({ ...idle, phase: 'spinning', since: 0, ...more }, t)
    const lit = LAUNCH_SPINUP_MS - READY_LIGHT_MS
    // Dark until 2.5 s.
    expect(at(lit - 1)).toMatchObject({ state: 'opening', button: 0, light: 0 })
    // At 2.5 s: lit, a flash at full; falling to rest between beats; full again on the next beat.
    expect(at(lit)).toMatchObject({ state: 'ready', light: 0, toggle: 0 })
    expect(at(lit).button).toBeCloseTo(1)
    expect(at(lit + LAUNCH_EVERY_MS - 1).button).toBeCloseTo(BUTTON_REST)
    expect(at(lit + LAUNCH_EVERY_MS).button).toBeCloseTo(1)
    // The cover moves exactly as it does without the light.
    const plain = new PanelMotion().step({ ...idle, phase: 'spinning', since: 0, readyMs: 0 }, lit + 120)
    expect(plain.button).toBe(0)
    expect(at(lit + 120).cover).toBeCloseTo(plain.cover)
    // Tuned: lit a second early.
    expect(new PanelMotion().step({ ...idle, phase: 'spinning', since: 0, readyMs: 1000 }, LAUNCH_SPINUP_MS - 1000).state).toBe('ready')
    expect(new PanelMotion().step({ ...idle, phase: 'spinning', since: 0, readyMs: 1000 }, LAUNCH_SPINUP_MS - 1001).button).toBe(0)
    // No missiles: never lit.
    expect(new PanelMotion().step({ ...idle, phase: 'spinning', since: 0, ammo: 0 }, lit + 100).button).toBe(0)
  })

  it('ready, reduced motion: a steady glow, no flash', () => {
    const m = new PanelMotion()
    const lit = LAUNCH_SPINUP_MS - READY_LIGHT_MS
    for (const t of [lit, lit + 25, lit + 49, lit + 300]) expect(m.step({ ...idle, phase: 'spinning', since: 0, reduced: true }, t).button).toBe(BUTTON_STEADY)
  })

  it('let go inside the last half second: dark at once, the cover shutting', () => {
    const m = new PanelMotion()
    const lit = LAUNCH_SPINUP_MS - READY_LIGHT_MS
    expect(m.step({ ...idle, phase: 'spinning', since: 0 }, lit + 200).state).toBe('ready')
    const let_go = m.step(idle, lit + 210)
    expect(let_go.state).toBe('closing')
    expect(let_go.button).toBe(0)
    expect(m.step(idle, lit + 210 + COVER_CLOSE_MS).state).toBe('idle')
  })

  it('from ready to firing with no dark beat: lit on the spin-up\'s last frame and its first', () => {
    const m = new PanelMotion()
    expect(m.step({ ...idle, phase: 'spinning', since: 0 }, LAUNCH_SPINUP_MS - 1).button).toBeGreaterThan(0)
    expect(m.step({ ...idle, phase: 'firing', firingAt: LAUNCH_SPINUP_MS }, LAUNCH_SPINUP_MS).button).toBeGreaterThan(0)
  })

  it('armed: open, toggle flipped, light on; with no missiles the button dark (none leaves)', () => {
    const p = new PanelMotion().step({ ...idle, phase: 'firing', firingAt: 3000, ammo: 0 }, 3010)
    expect(p).toMatchObject({ state: 'armed', cover: 1, toggle: 1, light: 1, button: 0 })
  })

  it('firing: the button flashes on each missile, so on the 50 ms beat', () => {
    const m = new PanelMotion()
    const at = (last: number, t: number) => m.step({ ...idle, phase: 'firing', firingAt: 3000, lastLaunchAt: last }, t)
    const on = at(3000, 3000).button
    const off = at(3000, 3000 + LAUNCH_EVERY_MS - 1).button
    expect(on).toBeCloseTo(1)
    expect(off).toBeLessThan(0.3)
    const next = 3000 + LAUNCH_EVERY_MS
    expect(at(next, next).button).toBeCloseTo(1)
    expect(at(next, next).state).toBe('firing')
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

  it('writes into the pose it is given, so a frame makes no object (review of #1301)', () => {
    const m = new PanelMotion()
    const out: PanelPose = { state: 'idle', cover: 0, toggle: 0, light: 0, button: 0 }
    const a = m.step({ ...idle, phase: 'spinning', since: 0 }, 1500, out)
    const b = m.step({ ...idle, phase: 'firing', firingAt: 3000, lastLaunchAt: 3000 }, 3010, out)
    expect(a).toBe(out)
    expect(b).toBe(out)
    expect(out.state).toBe('firing')
    expect(out.light).toBe(1)
  })
})
