/**
 * hornetTrail.test.ts - the Cyber Hornet's light trail (hornetOutside.ts buildHornetTrail) stays on the faces it was laid
 * on when the view turns onto another face over an edge. Slice 1's "tall vertical yellow beam" (build1/speed-1440x900.png)
 * was the trail laid along the top of a block, kept in render space, standing straight up off the side the bike had gone
 * over onto once the view turned with it.
 */
import { Vector3 } from 'three'
import { describe, expect, it, vi } from 'vitest'

vi.mock('../../../../store/followView', () => ({ useFollowView: { getState: () => ({ outside: true }), subscribe: () => () => undefined } }))
vi.mock('../../../../store/useCyberspace', () => ({ alignedOrigin: (p: unknown) => p, useCyberspace: { getState: () => ({ scaleExp: 0, axes: () => ({ right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: 1 } }) }) } }))

import type { ViewAxes } from '../../../space'
import { shipFlight } from '../../flight'
import { axesToRender, buildHornetTrail, renderToAxes } from '../hornetOutside'

const TOP: ViewAxes = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: 1 } }
// Over the far edge of the top face, riding -z, onto the face whose up is -z: the view's up is now -z, its out +y.
const SIDE: ViewAxes = { right: { axis: 'x', dir: 1 }, up: { axis: 'z', dir: -1 }, out: { axis: 'y', dir: 1 } }

const COLOUR = { main: '#ffd400' } as never
/** A render origin on the gibson at `v` (cyberspace axes). */
const originAt = (v: Vector3) => ({ x: BigInt(Math.round(v.x)), y: BigInt(Math.round(v.y)), z: BigInt(Math.round(v.z)) })
/** The wall's foot, back in cyberspace from a render origin at `at` (top view axes). */
function laid(trail: ReturnType<typeof buildHornetTrail>, axes: ViewAxes, at: Vector3): Vector3[] {
  const pos = trail.mesh.geometry.getAttribute('position')
  const n = trail.mesh.geometry.drawRange.count / 12 + 1
  const pts: Vector3[] = []
  for (let i = 0; i < n; i++) pts.push(renderToAxes(new Vector3(pos.getX(i * 3), pos.getY(i * 3), pos.getZ(i * 3)), axes, new Vector3()).add(at))
  return pts
}

describe('the trail over an edge', () => {
  it('render space and the view axes are each other undone', () => {
    const v = new Vector3(1, 2, 3), o = new Vector3(), back = new Vector3()
    for (const a of [TOP, SIDE]) expect(axesToRender(renderToAxes(v, a, o), a, back).toArray()).toEqual([1, 2, 3])
    // On the side face, render up is cyberspace -z.
    expect(renderToAxes(new Vector3(0, 1, 0), SIDE, o).toArray()).toEqual([0, 0, -1])
  })

  it('laid along the top, it stays along the top once the view turns onto the side: no beam up off the side', () => {
    // The bike, in cyberspace: along the top (y = 0) riding -z to the edge at z = -10, then down the side (z = -10) riding -y.
    let axes = TOP
    const at = new Vector3(0, 0, 0), up = new Vector3(0, 1, 0), nose = new Vector3(0, 0, -1)
    // The render origin rides with the bike, as the scene's does: the bike is drawn at the origin.
    const trail = buildHornetTrail(COLOUR, 0.3, (out, u, n) => { out.set(0, 0, 0); axesToRender(up, axes, u); axesToRender(nose, axes, n); return 1 }, () => axes, () => ({ origin: originAt(at), scaleExp: 0 }))
    shipFlight.seated = true
    shipFlight.speed = 0
    let frame = 0
    const draw = (): void => { (trail.mesh.onBeforeRender as unknown as (r: unknown) => void)({ info: { render: { frame: ++frame } } }) }
    const now = vi.spyOn(performance, 'now')
    let t = 1000
    // 10 gibsons along the top at 10 g/s, a gibson a frame.
    shipFlight.speed = 10
    for (let i = 0; i <= 10; i++) { at.set(0, 0, -i); now.mockReturnValue((t += 100)); draw() }
    // Over the edge: the view turns onto the side, and the bike goes 3 down it.
    axes = SIDE
    up.set(0, 0, -1); nose.set(0, -1, 0)
    for (let i = 1; i <= 3; i++) { at.set(0, -i, -10); now.mockReturnValue((t += 100)); draw() }
    // Every centre point of the ribbon, back in cyberspace from where the bike is now.
    const pos = trail.mesh.geometry.getAttribute('position')
    const n = trail.mesh.geometry.drawRange.count / 12 + 1
    const pts: Vector3[] = []
    for (let i = 0; i < n; i++) {
      const r = new Vector3(pos.getX(i * 3), pos.getY(i * 3), pos.getZ(i * 3))
      pts.push(renderToAxes(r, SIDE, new Vector3()).add(at))
    }
    // From the bike back up the side to the edge, then back along the top toward the start: never above the top (y > 0.1),
    // never off the side away from the block (z < -10.1).
    for (const p of pts) { expect(p.y).toBeLessThan(0.1); expect(p.z).toBeGreaterThan(-10.1) }
    const far = pts[pts.length - 1]
    expect(far.z).toBeGreaterThan(-2)
    expect(Math.abs(far.y)).toBeLessThan(0.1)
    now.mockRestore()
    trail.dispose()
  })
})

