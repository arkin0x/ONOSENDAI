/**
 * mossRules.test.ts - the Mossweave rule sheet the owner approved (2026-12-26), row by row. Every row of the sheet has
 * a test: the rule's own rows are tried here, on small worlds of blocks; the rows the walk and the store carry out are
 * named here by the test that tries them, and this file fails when one of those is gone.
 * Row 9 (a wall's end takes you where your body is) is another change's, and has its tests there.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { catchFrame, freshCatch, letGo, type CatchFrame } from '../mossCatch'
import { cornerStep, type Cell } from '../mossCorner'
import { LANES } from '../mossCourse'

const MOSS = 71, ROCK = 1
/** A world of blocks: `at(x, y, z)` gives a block's id, or nothing for air. */
const world = (at: (x: number, y: number, z: number) => number | undefined) => ({
  moss: (c: Cell) => at(c[0], c[1], c[2]) === MOSS,
  solid: (c: Cell) => at(c[0], c[1], c[2]) !== undefined,
})
const UP = { axis: 'y', dir: -1 } as const
const over = (axis: 'x' | 'y' | 'z', dir: 1 | -1) => ({ over: { axis, dir } })
/** A frame on foot under GRAVITY. */
const frame = (f: Partial<CatchFrame>): CatchFrame => ({ able: true, air: false, jumped: false, doubled: false, moss: false, ...f })

