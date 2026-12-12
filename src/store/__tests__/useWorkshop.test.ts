/**
 * useWorkshop.test.ts - edits keep the shard consistent: hand-added vertices
 * never stack, stamped ones may and then move as one point, faces follow
 * their vertices through deletions, every edit undoes, and a shard survives
 * the clipboard.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest'
import { MAX_EXTENT, TICKS_PER_UNIT as T, ticksOf, vertexAt } from 'sno-core/shards'
import { drawIsAuto } from '../../lib/drawAuto'
import { DEFAULT_PALETTE, nextSelection, settleSelection, tapSelection, useWorkshop } from '../useWorkshop'
import { stackedCount } from '../../lib/weld'
import { BUILT_IN, hexAt, snapHex } from 'sno-core/snoPalette'

const w = () => useWorkshop.getState()

/**
 * arkinox's Crucifix, exactly as the workshop exports it. The corpus arm
 * (vertices 24 to 37) is drawn inside single cells: fourteen vertices share
 * six whole positions between them and are told apart only by their ticks.
 * Duplicate used to copy `p` and `c` and drop `t`, which landed those
 * fourteen on six points and left every one of the arm's ten triangles
 * without area, so the copy showed the cross and nothing else.
 */
const CRUCIFIX = "{\"v\":1,\"type\":\"shard\",\"name\":\"Crucifix\",\"unit\":0,\"extent\":15,\"mode\":\"solid\",\"vertices\":[[0,0,0],[-1,0,0],[0,7,0],[-1,7,0],[-1,7,-1],[0,7,-1],[2,7,0],[2,7,-1],[-3,7,0],[-3,7,-1],[-3,8,-1],[-1,8,-1],[0,8,-1],[2,8,-1],[2,8,0],[0,8,0],[-1,8,0],[-3,8,0],[0,0,-1],[-1,0,-1],[0,10,-1],[0,10,0],[-1,10,-1],[-1,10,0],[-3,7,-1],[-2,7,-1],[-2,7,-1],[-3,7,-1],[-3,7,-1],[-2,7,-1],[-1,7,-1],[0,7,-1],[0,6,-1],[-1,6,-1],[-2,7,-1],[-1,7,-1],[-1,7,-1],[-2,7,-1]],\"ticks\":[[60,0,60],[60,0,60],[60,0,60],[60,0,60],[60,0,60],[60,0,60],[60,0,60],[60,0,60],[60,0,60],[60,0,60],[60,0,60],[60,0,60],[60,0,60],[60,0,60],[60,0,60],[60,0,60],[60,0,60],[60,0,60],[60,0,60],[60,0,60],[60,0,60],[60,0,60],[60,0,60],[60,0,60],[108,36,48],[24,60,48],[48,48,48],[108,72,48],[96,60,48],[12,36,48],[60,24,48],[60,24,48],[72,108,48],[48,108,48],[108,36,48],[24,36,48],[0,0,48],[48,24,48]],\"colors\":[[0.9686274509803922,0.5764705882352941,0.10196078431372549],[0.9686274509803922,0.5764705882352941,0.10196078431372549],[0.9686274509803922,0.5764705882352941,0.10196078431372549],[1,0.8352941176470589,0],[1,0.8352941176470589,0],[0.9686274509803922,0.5764705882352941,0.10196078431372549],[0.9686274509803922,0.5764705882352941,0.10196078431372549],[0.9686274509803922,0.5764705882352941,0.10196078431372549],[0.9686274509803922,0.5764705882352941,0.10196078431372549],[0.9686274509803922,0.5764705882352941,0.10196078431372549],[0.9686274509803922,0.5764705882352941,0.10196078431372549],[0.9686274509803922,0.5764705882352941,0.10196078431372549],[0.9686274509803922,0.5764705882352941,0.10196078431372549],[0.9686274509803922,0.5764705882352941,0.10196078431372549],[0.9686274509803922,0.5764705882352941,0.10196078431372549],[0.9686274509803922,0.5764705882352941,0.10196078431372549],[1,0.8352941176470589,0],[1,0.8352941176470589,0],[0.9686274509803922,0.5764705882352941,0.10196078431372549],[0.9686274509803922,0.5764705882352941,0.10196078431372549],[0.9686274509803922,0.5764705882352941,0.10196078431372549],[0.9686274509803922,0.5764705882352941,0.10196078431372549],[0.9686274509803922,0.5764705882352941,0.10196078431372549],[0.9686274509803922,0.5764705882352941,0.10196078431372549],[1,1,1],[1,1,1],[1,1,1],[1,1,1],[1,1,1],[1,1,1],[1,1,1],[1,1,1],[1,1,1],[1,1,1],[1,1,1],[1,1,1],[1,1,1],[1,1,1]],\"faces\":[[1,0,2],[2,3,1],[18,5,4],[19,4,18],[1,19,4],[3,4,1],[2,5,0],[0,18,5],[0,1,19],[0,18,19],[11,13,7],[11,7,5],[11,5,4],[11,4,9],[9,10,11],[3,6,14],[3,14,15],[3,15,16],[3,16,17],[17,8,3],[14,6,7],[7,13,14],[17,9,8],[9,17,10],[11,17,16],[17,11,10],[12,14,13],[14,12,15],[22,21,20],[21,22,23],[23,15,21],[15,23,16],[23,11,16],[11,23,22],[12,22,20],[12,11,22],[21,15,12],[12,20,21],[5,7,6],[6,2,5],[9,8,4],[3,4,8],[28,24,27],[27,25,29],[24,29,27],[25,29,26],[29,26,37],[26,34,37],[37,36,34],[34,36,35],[35,36,33],[35,30,33]]}"

/** A square of two triangles, plus a fifth vertex standing on vertex 0's point (a stamp's own corner). */
const QUAD = JSON.stringify({ v: 1, type: 'shard', name: 'q', unit: 0, extent: 15, mode: 'solid', vertices: [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 0, 0]], ticks: [[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]], colors: [[1, 1, 1], [1, 1, 1], [1, 1, 1], [1, 1, 1], [1, 1, 1]], faces: [[0, 1, 2], [0, 2, 3]] })

