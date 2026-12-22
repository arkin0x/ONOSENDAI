/**
 * followDots.test.ts: the dots that follow you (FollowDots.tsx), flown without a canvas. However fast you go every cell
 * round you has a dot, a landing costs nothing, and the terrain is asked for ahead of you.
 */
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import type { Plane } from 'cyberspace-core'
import type { Position, ViewAxes } from '../../lib/space'
import type { RunSpec } from '../../lib/terrainCache'
import { RING_RADIUS, RING_SIZE, ringOffset, slotDelay, WAITING } from '../../lib/terrainRing'
import { axisPlaces, DotFollower, dotMaterial, feedDots, ringGeometry } from '../FollowDots'
import { DOT_LOOK, DOT_LOOKS, dotLookAsked } from '../dotLooks'

const N = RING_SIZE
const HOME: Position = { x: 1n << 84n, y: 3n << 82n, z: 5n << 80n }
const STRAIGHT = axisPlaces({ right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: 1 } } as ViewAxes)
/** Turned: right runs down z, up runs along x, out runs down y. */
const TURNED = axisPlaces({ right: { axis: 'z', dir: -1 }, up: { axis: 'x', dir: 1 }, out: { axis: 'y', dir: -1 } } as ViewAxes)

function rig(answer: (key: string) => number | undefined = () => undefined) {
  const read = vi.fn(answer)
  const runs: RunSpec[] = []
  const pending = new Set<string>()
  const drop = vi.fn(() => pending.clear())
  const dots = new DotFollower(read, (run, keys) => { runs.push(run); for (const k of keys) pending.add(k) }, (k) => pending.has(k), drop)
  return { dots, read, runs, drop, pending }
}

/** The cells the buffer draws, as render cells from the anchor's, by the vertex shader's own sum. */
function drawnCells(dots: DotFollower, places: typeof STRAIGHT): Set<string> {
  const out = new Set<string>()
  const g = ringGeometry(dots.drawn.cells!).getAttribute('position')
  for (let s = 0; s < N ** 3; s++) {
    const slot = [g.getX(s), g.getY(s), g.getZ(s)]
    const at = [0, 0, 0]
    for (let a = 0; a < 3; a++) at[places[a].at] = dots.middle[places[a].at] + places[a].dir * ringOffset(slot[a], dots.drawn.base[a])
    out.add(at.join())
  }
  return out
}

/** Whether every cell the ball reaches round (x, y, z) has a dot. */
function ballFull(dots: DotFollower, places: typeof STRAIGHT, x: number, y: number, z: number): boolean {
  const have = drawnCells(dots, places)
  const c = [x, y, z].map(Math.round)
  for (let i = -N; i <= N; i++) for (let j = -N; j <= N; j++) for (let k = -N; k <= N; k++) {
    const p = [c[0] + i, c[1] + j, c[2] + k]
    if (Math.hypot(p[0] - x, p[1] - y, p[2] - z) < RING_RADIUS && !have.has(p.join())) return false
  }
  return true
}

