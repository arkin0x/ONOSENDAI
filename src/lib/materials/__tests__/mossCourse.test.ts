import { afterEach, describe, expect, it, vi } from 'vitest'

const host = vi.hoisted(() => ({ preview: true }))
const held = vi.hoisted(() => ({ marked: 0 }))
vi.mock('../../blueprint/devGrant', () => ({ previewHost: () => host.preview }))
vi.mock('../../swarm/swarmGrant', () => ({ markSwarmHeld: () => { held.marked++ } }))
// The stores the course starts, never reached here: the course waits on a clock these tests hold still.
vi.mock('../../../store/padMode', () => ({ enterTerrainMode: () => undefined }))
vi.mock('../../../store/useTerrain', () => ({ terrainSession: null, offsetOf: () => [0, 0, 0], headNow: () => ({}) }))
vi.mock('../../../store/useWalk', () => ({ useWalk: { getState: () => ({ setGravity: () => undefined }) } }))
vi.mock('../../walkLook', () => ({ faceWalkToward: () => undefined }))

import { COURSE_BOX, LANES, LANE_BOX, LANE_GAP, ROW_GAP, courseCells, courseStands, laneStart, layMossCourse, mossCourseLane, mossCourseOn, startMossCourse } from '../mossCourse'

/** A world of open air that only remembers its cells. */
function airWorld(): { cells: Map<string, number>; setCs: (x: number, y: number, z: number, id: number) => unknown; blockCs: (x: number, y: number, z: number) => number } {
  const cells = new Map<string, number>()
  return { cells, setCs: (x, y, z, id) => { const k = `${x},${y},${z}`; if ((cells.get(k) ?? 0) === id) return null; cells.set(k, id); return {} }, blockCs: (x, y, z) => cells.get(`${x},${y},${z}`) ?? 0 }
}

afterEach(() => { vi.unstubAllGlobals(); host.preview = true; held.marked = 0 })

