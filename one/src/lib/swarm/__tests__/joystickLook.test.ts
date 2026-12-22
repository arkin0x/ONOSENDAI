/**
 * joystickLook.test.ts - the held stick's parts at each step of the launch timeline (owner, 2026-12-17): the lid up
 * by 150 ms; the lever forward and the yellow light on at 1 s; the red button in and blinking at 2 s; the trigger
 * pulled as the salvo starts at 3 s ("the trigger pulls to start the launch"), and for as long as the missiles fly;
 * let go, the lid down, the lever back, the button and the trigger out, the lights off. The bar follows the hold.
 */

import { describe, expect, it } from 'vitest'
import { LEVER_OFF, LEVER_ON, LID_OPEN, PRESS_DEPTH, TRIGGER_PULL, joystickLook, newLook, type JoystickLook } from '../joystickLook'
import { COVER_CLOSE_MS, LIFT_MS, PANEL_TIMING, PRESS_MS, PanelMotion, TRIGGER_MS, type PanelInput } from '../panelMotion'
import { LAUNCH_EVERY_MS, LAUNCH_SPINUP_MS } from '../swarmRules'

const idle: PanelInput = { phase: 'idle', since: null, firingAt: null, lastLaunchAt: null, ammo: 10, reduced: false }
const spin = (more: Partial<PanelInput> = {}): PanelInput => ({ ...idle, phase: 'spinning', since: 0, ...more })
const salvo = (t: number, more: Partial<PanelInput> = {}): PanelInput => ({ ...idle, phase: 'firing', firingAt: LAUNCH_SPINUP_MS, lastLaunchAt: t < LAUNCH_SPINUP_MS + LAUNCH_EVERY_MS ? null : LAUNCH_SPINUP_MS + Math.floor((t - LAUNCH_SPINUP_MS) / LAUNCH_EVERY_MS) * LAUNCH_EVERY_MS, ...more })
/** A hold run from its start to `t` ms on a 10 ms frame, the salvo from 3 s; the stick's look at `t`. */
function held(t: number, more: Partial<PanelInput> = {}, m = new PanelMotion()): JoystickLook {
  const at = (x: number): PanelInput => (x < LAUNCH_SPINUP_MS ? spin(more) : salvo(x, more))
  for (let x = 0; x < t; x += 10) m.step(at(x), x)
  return joystickLook(m.step(at(t), t), newLook())
}

