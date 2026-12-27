import { describe, expect, it } from 'vitest'
import { ROLL_EDGE, cornerStep, rollOver, type Cell } from '../mossCorner'

const MOSS = 71, ROCK = 1
/** A world of blocks by "x,y,z". */
const world = (blocks: Record<string, number>) => ({
  moss: (c: Cell) => blocks[c.join()] === MOSS,
  solid: (c: Cell) => blocks[c.join()] !== undefined,
})
/** On a wall that looks toward -z (down is +z): you stand at z 0, the wall's blocks are at z 1. */
const down = { axis: 'z', dir: 1 } as const
const step = (blocks: Record<string, number>, from: Cell, to: Cell, floored = false) => { const w = world(blocks); return cornerStep(from, to, down, floored, w.moss, w.solid) }

describe('a step along a Mossweave wall that has you', () => {
  const over = (axis: 'x' | 'y' | 'z', dir: 1 | -1) => ({ over: { axis, dir } })
  it('goes on while Mossweave is under the gibson ahead', () => {
    expect(step({ '0,0,1': MOSS, '0,1,1': MOSS }, [0, 0, 0], [0, 1, 0], true)).toBe('go')
  })
  it('goes up a step of one and down a step of one, onto Mossweave, whether the walk has settled the step or not', () => {
    expect(step({ '0,0,1': MOSS, '0,1,0': MOSS }, [0, 0, 0], [0, 1, -1], true)).toBe('go')
    expect(step({ '0,0,1': MOSS, '0,1,2': MOSS }, [0, 0, 0], [0, 1, 1], true)).toBe('go')
    expect(step({ '0,0,1': MOSS, '0,1,2': MOSS }, [0, 0, 0], [0, 1, 0])).toBe('go')
  })
  it('goes over an outer edge, each way along the face, the way the step goes', () => {
    expect(step({ '0,0,1': MOSS }, [0, 0, 0], [0, 1, 0])).toEqual(over('y', 1))
    expect(step({ '0,0,1': MOSS, '0,1,4': ROCK }, [0, 0, 0], [0, 1, 0])).toEqual(over('y', 1))
    expect(step({ '0,0,1': MOSS }, [0, 0, 0], [1, 0, 0])).toEqual(over('x', 1))
    expect(step({ '0,0,1': MOSS }, [0, 0, 0], [0, -1, 0])).toEqual(over('y', -1))
  })
  it('goes over the edge whatever lies past it: another material one or two lower, Mossweave two lower, settled onto by the walk or not', () => {
    // One lower, the walk's step settled onto it (floored), and not.
    expect(step({ '0,0,1': MOSS, '0,1,2': ROCK }, [0, 0, 0], [0, 1, 1], true)).toEqual(over('y', 1))
    expect(step({ '0,0,1': MOSS, '0,1,2': ROCK }, [0, 0, 0], [0, 1, 0])).toEqual(over('y', 1))
    // Two lower.
    expect(step({ '0,0,1': MOSS, '0,1,3': ROCK }, [0, 0, 0], [0, 1, 2], true)).toEqual(over('y', 1))
    expect(step({ '0,0,1': MOSS, '0,1,3': MOSS }, [0, 0, 0], [0, 1, 2], true)).toEqual(over('y', 1))
  })
  it('stops where the wall carries on in another material, level or a step up', () => {
    expect(step({ '0,0,1': MOSS, '0,1,1': ROCK }, [0, 0, 0], [0, 1, 0], true)).toBe('stop')
    // Said to be floored by the walk alone (a shard under it): stopped too.
    expect(step({ '0,0,1': MOSS }, [0, 0, 0], [0, 1, 0], true)).toBe('stop')
    expect(step({ '0,0,1': MOSS, '0,1,0': ROCK }, [0, 0, 0], [0, 1, -1], true)).toBe('stop')
  })
  it('an edge walked mostly along holds you; walked at more than along, it takes you over', () => {
    const w = world({ '0,0,1': MOSS })
    const ask = (to: Cell, toward: (a: string) => boolean, first: 'x' | 'y' | null = null) => cornerStep([0, 0, 0], to, down, false, w.moss, w.solid, toward, first)
    expect(ask([0, 1, 0], () => false)).toBe('hold')
    expect(ask([0, 1, 0], () => true)).toEqual(over('y', 1))
    // A slant over a corner: the way walked at more is the edge gone over; neither, held.
    expect(ask([1, 1, 0], (a) => a === 'y')).toEqual(over('y', 1))
    expect(ask([1, 1, 0], (a) => a === 'x')).toEqual(over('x', 1))
    expect(ask([1, 1, 0], () => false)).toBe('hold')
    // Both alike (45 degrees): the way that came due first.
    expect(ask([1, 1, 0], () => true, 'y')).toEqual(over('y', 1))
    expect(ask([1, 1, 0], () => true, 'x')).toEqual(over('x', 1))
  })
  it('a slant whose one way is an edge and whose other is Mossweave: over that edge when walked at, held when not', () => {
    // Mossweave carries on along x; the edge is across y.
    const w = world({ '0,0,1': MOSS, '1,0,1': MOSS })
    expect(cornerStep([0, 0, 0], [1, 1, 0], down, false, w.moss, w.solid, (a) => a === 'y', 'x')).toEqual(over('y', 1))
    expect(cornerStep([0, 0, 0], [1, 1, 0], down, false, w.moss, w.solid, (a) => a === 'x', 'x')).toBe('hold')
  })
  it('no room for you on the side (a block in the way there): not an edge, the walk\'s own step', () => {
    // The side you would stand on is at z 1; the block at 0,2,1 is where your body would be.
    expect(step({ '0,0,1': MOSS, '0,2,1': ROCK }, [0, 0, 0], [0, 1, 0])).toBe('go')
  })
  it('a way with a block level ahead is no edge: a slant along a wall of another material goes over only the open way', () => {
    // Rock stands level ahead along x; the Mossweave's edge is across y.
    const w = world({ '0,0,1': MOSS, '1,0,0': ROCK })
    expect(cornerStep([0, 0, 0], [1, 1, 0], down, false, w.moss, w.solid, (a) => a === 'x', 'x')).toBe('hold')
    expect(cornerStep([0, 0, 0], [1, 1, 0], down, false, w.moss, w.solid, (a) => a === 'y', 'x')).toEqual(over('y', 1))
  })
  it('not on Mossweave yourself: never an edge of it', () => {
    expect(step({ '0,0,1': ROCK }, [0, 0, 0], [0, 1, 0])).toBe('go')
  })
  it('never goes over for a step that is not along the face (one gibson straight out from it)', () => {
    expect(step({}, [0, 0, 0], [0, 0, -1])).toBe('stop')
  })
  it('reads down as it is given: a ceiling, a wall the other way', () => {
    const w = world({ '0,1,0': MOSS })
    expect(cornerStep([0, 0, 0], [1, 0, 0], { axis: 'y', dir: 1 }, false, w.moss, w.solid)).toEqual(over('x', 1))
    const v = world({ '-1,0,0': MOSS, '-1,0,1': MOSS })
    expect(cornerStep([0, 0, 0], [0, 0, 1], { axis: 'x', dir: -1 }, true, v.moss, v.solid)).toBe('go')
  })
})

