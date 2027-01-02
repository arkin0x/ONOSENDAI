/**
 * glassTubes.test.ts - the glass tube set (lib/track/glassTubes.ts): every piece's ends land exactly; every piece joins
 * every other at the shared ring at every roll, the glass continuous across the joint (where it is and which way it
 * faces) inside and out; the Hornet rides every piece at 32, 64, 96 and 128 g/s on each face it is ridden on, held to
 * the glass the whole way; and REFRACTOR, the set's ready-made track, closes and laps at every one of those speeds.
 * Plain numbers: nothing drawn, stored or sent.
 */
import { describe, expect, it } from 'vitest'
import { GLASS_TUBES, GT_R, glassSide } from '../glassTubes'
import { exactEnds, edgeL, edgeR, pieceDef, pieceFrames } from '../pieces'
import { handOver, layCourse, type Course } from '../course'
import { freshRider, placeRider, stepRider, type RideInput } from '../follow'
import { CourseIndex, freshSurf, surfAt, type Face } from '../surface'
import { tubeYaw } from '../tubeDriver'
import { READY_MADE, importTrack } from '../builder/share'
import { layBuild } from '../builder/build'
import { ROLLS } from '../builder/kits'

const DT = 1 / 60
const SPEEDS = [32, 64, 96, 128]
// The Hornet's ride on its road (lib/ships/shipDef.ts HORNET ground): its rail and its righting in the air.
const rail = { band: 0.5, push: 28, turnDeg: 5, scrub: 1.2, outMin: 1 }
const hornet = (v: number): RideInput => ({ target: v, accel: 40, decel: 64, yawRate: 0, push: 0, laneOn: true, laneStrength: 1, jump: 0, top: 128, rail, airRight: { afterS: 0.2, degS: 180, tauS: 0.25 } })

describe('the pieces', () => {
  it('has the set: straights, turns, up and down, stunts, the drain, open and inside-out pieces', () => {
    const ids = GLASS_TUBES.map((d) => d.id)
    for (const id of ['GT-ST-128', 'GT-CV-128-90', 'GT-UP-64-90', 'GT-DN-64-90', 'GT-TWIST-180', 'GT-CORK', 'GT-HELIX', 'GT-LOOP-96', 'GT-DRAIN', 'GT-OPEN', 'GT-ARCH-128', 'GT-INOUT', 'GT-S-48']) expect(ids).toContain(id)
    expect(GLASS_TUBES.length).toBeGreaterThanOrEqual(38)
  })
  it('lands every end exactly where its path says', () => {
    for (const d of GLASS_TUBES) {
      const f = pieceFrames(d)
      const ex = exactEnds(d, f.L)
      expect(ex, d.id).not.toBeNull()
      const n = f.p.length / 3 - 1
      const miss = Math.hypot(f.p[n * 3] - ex!.exit.p.x, f.p[n * 3 + 1] - ex!.exit.p.y, f.p[n * 3 + 2] - ex!.exit.p.z)
      expect(miss, d.id).toBeLessThan(1e-6)
    }
  })
  it('bends up and down at the radius named, measured at the axis', () => {
    const up = layCourse({ id: 'u', name: 'u', startS: 0, steps: [{ id: 'GT-UP-64-90' }] }).end.elements
    expect(up[13]).toBeCloseTo(64 + GT_R, 6)
    expect(up[14]).toBeCloseTo(-(64 + GT_R), 6)
    const dn = layCourse({ id: 'd', name: 'd', startS: 0, steps: [{ id: 'GT-DN-64-90' }] }).end.elements
    expect(dn[13]).toBeCloseTo(-(64 - GT_R), 6)
  })
})