describe('the held stick on the launch timeline (owner, 2026-12-17)', () => {
  it('at rest: the lid shut, the lever back under it, the button and the trigger out, the bar empty, every light off', () => {
    expect(joystickLook(new PanelMotion().step(idle, 0), newLook())).toEqual({ lid: 0, lever: LEVER_OFF, press: 0, trigger: 0, fill: 0, warn: 0, button: 0, lamp0: 0, lamp1: 0, lamp2: 0 })
  })

  it('150 ms: the lid has flipped up; the first lamp is on; nothing else yet', () => {
    const l = held(PANEL_TIMING.lidOpenMs)
    expect(l.lid).toBeCloseTo(LID_OPEN)
    expect(l.lamp0).toBe(1)
    expect(l).toMatchObject({ lever: LEVER_OFF, press: 0, trigger: 0, warn: 0, button: 0, lamp1: 0, lamp2: 0 })
  })

  it('1 s: the lever flips forward and the yellow light comes on at once; the second lamp follows the lever', () => {
    expect(held(990)).toMatchObject({ lever: LEVER_OFF, warn: 0, lamp1: 0 })
    expect(held(1000).warn).toBe(1)
    const l = held(1200)
    expect(l.lever).toBeCloseTo(LEVER_ON)
    expect(l).toMatchObject({ warn: 1, lamp0: 1, lamp1: 1, lamp2: 0, press: 0, button: 0, trigger: 0 })
  })

  it('2 s: the red button goes in and blinks, 250 ms on and 250 ms off; the third lamp; the trigger still out', () => {
    expect(held(1990)).toMatchObject({ press: 0, button: 0, lamp2: 0 })
    const on = held(2000 + PRESS_MS + 10)
    expect(on.press).toBeCloseTo(PRESS_DEPTH)
    expect(on).toMatchObject({ button: 1, lamp2: 1, trigger: 0, warn: 1 })
    expect(held(2300)).toMatchObject({ button: 0, trigger: 0 })
    expect(held(2300).press).toBeCloseTo(PRESS_DEPTH)
    expect(held(2600).button).toBe(1)
    expect(held(2990).trigger).toBe(0)
  })

  it('3 s: the trigger pulls to start the salvo, home by the first missile, and stays pulled while they fly', () => {
    expect(held(3000).trigger).toBeCloseTo(0)
    expect(TRIGGER_MS).toBeLessThanOrEqual(LAUNCH_EVERY_MS)
    expect(held(3000 + TRIGGER_MS).trigger).toBeCloseTo(TRIGGER_PULL)
    for (const t of [3200, 4000, 6100]) {
      const l = held(t)
      expect(l.trigger).toBe(TRIGGER_PULL)
      // The button stays in through the salvo, lit, flashing with each missile; the lid up, the lever on, the light on.
      expect(l.press).toBe(PRESS_DEPTH)
      expect(l.button).toBeGreaterThan(0)
      expect(l).toMatchObject({ lid: LID_OPEN, lever: LEVER_ON, warn: 1, fill: 1, lamp0: 1, lamp1: 1, lamp2: 1 })
    }
  })

  it('the button never comes up between the blink and the salvo', () => {
    const m = new PanelMotion()
    let least = Infinity
    for (let t = 0; t <= 3400; t += 10) {
      const p = m.step(t < LAUNCH_SPINUP_MS ? spin() : salvo(t), t)
      if (t >= 2000 + PRESS_MS) least = Math.min(least, p.press)
    }
    expect(least).toBeCloseTo(1)
  })

  it('the bar follows the hold: empty at the start, a third at 1 s, two thirds at 2 s, full at 3 s and through the salvo', () => {
    expect(held(0).fill).toBe(0)
    expect(held(1000).fill).toBeCloseTo(1 / 3)
    expect(held(2000).fill).toBeCloseTo(2 / 3)
    expect(held(3000).fill).toBe(1)
    expect(held(5000).fill).toBe(1)
    let last = -1
    for (let t = 0; t <= 3000; t += 100) { const f = held(t).fill; expect(f).toBeGreaterThanOrEqual(last); last = f }
  })

  it('let go in the salvo: the lid comes down with its click, the lever back, the button and the trigger out, the lights off, the bar drained', () => {
    const m = new PanelMotion()
    held(4000, {}, m)
    const c = joystickLook(m.step(idle, 4010), newLook())
    expect(c.warn).toBe(0)
    expect(c.button).toBe(0)
    expect(c.trigger).toBeGreaterThan(0)
    const mid = joystickLook(m.step(idle, 4010 + COVER_CLOSE_MS / 2), newLook())
    expect(mid.lid).toBeLessThan(LID_OPEN)
    expect(mid.lid).toBeGreaterThan(0)
    expect(mid.trigger).toBeLessThan(TRIGGER_PULL)
    expect(mid.fill).toBeLessThan(1)
    expect(mid.fill).toBeGreaterThan(0)
    const end = joystickLook(m.step(idle, 4010 + Math.max(COVER_CLOSE_MS, LIFT_MS)), newLook())
    expect(end).toEqual({ lid: 0, lever: LEVER_OFF, press: 0, trigger: 0, fill: 0, warn: 0, button: 0, lamp0: 0, lamp1: 0, lamp2: 0 })
  })

  it('let go early (1.5 s): the trigger never moved, the bar drains from half', () => {
    const m = new PanelMotion()
    held(1500, {}, m)
    const c = joystickLook(m.step(idle, 1500), newLook())
    expect(c.trigger).toBe(0)
    expect(c.fill).toBeCloseTo(0.5)
    expect(joystickLook(m.step(idle, 1500 + COVER_CLOSE_MS), newLook()).fill).toBe(0)
  })

  it('with no missiles: the lid, the lever and the light as ever; the button dark and up until the trigger is pulled', () => {
    expect(held(2500, { ammo: 0 })).toMatchObject({ lid: LID_OPEN, warn: 1, button: 0, press: 0, trigger: 0 })
    // None left, so none leaves: no launch to flash with.
    const l = held(3000 + PRESS_MS, { ammo: 0, lastLaunchAt: null })
    expect(l.trigger).toBe(TRIGGER_PULL)
    expect(l.press).toBeCloseTo(PRESS_DEPTH)
    expect(l.button).toBe(0)
  })

  it('reduced motion: the same steps at the same times, the button steady instead of blinking', () => {
    const l = held(2300, { reduced: true })
    expect(l.button).toBeGreaterThan(0)
    expect(l.press).toBeCloseTo(PRESS_DEPTH)
    expect(held(3000 + TRIGGER_MS, { reduced: true }).trigger).toBeCloseTo(TRIGGER_PULL)
  })

  it('writes into the look it is given, so a frame makes no object', () => {
    const out = newLook()
    expect(joystickLook(new PanelMotion().step(spin(), 500), out)).toBe(out)
  })
})