describe('over the edge, the smooth position', () => {
  const along = { axis: 'y', dir: 1 } as const
  const cases = [
    { name: 'walking', frac: { x: 0.2, y: 0.5, z: 0 }, glide: { x: 0, y: 0, z: 0 }, v: { x: 0, y: 5, z: 0 } },
    { name: 'running, with a glide still fading and a little sideways', frac: { x: -0.31, y: 0.53, z: 0 }, glide: { x: 0.1, y: -0.2, z: 0.05 }, v: { x: 1.5, y: 12.5, z: 0 } },
  ]
  for (const c of cases) {
    it(`${c.name}: the drawn point does not move, so the view has no jump in it`, () => {
      const frac = { ...c.frac }, glide = { ...c.glide }, v = { ...c.v }
      const was = { x: frac.x + glide.x, y: frac.y + glide.y, z: frac.z + glide.z }
      rollOver(frac, glide, v, along, down)
      // The anchor went one along (y) and one down (z).
      expect(0 + frac.x + glide.x).toBeCloseTo(was.x, 9)
      expect(1 + frac.y + glide.y).toBeCloseTo(was.y, 9)
      expect(1 + frac.z + glide.z).toBeCloseTo(was.z, 9)
    })
    it(`${c.name}: you keep moving, the way that was down, as fast as you came`, () => {
      const frac = { ...c.frac }, glide = { ...c.glide }, v = { ...c.v }
      rollOver(frac, glide, v, along, down)
      expect(v).toEqual({ x: c.v.x, y: 0, z: c.v.y })
    })
    it(`${c.name}: you stand inside the new gibson, at the edge you came over, with nothing smooth along the new down`, () => {
      const frac = { ...c.frac }, glide = { ...c.glide }, v = { ...c.v }
      rollOver(frac, glide, v, along, down)
      expect(frac).toEqual({ x: c.frac.x, y: 0, z: -ROLL_EDGE })
      expect(Math.abs(frac.z)).toBeLessThan(0.5)
    })
  }
  it('the other way round: along -x over a ceiling edge (down +y)', () => {
    const frac = { x: -0.5, y: 0, z: 0.1 }, glide = { x: 0, y: 0, z: 0 }, v = { x: -4, y: 0, z: 0 }
    rollOver(frac, glide, v, { axis: 'x', dir: -1 }, { axis: 'y', dir: 1 })
    expect(-1 + frac.x + glide.x).toBeCloseTo(-0.5, 9)
    expect(1 + frac.y + glide.y).toBeCloseTo(0, 9)
    expect(v).toEqual({ x: 0, y: 4, z: 0 })
    expect(frac.y).toBe(-ROLL_EDGE)
  })
})
