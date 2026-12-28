/**
 * compassWell.test.ts - the 3D compass inside a gravity well's pull (scene/compassWell.ts; owner, 2026-12-27): it swaps
 * to the well's ball while a well pulls you (the gravity chip's warning, lit, with gravity on) and back once none does,
 * eased both ways with no jump; your dot sits on the ball the way you are from the well's centre, turned with the arrows;
 * the faces are the six of ±X, ±Y, ±Z; and the shader keeps to the black-squares rules.
 */
import { describe, expect, it } from 'vitest'
import { Vector3 } from 'three'
import { noCompassGravity, type CompassGravity } from '../compassGravity'
import { localDir } from '../Compass3D'
import { WELL_EASE_S, WELL_LEAVE_S, WELL_GLOBE_FRAGMENT, WELL_GLOBE_R, WELL_GLOBE_VERTEX, mainBall, noWellGlobe, stepWellGlobe, wellCompassOn, wellDotAt, wellFaceOf, wellSeedOf } from '../compassWell'
import { useWellPull, tellPull, noPull, pullOut } from '../../store/wellPull'
import { wellField } from '../../store/wellHold'

const NONE: ReadonlySet<string> = new Set()
const STRAIGHT = { x: new Vector3(1, 0, 0), y: new Vector3(0, 1, 0), z: new Vector3(0, 0, 1) }
const notWild = { keyOf: (slot: number): string => `k${slot}`, wild: (): boolean => false }

/** A compass's gravity with one well, its centre `at` from the anchor gibson, and you at `point`. */
function oneWell(at: [number, number, number], point: [number, number, number] = [0, 0, 0], slot = 0): CompassGravity {
  const g = noCompassGravity()
  g.flow = true
  g.balls = 1
  g.ballAt.set(at, 0)
  g.point.set(point)
  g.ballWeight[0] = 1
  g.ballSlot[0] = slot
  return g
}

/** `seconds` of compass frames at 60 a second, each one's eased share. */
function run(s: ReturnType<typeof noWellGlobe>, on: boolean, g: CompassGravity, seconds: number): number[] {
  const out: number[] = []
  for (let t = 0; t < seconds; t += 1 / 60) { stepWellGlobe(s, on, g, 1 / 60, notWild); out.push(s.shown) }
  return out
}

