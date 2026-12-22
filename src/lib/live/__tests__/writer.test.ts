/** writer.test.ts - the writer's promises: 32 (a room's wall), 33 (corners round walls), 34 (honest reading) of the design's table. */
import { describe, expect, it } from 'vitest'
import type { Position } from '../../space'
import { courseAt, stageClear, STAGE, LOOP_MS, clearOf, type Box } from '../../../livePractice/course'
import { ABOARD, readLive, type LiveMessage } from '../message'
import { EARLY_PER_S, MAX_POINTS, STILL_MS } from '../tuning'
import { LiveWriter, type LiveOut } from '../writer'
import { EPOCH, FRAME, ORIGIN, holds, near, play, walkThrough, type Pose } from './harness'

/** The place a list of messages reads at sender's ms `t`, straight between points, gibsons from `origin`. */
function reading(sent: LiveOut[], origin: Position, t: number): { x: number; y: number; z: number } | null {
  for (let i = sent.length - 1; i >= 0; i--) {
    const { room, message: m } = sent[i]
    if (m.t > t) continue
    const base = [Number(room.x - origin.x), Number(room.y - origin.y), Number(room.z - origin.z)]
    const place = (k: number) => ({ x: base[0] + m.m[k][1] / 16, y: base[1] + m.m[k][2] / 16, z: base[2] + m.m[k][3] / 16 })
    for (let k = m.m.length - 1; k >= 0; k--) {
      if (m.t + m.m[k][0] > t) continue
      if (k === m.m.length - 1) return place(k)
      const a = place(k), b = place(k + 1), u = (t - m.t - m.m[k][0]) / (m.m[k + 1][0] - m.m[k][0])
      return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u, z: a.z + (b.z - a.z) * u }
    }
  }
  return null
}

