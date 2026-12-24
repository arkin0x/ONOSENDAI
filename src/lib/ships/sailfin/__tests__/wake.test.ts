/**
 * The Sailfin's display on a phone, its cockpit under it, and how its lights are marked for the bloom.
 * Owner, 2026-12-22: "why does the sailfin have a little diamond in the hud instead of the speed arc guage? i liked the
 * arc better. also the diamond glows in 3 discrete stages instead of breathing".
 */
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { PHONE_CONTROLS, SHORT_FROM, SHORT_NEVER, SHORT_SHARE, SHORT_TO, SIDEWAYS, SIDEWAYS_FIN, WIDE_RATIO, clearWindow, markReach, sailfinHudLayout, wakeQuietBand } from '../hud'
import { GLOW_FROM, HEART_BREATH_S, HEART_SOFT, buildSailfinLights } from '../lights'
import { sailfinParts } from '../model'
import { luminanceTagAware } from '../../look/hudGlow'

const PHONES: Array<[number, number]> = [[320, 568], [320, 693], [360, 640], [360, 740], [360, 780], [360, 800], [375, 667], [375, 812], [390, 844], [393, 852], [412, 915], [430, 932]]
const RAD = 4, APEX = 0.22, BURN = 0.1, TOP = 0.16

/** The arc as it is drawn, in pixels from the screen's top and middle. */
function drawn(w: number, h: number) {
  const lay = sailfinHudLayout(w / h, 'low', w)
  const panel = lay.wake.h * h / 2, apex = (h / 2) * (1 - lay.wake.y) - APEX * panel, reach = Math.sin(lay.half) * RAD * panel
  const drop = RAD * panel * (1 - Math.cos(lay.half))
  return { lay, panel, apex, reach, drop }
}

describe('the Sailfin\'s speed arc on a phone', () => {
  it('is drawn on every phone from 320 upward: no screen is given a display without it', () => {
    for (const [w, h] of PHONES) {
      const { lay, reach } = drawn(w, h)
      expect('bare' in lay, `${w}x${h}`).toBe(false)
      expect(reach, `${w}x${h}`).toBeGreaterThanOrEqual(17.9)
    }
  })
  it('keeps its tips clear of the throttle and of JUMP\'s circle', () => {
    for (const [w, h] of PHONES) {
      const { apex, reach, drop, panel } = drawn(w, h)
      expect(w / 2 - reach, `${w}x${h} throttle`).toBeGreaterThanOrEqual(PHONE_CONTROLS.throttleRight + PHONE_CONTROLS.margin - 0.01)
      // JUMP's circle against what is drawn at the tip: from the afterburner's flick down to the tip itself.
      const r = PHONE_CONTROLS.jumpSize / 2, cx = w / 2 - PHONE_CONTROLS.jumpLeft + r, cy = h - PHONE_CONTROLS.jumpTop + r
      const top = apex - TOP * panel, foot = apex + drop
      const off = cy < top ? top - cy : cy > foot ? cy - foot : 0
      expect(Math.hypot(Math.max(0, cx - reach), off), `${w}x${h} JUMP`).toBeGreaterThanOrEqual(r + PHONE_CONTROLS.margin - 0.01)
    }
  })
  it('leaves the clear window clear, lifted or not', () => {
    for (const [w, h] of PHONES) {
      const { lay, apex, panel } = drawn(w, h)
      if ((lay.lift ?? 0) > 0) expect(apex - BURN * panel, `${w}x${h}`).toBeGreaterThanOrEqual(h / 2 + clearWindow(w / h) * h - 0.01)
    }
  })
  it('is at 390x844 exactly what the owner approved, and at 360x800 is lifted to nearly that', () => {
    const a = drawn(390, 844)
    expect(a.lay.lift).toBe(0)
    expect(a.lay.wake.y).toBe(-0.425)
    expect(a.reach).toBeCloseTo(58, 3)
    expect(a.lay.thin).toBe(false)
    const b = drawn(360, 800)
    expect(b.lay.lift).toBeGreaterThan(0)
    expect(b.reach).toBeCloseTo(52, 3)
    expect(b.lay.thin).toBe(false)
  })
})