describe('workshop', () => {
  beforeEach(() => {
    useWorkshop.setState({ shards: [], currentId: null, selection: [], selectedFaces: [], facePick: [], palette: [...DEFAULT_PALETTE], level: 0, color: [0, 0.9, 1], past: [], future: [], aim: null, notice: null, tool: 'stamp', stampKind: 'block', stampSize: 1, stampFacing: 0 })
    w().create('t')
  })

  it('selecting a face selects its corners, every vertex on their points, and selecting it again lets them go (2026-10-10)', () => {
    const id = w().importText(QUAD)
    expect(id).not.toBeNull()
    w().select(id!)
    w().selectFace(0)
    // Corners 0, 1, 2, and vertex 4, which stands on corner 0's point.
    expect(w().selection).toEqual([0, 1, 2, 4])
    expect(w().selectedFaces).toEqual([0])
    // The second face adds its own corner; the shared ones are already in hand. Both stay in hand.
    w().selectFace(1)
    expect(w().selection).toEqual([0, 1, 2, 3, 4])
    expect(w().selectedFaces).toEqual([0, 1])
    // A face in hand tapped again lets go of it, and of the corner only it stood on.
    w().selectFace(1)
    expect(w().selection).toEqual([0, 1, 2, 4])
    expect(w().selectedFaces).toEqual([0])
    // The last one out takes every corner with it.
    w().selectFace(0)
    expect(w().selection).toEqual([])
    expect(w().selectedFaces).toEqual([])
    // Then the pad moves what is selected: a face's corners, one unit along X.
    w().selectFace(0)
    const before = w().current()!.vertices.map((v) => ticksOf(v))
    w().moveSelected(0, T)
    const after = w().current()!.vertices.map((v) => ticksOf(v))
    for (const i of [0, 1, 2, 4]) expect(after[i][0] - before[i][0]).toBe(T)
    expect(after[3]).toEqual(before[3])
  })

  it('duplicating the crucifix keeps all 38 vertices, ticks and all, and no face loses its area', () => {
    const id = w().importText(CRUCIFIX)
    expect(id).not.toBeNull()
    const src = w().shards.find((s) => s.id === id)!
    expect(src.vertices).toHaveLength(38)
    // Fourteen arm vertices on five whole positions: the ticks are the only
    // thing keeping them apart, which is what made this bug invisible on the
    // cross and total on the arm.
    const arm = src.vertices.slice(24)
    expect(new Set(arm.map((v) => v.p.join(','))).size).toBe(6)
    expect(new Set(arm.map((v) => ticksOf(v).join(','))).size).toBe(14)

    const copyId = w().duplicate(id!)
    const copy = w().shards.find((s) => s.id === copyId)!
    expect(copy.vertices).toEqual(src.vertices)
    expect(copy.vertices).not.toBe(src.vertices)
    expect(copy.vertices[24]).not.toBe(src.vertices[24])
    for (const [a, b, c] of copy.faces) {
      const at = (i: number): string => ticksOf(copy.vertices[i]).join(',')
      expect(new Set([at(a), at(b), at(c)]).size, `face ${a},${b},${c} has corners on top of each other`).toBe(3)
    }
  })

  it('taking a found shard into the stash keeps its sub-unit vertices too', () => {
    const id = w().importText(CRUCIFIX)!
    const found = w().shards.find((s) => s.id === id)!
    const takenId = w().importShard(found)
    const taken = w().shards.find((s) => s.id === takenId)!
    expect(taken.vertices).toEqual(found.vertices)
    expect(taken.id).not.toBe(found.id)
  })

  it('starts a new shard at POINTS, its DRAW automatic, with the stamp tool (owner, 2026-12-11: "the workshop should default to POINTS")', () => {
    expect(w().current()!.mode).toBe('points')
    expect(drawIsAuto(w().current()!)).toBe(true)
    expect(w().tool).toBe('stamp')
  })

  it('adds vertices at the level, never twice on one point by hand, and selects them', () => {
    w().setLevel(2 * T)
    w().addVertex([T, 2 * T, 3 * T])
    w().addVertex([T, 2 * T, 3 * T])
    expect(w().current()!.vertices).toHaveLength(1)
    expect(ticksOf(w().current()!.vertices[0])).toEqual([T, 2 * T, 3 * T])
    expect(w().selection).toEqual([0])
    w().addVertex([9 * T, 0, 0])
    expect(w().current()!.vertices).toHaveLength(1)
  })

  it('nudges the selection, may land on another vertex, and never leaves the grid', () => {
    w().addVertex([0, 0, 0]); w().addVertex([T, 0, 0])
    w().selectVertex(0)
    w().moveSelected(1, T)
    expect(ticksOf(w().current()!.vertices[0])).toEqual([0, T, 0])
    w().moveSelected(1, -T); w().moveSelected(0, T)
    expect(ticksOf(w().current()!.vertices[0])).toEqual([T, 0, 0])
    w().selectVertex(1)
    for (let i = 0; i < 20; i++) w().moveSelected(0, T)
    expect(ticksOf(w().current()!.vertices[1])[0]).toBe(8 * T)
  })

  it('stamps a shape: an automatic DRAW goes to SOLID with its faces, silently; LINES picked by hand stays', () => {
    w().placeStamp([0, 0, 0])
    const s = w().current()!
    expect(s.vertices).toHaveLength(8)
    expect(s.faces).toHaveLength(12)
    expect(s.mode).toBe('solid')
    // The old "Switched to SOLID so the faces show" line is gone: nothing is said.
    expect(w().notice).toBeNull()
    // LINES on purpose: the next stamp respects it.
    w().setMode('lines')
    w().placeStamp([3, 0, 0])
    expect(w().current()!.mode).toBe('lines')
    expect(w().current()!.vertices).toHaveLength(16)
  })

  it('a ring has no faces: an automatic DRAW draws its points as LINES, and nothing is said', () => {
    w().setStampKind('ring')
    w().placeStamp([0, 0, 0])
    expect(w().current()!.faces).toHaveLength(0)
    expect(w().current()!.mode).toBe('lines')
    expect(w().notice).toBeNull()
  })

  it('moves, colors and deletes every vertex on the selected point together', () => {
    w().placeStamp([0, 0, 0])
    w().setColor([1, 0, 0])
    w().placeStamp([T, 0, 0])
    const s = w().current()!
    const shared = s.vertices.map((v, i) => (ticksOf(v).join() === `${T},0,0` ? i : -1)).filter((i) => i >= 0)
    expect(shared).toHaveLength(2)
    w().selectVertex(shared[0])
    // Off to a free point: landing on the blocks' top corners would join those too.
    w().moveSelected(2, -T)
    for (const i of shared) expect(ticksOf(w().current()!.vertices[i])).toEqual([T, 0, -T])
    w().colorSelected([0, 1, 0])
    for (const i of shared) expect(w().current()!.vertices[i].c).toEqual([0, 1, 0])
    const facesBefore = w().current()!.faces.length
    w().deleteSelected()
    const after = w().current()!
    expect(after.vertices).toHaveLength(14)
    expect(after.faces.length).toBeLessThan(facesBefore)
    for (const f of after.faces) for (const i of f) expect(i).toBeLessThan(14)
    expect(w().selection).toEqual([])
  })

  it('selects many points: tap toggles, a box replaces, whole points always', () => {
    w().placeStamp([0, 0, 0])          // a block: 8 corners
    w().addVertex([5 * T, 0, 5 * T])
    const s = w().current()!
    const corner = 0
    const cornerKey = ticksOf(s.vertices[0]).join()
    w().selectVertex(null)
    w().toggleVertex(corner); w().toggleVertex(s.vertices.length - 1)
    expect(new Set(w().selection.map((i) => ticksOf(s.vertices[i]).join()))).toEqual(new Set([cornerKey, `${5 * T},0,${5 * T}`]))
    w().toggleVertex(corner)
    expect(w().selection.map((i) => ticksOf(s.vertices[i]).join())).toEqual([`${5 * T},0,${5 * T}`])
    w().setSelection([corner])
    expect(w().selection).toEqual([corner])
  })

  it('nudges, colors and deletes a whole selection at once, refusing a move that would leave the grid', () => {
    w().addVertex([0, 0, 0]); w().addVertex([8 * T, 0, 0]); w().addVertex([3 * T, 0, 3 * T])
    w().setSelection([0, 1, 2])
    w().moveSelected(0, T)               // 8 -> 9 is off the grid: nothing moves
    expect(w().current()!.vertices.map((v) => ticksOf(v)[0])).toEqual([0, 8 * T, 3 * T])
    w().moveSelected(2, T)
    expect(w().current()!.vertices.map((v) => ticksOf(v)[2])).toEqual([T, T, 4 * T])
    w().colorSelected([1, 0, 0])
    expect(w().current()!.vertices.every((v) => v.c.join() === '1,0,0')).toBe(true)
    w().setSelection([0, 2]); w().deleteSelected()
    expect(w().current()!.vertices.map((v) => ticksOf(v).join())).toEqual([`${8 * T},0,${T}`])
    expect(w().selection).toEqual([])
  })

  it('CONNECTED grows the selection along faces and shared points, and no further', () => {
    w().placeStamp([0, 0, 0])            // one block, 8 corners joined by faces
    w().placeStamp([5 * T, 0, 5 * T])    // another, apart
    w().addVertex([-4 * T, 0, -4 * T])   // a lone point
    const s = w().current()!
    const a = 0
    w().setSelection([a]); w().selectConnected()
    const points = new Set(w().selection.map((i) => ticksOf(s.vertices[i]).join()))
    expect(points.size).toBe(8)
    expect(points.has(`${5 * T},0,${5 * T}`)).toBe(false)
    expect(points.has(`${-4 * T},0,${-4 * T}`)).toBe(false)
    w().setSelection([s.vertices.length - 1]); w().selectConnected()
    expect(w().selection).toEqual([s.vertices.length - 1])
  })

  it('keeps a grid scale per shard, never below what its points need, and carries it in the payload', () => {
    w().addVertex([5 * T, 0, 0])
    expect(w().current()!.extent).toBe(8)
    w().setExtent(3)
    expect(w().current()!.extent).toBe(5)        // the point at x=5 holds it
    w().setExtent(999)
    expect(w().current()!.extent).toBe(999)      // no cap at 64 any more (arkinox, 2026-10-31)
    w().setExtent(MAX_EXTENT * 2)
    expect(w().current()!.extent).toBe(MAX_EXTENT) // held at the position bound
    w().setLevel(50 * T); expect(w().level).toBe(50 * T)
    w().setExtent(6)
    expect(w().level).toBe(6 * T)                // the level follows the grid down
    expect(w().addVertex([7 * T, 0, 0]), 'outside the grid').toBeUndefined()
    expect(w().current()!.vertices).toHaveLength(1)
    const text = w().exportCurrent()!
    expect(JSON.parse(text).extent).toBe(6)
    const id = w().importText(text)!
    expect(w().shards.find((s) => s.id === id)!.extent).toBe(6)
    expect(w().importText(JSON.stringify({ ...JSON.parse(text), extent: undefined }))).not.toBeNull()
    expect(w().current()!.extent).toBe(8)        // an older payload lands on the default
  })

  it('FILL on a selection: a flat set becomes one polygon, a solid set its hull, repeats are skipped', () => {
    w().setTool('add')
    for (const p of [[0, 0, 0], [2 * T, 0, 0], [2 * T, 0, 2 * T], [0, 0, 2 * T]] as Array<[number, number, number]>) w().addVertex(p)
    w().setSelection([0, 1, 2, 3])
    w().fillSelection()
    expect(w().current()!.faces).toHaveLength(2)
    expect(w().notice).toMatch(/2 faces across 4 points/)
    w().fillSelection()
    expect(w().current()!.faces).toHaveLength(2)
    expect(w().notice).toMatch(/already there/)
    w().clearShard()
    w().placeStamp([0, 0, 0])
    const block = w().current()!
    // The corners only, as points, on a fresh shard: their hull is the block back.
    w().clearShard()
    for (const v of block.vertices) w().addVertex(v.p)
    expect(w().current()!.faces).toHaveLength(0)
    w().setSelection(w().current()!.vertices.map((_, i) => i))
    w().fillSelection()
    expect(w().current()!.faces).toHaveLength(12)
    expect(w().notice).toMatch(/12 faces around 8 points/)
    w().setSelection([0, 1]); w().fillSelection()
    expect(w().notice).toMatch(/three or more/)
  })

  it('snaps by division: a third of a unit is 40 ticks, and changing the division moves nothing already placed', () => {
    w().setDivision(3)
    expect(w().step()).toBe(40)
    w().addVertex([40, 0, 80])
    w().setDivision(4)
    expect(w().step()).toBe(30)
    w().addVertex([30, 0, 0])
    w().setSelection([0]); w().moveSelected(0, w().step())
    expect(w().current()!.vertices.map((v) => ticksOf(v))).toEqual([[70, 0, 80], [30, 0, 0]])
    w().setDivision(1)
    expect(w().current()!.vertices.map((v) => ticksOf(v))).toEqual([[70, 0, 80], [30, 0, 0]])
    // The wire is the published frame, whose Z is the negative of this
    // client's (DECK-0003 §2), so a vertex 80 ticks forward goes out 80 back:
    // one whole unit less, with 40 ticks of remainder.
    const wire = JSON.parse(w().exportCurrent()!)
    expect(wire.v).toBe(2)
    expect(wire.vertices).toEqual([[0, 0, -1], [0, 0, 0]])
    expect(wire.ticks).toEqual([[70, 0, 40], [30, 0, 0]])
  })

  it('colors a selected face\'s corners when no point is selected', () => {
    w().placeStamp([0, 0, 0])
    const s = w().current()!
    w().selectVertex(null)
    w().selectFace(0)
    w().colorSelected([1, 0, 0])
    const corners = new Set(s.faces[0])
    s.vertices.forEach((_, i) => expect(w().current()!.vertices[i].c.join(), `vertex ${i}`).toBe(corners.has(i) ? '1,0,0' : s.vertices[i].c.join()))
    expect(w().selectedFaces).toEqual([0])
  })

  it('turns the selection a quarter turn about the middle of its extent, on the grid, and refuses a turn off it', () => {
    // An L: three along x, one up z. Its extent's middle snaps to (T, T).
    for (const p of [[0, 0, 0], [T, 0, 0], [2 * T, 0, 0], [0, 0, T]] as Array<[number, number, number]>) w().addVertex(p)
    w().setSelection([0, 1, 2, 3])
    w().rotateSelected(1)
    const after = w().current()!.vertices.map((v) => ticksOf(v).join())
    expect(new Set(after)).toEqual(new Set([`0,0,${2 * T}`, `0,0,${T}`, '0,0,0', `${T},0,${2 * T}`]))
    for (const v of w().current()!.vertices) for (const c of ticksOf(v)) expect(c % T).toBe(0)
    w().rotateSelected(-1)
    expect(new Set(w().current()!.vertices.map((v) => ticksOf(v).join()))).toEqual(new Set(['0,0,0', `${T},0,0`, `${2 * T},0,0`, `0,0,${T}`]))
    // A square turns in place.
    w().clearShard()
    for (const p of [[0, 0, 0], [2 * T, 0, 0], [2 * T, 0, 2 * T], [0, 0, 2 * T]] as Array<[number, number, number]>) w().addVertex(p)
    w().setSelection([0, 1, 2, 3])
    const before = new Set(w().current()!.vertices.map((v) => ticksOf(v).join()))
    w().rotateSelected(1)
    expect(new Set(w().current()!.vertices.map((v) => ticksOf(v).join()))).toEqual(before)
    // At the grid's edge a turn that would leave it is refused whole.
    w().clearShard()
    for (const p of [[8 * T, 0, 0], [8 * T, 0, 3 * T]] as Array<[number, number, number]>) w().addVertex(p)
    w().setSelection([0, 1])
    w().rotateSelected(1)
    expect(w().notice).toMatch(/off the grid/)
    expect(w().current()!.vertices.map((v) => ticksOf(v).join())).toEqual([`${8 * T},0,0`, `${8 * T},0,${3 * T}`])
  })

  it('turns an odd shape in place, and a mixed one about one remembered point', () => {
    // Three wide: the middle is half a unit off the grid on both axes, and a
    // turn about exactly that keeps every corner on the grid.
    w().clearShard()
    for (const p of [[0, 0, 0], [3 * T, 0, 0], [3 * T, 0, 3 * T], [0, 0, 3 * T], [T, 0, 0]] as Array<[number, number, number]>) w().addVertex(p)
    w().setSelection([0, 1, 2, 3, 4])
    const pts = (): Set<string> => new Set(w().current()!.vertices.map((v) => ticksOf(v).join()))
    w().rotateSelected(1)
    expect(pts()).toEqual(new Set(['0,0,0', `${3 * T},0,0`, `${3 * T},0,${3 * T}`, `0,0,${3 * T}`, `0,0,${2 * T}`]))
    expect(w().turnPivot?.at).toEqual([1.5 * T, 1.5 * T])
    // Two by three: no turn keeps it still, so the same point serves every
    // turn and four of them bring it home.
    w().clearShard()
    for (const p of [[0, 0, 0], [2 * T, 0, 0], [2 * T, 0, 3 * T], [0, 0, 3 * T]] as Array<[number, number, number]>) w().addVertex(p)
    w().setSelection([0, 1, 2, 3])
    const home = pts()
    const pivots = new Set<string>()
    for (let i = 0; i < 4; i++) {
      w().rotateSelected(1)
      pivots.add(w().turnPivot!.at.join())
      for (const v of w().current()!.vertices) for (const c of ticksOf(v)) expect(Math.abs(c % T)).toBe(0)
    }
    expect(pivots.size).toBe(1)
    expect(pts()).toEqual(home)
    // A move in between forgets the point.
    w().moveSelected(0, T)
    expect(w().turnPivot).toBeNull()
  })

  it('taking FACE drops the selection, so its own panel can appear', () => {
    w().setTool('add')
    w().addVertex([0, 0, 0])
    expect(w().selection).toHaveLength(1)
    w().setTool('face')
    // The face panel only shows with nothing else selected, so a point still
    // held from SELECT hid FILL behind it.
    expect(w().selection).toEqual([])
    w().setTool('select')
    w().selectVertex(0)
    expect(w().selection).toHaveLength(1)
    w().setTool('stamp')
    expect(w().selection).toHaveLength(1)
  })

  it('CUT takes the points out and holds them; PASTE puts them back exactly where they were', () => {
    w().clearShard()
    w().setTool('add')
    w().addVertex([0, 3 * T, 0]); w().addVertex([T, 3 * T, 0]); w().addVertex([T, 4 * T, 0])
    w().setSelection([0, 1, 2])
    w().cutSelection()
    expect(w().current()!.vertices).toHaveLength(0)
    expect(w().clip!.points).toHaveLength(3)

    // The grid has moved two units up, and PASTE ignores it: the points go
    // back on the exact ticks they were taken from.
    w().setLevel(2 * T)
    w().pasteClip()
    const back = w().current()!.vertices.map((v) => ticksOf(v))
    expect(back).toEqual([[0, 3 * T, 0], [T, 3 * T, 0], [T, 4 * T, 0]])
    expect(w().selection).toEqual([0, 1, 2])
  })

  it('PASTE FLOOR rests the same shape on the working plane instead', () => {
    w().clearShard()
    w().setTool('add')
    w().addVertex([0, 3 * T, 0]); w().addVertex([T, 3 * T, 0]); w().addVertex([T, 4 * T, 0])
    w().setSelection([0, 1, 2])
    w().cutSelection()
    w().setLevel(2 * T)
    w().pasteClip('floor')
    const back = w().current()!.vertices.map((v) => ticksOf(v))
    // The lowest of the three rests on the level; the shape keeps its form.
    expect(back.map((p) => p[1]).sort((a, b) => a - b)).toEqual([2 * T, 2 * T, 3 * T])
    expect(back.map((p) => [p[0], p[2]])).toEqual([[0, 0], [T, 0], [T, 0]])
  })

  it('PASTE onto a vertical plane rests the points on it along that plane\'s own axis', () => {
    w().clearShard()
    w().setTool('add')
    w().addVertex([0, 0, 0]); w().addVertex([2 * T, 0, 0])
    w().setSelection([0, 1])
    w().cutSelection()
    w().setPlane(0)
    w().setLevel(5 * T)
    w().pasteClip('floor')
    const xs = w().current()!.vertices.map((v) => ticksOf(v)[0]).sort((a, b) => a - b)
    // The pair was two units apart along X and stays two apart, resting at 5.
    expect(xs).toEqual([5 * T, 7 * T])
  })

  it('DUPLICATE copies where the points stand, keeps the faces, and selects only the copy', () => {
    w().clearShard()
    w().setTool('add')
    w().addVertex([0, 0, 0]); w().addVertex([T, 0, 0]); w().addVertex([0, 0, T])
    w().setSelection([0, 1, 2])
    w().fillSelection()
    const faces = w().current()!.faces.length
    expect(faces).toBeGreaterThan(0)

    w().setSelection([0, 1, 2])
    w().duplicateSelection()
    const s = w().current()!
    expect(s.vertices).toHaveLength(6)
    expect(s.faces).toHaveLength(faces * 2)
    // The copy stands exactly on its original, and it alone is selected: the
    // selection is not widened to the points it shares its place with, or the
    // nudges could never carry the copy off.
    const pts = s.vertices.map((v) => ticksOf(v))
    expect(pts.slice(3)).toEqual(pts.slice(0, 3))
    expect(w().selection).toEqual([3, 4, 5])
    w().moveSelected(1, T)
    const after = w().current()!.vertices.map((v) => ticksOf(v))
    expect(after.slice(0, 3)).toEqual(pts.slice(0, 3))
    expect(after.slice(3).map((p) => p[1])).toEqual([T, T, T])
    // Its face points at the copy's own vertices, not the original's.
    expect(s.faces[s.faces.length - 1].every((i) => i >= 3)).toBe(true)
  })

  it('a turn happens in the working plane: on the +X grid the points keep their X', () => {
    w().clearShard()
    w().setTool('add')
    w().addVertex([3 * T, 0, 0]); w().addVertex([3 * T, 0, 2 * T])
    w().setPlane(0)
    w().setSelection([0, 1])
    w().rotateSelected(1)
    const pts = w().current()!.vertices.map((v) => ticksOf(v))
    expect(pts.every((p) => p[0] === 3 * T)).toBe(true)
    // The pair lay along Z and now lies along Y: it turned inside the plane.
    expect(new Set(pts.map((p) => p[2])).size).toBe(1)
    expect(new Set(pts.map((p) => p[1])).size).toBe(2)
  })

  it('a turn on the floor is what it always was: about the vertical, Y untouched', () => {
    w().clearShard()
    w().setTool('add')
    w().addVertex([0, 5 * T, 0]); w().addVertex([2 * T, 5 * T, 0])
    w().setPlane(1)
    w().setSelection([0, 1])
    w().rotateSelected(1)
    const pts = w().current()!.vertices.map((v) => ticksOf(v))
    expect(pts.every((p) => p[1] === 5 * T)).toBe(true)
    expect(new Set(pts.map((p) => p[0])).size).toBe(1)
    expect(new Set(pts.map((p) => p[2])).size).toBe(2)
  })

  it('opens holding VIEW, the tool that builds nothing', () => {
    w().setTool('stamp')
    w().closeWorkshop()
    w().openWorkshop()
    expect(w().tool).toBe('view')
  })

  it('stamps on the working plane: a block on the +X grid is one unit thick along X', () => {
    w().clearShard()
    w().setTool('stamp'); w().setStampKind('block'); w().setStampSize(1)
    w().setPlane(0)
    w().placeStamp([0, 0, 0])
    const xs = new Set(w().current()!.vertices.map((v) => ticksOf(v)[0]))
    expect(xs).toEqual(new Set([0, T]))
    w().setPlane(1)
    expect(w().plane).toBe(1)
  })

  it('fills a loop of picked corners, closing on the first pick or by FILL', () => {
    w().setTool('add')
    w().addVertex([0, 0, 0]); w().addVertex([2, 0, 0]); w().addVertex([2, 0, 2]); w().addVertex([0, 0, 2])
    w().setTool('face')
    w().pickForFace(0); w().pickForFace(1); w().pickForFace(2); w().pickForFace(3)
    expect(w().facePick).toEqual([0, 1, 2, 3])
    w().pickForFace(0)
    expect(w().current()!.faces).toHaveLength(2)
    expect(w().current()!.mode).toBe('solid')
    expect(w().facePick).toEqual([])
    // The same loop again adds nothing.
    w().pickForFace(0); w().pickForFace(1); w().pickForFace(2); w().pickForFace(3); w().fill()
    expect(w().current()!.faces).toHaveLength(2)
    // A second pick of a corner unpicks it; CANCEL drops the rest.
    w().pickForFace(0); w().pickForFace(1); w().pickForFace(2); w().pickForFace(1)
    expect(w().facePick).toEqual([0, 2])
    w().clearFacePick()
    expect(w().facePick).toEqual([])
  })

  it('refuses a fill that is not a polygon and keeps the picks', () => {
    w().setTool('add')
    w().addVertex([0, 0, 0]); w().addVertex([1, 0, 0]); w().addVertex([2, 0, 0])
    w().setTool('face')
    w().pickForFace(0); w().pickForFace(1); w().pickForFace(2)
    w().fill()
    expect(w().current()!.faces).toHaveLength(0)
    expect(w().facePick).toHaveLength(3)
    expect(w().notice).toMatch(/corners/)
  })

  it('undoes and redoes every edit, and switching shards forgets the history', () => {
    w().placeStamp([0, 0, 0])
    w().colorAll([1, 0, 0])
    w().setUnit(3)
    expect(w().current()!.unit).toBe(3)
    w().undo()
    expect(w().current()!.unit).toBe(0)
    expect(w().current()!.vertices[0].c).toEqual([1, 0, 0])
    w().undo()
    expect(w().current()!.vertices[0].c).toEqual([0, 0.9, 1])
    w().undo()
    expect(w().current()!.vertices).toHaveLength(0)
    expect(w().current()!.mode).toBe('points')
    w().undo()
    expect(w().current()!.vertices).toHaveLength(0)
    w().redo(); w().redo(); w().redo()
    expect(w().current()!.unit).toBe(3)
    expect(w().current()!.vertices).toHaveLength(8)
    w().redo()
    expect(w().current()!.unit).toBe(3)
    w().undo()
    w().placeStamp([2, 0, 2])
    w().redo()
    expect(w().current()!.unit).toBe(0)
    const other = w().create('u')
    expect(w().past).toEqual([])
    w().select(other); w().undo()
    expect(w().current()!.id).toBe(other)
  })

  it('colors the selection or everything', () => {
    w().addVertex([0, 0, 0]); w().addVertex([1, 0, 0])
    w().selectVertex(1); w().colorSelected([1, 0, 0])
    expect(w().current()!.vertices[1].c).toEqual([1, 0, 0])
    expect(w().current()!.vertices[0].c).not.toEqual([1, 0, 0])
    w().colorAll([0, 1, 0])
    expect(w().current()!.vertices.every((v) => v.c.join() === '0,1,0')).toBe(true)
  })

  it('a paste past 512 vertices is allowed: the format sets no ceiling (DECK-0003 §1.8, 2026-09-24)', () => {
    const T2 = 1
    const fillTo = (n: number): void => {
      const cur = w().current()!
      const vertices = Array.from({ length: n }, (_, i) => vertexAt([i * T2 - 300, 0, 0], [0, 0.9, 1]))
      useWorkshop.setState({ shards: w().shards.map((x) => (x.id === cur.id ? { ...x, vertices, faces: [] } : x)) })
    }
    const square = { points: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]].map((at) => ({ at: at as [number, number, number], c: [1, 1, 1] as [number, number, number] })), faces: [], parts: [] }

    fillTo(510)
    useWorkshop.setState({ clip: square, notice: null })
    w().pasteClip()
    expect(w().current()!.vertices).toHaveLength(514)
    expect(w().notice).not.toMatch(/No room/)

    fillTo(2000)
    useWorkshop.setState({ clip: square, notice: null })
    w().pasteClip()
    expect(w().current()!.vertices).toHaveLength(2004)
  })

  it('COPY holds the selection and leaves the shard alone; PASTE then adds it; CLEAR lets it go', () => {
    w().placeStamp([0, 0, 0])
    const before = w().current()!.vertices.length
    w().selectVertex(0)
    w().selectConnected()
    expect(w().selection.length).toBe(before)
    w().copySelection()
    expect(w().clip?.points).toHaveLength(before)
    expect(w().current()!.vertices).toHaveLength(before)
    w().selectVertex(null)
    w().pasteClip('exact')
    expect(w().current()!.vertices).toHaveLength(before * 2)
    w().clearClip()
    expect(w().clip).toBeNull()
  })

  it('duplicates as an independent copy and removes', () => {
    w().addVertex([0, 0, 0])
    const src = w().currentId!
    const copy = w().duplicate(src)
    expect(copy).not.toBe(src)
    w().addVertex([1, 1, 1])
    expect(w().shards.find((s) => s.id === src)!.vertices).toHaveLength(1)
    expect(w().shards.find((s) => s.id === copy)!.vertices).toHaveLength(2)
    w().remove(copy)
    expect(w().shards.map((s) => s.id)).toEqual([src])
    expect(w().currentId).toBe(src)
  })

  it('exports wire form and imports it as a new shard; garbage is refused', () => {
    w().setStampKind('pyramid'); w().placeStamp([0, 0, 0]); w().setUnit(5)
    const text = w().exportCurrent()!
    const before = w().currentId
    const id = w().importText(text)!
    expect(id).not.toBe(before)
    expect(w().currentId).toBe(id)
    const s = w().current()!
    expect(s.vertices).toHaveLength(5)
    expect(s.faces).toHaveLength(6)
    expect(s.unit).toBe(5)
    expect(s.mode).toBe('solid')
    expect(w().importText('not json')).toBeNull()
    expect(w().importText('{"v":1,"type":"note"}')).toBeNull()
    expect(w().shards).toHaveLength(2)
    // A found shard copies in as a model, renamed if the name is taken.
    const found = w().importShard(s)
    expect(found).not.toBe(id)
    expect(w().shards).toHaveLength(3)
    expect(w().shards.find((x) => x.id === found)!.name).toBe(`${s.name} copy`)
  })

  it('stamps past 512 vertices: the format sets no ceiling (DECK-0003 §1.8, 2026-09-24)', () => {
    w().setStampSize(4)
    for (let i = 0; i < 70; i++) w().placeStamp([(i % 5) * 3 - 6, 0, (Math.floor(i / 5) % 5) * 3 - 6])
    const n = w().current()!.vertices.length
    expect(n).toBeGreaterThan(512)
    expect(w().notice ?? '').not.toMatch(/No room/)
  })
})

