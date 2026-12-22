/**
 * panelMotion.test.ts - the held launch panel's timeline (owner, 2026-12-17), from the start of the hold: the lid
 * flips open over 150 ms (owner, 2026-12-17); at 1 s the toggle flips on and the yellow light comes on; at 2 s the red button blinks 250
 * ms on, 250 ms off; at 3 s the salvo, the button pushed in for all of it; let go at any point, the lid comes down
 * taking the toggle off with it, the light goes off, the button comes up. Reduced motion: the same, no blink.
 */

import { describe, expect, it } from 'vitest'
import { BUTTON_REST, BUTTON_STEADY, COVER_CLOSE_MS, LIFT_MS, PANEL_TIMING, PRESS_MS, PanelMotion, SWITCH_FLIP_MS, easeOutBack, type PanelInput, type PanelPose } from '../panelMotion'
import { LAUNCH_EVERY_MS, LAUNCH_SPINUP_MS } from '../swarmRules'

const idle: PanelInput = { phase: 'idle', since: null, firingAt: null, lastLaunchAt: null, ammo: 10, reduced: false }
const spin = (more: Partial<PanelInput> = {}): PanelInput => ({ ...idle, phase: 'spinning', since: 0, ...more })
/** The salvo as useSwarm has it at `t` ms into the hold: firing from 3 s, a missile on every beat. */
const salvo = (t: number, more: Partial<PanelInput> = {}): PanelInput => ({ ...idle, phase: 'firing', firingAt: LAUNCH_SPINUP_MS, lastLaunchAt: LAUNCH_SPINUP_MS + Math.floor((t - LAUNCH_SPINUP_MS) / LAUNCH_EVERY_MS) * LAUNCH_EVERY_MS, ...more })

