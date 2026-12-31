/**
 * mossWalls.test.ts - the turn of the view onto a Mossweave face
 * (lib/materials/mossWalls.ts viewWithUp): a quarter turn the short way for a
 * wall, a half turn about the way you face for a ceiling, nothing when it is
 * up already, back again exactly, and always a view the compass can reach.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Quaternion, Vector3 } from 'three'
import { canonicalQuaternion, rotateView, viewAxes, type AxisDirection } from '../../space'
import { viewDown } from '../../walkDown'
import { VIEW_TURN_MS, beginViewTurn, endViewTurn, mossWallsOn, mossWallsSwitch, viewTurnLeft, viewTurnShare, viewWithUp } from '../mossWalls'

const v = (d: AxisDirection): number[] => [d.axis === 'x' ? d.dir : 0, d.axis === 'y' ? d.dir : 0, d.axis === 'z' ? d.dir : 0]
const axes = (q: ReturnType<typeof canonicalQuaternion>) => { const a = viewAxes(q); return { right: v(a.right), up: v(a.up), out: v(a.out) } }

describe('the switch: on for everyone (the owner, 2026-12-26: "ship it")', () => {
  const store = (had: Record<string, string> = {}) => {
    const m = new Map(Object.entries(had))
    return { m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v) }, removeItem: (k: string) => { m.delete(k) } }
  }

  it('with nothing asked and nothing kept, Mossweave walls are on: here, and on any page', () => {
    expect(mossWallsOn()).toBe(true)
    expect(mossWallsSwitch('', store())).toBe(true)
    expect(mossWallsSwitch('?other=1', store())).toBe(true)
  })

  it('a device an earlier preview left switched on is on, as all are', () => {
    expect(mossWallsSwitch('', store({ 'onosendai:mosswalls': '1' }))).toBe(true)
  })

  it('?mosswalls=0 turns them off on this device and is remembered; ?mosswalls=1 forgets that', () => {
    const s = store()
    expect(mossWallsSwitch('?mosswalls=0', s)).toBe(false)
    expect(mossWallsSwitch('', s)).toBe(false)
    expect(mossWallsSwitch('?mosswalls=1', s)).toBe(true)
    expect(mossWallsSwitch('', s)).toBe(true)
    expect(s.m.size).toBe(0)
  })
})

describe('the switch on a device whose storage cannot be read', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.resetModules() })

  it('storage that throws leaves Mossweave walls on, as for everyone', async () => {
    vi.stubGlobal('document', {})
    vi.stubGlobal('location', { search: '' })
    vi.stubGlobal('localStorage', { getItem: () => { throw new Error('blocked') }, setItem: () => { throw new Error('blocked') }, removeItem: () => { throw new Error('blocked') } })
    vi.resetModules()
    const fresh = await import('../mossWalls')
    expect(fresh.mossWallsOn()).toBe(true)
  })

  it('the same page with storage that says off is off: the check above reads the storage, not a default', async () => {
    vi.stubGlobal('document', {})
    vi.stubGlobal('location', { search: '' })
    vi.stubGlobal('localStorage', { getItem: () => '0', setItem: () => undefined, removeItem: () => undefined })
    vi.resetModules()
    const fresh = await import('../mossWalls')
    expect(fresh.mossWallsOn()).toBe(false)
  })
})

describe('the view turned onto a face', () => {
  it('up already: the same view', () => {
    const q = canonicalQuaternion()
    expect(viewWithUp(q, { axis: 'y', dir: 1 })).toBe(q)
  })

  it('a wall ahead: its way out is up, down is into it, and you look along the way that was up', () => {
    const q = canonicalQuaternion()
    const before = axes(q)
    // Facing +Z: the wall ahead looks back at you, -Z.
    const t = viewWithUp(q, { axis: 'z', dir: -1 })
    const after = axes(t)
    expect(after.up).toEqual([0, 0, -1])
    expect(viewDown(t)).toEqual({ axis: 'z', dir: 1 })
    expect(after.right).toEqual(before.right)
  })

  it('a wall at your side: a roll, and you face the way you faced', () => {
    const q = canonicalQuaternion()
    const before = axes(q)
    const t = viewWithUp(q, { axis: 'x', dir: -1 })
    expect(axes(t).up).toEqual([-1, 0, 0])
    expect(axes(t).out).toEqual(before.out)
  })

  it('a ceiling: turned over about the way you face', () => {
    const q = canonicalQuaternion()
    const before = axes(q)
    const t = viewWithUp(q, { axis: 'y', dir: -1 })
    expect(axes(t).up).toEqual([0, -1, 0])
    expect(axes(t).out).toEqual(before.out)
    expect(viewDown(t)).toEqual({ axis: 'y', dir: 1 })
  })

  it('from every view the compass reaches, onto every face and back: up is the face, and back is the view it was', () => {
    const faces: AxisDirection[] = [{ axis: 'x', dir: 1 }, { axis: 'x', dir: -1 }, { axis: 'y', dir: 1 }, { axis: 'y', dir: -1 }, { axis: 'z', dir: 1 }, { axis: 'z', dir: -1 }]
    let q = canonicalQuaternion()
    for (const turn of ['left', 'up', 'left', 'left', 'down', 'right', 'up', 'up'] as const) {
      q = rotateView(q, turn)
      const home = axes(q).up
      const homeDir = faces.find((f) => home[['x', 'y', 'z'].indexOf(f.axis)] === f.dir)!
      for (const f of faces) {
        const t = viewWithUp(q, f)
        const a = axes(t)
        expect(a.up[['x', 'y', 'z'].indexOf(f.axis)]).toBe(f.dir)
        // Still square to the axes: every part of every axis is -1, 0 or 1.
        for (const n of [...a.right, ...a.up, ...a.out]) expect([-1, 0, 1]).toContain(n)
        expect(axes(viewWithUp(t, homeDir)).up).toEqual(home)
      }
    }
  })
})

describe('the turn still to show', () => {
  /** Where the cyberspace direction `d` is drawn in the view `q`: its parts along the screen's right, up and out. */
  const drawn = (q: Quaternion, d: AxisDirection): Vector3 => {
    const a = viewAxes(q)
    const part = (s: AxisDirection): number => (s.axis === d.axis ? s.dir * d.dir : 0)
    return new Vector3(part(a.right), part(a.up), part(a.out))
  }
  const near = (a: Vector3, b: Vector3): void => { expect(a.distanceTo(b)).toBeLessThan(1e-6) }

  it('at the instant of the turn it holds the whole of it: everything is drawn where it was', () => {
    const from = rotateView(canonicalQuaternion(), 'left')
    for (const up of [{ axis: 'x', dir: -1 }, { axis: 'z', dir: 1 }, { axis: 'y', dir: -1 }] as AxisDirection[]) {
      const to = viewWithUp(from, up)
      endViewTurn()
      beginViewTurn(from, to, 1000)
      const left = viewTurnLeft(1000, new Quaternion())!
      // The camera is turned by `left`, so what it shows of the new drawing is the new drawing turned back by it.
      for (const d of [{ axis: 'x', dir: 1 }, { axis: 'y', dir: 1 }, { axis: 'z', dir: 1 }] as AxisDirection[]) {
        near(drawn(to, d).applyQuaternion(left.clone().invert()), drawn(from, d))
      }
    }
  })

  it('the turn takes half a second, eased in and out: slow to start, half done at a quarter of a second, slow to end, then none is left', () => {
    expect(VIEW_TURN_MS).toBe(500)
    const from = canonicalQuaternion()
    endViewTurn()
    beginViewTurn(from, viewWithUp(from, { axis: 'x', dir: -1 }), 0)
    /** How much of the quarter turn is still to show at `ms`, in degrees. */
    const leftAt = (ms: number): number => { const q = viewTurnLeft(ms, new Quaternion()); return q ? (2 * Math.acos(Math.min(1, Math.abs(q.w))) * 180) / Math.PI : 0 }
    expect(leftAt(0)).toBeCloseTo(90, 4)
    // Eased in: a tenth of the time in, far less than a tenth of the turn is done.
    expect(90 - leftAt(50)).toBeLessThan(4)
    expect(leftAt(250)).toBeCloseTo(45, 4)
    // Still turning at 0.3 and 0.45 s (at a quarter of a second it was over before), and eased out.
    expect(leftAt(300)).toBeGreaterThan(20)
    expect(leftAt(450)).toBeGreaterThan(0)
    expect(leftAt(450)).toBeLessThan(4)
    expect(viewTurnLeft(499, new Quaternion())).not.toBeNull()
    expect(viewTurnLeft(500, new Quaternion())).toBeNull()
    expect(viewTurnLeft(250, new Quaternion())).toBeNull()
  })

  it('a turn back begun in the middle of a turn starts from the picture as it is: no jump', () => {
    const from = canonicalQuaternion()
    const to = viewWithUp(from, { axis: 'x', dir: -1 })
    endViewTurn()
    beginViewTurn(from, to, 0)
    const mid = viewTurnLeft(100, new Quaternion())!.clone()
    // Shown at 100 ms: the drawing under `to`, turned back by `mid`.
    const before = drawn(to, { axis: 'y', dir: 1 }).applyQuaternion(mid.clone().invert())
    beginViewTurn(to, from, 100)
    const after = drawn(from, { axis: 'y', dir: 1 }).applyQuaternion(viewTurnLeft(100, new Quaternion())!.clone().invert())
    near(after, before)
  })
})