describe('the Mossweave rule sheet, the rule\'s own rows', () => {
  it('row 1: off the edge of wide Mossweave with open space past it, from an upright top or from a wall: over the edge onto the side', () => {
    // A floor of Mossweave from x -5 to 0, three thick; you stand on its last block.
    const top = world((x, y) => (x <= 0 && y <= 0 && y >= -2 ? MOSS : undefined))
    expect(cornerStep([0, 1, 0], [1, 1, 0], UP, false, top.moss, top.solid)).toEqual(over('x', 1))
    // A wall of it at z 1, from y 0 to 3; you stand on its face at the top, down is into it.
    const wall = world((_x, y, z) => (z >= 1 && z <= 4 && y >= 0 && y <= 3 ? MOSS : undefined))
    expect(cornerStep([0, 3, 0], [0, 4, 0], { axis: 'z', dir: 1 }, false, wall.moss, wall.solid)).toEqual(over('y', 1))
  })

  it('row 2: the top edge of a wall one block thick with nothing behind: over onto its top, and over again down the far face', () => {
    const wall = world((_x, y, z) => (z === 1 && y >= 0 && y <= 3 ? MOSS : undefined))
    expect(cornerStep([0, 3, 0], [0, 4, 0], { axis: 'z', dir: 1 }, false, wall.moss, wall.solid)).toEqual(over('y', 1))
    // On the one-wide top now, upright, at 0,4,1: the next step is over its far edge.
    expect(cornerStep([0, 4, 1], [0, 4, 2], UP, false, wall.moss, wall.solid)).toEqual(over('z', 1))
  })

  it('row 3: the same wall with a taller block of another material right behind it: over onto the one-wide top all the same', () => {
    const wall = world((_x, y, z) => (z === 1 && y >= 0 && y <= 3 ? MOSS : z === 2 && y >= 0 && y <= 5 ? ROCK : undefined))
    // The walk's own step would settle against the rock's face (floored).
    expect(cornerStep([0, 3, 0], [0, 4, 1], { axis: 'z', dir: 1 }, true, wall.moss, wall.solid)).toEqual(over('y', 1))
    // On the top, the rock in front of you is a wall of another material: nothing of Mossweave's to say, the walk's own.
    expect(cornerStep([0, 4, 1], [0, 4, 1], UP, true, wall.moss, wall.solid)).not.toEqual(over('z', 1))
  })

  it('row 4: other ground one, two or three blocks lower past the edge: over the edge each time, the same as open space', () => {
    for (const lower of [1, 2, 3, 9]) {
      // Mossweave one block thick up to x 0; rock ground `lower` blocks down, everywhere.
      const w = world((x, y) => (y === 0 && x <= 0 ? MOSS : y === -lower ? ROCK : undefined))
      // Where the walk's own step would stand: settled onto ground one or two lower, level over anything deeper.
      const settled = lower <= 2
      expect(cornerStep([0, 1, 0], [1, settled ? 1 - lower : 1, 0], UP, settled, w.moss, w.solid), `ground ${lower} lower`).toEqual(over('x', 1))
    }
  })

  it('row 5: Mossweave one block lower is a step down: the walk\'s own, no edge', () => {
    const w = world((x, y) => (y === 0 && x <= 0 ? MOSS : y === -1 && x >= 1 ? MOSS : undefined))
    expect(cornerStep([0, 1, 0], [1, 0, 0], UP, true, w.moss, w.solid)).toBe('go')
  })

  it('row 6: Mossweave two blocks lower: over the edge and down the side to it, not a drop', () => {
    const w = world((x, y) => (y <= 0 && y >= -2 && x <= 0 ? MOSS : y === -2 && x >= 1 ? MOSS : undefined))
    expect(cornerStep([0, 1, 0], [1, -1, 0], UP, true, w.moss, w.solid)).toEqual(over('x', 1))
    // Down its side, the Mossweave at its foot is under the next step: on you go.
    expect(cornerStep([1, 0, 0], [1, -1, 0], { axis: 'x', dir: -1 }, true, w.moss, w.solid)).toBe('go')
  })

  it('row 7: on a wall, the Mossweave carries on flat in another material: stopped', () => {
    const w = world((_x, y, z) => (z === 1 ? (y <= 2 ? MOSS : ROCK) : undefined))
    expect(cornerStep([0, 2, 0], [0, 3, 0], { axis: 'z', dir: 1 }, true, w.moss, w.solid)).toBe('stop')
  })

  it('row 16: a slanted walk: more toward the edge than along it goes over; mostly along it is held', () => {
    const w = world((x, y) => (y === 0 && x <= 0 ? MOSS : undefined))
    expect(cornerStep([0, 1, 0], [1, 1, 0], UP, false, w.moss, w.solid, (a) => a === 'x')).toEqual(over('x', 1))
    expect(cornerStep([0, 1, 0], [1, 1, 0], UP, false, w.moss, w.solid, () => false)).toBe('hold')
    // The crossing itself a slant (both ways at once): over the edge when walked at, along the edge's own way.
    expect(cornerStep([0, 1, 0], [1, 1, 1], UP, false, w.moss, w.solid, (a) => a === 'x', 'z')).toEqual(over('x', 1))
    expect(cornerStep([0, 1, 0], [1, 1, 1], UP, false, w.moss, w.solid, (a) => a === 'z', 'z')).toBe('hold')
  })

  it('row 18: one jump comes back still caught; the second jump lets go', () => {
    const s = freshCatch()
    catchFrame(s, frame({ moss: true }))
    expect(s.caught).toBe(true)
    catchFrame(s, frame({ air: true, jumped: true }))
    expect(s.caught).toBe(true)
    catchFrame(s, frame({ air: true, jumped: true, doubled: true }))
    expect(s.caught).toBe(false)
  })

  it('row 19: a tap on CAUGHT lets go, and it does not take you again until you come onto it anew', () => {
    const s = freshCatch()
    catchFrame(s, frame({ moss: true }))
    expect(letGo(s)).toBe(true)
    catchFrame(s, frame({ moss: true }))
    expect(s.caught).toBe(false)
    catchFrame(s, frame({ moss: true, stepped: true }))
    expect(s.caught).toBe(true)
  })

  it('row 20: with GRAVITY off it never has you', () => {
    const s = freshCatch()
    catchFrame(s, frame({ able: false, moss: true }))
    expect(s.caught).toBe(false)
  })

  it('row 21: a lone block floating over the ground: every edge takes you round it, with the ground near or far', () => {
    for (const high of [3, 2, 12]) {
      // One block of Mossweave at 0,high,0; rock ground at y -1.
      const w = world((x, y, z) => (x === 0 && y === high && z === 0 ? MOSS : y === -1 ? ROCK : undefined))
      // On its top: over each of its four edges.
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        expect(cornerStep([0, high + 1, 0], [dx, high + 1, dz], UP, false, w.moss, w.solid), `top, ${dx},${dz}, ${high} up`).toEqual(over(dx ? 'x' : 'z', (dx || dz) as 1 | -1))
      }
      // On its +x side (down is -x): down over its bottom edge onto its underside, and up over its top edge.
      expect(cornerStep([1, high, 0], [1, high - 1, 0], { axis: 'x', dir: -1 }, false, w.moss, w.solid), `side down, ${high} up`).toEqual(over('y', -1))
      expect(cornerStep([1, high, 0], [1, high + 1, 0], { axis: 'x', dir: -1 }, false, w.moss, w.solid)).toEqual(over('y', 1))
      // On its underside (down is +y): over an edge onto a side.
      expect(cornerStep([0, high - 1, 0], [1, high - 1, 0], { axis: 'y', dir: 1 }, false, w.moss, w.solid)).toEqual(over('x', 1))
    }
    // One block over the ground there is no room for you under it: down its side the step is the walk's own, onto the ground.
    const low = world((x, y, z) => (x === 0 && y === 1 && z === 0 ? MOSS : y === -1 ? ROCK : undefined))
    expect(cornerStep([1, 1, 0], [1, 0, 0], { axis: 'x', dir: -1 }, false, low.moss, low.solid)).toBe('go')
  })
})

