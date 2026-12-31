/** Reactions (DECK-0011 §6.1): look only, on top of the agreed path, for the people who watch. */
import { describe, expect, it } from 'vitest'
import {
  CURIOUS, FEED_NEAR, FOLLOW_BLOCKS, FOLLOWERS_MAX, HERD_MAX, HERD_NEAR, IGNORES, LEAVE_S, Reactions, SHY, temperamentOf,
  type ReactFrame, type ReactInput, type ReactSprite,
} from '../reactions'

const dna = (b18: number, more: Partial<Record<number, number>> = {}): Uint8Array => {
  const d = new Uint8Array(32).fill(128)
  d[18] = b18
  for (const [k, v] of Object.entries(more)) d[Number(k)] = v!
  return d
}
const SHY_B = 10, CURIOUS_B = 128, IGNORES_B = 250

function frameOf(sprites: ReactSprite[], at: Array<[number, number, number]>, block = 100, rho = 1): ReactFrame<ReactSprite> {
  return { count: sprites.length, sprites, centre: at.flat(), rho: sprites.map(() => rho), block }
}
const still = (x: number, y: number, z: number): ReactInput['me'] => ({ x, y, z, vx: 0, vy: 0, vz: 0 })
const input = (me: ReactInput['me'], more: Partial<ReactInput> = {}): ReactInput => ({ t: 0, dt: 1 / 30, me, others: [], burn: 0, landed: [], ...more })
const run = <S extends ReactSprite>(r: Reactions<S>, f: ReactFrame<S>, inp: (k: number) => ReactInput, frames: number): ReturnType<Reactions<S>['step']> => {
  let out = r.step(f, inp(0))
  for (let k = 1; k < frames; k++) out = r.step(f, inp(k))
  return out
}
const len = (o: ArrayLike<number>, i = 0): number => Math.hypot(o[i * 3], o[i * 3 + 1], o[i * 3 + 2])

describe('temperament', () => {
  it('genome byte 18 in thirds: shy, curious, ignoring', () => {
    expect(temperamentOf(dna(0))).toBe(SHY)
    expect(temperamentOf(dna(85))).toBe(SHY)
    expect(temperamentOf(dna(86))).toBe(CURIOUS)
    expect(temperamentOf(dna(170))).toBe(CURIOUS)
    expect(temperamentOf(dna(171))).toBe(IGNORES)
    expect(temperamentOf(dna(255))).toBe(IGNORES)
    expect(temperamentOf(undefined)).toBe(IGNORES)
    // A third each, over every byte.
    const n = [0, 0, 0]
    for (let b = 0; b < 256; b++) n[temperamentOf(dna(b))]++
    expect(n.every((c) => Math.abs(c - 256 / 3) < 1)).toBe(true)
  })
})