/**
 * Selection on a phone (arkinox, 2026-10-10, decision A): boxes add, nothing
 * deselects by itself, and INVERT turns every tap and box into a take-away.
 */
describe('selection under INVERT', () => {
  /** Two placed objects and no points of its own, as snocrash builds a wall of columns. */
  const PARTS = JSON.stringify({ v: 2, name: 'wall', unit: 0, extent: 10, mode: 'solid', vertices: [], ticks: [], colors: [], refs: [['a', '33331:e8ed3798c6ffebffa08501ac39e271662bfd160f688f94c45d692d8767dd345a:fce13d24']], parts: [[0, 0, 0, 0, 0, 0, 0, 0], [0, 480, 0, 0, 0, 0, 0, 0]], faces: [] })
  beforeEach(() => {
    useWorkshop.setState({ shards: [], currentId: null, selection: [], partSel: [], selectedFaces: [], facePick: [], invert: false, past: [], future: [], aim: null, notice: null, tool: 'select' })
  })
  const open = (payload: string): void => { const id = w().importText(payload); expect(id).not.toBeNull(); w().select(id!) }

  it('nextSelection adds what a box holds, or takes it out under INVERT, sorted and deduped', () => {
    expect(nextSelection([], [3, 1, 3], false)).toEqual([1, 3])
    expect(nextSelection([2, 5], [1, 5], false)).toEqual([1, 2, 5])
    expect(nextSelection([5, 2, 5], [], false)).toEqual([2, 5])
    expect(nextSelection([1, 2, 3, 5], [2, 5, 9], true)).toEqual([1, 3])
    expect(nextSelection([], [1], true)).toEqual([])
    expect(nextSelection([4, 1, 1], [], true)).toEqual([1, 4])
    // Pure: neither argument is touched.
    const base = [3, 1]
    const inside = [2]
    nextSelection(base, inside, false)
    expect(base).toEqual([3, 1])
    expect(inside).toEqual([2])
  })

  it('a point tapped under INVERT comes out whole, and a tap never adds', () => {
    open(QUAD)
    w().setSelection([0, 1, 2, 3])
    expect(w().selection).toEqual([0, 1, 2, 3, 4])
    w().setInvert(true)
    // Vertex 4 stands on vertex 0's point: the whole point goes.
    w().toggleVertex(0)
    expect(w().selection).toEqual([1, 2, 3])
    // Not in hand: left alone, not added.
    w().toggleVertex(0)
    expect(w().selection).toEqual([1, 2, 3])
    w().toggleVertex(4)
    expect(w().selection).toEqual([1, 2, 3])
    // Off INVERT the tap adds again.
    w().setInvert(false)
    w().toggleVertex(0)
    expect(w().selection).toEqual([0, 1, 2, 3, 4])
  })

  it('a face tapped under INVERT loses its corners and selects no face', () => {
    open(QUAD)
    w().setSelection([0, 1, 2, 3])
    w().setInvert(true)
    // Face 1 is corners 0, 2, 3, and vertex 4 on corner 0's point.
    w().selectFace(1)
    expect(w().selection).toEqual([1])
    expect(w().selectedFaces).toEqual([])
    // Nothing of it in hand any more: nothing is added, and no face is selected.
    w().selectFace(1)
    expect(w().selection).toEqual([1])
    expect(w().selectedFaces).toEqual([])
    // A face only partly in hand still loses what it had.
    w().setInvert(false)
    w().selectFace(0)
    expect(w().selection).toEqual([0, 1, 2, 4])
    expect(w().selectedFaces).toEqual([0])
    w().setInvert(true)
    w().toggleVertex(1)
    w().selectFace(0)
    expect(w().selection).toEqual([])
    expect(w().selectedFaces).toEqual([])
  })

  it('a placed object tapped under INVERT comes out and never goes in', () => {
    open(PARTS)
    w().togglePart(0); w().togglePart(1)
    expect(w().partSel).toEqual([0, 1])
    w().setInvert(true)
    w().togglePart(0)
    expect(w().partSel).toEqual([1])
    w().togglePart(0)
    expect(w().partSel).toEqual([1])
    w().setInvert(false)
    w().togglePart(0)
    expect(w().partSel).toEqual([0, 1])
  })

  it('INVERT goes off with the tool', () => {
    w().setInvert(true)
    expect(w().invert).toBe(true)
    w().setTool('face')
    expect(w().invert).toBe(false)
    w().setInvert(true)
    w().setTool('select')
    expect(w().invert).toBe(false)
    w().setInvert(true)
    w().setTool('view')
    expect(w().invert).toBe(false)
  })
})