describe('the trail is a path laid in the world (owner, 2026-12-30: "the light line changes its position when I change the position of my bike")', () => {
  const run = (speedSaid: number) => {
    // The bike carried round a quarter circle of radius 20 in the top face, the render origin riding with it, while the
    // flight says `speedSaid` (the track's own ride says nothing of it to the walk).
    const at = new Vector3(), nose = new Vector3(0, 0, -1), up = new Vector3(0, 1, 0)
    const trail = buildHornetTrail(COLOUR, 0.3, (out, u, n) => { out.set(0, 0, 0); u.copy(up); n.copy(nose); return 1 }, () => TOP, () => ({ origin: originAt(at), scaleExp: 0 }))
    shipFlight.seated = true
    shipFlight.speed = speedSaid
    let frame = 0
    const path: Vector3[] = []
    for (let i = 0; i <= 60; i++) {
      const a = (i / 60) * (Math.PI / 2)
      at.set(Math.round(20 - 20 * Math.cos(a)), 0, Math.round(-20 * Math.sin(a)))
      path.push(at.clone())
      ;(trail.mesh.onBeforeRender as unknown as (r: unknown) => void)({ info: { render: { frame: ++frame } } })
    }
    const pts = laid(trail, TOP, at)
    trail.dispose()
    return { pts, path }
  }
  for (const said of [0, 10, 128]) {
    it(`carried round a curve with the flight saying ${said} g/s: every point lies on the road ridden, none on a beam across it`, () => {
      const { pts, path } = run(said)
      expect(pts.length).toBeGreaterThan(5)
      for (const p of pts) expect(Math.min(...path.map((q) => q.distanceTo(p)))).toBeLessThan(1.5)
      // It reaches back to where the curve began.
      expect(Math.min(...pts.map((p) => p.length()))).toBeLessThan(2)
    })
  }
  it('stopped, and got off: the whole trail stays where it was laid, never shrunk (owner, 2026-12-30: "the light trails should stay after I stop")', () => {
    const at = new Vector3()
    let seated = true
    const trail = buildHornetTrail(COLOUR, 0.3, (out, u, n) => { if (!seated) return 0; out.set(0, 0, 0); u.set(0, 1, 0); n.set(0, 0, -1); return 1 }, () => TOP, () => ({ origin: originAt(at), scaleExp: 0 }))
    let frame = 0
    const draw = (): void => { (trail.mesh.onBeforeRender as unknown as (r: unknown) => void)({ info: { render: { frame: ++frame } } }) }
    for (let i = 0; i <= 10; i++) { at.set(0, 0, -i); draw() }
    for (let i = 0; i < 30; i++) draw()
    const pts = laid(trail, TOP, at)
    expect(Math.max(...pts.map((p) => p.distanceTo(new Vector3(0, 0, -5))))).toBeLessThan(5.5)
    expect(Math.max(...pts.map((p) => p.z)) - Math.min(...pts.map((p) => p.z))).toBeGreaterThan(9)
    // Off the bike and walked 4 away: the trail is still there, where it was.
    seated = false
    for (let i = 1; i <= 4; i++) { at.set(i, 0, -10); draw() }
    const left = laid(trail, TOP, at)
    expect(left.length).toBe(pts.length)
    expect(Math.max(...left.map((p) => Math.abs(p.x)))).toBeLessThan(0.01)
    expect(Math.min(...left.map((p) => p.z))).toBeLessThan(-9)
    trail.dispose()
  })
})

describe('the trail stands upright (owner, 2026-12-30: "a vertical column left from the back tire")', () => {
  it('its foot just over the surface, its top up the up it was laid on, on the top face and upside down', () => {
    for (const upSign of [1, -1]) {
      const at = new Vector3(), up = new Vector3(0, upSign, 0)
      const trail = buildHornetTrail(COLOUR, 0.4, (out, u, n) => { out.set(0, 0, 0); u.copy(up); n.set(0, 0, -1); return 1 }, () => TOP, () => ({ origin: originAt(at), scaleExp: 0 }))
      let frame = 0
      for (let i = 0; i <= 6; i++) { at.set(0, 0, -i); (trail.mesh.onBeforeRender as unknown as (r: unknown) => void)({ info: { render: { frame: ++frame } } }) }
      const pos = trail.mesh.geometry.getAttribute('position')
      for (let i = 0; i < 5; i++) {
        expect(pos.getY(i * 3) * upSign).toBeGreaterThan(0.04)
        expect(pos.getY(i * 3) * upSign).toBeLessThan(0.15)
        expect(pos.getY(i * 3 + 2) * upSign).toBeGreaterThan(0.45)
        expect(pos.getX(i * 3 + 2)).toBeCloseTo(pos.getX(i * 3), 6)
      }
      trail.dispose()
    }
  })
})

