/**
 * build.test.ts - the track builder's joining math (lib/track/builder/): every piece's sockets are exact, every pair of
 * pieces of a kit (each way round, each hand) joins with no gap, the same way and up, the same section and a LANE that
 * runs on across the joint; loops close exactly (as laid, or with a FIT made to measure), and say how far off when they
 * cannot; a track's text reads back to the same track and the same geometry. Plain numbers: nothing drawn, stored or sent.
 */
import { describe, expect, it } from 'vitest'
import { Matrix4, Vector3 } from 'three'
import { exactEnds, pieceDef, pieceFrames, sectionOf, type Section } from '../../pieces'
import { layCourse, type Placed } from '../../course'
import { builderKit, builderKits, mirrorSymmetric, itemSteps, type KitId } from '../kits'
import { FIT, closeTrack, fitsSocket, gapOf, layBuild, putStep, socketsOf, stepMove, type BuildStep, type TrackBuild } from '../build'
import { exportTrack, importTrack } from '../share'

const v3 = (a: Float64Array, i: number): Vector3 => new Vector3(a[i * 3], a[i * 3 + 1], a[i * 3 + 2])
const sec = (pl: Placed, i: number): Section => sectionOf(pl.sec, i, { aL: 0, aR: 0, lL: 0, lR: 0, rL: 0, rR: 0, tL: 0, tR: 0, th: 0 })
const KITS: KitId[] = ['hornet', 'hover']

/** Every way an item of a kit can be laid. */
function variants(kit: KitId): BuildStep[] {
  const out: BuildStep[] = []
  for (const item of builderKit(kit).items) for (const flip of item.flip ? [false, true] : [false]) for (const mirror of item.mirror ? [false, true] : [false]) out.push({ id: item.id, ...(flip ? { flip } : {}), ...(mirror ? { mirror } : {}) })
  return out
}

describe('sockets: every piece ends exactly where its closed form says', () => {
  for (const kit of KITS) it(`${kit}: the sampled ends are the exact ends`, () => {
    for (const item of builderKit(kit).items) for (const part of item.parts) {
      if ('gap' in part) continue
      const def = pieceDef(part.id), f = pieceFrames(def), ex = exactEnds(def, f.L)
      expect(ex, def.id).not.toBeNull()
      if (def.ends !== 'entry') {
        expect(v3(f.p, f.n - 1).distanceTo(ex!.exit.p), `${def.id} exit point`).toBeLessThan(1e-9)
        expect(v3(f.T, f.n - 1).distanceTo(ex!.exit.T), `${def.id} exit way`).toBeLessThan(1e-9)
        expect(v3(f.U, f.n - 1).distanceTo(ex!.exit.U), `${def.id} exit up`).toBeLessThan(1e-9)
      }
      if (def.ends !== 'exit') {
        expect(v3(f.p, 0).length(), `${def.id} entry point`).toBeLessThan(1e-9)
        expect(v3(f.T, 0).distanceTo(new Vector3(0, 0, -1)), `${def.id} entry way`).toBeLessThan(1e-9)
        expect(v3(f.U, 0).distanceTo(new Vector3(0, 1, 0)), `${def.id} entry up`).toBeLessThan(1e-9)
      }
    }
  })

  it('puts arcs on the grid: CURVE 128 ends 128 left and 128 on, turned a quarter', () => {
    const f = pieceFrames(pieceDef('CV-128-90'))
    expect(f.p[(f.n - 1) * 3]).toBe(-128)
    expect(f.p[(f.n - 1) * 3 + 2]).toBe(-128)
    expect(v3(f.T, f.n - 1).toArray()).toEqual([-1, 0, 0])
  })
})