describe('LiveWriter', () => {
  it('32: a path over a room\'s wall reads on within a sixteenth, each message in its own room', () => {
    // ORIGIN is 1,000 into a room of 4,096: the wall is at 3,096.
    const w = walkThrough([[3_080.5, 0, 0.5], [3_130.5, 0, 30.5]], 12.5, 1_000)
    const p = play({ ms: 9_000, path: w.at })
    const rooms = new Set(p.sent.map((o) => o.room.x))
    expect(rooms.size).toBe(2)
    for (let t = 1_100; t < w.end; t += 7) expect(near(reading(p.sent, ORIGIN, EPOCH + t)!, w.at(t))).toBeLessThan(0.2)
    // Beside the same walk with no wall in it.
    const flat = play({ ms: 9_000, path: (ms) => { const q = w.at(ms); return { ...q, x: q.x - 2_000 } } })
    for (let i = 0; i < p.shots.length; i++) expect(near(p.shots[i], { ...flat.shots[i], x: flat.shots[i].x + 2_000 })).toBeLessThan(1 / 8)
    holds(p, { top: 12.5 })
  })

  it('33: no line between points crosses a wall that was gone round, and a winding path is sent early', () => {
    const walls: Box[] = [{ min: [3, 0, -4], max: [4, 9, 6] }, { min: [8, 0, 1], max: [9, 9, 14] }, { min: [13, 0, -4], max: [14, 9, 6] }]
    const clear = (_o: Position, ...l: [number, number, number, number, number, number]): boolean => clearOf(walls, ...l)
    const w = walkThrough([[0.5, 0, 0.5], [2.7, 0, 6.4], [4.4, 0, 6.4], [7.6, 0, 0.6], [9.4, 0, 0.6], [12.6, 0, 6.4], [14.4, 0, 6.4], [16.5, 0, 0.5], [15.5, 0, -2.5], [17.5, 0, -3.5], [18.5, 0, 0.5], [20.5, 0, 1.5], [20.5, 0, 4.5]], 30, 1_000)
    const p = play({ ms: 6_000, path: w.at, clear, gap: () => 2_000 })
    let cut = 0
    for (const { room, message: m } of p.sent) {
      expect(m.m.length).toBeLessThanOrEqual(MAX_POINTS)
      const q = m.m.map((k) => [Number(room.x - ORIGIN.x) + k[1] / 16, Number(room.y - ORIGIN.y) + k[2] / 16, Number(room.z - ORIGIN.z) + k[3] / 16])
      for (let i = 1; i < q.length; i++) if (!clear(ORIGIN, q[i - 1][0], q[i - 1][1], q[i - 1][2], q[i][0], q[i][1], q[i][2])) cut++
    }
    expect(cut).toBe(0)
    expect(Math.min(...p.sent.filter((o) => o.message.g > 0).map((o) => o.message.g))).toBeLessThan(1_500)
    holds(p, { top: 30, clear })
  })

  it('34: over the whole course the straight reading is within half a gibson of the truth, and never through a wall', () => {
    const sent: LiveOut[] = []
    const writer = new LiveWriter({ send: (o) => sent.push(o), clear: stageClear })
    let was = 0
    for (let ms = 0; ms < 2 * LOOP_MS; ms += FRAME) {
      const c = courseAt(ms), lap = Math.floor((ms + 5_000) / LOOP_MS)
      writer.frame({ t: EPOCH + ms, origin: STAGE, x: c.x, y: c.y, z: c.z, mode: c.mode, plane: 0, look: c.look, up: [0, 1, 0], item: c.item, ship: c.ship, jump: lap !== was ? 2 : 0 })
      was = lap
    }
    const last = sent[sent.length - 1], until = last.message.t + last.message.g
    let worst = 0, whenWorst = 0
    for (let ms = 100; EPOCH + ms < until; ms += 11) {
      if (Math.abs(((ms + 5_000) % LOOP_MS) - LOOP_MS) < 60 || (ms + 5_000) % LOOP_MS < 60) continue
      const d = near(reading(sent, STAGE, EPOCH + ms)!, courseAt(ms))
      if (d > worst) { worst = d; whenWorst = ms }
    }
    expect(worst, `at ${whenWorst}`).toBeLessThan(0.5)
    let through = 0
    for (const { room, message: m } of sent) for (let i = 1; i < m.m.length; i++) {
      const [a, b] = [m.m[i - 1], m.m[i]]
      if (!stageClear(room, a[1] / 16, a[2] / 16, a[3] / 16, b[1] / 16, b[2] / 16, b[3] / 16)) through++
    }
    expect(through).toBe(0)
    // Every one can be read, fits, and is not more often than promised.
    for (const o of sent) expect(readLive(o.text)).toEqual(o.message)
    expect(sent.length / (2 * LOOP_MS / 1_000)).toBeLessThan(EARLY_PER_S)
    expect(sent.some((o) => o.message.s?.[0] === 'skiff' && o.message.m.some((q) => q[4] === ABOARD) && o.message.s[2] === 100)).toBe(true)
  })

  const messages = (path: (ms: number) => Pose, ms: number, more: object = {}): LiveMessage[] => play({ ms, path, ...more }).sent.map((o) => o.message)

  it('says nothing new while nothing is, but every 15 s; and each message starts where the last ended', () => {
    const quiet = messages(() => ({ x: 0.5, y: 0, z: 0.5 }), 31_000)
    expect(quiet.map((m) => [Math.round((m.t - EPOCH) / 1_000), m.g, m.w])).toEqual([[0, 0, STILL_MS], [15, 0, STILL_MS], [30, 0, STILL_MS]])
    const w = walkThrough([[0.5, 0, 0.5], [50.5, 0, 0.5], [50.5, 0, 20.5]], 12.5, 2_000)
    const moving = messages(w.at, 12_000).filter((m) => m.g > 0)
    expect(moving[0].t - EPOCH).toBeGreaterThan(1_950)
    expect(moving[0].t - EPOCH).toBeLessThanOrEqual(2_000)
    for (let i = 1; i < moving.length; i++) {
      const a = moving[i - 1], b = moving[i]
      expect(b.t).toBe(a.t + a.g)
      expect(b.m[0].slice(1, 4)).toEqual(a.m[a.m.length - 1].slice(1, 4))
    }
    // The last of a walk ends at rest, and promises nothing for a while.
    expect(moving[moving.length - 1].w).toBe(STILL_MS)
    const end = moving[moving.length - 1].m
    expect(end[end.length - 1].slice(1, 4)).toEqual(end[end.length - 2].slice(1, 4))
  })

  it('straight on is two points; a goodbye is said once and then nothing', () => {
    const w = walkThrough([[0.5, 0, 0.5], [200.5, 0, 0.5]], 12.5, 0)
    const m = messages(w.at, 12_000, { stopAt: 5_500 })
    expect(m[3].m.length).toBe(2)
    expect(m.filter((x) => x.x === 1).length).toBe(1)
    expect(m[m.length - 1].x).toBe(1)
    expect(m[m.length - 1].t + m[m.length - 1].g - EPOCH).toBeGreaterThan(5_400)
  })
})
