/**
 * audioWorld.test.ts: hearing hidden audio where it is hidden (DECK-0007
 * §4, §5). The camera's scene offset turns back into gibsons on the right
 * cyberspace axes at every view and zoom, so the fade is the same in
 * gibsons whatever the scale; loops sound while heard and let go after a
 * while silent; one-shots fire on entry, once or every time; walk-only
 * items are silent outside WALK, trigger included; nothing without
 * autoplay sounds; TV's music steps down while any of it is heard.
 */

import { describe, expect, it } from 'vitest'
import { itemCentre, type Position, type ViewAxes } from '../space'
import { audioInnerTemplate, audioItemOf, fadeCap, fadeEndCap, sourceLocal, type AudioItem } from '../audioItem'
import { DUCKED, QUIET_MS, freshMemory, hearSource, listenerLocal, planWorld, shouldDuck, sourceSpheres, type WorldSource } from '../audioWorld'

const FRONT: ViewAxes = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: 1 } }
const TURNED: ViewAxes = { right: { axis: 'z', dir: -1 }, up: { axis: 'x', dir: 1 }, out: { axis: 'y', dir: -1 } }

const H = 6
const at: Position = { x: (1n << 70n) + 64n * 9n + 20n, y: (1n << 71n) + 64n * 3n + 32n, z: (1n << 69n) + 64n * 5n + 40n }
const base = { x: (at.x >> 6n) << 6n, y: (at.y >> 6n) << 6n, z: (at.z >> 6n) << 6n }

/** Where a cyberspace point (gibsons, with a fraction) is drawn: itemCentre is the gibson's centre, so a point is that less half a gibson. */
function sceneOf(p: Position, origin: Position, scaleExp: number, axes: ViewAxes): [number, number, number] {
  return itemCentre(p, origin, scaleExp, axes)
}

describe('the camera is the ears, in the source region\'s gibsons', () => {
  for (const [name, axes] of [['front', FRONT], ['turned and flipped', TURNED]] as const) {
    for (const scaleExp of [0, 3, 6, 9]) {
      it(`a listener a few gibsons off reads as exactly that, ${name} view at 2^${scaleExp}`, () => {
        const origin = { x: (at.x >> BigInt(scaleExp)) << BigInt(scaleExp), y: (at.y >> BigInt(scaleExp)) << BigInt(scaleExp), z: (at.z >> BigInt(scaleExp)) << BigInt(scaleExp) }
        const ear: Position = { x: at.x + 7n, y: at.y - 3n, z: at.z + 11n }
        const local = listenerLocal(sceneOf(ear, origin, scaleExp, axes), sceneOf(at, origin, scaleExp, axes), sourceLocal(at, H), axes, scaleExp)
        // Both are drawn at their gibson's centre, so the ear reads as its own
        // gibson's centre, to the scene's own precision (lib/space cellDelta
        // keeps 1e-4 of a cell, so 2^scaleExp / 10^4 gibsons, for each of the two).
        const want = [Number(ear.x - base.x) + 0.5, Number(ear.y - base.y) + 0.5, Number(ear.z - base.z) + 0.5]
        local.forEach((v, i) => expect(Math.abs(v - want[i])).toBeLessThanOrEqual(2 * 2 ** scaleExp * 1e-4 + 1e-9))
      })
    }
  }
})

const loop: AudioItem = {
  title: 'water', about: '', url: 'https://b.test/' + 'ab'.repeat(32), mime: 'audio/mpeg', hash: 'ab'.repeat(32), originalHash: '', size: 1,
  keyHex: 'ef'.repeat(32), nonceHex: '01'.repeat(12), autoplay: true, loop: true, retrigger: 'once', walkOnly: false, fade: 4,
}
const shot: AudioItem = { ...loop, loop: false }