describe('joints: every pair of pieces, each way round and each hand', () => {
  for (const kit of KITS) it(`${kit}: no gap, the same way, up and section, the lane running on`, () => {
    const vs = variants(kit)
    let joints = 0
    for (const a of vs) for (const b of vs) {
      const steps = [...itemSteps(builderKit(kit).items.find((q) => q.id === a.id)!, !!a.flip, !!a.mirror), ...itemSteps(builderKit(kit).items.find((q) => q.id === b.id)!, !!b.flip, !!b.mirror)]
      const c = layCourse({ id: 't', name: 't', startS: 0, steps })
      for (const pl of c.placed) {
        if (pl.next === null) continue
        const nx = c.placed[pl.next], e = pl.n - 1
        const what = `${kit} ${JSON.stringify(a)} -> ${JSON.stringify(b)} at ${pl.def.id}`
        expect(v3(pl.p, e).distanceTo(v3(nx.p, 0)), `${what} gap`).toBeLessThan(1e-9)
        expect(v3(pl.T, e).distanceTo(v3(nx.T, 0)), `${what} way`).toBeLessThan(1e-9)
        expect(v3(pl.U, e).distanceTo(v3(nx.U, 0)), `${what} up`).toBeLessThan(1e-9)
        const s0 = sec(pl, e), s1 = sec(nx, 0)
        // The shape at the joint: the flat, each curl's length and the thickness; a curl's radius and turn only where it has a length.
        for (const k of ['aL', 'aR', 'lL', 'lR', 'th'] as const) expect(Math.abs(s0[k] - s1[k]), `${what} section ${k}`).toBeLessThan(1e-6)
        for (const [l, ks] of [['lL', ['rL', 'tL']], ['lR', ['rR', 'tR']]] as const) if (s0[l] > 1e-9) for (const k of ks) expect(Math.abs(s0[k] - s1[k]), `${what} section ${k}`).toBeLessThan(1e-6)
        const la = pl.lane, lb = nx.lane, n = la.points.length - 1
        // The lane's points are whole ticks (1/120 g) in each piece's own space, as a shard publishes them: within a tick of each other.
        expect(new Vector3(...la.points[n]).distanceTo(new Vector3(...lb.points[0])), `${what} lane point`).toBeLessThan(Math.sqrt(3) / 120)
        expect(new Vector3(...la.up[n]).distanceTo(new Vector3(...lb.up[0])), `${what} lane up`).toBeLessThan(1e-3)
        // A piece whose lane has no edge on a side (the Brink, ruled 2026-12-31) has none there from end to end.
        if (!pl.def.lane?.open && !nx.def.lane?.open) expect(la.halfWidths[n], `${what} lane width`).toEqual(lb.halfWidths[0])
        joints++
      }
    }
    expect(joints).toBeGreaterThan(vs.length * vs.length * 0.9)
  }, 120_000)
})

describe('flip and mirror', () => {
  const end = (st: BuildStep): Vector3 => new Vector3().setFromMatrixPosition(stepMove('hornet', st))
  it('a curve turned round turns right, as its mirror does; both together turn left again', () => {
    expect(end({ id: 'CV-128-90' }).x).toBeCloseTo(-128, 9)
    expect(end({ id: 'CV-128-90', flip: true }).x).toBeCloseTo(128, 9)
    expect(end({ id: 'CV-128-90', mirror: true }).x).toBeCloseTo(128, 9)
    expect(end({ id: 'CV-128-90', flip: true, mirror: true }).x).toBeCloseTo(-128, 9)
  })
  it('a ramp turned round goes down', () => {
    expect(end({ id: 'RAMP-32' }).y).toBeCloseTo(32, 9)
    expect(end({ id: 'RAMP-32', flip: true }).y).toBeCloseTo(-32, 9)
  })
  it('knows a piece that is its own mirror image', () => {
    expect(mirrorSymmetric(pieceDef('ST-256'))).toBe(true)
    expect(mirrorSymmetric(pieceDef('TUN'))).toBe(true)
    expect(mirrorSymmetric(pieceDef('CV-128-90'))).toBe(false)
    expect(mirrorSymmetric(pieceDef('WALL'))).toBe(false)
    expect(mirrorSymmetric(pieceDef('HV-CN-256-90'))).toBe(false)
  })
})

/** Lays a track, closes it with its best option, and says whether the course closed exactly. */
function closeWithBest(b: TrackBuild): { b: TrackBuild; closed: boolean; miss: number } | null {
  const laid = layBuild(b)
  const r = closeTrack(b.kit, laid.course.end, b.steps.length + 1, true)
  if (!r.options.length) return null
  const done = putStep(b, r.options[0].steps, null)
  const c = layBuild(done).course
  return { b: done, closed: c.closed, miss: c.miss }
}