describe('faces and palette', () => {
  beforeEach(() => {
    useWorkshop.setState({ shards: [], currentId: null, selection: [], selectedFaces: [], facePick: [], palette: [...DEFAULT_PALETTE], past: [], future: [], tool: 'stamp', stampKind: 'block', stampSize: 1, stampFacing: 0, color: [0, 0.9, 1] })
    w().create('t')
    w().placeStamp([0, 0, 0])
    w().setTool('face')
  })

  it('selects a tapped face with its corners, and DELETE FACE removes just that face, undoably', () => {
    const before = w().current()!.faces.length
    w().selectVertex(0)
    w().selectFace(3)
    // The face's corners join the selection so the pad can move the face
    // (2026-10-10); a point already in hand stays, as with point taps.
    const corners = w().current()!.faces[3]
    expect(w().selection).toEqual(expect.arrayContaining([0, ...corners]))
    expect(w().selectedFaces).toEqual([3])
    const gone = w().current()!.faces[3]
    w().deleteSelectedFace()
    expect(w().selectedFaces).toEqual([])
    expect(w().current()!.faces).toHaveLength(before - 1)
    expect(w().current()!.faces).not.toContainEqual(gone)
    w().undo()
    expect(w().current()!.faces).toHaveLength(before)
  })

  it('drops the face when a point is selected, a corner picked, or the tool changes', () => {
    w().selectFace(0); w().selectVertex(1); expect(w().selectedFaces).toEqual([])
    w().selectFace(0); w().pickForFace(2); expect(w().selectedFaces).toEqual([])
    w().clearFacePick()
    w().selectFace(0); w().setTool('select'); expect(w().selectedFaces).toEqual([])
  })

  it('remembers a picked color at the front once, moves a repeat forward, ignores junk, forgets on request', () => {
    // Everything remembered is snapped into the SNO palette first, so the
    // swatch row can only ever hold colours an object can actually carry.
    const near = snapHex(BUILT_IN, '#123456') as string
    w().rememberColor('#123456')
    expect(w().palette[0]).toBe(near)
    expect(w().palette).toHaveLength(DEFAULT_PALETTE.length + 1)
    w().rememberColor('#FFFFFF')
    expect(w().palette[0]).toBe('#ffffff')
    expect(w().palette.filter((h) => h === '#ffffff')).toHaveLength(1)
    w().rememberColor('nonsense')
    expect(w().palette).toHaveLength(DEFAULT_PALETTE.length + 1)
    w().forgetColor(near)
    expect(w().palette).not.toContain(near)
  })

  it('every swatch it starts with is a colour the wire can carry', () => {
    for (const hex of DEFAULT_PALETTE) expect(snapHex(BUILT_IN, hex)).toBe(hex)
    expect(snapHex(BUILT_IN, 'nonsense')).toBeNull()
  })

  it('keeps 24 colors, the oldest falling off the end', () => {
    // Snapping collapses near neighbours, so walk the SNO palette by index to
    // get thirty colours that really are distinct.
    for (let i = 0; i < 30; i++) w().rememberColor(hexAt(BUILT_IN, i * 7))
    expect(w().palette).toHaveLength(24)
    expect(w().palette[0]).toBe(hexAt(BUILT_IN, 29 * 7))
    expect(w().palette).not.toContain('#ffffff')
  })
})