describe('how one source is heard', () => {
  const src = sourceLocal(at, H)
  it('full in the inner sphere, fading to the outer one (the inner plus one step without fade-end), silent beyond', () => {
    expect(hearSource(loop, at, H, src, false)).toEqual({ gain: 1, inSphere: true })
    // Placed on an exact gibson: one step is a gibson, so the outer sphere is 5.
    expect(sourceSpheres(loop, at, H)).toEqual({ inner: 4, outer: 5 })
    const off = hearSource(loop, at, H, [src[0] + 4.5, src[1], src[2]], false)
    expect(off.inSphere).toBe(false)
    expect(off.gain).toBeGreaterThan(0)
    expect(off.gain).toBeLessThan(1)
    expect(hearSource(loop, at, H, [src[0] + 5, src[1], src[2]], false).gain).toBe(0)
    expect(hearSource(loop, at, H, [src[0] + 8, src[1], src[2]], false).gain).toBe(0)
  })
  it('the outer sphere reaches past the region\u2019s walls (owner, 2026-11-29)', () => {
    const wide = { ...loop, fadeEnd: 40 }
    // 20.5 gibsons from the low x wall: a gibson past it is heard.
    expect(hearSource(wide, at, H, [-1, src[1], src[2]], false).gain).toBeGreaterThan(0)
    expect(hearSource(wide, at, H, [src[0] - 40, src[1], src[2]], false).gain).toBe(0)
  })
  it('both spheres stop at their caps, the same anywhere in the region (owner, 2026-12-03)', () => {
    // Height 6: FADE START at most 55, FADE END at most 60.
    expect([fadeCap(H), fadeEndCap(H)]).toEqual([55, 60])
    const wide = { ...loop, fade: 1000, fadeEnd: 1000 }
    expect(sourceSpheres(wide, at, H)).toEqual({ inner: 55, outer: 60 })
    // 20.5 from the low x wall: full volume 34 past it, faintly heard 39 past it, silent at 60 from the source.
    expect(hearSource(wide, at, H, [src[0] - 54, src[1], src[2]], false)).toEqual({ gain: 1, inSphere: true })
    expect(hearSource(wide, at, H, [src[0] - 59, src[1], src[2]], false).gain).toBeGreaterThan(0)
    expect(hearSource(wide, at, H, [src[0] - 60, src[1], src[2]], false).gain).toBe(0)
  })
  it('from the centre, the largest spheres reach every corner of the region: the whole region hears it', () => {
    const centre: Position = { x: base.x + 32n, y: base.y + 32n, z: base.z + 32n }
    const c = sourceLocal(centre, H)
    const wide = { ...loop, fade: 1e9, fadeEnd: 1e9 }
    for (const corner of [[0, 0, 0], [64, 0, 0], [0, 64, 64], [64, 64, 64]] as const) {
      const g = hearSource(wide, centre, H, corner, false).gain
      expect(g).toBeGreaterThan(0)
    }
    // The near corner (31.5 * sqrt(3), 54.6 away) is inside FADE START: full volume.
    expect(hearSource(wide, centre, H, [64, 64, 64], false).gain).toBe(1)
    expect(c).toEqual([32.5, 32.5, 32.5])
  })
  it('someone else\u2019s published item with a fade-end past the cap (old or foreign) is clamped, so it cannot blanket the map', () => {
    const t = audioInnerTemplate({ ...loop }, at, 0, 1)
    // As another client might have written it: a fade-end of a hundred million gibsons.
    const ev = { ...t, tags: [...t.tags.filter((x) => x[0] !== 'fade-end'), ['fade-end', '100000000']] }
    const foreign = audioItemOf(ev)!
    expect(foreign.fadeEnd).toBe(100_000_000)
    expect(sourceSpheres(foreign, at, H).outer).toBe(60)
    // A foreign FADE START past its cap is held too.
    const bigStart = audioItemOf({ ...t, tags: [...t.tags.filter((x) => x[0] !== 'fade'), ['fade', '100000000']] })!
    expect(sourceSpheres(bigStart, at, H).inner).toBe(55)
    // A million gibsons away, or one region over: nothing, and nothing starts, so its file is never fetched.
    for (const far of [[src[0] + 1e6, src[1], src[2]], [src[0], src[1] + 64, src[2]]] as const) {
      const heard = hearSource(foreign, at, H, far, false)
      expect(heard.gain).toBe(0)
      expect(planWorld([{ key: 'f', lineage: 'Lf', audio: foreign, heard }], new Set(), () => false, 0, freshMemory()).start).toEqual([])
    }
    // Inside the cap it plays as usual.
    expect(hearSource(foreign, at, H, [src[0] + 20, src[1], src[2]], false).gain).toBeGreaterThan(0)
  })
  it('walk only: nothing at all outside first person, in the sphere or not', () => {
    const walkOnly = { ...loop, walkOnly: true }
    expect(hearSource(walkOnly, at, H, src, false)).toEqual({ gain: 0, inSphere: false })
    expect(hearSource(walkOnly, at, H, src, true)).toEqual({ gain: 1, inSphere: true })
  })
})

const source = (key: string, audio: Pick<AudioItem, 'autoplay' | 'loop' | 'retrigger' | 'walkOnly'>, gain: number, inSphere = gain === 1): WorldSource => ({ key, lineage: `L${key}`, audio, heard: { gain, inSphere } })