describe('the trail through a view switch (owner, 2026-12-31: "when i stop and go into 3rd person, my light trail veers off in this odd direction")', () => {
  it('ridden from the saddle (not drawn), then seen again: no beam joins where it was left to where the bike is', () => {
    const at = new Vector3(0, 0, 0)
    const trail = buildHornetTrail(COLOUR, 0.3, (out, u, n) => { out.set(0, 0, 0); u.set(0, 1, 0); n.set(0, 0, -1); return 1 }, () => TOP, () => ({ origin: originAt(at), scaleExp: 0 }))
    shipFlight.seated = true
    let frame = 0, t = 1000
    const now = vi.spyOn(performance, 'now')
    const draw = (): void => { now.mockReturnValue(t); (trail.mesh.onBeforeRender as unknown as (r: unknown) => void)({ info: { render: { frame: ++frame } } }) }
    // 6 gibsons up -z seen from outside, a frame each 1/60 s
    for (let i = 0; i <= 6; i++) { at.set(0, 0, -i); t += 16; draw() }
    // then 4 seconds from the saddle, turning off along +x (never drawn), stopped at (20, 0, -20), then seen from outside, a while
    t += 4000
    at.set(20, 0, -20)
    for (let i = 0; i < 30; i++) { t += 16; draw() }
    const pos = trail.mesh.geometry.getAttribute('position'), col = trail.mesh.geometry.getAttribute('color')
    const n = trail.mesh.geometry.drawRange.count / 12 + 1
    // every lit stretch is one actually ridden: never longer than a few gibsons (the cut is 28 g across)
    for (let i = 1; i < n; i++) {
      const lit = col.getX(i * 3) + col.getY(i * 3) > 0.01 && col.getX((i - 1) * 3) + col.getY((i - 1) * 3) > 0.01
      const a = new Vector3(pos.getX(i * 3), pos.getY(i * 3), pos.getZ(i * 3)), b = new Vector3(pos.getX((i - 1) * 3), pos.getY((i - 1) * 3), pos.getZ((i - 1) * 3))
      if (lit) expect(a.distanceTo(b)).toBeLessThan(3)
    }
    // and what was ridden is still there, where it was ridden: the far end at the start, 20 back on x and 20 along z
    const far = new Vector3(pos.getX((n - 1) * 3), 0, pos.getZ((n - 1) * 3))
    expect(far.x).toBeCloseTo(-20, 1)
    expect(far.z).toBeCloseTo(20, 1)
    now.mockRestore()
    trail.dispose()
  })
  it('cut on the switch to the saddle even when back behind in a moment; a slow frame alone never cuts it', () => {
    const at = new Vector3(0, 0, 0)
    const trail = buildHornetTrail(COLOUR, 0.3, (out, u, n) => { out.set(0, 0, 0); u.set(0, 1, 0); n.set(0, 0, -1); return 1 }, () => TOP, () => ({ origin: originAt(at), scaleExp: 0 }))
    shipFlight.seated = true
    let frame = 0, t = 1000
    const now = vi.spyOn(performance, 'now')
    const draw = (): void => { now.mockReturnValue(t); (trail.mesh.onBeforeRender as unknown as (r: unknown) => void)({ info: { render: { frame: ++frame } } }) }
    const longestLit = (): number => {
      const pos = trail.mesh.geometry.getAttribute('position'), col = trail.mesh.geometry.getAttribute('color')
      const n = trail.mesh.geometry.drawRange.count / 12 + 1
      let most = 0
      for (let i = 1; i < n; i++) if (col.getX(i * 3) + col.getY(i * 3) > 0.01 && col.getX((i - 1) * 3) + col.getY((i - 1) * 3) > 0.01) most = Math.max(most, Math.hypot(pos.getX(i * 3) - pos.getX((i - 1) * 3), pos.getZ(i * 3) - pos.getZ((i - 1) * 3)))
      return most
    }
    for (let i = 0; i <= 6; i++) { at.set(0, 0, -i); t += 16; draw() }
    // a slow frame (0.8 s) riding on: joined, as ridden
    at.set(0, 0, -8); t += 800; draw()
    expect(longestLit()).toBeLessThan(2.5)
    // to the saddle and back within a second, 15 gibsons off to the side meanwhile: cut
    trail.cut()
    at.set(15, 0, -8); t += 900; draw()
    expect(longestLit()).toBeLessThan(2.5)
    now.mockRestore()
    trail.dispose()
  })
})