describe('the held launch panel\'s timeline (owner, 2026-12-17)', () => {
  it('the timings are the owner\'s, and the 3 s spin-up and 50 ms beat are unchanged', () => {
    expect(PANEL_TIMING).toEqual({ lidOpenMs: 150, switchAtMs: 1000, blinkAtMs: 2000, blinkMs: 250 })
    expect(LAUNCH_SPINUP_MS).toBe(3000)
    expect(LAUNCH_EVERY_MS).toBe(50)
  })

  it('idle: shut, off, dark, up', () => {
    expect(new PanelMotion().step(idle, 0)).toEqual({ state: 'idle', cover: 0, toggle: 0, light: 0, button: 0, press: 0, trigger: 0, fill: 0 })
  })

  it('75 ms: the lid half way through its 150 ms flip; the toggle off, the light and the button dark', () => {
    const p = new PanelMotion().step(spin(), 75)
    expect(p.state).toBe('opening')
    expect(p.cover).toBeGreaterThan(0.6)
    expect(p.cover).toBeLessThan(1.15)
    expect(p).toMatchObject({ toggle: 0, light: 0, button: 0, press: 0 })
  })

  it('the lid is open by 150 ms, overshooting a little as it seats, and stays open; the rest keeps its times', () => {
    const m = new PanelMotion()
    let peak = 0
    for (let t = 0; t <= 150; t += 5) peak = Math.max(peak, m.step(spin(), t).cover)
    expect(peak).toBeGreaterThan(1)
    expect(peak).toBeLessThan(1.15)
    expect(m.step(spin(), 150).cover).toBeCloseTo(1)
    expect(m.step(spin(), 500).cover).toBeCloseTo(1)
    expect(m.step(spin(), 900).cover).toBeCloseTo(1)
    expect(m.step(spin(), 999)).toMatchObject({ state: 'opening', toggle: 0, light: 0 })
    expect(easeOutBack(1)).toBeCloseTo(1)
  })

  it('1.0 s: the toggle flips on and the yellow light comes on at once; the button still dark', () => {
    const m = new PanelMotion()
    const at1 = m.step(spin(), 1000)
    expect(at1).toMatchObject({ state: 'switched', light: 1, button: 0, press: 0 })
    expect(m.step(spin(), 1000 + SWITCH_FLIP_MS).toggle).toBeCloseTo(1)
    expect(m.step(spin(), 1500)).toMatchObject({ state: 'switched', toggle: 1, light: 1, button: 0 })
  })

  it('2.1 s: the red button blinks on; 2.3 s: off; on again at 2.5 s, off at 2.75 s: two blinks before the salvo', () => {
    const m = new PanelMotion()
    expect(m.step(spin(), 1999).button).toBe(0)
    // Pushed in as it starts to blink (owner, 2026-12-17: the press and the flicker are the warm-up's); the trigger still out.
    expect(m.step(spin(), 2100)).toMatchObject({ state: 'ready', button: 1, light: 1, toggle: 1, press: 1, trigger: 0 })
    expect(m.step(spin(), 2300)).toMatchObject({ state: 'ready', button: 0, light: 1 })
    expect(m.step(spin(), 2500).button).toBe(1)
    expect(m.step(spin(), 2749).button).toBe(1)
    expect(m.step(spin(), 2750).button).toBe(0)
    // No missiles: it never lights.
    expect(new PanelMotion().step(spin({ ammo: 0 }), 2100).button).toBe(0)
  })

  it('3.0 s: the salvo; the button pushed in for all of it, flashing with each missile on the beat', () => {
    const m = new PanelMotion()
    const start = m.step(salvo(3000), 3000)
    expect(start).toMatchObject({ state: 'firing', cover: 1, toggle: 1, light: 1 })
    expect(start.button).toBeCloseTo(1)
    expect(m.step(salvo(3000 + PRESS_MS), 3000 + PRESS_MS).press).toBeCloseTo(1)
    for (const t of [3200, 4000, 6123]) {
      const p = m.step(salvo(t), t)
      expect(p.press).toBe(1)
      expect(p.state).toBe('firing')
    }
    // Between flashes, the rest glow; a new missile, full again.
    expect(m.step(salvo(3049), 3049).button).toBeCloseTo(BUTTON_REST, 1)
    expect(m.step(salvo(3050), 3050).button).toBeCloseTo(1)
  })

  it('after release: the lid comes down taking the toggle off with it, the light off at once, the button back up', () => {
    const m = new PanelMotion()
    m.step(salvo(4000), 4000)
    const c = m.step(idle, 4010)
    expect(c.state).toBe('closing')
    expect(c.cover).toBeCloseTo(1, 1)
    expect(c.light).toBe(0)
    expect(c.button).toBe(0)
    const mid = m.step(idle, 4010 + COVER_CLOSE_MS / 2)
    expect(mid.cover).toBeLessThan(1)
    expect(mid.toggle).toBeLessThan(1)
    expect(mid.toggle).toBeGreaterThan(0)
    expect(mid.press).toBeLessThan(1)
    const shut = m.step(idle, 4010 + Math.max(COVER_CLOSE_MS, LIFT_MS))
    expect(shut).toEqual({ state: 'idle', cover: 0, toggle: 0, light: 0, button: 0, press: 0, trigger: 0, fill: 0 })
  })

  it('released early (1.5 s, the toggle on): the same end, from where it was', () => {
    const m = new PanelMotion()
    m.step(spin(), 1500)
    const c = m.step(idle, 1500)
    expect(c).toMatchObject({ state: 'closing', light: 0, button: 0, press: 0 })
    expect(c.toggle).toBeCloseTo(1)
    expect(m.step(idle, 1500 + COVER_CLOSE_MS / 2).toggle).toBeLessThan(1)
    expect(m.step(idle, 1500 + COVER_CLOSE_MS).state).toBe('idle')
  })

  it('released mid-flip (60 ms): the lid closes from that point, never from fully open', () => {
    const m = new PanelMotion()
    const part = m.step(spin(), 60).cover
    expect(part).toBeLessThan(1)
    const c = m.step(idle, 60)
    expect(c.state).toBe('closing')
    expect(c.cover).toBeCloseTo(part)
    expect(m.step(idle, 60 + COVER_CLOSE_MS / 2).cover).toBeLessThan(part)
  })

  it('reduced motion: the same states, no overshoot, and no blink: steady from 2 s and while firing', () => {
    const m = new PanelMotion()
    let peak = 0
    for (let t = 0; t <= 1000; t += 10) peak = Math.max(peak, m.step(spin({ reduced: true }), t).cover)
    expect(peak).toBeLessThanOrEqual(1)
    expect(m.step(spin({ reduced: true }), 150).cover).toBeCloseTo(1)
    expect(m.step(spin({ reduced: true }), 1000)).toMatchObject({ state: 'switched', light: 1 })
    for (const t of [2000, 2100, 2300, 2600, 2999]) expect(m.step(spin({ reduced: true }), t).button).toBe(BUTTON_STEADY)
    expect(m.step(salvo(3010, { reduced: true }), 3010).button).toBe(BUTTON_STEADY)
    expect(m.step(salvo(3010 + PRESS_MS, { reduced: true }), 3010 + PRESS_MS).press).toBeCloseTo(1)
  })

  it('tuned: the timeline follows its numbers', () => {
    const timing = { lidOpenMs: 300, switchAtMs: 600, blinkAtMs: 1500, blinkMs: 100 }
    const m = new PanelMotion()
    expect(m.step(spin({ timing }), 300).cover).toBeCloseTo(1)
    expect(m.step(spin({ timing }), 600).light).toBe(1)
    expect(m.step(spin({ timing }), 1550).button).toBe(1)
    expect(m.step(spin({ timing }), 1650).button).toBe(0)
  })

  it('at 0 missiles the lid opens and the toggle flips, but the button never lights; the salvo pushes it in, dark', () => {
    const m = new PanelMotion()
    expect(m.step(spin({ ammo: 0 }), 2500)).toMatchObject({ light: 1, button: 0 })
    const armed = m.step({ ...idle, ammo: 0, phase: 'firing', firingAt: 3000, lastLaunchAt: null }, 3000 + PRESS_MS)
    expect(armed).toMatchObject({ state: 'armed', button: 0 })
    expect(armed.press).toBeCloseTo(1)
  })

  it('writes into the pose it is given, so a frame makes no object (review of #1301)', () => {
    const m = new PanelMotion()
    const out: PanelPose = { state: 'idle', cover: 0, toggle: 0, light: 0, button: 0, press: 0, trigger: 0, fill: 0 }
    expect(m.step(spin(), 1500, out)).toBe(out)
    expect(m.step(salvo(3010), 3010, out)).toBe(out)
    expect(out.state).toBe('firing')
  })
})
