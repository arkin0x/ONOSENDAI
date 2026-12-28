/**
 * The Brawler, round 5 (owner, 2026-12-28, after flying round 4 on a phone):
 * - "missiles initial salvo is good but subsequent missiles still look like they are coming from behind the launcher
 *   instead of from inside the tubes": at the barrage's own beat, salvo after salvo, every launch takes a tube with its
 *   missile home and leaves from that tube's mouth;
 * - "we need a vfx for the blocks when getting destroyed by the chain gun ... cleanup for memory issues is important":
 *   a fixed pool that never grows, one instanced mesh, everything freed on unmount.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TUBES, claimTube, fillRack, stepRack, tubeLoad } from '../tubeRack'
import { brawlerLaunch, brawlerMuzzle, brawlerSeat } from '../launch'
import { shipDrive } from '../../drive'
import { DART_NOSE } from '../../../swarm/dartShape'
import { SWARM_PROFILES } from '../../../swarm/swarmProfiles'
import { BURST_CAP, BURST_LIFE_S, BURST_MAX, BURST_MIN, BURST_PIECES, buildBurstMesh, burstBlock, liveBursts, makeBurstPool, writeBursts } from '../blockBurst'
import { BRAWLER_SCALE, SEAT_UPRIGHT } from '../model'

describe('every launch leaves a loaded tube, salvo after salvo', () => {
  beforeEach(() => { fillRack() })
  afterEach(() => { shipDrive.outsideAim = false; brawlerSeat.place = null })

  for (const outside of [false, true]) {
    it(`${outside ? 'from behind' : 'from the seat'}: four full salvos at SCATTER's beat, each from a tube mouth with its missile home`, () => {
      shipDrive.outsideAim = outside
      brawlerSeat.place = outside ? null : SEAT_UPRIGHT
      const eye = [10, 20, 30], frame = { F: [0, 0, -1], R: [1, 0, 0], V: [0, 1, 0] }
      const beat = SWARM_PROFILES.scatter.fireEveryMs
      // A tube's mouth is a hex about 0.17 ship units across; its missile's nose must sit in it.
      const mouthR = 0.1 * BRAWLER_SCALE
      const salvos = 4, launches = salvos * 2 * TUBES
      let side: 1 | -1 = 1, n = 0, t = 0
      const out = [0, 0, 0], dir = [0, 0, 0], mouth = [0, 0, 0], d2 = [0, 0, 0]
      for (; n < launches; t += 16) {
        stepRack(t, 999)
        if (t < n * beat) continue
        const loads = Array.from({ length: TUBES }, (_, k) => tubeLoad(side, k, t))
        brawlerLaunch(eye, frame, side, t, out, dir)
        // The tube it took: the one whose mouth its nose sits in.
        let took = -1, near = Infinity
        for (let k = 0; k < TUBES; k++) {
          brawlerMuzzle(eye, frame, side, k, mouth, d2)
          const d = Math.hypot(out[0] + DART_NOSE * dir[0] - mouth[0], out[1] + DART_NOSE * dir[1] - mouth[1], out[2] + DART_NOSE * dir[2] - mouth[2])
          if (d < near) { near = d; took = k }
        }
        expect(near).toBeLessThan(mouthR)
        expect(loads[took]).toBe(1)
        side = side === 1 ? -1 : 1
        n++
      }
      expect(n).toBe(launches)
    })
  }

  it('a tube still empty is passed over for the next loaded one', () => {
    claimTube(1, 0)
    // Tube 0 is empty; tubes 1 to 6 are home. Spend them all, then the next launch finds tube 0 reloaded first.
    for (let k = 1; k < TUBES; k++) expect(claimTube(1, 10 * k)).toBe(k)
    stepRack(600, 999)
    stepRack(900, 999)
    expect(tubeLoad(1, 0, 900)).toBe(1)
    expect(claimTube(1, 900)).toBe(0)
  })
})

describe('a block broken by the gatling bursts into pieces', () => {
  it('a burst is BURST_PIECES pieces of the block\'s colour, sized BURST_MIN to BURST_MAX, gone after BURST_LIFE_S', () => {
    const pool = makeBurstPool()
    burstBlock(pool, [5.5, 6.5, 7.5], [0.2, 0.4, 0.6], 1000)
    expect(liveBursts(pool, 1000)).toBe(BURST_PIECES)
    for (let i = 0; i < BURST_PIECES; i++) {
      expect(pool.size[i]).toBeGreaterThanOrEqual(BURST_MIN); expect(pool.size[i]).toBeLessThanOrEqual(BURST_MAX)
      expect(pool.life[i]).toBeGreaterThanOrEqual(BURST_LIFE_S[0]); expect(pool.life[i]).toBeLessThanOrEqual(BURST_LIFE_S[1])
    }
    const m = new Float32Array(pool.cap * 16), f = new Float32Array(pool.cap), c = new Float32Array(pool.cap * 3)
    expect(writeBursts(pool, 1500, m, f, c)).toBe(BURST_PIECES)
    for (let i = 0; i < BURST_PIECES * 16; i++) expect(Number.isFinite(m[i])).toBe(true)
    for (let i = 0; i < BURST_PIECES; i++) { expect(f[i]).toBeGreaterThanOrEqual(0); expect(f[i]).toBeLessThanOrEqual(1) }
    expect(liveBursts(pool, 1000 + BURST_LIFE_S[1] * 1000 + 1)).toBe(0)
    expect(writeBursts(pool, 1000 + BURST_LIFE_S[1] * 1000 + 1, m, f, c)).toBe(0)
  })

  it('never grows past its cap: a hundred blocks at once keep only the newest BURST_CAP pieces', () => {
    const pool = makeBurstPool()
    const arrays = [pool.at, pool.vel, pool.size, pool.born]
    for (let b = 0; b < 100; b++) burstBlock(pool, [b, 0, 0], [1, 1, 1], 2000 + b)
    expect(liveBursts(pool, 2100)).toBe(BURST_CAP)
    expect([pool.at, pool.vel, pool.size, pool.born]).toEqual(arrays)
    expect(pool.at.length).toBe(BURST_CAP * 3)
    // The newest pieces are the ones kept.
    expect(Math.max(...pool.born)).toBe(2099)
    expect(Math.min(...pool.born)).toBeGreaterThan(2000)
  })

  it('bad numbers draw nothing (no NaN reaches the screen)', () => {
    const pool = makeBurstPool(24)
    burstBlock(pool, [NaN, 0, 0], [1, 1, 1], 0)
    expect(liveBursts(pool, 0)).toBe(0)
    burstBlock(pool, [0, 0, 0], [NaN, Infinity, -1], 0)
    for (const v of pool.rgb) { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(1) }
  })

  it('one instanced mesh of at most BURST_CAP, hidden with none alive, and unmount frees its geometry and material', () => {
    const pool = makeBurstPool()
    const b = buildBurstMesh(pool)
    expect(b.mesh.instanceMatrix.count).toBe(BURST_CAP)
    expect(b.update(0)).toBe(false)
    expect(b.mesh.visible).toBe(false)
    for (let k = 0; k < 40; k++) burstBlock(pool, [k, 0, 0], [0.5, 0.5, 0.5], 100)
    expect(b.update(200)).toBe(true)
    expect(b.mesh.count).toBe(BURST_CAP)
    expect(b.mesh.instanceMatrix.count).toBe(BURST_CAP)
    const geo = vi.spyOn(b.mesh.geometry, 'dispose'), mat = vi.spyOn(b.mesh.material as { dispose(): void }, 'dispose'), mesh = vi.spyOn(b.mesh, 'dispose')
    b.dispose()
    expect(geo).toHaveBeenCalled(); expect(mat).toHaveBeenCalled(); expect(mesh).toHaveBeenCalled()
  })
})