describe('the shared ring', () => {
  const A = freshSurf(), B = freshSurf()
  it('joins every piece to every other at every roll, the glass continuous inside and out', () => {
    let checked = 0, worstD = 0, worstN = 0
    const missing: string[] = []
    const froms = GLASS_TUBES.filter((d) => glassSide(d, 'exit') !== 'road')
    const tos = GLASS_TUBES.filter((d) => glassSide(d, 'entry') !== 'road')
    for (const a of froms) for (const b of tos) for (const roll of ROLLS) {
      const c = layCourse({ id: 'j', name: 'j', startS: 0, steps: [{ id: a.id }, { id: b.id, roll }] })
      const pa = c.placed[0], pb = c.placed[1]
      for (const face of ['top', 'under'] as const) {
        surfAt(pa, face, pa.L, 0, A)
        const eL = edgeL(A.sec), eR = edgeR(A.sec)
        for (let i = 0; i <= 8; i++) {
          const w = eL + (eR - eL) * (0.0005 + 0.999 * (i / 8))
          const h = handOver(c, pa, true, w)
          if (!h) { missing.push(`${a.id} > ${b.id} at ${roll}`); continue }
          const fb: Face = h!.flip ? (face === 'top' ? 'under' : 'top') : face
          surfAt(pb, fb, 0, h!.w, B)
          // Where the next piece's ring is open (a channel's top, an arch's floor), there is no glass to meet.
          if (h!.w < edgeL(B.sec) - 1e-6 || h!.w > edgeR(B.sec) + 1e-6) continue
          surfAt(pa, face, pa.L, w, A)
          worstD = Math.max(worstD, Math.hypot(A.p[0] - B.p[0], A.p[1] - B.p[1], A.p[2] - B.p[2]))
          worstN = Math.max(worstN, 1 - (A.n[0] * B.n[0] + A.n[1] * B.n[1] + A.n[2] * B.n[2]))
          checked++
        }
      }
    }
    expect(missing).toEqual([])
    expect(checked).toBeGreaterThan(100000)
    expect(worstD).toBeLessThan(1e-3)
    expect(worstN).toBeLessThan(1e-6)
  }, 60000)
  it('meets the Hornet\'s road at the adapter, where it is and which way it faces', () => {
    const c = layCourse({ id: 'a', name: 'a', startS: 0, steps: [{ id: 'ST-128' }, { id: 'GT-ADAPT' }, { id: 'GT-ADAPT', rev: true }, { id: 'ST-128' }] })
    for (const [i, j, end] of [[0, 1, true], [2, 3, true]] as const) {
      for (const w of [-10, 0, 10]) {
        surfAt(c.placed[i], 'top', end ? c.placed[i].L : 0, w, A)
        surfAt(c.placed[j], 'top', 0, w, B)
        expect(Math.hypot(A.p[0] - B.p[0], A.p[1] - B.p[1], A.p[2] - B.p[2])).toBeLessThan(1e-3)
        expect(A.n[0] * B.n[0] + A.n[1] * B.n[1] + A.n[2] * B.n[2]).toBeGreaterThan(1 - 1e-6)
      }
    }
  })
})

/** The Hornet from the start of the first piece on `face` at `w`, piloted (lib/track/tubeDriver.ts), until it leaves the course's last piece or the time runs out. */
function ride(c: Course, face: Face, w: number, v: number, pilot = true): { air: number; lost: boolean; reached: number; faces: Set<Face> } {
  const index = new CourseIndex(c.placed)
  const r = freshRider()
  placeRider(c, r, 0, 4)
  r.face = face
  r.w = w
  r.v = v
  const input = hornet(v)
  let air = 0, lost = false, reached = 0
  const faces = new Set<Face>()
  for (let t = 0; t < (c.length / v) * 2 + 2; t += DT) {
    input.yawRate = pilot ? tubeYaw(c, r) : 0
    for (const e of stepRider(c, index, r, DT, input, t)) { if (e.kind === 'air') air++; if (e.kind === 'lost') lost = true }
    if (r.mode === 'road') { reached = Math.max(reached, r.piece); faces.add(r.face) }
    if (r.mode === 'road' && r.piece === c.placed.length - 1 && r.s > c.placed[r.piece].L - 8) break
  }
  return { air, lost, reached, faces }
}