describe('one tick of the world', () => {
  it('a loop starts when heard, follows how loud it is, and lets go only after a while silent', () => {
    const m = freshMemory()
    const never = () => false
    expect(planWorld([source('a', loop, 0)], new Set(), never, 0, m).start).toEqual([])
    const p1 = planWorld([source('a', loop, 0.4)], new Set(), never, 100, m)
    expect(p1.start).toEqual([{ key: 'a', oneShot: false, lineage: 'La' }])
    expect(p1.gains.get('a')).toBe(0.4)
    const playing = new Set(['a'])
    expect(planWorld([source('a', loop, 0)], playing, never, 200, m).stop).toEqual([])
    expect(planWorld([source('a', loop, 0)], playing, never, 200 + QUIET_MS - 1, m).stop).toEqual([])
    // Heard again before it let go: the silence starts over.
    expect(planWorld([source('a', loop, 0.2)], playing, never, 200 + QUIET_MS, m).gains.get('a')).toBe(0.2)
    planWorld([source('a', loop, 0)], playing, never, 3000, m)
    expect(planWorld([source('a', loop, 0)], playing, never, 3000 + QUIET_MS, m).stop).toEqual(['a'])
  })

  it('a one-shot fires on entering its sphere, and once mode does not fire again', () => {
    const m = freshMemory()
    const fired = new Set<string>()
    const rec = (l: string) => fired.has(l)
    expect(planWorld([source('s', shot, 0.5, false)], new Set(), rec, 0, m).start).toEqual([])
    expect(planWorld([source('s', shot, 1, true)], new Set(), rec, 100, m).start).toEqual([{ key: 's', oneShot: true, lineage: 'Ls' }])
    fired.add('Ls') // marked as it sounds
    // Playing: its loudness follows you, out to silence, and it plays on.
    const playing = new Set(['s'])
    const out = planWorld([source('s', shot, 0, false)], playing, rec, 200, m)
    expect(out.stop).toEqual([])
    expect(out.gains.get('s')).toBe(0)
    // Ended, then back in: once mode stays quiet.
    planWorld([source('s', shot, 0.3, false)], new Set(), rec, 300, m)
    expect(planWorld([source('s', shot, 1, true)], new Set(), rec, 400, m).start).toEqual([])
    // RESET TRIGGER: out and in again plays it once more.
    fired.delete('Ls')
    planWorld([source('s', shot, 0.3, false)], new Set(), rec, 500, m)
    expect(planWorld([source('s', shot, 1, true)], new Set(), rec, 600, m).start).toHaveLength(1)
  })

  it('a one-shot that has not sounded yet (waiting for a tap) stops when the listener leaves its sphere, so its trigger is not spent unheard', () => {
    const m = freshMemory()
    expect(planWorld([source('s', shot, 1, true)], new Set(), () => false, 0, m).start).toHaveLength(1)
    const waiting = new Set(['s'])
    expect(planWorld([source('s', shot, 1, true)], waiting, () => false, 100, m, waiting).stop).toEqual([])
    expect(planWorld([source('s', shot, 0.4, false)], waiting, () => false, 200, m, waiting).stop).toEqual(['s'])
    // Once it sounds, it plays on wherever you go.
    expect(planWorld([source('s', shot, 0, false)], new Set(['s']), () => false, 300, m, new Set()).stop).toEqual([])
  })

  it('automatic mode fires on every entry; an entry while it still plays does not start it over', () => {
    const m = freshMemory()
    const auto = { ...shot, retrigger: 'auto' as const }
    const never = () => false
    expect(planWorld([source('s', auto, 1, true)], new Set(), never, 0, m).start).toHaveLength(1)
    planWorld([source('s', auto, 0.2, false)], new Set(['s']), never, 100, m)
    expect(planWorld([source('s', auto, 1, true)], new Set(['s']), never, 200, m).start).toEqual([])
    planWorld([source('s', auto, 0.2, false)], new Set(), never, 300, m)
    expect(planWorld([source('s', auto, 1, true)], new Set(), never, 400, m).start).toHaveLength(1)
  })

  it('no trigger fires outside WALK for a walk-only one-shot (its sphere is not entered there)', () => {
    const m = freshMemory()
    const walkOnly = { ...shot, walkOnly: true }
    const heardOut = hearSource(walkOnly, at, H, sourceLocal(at, H), false)
    expect(planWorld([{ key: 'w', lineage: 'Lw', audio: walkOnly, heard: heardOut }], new Set(), () => false, 0, m).start).toEqual([])
    const heardIn = hearSource(walkOnly, at, H, sourceLocal(at, H), true)
    expect(planWorld([{ key: 'w', lineage: 'Lw', audio: walkOnly, heard: heardIn }], new Set(), () => false, 100, m).start).toHaveLength(1)
  })

  it('nothing without autoplay sounds here, loop or not; and what leaves the world stops', () => {
    const m = freshMemory()
    expect(planWorld([source('a', { ...loop, autoplay: false }, 1), source('b', { ...shot, autoplay: false }, 1)], new Set(), () => false, 0, m).start).toEqual([])
    expect(planWorld([], new Set(['gone']), () => false, 0, m).stop).toEqual(['gone'])
  })
})