describe('how much of the turn is left', () => {
  const from = new Quaternion()
  const to = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 2)

  it('none with no turn on, all of it as it begins, none when it is over', () => {
    endViewTurn()
    expect(viewTurnShare(1000)).toBe(0)
    beginViewTurn(from, to, 1000)
    expect(viewTurnShare(1000)).toBe(1)
    expect(viewTurnShare(1000 + VIEW_TURN_MS)).toBe(0)
    endViewTurn()
  })

  it('eased as the turn itself is: slow to leave, slow to arrive, the same share of the angle left at every moment', () => {
    beginViewTurn(from, to, 1000)
    // A quarter and three quarters of the way through in time are not a quarter and three quarters of the way round.
    expect(viewTurnShare(1000 + VIEW_TURN_MS / 4)).toBeCloseTo(0.84375, 9)
    expect(viewTurnShare(1000 + VIEW_TURN_MS / 2)).toBeCloseTo(0.5, 9)
    expect(viewTurnShare(1000 + (3 * VIEW_TURN_MS) / 4)).toBeCloseTo(0.15625, 9)
    const out = new Quaternion()
    for (const ms of [1, 16, 100, 250, 400, 499]) {
      const left = viewTurnLeft(1000 + ms, out)!
      expect(2 * Math.acos(Math.min(1, Math.abs(left.w)))).toBeCloseTo((Math.PI / 2) * viewTurnShare(1000 + ms), 6)
    }
    endViewTurn()
  })
})
