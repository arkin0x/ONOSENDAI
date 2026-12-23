/** lockFrame.test.ts: a chest or a door played at is slid to where the instrument leaves it open, and nothing else is. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Object3D, PerspectiveCamera, Vector3 } from 'three'
import { applyLensShift } from '../../lib/coverBand'
import { useVoidsiren } from '../../store/useVoidsiren'
import { lockSeen, lockShift, lockSpot, lockStands } from '../lockFrame'

const ROOM = { left: 49, top: 58, width: 292, height: 584 }, SIZE = { width: 390, height: 844, left: 0, top: 0 }
const cam = new PerspectiveCamera(50, 390 / 844, 0.1, 100)
const on = (v: Vector3): [number, number] => { const p = v.clone().project(cam); return [((p.x + 1) / 2) * 390, ((1 - p.y) / 2) * 844] }

const stands = (x: number, y: number, z: number, high = 0.4): Vector3 => { const o = new Object3D(); o.position.set(x, y, z); o.updateMatrixWorld(); lockStands(o, 0, high); return new Vector3(x, y + high / 2, z) }

beforeEach(() => {
  vi.stubGlobal('document', { querySelector: () => ({ getBoundingClientRect: () => ROOM }) })
  useVoidsiren.setState({ lock: true })
  cam.clearViewOffset(); cam.updateMatrixWorld()
})
afterEach(() => { vi.unstubAllGlobals(); useVoidsiren.setState({ lock: false }) })

describe('the lock in the picture', () => {
  it('ahead of you, it comes to stand in the arch, and stays there: the shift asks for nothing more once it is there', () => {
    const chest = stands(0.1, -0.2, -3), to = lockSpot(ROOM, true, 0, 0)
    const first = lockShift(cam, SIZE)!
    applyLensShift(cam, 390, 844, first)
    const [x, y] = on(chest)
    expect(x).toBeCloseTo(to.x, 1); expect(y).toBeCloseTo(to.y, 1)
    const again = lockShift(cam, SIZE)!
    expect(again.x).toBeCloseTo(first.x, 1); expect(again.y).toBeCloseTo(first.y, 1)
    expect(lockSeen()!.x).toBeCloseTo(to.x, 1); expect(lockSeen()!.y).toBeCloseTo(to.y, 1)
  })
  it('a door, taller than the arch, stands lower: its top is in the picture', () => {
    const door = stands(0, 0, -3, 1)
    applyLensShift(cam, 390, 844, lockShift(cam, SIZE)!)
    const head = on(new Vector3(0, 1, -3))[1]
    expect(on(door)[1]).toBeGreaterThan(lockSpot(ROOM, true, 0, 0).y)
    expect(head).toBeGreaterThan(ROOM.top)
  })
  it('none for one behind you or far out of the picture, nor once nothing is played', () => {
    stands(0, 0, 3); expect(lockShift(cam, SIZE)).toBeNull(); expect(lockSeen()).toBeNull()
    stands(9, 0, -3); expect(lockShift(cam, SIZE)).toBeNull()
    stands(0, 0, -3); expect(lockShift(cam, SIZE)).not.toBeNull()
    useVoidsiren.setState({ lock: false }); expect(lockShift(cam, SIZE)).toBeNull()
  })
  it('on a wide screen beside the instrument, on it at the left', () => {
    for (const room of [{ left: 353, top: 12, width: 138, height: 275 }, { left: 530, top: 12, width: 380, height: 761 }]) {
      const s = lockSpot(room, false, room.top + room.height / 2, 40)
      expect(s.x).toBeLessThan(room.left - 40); expect(s.x).toBeGreaterThan(100)
    }
  })
})