describe('when the well compass shows', () => {
  it('with the gravity chip\'s warning lit and gravity on, walking at your head', () => {
    expect(wellCompassOn({ warned: new Set(['a']), on: true }, true)).toBe(true)
    expect(wellCompassOn({ warned: NONE, on: true }, true)).toBe(false)
    // Gravity off: the chip's outline says a well would pull you. The plain compass.
    expect(wellCompassOn({ warned: new Set(['a']), on: false }, true)).toBe(false)
    expect(wellCompassOn({ warned: new Set(['a']), on: true }, false)).toBe(false)
  })

  it('follows the pull\'s own store: in when a well pulls you, out once none does, and out at once in a ship', async () => {
    wellField.set([{ key: 'k', at: { x: 0n, y: 0n, z: 0n }, plane: 0, cores: 1, strength: 1 }], 0, true)
    try {
      const pulls = new Float64Array(wellField.n).fill(0)
      pulls[0] = 0.5
      tellPull(0.016, pulls, true)
      expect(wellCompassOn(useWellPull.getState(), true)).toBe(true)
      // The warning lingers a moment after the pull (wellPull.ts LEAST_S), so the compass never blinks.
      noPull()
      expect(wellCompassOn(useWellPull.getState(), true)).toBe(true)
      await new Promise((r) => setTimeout(r, 700))
      expect(wellCompassOn(useWellPull.getState(), true)).toBe(false)
      tellPull(0.016, pulls, true)
      expect(wellCompassOn(useWellPull.getState(), true)).toBe(true)
      pullOut()
      expect(wellCompassOn(useWellPull.getState(), true)).toBe(false)
    } finally {
      wellField.clear()
      pullOut()
    }
  })

  it('eases in over WELL_EASE_S and back out, never a jump', () => {
    const s = noWellGlobe()
    const g = oneWell([0, -10, 0])
    const into = run(s, true, g, WELL_EASE_S + 0.05)
    expect(into[into.length - 1]).toBe(1)
    const out = run(s, false, g, WELL_LEAVE_S + WELL_EASE_S + 0.05)
    expect(out[out.length - 1]).toBe(0)
    const all = [0, ...into, ...out]
    for (let i = 1; i < all.length; i++) expect(Math.abs(all[i] - all[i - 1])).toBeLessThan(0.07)
    // Turned back half way (you stopped walking): it goes back from where it is.
    run(s, true, g, WELL_EASE_S / 2)
    const mid = s.shown
    expect(mid).toBeGreaterThan(0.3)
    expect(mid).toBeLessThan(0.7)
    g.flow = false
    stepWellGlobe(s, false, g, 1 / 60, notWild)
    expect(s.shown).toBeLessThan(mid)
    expect(mid - s.shown).toBeLessThan(0.07)
  })

  it('comes as the pull takes you, but goes only after WELL_LEAVE_S out of every pull: the edge of a reach never pulses it', () => {
    const s = noWellGlobe()
    const g = oneWell([0, -10, 0])
    run(s, true, g, WELL_EASE_S + 0.05)
    // In and out of the reach every 0.3 s (the warning holds 0.6 s at least, so it flickers no faster) for 10 s.
    const edge: number[] = []
    for (let i = 0; i < 33; i++) edge.push(...run(s, i % 2 === 0, g, 0.3))
    expect(Math.min(...edge)).toBe(1)
    // Out for a little under WELL_LEAVE_S: still the well.
    expect(Math.min(...run(s, false, g, WELL_LEAVE_S - 0.1))).toBe(1)
    // Out for longer: it goes.
    run(s, false, g, 0.1 + WELL_EASE_S + 0.05)
    expect(s.shown).toBe(0)
  })

  it('says when a frame must be drawn: while it eases and when you move on the ball, not when nothing changes', () => {
    const s = noWellGlobe()
    const g = oneWell([0, -10, 0])
    expect(stepWellGlobe(s, true, g, 1 / 60, notWild)).toBe(true)
    run(s, true, g, 1)
    expect(stepWellGlobe(s, true, g, 1 / 60, notWild)).toBe(false)
    g.point[0] = 0.5
    expect(stepWellGlobe(s, true, g, 1 / 60, notWild)).toBe(true)
  })

  it('a wild well\'s ball is a wild one, by the well, never by a slot another well took over', () => {
    const s = noWellGlobe()
    const field = new Map<number, [string, boolean]>([[3, ['wild:a:0', true]], [1, ['placed-b', false]]])
    const kinds = { keyOf: (slot: number) => field.get(slot)?.[0] ?? '', wild: (slot: number) => field.get(slot)?.[1] ?? false }
    stepWellGlobe(s, true, oneWell([0, -10, 0], [0, 0, 0], 3), 1 / 60, kinds)
    expect([s.wild, s.key]).toEqual([true, 'wild:a:0'])
    stepWellGlobe(s, true, oneWell([0, -10, 0], [0, 0, 0], 1), 1 / 60, kinds)
    expect([s.wild, s.key]).toEqual([false, 'placed-b'])
    // The field rebuilt: slot 1 is now another, wild well. Same slot, another well: read again.
    field.set(1, ['wild:c:0', true])
    expect(stepWellGlobe(s, true, oneWell([0, -10, 0], [0, 0, 0], 1), 1 / 60, kinds)).toBe(true)
    expect([s.wild, s.key]).toEqual([true, 'wild:c:0'])
  })
})