/** The rows the walk and the store carry out, each by the file and the name of the test that tries it. */
const ELSEWHERE: ReadonlyArray<readonly [row: number, file: string, test: string]> = [
  [3, 'src/store/__tests__/mossCaught.test.ts', 'row 3: up a wall one block thick with taller rock right behind it'],
  [4, 'src/store/__tests__/mossCaught.test.ts', 'row 4: a Mossweave platform one block high on rock'],
  [4, 'src/store/__tests__/mossEdgeCross.test.ts', 'rows 3, 4 and 6: over an edge the walk steps level and then down the side'],
  [5, 'src/store/__tests__/mossCaught.test.ts', 'row 5: Mossweave one block lower is a step down'],
  [6, 'src/store/__tests__/mossCaught.test.ts', 'row 6: Mossweave two blocks lower is reached over the edge'],
  [7, 'src/store/__tests__/mossCaught.test.ts', 'where the Mossweave ends and the wall carries on in another material you stop, still caught, and only a tap on CAUGHT lets go'],
  [8, 'src/store/__tests__/mossCaught.test.ts', 'row 8: an upright Mossweave floor that carries on flat in another material is ordinary ground'],
  [10, 'src/store/__tests__/mossCaught.test.ts', 'rows 10 and 11: from other ground a Mossweave face one block high is a step, two blocks high a wall'],
  [11, 'src/store/__tests__/mossCaught.test.ts', 'row 11: held by a Mossweave face two blocks high, it takes you as any Mossweave wall does'],
  [11, 'src/store/__tests__/walkStep.test.ts', 'row 11: a riser that says so is lifted no higher than it says'],
  [12, 'src/store/__tests__/mossCaught.test.ts', 'rows 12 and 15: a Mossweave face three high that holds the walk takes you'],
  [13, 'src/store/__tests__/mossCaught.test.ts', 'an inner corner, floor to wall: on a Mossweave floor, the Mossweave wall you walk into carries you up onto it, caught all the way'],
  [14, 'src/store/__tests__/mossCaught.test.ts', 'the foot of any Mossweave wall on other ground: walked up it and back down to the ground you step out, upright'],
  [15, 'src/store/__tests__/mossCaught.test.ts', 'rows 12 and 15: a Mossweave face three high that holds the walk takes you'],
  [16, 'src/store/__tests__/mossCaught.test.ts', 'row 16: an edge walked at more than along it takes you over'],
  [17, 'src/store/__tests__/mossCaught.test.ts', 'a jump up into a Mossweave ceiling takes you: the view turns over, and you are caught once you stand on it'],
  [18, 'src/store/__tests__/mossCaught.test.ts', 'one jump keeps you and comes back; the second jump in the air lets go, and the landing takes you again'],
  [19, 'src/store/__tests__/mossCaught.test.ts', 'a tap on CAUGHT lets go and gravity stays on'],
  [20, 'src/store/__tests__/mossCaught.test.ts', 'never with GRAVITY off'],
  [22, 'src/store/__tests__/walkFluid.test.ts', 'the cap: as it was off Mossweave, MOSS_WALK_SPEED on it for a walk and for a run'],
]

describe('the Mossweave rule sheet, every row', () => {
  const here = readFileSync(resolve(process.cwd(), 'src/lib/materials/__tests__/mossRules.test.ts'), 'utf8')
  it('the rows the walk and the store carry out each still have their test', () => {
    const files = new Map<string, string>()
    for (const [row, file, test] of ELSEWHERE) {
      if (!files.has(file)) files.set(file, readFileSync(resolve(process.cwd(), file), 'utf8'))
      expect(files.get(file)!.includes(`it('${test}`) || files.get(file)!.includes(test), `row ${row}: "${test}" in ${file}`).toBe(true)
    }
  })
  it('rows 1 to 22 are all tried, here or there (9 is the other change\'s)', () => {
    for (let row = 1; row <= 22; row++) {
      if (row === 9) continue
      const tried = here.includes(`it('row ${row}:`) || ELSEWHERE.some(([r]) => r === row)
      expect(tried, `row ${row}`).toBe(true)
    }
  })
  it('and each row that is a shape to walk has its lane on the test course (lib/materials/mossCourse.ts)', () => {
    const shown = new Set(LANES.flatMap((l) => l.rows))
    // Rows with no shape of their own: 9 (the other change's), 18 to 20 (a jump, a tap and a switch, on any lane) and 22 (a speed).
    for (let row = 1; row <= 22; row++) if (![9, 18, 20, 22].includes(row)) expect(shown.has(row), `row ${row}`).toBe(true)
  })
})
