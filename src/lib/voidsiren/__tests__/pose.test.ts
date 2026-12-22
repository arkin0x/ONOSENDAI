import { describe, expect, it } from 'vitest'
import { Euler, PerspectiveCamera, Vector3 } from 'three'
import { TINES, voidsirenGeometry, voidsirenParts } from '../model'
import { ACROSS, HALF, POSE_ORDER, UPRIGHT, aimCamera, closeRight, reachOf, tineAt, tineSpots, type Box } from '../pose'

const PHONE: Box = { width: 390, height: 408, heldFoot: 101, raisedFoot: 61 }
const DESK: Box = { width: 1440, height: 436, heldFoot: 101, raisedFoot: 77 }

describe('the tines under your fingers', () => {
  for (const [name, box] of [['a phone', PHONE], ['a desktop', DESK]] as const) {
    it(`on ${name}: each is played where it is drawn, and every one is on the screen`, () => {
      const spots = tineSpots(box)
      expect(spots).toHaveLength(TINES)
      for (const t of spots) {
        expect(tineAt(spots, t.tipX, t.tipY - 4)).toBe(t.index)
        expect(t.tipX - t.w / 2).toBeGreaterThan(0)
        expect(t.tipX + t.w / 2).toBeLessThan(box.width)
        expect(t.tipY).toBeLessThanOrEqual(box.height - box.raisedFoot + 0.5)
      }
    })
  }
  it('a phone\'s plain tines stand at least 19 px apart where thumbs reach them', () => {
    const plain = tineSpots(PHONE).filter((t) => !t.sharp)
    for (let i = 1; i < plain.length; i++) expect(plain[i].tipX - plain[i - 1].tipX).toBeGreaterThan(19)
  })
  it('a finger a little past a point still plays it; far off plays nothing', () => {
    const spots = tineSpots(PHONE), t = spots[0]
    expect(tineAt(spots, t.tipX, t.tipY + 25)).toBe(0)
    expect(tineAt(spots, t.tipX, t.tipY + 90)).toBe(-1)
    expect(tineAt(spots, 4, 60)).toBe(-1)
  })
  it('a slide across the points plays every plain tine in turn', () => {
    const spots = tineSpots(PHONE), plain = spots.filter((t) => !t.sharp), hit: number[] = []
    const y = Math.max(...plain.map((t) => t.tipY)) - 85
    for (let x = 0; x <= 390; x++) { const i = tineAt(spots, x, y); if (i >= 0 && !spots[i].sharp && hit[hit.length - 1] !== i) hit.push(i) }
    for (const t of plain.filter((p) => p.tipY > y - 30)) expect(hit).toContain(t.index)
  })
})

