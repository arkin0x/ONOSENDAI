/**
 * undertowVoice.test.ts - THE CHOIR (undertowVoice.ts): how each layer answers the craft, when an airbrake's opening is
 * heard, and that every sound has its file in public/audio/undertow with its credits there and its line in NOTICE.md.
 */
import { existsSync, readFileSync, statSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { BRAKE_OPEN_AT, BRAKE_REARM_AT, BRAKE_WOOSH, ENGINE_TRIM_DB, HUM_CUT, LAND_PLAIN, LAND_SCRAPE_FROM, LAND_SOFT, LIP_PAN, ROUGH_CUT, RUSH_CUT_TOP, RUSH_FROM, SAG_DROP, SCRAPE_CUT, THRUST_CUT_TOP, UNDERTOW_CHOIR, brakeOpens, brakeWoosh, choirMix, landThud, undertowSound, type ChoirInput } from '../undertowVoice'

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

describe('the engine is quieter and softer than it first shipped (the owner: "a bit harsh and a bit loud", less so fast)', () => {
  const dB = (g: number): number => 20 * Math.log10(g)
  /** What reaches the bus from the four engine layers, as a gain (each layer's gain, its loop's level, the engine's trim). */
  const engine = (o: Partial<ChoirInput>): { hum: number; rough: number; thrust: number; rush: number } => {
    const m = choirMix(at(o)), L = UNDERTOW_CHOIR.loops, k = m.engineTrim
    return { hum: m.humGain * L.hum.level * k, rough: m.roughGain * L.rough.level * k, thrust: m.thrustGain * L.thrust.level * k, rush: m.rushGain * L.rush.level * k }
  }
  it('every engine layer is at least 6 dB under the old level at low speed, and 2 to 5 dB under it at the top speed', () => {
    // The old levels: the same gains with no trim (hum 0.372 at rest and 0.4836 at the top, thrust 0.6 under ACCEL, rush 0.5 at the top).
    expect(dB(engine({}).hum / 0.372)).toBeLessThanOrEqual(-8)
    expect(dB(engine({ accel: 1 }).thrust / 0.6)).toBeLessThanOrEqual(-8)
    expect(dB(engine({ speed: 64 }).hum / 0.3999)).toBeLessThanOrEqual(-6)
    expect(dB(engine({ speed: 64, accel: 1 }).thrust / 0.6)).toBeLessThanOrEqual(-6)
    const top = engine({ speed: 256, accel: 1 })
    for (const d of [dB(top.hum / 0.4836), dB(top.thrust / 0.6), dB(top.rush / 0.5), dB(top.rough / 0.07)]) { expect(d).toBeLessThanOrEqual(-2); expect(d).toBeGreaterThanOrEqual(-5) }
    expect(ENGINE_TRIM_DB).toEqual({ rest: -8.5, top: -3.5 })
  })
  it('the trim eases with speed and never goes over 1', () => {
    let last = 0
    for (const speed of [0, 32, 64, 128, 192, 256, 400]) { const k = choirMix(at({ speed })).engineTrim; expect(k).toBeGreaterThanOrEqual(last); expect(k).toBeLessThan(1); last = k }
    expect(choirMix(at({ life: 0 })).engineTrim).toBeGreaterThan(0)
  })
  it('the brightest layers are low-passed lower than before: the rough hum had no filter, the hum opened to 6000 Hz, the thrust to 7500, the rush to 10000', () => {
    const top = choirMix(at({ speed: 256, accel: 1 })), hardest = choirMix(at({ speed: 256, accel: 1, squeeze: 1 }))
    expect(hardest.roughCutoff).toBeLessThan(5000)
    expect(choirMix(at({})).roughCutoff).toBeCloseTo(ROUGH_CUT.rest, 6)
    expect(top.humCutoff).toBeCloseTo(HUM_CUT.top, 6)
    expect(top.humCutoff).toBeLessThanOrEqual(3400)
    expect(choirMix(at({})).humCutoff).toBeLessThan(1100)
    expect(hardest.humCutoff).toBeLessThan(6000)
    expect(top.thrustCutoff).toBeCloseTo(THRUST_CUT_TOP, 6)
    expect(THRUST_CUT_TOP).toBeLessThanOrEqual(4800)
    expect(top.rushCutoff).toBeCloseTo(RUSH_CUT_TOP, 6)
    expect(RUSH_CUT_TOP).toBeLessThanOrEqual(6500)
  })
  it('the airbrakes and the lip are not trimmed', () => {
    const m = choirMix(at({ speed: 256, brakeL: 1, lip: 1, lipSide: 1 }))
    expect(m.brakeLGain).toBeCloseTo(1, 6)
    expect(m.scrapeGain).toBeCloseTo(1, 6)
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
  it('the woosh follows the panel: silent folded and at rest, louder, higher and brighter all the way out, never shrill', () => {
    // Folded, or with no air over it, there is no woosh at all.
    for (const x of [0, 0.3, 1]) expect(brakeWoosh(0, x).gain).toBe(0)
    for (const d of [0, 0.5, 1]) expect(brakeWoosh(d, 0).gain).toBe(0)
    expect(brakeWoosh(1, 1).gain).toBeCloseTo(1, 6)
    for (const x of [0.25, 0.6, 1]) {
      let last = brakeWoosh(0, x)
      expect(last.rate).toBeCloseTo(BRAKE_WOOSH.rate.low * (0.92 + 0.08 * x), 6)
      expect(last.cutoff).toBeCloseTo(BRAKE_WOOSH.cut.low, 6)
      for (let d = 0.05; d <= 1.0001; d += 0.05) {
        const w = brakeWoosh(d, x)
        expect(w.gain).toBeGreaterThan(last.gain)
        expect(w.rate).toBeGreaterThan(last.rate)
        expect(w.cutoff).toBeGreaterThan(last.cutoff)
        last = w
      }
      expect(last.rate).toBeCloseTo(BRAKE_WOOSH.rate.full * (0.92 + 0.08 * x), 6)
      expect(last.cutoff).toBeCloseTo(BRAKE_WOOSH.cut.full, 6)
    }
    // A little out it is low and soft: well under half the level, under the recording's own pitch, its low-pass low.
    const little = brakeWoosh(0.2, 1)
    expect(little.gain).toBeLessThan(0.2)
    expect(little.rate).toBeLessThan(0.85)
    expect(little.cutoff).toBeLessThan(400)
    // More speed is more air over the same panel.
    expect(brakeWoosh(1, 0.5).gain).toBeLessThan(brakeWoosh(1, 1).gain)
    // Never shrill: the pitch is at most a little over the recording's own, the low-pass well under 3 kHz.
    expect(BRAKE_WOOSH.rate.full).toBeLessThanOrEqual(1.25)
    expect(BRAKE_WOOSH.cut.full).toBeLessThan(3000)
    // Out of range and not-a-number inputs are held.
    for (const w of [brakeWoosh(NaN, NaN), brakeWoosh(7, 9), brakeWoosh(-1, -1)]) for (const v of Object.values(w)) expect(Number.isFinite(v)).toBe(true)
    expect(brakeWoosh(7, 9)).toEqual(brakeWoosh(1, 1))
  })
  it('each panel has its own woosh in the mix', () => {
    const m = choirMix(at({ speed: 256, brakeL: 1, brakeR: 0.3 }))
    expect(m.brakeLGain).toBeGreaterThan(m.brakeRGain)
    expect(m.brakeLRate).toBeGreaterThan(m.brakeRRate)
    expect(m.brakeLCutoff).toBeGreaterThan(m.brakeRCutoff)
    expect(m.brakeLCutoff).toBeCloseTo(BRAKE_WOOSH.cut.full, 6)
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

describe('a landing is as loud as it was hard (state.ts impact)', () => {
  it('next to silent under 0.1, a solid hit at 1, and always louder the harder', () => {
    expect(LAND_SOFT).toBe(0.1)
    for (const i of [0, 0.03, 0.09]) { const m = landThud(i); expect(m.hit).toBeLessThan(0.05); expect(m.thump).toBe(0); expect(m.scrape).toBe(0); expect(m.sag).toBe(0) }
    const full = landThud(1)
    expect(full.hit).toBeCloseTo(0.8, 6)
    expect(full.thump).toBeCloseTo(0.7, 6)
    expect(full.sag).toBeCloseTo(1, 6)
    let last = landThud(0)
    for (let i = 0.05; i <= 1.0001; i += 0.05) {
      const m = landThud(i)
      expect(m.hit).toBeGreaterThan(last.hit)
      expect(m.thump).toBeGreaterThanOrEqual(last.thump)
      expect(m.scrape).toBeGreaterThanOrEqual(last.scrape)
      last = m
    }
    // The hardest hit is more than 24 dB over a touchdown at 0.05, and the plain landing sits between.
    expect(20 * Math.log10(full.hit / landThud(0.05).hit)).toBeGreaterThan(24)
    expect(landThud(LAND_PLAIN).hit).toBeGreaterThan(0.25)
    expect(landThud(LAND_PLAIN).hit).toBeLessThan(0.5)
  })
  it('the thump is the hit slowed and low-passed, deeper the harder', () => {
    const mid = landThud(0.5), full = landThud(1)
    expect(full.thumpRate).toBeLessThan(mid.thumpRate)
    expect(full.thumpRate).toBeCloseTo(0.5, 6)
    for (const m of [mid, full]) { expect(m.thumpCutoff).toBeGreaterThanOrEqual(110); expect(m.thumpCutoff).toBeLessThanOrEqual(180) }
  })
  it('only a hard one (over 0.4) has the scrape burst, short and low-passed', () => {
    expect(LAND_SCRAPE_FROM).toBe(0.4)
    expect(landThud(0.4).scrape).toBe(0)
    expect(landThud(0.41).scrape).toBeGreaterThan(0.2)
    const full = landThud(1)
    expect(full.scrape).toBeCloseTo(0.8, 6)
    expect(full.scrapeS).toBeLessThan(0.5)
    expect(full.scrapeCutoff).toBeLessThanOrEqual(3800)
  })
  it('nothing is ever not a number', () => {
    for (const i of [NaN, Infinity, -1, 2]) for (const v of Object.values(landThud(i))) expect(Number.isFinite(v)).toBe(true)
    expect(landThud(2)).toEqual(landThud(1))
  })
})

describe('the scrape (a curled wall, or its lip)', () => {
  it('is the stronger of the wall and the lip, on that one\'s side', () => {
    const wall = choirMix(at({ speed: 200, scrape: 0.8, scrapeSide: -1, lip: 0.2, lipSide: 1 }))
    expect(wall.scrapePan).toBe(-LIP_PAN)
    expect(wall.scrapeGain).toBeCloseTo(choirMix(at({ speed: 200, scrape: 0.8, scrapeSide: -1 })).scrapeGain, 6)
    const lip = choirMix(at({ speed: 200, scrape: 0.2, scrapeSide: -1, lip: 0.8, lipSide: 1 }))
    expect(lip.scrapePan).toBe(LIP_PAN)
    expect(lip.scrapeGain).toBeCloseTo(wall.scrapeGain, 6)
    expect(choirMix(at({ speed: 200 })).scrapeGain).toBe(0)
  })
  it('light contact along a wall is clearly heard, a hard one at speed is loud; gain and pitch rise with both', () => {
    const light = choirMix(at({ speed: 128, scrape: 0.15, scrapeSide: 1 })), hard = choirMix(at({ speed: 256, scrape: 1, scrapeSide: 1 }))
    // A light scrape is within 12 dB of the hardest one.
    expect(light.scrapeGain).toBeGreaterThan(0.25)
    expect(hard.scrapeGain).toBeCloseTo(1, 6)
    expect(UNDERTOW_CHOIR.loops.scrape.level).toBeGreaterThanOrEqual(0.6)
    const slow = choirMix(at({ speed: 64, scrape: 0.5, scrapeSide: 1 })), fast = choirMix(at({ speed: 256, scrape: 0.5, scrapeSide: 1 }))
    expect(fast.scrapeGain).toBeGreaterThan(slow.scrapeGain)
    expect(fast.scrapeRate).toBeGreaterThan(slow.scrapeRate)
    expect(hard.scrapeRate).toBeGreaterThan(fast.scrapeRate)
    expect(hard.scrapeGain).toBeGreaterThan(fast.scrapeGain)
  })
  it('its low-pass opens a little with strength and is never bright', () => {
    expect(choirMix(at({})).scrapeCutoff).toBeCloseTo(SCRAPE_CUT.light, 6)
    const half = choirMix(at({ speed: 256, scrape: 0.5 })), full = choirMix(at({ speed: 256, scrape: 1 }))
    expect(half.scrapeCutoff).toBeGreaterThan(SCRAPE_CUT.light)
    expect(full.scrapeCutoff).toBeGreaterThan(half.scrapeCutoff)
    expect(full.scrapeCutoff).toBeCloseTo(SCRAPE_CUT.hard, 6)
    expect(SCRAPE_CUT.hard).toBeLessThanOrEqual(4200)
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
    for (const n of ['144559', '125168', '849949', '173991', '685077', '234537', '453637', '82267', '94127', '406197', '383794', '104361', '139970', '131599', '262509', '653294', '406493', '392008', '384701', '131302', '504865']) expect(credits).toContain(`| ${n} |`)
    expect(credits).not.toMatch(/mixkit\.co/)
  })
  it('each loop turns inside its file', () => {
    for (const l of Object.values(UNDERTOW_CHOIR.loops)) { expect(l.loopStart).toBeGreaterThan(0); expect(l.loopEnd).toBeGreaterThan(l.loopStart) }
  })
})