describe('the Sailfin\'s display in a short wide window', () => {
  const at = (w: number, h: number) => sailfinHudLayout(w / h, 'low', w)
  const plain = sailfinHudLayout(1.6, 'low')
  it('from 720 px of height up it stands exactly where it did, whatever the width', () => {
    for (const [w, h] of [[1280, 720], [1280, 800], [1366, 768], [1440, 900], [1920, 1080], [2560, 1440]]) expect(at(w, h)).toEqual({ ...plain, wake: { ...plain.wake } })
  })
  it('lower than that it stands higher, by the same share of every pixel the window lacks, and is no other display', () => {
    for (const [w, h] of [[1366, 650], [1366, 600], [1280, 580]]) {
      const lay = at(w, h)
      // In pixels: the panel's middle is that much higher than it would have been.
      expect((lay.wake.y - plain.wake.y) * (h / 2)).toBeCloseTo(SHORT_SHARE * (SHORT_FROM - h), 6)
      expect({ ...lay.wake, y: plain.wake.y }).toEqual(plain.wake)
      expect(lay.half).toBe(plain.half)
    }
    // No jump at the line: a pixel under it moves it a quarter of a pixel.
    expect((at(1280, 719).wake.y - plain.wake.y) * (719 / 2)).toBeLessThan(0.3)
  })
  it('a phone on its side has the lift of no window: a smaller display in the gap over the hotbar, clear of the aiming point (ruled 2026-12-22)', () => {
    for (const [w, h] of [[844, 390], [667, 375], [667, 331], [915, 412], [932, 430], [800, 360], [1024, SHORT_NEVER]]) {
      const lay = at(w, h)
      expect(lay).toEqual({ ...plain, wake: { ...plain.wake, h: SIDEWAYS.h, y: SIDEWAYS.y }, fin: SIDEWAYS_FIN })
      // Its top is not inside the clear window around the aim (18% of the half height), and it is smaller than the wide one.
      expect(lay.wake.y + lay.wake.h / 2).toBeLessThanOrEqual(-0.18 + 1e-9)
      expect(lay.wake.h).toBeLessThan(plain.wake.h)
    }
  })
  it('under 580 px nothing more is added: it stands at the same share of the height as at 580, down to where there is no lift', () => {
    const top = at(1280, SHORT_TO).wake.y
    for (const h of [579, 560, 520, SHORT_NEVER + 1]) expect(at(1280, h).wake.y).toBeCloseTo(top, 9)
    // And at no height at all does the panel's top come over the line it keeps at 580.
    for (let h = 300; h <= 720; h += 7) { const lay = at(1366, h); expect(lay.wake.y + lay.wake.h / 2).toBeLessThan(-0.15) }
  })
  it('never into the middle of the view: at 580 high its panel\'s top is still under the middle', () => {
    const lay = at(1280, 580)
    expect(lay.wake.y + lay.wake.h / 2).toBeLessThan(-0.15)
  })
})

describe('the Sailfin\'s heading', () => {
  const HUD = readFileSync(resolve(__dirname, '../hud.ts'), 'utf8')
  it('stands in the middle under the caret, its digits centred and the degree ring outside them', () => {
    expect(HUD).toContain('vec2 hb = (p - vec2(0.0, APEX - 0.125))')
    expect(HUD).toContain('vec2 top = vec2(0.0, APEX - 0.012);')
    expect(HUD).toContain('number(c, head, NUM_W / 2, HEAD_H / 2 + 2, 58, AMBER)')
    expect(HUD).toContain('c.arc(NUM_W / 2 + wide / 2 + 13,')
  })
})

describe('the Sailfin\'s cockpit under the arc', () => {
  it('has no core\'s window at the console\'s head: nothing of the core beats inside the seat\'s display', () => {
    const src = readFileSync(resolve(__dirname, '../model.ts'), 'utf8')
    const a = src.indexOf('function seat('), b = src.indexOf('\nfunction ', a + 1) < 0 ? src.indexOf('\nexport function ', a + 1) : src.indexOf('\nfunction ', a + 1)
    expect(a).toBeGreaterThan(0)
    expect(src.slice(a, b > a ? b : undefined)).not.toMatch(/HEART|TorusGeometry/)
    // Nor the dash screen's two read-out lines, which crossed the heading and its caret once the stone was gone.
    expect(src.slice(a, b > a ? b : undefined)).not.toMatch(/box\(0\.07, 0\.003, 0\.006\)|box\(0\.04, 0\.003, 0\.006\)/)
  })
})