describe('a file is fetched only inside its outer sphere', () => {
  it('a source the ears are beyond, however near, is never started, so its file is never asked for', () => {
    const src = sourceLocal(at, H)
    // Just past the outer sphere (4 plus one gibson).
    const outside = hearSource(loop, at, H, [src[0] + 5.01, src[1], src[2]], false)
    expect(outside.gain).toBe(0)
    expect(planWorld([{ key: 'o', lineage: 'Lo', audio: loop, heard: outside }], new Set(), () => false, 0, freshMemory()).start).toEqual([])
    const shotOutside = hearSource(shot, at, H, [src[0] + 5.01, src[1], src[2]], true)
    expect(planWorld([{ key: 'o', lineage: 'Lo', audio: shot, heard: shotOutside }], new Set(), () => false, 0, freshMemory()).start).toEqual([])
  })
})

describe('the loudest few', () => {
  it('only the loudest MAX_VOICES start; the rest wait silent, and a loop pushed out lets go after a while', () => {
    const m = freshMemory()
    const gains = [0.9, 0.2, 0.7, 0.5, 0.1, 0.8]
    const sources = gains.map((g, i) => source(`s${i}`, loop, g))
    const p = planWorld(sources, new Set(), () => false, 0, m, new Set(), 4)
    expect(p.start.map((x) => x.key).sort()).toEqual(['s0', 's2', 's3', 's5'])
    // s1 comes up loudest: s3 (now fifth) is heard as silent, and lets go after QUIET_MS.
    const playing = new Set(['s0', 's2', 's3', 's5'])
    const louder = sources.map((s) => (s.key === 's1' ? { ...s, heard: { gain: 0.95, inSphere: false } } : s))
    const q = planWorld(louder, playing, () => false, 100, m, new Set(), 4)
    expect(q.start.map((x) => x.key)).toEqual(['s1'])
    expect(q.gains.get('s3')).toBe(0)
    expect(planWorld(louder, playing, () => false, 100 + QUIET_MS, m, new Set(), 4).stop).toContain('s3')
  })

  it('a one-shot that is neither playing nor firing takes no slot: the loops get all four', () => {
    const m = freshMemory()
    const fired = () => true
    const sources = [source('quiet-shot', shot, 1, true), ...[0, 1, 2, 3].map((i) => source(`l${i}`, loop, 0.5))]
    // The one-shot already fired here (once mode): it will not sound, so it does not count.
    planWorld(sources, new Set(), fired, 0, m, new Set(), 4)
    const p = planWorld(sources.map((s) => (s.key === 'quiet-shot' ? s : s)), new Set(), fired, 100, m, new Set(), 4)
    expect(p.start.map((x) => x.key).sort()).toEqual(['l0', 'l1', 'l2', 'l3'])
  })

  it('a one-shot firing now comes before loops as loud, so four loops cannot spend its entry unheard', () => {
    const m = freshMemory()
    const sources = [...[0, 1, 2, 3].map((i) => source(`a${i}`, loop, 1)), source('z-shot', shot, 1, true)]
    const p = planWorld(sources, new Set(['a0', 'a1', 'a2', 'a3']), () => false, 0, m, new Set(), 4)
    expect(p.start.map((x) => x.key)).toEqual(['z-shot'])
  })

  it('a voice already playing keeps its slot against one only a little louder, and gives it up to one clearly louder', () => {
    const m = freshMemory()
    const playing = new Set(['p'])
    const near = planWorld([source('p', loop, 0.5), source('n', loop, 0.52)], playing, () => false, 0, m, new Set(), 1)
    expect(near.start).toEqual([])
    expect(near.gains.get('p')).toBe(0.5)
    const far = planWorld([source('p', loop, 0.5), source('n', loop, 0.6)], playing, () => false, 100, m, new Set(), 1)
    expect(far.start.map((x) => x.key)).toEqual(['n'])
  })

  it('with more one-shots firing than slots, only the first few start (ties by key)', () => {
    const m = freshMemory()
    const p = planWorld([source('a', shot, 1, true), source('b', shot, 1, true), source('c', loop, 1)], new Set(), () => false, 0, m, new Set(), 1)
    expect(p.start.map((x) => x.key)).toEqual(['a'])
  })
})

describe('TV music steps down', () => {
  it('while any hidden audio is heard above a whisper, or a card plays', () => {
    expect(DUCKED).toBeLessThan(1)
    expect(shouldDuck([0, 0.01], false)).toBe(false)
    expect(shouldDuck([0, 0.4], false)).toBe(true)
    expect(shouldDuck([], true)).toBe(true)
  })
})