describe('the dots that follow you', () => {
  for (const [name, places] of [['straight', STRAIGHT], ['turned', TURNED]] as const) for (const speed of [16, 32, 64, 1000]) {
    it(`${name}: at ${speed} cells a second, with nothing ever worked out, every cell round you has its waiting dot`, () => {
      const { dots } = rig()
      const dir = [0.8, -0.36, 0.48]
      for (let f = 0; f <= 60; f++) {
        const p = dir.map((d) => (d * speed * f) / 30)
        dots.step(p[0], p[1], p[2], HOME, 0, 0, places, 1000 + (f * 1000) / 30)
        if (f % 20 === 0) expect(ballFull(dots, places, p[0], p[1], p[2])).toBe(true)
        // You are inside the middle cell, so the ball is round you and not round the cube.
        expect(dots.frac.every((v) => Math.abs(v) <= 0.5)).toBe(true)
      }
      expect(dots.drawn.waiting).toBe(N ** 3)
      expect(dots.drawn.values.every((k) => k === WAITING)).toBe(true)
    })
  }

  it('a turn of the view moves no dot from its slot and reads nothing', () => {
    const { dots, read } = rig()
    dots.step(0, 0, 0, HOME, 0, 0, STRAIGHT, 0)
    const n = read.mock.calls.length
    dots.step(0, 0, 0, HOME, 0, 0, TURNED, 16)
    expect(read.mock.calls.length).toBe(n)
  })

  it('a landing (the anchor moves under you, you do not) reads nothing and writes nothing', () => {
    const { dots, read } = rig(() => 5)
    dots.step(3.2, 0, -1, HOME, 0, 0, STRAIGHT, 0)
    dots.drawn.clean()
    const n = read.mock.calls.length
    dots.step(0.2, 0, 0, { x: HOME.x + 3n, y: HOME.y, z: HOME.z - 1n }, 0, 0, STRAIGHT, 16)
    expect(read.mock.calls.length).toBe(n)
    expect(dots.drawn.hi).toBe(-1)
    expect(dots.frac[0]).toBeCloseTo(0.2)
  })

  it('asks ahead of you while you move, behind the look, and round you once you stop', () => {
    const { dots, runs, drop } = rig()
    let t = 0
    dots.step(0, 0, 0, HOME, 0, 0, STRAIGHT, t)
    expect(runs.length).toBeGreaterThan(0)
    for (let f = 1; f <= 60; f++) dots.step(0, 0, -f * 0.5, HOME, 0, 0, STRAIGHT, (t += 1000 / 60))
    // 30 cells a second along -z: nine ahead.
    expect(dots.speed[2]).toBeCloseTo(-30, 0)
    expect(Number(dots.asked.centre[2] - dots.drawn.centre[2])).toBeLessThanOrEqual(-8)
    expect(drop.mock.calls.length).toBeGreaterThan(3)
    for (let f = 1; f <= 120; f++) dots.step(0, 0, -30, HOME, 0, 0, STRAIGHT, (t += 1000 / 60))
    expect(dots.asked.centre).toEqual(dots.drawn.centre)
  })

  it('at rest with everything known it reads and asks nothing more', () => {
    const { dots, read, runs } = rig(() => 3)
    for (let t = 0; t < 1000; t += 16) dots.step(0, 0, 0, HOME, 3, 0, STRAIGHT, t)
    const n = read.mock.calls.length
    for (let t = 1000; t < 9000; t += 16) dots.step(0, 0, 0, HOME, 3, 0, STRAIGHT, t)
    expect(read.mock.calls.length).toBe(n)
    expect(runs).toEqual([])
  })

  it('takes in what arrives while you fly, without waiting for you to stop, and asks again for what was lost', () => {
    const cache = new Map<string, number>()
    const { dots, runs, pending } = rig((k) => cache.get(k))
    dots.step(0, 0, 0, HOME, 3, 0, STRAIGHT, 0)
    for (const k of pending) cache.set(k, 11)
    dots.arrived()
    dots.step(0.4, 0, 0, HOME, 3, 0, STRAIGHT, 100)
    expect(dots.drawn.values.filter((k) => k === 11).length).toBeGreaterThan(3000)
    // Lost on the way: nobody has them and nobody is asked. A second on, they are asked for again.
    cache.clear()
    dots.step(0, 0, 0, HOME, 4, 0, STRAIGHT, 200)
    pending.clear()
    const n = runs.length
    dots.step(0, 0, 0, HOME, 4, 0, STRAIGHT, 900)
    expect(runs.length).toBe(n)
    dots.step(0, 0, 0, HOME, 4, 0, STRAIGHT, 1300)
    expect(runs.length).toBeGreaterThan(n)
  })

  it('a frame that took a third of a second at full burn is still a flight: it goes on asking ahead', () => {
    const { dots } = rig()
    for (let f = 0; f < 6; f++) dots.step((f * 64) / 3, 0, 0, HOME, 0, 0, STRAIGHT, (f * 1000) / 3)
    expect(dots.speed[0]).toBeGreaterThan(50)
    expect(dots.asked.centre[0]).toBeGreaterThan(dots.drawn.centre[0])
  })

  it('a zoom and the other plane bring the field up afresh; a jump does not', () => {
    const { dots } = rig()
    dots.step(0, 0, 0, HOME, 0, 0, STRAIGHT, 1000)
    expect(dots.since).toBe(1)
    dots.step(500, 0, 0, HOME, 0, 0, STRAIGHT, 1016)
    expect(dots.since).toBe(1)
    expect(dots.speed).toEqual([0, 0, 0])
    dots.step(500, 0, 0, HOME, 1, 0, STRAIGHT, 3000)
    expect(dots.since).toBe(3)
    dots.step(500, 0, 0, HOME, 1, 1 as Plane, STRAIGHT, 4000)
    expect(dots.since).toBe(4)
  })

  it('a place that is not a number changes nothing', () => {
    const { dots } = rig()
    dots.step(1, 2, 3, HOME, 0, 0, STRAIGHT, 0)
    const was = [...dots.drawn.centre]
    dots.step(NaN, 0, Infinity, HOME, 0, 0, STRAIGHT, 16)
    expect(dots.drawn.centre).toEqual(was)
  })

  it('one buffer for good: a point a slot, each with its own moment', () => {
    const { dots } = rig()
    const g = ringGeometry(dots.drawn.cells!)
    expect(g.getAttribute('position').count).toBe(N ** 3)
    expect(g.getAttribute('aCell').array).toBe(dots.drawn.cells)
    expect(g.getAttribute('aDelay').getX(4321)).toBeCloseTo(slotDelay(4321), 6)
  })
})

