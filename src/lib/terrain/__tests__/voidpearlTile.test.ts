/**
 * The Voidpearl's look (owner, 2026-12-21: "the singularity core and the void pearl blocks look too similar ... more
 * pearlescent white/cream with maybe specks of cyan in it"): a pale pearl in a bed of nacre with a few cyan specks of
 * light, and not a second copy of any other pale block.
 */
import { describe, expect, it } from 'vitest'
import { DECK_TO_KIND } from '../blocks'
import { makeIconTile, makeTile } from '../tiles'

const mean = (id: number, face: number): number[] => {
  const t = makeTile(DECK_TO_KIND[id], face), m = [0, 0, 0]
  for (const p of t) { m[0] += p[0] / 256; m[1] += p[1] / 256; m[2] += p[2] / 256 }
  return m
}
const apart = (a: number[], b: number[]): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
const VOIDPEARL = 193, SINGULARITY = 196, GENESIS = 197, FROSTSHALE = 6, RIMEGLASS = 10, GRIDSTONE = 1

describe('the Voidpearl tile', () => {
  it('is pale on every face, nowhere near the Singularity core\'s black', () => {
    for (const face of [0, 1, 2]) {
      const m = mean(VOIDPEARL, face)
      expect(Math.min(...m), `face ${face}`).toBeGreaterThan(180)
      expect(apart(m, mean(SINGULARITY, face)), `face ${face}`).toBeGreaterThan(200)
    }
  })

  it('has a few specks of cyan light, the only hard glow on it', () => {
    for (const face of [0, 1, 2]) {
      const lit = makeTile(DECK_TO_KIND[VOIDPEARL], face).filter((p) => p[3] > 0.8)
      expect(lit.length, `face ${face}`).toBeGreaterThanOrEqual(4)
      expect(lit.length, `face ${face}`).toBeLessThanOrEqual(6)
      // Cyan: far more blue and green than red.
      for (const p of lit) { expect(p[2]).toBeGreaterThan(p[0] + 80); expect(p[1]).toBeGreaterThan(p[0] + 80) }
    }
  })

  it('has a pearl lit from within: a soft light of its own, brightest at the heart, always under Glowcore\'s', () => {
    const t = makeTile(DECK_TO_KIND[VOIDPEARL], 1)
    const heart = t[7 * 16 + 8][3], rim = t[7 * 16 + 11][3], bed = t[1 * 16 + 8][3]
    expect(heart).toBeGreaterThan(0.55)
    expect(heart).toBeLessThan(0.8)
    expect(rim).toBeGreaterThan(0.3)
    expect(rim).toBeLessThan(heart)
    expect(bed).toBeLessThan(0.15)
    // Glowcore's heart glows fully.
    expect(makeTile(DECK_TO_KIND[42], 1)[7 * 16 + 8][3]).toBe(1)
  })

  it('has a white glint on its pearl, up and to the left of the middle', () => {
    const t = makeTile(DECK_TO_KIND[VOIDPEARL], 1), p = t[6 * 16 + 6]
    expect([p[0], p[1], p[2]]).toEqual([255, 255, 255])
  })

  it('is not another pale block: its colour stands clear of the Genesis shard, Frostshale, Rimeglass and Gridstone', () => {
    const m = mean(VOIDPEARL, 1)
    for (const other of [GENESIS, FROSTSHALE, RIMEGLASS, GRIDSTONE]) expect(apart(m, mean(other, 1)), DECK_TO_KIND[other].name).toBeGreaterThan(28)
    // Warmer than the two ice blocks (more red than they have), cooler than the Genesis shard's gold (more blue).
    expect(m[0]).toBeGreaterThan(mean(FROSTSHALE, 1)[0] + 20)
    expect(m[0]).toBeGreaterThan(mean(RIMEGLASS, 1)[0] + 20)
    expect(m[2]).toBeGreaterThan(mean(GENESIS, 1)[2] + 15)
  })

  it('keeps its colours in the hotbar picture, without the pearl\'s light, so the slot never shows a white disc', () => {
    const icon = makeIconTile(DECK_TO_KIND[VOIDPEARL], 1), tile = makeTile(DECK_TO_KIND[VOIDPEARL], 1)
    icon.forEach((p, i) => {
      expect([p[0], p[1], p[2]]).toEqual([tile[i][0], tile[i][1], tile[i][2]])
      if (tile[i][3] > 0.8) expect(p[3]).toBe(tile[i][3])
      else expect(p[3]).toBeLessThanOrEqual(0.08)
    })
  })
})
