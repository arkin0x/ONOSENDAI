/**
 * roomsViewTurn.test.ts - the rooms' boxes do not move when the view turns (scene/Rooms.tsx).
 *
 * The rooms are lines laid out along the view's axes, and they are laid out anew for the view on the frame it turns
 * (onto a Mossweave face, and back). Each line is then where it was in the world: with the camera held back by what is
 * left of the turn they come round on screen with everything else. Their mesh has no turn of its own before or after,
 * which read as "turned a quarter turn in place" to a probe that looks at a thing's own turn
 * (scripts/mossweave-meet-probe.mjs, 2026-12-26); it is the lines that say where the boxes are, so they are checked
 * here. Only the rooms' labels moved (a label's drop under its mark: scene/viewTurnUpright.ts).
 */
import { describe, expect, it } from 'vitest'
import type { AxisDirection, Position, ViewAxes } from '../../lib/space'
import { alignedOrigin } from '../../store/useCyberspace'
import { gridGeometry, latticeOffsets } from '../Rooms'

type Axis = 'x' | 'y' | 'z'

/** Every line of a level's box, by the places in the world of its two ends (cells from the origin, by cyberspace axis), in a fixed order. */
function linesInWorld(position: Position, scaleExp: number, height: number, axes: ViewAxes): string[] {
  const origin = alignedOrigin(position, scaleExp)
  const offs = (a: AxisDirection): number[] => latticeOffsets(position[a.axis], origin[a.axis], scaleExp, height, 0)
  const at = gridGeometry(offs(axes.right), offs(axes.up), offs(axes.out), axes).getAttribute('position')
  const basis = [axes.right, axes.up, axes.out]
  const world = (i: number): string => {
    const w: Record<Axis, number> = { x: 0, y: 0, z: 0 }
    basis.forEach((a, k) => { w[a.axis] = at.getComponent(i, k) * a.dir })
    return `${w.x},${w.y},${w.z}`
  }
  const out: string[] = []
  for (let i = 0; i < at.count; i += 2) out.push([world(i), world(i + 1)].sort().join(' to '))
  return out.sort()
}

const floor: ViewAxes = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: 1 } }
/** Caught on a wall across +z: up is out of the wall. */
const wall: ViewAxes = { right: { axis: 'x', dir: 1 }, up: { axis: 'z', dir: -1 }, out: { axis: 'y', dir: 1 } }
/** Caught on a ceiling: up is down. */
const ceiling: ViewAxes = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: -1 }, out: { axis: 'z', dir: -1 } }
const here: Position = { x: 1234567n, y: 7654321n, z: 424242n }

describe('the rooms when the view turns onto a face', () => {
  for (const [name, axes] of [['a wall', wall], ['a ceiling', ceiling]] as const) {
    for (const height of [3, 4, 5]) {
      it(`on ${name}, the height ${height} box is the same lines in the world as on the floor`, () => {
        const before = linesInWorld(here, 0, height, floor)
        expect(before.length).toBe(12)
        expect(linesInWorld(here, 0, height, axes)).toEqual(before)
      })
    }
  }
})