describe('the shader', () => {
  // A pixel that is not a number is a black square on a phone, and no headless picture shows it.
  it('has no pow, normalize or sqrt, divides only by what cannot be zero, and holds its colour to 0..64', () => {
    const src = fs.readFileSync(path.resolve(__dirname, '../FollowDots.tsx'), 'utf8')
    const glsl = [...src.matchAll(/\/\* glsl \*\/ `([\s\S]*?)`/g)].map((m) => m[1].replace(/\/\/.*$/gm, '')).join('\n')
    expect(glsl).toContain('gl_FragColor')
    expect(glsl).not.toMatch(/\b(pow|normalize|sqrt|inversesqrt|log|acos|asin)\s*\(/)
    for (const [, by] of glsl.matchAll(/\/\s*([\w.]+\(?)/g)) expect(['16.0', 'max(']).toContain(by)
    expect(glsl).toContain('clamp(colour, 0.0, 64.0)')
  })
})

describe('what the shader is fed', () => {
  // The drawn half of this is scripts/dots-nan-check.mjs: float targets read back, in a browser.
  it('is a number a float can hold, whatever the clocks say and however far you jump', () => {
    const u = dotMaterial(DOT_LOOKS.white).uniforms
    const fed = () => [u.uNow.value, u.uTime.value, u.uAppear.value, ...u.uPhase.value.toArray(), ...u.uCentre.value.toArray()].map(Math.fround)
    for (const clock of [-5, 0, 1e-9, 1, 1e9, 1e38, 1e300, Infinity, NaN]) for (const jump of [0, 2 ** 83, -(2 ** 85), 1e300, NaN, Infinity]) {
      const { dots } = rig(() => 8)
      dots.step(0, 0, 0, HOME, 0, 0, STRAIGHT, 1000)
      dots.step(jump, 0, 0, HOME, 0, 0, STRAIGHT, 1000)
      dots.step(jump, 0.5, 0, HOME, 0, 0, STRAIGHT, 1016)
      feedDots(u, dots, clock * 1000, clock)
      expect(fed().every(Number.isFinite), `clock ${clock}, jump ${jump}: ${fed()}`).toBe(true)
      expect(dots.speed.every(Number.isFinite)).toBe(true)
      expect(dots.drawn.cells!.every(Number.isFinite)).toBe(true)
    }
  })

  it('wraps the pulses where both begin again', () => {
    const u = dotMaterial(DOT_LOOKS.white).uniforms
    const { dots } = rig()
    dots.step(0, 0, 0, HOME, 0, 0, STRAIGHT, 1000)
    feedDots(u, dots, 1000, 1234.5)
    expect(u.uTime.value).toBeLessThan(13)
    for (const rate of [2.5, 3]) expect(Math.sin(u.uTime.value * rate)).toBeCloseTo(Math.sin(1234.5 * rate), 6)
  })
})

describe('the looks', () => {
  it('are asked for by the address, and are white without it; old is the dots there were before', () => {
    expect(DOT_LOOK).toBe(DOT_LOOKS.white)
    expect(dotLookAsked('')).toBe(DOT_LOOKS.white)
    expect(dotLookAsked('?dots=')).toBe(DOT_LOOKS.white)
    expect(dotLookAsked('?dots=constructor')).toBe(DOT_LOOKS.white)
    expect(dotLookAsked('?dots=old')).toBeNull()
    for (const name of ['white', 'soft', 'purple']) expect(dotLookAsked(`?a=1&dots=${name}`)).toBe(DOT_LOOKS[name])
  })
})