describe('herding', () => {
  it('a shy one drifts away from you, a curious one toward you, one that ignores you stays; mood follows', () => {
    const r = new Reactions<ReactSprite>()
    const s = [{ id: 'shy', cls: 3, digest: dna(SHY_B) }, { id: 'cur', cls: 3, digest: dna(CURIOUS_B) }, { id: 'ign', cls: 3, digest: dna(IGNORES_B) }]
    const f = frameOf(s, [[20, 0, 0], [0, 20, 0], [0, 0, 20]])
    const out = run(r, f, () => input(still(0, 0, 0)), 60)
    expect(out.offset[0]).toBeGreaterThan(0.5) // away along +x
    expect(out.offset[4]).toBeLessThan(-0.5) // toward along -y
    expect(len(out.offset, 2)).toBe(0)
    expect(out.mood[0]).toBeLessThan(-0.2)
    expect(out.mood[1]).toBeGreaterThan(0.2)
    expect(out.mood[2]).toBe(0)
  })

  it('a curious one stops short of you: its drawn body stays outside the ring of your place on screen', () => {
    const r = new Reactions<ReactSprite>()
    const f = frameOf([{ id: 'cur', cls: 3, digest: dna(CURIOUS_B), extent: 2 }], [[30, 0, 0]], 100, 1.5)
    const out = run(r, f, () => input(still(0, 0, 0), { clear: 12 }), 30 * 60)
    // It came nearer, and no nearer than the ring plus its body's reach.
    const at = 30 + out.offset[0]
    expect(at).toBeLessThan(25)
    expect(at).toBeGreaterThanOrEqual(12 + 2 * 1.5 - 0.2)
  })

  it('never more than 3 chunks from its agreed centre, and back toward it over minutes once nobody is near', () => {
    const r = new Reactions<ReactSprite>()
    const s = [{ id: 'shy', cls: 3, digest: dna(SHY_B) }]
    const f = frameOf(s, [[5, 0, 0]])
    // You follow it as it goes: it is pushed as far as it may go.
    let out = r.step(f, input(still(0, 0, 0)))
    for (let k = 0; k < 30 * 120; k++) out = r.step(f, input(still(out.offset[0] + 5 - 4, 0, 0)))
    expect(len(out.offset)).toBeCloseTo(HERD_MAX, 3)
    // Nobody near: after five minutes most of it is gone, never in one jump.
    let prev = len(out.offset)
    for (let k = 0; k < 30 * 300; k++) { out = r.step(f, input(null, { dt: 1 / 30 })); const now = len(out.offset); expect(now).toBeLessThanOrEqual(prev + 1e-9); prev = now }
    expect(prev).toBeLessThan(HERD_MAX * 0.1)
  })

  it('a player past HERD_NEAR moves nothing; other players move it as you do', () => {
    const r = new Reactions<ReactSprite>()
    const f = frameOf([{ id: 'shy', cls: 3, digest: dna(SHY_B) }], [[0, 0, 0]])
    expect(len(run(r, f, () => input(still(HERD_NEAR + 1, 0, 0)), 30).offset)).toBe(0)
    const r2 = new Reactions<ReactSprite>()
    const out = run(r2, f, () => input(null, { others: [{ x: 5, y: 0, z: 0 }] }), 30)
    expect(out.offset[0]).toBeLessThan(0)
  })

  it('a wall dweller stays on its wall\'s plane; the landfall swarm never reacts', () => {
    const r = new Reactions<ReactSprite>()
    const s = [{ id: 'wall', cls: 6, digest: dna(SHY_B), wallAxis: 0 }, { id: 'swarm', cls: 7, digest: dna(SHY_B), swarm: true }]
    const out = run(r, frameOf(s, [[3, 3, 3], [3, 3, 3]]), () => input(still(0, 0, 0)), 60)
    expect(out.offset[0]).toBe(0)
    expect(Math.hypot(out.offset[1], out.offset[2])).toBeGreaterThan(0.5)
    expect(len(out.offset, 1)).toBe(0)
    expect(out.mood[1]).toBe(0)
  })
})