describe('your dot on the well', () => {
  it('is you from the well\'s centre: the point less the centre, both from the anchor gibson', () => {
    const s = noWellGlobe()
    // The well's centre 10 gibsons below the anchor, you 0.5 to the side of the anchor's middle: you are on its top.
    stepWellGlobe(s, true, oneWell([0, -10, 0], [0.5, 0, 0]), 1 / 60, notWild)
    expect([...s.at]).toEqual([0.5, 10, 0])
    const out = wellDotAt(STRAIGHT, s.at, WELL_GLOBE_R, new Vector3())
    expect(out.length()).toBeCloseTo(WELL_GLOBE_R, 9)
    expect(out.y).toBeGreaterThan(0.65)
    expect(out.x).toBeGreaterThan(0)
  })

  it('on each side of the well, on that side of the ball', () => {
    const cases: Array<[[number, number, number], 'x' | 'y' | 'z', number]> = [
      [[12, 0, 0], 'x', 1], [[-12, 0, 0], 'x', -1], [[0, 12, 0], 'y', 1], [[0, -12, 0], 'y', -1], [[0, 0, 12], 'z', 1], [[0, 0, -12], 'z', -1],
    ]
    for (const [you, axis, sign] of cases) {
      const s = noWellGlobe()
      stepWellGlobe(s, true, oneWell([0, 0, 0], you), 1 / 60, notWild)
      const d = wellDotAt(STRAIGHT, s.at, 1, new Vector3())
      expect(d[axis]).toBeCloseTo(sign, 9)
      expect(wellFaceOf(s.at)).toBe(`${sign > 0 ? '+' : '-'}${axis}`)
    }
  })

  it('turns with the arrows: in a turned view, along the way that axis points in the compass', () => {
    const axes = { right: { axis: 'z' as const, dir: -1 as const }, up: { axis: 'x' as const, dir: 1 as const }, out: { axis: 'y' as const, dir: 1 as const } }
    const dirs = { x: localDir(axes, 'x'), y: localDir(axes, 'y'), z: localDir(axes, 'z') }
    // You on the well's +Z side: in this view +Z points to screen left.
    const d = wellDotAt(dirs, [0, 0, 8], WELL_GLOBE_R, new Vector3())
    expect(d.x).toBeCloseTo(-WELL_GLOBE_R, 9)
    // You on its +X side: up the screen.
    expect(wellDotAt(dirs, [8, 0, 0], WELL_GLOBE_R, new Vector3()).y).toBeCloseTo(WELL_GLOBE_R, 9)
  })

  it('at the very centre, never a NaN: the top', () => {
    const d = wellDotAt(STRAIGHT, [0, 0, 0], WELL_GLOBE_R, new Vector3())
    expect([d.x, d.y, d.z]).toEqual([0, WELL_GLOBE_R, 0])
  })

  it('kept while the warning lingers and no ball is seen', () => {
    const s = noWellGlobe()
    stepWellGlobe(s, true, oneWell([0, 0, 0], [3, 4, 0]), 1 / 60, notWild)
    const none = noCompassGravity()
    none.flow = true
    stepWellGlobe(s, true, none, 1 / 60, notWild)
    expect([...s.at]).toEqual([3, 4, 0])
  })

  it('the well you stand on, else the one pulling hardest', () => {
    const g = noCompassGravity()
    g.balls = 3
    g.ballWeight.set([0.6, 1, 0.8])
    expect(mainBall(g)).toBe(1)
    g.ballLocked[2] = 1
    expect(mainBall(g)).toBe(2)
    g.balls = 0
    expect(mainBall(g)).toBe(-1)
  })

  it('a wild well\'s cracks: the same for the same well, apart for another', () => {
    expect(wellSeedOf('wild:a')).toBe(wellSeedOf('wild:a'))
    expect(wellSeedOf('wild:a')).not.toBe(wellSeedOf('wild:b'))
    expect(wellSeedOf('wild:a')).toBeGreaterThanOrEqual(0)
    expect(wellSeedOf('wild:a')).toBeLessThan(64)
  })
})

describe('the ball\'s shader keeps to the black-squares rules', () => {
  const src = WELL_GLOBE_VERTEX + WELL_GLOBE_FRAGMENT
  it('no bare normalize, every pow\'s base held at 0 or above, every division by something held away from 0', () => {
    expect(src).not.toMatch(/normalize\(/)
    for (const m of src.matchAll(/pow\(([^,]+),/g)) expect(m[1]).toMatch(/^(max|clamp)\(/)
    for (const m of src.matchAll(/(?<![/*])\/ (?!\/)([^ ;\n)]+)/g)) expect(m[1]).toMatch(/^max\(/)
    for (const m of src.matchAll(/sqrt\(([^)]*)/g)) expect(m[1]).toMatch(/^max\(|^max\(dot/)
  })
  it('every smoothstep has its lower edge first, and the colour is clamped', () => {
    for (const m of src.matchAll(/smoothstep\(([^,]+),\s*([^,]+),/g)) expect(m[1].trim()).toBe('0.0')
    expect(WELL_GLOBE_FRAGMENT).toMatch(/gl_FragColor = vec4\(clamp\(col, 0\.0, 64\.0\)/)
  })
})