describe('the Hornet on every piece', () => {
  // Each piece between two tubes, ridden inside and out: from the floor, and from the crown of the skin.
  const rides = GLASS_TUBES.filter((d) => d.id !== 'GT-ADAPT' && d.id !== 'GT-GATE')
  for (const d of rides) {
    const c = layCourse({ id: 'r', name: 'r', startS: 0, steps: [{ id: 'GT-ST-128' }, { id: d.id }, { id: 'GT-ST-128' }] })
    const faces = d.glassTube?.faces ?? 'both'
    const sides: Array<[string, Face, number]> = [['inside', 'top', 0]]
    // The skin is ridden where it is meant to be (both, the arch's outside); a piece ridden inside only is still held.
    sides.push(['outside', 'under', Math.PI * GT_R - 0.5])
    it(`${d.id} (${faces}): held inside and out at 32, 64, 96 and 128`, () => {
      for (const [name, face, w] of sides) for (const v of SPEEDS) {
        const got = ride(c, face, w, v)
        expect(got.lost, `${d.id} ${name} ${v}`).toBe(false)
        expect(got.air, `${d.id} ${name} ${v}`).toBe(0)
        expect(got.reached, `${d.id} ${name} ${v}`).toBe(2)
      }
    })
  }
  it('rides the loop and the corkscrew upside down, held', () => {
    for (const id of ['GT-LOOP-96', 'GT-CORK']) {
      const c = layCourse({ id: 'r', name: 'r', startS: 0, steps: [{ id: 'GT-ST-128' }, { id }, { id: 'GT-ST-128' }] })
      const index = new CourseIndex(c.placed)
      const r = freshRider()
      placeRider(c, r, 0, 4)
      r.v = 64
      let minUp = 1
      for (let t = 0; t < 30 && !(r.piece === 2 && r.s > 100); t += DT) {
        stepRider(c, index, r, DT, { ...hornet(64), yawRate: tubeYaw(c, r) }, t)
        if (r.mode === 'road') minUp = Math.min(minUp, r.up[1])
      }
      expect(minUp, id).toBeLessThan(-0.9)
    }
  })
  it('INSIDE OUT turns a rider on the floor out onto the skin', () => {
    const c = layCourse({ id: 'r', name: 'r', startS: 0, steps: [{ id: 'GT-ST-128' }, { id: 'GT-INOUT' }, { id: 'GT-ST-128' }] })
    for (const v of SPEEDS) {
      const got = ride(c, 'top', 0, v)
      expect(got.air).toBe(0)
      expect(got.faces.has('under'), `${v}`).toBe(true)
    }
  })
})

describe('REFRACTOR', () => {
  const t = READY_MADE.find((q) => q.name === 'REFRACTOR')!
  const imp = importTrack(t.text)
  it('is made of the glass tubes alone, and closes', () => {
    expect(imp.ok).toBe(true)
    if (!imp.ok) return
    expect(imp.build.kit).toBe('glass')
    const c = layBuild(imp.build).course
    expect(c.closed).toBe(true)
    for (const pl of c.placed) expect(pl.def.glassTube, pl.def.id).toBeTruthy()
    const ids = new Set(c.placed.map((pl) => pl.def.id))
    for (const id of ['GT-INOUT', 'GT-DRAIN', 'GT-UP-64-90', 'GT-DN-64-90', 'GT-LOOP-96']) expect(ids.has(id), id).toBe(true)
  })
  it('laps start to finish at 32, 64, 96 and 128, held to the glass, inside and out', () => {
    if (!imp.ok) throw new Error('no track')
    const c = layBuild(imp.build).course
    const index = new CourseIndex(c.placed)
    for (const v of SPEEDS) {
      const r = freshRider()
      placeRider(c, r, 0, 40)
      r.v = v
      const input = hornet(v)
      let lines = 0, air = 0
      const faces = new Set<Face>()
      for (let at = 0; at < (c.length / v) * 1.6 + 5 && lines < 2; at += DT) {
        input.yawRate = tubeYaw(c, r)
        for (const e of stepRider(c, index, r, DT, input, at)) {
          if (e.kind === 'line' && e.line === 'start' && e.forward) lines++
          if (e.kind === 'air') air++
        }
        if (r.mode === 'road') faces.add(r.face)
      }
      expect(lines, `${v}`).toBe(2)
      expect(air, `${v}`).toBe(0)
      // Inside the glass and out on its skin, both, every lap.
      expect(faces.has('top') && faces.has('under'), `${v}`).toBe(true)
    }
  })
})

describe('the set in the builder', () => {
  it('knows every piece by id', () => {
    for (const d of GLASS_TUBES) expect(pieceDef(d.id).id).toBe(d.id)
  })
})
