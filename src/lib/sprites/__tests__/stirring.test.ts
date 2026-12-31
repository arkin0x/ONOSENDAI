/**
 * Stirrings (lib/sprites/stirring.ts): the busy routes' lights, on the gibsons themselves, crawling along a leg.
 */

import { describe, expect, it } from 'vitest'
import { sha256 } from '@noble/hashes/sha2.js'
import { kindById } from '../kinds'
import {
  STIR_CELLS_MAX, STIR_COLOURS, STIR_FADE_OFF_MS, STIR_FADE_ON_MS, STIR_LIFE_MAX, STIR_REST_TICKS, STIR_RUN_MAX, STIR_STEP, STIR_TICK_MS,
  StirCells, stirColourOf, stirHead, stirPlan, stirSparks, type StirPlan, type StirSpark,
} from '../stirring'
import { trailSpecimen } from '../trailFollower'
import { spriteTileName } from '../../codexSprites'
import { STIR_FAR_TIMES, STIR_NEAR_TIMES, TERRAIN_DOT_PX, stirDotPx } from '../../../scene/sprites/stirLook'

const O = 1n << 40n
const dna = (i: number): Uint8Array => sha256(new TextEncoder().encode(`stirring ${i}`))
const leg = (dx: number, dy: number, dz: number, i = 1): StirPlan =>
  stirPlan({ x: O, y: O, z: O }, { x: O + BigInt(dx), y: O + BigInt(dy), z: O + BigInt(dz) }, dna(i))
/** Wall time of tick `g` of a plan's cycle, plus `ms`. */
const atTick = (p: StirPlan, g: number, ms = 0): number => g * p.tickMs - p.phaseMs + ms

/** The cells shown at a wall time, as "x,y,z" with their light. */
function shown(p: StirPlan, wall: number, cells = new StirCells(p)): Map<string, number> {
  const out = new Map<string, number>()
  const n = cells.at(wall)
  for (let i = 0; i < n; i++) {
    const l = cells.light(i, wall)
    if (l > 0) out.set(`${cells.xyz[i * 3]},${cells.xyz[i * 3 + 1]},${cells.xyz[i * 3 + 2]}`, l)
  }
  return out
}

const along = (p: StirPlan, x: number, y: number, z: number): number => x * p.u[0] + y * p.u[1] + z * p.u[2]