describe('feeding and following', () => {
  const hop = (x: number): ReactInput['landed'] => [{ x, y: 0, z: 0 }]

  it('3 of 6 consecutive blocks of your hops within 32 gibsons feed it; it follows you, then lets go 12 blocks after the last', () => {
    const r = new Reactions<ReactSprite>()
    const s = [{ id: 'a', cls: 3, digest: dna(IGNORES_B) }]
    r.step(frameOf(s, [[0, 0, 0]], 100), input(still(0, 0, 0), { landed: hop(10) }))
    r.step(frameOf(s, [[0, 0, 0]], 100), input(still(0, 0, 0), { landed: hop(10) })) // the same block counts once
    r.step(frameOf(s, [[0, 0, 0]], 103), input(still(0, 0, 0), { landed: hop(FEED_NEAR + 1) })) // too far
    expect(r.followers()).toEqual([])
    r.step(frameOf(s, [[0, 0, 0]], 103), input(still(0, 0, 0), { landed: hop(5) }))
    expect(r.followers()).toEqual([])
    r.step(frameOf(s, [[0, 0, 0]], 105), input(still(0, 0, 0), { landed: hop(5) }))
    expect(r.followers()).toEqual(['a'])
    // It is drawn trailing you as you go; its card and sightings read the agreed centre, which never moved.
    let out = r.step(frameOf(s, [[0, 0, 0]], 106), input(still(40, 0, 0)))
    for (let k = 0; k < 120; k++) out = r.step(frameOf(s, [[0, 0, 0]], 106), input(still(40, 0, 0)))
    expect(Math.abs(out.offset[0] - 40)).toBeLessThan(10)
    expect(out.mood[0]).toBeGreaterThan(0.5)
    r.step(frameOf(s, [[0, 0, 0]], 105 + FOLLOW_BLOCKS), input(still(40, 0, 0)))
    expect(r.followers()).toEqual(['a'])
    r.step(frameOf(s, [[0, 0, 0]], 106 + FOLLOW_BLOCKS), input(still(40, 0, 0)))
    expect(r.followers()).toEqual([])
  })

  it('one let go far from home eases back: never a jump, whether its time runs out, a fourth takes its place, or you go unknown', () => {
    // Fed, then it follows you 500 gibsons out at 20 a second.
    const fedFar = (): { r: Reactions<ReactSprite>; s: ReactSprite[]; last: number } => {
      const r = new Reactions<ReactSprite>()
      const s = [{ id: 'a', cls: 3, digest: dna(IGNORES_B) }]
      for (const b of [100, 101, 102]) r.step(frameOf(s, [[0, 0, 0]], b), input(still(0, 0, 0), { landed: hop(1) }))
      let x = 0, out = r.step(frameOf(s, [[0, 0, 0]], 103), input(still(0, 0, 0)))
      for (let k = 0; k < 30 * 25; k++) { x += 20 / 30; out = r.step(frameOf(s, [[0, 0, 0]], 103), input({ x, y: 0, z: 0, vx: 20, vy: 0, vz: 0 }, { t: k / 30 })) }
      expect(out.offset[0]).toBeGreaterThan(400)
      return { r, s, last: out.offset[0] }
    }
    const bounded = (r: Reactions<ReactSprite>, s: ReactSprite[], last: number, block: number, me: ReactInput['me']): void => {
      let prev = last
      for (let k = 0; k < 30 * 60; k++) {
        const out = r.step(frameOf(s, [[0, 0, 0]], block), input(me, { t: 30 + k / 30 }))
        const now = len(out.offset)
        // At most a few gibsons a frame, and in toward home.
        expect(prev - now).toBeLessThan(prev / 30 + 0.5)
        expect(now).toBeLessThanOrEqual(prev + 1e-9)
        prev = now
      }
      expect(prev).toBeLessThanOrEqual(HERD_MAX + 1e-6)
    }
    // Its time runs out.
    let f = fedFar()
    bounded(f.r, f.s, f.last, 103 + FOLLOW_BLOCKS + 1, still(500, 0, 0))
    expect(f.r.followers()).toEqual([])
    // Where you are is not known for a while (your avatar not drawn): it stays exactly where it was, and when you are
    // known again it goes on following you from there, never a jump.
    f = fedFar()
    let held = f.r.step(frameOf(f.s, [[0, 0, 0]], 103), input(null, { t: 30 }))
    expect(held.offset[0]).toBeCloseTo(f.last, 9)
    for (let k = 1; k < 180; k++) held = f.r.step(frameOf(f.s, [[0, 0, 0]], 103), input(null, { t: 30 + k / 60, dt: 1 / 60 }))
    expect(held.offset[0]).toBeCloseTo(f.last, 9)
    let prevAt = held.offset[0]
    for (let k = 0; k < 120; k++) {
      const back = f.r.step(frameOf(f.s, [[0, 0, 0]], 103), input(still(f.last + 0.5, 0, 0), { t: 33 + k / 60, dt: 1 / 60 }))
      expect(Math.abs(back.offset[0] - prevAt)).toBeLessThan(5)
      prevAt = back.offset[0]
    }
    // Still unknown once its time runs out: let go, it eases back.
    f = fedFar()
    f.r.step(frameOf(f.s, [[0, 0, 0]], 103), input(null, { t: 30 }))
    bounded(f.r, f.s, f.last, 103 + FOLLOW_BLOCKS + 1, null)
    // A fourth takes its place.
    f = fedFar()
    const more = ['b', 'c', 'd'].map((id) => ({ id, cls: 3, digest: dna(IGNORES_B) }))
    // Each fed far from it, while it is listed and you stay where it follows you.
    let out = f.r.step(frameOf(f.s, [[0, 0, 0]], 103), input(still(500, 0, 0)))
    for (const [j, o] of more.entries()) {
      for (const b of [104, 105, 106]) out = f.r.step(frameOf([...f.s, o], [[0, 0, 0], [1000, 0, 0]], b + j * 3), input(still(500, 0, 0), { landed: hop(1001) }))
    }
    expect(f.r.followers()).not.toContain('a')
    bounded(f.r, f.s, len(out.offset), 113, still(500, 0, 0))
  })

  it('a follower the engine does not list is held while where you are is not known, and once let go goes out where it is', () => {
    const r = new Reactions<ReactSprite>()
    const s = [{ id: 'a', cls: 3, digest: dna(IGNORES_B) }]
    for (const b of [100, 101, 102]) r.step(frameOf(s, [[0, 0, 0]], b), input(still(0, 0, 0), { landed: hop(1) }))
    const none = (block: number): ReactFrame<ReactSprite> => ({ count: 0, sprites: [], centre: [], rho: [], block })
    let out = r.step(none(102), input(still(30, 0, 0)))
    for (let k = 0; k < 10; k++) out = r.step(none(102), input(null))
    expect(out.strays.map((x) => [x.sprite.id, x.show])).toEqual([['a', 1]])
    // Its time runs out: drawn going out where it is for LEAVE_S, then gone.
    out = r.step(none(102 + FOLLOW_BLOCKS + 1), input(still(30, 0, 0), { t: 100 }))
    expect(out.strays.map((x) => [x.sprite.id, x.show])).toEqual([['a', 0]])
    const at = out.strays[0].x
    out = r.step(none(102 + FOLLOW_BLOCKS + 1), input(still(30, 0, 0), { t: 100 + LEAVE_S / 2 }))
    expect(out.strays[0].x).toBe(at)
    out = r.step(none(102 + FOLLOW_BLOCKS + 1), input(still(30, 0, 0), { t: 100 + LEAVE_S + 0.1 }))
    expect(out.strays).toEqual([])
  })

  it('a follower keeps off your own place\'s ring: outside it, and off the line from the camera to you', () => {
    const r = new Reactions<ReactSprite>()
    const s = [{ id: 'a', cls: 3, digest: dna(IGNORES_B), extent: 1.5 }]
    for (const b of [100, 101, 102]) r.step(frameOf(s, [[0, 0, 0]], b), input(still(0, 0, 0), { landed: hop(1), clear: 3 }))
    // You fly straight away from the camera (+z): behind you is toward it.
    let out = r.step(frameOf(s, [[0, 0, 0]], 102), input({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 5 }, { clear: 3 }))
    for (let k = 0; k < 300; k++) out = r.step(frameOf(s, [[0, 0, 0]], 102), input({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 5 }, { clear: 3 }))
    // Sideways of the camera line by the ring and its own reach.
    expect(Math.hypot(out.offset[0], out.offset[1])).toBeGreaterThanOrEqual(3 + 1.5 - 0.1)
    expect(out.offset[2]).toBeLessThan(0)
  })

  it('never on the ring from where the camera is: scattered by the afterburner, flown sideways on screen, or curious', () => {
    // The camera 10 behind you along -z: the ring, 3 round you, is a cone from it through you.
    const eye = { x: 0, y: 0, z: -10 }
    const offCone = (x: number, y: number, z: number, reach: number): void => {
      const depth = (z - eye.z) / 10
      expect(Math.hypot(x, y)).toBeGreaterThanOrEqual(3 * depth + reach - 0.05)
    }
    const s = [{ id: 'a', cls: 3, digest: dna(IGNORES_B, { 21: 128, 22: 128, 23: 255 }), extent: 1 }]
    const r = new Reactions<ReactSprite>()
    for (const b of [100, 101, 102]) r.step(frameOf(s, [[0, 0, 0]], b), input(still(0, 0, 0), { landed: hop(1), clear: 3, eye }))
    // Its scatter is straight away from the camera; flown sideways on screen (+x), behind you is beside you.
    let out = r.step(frameOf(s, [[0, 0, 0]], 102), input({ x: 0, y: 0, z: 0, vx: 5, vy: 0, vz: 0 }, { clear: 3, eye }))
    for (let k = 0; k < 300; k++) out = r.step(frameOf(s, [[0, 0, 0]], 102), input({ x: 0, y: 0, z: 0, vx: 5, vy: 0, vz: 0 }, { clear: 3, eye, t: 90 + k / 60, dt: 1 / 60 }))
    const base = [...out.offset]
    for (let k = 0; k < 300; k++) {
      out = r.step(frameOf(s, [[0, 0, 0]], 102), input({ x: 0, y: 0, z: 0, vx: 5, vy: 0, vz: 0 }, { clear: 3, eye, burn: 1, t: 100 + k / 60, dt: 1 / 60 }))
      // Every frame on the way, not only where it ends.
      offCone(out.offset[0], out.offset[1], out.offset[2], 1)
    }
    offCone(out.offset[0], out.offset[1], out.offset[2], 1)
    // The scatter reads on screen: square to the camera line (its own direction is straight away from the camera).
    const by = [out.offset[0] - base[0], out.offset[1] - base[1], out.offset[2] - base[2]]
    expect(Math.abs(by[2])).toBeLessThan(0.5)
    expect(Math.hypot(by[0], by[1])).toBeGreaterThan(4 * 3)
    // A curious one coming at you from straight behind you stops off the cone.
    const c = new Reactions<ReactSprite>()
    const jelly = [{ id: 'j', cls: 3, digest: dna(CURIOUS_B), extent: 1 }]
    for (let k = 0; k < 600; k++) out = c.step(frameOf(jelly, [[0, 0, 30]], 100), input(still(0, 0, 0), { clear: 3, eye, t: k / 30, dt: 1 / 30 }))
    offCone(out.offset[0], out.offset[1], 30 + out.offset[2], 1)
    expect(out.offset[2]).toBeLessThan(-5)
  })

  it('blocks more than 6 apart do not add up', () => {
    const r = new Reactions<ReactSprite>()
    const s = [{ id: 'a', cls: 3, digest: dna(IGNORES_B) }]
    for (const b of [100, 104, 108, 112]) r.step(frameOf(s, [[0, 0, 0]], b), input(still(0, 0, 0), { landed: hop(1) }))
    expect(r.followers()).toEqual([])
  })

  it('at most three follow you; a fourth takes the place of the one longest with you', () => {
    const r = new Reactions<ReactSprite>()
    const s = ['a', 'b', 'c', 'd'].map((id) => ({ id, cls: 3, digest: dna(IGNORES_B) }))
    const at: Array<[number, number, number]> = [[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]]
    for (let k = 0; k < 4; k++) {
      // Each is fed in turn: only its own centre is near the hops.
      const placed = at.map((p, j) => (j === k ? p : [1000, 0, 0] as [number, number, number]))
      for (const b of [100, 101, 102]) r.step(frameOf(s, placed, b + k * 3), input(still(0, 0, 0), { landed: hop(1) }))
    }
    expect(r.followers().length).toBe(FOLLOWERS_MAX)
    expect(r.followers()).toEqual(['b', 'c', 'd'])
  })

  it('a follower the engine no longer lists still follows you, drawn where it is', () => {
    const r = new Reactions<ReactSprite>()
    const s = [{ id: 'a', cls: 3, digest: dna(IGNORES_B) }]
    for (const b of [100, 101, 102]) r.step(frameOf(s, [[0, 0, 0]], b), input(still(0, 0, 0), { landed: hop(1) }))
    const out = r.step({ count: 0, sprites: [], centre: [], rho: [], block: 102 }, input(still(30, 0, 0)))
    expect(out.strays.map((x) => x.sprite.id)).toEqual(['a'])
    // The view's corner moved: so does what is held, the other way.
    r.rebase(10, 0, 0)
    const out2 = r.step({ count: 0, sprites: [], centre: [], rho: [], block: 102 }, input(still(20, 0, 0)))
    expect(out2.strays[0].x).toBeLessThan(30)
  })

  it('the afterburner scatters followers outward; off, they drift back after their own delay', () => {
    const r = new Reactions<ReactSprite>()
    const s = [{ id: 'a', cls: 3, digest: dna(IGNORES_B, { 21: 255, 22: 128, 23: 128 }) }]
    for (const b of [100, 101, 102]) r.step(frameOf(s, [[0, 0, 0]], b), input(still(0, 0, 0), { landed: hop(1) }))
    let calm = r.step(frameOf(s, [[0, 0, 0]], 102), input(still(0, 0, 0)))
    for (let k = 0; k < 90; k++) calm = r.step(frameOf(s, [[0, 0, 0]], 102), input(still(0, 0, 0), { t: k / 30 }))
    const restX = calm.offset[0]
    let burn = calm
    for (let k = 0; k < 60; k++) burn = r.step(frameOf(s, [[0, 0, 0]], 102), input(still(0, 0, 0), { t: 3 + k / 30, burn: 1 }))
    expect(burn.offset[0]).toBeGreaterThan(restX + 4)
    let back = burn
    for (let k = 0; k < 30 * 8; k++) back = r.step(frameOf(s, [[0, 0, 0]], 102), input(still(0, 0, 0), { t: 5 + k / 30 }))
    expect(Math.abs(back.offset[0] - restX)).toBeLessThan(1)
  })
})