describe('the Mossweave test course (preview only)', () => {
  it('has a lane for each shape of the rule sheet, each with its own name and something to walk', () => {
    expect(new Set(LANES.map((l) => l.name)).size).toBe(LANES.length)
    for (const l of LANES) {
      expect(l.rows.length, l.name).toBeGreaterThan(0)
      expect(l.walk.length, l.name).toBeGreaterThan(20)
      const b = l.blocks()
      expect(b.some((c) => c[3] === 71), l.name).toBe(true)
      // Inside its own lane, clear of the next one, and never where you start.
      for (const [x, y, z] of b) {
        expect(x >= LANE_BOX.x0 && x <= LANE_BOX.x1 && z >= LANE_BOX.z0 && z <= LANE_BOX.z1 && y >= 0 && y <= LANE_BOX.top, `${l.name} ${x},${y},${z}`).toBe(true)
        expect(x === 0 && z === 0 && y <= 1, `${l.name} start`).toBe(false)
      }
    }
    expect(LANE_BOX.x1 - LANE_BOX.x0).toBeLessThan(LANE_GAP)
    expect(LANE_BOX.z1 - LANE_BOX.z0).toBeLessThan(ROW_GAP)
  })

  it('whichever lane you start at, every lane has its own place and all of it is within 32 blocks of you (what this page holds for certain)', () => {
    for (let start = 0; start < LANES.length; start++) {
      expect(laneStart(start, start)).toEqual([0, 0, 0])
      expect(new Set(LANES.map((_, i) => laneStart(i, start).join())).size).toBe(LANES.length)
      for (const [x, y, z] of courseCells(start)) expect(x >= -32 && x <= 31 && z >= -32 && z <= 31 && y <= 31, `${start}: ${x},${y},${z}`).toBe(true)
    }
    expect(COURSE_BOX.x0 >= -32 && COURSE_BOX.x1 <= 31 && COURSE_BOX.z0 >= -32 && COURSE_BOX.z1 <= 31).toBe(true)
  })

  it('the shapes are the sheet\'s: a two-high face, a one-thick wall with taller rock behind, a slab on the ground, a lone floating piece', () => {
    const of = (name: string) => LANES.find((l) => l.name === name)!.blocks()
    const tall = (cells: ReturnType<typeof of>, id: number): number => Math.max(...cells.filter((c) => c[3] === id).map((c) => c[1])) + 1
    expect(tall(of('4b'), 71)).toBe(2)
    expect(tall(of('4a'), 71)).toBe(1)
    expect(tall(of('1'), 71)).toBeGreaterThanOrEqual(3)
    const three = of('3')
    expect(new Set(three.filter((c) => c[3] === 71).map((c) => c[2])).size).toBe(1)
    expect(tall(three, 1)).toBeGreaterThan(tall(three, 71))
    // One block deep the way you walk, and two wide: a Mossweave with none of its own beside it is a low pad, not a block.
    expect(of('21').filter((c) => c[3] === 71).length).toBe(2)
    expect(new Set(of('21').map((c) => c[2])).size).toBe(1)
    expect(of('21')[0][1]).toBeGreaterThanOrEqual(2)
  })

  it('lays every lane on one rock floor, the asked lane where you stand, and knows when it has been drawn over', () => {
    const w = airWorld(), you = [100, 40, -7] as const
    expect(layMossCourse(w, you)).toBeGreaterThan(500)
    expect(w.blockCs(100, 39, -7)).toBe(1)
    expect(w.blockCs(100, 40, -7)).toBe(0)
    // The first lane's block is four ahead of you; the ground reaches the far corners.
    expect(w.blockCs(100, 40, -3)).toBe(71)
    expect(w.blockCs(100 + COURSE_BOX.x1, 39, -7 + COURSE_BOX.z1)).toBe(1)
    expect(w.blockCs(100 + COURSE_BOX.x0, 39, -7 + COURSE_BOX.z0)).toBe(1)
    expect([...w.cells.values()].filter((v) => v === 71).length).toBe(courseCells().filter((c) => c[3] === 71).length)
    expect(courseStands(w, you)).toBe(true)
    expect(layMossCourse(w, you)).toBe(0)
    const [ox, , oz] = laneStart(3), [x, y, z] = LANES[3].blocks()[0]
    w.setCs(100 + ox + x, 40 + y, -7 + oz + z, 0)
    expect(courseStands(w, you)).toBe(false)
    // Started at another lane, that lane is where you stand: its blocks from you are its own.
    const v = airWorld()
    layMossCourse(v, you, 4)
    expect(courseStands(v, you, 4)).toBe(true)
    for (const [bx, by, bz, id] of LANES[4].blocks()) expect(v.blockCs(100 + bx, 40 + by, -7 + bz)).toBe(id)
    expect(courseStands(v, you, 0)).toBe(false)
  })

  it('a world that holds no blocks where a lane would stand never counts as standing', () => {
    // Only the blocks within 20 of you are held.
    const w = airWorld(), near = { ...w, setCs: (x: number, y: number, z: number, id: number) => (Math.abs(x) <= 20 ? w.setCs(x, y, z, id) : null) }
    layMossCourse(near, [0, 0, 0])
    expect(courseStands(near, [0, 0, 0])).toBe(false)
  })

  it('the lane to start at is read from the page: mossrow by the lane\'s name, the first when none or unknown', () => {
    expect(mossCourseLane('?mosscourse=1')).toBe(0)
    expect(mossCourseLane('?mosscourse=1&mossrow=4b')).toBe(LANES.findIndex((l) => l.name === '4b'))
    expect(mossCourseLane('?mosscourse=1&mossrow=nothing')).toBe(0)
  })

  it('sends no event: laying it opens no socket, asks nothing of the network, and only writes cells', () => {
    let sockets = 0, asked = 0
    vi.stubGlobal('WebSocket', class { constructor() { sockets++ } send(): void { sockets++ } })
    vi.stubGlobal('fetch', () => { asked++; return Promise.reject(new Error('no network in the course')) })
    const calls: string[] = []
    const w = airWorld(), watched = new Proxy(w, { get: (t, k) => { calls.push(String(k)); return t[k as keyof typeof t] } })
    layMossCourse(watched, [0, 0, 0]); courseStands(watched, [0, 0, 0])
    expect(sockets).toBe(0); expect(asked).toBe(0)
    expect(new Set(calls)).toEqual(new Set(['setCs', 'blockCs']))
  })

  it('is off on production whatever is asked, and off without the switch', async () => {
    vi.stubGlobal('location', { search: '?mosscourse=1', hostname: 'onosendai.tech' })
    host.preview = false
    expect(mossCourseOn()).toBe(false)
    await startMossCourse()
    expect(held.marked).toBe(0)
    host.preview = true
    expect(mossCourseOn()).toBe(true)
    vi.stubGlobal('location', { search: '', hostname: 'localhost' })
    expect(mossCourseOn()).toBe(false)
    vi.stubGlobal('location', { search: '?mosscourse=0', hostname: 'localhost' })
    expect(mossCourseOn()).toBe(false)
    await startMossCourse()
    expect(held.marked).toBe(0)
  })

  it('on a preview with the switch, this device publishes nothing of its own from the first moment, before anything is laid', async () => {
    vi.useFakeTimers()
    try {
      vi.stubGlobal('location', { search: '?mosscourse=1&mossrow=4b', hostname: 'localhost' })
      let sockets = 0
      vi.stubGlobal('WebSocket', class { constructor() { sockets++ } })
      void startMossCourse()
      expect(held.marked).toBe(1)
      // Asked again, it does not start twice.
      void startMossCourse()
      expect(held.marked).toBe(1)
      expect(sockets).toBe(0)
    } finally {
      vi.useRealTimers()
    }
  })
})
