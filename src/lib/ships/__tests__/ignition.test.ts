/** The start on getting on (lib/ships/ignition.ts; owner, 2026-12-31). */
import { describe, expect, it } from 'vitest'
import { engineRunning, ignite, ignitionPose, ignitionS } from '../ignition'
import { HORNET } from '../shipDef'

const d = HORNET.ignition!

describe('the Hornet start', () => {
  it('takes about 1.2 s: the key, then the button, then the engine', () => {
    expect(d.keyS).toBeCloseTo(0.3)
    expect(d.pressAt).toBeGreaterThanOrEqual(d.keyS - 1e-9)
    expect(d.runAt).toBeCloseTo(1.2)
  })
  it('turns the key first, then presses and lights the button, which stays lit', () => {
    expect(ignitionPose(0, d)).toEqual({ key: 0, press: 0, lit: 0 })
    expect(ignitionPose(d.keyS, d).key).toBe(1)
    expect(ignitionPose(d.keyS * 0.5, d).press).toBe(0)
    expect(ignitionPose(d.pressAt + d.pressS / 2, d).press).toBeCloseTo(1)
    expect(ignitionPose(2, d).lit).toBe(1)
    expect(ignitionPose(0.2, d).lit).toBe(0)
  })
  it('ACCEL waits for the engine; a kind with no start runs at once', () => {
    ignite(d, 1000)
    expect(engineRunning(1000 + 500)).toBe(false)
    expect(engineRunning(1000 + 1250)).toBe(true)
    expect(ignitionS(1600)).toBeCloseTo(0.6)
    ignite(undefined)
    expect(engineRunning(0)).toBe(true)
  })
})