/** A touch phone's box as voidsiren.css marks it: the stick's ring, and the right thumb's column. */
const touch = (w: number, h: number): Box => {
  const height = h / 2 - 12, col = w < 400 ? 54 : 62
  return { width: w, height, heldFoot: 101, raisedFoot: 61, stick: { x: 73, y: height - 193, r: 49 }, column: { x: w - 14 - 122 - 8 - col, y: height - 107 - 154 } }
}
const PHONES = [[320, 568], [360, 640], [375, 667], [390, 844], [412, 915], [430, 932]] as const
const model = voidsirenGeometry(voidsirenParts()).getAttribute('position')
/** Every corner of the model on the box, px, as the camera draws it. */
function drawn(box: Box, up: number): [number, number][] {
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
      const at = drawn(box, 0), xs = at.map((p) => p[0]), ys = at.map((p) => p[1])
      expect(Math.min(...xs)).toBeGreaterThan(0); expect(Math.max(...xs)).toBeLessThan(w)
      expect(Math.min(...ys)).toBeGreaterThan(0); expect(Math.max(...ys)).toBeLessThan(box.height - box.heldFoot + 3)
      expect(at.filter(([x, y]) => x > box.column!.x && y > box.column!.y)).toEqual([])
      expect(Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys))).toBeGreaterThan(w * 0.55)
      expect(at.filter(([x, y]) => Math.hypot(x - w / 2, y + 12) < 48)).toEqual([])
      // A tall phone has room for it over the stick as well.
      if (h > 800) expect(at.filter(([x, y]) => Math.hypot(x - box.stick!.x, y - box.stick!.y) < box.stick!.r)).toEqual([])
    })
    it(`${w}x${h}, raised: just as where there is nothing to keep clear of`, () => {
      const at = (b: Box): string[] => tineSpots(b).map((t) => [t.rootX, t.rootY, t.tipX, t.tipY, t.w].map((v) => v.toFixed(6)).join())
      expect(at(box)).toEqual(at({ ...box, stick: null, column: null }))
    })
    it(`${w}x${h}: never over the middle of the view on its way up`, () => {
      for (const up of [0, 0.25, 0.5, 0.75, 1]) expect(Math.min(...drawn(box, up).map((p) => p[1]))).toBeGreaterThan(-1)
    })
  }
  it('where there is room it stays in the middle', () => {
    const at = drawn({ ...DESK, column: { x: 1236, y: 175 }, stick: { x: 73, y: 243, r: 49 } }, 0), xs = at.map((p) => p[0])
    expect((Math.min(...xs) + Math.max(...xs)) / 2).toBeCloseTo(720, 0)
    // Whether there is room is reckoned from its half width in the drawing.
    const s = (DESK.height - DESK.raisedFoot) / 340, half = Math.max(...xs.map((x) => Math.abs(x - 720))) / s
    expect(half).toBeLessThanOrEqual(HALF)
    expect(half).toBeGreaterThan(HALF - 6)
  })
  it('the outlines it is placed by are the model\'s own', () => {
    for (const a of [ACROSS, UPRIGHT]) {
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

describe('a phone on its side', () => {
  for (const [w, h] of [[844, 390], [667, 375], [932, 430], [568, 320]] as const) {
    // As voidsiren.css has it there: the whole screen, `over` the line just under the cross.
    const over = h / 2 + 12, low: Box = { ...touch(w, h), column: { x: w - 206, y: h / 2 - 12 - 107 - 154 } }
    const box: Box = { ...low, height: h, over, stick: { x: 73, y: h - 153, r: 49 }, column: { x: w - 206, y: h - 261 } }
    it(`${w}x${h}, raised: every tine on the screen, played where it is drawn, right of the stick`, () => {
      const spots = tineSpots(box)
      for (const t of spots) {
        expect(tineAt(spots, t.tipX, t.tipY - 4)).toBe(t.index)
        expect(t.tipX - t.w / 2).toBeGreaterThan(73 + 49 + 20)
        expect(t.tipX + t.w / 2).toBeLessThan(w)
        expect(t.rootY).toBeGreaterThan(0)
        expect(t.tipY).toBeLessThanOrEqual(h - box.raisedFoot + 0.5)
      }
    })
    it(`${w}x${h}: nothing of it over the middle of the view, raised or on its way`, () => {
      for (const up of [0, 0.25, 0.5, 0.75, 1]) expect(Math.min(...drawn(box, up).map((p) => Math.hypot(p[0] - w / 2, p[1] - h / 2))), `${up}`).toBeGreaterThan(up === 1 ? 32 : 10)
    })
    it(`${w}x${h}, held: as in the lower part alone`, () => {
      const a = drawn(box, 0), b = drawn(low, 0)
      expect(Math.max(...a.map((p, i) => Math.hypot(p[0] - b[i][0], p[1] - over - b[i][1])))).toBeLessThan(0.01)
    })
    it(`${w}x${h}, raised: its yoke is under the screen's top edge`, () => {
      expect(Math.min(...drawn(box, 1).map((p) => p[1]))).toBeGreaterThan(0)
    })
  }
  it('at 844 wide its plain tines stand at least 19 px apart', () => {
    const plain = tineSpots({ width: 844, height: 390, heldFoot: 101, raisedFoot: 61, over: 207 }).filter((t) => !t.sharp)
    for (let i = 1; i < plain.length; i++) expect(plain[i].tipX - plain[i - 1].tipX).toBeGreaterThan(19)
  })
})

it('the ✕ stands beside the yoke, on no part of it, at every size', () => {
  const boxes: Box[] = [...PHONES.map(([w, h]) => touch(w, h)), touch(820, 1180), DESK, { width: 1920, height: 528, heldFoot: 101, raisedFoot: 77 }, { width: 844, height: 390, heldFoot: 101, raisedFoot: 61, over: 207 }, { width: 667, height: 375, heldFoot: 101, raisedFoot: 61, over: 199.5 }]
  for (const box of boxes) {
    const right = box.width - closeRight(box), left = right - 26
    expect(left).toBeGreaterThan(0); expect(right).toBeLessThanOrEqual(box.width - 16)
    expect(drawn(box, 1).filter(([x, y]) => x > left - 2 && x < right + 2 && y > 10 && y < 40), `${box.width}`).toHaveLength(0)
  }
})

it('the tines take no finger where the bottom row of buttons is, and every one does to its very point', () => {
  const boxes: Box[] = [...PHONES.map(([w, h]) => touch(w, h)), touch(820, 1180), DESK, { width: 844, height: 390, heldFoot: 101, raisedFoot: 61, over: 207 }, { width: 667, height: 375, heldFoot: 101, raisedFoot: 61, over: 199.5 }]
  for (const b of boxes) {
    const box = { ...b, row: b === DESK ? 60 : 50 }, spots = tineSpots(box), fan = reachOf(box, spots), end = box.height - box.row
    for (const [, y] of fan) expect(y).toBeLessThanOrEqual(end)
    const inside = (x: number, y: number): boolean => fan.reduce((on, [ax, ay], i) => { const [bx, by] = fan[(i + 1) % fan.length]; return (ay > y) !== (by > y) && x < ax + ((y - ay) / (by - ay)) * (bx - ax) ? !on : on }, false)
    for (const t of spots) { expect(inside(t.tipX, t.tipY)).toBe(true); expect(tineAt(spots, t.tipX, t.tipY)).toBe(t.index) }
    // Past the outer ones, where no button is, a finger still reaches on.
    const plain = spots.filter((t) => !t.sharp)
    for (const t of [plain[1], plain[10]]) expect(inside(t.tipX, Math.min(t.tipY + 30, end - 1))).toBe(true)
  }
})