describe('closing a loop', () => {
  it('a Hornet loop of 11 pieces closes exactly, as laid by the palette', () => {
    const b: TrackBuild = { kit: 'hornet', name: 'T', steps: ['ST-512', 'CV-128-90', 'ST-256', 'CV-128-90', 'ST-512', 'ST-128', 'CV-128-90', 'ST-256'].map((id) => ({ id })) }
    const r = closeWithBest(b)
    expect(r).not.toBeNull()
    expect(r!.closed).toBe(true)
    expect(r!.miss).toBeLessThan(1e-6)
    expect(r!.b.steps.length + 1).toBeGreaterThanOrEqual(10)
    // The loop's last joint, onto the start: the same point, way and up.
    const c = layBuild(r!.b).course, last = c.placed[c.placed.length - 1], e = last.n - 1
    expect(last.next).toBe(0)
    expect(v3(last.p, e).distanceTo(v3(c.placed[0].p, 0))).toBeLessThan(1e-6)
    expect(v3(last.T, e).distanceTo(v3(c.placed[0].T, 0))).toBeLessThan(1e-9)
  })

  it('an uneven loop with 45 degree curves closes with a FIT made to measure', () => {
    const b: TrackBuild = {
      kit: 'hornet', name: 'T',
      steps: [{ id: 'ST-256' }, { id: 'CV-128-45' }, { id: 'ST-128' }, { id: 'CV-128-45' }, { id: 'ST-64' }, { id: 'CV-256-45' }, { id: 'SB-32' }, { id: 'CV-128-90' }, { id: 'ST-512' }, { id: 'CV-128-45' }, { id: 'RAMP-32' }],
    }
    const r = closeWithBest(b)
    expect(r).not.toBeNull()
    expect(r!.b.steps.some((q) => q.id === FIT)).toBe(true)
    expect(r!.closed).toBe(true)
    expect(r!.miss).toBeLessThan(1e-5)
  })

  it('UNDERTOW: a channel loop closes exactly with the two pieces it is short of', () => {
    // The gate (256) and these two make the first leg 1024, as long as the third.
    const b: TrackBuild = { kit: 'hover', name: 'T', steps: ['HV-ST-512', 'HV-ST-256', 'HV-SW-512-90', 'HV-ST-512', 'HV-SW-512-90', 'HV-ST-1024', 'HV-SW-512-90'].map((id) => ({ id })) }
    const r = closeTrack('hover', layBuild(b).course.end, 8)
    expect(r.options[0].steps).toEqual([{ id: 'HV-ST-512' }, { id: 'HV-SW-512-90' }])
    const done = closeWithBest(b)!
    expect(done.closed).toBe(true)
    expect(done.miss).toBe(0)
  })

  it('closes random level loops exactly whenever it offers a way', () => {
    let seed = 7
    const rnd = (): number => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 }
    const pool = builderKit('hornet').items.filter((q) => q.closer)
    let offered = 0
    for (let t = 0; t < 40; t++) {
      const steps: BuildStep[] = []
      for (let k = 0; k < 6 + Math.floor(rnd() * 8); k++) {
        const it = pool[Math.floor(rnd() * pool.length)]
        steps.push({ id: it.id, ...(it.flip && rnd() < 0.3 ? { flip: true } : {}), ...(it.mirror && rnd() < 0.5 ? { mirror: true } : {}) })
      }
      const r = closeWithBest({ kit: 'hornet', name: 'T', steps })
      if (!r) continue
      offered++
      expect(r.closed, JSON.stringify(steps)).toBe(true)
      expect(r.miss).toBeLessThan(1e-5)
    }
    expect(offered).toBeGreaterThan(5)
  })

  it('says how far off it is, and the nearest the palette gets, when nothing closes it', () => {
    const b: TrackBuild = { kit: 'hornet', name: 'T', steps: [{ id: 'ST-128' }, { id: 'TWIST-90' }, { id: 'ST-128' }] }
    const r = closeTrack('hornet', layBuild(b).course.end, 4)
    expect(r.near).toBe(true)
    expect(r.options).toHaveLength(0)
    expect(r.nearest).not.toBeNull()
    expect(r.g).toBeGreaterThan(400)
    expect(r.nearest!.deg).toBeGreaterThan(45)
  })

  it('knows a closed track', () => {
    const b: TrackBuild = { kit: 'hornet', name: 'T', steps: ['ST-512', 'CV-128-90', 'ST-256', 'CV-128-90', 'ST-512', 'ST-128', 'CV-128-90', 'ST-256'].map((id) => ({ id })) }
    const done = closeWithBest(b)!.b
    expect(closeTrack('hornet', layBuild(done).course.end, done.steps.length + 1).closed).toBe(true)
  })
})