/**
 * A colour on one face is a different thing from a colour on its corners, and
 * a palette is a list the indices point into. Both are easy to write in a way
 * that looks right on the bench and is wrong on the wire, so both are checked
 * here rather than by eye.
 */
describe('face colors and palettes', () => {
  beforeEach(() => {
    useWorkshop.setState({ shards: [], currentId: null, selection: [], selectedFaces: [], facePick: [], palette: [...DEFAULT_PALETTE], palettes: [], level: 0, color: [0, 0.9, 1], past: [], future: [], aim: null, notice: null, tool: 'stamp', stampKind: 'block', stampSize: 1, stampFacing: 0 })
    w().create('t')
    w().placeStamp([0, 0, 0])
  })

  const red: [number, number, number] = [1, 0, 0]

  it('gives one face a hard colour and leaves every other face looking as it did', () => {
    const before = w().current()!
    expect(before.facecolors).toBeUndefined()
    const wasLit = before.faces.map((f) => f.reduce((acc, i) => acc + before.vertices[i].c[0], 0) / 3)

    w().colorFace(2, red)
    const after = w().current()!
    // Every face now carries a colour, because the list is per face and has to
    // be complete or the wire cannot say which face it means.
    expect(after.facecolors).toHaveLength(after.faces.length)
    expect(after.facecolors![2]).toEqual(red)
    // The rest were filled in from what they already looked like: the average
    // of their corners, so nothing else on the object changed appearance.
    after.facecolors!.forEach((c, i) => { if (i !== 2) expect(c[0]).toBeCloseTo(wasLit[i], 6) })
    // And the corners were not touched, which is the whole point: a corner
    // belongs to every face around it.
    expect(after.vertices).toEqual(before.vertices)
  })

  it('takes the colour in hand along, so the next SEAM uses what the swatch shows', () => {
    w().colorFace(0, red)
    expect(w().color).toEqual(red)
  })

  it('ignores a face that is not there', () => {
    const before = w().current()!
    w().colorFace(999, red)
    expect(w().current()!.facecolors).toBeUndefined()
    expect(w().current()).toEqual(before)
  })

  it('gives the faces back to their corners, and undo puts them back', () => {
    w().colorFace(2, red)
    expect(w().current()!.facecolors).toBeDefined()
    w().clearFaceColors()
    expect(w().current()!.facecolors).toBeUndefined()
    w().undo()
    expect(w().current()!.facecolors![2]).toEqual(red)
  })

  it('switching palettes keeps every index and changes what the indices name', () => {
    // Four colours taken from the built-in by index, so each really is a
    // colour the wire can carry.
    const four = [0, 2, 4, 6].map((i) => BUILT_IN[i]) as typeof BUILT_IN
    const at = (c: [number, number, number]): [number, number, number] => c.map((n) => n / 255) as [number, number, number]
    w().colorAll(at(BUILT_IN[2]))
    const id = w().savePalette('four', four)
    expect(w().palettes).toHaveLength(1)

    w().usePalette(id)
    const on = w().current()!
    expect(on.palette).toEqual(four)
    expect(on.paletteName).toBe('four')
    // Index 2 in the built-in was the colour; index 2 in the new palette is a
    // different colour, and that is what switching a palette means.
    expect(on.vertices[0].c).toEqual(at(four[2]))

    w().usePalette(null)
    const back = w().current()!
    expect(back.palette).toBeUndefined()
    expect(back.vertices[0].c).toEqual(at(BUILT_IN[2]))
  })

  it('forgetting a palette leaves the object that is on it alone', () => {
    const four = [0, 2, 4, 6].map((i) => BUILT_IN[i]) as typeof BUILT_IN
    const id = w().savePalette('four', four)
    w().usePalette(id)
    const colors = w().current()!.vertices.map((v) => v.c)
    w().forgetPalette(id)
    expect(w().palettes).toHaveLength(0)
    // The palette travels on the model, so losing its name loses nothing else.
    expect(w().current()!.palette).toEqual(four)
    expect(w().current()!.vertices.map((v) => v.c)).toEqual(colors)
  })

  it('names a palette, and renaming an unnamed one falls back rather than blanking it', () => {
    const id = w().savePalette('   ', [BUILT_IN[0], BUILT_IN[1]])
    expect(w().palettes[0].name).toBe('untitled')
    w().renamePalette(id, 'sunset')
    expect(w().palettes[0].name).toBe('sunset')
    w().renamePalette(id, '   ')
    expect(w().palettes[0].name).toBe('sunset')
  })
})

