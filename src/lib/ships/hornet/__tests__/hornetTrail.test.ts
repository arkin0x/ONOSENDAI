/**
 * hornetTrail.test.ts - the Cyber Hornet's light trail (hornetOutside.ts buildHornetTrail) stays on the faces it was laid
 * on when the view turns onto another face over an edge. Slice 1's "tall vertical yellow beam" (build1/speed-1440x900.png)
 * was the trail laid along the top of a block, kept in render space, standing straight up off the side the bike had gone
 * over onto once the view turned with it.
 */
import { Vector3 } from 'three'
import { describe, expect, it, vi } from 'vitest'

vi.mock('../../../../store/useCyberspace', () => ({ useCyberspace: { getState: () => ({ axes: () => ({ right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: 1 } }) }) } }))

import type { ViewAxes } from '../../../space'
import { shipFlight } from '../../flight'
import { axesToRender, buildHornetTrail, renderToAxes } from '../hornetOutside'

const TOP: ViewAxes = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: 1 } }
// Over the far edge of the top face, riding -z, onto the face whose up is -z: the view's up is now -z, its out +y.
const SIDE: ViewAxes = { right: { axis: 'x', dir: 1 }, up: { axis: 'z', dir: -1 }, out: { axis: 'y', dir: 1 } }

const COLOUR = { main: '#ffd400' } as never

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
    const trail = buildHornetTrail(COLOUR, 0.3, (out, u, n) => { out.set(0, 0, 0); axesToRender(up, axes, u); axesToRender(nose, axes, n); return 1 }, () => axes)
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
      const r = new Vector3(pos.getX(i * 3 + 1), pos.getY(i * 3 + 1), pos.getZ(i * 3 + 1))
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
