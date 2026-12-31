/**
 * undertowVoice.test.ts - THE CHOIR (undertowVoice.ts): how each layer answers the craft, when an airbrake's opening is
 * heard, and that every sound has its file in public/audio/undertow with its credits there and its line in NOTICE.md.
 */
import { existsSync, readFileSync, statSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { BRAKE_OPEN_AT, BRAKE_REARM_AT, LIP_PAN, RUSH_FROM, SAG_DROP, UNDERTOW_CHOIR, brakeOpens, choirMix, undertowSound, type ChoirInput } from '../undertowVoice'

const at = (o: Partial<ChoirInput>): ChoirInput => ({ speed: 0, top: 256, accel: 0, squeeze: 0, brakeL: 0, brakeR: 0, lip: 0, lipSide: 0, sag: 0, life: 1, ...o })

describe('the hum (the cushion)', () => {
  it('is always on, and a fifth higher at the top speed than at rest', () => {
    const rest = choirMix(at({})), top = choirMix(at({ speed: 256 }))
    expect(rest.humGain).toBeGreaterThan(0.4)
    expect(rest.humRate).toBeCloseTo(1, 6)
    expect(top.humRate / rest.humRate).toBeCloseTo(1.5, 6)
    expect(choirMix(at({ speed: 128 })).humRate).toBeGreaterThan(1.2)
  })
  it('is louder, brighter and rougher squeezed; thinner light', () => {
    const even = choirMix(at({ speed: 128 })), squeezed = choirMix(at({ speed: 128, squeeze: 1 })), light = choirMix(at({ speed: 128, squeeze: -1 }))
    expect(squeezed.humGain).toBeGreaterThan(even.humGain * 1.3)
    expect(squeezed.humCutoff).toBeGreaterThan(even.humCutoff)
    expect(squeezed.roughGain).toBeGreaterThan(even.roughGain * 4)
    expect(light.humGain).toBeLessThan(even.humGain)
    expect(light.roughGain).toBeLessThanOrEqual(even.roughGain)
  })
  it('sags on a landing and comes up from 55% on the start', () => {
    expect(choirMix(at({ sag: 1 })).humRate).toBeCloseTo(1 - SAG_DROP, 6)
    const cold = choirMix(at({ life: 0, accel: 1, speed: 256, brakeL: 1, lip: 1 }))
    expect(cold.humRate).toBeCloseTo(0.55 * 1.5, 6)
    for (const g of [cold.humGain, cold.roughGain, cold.thrustGain, cold.rushGain, cold.brakeLGain, cold.scrapeGain]) expect(g).toBe(0)
  })
})

describe('the thrust follows ACCEL', () => {
  it('gain and brightness rise with ACCEL at any speed, and fall when it is let go', () => {
    for (const speed of [0, 128, 256]) {
      const off = choirMix(at({ speed })), half = choirMix(at({ speed, accel: 0.5 })), on = choirMix(at({ speed, accel: 1 }))
      expect(half.thrustGain).toBeGreaterThan(off.thrustGain)
      expect(on.thrustGain).toBeGreaterThanOrEqual(half.thrustGain)
      expect(half.thrustCutoff).toBeGreaterThan(off.thrustCutoff * 2)
      expect(on.thrustCutoff).toBeGreaterThan(half.thrustCutoff)
      expect(on.thrustGain).toBeLessThanOrEqual(1)
    }
    expect(choirMix(at({})).thrustGain).toBeLessThan(0.1)
    expect(choirMix(at({ accel: 1 })).thrustGain).toBeGreaterThan(0.9)
  })
})

describe('the rush', () => {
  it('is silent under 96 and full at the top speed', () => {
    expect(RUSH_FROM).toBe(96)
    for (const speed of [0, 50, 96]) expect(choirMix(at({ speed })).rushGain).toBe(0)
    expect(choirMix(at({ speed: 97 })).rushGain).toBeGreaterThan(0)
    expect(choirMix(at({ speed: 176 })).rushGain).toBeGreaterThan(0.3)
    expect(choirMix(at({ speed: 256 })).rushGain).toBeCloseTo(1, 6)
    expect(choirMix(at({ speed: 400 })).rushGain).toBeCloseTo(1, 6)
  })
})

describe('the airbrakes and the lip', () => {
  it('each panel is its own gain; a panel out buffets with speed', () => {
    const left = choirMix(at({ speed: 256, brakeL: 1 }))
    expect(left.brakeLGain).toBeCloseTo(1, 6)
    expect(left.brakeRGain).toBe(0)
    const right = choirMix(at({ speed: 256, brakeR: 0.5 }))
    expect(right.brakeLGain).toBe(0)
    expect(right.brakeRGain).toBeGreaterThan(0.4)
    expect(choirMix(at({ speed: 0, brakeL: 1 })).brakeLGain).toBeLessThan(0.15)
  })
  it('an opening is heard once as the panel passes the mark, and again only after it has folded', () => {
    let armed = true
    const heard: boolean[] = []
    for (const b of [0, 0.05, BRAKE_OPEN_AT + 0.01, 0.6, 1, 0.5, BRAKE_OPEN_AT + 0.01, 0.08, 0.3, BRAKE_REARM_AT / 2, 0.5]) { const r = brakeOpens(armed, b); armed = r.armed; heard.push(r.open) }
    expect(heard).toEqual([false, false, true, false, false, false, false, false, false, false, true])
  })
  it('the lip scrapes on its side', () => {
    expect(choirMix(at({ speed: 200 })).scrapeGain).toBe(0)
    const l = choirMix(at({ speed: 200, lip: 1, lipSide: -1 })), r = choirMix(at({ speed: 200, lip: 0.5, lipSide: 1 }))
    expect(l.scrapePan).toBe(-LIP_PAN)
    expect(r.scrapePan).toBe(LIP_PAN)
    expect(l.scrapeGain).toBeGreaterThan(r.scrapeGain)
  })
  it('nothing is ever not a number', () => {
    const m = choirMix({ speed: NaN, top: 0, accel: NaN, squeeze: NaN, brakeL: NaN, brakeR: Infinity, lip: NaN, lipSide: NaN, sag: NaN, life: NaN })
    for (const v of Object.values(m)) expect(Number.isFinite(v)).toBe(true)
  })
})

describe('with no audio (a test, a server)', () => {
  it('every call is silent and harmless', () => {
    const state = { speed: 100, topSpeed: 256 } as never
    expect(() => { undertowSound.enter(state); undertowSound.update(state); undertowSound.exit(); undertowSound.dispose() }).not.toThrow()
    expect(undertowSound.nodeCount()).toBe(0)
    expect(undertowSound.meter()).toBe(0)
  })
})

describe('the files', () => {
  const credits = readFileSync('public/audio/undertow/CREDITS.md', 'utf8')
  const notice = readFileSync('NOTICE.md', 'utf8')
  it('every loop and one-shot has its file, is credited, and the folder is in NOTICE.md', () => {
    const all = [...Object.values(UNDERTOW_CHOIR.loops), ...Object.values(UNDERTOW_CHOIR.shots)]
    expect(all).toHaveLength(10)
    let bytes = 0
    for (const s of all) {
      const name = s.file.split('/').pop()!
      expect(existsSync(`public${s.file}`)).toBe(true)
      bytes += statSync(`public${s.file}`).size
      expect(credits).toContain(name)
    }
    expect(bytes).toBeLessThan(1_500_000)
    expect(notice).toContain('`public/audio/undertow/`')
    expect(notice).toContain('public/audio/undertow/CREDITS.md')
    for (const n of ['144559', '125168', '849949', '173991', '685077', '234537', '453637', '20108', '819581', '383794', '104361', '139970', '131599', '262509', '653294', '406493', '392008', '384701', '131302', '504865']) expect(credits).toContain(`| ${n} |`)
    expect(credits).not.toMatch(/mixkit\.co/)
  })
  it('each loop turns inside its file', () => {
    for (const l of Object.values(UNDERTOW_CHOIR.loops)) { expect(l.loopStart).toBeGreaterThan(0); expect(l.loopEnd).toBeGreaterThan(l.loopStart) }
  })
})