/**
 * arkinox's screenshot sequence (2026-10-12): a lone rectangle above a cube,
 * moved down until its bottom corners stand on the cube's top corners. The
 * selection stayed the rectangle's own four vertices, but the next write to
 * it (a box growing, a two-finger pan putting the box back, a tap on a lit
 * stacked spot) widened it to everything on those spots, and the next nudge
 * tore the cube's corners off with the rectangle. Stacked is not welded.
 */
describe('stacked by a move is not welded (2026-10-12)', () => {
  // Cube: vertices 0..7, the unit cube. Top corners: 2 (0,1,0), 3 (1,1,0), 6 (0,1,1), 7 (1,1,1).
  // Rectangle: vertices 8..11, standing in z = 0 from y = 3 to y = 4.
  const SCENE = JSON.stringify({
    v: 1, type: 'shard', name: 'stack', unit: 0, extent: 15, mode: 'solid',
    vertices: [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1], [0, 3, 0], [1, 3, 0], [1, 4, 0], [0, 4, 0]],
    ticks: Array.from({ length: 12 }, () => [0, 0, 0]),
    colors: Array.from({ length: 12 }, () => [1, 1, 1]),
    faces: [[0, 1, 3], [0, 3, 2], [4, 6, 7], [4, 7, 5], [2, 3, 7], [2, 7, 6], [8, 9, 10], [8, 10, 11]],
  })
  const RECT = [8, 9, 10, 11]
  const CUBE = [0, 1, 2, 3, 4, 5, 6, 7]
  beforeEach(() => {
    useWorkshop.setState({ shards: [], currentId: null, selection: [], partSel: [], selectedFaces: [], facePick: [], invert: false, past: [], future: [], aim: null, notice: null, tool: 'select', division: 1 })
    const id = w().importText(SCENE)
    expect(id).not.toBeNull()
    w().select(id!)
  })
  const at = (): string[] => w().current()!.vertices.map((v) => ticksOf(v).join())
  /** The rectangle picked and nudged down two units, onto the cube's top edge. */
  const land = (): string[] => {
    w().setSelection(RECT)
    expect(w().selection).toEqual(RECT)
    const start = at()
    w().moveSelected(1, -w().step()); w().moveSelected(1, -w().step())
    expect(stackedCount(w().current()!)).toBe(2)
    return start
  }

  it('settleSelection widens only what is new, never what is held', () => {
    const s = { vertices: [vertexAt([0, 0, 0], [1, 1, 1]), vertexAt([0, 0, 0], [1, 1, 1]), vertexAt([T, 0, 0], [1, 1, 1])] }
    // Nothing held: a pick takes the whole spot.
    expect(settleSelection(s, [], [0])).toEqual([0, 1])
    // Held: kept exactly, even with a stack on its spot.
    expect(settleSelection(s, [1], [1])).toEqual([1])
    expect(settleSelection(s, [1], [1, 2])).toEqual([1, 2])
    // Not a vertex: dropped.
    expect(settleSelection(s, [], [9])).toEqual([])
  })

  it('the selection stays the rectangle after it lands on the cube, through a box rewrite and a pan cancel', () => {
    land()
    // The box writes base plus what it holds on every move, and a pan puts the base back: both are this call.
    w().setSelection([...w().selection])
    expect(w().selection).toEqual(RECT)
    w().setSelection(nextSelection(w().selection, [], false))
    expect(w().selection).toEqual(RECT)
  })

  it('moving on down leaves the cube whole', () => {
    land()
    const cube = at().slice(0, 8)
    w().setSelection([...w().selection])
    w().moveSelected(1, -w().step())
    expect(at().slice(0, 8)).toEqual(cube)
    // The rectangle passes into the cube: its four corners on the cube's four front corners, stacked, not joined.
    expect(at().slice(8)).toEqual([`0,0,0`, `${T},0,0`, `${T},${T},0`, `0,${T},0`])
    expect(stackedCount(w().current()!)).toBe(4)
  })

  it('a tap on a lit stacked spot lets go of what is held there and never adds the cube corner', () => {
    land()
    // The bench sends the first vertex on the spot, the cube's 2, which is not held; the rectangle's 8 is.
    expect(tapSelection(w().current()!, w().selection, 2, false)).toEqual([9, 10, 11])
    w().toggleVertex(2)
    expect(w().selection).toEqual([9, 10, 11])
    // Tapped again, the spot is not lit: picking it takes everything standing there.
    w().toggleVertex(2)
    expect(w().selection).toEqual([2, 8, 9, 10, 11])
  })

  it('JOINED is asked for: pressed, it reaches across the shared spots into the cube', () => {
    land()
    w().selectConnected()
    expect(w().selection).toEqual([...CUBE, ...RECT])
  })

  it('undo puts every point back exactly', () => {
    const start = land()
    w().moveSelected(1, -w().step())
    w().undo(); w().undo(); w().undo()
    expect(at()).toEqual(start)
    expect(w().selection).toEqual([])
  })
})

