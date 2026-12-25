import { describe, expect, it } from 'vitest'
import { PerspectiveCamera, Vector3 } from 'three'
import { TINE_ROW, tineY, voidsirenGeometry, voidsirenParts } from '../model'
import { aimCamera, swayAt, tineLines, type Box, type Way } from '../pose'

const model = voidsirenGeometry(voidsirenParts()).getAttribute('position')
const cam = new PerspectiveCamera(50, 1, 0.05, 40)
/** A point of the model on the box, px, as the camera draws it. */
function drawer(box: Box, way: Way): (v: Vector3) => [number, number] {
  const { q, at } = aimCamera(cam, box, way)
  cam.updateMatrixWorld()
  return (v) => { v.applyQuaternion(q).add(at).project(cam); return [(v.x + 1) / 2 * box.width, (1 - v.y) / 2 * box.height] }
}
function drawn(box: Box, way: Way): { x0: number; x1: number; y0: number; y1: number } {
  const on = drawer(box, way), v = new Vector3(), out = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity }
  for (let i = 0; i < model.count; i++) { const [x, y] = on(v.fromBufferAttribute(model, i)); out.x0 = Math.min(out.x0, x); out.x1 = Math.max(out.x1, x); out.y0 = Math.min(out.y0, y); out.y1 = Math.max(out.y1, y) }
  return out
}
/** Boxes as voidsiren.css lays them out, near enough (its 16 px past every edge left out). */
const box = (width: number, height: number, hand: Box['hand'], room: Box['room'], near: Box['near']): Box => ({ width, height, hand, room, near })
const SIZES: [string, Box][] = [
  ['390x844', box(390, 844, { x: 338, y: 547, long: 304 }, { x: 31, y: 12, w: 328, h: 630 }, { w: 368, foot: 84 })],
  ['320x568', box(320, 568, { x: 285, y: 368, long: 204 }, { x: 62, y: 12, w: 196, h: 378 }, { w: 298, foot: 57 })],
  ['844x390', box(844, 390, { x: 809, y: 262, long: 156 }, { x: 353, y: 12, w: 138, h: 265 }, { w: 370, foot: 14 })],
  ['1440x900', box(1440, 900, { x: 1360, y: 583, long: 360 }, { x: 518, y: 12, w: 398, h: 761 }, { w: 486, foot: 40 })],
]

for (const [name, b] of SIZES) describe(name, () => {
  it('in the hand: held at the right by its handle, clear of the middle, its foot off the screen', () => {
    for (const sway of [-1, 0, 1]) {
      const d = drawn(b, { open: 0, near: 0, sway })
      expect(d.y1).toBeGreaterThan(b.height)
      expect(d.y0).toBeGreaterThan(0)
      expect(d.x0).toBeGreaterThan(b.width / 2 - 20)
      // All of it beside the cross or under it.
      expect(d.x0 > b.width / 2 + 40 || d.y0 > b.height / 2 - 40).toBe(true)
    }
  })
  it('played: whole in the room over the pads wherever its turning has it, and as large as it goes', () => {
    for (const sway of [-1, -0.5, 0, 0.5, 1]) {
      const d = drawn(b, { open: 1, near: 0, sway }), r = b.room
      expect(d.x0).toBeGreaterThan(r.x - 1); expect(d.x1).toBeLessThan(r.x + r.w + 1)
      expect(d.y0).toBeGreaterThan(r.y - 1); expect(d.y1).toBeLessThan(r.y + r.h + 1)
      expect(Math.max((d.x1 - d.x0) / r.w, (d.y1 - d.y0) / r.h)).toBeGreaterThan(0.93)
    }
  })
  it('a tine is looked for where it is drawn, over the pads and close up, at every moment of its turning', () => {
    for (const near of [0, 1]) for (const sway of [-1, 0.4, 1]) {
      const way = { open: 1, near, sway }, lines = tineLines(b, way), on = drawer(b, way)
      for (const l of lines) { const t = TINE_ROW[l.note], [x, y] = on(new Vector3(t.x, tineY(t, 1), t.root + t.len)); expect(l.x1).toBeCloseTo(x, 3); expect(l.y1).toBeCloseTo(y, 3) }
    }
  })
  it('held up, a lock opened: it rises, over the pads and on the screen all of the way, in no jump', () => {
    // An upright phone has the lock's line over it (voidsiren.css --line).
    const line = b.height > b.width ? 46 : 0, { w, h } = b.room, room = { x: b.room.x + (w - (w * (h - line)) / h) / 2, y: b.room.y + line, w: (w * (h - line)) / h, h: h - line }
    const middle = (won: number): number => { const d = drawn({ ...b, room }, { open: 1, near: 0, sway: 0, won }); expect(d.y1).toBeLessThan(b.room.y + b.room.h + 12); expect(d.y0).toBeGreaterThan(-b.height * 0.03); expect(d.x0).toBeGreaterThan(0); expect(d.x1).toBeLessThan(b.width); return (d.y0 + d.y1) / 2 }
    const at = Array.from({ length: 21 }, (_, i) => middle(i / 20))
    expect(at[20]).toBeLessThan(at[0] - b.room.h * 0.015)
    for (let i = 1; i < at.length; i++) expect(Math.abs(at[i] - at[i - 1])).toBeLessThan(b.room.h * 0.02)
    // Put away meanwhile: in the hand nothing of it is left.
    expect(drawn(b, { open: 0, near: 0, sway: 0, won: 1 })).toEqual(drawn(b, { open: 0, near: 0, sway: 0 }))
  })
  it('it turns enough over the pads for its depth to show, and close up hardly at all', () => {
    const tip = (near: number, sway: number): number => tineLines(b, { open: 1, near, sway })[12].x1
    expect(Math.abs(tip(0, 1) - tip(0, -1)) / b.room.w).toBeGreaterThan(0.02)
    expect(Math.abs(tip(1, 1) - tip(1, -1))).toBeLessThan(8)
  })
})
it('its turning is slow, there and back', () => {
  const t = Array.from({ length: 74 }, (_, i) => swayAt(i * 100))
  expect(Math.max(...t)).toBeGreaterThan(0.99); expect(Math.min(...t)).toBeLessThan(-0.99)
  expect(Math.max(...t.slice(1).map((v, i) => Math.abs(v - t[i])))).toBeLessThan(0.1)
})
