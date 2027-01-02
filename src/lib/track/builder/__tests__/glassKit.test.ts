/**
 * glassKit.test.ts - the GLASS TUBES kit in the builder (lib/track/builder/): its pieces' sockets are exact; ROLL turns
 * a tube round the ring's axis and nothing else; a loop of tubes closes at whatever roll it comes back at, as laid or
 * with a FIT made to measure; a rolled piece reads back from its text; the adapters take the Hornet's road in and out.
 * Plain numbers: nothing drawn, stored or sent.
 */
import { describe, expect, it } from 'vitest'
import { Matrix4, Vector3 } from 'three'
import { exactEnds, pieceDef, pieceFrames } from '../../pieces'
import { ringRoll } from '../../course'
import { GT_R } from '../../glassTubes'
import { KIT_IDS, ROLLS, builderKit, itemConn, paletteItem } from '../kits'
import { closeTrack, closerSteps, layBuild, socketsOf, stepMove, type TrackBuild } from '../build'
import { READY_MADE, exportTrack, importTrack } from '../share'

const v3 = (a: Float64Array, i: number): Vector3 => new Vector3(a[i * 3], a[i * 3 + 1], a[i * 3 + 2])
const near = (a: Matrix4, b: Matrix4, tol = 1e-6): boolean => a.elements.every((v, i) => Math.abs(v - b.elements[i]) < tol)

describe('the GLASS TUBES kit', () => {
  const kit = builderKit('glass')
  it('is a third kit, its ring 40 across, started at its glass gate', () => {
    expect(KIT_IDS).toEqual(['hornet', 'hover', 'glass'])
    expect(kit.ring).toBe(GT_R)
    expect(kit.start).toBe('GT-GATE')
    expect(kit.items.length).toBeGreaterThan(30)
  })
  it('has every palette piece\'s sockets exact', () => {
    for (const item of kit.items) for (const part of item.parts) {
      if ('gap' in part) continue
      const def = pieceDef(part.id), f = pieceFrames(def), ex = exactEnds(def, f.L)
      expect(ex, def.id).not.toBeNull()
      expect(v3(f.p, f.n - 1).distanceTo(ex!.exit.p), def.id).toBeLessThan(1e-6)
      expect(v3(f.T, f.n - 1).distanceTo(ex!.exit.T), def.id).toBeLessThan(1e-6)
      expect(v3(f.U, f.n - 1).distanceTo(ex!.exit.U), def.id).toBeLessThan(1e-6)
    }
  })
  it('rolls every tube, the adapters too, and offers the roads\' way in and out', () => {
    for (const item of kit.items) expect(item.roll, item.id).toBe(true)
    expect(itemConn(paletteItem('hornet', 'ADAPT-ROAD-TUBE')!, 'hornet')).toEqual({ in: 'hornet', out: 'glass' })
    expect(itemConn(paletteItem('glass', 'ADAPT-TUBE-ROAD')!, 'glass')).toEqual({ in: 'glass', out: 'hornet' })
    expect(ROLLS).toEqual([0, 45, 90, 135, 180, 225, 270, 315])
  })
})

describe('ROLL', () => {
  it('turns a piece round the ring\'s axis: the move is the roll, then the piece', () => {
    for (const roll of ROLLS) {
      const m = stepMove('glass', { id: 'GT-CV-128-90', roll })
      const want = ringRoll(roll).multiply(stepMove('glass', { id: 'GT-CV-128-90' }))
      expect(near(m, want), `${roll}`).toBe(true)
    }
    // A straight's way out is its way in, whatever its roll; a turn rolled a half turn goes the other way.
    const half = stepMove('glass', { id: 'GT-CV-128-90', roll: 180 }).elements
    const none = stepMove('glass', { id: 'GT-CV-128-90' }).elements
    expect(half[12]).toBeCloseTo(-none[12], 6)
  })
  it('keeps the roll in a track\'s text and reads it back', () => {
    const b: TrackBuild = { kit: 'glass', name: 'ROLLED', steps: [{ id: 'GT-CV-128-90', roll: 90 }, { id: 'GT-INOUT', flip: true, roll: 225 }] }
    const text = exportTrack(b)
    expect(text).toContain('["GT-CV-128-90","r90"]')
    expect(text).toContain('["GT-INOUT","br225"]')
    const back = importTrack(text)
    expect(back.ok && back.build.steps).toEqual(b.steps)
    expect(importTrack(text.replace('r90', 'r91')).ok).toBe(false)
    expect(importTrack('{"track":1,"kit":"hornet","name":"X","pieces":[["ST-64","r90"]]}').ok).toBe(false)
  })
})

describe('closing a loop of tubes', () => {
  it('offers the close at a quarter roll too', () => {
    const rolls = new Set(closerSteps('glass').map((q) => q.roll ?? 0))
    expect([...rolls].sort((a, b) => a - b)).toEqual([0, 90, 180, 270])
  })
  it('counts a loop that comes back rolled as closed: the ring meets at any roll', () => {
    // Four quarter turns, the last two rolled a half turn round: back at the start, upside down on the ring.
    const b: TrackBuild = { kit: 'glass', name: 'Q', steps: [{ id: 'GT-CV-128-90' }, { id: 'GT-CV-128-90' }, { id: 'GT-TWIST-180' }, { id: 'GT-CV-128-90', roll: 180 }, { id: 'GT-CV-128-90', roll: 180 }] }
    const so = socketsOf(b)
    const rep = closeTrack('glass', so[so.length - 1], b.steps.length + 1, true)
    expect(rep.g).toBeGreaterThan(1)
    const fit = rep.options.find((o) => o.fit)
    expect(fit).toBeTruthy()
    const done = layBuild({ ...b, steps: [...b.steps, ...fit!.steps] })
    expect(done.course.closed).toBe(true)
  })
  it('lays REFRACTOR closed', () => {
    const t = READY_MADE.find((q) => q.name === 'REFRACTOR')!
    const imp = importTrack(t.text)
    expect(imp.ok).toBe(true)
    if (!imp.ok) return
    const so = socketsOf(imp.build)
    expect(closeTrack('glass', so[so.length - 1], imp.build.steps.length + 1).closed).toBe(true)
    expect(layBuild(imp.build).course.closed).toBe(true)
  })
})