describe('GRID SIZE held down (review of #555)', () => {
  const w2 = () => useWorkshop.getState()
  beforeEach(() => {
    useWorkshop.setState({ shards: [], currentId: null, selection: [], selectedFaces: [], facePick: [], past: [], future: [] })
    w2().create('t')
  })

  it('is one undo step, however many stops it runs through', () => {
    const start = w2().current()!.extent
    for (let e = start + 1; e < start + 200; e++) w2().setExtent(e)
    expect(w2().current()!.extent).toBe(start + 199)
    expect(w2().past).toHaveLength(1)
    w2().undo()
    expect(w2().current()!.extent).toBe(start)
  })

  it('starts a step of its own after the workshop reopens, so UNDO can take it back', () => {
    const start = w2().current()!.extent
    w2().setExtent(start + 1)
    w2().openWorkshop()
    w2().setExtent(start + 2)
    expect(w2().past).toHaveLength(1)
    w2().undo()
    expect(w2().current()!.extent).toBe(start + 1)
  })

  it('starts a step of its own after an undo', () => {
    const start = w2().current()!.extent
    w2().addVertex([0, 0, 0])
    w2().setExtent(start + 1)
    w2().undo()
    w2().setExtent(start + 3)
    w2().undo()
    expect(w2().current()!.extent).toBe(start)
  })

  it('starts a step of its own after a pause, so separate presses are separate steps', () => {
    const start = w2().current()!.extent
    const t = Date.now()
    const clock = vi.spyOn(Date, 'now')
    try {
      clock.mockReturnValue(t)
      w2().setExtent(start + 1)
      clock.mockReturnValue(t + 500)
      w2().setExtent(start + 2)
      expect(w2().past).toHaveLength(1)
      clock.mockReturnValue(t + 5000)
      w2().setExtent(start + 3)
      expect(w2().past).toHaveLength(2)
    } finally { clock.mockRestore() }
  })

  it('does not push what came before it out of the history', () => {
    w2().addVertex([0, 0, 0])
    for (let e = 20; e < 300; e++) w2().setExtent(e)
    expect(w2().past).toHaveLength(2)
    w2().undo()
    w2().undo()
    expect(w2().current()!.vertices).toHaveLength(0)
  })

  it('an edit between two holds makes two steps', () => {
    w2().setExtent(20); w2().setExtent(21)
    w2().addVertex([0, 0, 0])
    w2().setExtent(30); w2().setExtent(31)
    expect(w2().past).toHaveLength(3)
    w2().undo()
    expect(w2().current()!.extent).toBe(21)
  })
})