describe('formation', () => {
  it('a curious traveller flown alongside near its heading falls in; a hard turn lets it go', () => {
    const r = new Reactions<ReactSprite>()
    const s = [{ id: 't', cls: 12, digest: dna(CURIOUS_B) }]
    // It rides its current along +x at 5 gibsons a second; you fly beside it the same way.
    let x = 0
    for (let k = 0; k < 10; k++) { x += 5 / 30; r.step(frameOf(s, [[x, 0, 0]]), input({ x, y: 0, z: 6, vx: 5, vy: 0, vz: 0 }, { t: k / 30 })) }
    expect(r.followers()).toEqual(['t'])
    // A hard turn: your way swings to +z in a frame.
    r.step(frameOf(s, [[x + 5 / 30, 0, 0]]), input({ x, y: 0, z: 6, vx: 0, vy: 0, vz: 5 }, { t: 1 }))
    expect(r.followers()).toEqual([])
  })

  it('a shy one peels away; one flown against its heading, or by a player standing still, does nothing', () => {
    const r = new Reactions<ReactSprite>()
    const s = [{ id: 't', cls: 12, digest: dna(SHY_B) }]
    let x = 0, out = r.step(frameOf(s, [[0, 0, 0]]), input({ x: 0, y: 0, z: 6, vx: 5, vy: 0, vz: 0 }))
    for (let k = 0; k < 30; k++) { x += 5 / 30; out = r.step(frameOf(s, [[x, 0, 0]]), input({ x, y: 0, z: 6, vx: 5, vy: 0, vz: 0 }, { t: k / 30 })) }
    expect(r.followers()).toEqual([])
    expect(out.offset[2]).toBeLessThan(-0.5) // away from you, on -z
    for (const me of [{ x: 0, y: 0, z: 6, vx: -5, vy: 0, vz: 0 }, { x: 0, y: 0, z: 6, vx: 0, vy: 0, vz: 0 }]) {
      const r2 = new Reactions<ReactSprite>()
      const c = [{ id: 'c', cls: 12, digest: dna(CURIOUS_B) }]
      let cx = 0
      for (let k = 0; k < 10; k++) { cx += 5 / 30; r2.step(frameOf(c, [[cx, 0, 0]]), input({ ...me, x: cx }, { t: k / 30 })) }
      expect(r2.followers()).toEqual([])
    }
  })
})
