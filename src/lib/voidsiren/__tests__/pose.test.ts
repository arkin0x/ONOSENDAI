import { describe, expect, it } from 'vitest'
import { Euler, PerspectiveCamera, Vector3 } from 'three'
import { voidsirenGeometry, voidsirenParts } from '../model'
import { ACROSS, HALF, OPEN, POSE_ORDER, UPRIGHT, aimCamera, type Box } from '../pose'

const DESK: Box = { width: 1440, height: 436, heldFoot: 101, sizeFoot: 77 }

/** A touch phone's box as voidsiren.css marks it: the stick's ring, and the right thumb's column. */
const touch = (w: number, h: number): Box => {
  const height = h / 2 - 12, col = w < 400 ? 54 : 62
  return { width: w, height, heldFoot: 101, sizeFoot: 61, stick: { x: 73, y: height - 193, r: 49 }, column: { x: w - 14 - 122 - 8 - col, y: height - 107 - 154 } }
}
const PHONES = [[320, 568], [360, 640], [375, 667], [390, 844], [412, 915], [430, 932]] as const
const model = voidsirenGeometry(voidsirenParts()).getAttribute('position')
/** Every corner of the model on the box, px, as the camera draws it. */
function drawn(box: Box, up = false): [number, number][] {
  const cam = new PerspectiveCamera(50, 1, 0.05, 40), p = aimCamera(cam, box, up), turn = new Euler(p.tilt, p.yaw, p.roll, POSE_ORDER), v = new Vector3(), out: [number, number][] = []
  cam.updateMatrixWorld()
  for (let i = 0; i < model.count; i++) {
    v.fromBufferAttribute(model, i).applyEuler(turn); v.x += p.x; v.y += p.y; v.z += p.z
    v.project(cam); out.push([(v.x + 1) / 2 * box.width, (1 - v.y) / 2 * box.height])
  }
  return out
}

describe('beside a phone\'s controls', () => {
  for (const [w, h] of PHONES) {
    const box = touch(w, h)
    it(`${w}x${h}, held: all of it on the screen, clear of the column and the hotbar, and big`, () => {
      const at = drawn(box), xs = at.map((p) => p[0]), ys = at.map((p) => p[1])
      expect(Math.min(...xs)).toBeGreaterThan(0); expect(Math.max(...xs)).toBeLessThan(w)
      expect(Math.min(...ys)).toBeGreaterThan(0); expect(Math.max(...ys)).toBeLessThan(box.height - box.heldFoot + 3)
      expect(at.filter(([x, y]) => x > box.column!.x && y > box.column!.y)).toEqual([])
      expect(Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys))).toBeGreaterThan(w * 0.55)
      expect(at.filter(([x, y]) => Math.hypot(x - w / 2, y + 12) < 48)).toEqual([])
      // A tall phone has room for it over the stick as well.
      if (h > 800) expect(at.filter(([x, y]) => Math.hypot(x - box.stick!.x, y - box.stick!.y) < box.stick!.r)).toEqual([])
    })
  }
  it('where there is room it stays in the middle', () => {
    const at = drawn({ ...DESK, column: { x: 1236, y: 175 }, stick: { x: 73, y: 243, r: 49 } }), xs = at.map((p) => p[0])
    expect((Math.min(...xs) + Math.max(...xs)) / 2).toBeCloseTo(720, 0)
    // Whether there is room is reckoned from its half width in the drawing.
    const s = (DESK.height - DESK.sizeFoot) / 340, half = Math.max(...xs.map((x) => Math.abs(x - 720))) / s
    expect(half).toBeLessThanOrEqual(HALF)
    expect(half).toBeGreaterThan(HALF - 6)
  })
  it('the outlines it is placed by are the model\'s own', () => {
    for (const a of [ACROSS, UPRIGHT, OPEN]) {
      const e = new Euler(a.pose.tilt, a.pose.yaw, a.pose.roll, POSE_ORDER), v = new Vector3(), k = 422 / Math.tan(25 * Math.PI / 180)
      let out = 0
      for (let i = 0; i < model.count; i++) {
        v.fromBufferAttribute(model, i).applyEuler(e); v.x += a.pose.x; v.y += a.pose.y; v.z += a.pose.z
        const x = (v.x / -v.z) * k, y = (-v.y / -v.z) * k
        a.outline.forEach((p, n) => { const q = a.outline[(n + 1) % a.outline.length], ex = q[0] - p[0], ey = q[1] - p[1]; out = Math.max(out, ((x - p[0]) * ey - (y - p[1]) * ex) / Math.hypot(ex, ey)) })
      }
      expect(out).toBeLessThan(3)
    }
  })
})

describe('played', () => {
  // The room over the pads as voidsiren.css leaves it, 390x844, 320x568, 667x375, 1366x600 and 1440x900, near enough.
  for (const [width, height] of [[312, 597], [170, 321], [136, 263], [250, 482], [370, 782]] as const) it(`in ${width}x${height}: whole, upright, and as large as it goes`, () => {
    const at = drawn({ width, height, heldFoot: 101, sizeFoot: 61 }, true), xs = at.map((p) => p[0]), ys = at.map((p) => p[1])
    const w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys)
    expect(Math.min(...xs)).toBeGreaterThan(-0.5); expect(Math.max(...xs)).toBeLessThan(width + 0.5)
    expect(Math.min(...ys)).toBeGreaterThan(-0.5); expect(Math.max(...ys)).toBeLessThan(height + 0.5)
    expect(Math.max(w / width, h / height)).toBeGreaterThan(0.99)
    expect(h).toBeGreaterThan(w * 1.8)
  })
})