describe('how the Sailfin\'s lights are marked for the bloom', () => {
  const LIGHTS = readFileSync(resolve(__dirname, '../lights.ts'), 'utf8')
  it('a light that answers something eases its bloom in, to all of it at the glow where it used to switch', () => {
    expect(GLOW_FROM).toBeGreaterThan(0.5)
    expect(GLOW_FROM).toBeLessThan(1)
    expect(LIGHTS).toContain('if (uSmooth > 0.5 && vKind > 0.5) { float part = smoothstep(${GLOW_FROM.toFixed(2)}, 1.0, glow); if (part < 0.999) alpha = bloomPart(part); }')
    // A steady lamp, and any frame that cannot hold the mark, as before.
    expect(LIGHTS).toContain('float alpha = step(1.0, glow);')
  })
  it('the bloom takes the share the mark names, and reads every other texel as before', () => {
    const line = luminanceTagAware()
    // The mark: alpha from -3 (all) to -2 (none). Read first, and the texel given an alpha that passes the old line whole.
    expect(line.startsWith('float part=texel.a<-1.5?clamp(-texel.a-2.0,0.0,1.0):1.0;if(texel.a<-1.5)texel.a=part;')).toBe(true)
    expect(line.endsWith('texel.rgb*=part;')).toBe(true)
    const share = (a: number): number => (a < -1.5 ? Math.min(1, Math.max(0, -a - 2)) : 1)
    expect(share(-3)).toBe(1)
    expect(share(-2.5)).toBe(0.5)
    expect(share(-2)).toBe(0)
    // A display's mark (from -1 up to nothing) and an ordinary alpha are not this mark.
    expect(share(-1)).toBe(1)
    expect(share(0)).toBe(1)
    expect(share(1)).toBe(1)
  })
})

describe('the Sailfin\'s core breathes (owner, 2026-12-22: "id rather see the whole thing breath steadily")', () => {
  const LIGHTS = readFileSync(resolve(__dirname, '../lights.ts'), 'utf8')
  const run = (speed: (t: number) => number, burn: (t: number) => number = () => 0) => {
    const l = buildSailfinLights(sailfinParts('outside').lights)
    const beat: number[] = [], quick: number[] = [], lift: number[] = []
    for (let i = 0; i < 12 * 30; i++) {
      const t = i / 30
      l.update({ on: true, throttle: 1, speed: speed(t), burn: burn(t) }, 1 / 30, false)
      beat.push(l.uniforms.uBeat.value as number); quick.push(l.uniforms.uQuick.value as number); lift.push(l.uniforms.uLift.value as number)
    }
    l.dispose()
    return { beat, quick, lift }
  }
  const most = (xs: number[]): number => xs.slice(1).reduce((m, v, i) => Math.max(m, Math.abs(v - xs[i])), 0)
  it('one even breath every four seconds, the same at rest, at speed and while the speed changes: it never skips', () => {
    expect(HEART_BREATH_S).toBe(4)
    const rest = run(() => 0), fast = run(() => 0.5), rising = run((t) => Math.min(0.61, t / 10))
    for (let i = 0; i < rest.beat.length; i++) { expect(fast.beat[i]).toBe(rest.beat[i]); expect(rising.beat[i]).toBe(rest.beat[i]) }
    // The breath is back where it began after four seconds, and no frame moves it by more than a cosine's steepest.
    expect(rest.beat[4 * 30 + 10]).toBeCloseTo(rest.beat[10], 6)
    expect(most(rest.beat)).toBeLessThan(0.03)
  })
  it('speed and the afterburner only lift it, eased: neither jumps', () => {
    const jump = run((t) => (t > 2 ? 1 : 0), (t) => (t > 4 && t < 6 ? 1 : 0))
    expect(most(jump.quick)).toBeLessThan(0.05)
    expect(most(jump.lift)).toBeLessThan(0.17)
    expect(Math.max(...jump.quick)).toBeGreaterThan(0.95)
    expect(Math.max(...jump.lift)).toBeGreaterThan(0.95)
    expect(jump.lift[jump.lift.length - 1]).toBeLessThan(0.01)
  })
  it('the whole stone as one: every facet takes the same share, is marked for the bloom always, and is never dark', () => {
    // One level for the stone from the breath; a facet only multiplies it by its own fixed tone.
    expect(LIGHTS).toContain('level = (${HEART_SOFT.toFixed(2)} + ${(1.1 - HEART_SOFT).toFixed(2)} * uBeat + 0.12 * uQuick + 0.7 * uLift) * mix(0.3, 1.0, smoothstep(0.0, 0.5, uFuel));')
    expect(LIGHTS).toContain('level *= 0.62 + 0.5 * up * up + 0.28 * max(up, 0.0);')
    expect(LIGHTS).toContain('if (vKind > 3.5 && vKind < 4.5) alpha = 1.0;')
    expect(HEART_SOFT).toBeGreaterThan(0.2)
    expect(HEART_SOFT).toBeLessThan(0.6)
  })
})

