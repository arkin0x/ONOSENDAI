/**
 * The engine a look layer reads every frame: the worker's job inline (no
 * Worker under node), block data from the vectors' blocks, and the glide.
 */

import { describe, expect, it, vi } from 'vitest'
import { kAt } from '../../terrain/generate'
import { SpriteEngine } from '../engine'
import { handleSprites, SpritesCache } from '../job'
import { MtpBook, positionAt } from '../motion'
import { viewBoxes, viewWidth } from '../near'
import { spriteOfId } from '../id'
import { fixtureBlocks, hash, MTP_FLOOR, spriteVectors as V, time } from './spritesFixture'

const v0 = V.sprites[0]
const [ax, ay, az] = v0.sightings[0].action_C as number[]
const view0 = { at: { x: BigInt(ax), y: BigInt(ay), z: BigInt(az) }, plane: 0 as const, width: viewWidth(0) }
const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0))

describe('SpriteEngine', () => {
  it('waits for the worker, then glides every resident of the view exactly as positionAt does', async () => {
    const blocks = fixtureBlocks(970600)
    const engine = new SpriteEngine(blocks)
    engine.setView(view0)
    const p = v0.positions[1]
    const first = engine.frame(p.t_ms)
    expect(first.state).toBe('waiting')
    expect(first.count).toBe(0)
    await tick()
    const f = engine.frame(p.t_ms)
    // The frame's arrays are allocated when an answer brings more residents than they hold, then reused.
    expect(engine.frame(p.t_ms + 1)).toBe(f)
    expect(engine.frame(p.t_ms)).toBe(f)
    expect(f.state).toBe('glide')
    expect(f.block).toBe(p.k)
    const i = f.sprites.findIndex((s) => s.id === v0.id)
    expect(i).toBeGreaterThanOrEqual(0)
    expect(i).toBeLessThan(f.count)
    expect(Array.from(f.units.subarray(i * 3, i * 3 + 3))).toEqual(p.P)
    expect(Array.from(f.centre.subarray(i * 3, i * 3 + 3))).toEqual([v0.base[0] - ax + p.P[0] / 65536, v0.base[1] - ay + p.P[1] / 65536, v0.base[2] - az + p.P[2] / 65536])
    expect([f.cls[i], f.lights[i], f.hue[i], f.size[i]]).toEqual([3, v0.lights, f.sprites[i].hue, v0.size])
    expect(f.rho[i]).toBeCloseTo((128 + v0.size) / 384, 6)
    // Every resident, at every time of the vectors, agrees with the one-step computation.
    const mtp = new MtpBook(time)
    for (const q of v0.positions) {
      const g = engine.frame(q.t_ms)
      for (let j = 0; j < g.count; j++) {
        const want = positionAt(g.sprites[j], q.t_ms, 970600, time, hash, kAt, mtp, MTP_FLOOR)!
        expect(Array.from(g.units.subarray(j * 3, j * 3 + 3))).toEqual(want.P)
      }
    }
  })

  it('asks the worker once per region set and clock, never per frame', async () => {
    const blocks = fixtureBlocks(970600)
    const compute = vi.fn((req) => Promise.resolve(handleSprites({ ...req, type: 'sprites', id: 1 }, new SpritesCache()).answer))
    const engine = new SpriteEngine(blocks, compute)
    engine.setView(view0)
    const t = v0.positions[0].t_ms
    engine.frame(t)
    await tick()
    for (let i = 0; i < 1000; i++) engine.frame(t + i * 1000)
    expect(compute).toHaveBeenCalledTimes(1)
    // The same view again changes nothing; a step to another gibson in the same regions neither.
    engine.setView({ ...view0, at: { ...view0.at } })
    engine.frame(t)
    expect(compute).toHaveBeenCalledTimes(1)
    // A new block: once more, for the wider window.
    blocks.setClock(970601)
    engine.frame(t)
    await tick()
    engine.frame(t)
    expect(compute).toHaveBeenCalledTimes(2)
  })

  it('holds where the last glide ended when the glide in progress ends above the clock', async () => {
    const h = V.hold_example
    const engine = new SpriteEngine(fixtureBlocks(h.clock))
    engine.setView(view0)
    engine.frame(h.t_ms)
    await tick()
    const f = engine.frame(h.t_ms)
    expect(f.state).toBe('hold')
    const i = f.sprites.findIndex((s) => s.id === h.sprite)
    expect(Array.from(f.units.subarray(i * 3, i * 3 + 3))).toEqual(h.P)
  })

  it('draws nothing without a clock, and asks for a missing header instead of guessing', async () => {
    const none = new SpriteEngine(fixtureBlocks(null))
    none.setView(view0)
    expect(none.frame(v0.positions[1].t_ms)).toMatchObject({ state: 'waiting', count: 0 })

    const blocks = fixtureBlocks(970600, { drop: [970515] })
    const engine = new SpriteEngine(blocks)
    engine.setView(view0)
    const f = engine.frame(v0.positions[1].t_ms)
    expect(f).toMatchObject({ state: 'waiting', count: 0 })
    expect(blocks.wanted.flat()).toContain(970515)
    await tick()
    expect(engine.frame(v0.positions[1].t_ms).count).toBe(0)
  })

  it('a view of the residents is exactly the §7 regions of the classes §10 draws', () => {
    const at = view0.at
    for (const e of [0, 3, 6, 9]) {
      const boxes = viewBoxes(at, viewWidth(e))
      const got = handleSprites({ type: 'sprites', id: 1, plane: 0, boxes, heights: [], hashes: [] }, new SpritesCache()).answer
      for (const s of got.residents) {
        expect(boxes.some((b) => b.n === s.n)).toBe(true)
        expect(spriteOfId(s.id)?.roll).toBe(s.roll)
      }
    }
  })
})