describe('a Stirring', () => {
  it('is the kind once called Lifeship: its id kept, its name Stirring, its CODEX tile too', () => {
    expect(kindById('lifeship')?.name).toBe('Stirring')
    expect(spriteTileName(trailSpecimen())).toBe('Stirring')
    expect(trailSpecimen().kindId).toBe('lifeship')
  })

  it('lights the same cells at the same moment on every device: from its genome and the wall clock alone', () => {
    const p = leg(150, 40, -20)
    const q = leg(150, 40, -20)
    expect(q).toEqual(p)
    // One device that watched all along and one that just arrived agree, frame by frame.
    const watching = new StirCells(p)
    for (let ms = 0; ms < 8000; ms += 37) {
      const w = atTick(p, 40, ms)
      expect(shown(p, w, watching)).toEqual(shown(q, w))
    }
    // Another genome stirs otherwise.
    expect(shown(leg(150, 40, -20, 2), atTick(p, 60))).not.toEqual(shown(p, atTick(p, 60)))
  })

  it('crawls along its leg: what is lit moves on along the route, cells born ahead and going out behind', () => {
    for (const [dx, dy, dz] of [[120, 0, 0], [0, -90, 0], [70, 70, 0], [60, -40, 80]]) {
      const p = leg(dx, dy, dz, dx + dy)
      const mean = (m: Map<string, number>): number => {
        let s = 0
        for (const k of m.keys()) { const [x, y, z] = k.split(',').map(Number); s += along(p, x, y, z) }
        return s / Math.max(1, m.size)
      }
      // The way out: the cluster's middle follows the route, in step with the head.
      let last = -Infinity
      for (let g = 20; g < p.ticks - 10; g += 40) {
        const m = mean(shown(p, atTick(p, g, p.tickMs / 2)))
        expect(m).toBeGreaterThan(last)
        expect(Math.abs(m - g * STIR_STEP)).toBeLessThan(3)
        last = m
      }
      // Births lead and deaths trail: where cells come on is ahead of where they go off.
      let born = 0, nb = 0, died = 0, nd = 0
      const sparks: StirSpark[] = []
      for (let g = 10; g < p.ticks - 10; g++) {
        const head = g * STIR_STEP
        for (const s of stirSparks(p, g, sparks)) {
          born += along(p, s.x, s.y, s.z) - head; nb++
          died += along(p, s.x, s.y, s.z) - (g + s.life) * STIR_STEP; nd++
        }
      }
      expect(born / nb).toBeGreaterThan(died / nd + 1)
      // And back: it crawls the other way after its rest.
      const back = p.ticks + STIR_REST_TICKS
      expect(mean(shown(p, atTick(p, back + 60, 100)))).toBeLessThan(mean(shown(p, atTick(p, back + 20, 100))))
    }
  })

  it('stays near its route, on whole gibsons, and only on the end of a long leg', () => {
    const p = leg(4000, 0, 0)
    expect(p.len).toBe(STIR_RUN_MAX)
    expect(p.a[0]).toBe(4000 - STIR_RUN_MAX)
    for (let g = 0; g < p.ticks; g += 7) {
      const c = new StirCells(p)
      const n = c.at(atTick(p, g))
      for (let i = 0; i < n; i++) {
        expect(Number.isInteger(c.xyz[i * 3])).toBe(true)
        expect(c.xyz[i * 3]).toBeGreaterThanOrEqual(4000 - STIR_RUN_MAX - 5)
        expect(Math.hypot(c.xyz[i * 3 + 1], c.xyz[i * 3 + 2])).toBeLessThan(3.5)
      }
    }
  })

  it('never has more than STIR_CELLS_MAX cells lit, and rests dark at each end', () => {
    const p = leg(80, 30, 10, 7)
    const c = new StirCells(p)
    let most = 0
    for (let g = 0; g < p.cycle; g++) {
      const w = atTick(p, g, p.tickMs / 2)
      const n = c.at(w)
      let lit = 0
      for (let i = 0; i < n; i++) if (c.light(i, w) >= 1) lit++
      most = Math.max(most, lit)
      // Late in each rest nothing is lit.
      const resting = (g >= p.ticks + STIR_LIFE_MAX && g < p.ticks + STIR_REST_TICKS) || g >= 2 * p.ticks + STIR_REST_TICKS + STIR_LIFE_MAX
      if (resting) expect(lit).toBe(0)
    }
    expect(most).toBeGreaterThan(8)
    expect(most).toBeLessThanOrEqual(STIR_CELLS_MAX)
  })

  it('lights fade on and off quickly, never move, never blink: lit is lit until it goes', () => {
    expect(STIR_FADE_ON_MS).toBeGreaterThanOrEqual(100)
    expect(STIR_FADE_OFF_MS).toBeLessThanOrEqual(200)
    expect(Math.max(STIR_FADE_ON_MS, STIR_FADE_OFF_MS)).toBeLessThanOrEqual(STIR_TICK_MS[0])
    const p = leg(100, 0, 50, 3)
    const c = new StirCells(p)
    // Each cell's light, frame by frame (every 10 ms): up to 1, held at 1, down to 0; never down and up again in one life.
    const seen = new Map<string, number[]>()
    for (let ms = 0; ms < 30 * p.tickMs; ms += 10) {
      const w = atTick(p, 30, ms)
      const now = shown(p, w, c)
      for (const k of new Set([...now.keys(), ...seen.keys()])) {
        const list = seen.get(k) ?? []
        list.push(now.get(k) ?? 0)
        seen.set(k, list)
      }
    }
    for (const list of seen.values()) {
      let phase = 0 // 0 dark, 1 coming on, 2 lit, 3 going off
      for (let i = 1; i < list.length; i++) {
        const a = list[i - 1], b = list[i]
        if (b > a && phase === 3) expect(a).toBe(0)
        if (b === 0) phase = 0
        else if (b > a) phase = 1
        else if (b === 1) phase = 2
        else if (b < a) phase = 3
        // Lit (between its fades) means fully lit: no pulse.
        if (phase === 2) expect(b).toBe(1)
      }
    }
    // The fades themselves.
    const w0 = atTick(p, 50)
    const n = c.at(w0)
    let i = 0
    while (i < n && c.on[i] !== 50 * p.tickMs) i++
    expect(i).toBeLessThan(n)
    expect(c.light(i, w0)).toBe(0)
    expect(c.light(i, w0 + STIR_FADE_ON_MS / 2)).toBeCloseTo(0.5, 5)
    expect(c.light(i, w0 + STIR_FADE_ON_MS)).toBe(1)
    const off = c.off[i] - p.phaseMs
    expect(c.light(i, off - 1)).toBe(1)
    expect(c.light(i, off + STIR_FADE_OFF_MS / 2)).toBeCloseTo(0.5, 5)
    expect(c.light(i, off + STIR_FADE_OFF_MS)).toBe(0)
  })

  it('a cell going off as a tick ends still fades out over the next tick: it is not cut off at the tick\'s edge', () => {
    const p = leg(100, 0, 50, 3)
    const c = new StirCells(p)
    let checked = 0
    for (let g = 20; g < 80; g++) {
      // Just before tick g: the cells whose light ends as g begins.
      const before = atTick(p, g, -1)
      const n = c.at(before)
      const ending: string[] = []
      for (let i = 0; i < n; i++) {
        if (c.off[i] === g * p.tickMs && c.light(i, before) === 1) ending.push(`${c.xyz[i * 3]},${c.xyz[i * 3 + 1]},${c.xyz[i * 3 + 2]}`)
      }
      // 60 ms into tick g: each still there, part way down its fade.
      const w = atTick(p, g, 60)
      const m = c.at(w)
      for (const k of ending) {
        let j = 0
        while (j < m && `${c.xyz[j * 3]},${c.xyz[j * 3 + 1]},${c.xyz[j * 3 + 2]}` !== k) j++
        expect(j).toBeLessThan(m)
        // Lit again by this tick (its spans touch): still fully lit; else going out.
        if (c.off[j] > g * p.tickMs) { expect(c.light(j, w)).toBe(1); continue }
        expect(c.light(j, w)).toBeCloseTo(1 - 60 / STIR_FADE_OFF_MS, 6)
        checked++
      }
    }
    expect(checked).toBeGreaterThan(20)
  })

  it('with reduced motion it holds still and lit at the busy end of its leg: the same cells at every moment, never crawling', () => {
    const p = leg(100, 0, 50, 3)
    const c = new StirCells(p)
    const held = (w: number): Map<string, number> => {
      const out = new Map<string, number>()
      const n = c.at(w, true)
      for (let i = 0; i < n; i++) {
        const l = c.light(i, w)
        if (l > 0) out.set(`${c.xyz[i * 3]},${c.xyz[i * 3 + 1]},${c.xyz[i * 3 + 2]}`, l)
      }
      return out
    }
    const first = held(atTick(p, 0))
    expect(first.size).toBeGreaterThan(3)
    // Wherever the crawl would be (in a run, resting, another cycle, between frames): the same cells, fully lit.
    for (const w of [atTick(p, 5, 37), atTick(p, p.ticks + 3), atTick(p, p.cycle * 7 + 11, 120), atTick(p, 40, 199)]) {
      const now = held(w)
      expect([...now.keys()].sort()).toEqual([...first.keys()].sort())
      for (const l of now.values()) expect(l).toBe(1)
    }
    // At the busy end: round where the head is as its first run ends.
    const h = stirHead(p, atTick(p, p.ticks - 1))
    for (const k of first.keys()) {
      const [x, y, z] = k.split(',').map(Number)
      expect(Math.hypot(x - h[0], y - h[1], z - h[2])).toBeLessThan(8)
    }
    // And back to the crawl when motion is allowed again.
    expect(shown(p, atTick(p, 40, 50), c).size).toBeGreaterThan(0)
    expect([...shown(p, atTick(p, 40, 50), c).keys()].sort()).not.toEqual([...first.keys()].sort())
  })

  it('lights most of its cells ahead of its head', () => {
    const p = leg(4000, 0, 0, 5)
    const out: StirSpark[] = []
    let sum = 0, count = 0
    for (let g = 0; g < p.ticks; g++) {
      const h = stirHead(p, atTick(p, g))
      for (const s of stirSparks(p, g, out)) { sum += along(p, s.x - h[0], s.y - h[1], s.z - h[2]); count++ }
    }
    expect(count).toBeGreaterThan(500)
    // Leaning ahead (most from the head to STIR_AHEAD in front): well past the middle of where they can be.
    expect(sum / count).toBeGreaterThan(1.6)
  })

  it('takes one colour from its genome, white the commonest, by the shares of one table', () => {
    expect(STIR_COLOURS.reduce((a, c) => a + c.share, 0)).toBe(256)
    expect(STIR_COLOURS[0].id).toBe('white')
    for (let i = 1; i < STIR_COLOURS.length; i++) expect(STIR_COLOURS[i].share).toBeLessThanOrEqual(STIR_COLOURS[i - 1].share)
    const per = new Map<string, number>()
    for (let b = 0; b < 256; b++) per.set(stirColourOf(b).id, (per.get(stirColourOf(b).id) ?? 0) + 1)
    for (const c of STIR_COLOURS) expect(per.get(c.id)).toBe(c.share)
    expect(per.get('white')! / 256).toBe(0.5)
    expect(leg(10, 0, 0, 5).colour).toBe(stirColourOf(dna(5)[30]).id)
  })

  it('has its head where its lights are', () => {
    const p = leg(50, 0, 0, 9)
    const h = stirHead(p, atTick(p, 40))
    expect(h[0]).toBeCloseTo(40 * STIR_STEP, 6)
  })
})

describe('a Stirring\'s lights against the terrain\'s dots', () => {
  it('are 2 to 4 terrain dots across from the camera\'s usual distance, and smaller further off', () => {
    // The HOP camera's usual distance (Scene.tsx START_DISTANCE), on a phone and a desktop: CSS px a cell at depth 1.
    for (const height of [915, 900]) {
      const pxPerUnit = (height / 2) / Math.tan((55 / 2) * Math.PI / 180)
      const near = stirDotPx(26, 1, pxPerUnit) / TERRAIN_DOT_PX
      expect(near).toBeGreaterThanOrEqual(STIR_FAR_TIMES)
      expect(near).toBeLessThanOrEqual(STIR_NEAR_TIMES)
      expect(stirDotPx(52, 1, pxPerUnit)).toBeCloseTo(stirDotPx(26, 1, pxPerUnit) / 2, 6)
      // A zoom further out (2 gibsons a cell) draws each gibson's light half as large in cells.
      expect(stirDotPx(26, 2, pxPerUnit)).toBeCloseTo(stirDotPx(26, 1, pxPerUnit) / 2, 6)
    }
  })
})