describe('the text of a track', () => {
  const b: TrackBuild = {
    kit: 'hornet', name: 'MY LOOP',
    steps: [{ id: 'ST-512' }, { id: 'CV-128-90', flip: true }, { id: 'CV-128-45', mirror: true }, { id: 'WALL', flip: true, mirror: true }, { id: 'JUMP-10' }, { id: FIT, fit: [12.345678, -3.25, 200.5] }],
  }
  it('reads back to the same track and the same geometry', () => {
    const text = exportTrack(b)
    expect(text.length).toBeLessThan(400)
    const r = importTrack(text)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.build).toEqual(b)
    const e0 = layBuild(b).course.end, e1 = layBuild(r.build).course.end
    expect(e1.elements).toEqual(e0.elements)
  })
  it('refuses what is not a track, a piece of the other kit, a flip a piece cannot take and a FIT past its limits', () => {
    expect(importTrack('hello').ok).toBe(false)
    expect(importTrack('{"track":1,"kit":"boat","pieces":[]}').ok).toBe(false)
    expect(importTrack('{"track":1,"kit":"hover","pieces":[["ST-512"]]}').ok).toBe(false)
    expect(importTrack('{"track":1,"kit":"hornet","pieces":[["JUMP-10","b"]]}').ok).toBe(false)
    expect(importTrack('{"track":1,"kit":"hornet","pieces":[["FIT","",500,0,100]]}').ok).toBe(false)
    expect(importTrack('{"track":1,"kit":"hornet","pieces":[["ST-512","x"]]}').ok).toBe(false)
  })
  it('keeps every kit palette readable from its own text', () => {
    for (const kit of KITS) {
      const all: TrackBuild = { kit, name: 'ALL', steps: variants(kit) }
      const r = importTrack(exportTrack(all))
      expect(r.ok).toBe(true)
    }
  })
})

describe('the palettes', () => {
  it('start with a gate and list every kind the owner named', () => {
    const k = builderKits()
    expect(k.hornet.start).toBe('GATE')
    expect(k.hover.start).toBe('HV-GATE')
    const ids = new Set(k.hornet.items.map((q) => q.id))
    for (const id of ['ST-512', 'CV-128-90', 'BK-256-90', 'DIP-384', 'RAMP-32', 'LOOP-96', 'CORK', 'JUMP-10', 'ST-8']) expect(ids.has(id), id).toBe(true)
    const hv = new Set(k.hover.items.map((q) => q.id))
    for (const id of ['HV-ST-1024', 'HV-SW-512-90', 'HV-BANK-512-90', 'HV-DIP-768', 'HV-CORK-1024', 'HV-CN-256-90', 'HV-RAMP-64']) expect(hv.has(id), id).toBe(true)
  })
  it('lays a new track from the start gate, facing -Z at the origin', () => {
    const c = layBuild({ kit: 'hover', name: 'T', steps: [] }).course
    expect(c.placed).toHaveLength(1)
    expect(c.placed[0].def.id).toBe('HV-GATE')
    expect(gapOf(c.end, new Matrix4().makeTranslation(0, 0, -256)).g).toBeLessThan(1e-9)
  })
})

describe('sockets along a track', () => {
  it('are the same rigid moves the course is laid by', () => {
    const b: TrackBuild = { kit: 'hornet', name: 'T', steps: [{ id: 'ST-512' }, { id: 'CV-128-45', mirror: true }, { id: 'LOOP-96' }, { id: 'TWIST-90' }, { id: 'CORK', flip: true }, { id: 'WALL', mirror: true, flip: true }, { id: 'SB-96' }] }
    const s = socketsOf(b), end = layBuild(b).course.end
    for (let i = 0; i < 16; i++) expect(Math.abs(s[s.length - 1].elements[i] - end.elements[i])).toBeLessThan(1e-9)
  })
  it('lets a jump go only where the socket is level', () => {
    const jump = builderKit('hornet').items.find((q) => q.id === 'JUMP-10')!
    const s = socketsOf({ kit: 'hornet', name: 'T', steps: [{ id: 'CV-128-45' }, { id: 'TWIST-90' }] })
    expect(fitsSocket(jump, s[1])).toBe(true)
    expect(fitsSocket(jump, s[2])).toBe(false)
  })
})