describe('the console\'s amber strip behind the upright display', () => {
  it('is put out from over the arc to just below the fuel\'s line, on every phone and an upright tablet', () => {
    for (const [w, h] of [...PHONES, [768, 1024] as [number, number]]) {
      const band = wakeQuietBand(w / h, w)!, { apex, panel } = drawn(w, h)
      expect(band, `${w}x${h}`).not.toBeNull()
      // Over the afterburner's flick, the highest thing drawn; under the fuel's line, 0.63 of a panel under the arc's top.
      expect(band.top * h, `${w}x${h}`).toBeLessThan(apex - TOP * panel)
      expect(band.bottom * h, `${w}x${h}`).toBeGreaterThan(apex + 0.63 * panel)
      expect(band.bottom * h, `${w}x${h}`).toBeLessThan(apex + 0.63 * panel + 14)
    }
  })
  it('is left alone on a wide screen, and where the width is not known', () => {
    expect(wakeQuietBand(1440 / 900, 1440)).toBeNull()
    expect(wakeQuietBand(390 / 844)).toBeNull()
  })
  it('the strip alone answers it: the lights\' shader dims only the spine kind inside the band', () => {
    const LIGHTS = readFileSync(resolve(__dirname, '../lights.ts'), 'utf8')
    const at = LIGHTS.indexOf('if (uQuiet.z > 0.0)'), spine = LIGHTS.indexOf('else if (vKind > 0.5) {'), after = LIGHTS.indexOf('// Woken from the core outwards')
    expect(at).toBeGreaterThan(spine)
    expect(at).toBeLessThan(after)
  })
})

describe('the target\'s mark at the arc\'s end stays on the panel', () => {
  // Review of #1509: on wide screens the outer fin and the kite's point were drawn past the panel's edge.
  const WIDE: Array<[number, number]> = [[1440, 900], [1920, 1080], [1366, 650], [1280, 720], [1024, 768], [2560, 1440]]
  const SIDE: Array<[number, number]> = [[915, 412], [844, 390], [667, 375], [667, 331], [932, 430], [740, 360]]
  it('wide, and with no width known', () => {
    for (const [w, h] of WIDE) { const lay = sailfinHudLayout(w / h, 'low', w); expect(lay.wake.ratio).toBe(WIDE_RATIO); expect(markReach(lay.half, lay.fin)).toBeLessThan(lay.wake.ratio / 2) }
    const plain = sailfinHudLayout(1.6, 'low'); expect(markReach(plain.half, plain.fin)).toBeLessThan(plain.wake.ratio / 2)
  })
  it('a phone on its side, with its larger fins', () => {
    for (const [w, h] of SIDE) { const lay = sailfinHudLayout(w / h, 'low', w); expect(lay.fin).toBe(SIDEWAYS_FIN); expect(markReach(lay.half, lay.fin)).toBeLessThan(lay.wake.ratio / 2) }
  })
  it('upright', () => {
    for (const [w, h] of PHONES) { const lay = sailfinHudLayout(w / h, 'low', w); expect(markReach(lay.half, lay.fin), `${w}x${h}`).toBeLessThan(lay.wake.ratio / 2) }
  })
})
