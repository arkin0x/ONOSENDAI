/**
 * examineClock.test.tsx: EXAMINE's drawing keeps moving when the sheet is mounted twice (hud/blueprint/ExamineSheet,
 * the one clock). In development the app boots in strict mode (boot.tsx), so every mount's effects run, are cleaned
 * up, and run again: the layers still have to come together, and REPLAY has to play them again. Mounted with no DOM,
 * with the frames kept here and run by hand.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

;(globalThis as { window?: unknown }).window ??= globalThis

import { createElement } from 'react'
import { fullView, type FinderView } from '../../lib/blueprint/format'
import { mount } from '../../test/elementRoot'
import { ExamineSheet, type ExamineBlueprint } from '../blueprint/ExamineSheet'

const VIEW: FinderView = fullView({ size: [2, 1, 1], cells: Uint16Array.from([1, 42]) })
const BP: ExamineBlueprint = { name: 'Sky Shrine', maker: 'you', description: '', view: VIEW, prize: { reveal: 'render', views: {} }, lock: 'standard', drawnAt: 1_800_000_000 }
const noop = (): void => {}

type Frames = { requestAnimationFrame?: (f: (now: number) => void) => number; cancelAnimationFrame?: (id: number) => void }
const g = globalThis as unknown as Frames
let had: Frames
/** The frames asked for and not yet run or cancelled. */
let waiting: Map<number, (now: number) => void>
let nextId: number

beforeEach(() => {
  had = { requestAnimationFrame: g.requestAnimationFrame, cancelAnimationFrame: g.cancelAnimationFrame }
  waiting = new Map()
  nextId = 1
  g.requestAnimationFrame = (f) => { const id = nextId++; waiting.set(id, f); return id }
  g.cancelAnimationFrame = (id) => { waiting.delete(id) }
})
afterEach(() => {
  g.requestAnimationFrame = had.requestAnimationFrame
  g.cancelAnimationFrame = had.cancelAnimationFrame
})

/** Runs the waiting frames at `now`, one round. */
function frame(now: number): void {
  const run = [...waiting.values()]
  waiting.clear()
  for (const f of run) f(now)
}
/** Runs frames until none is asked for, a second apart; how many rounds it took (stops at 60). */
function untilStill(from: number): number {
  let rounds = 0
  for (let now = from; waiting.size && rounds < 60; now += 1000) { frame(now); rounds++ }
  return rounds
}

describe('the drawing\'s clock', () => {
  for (const strict of [false, true]) {
    const how = strict ? 'mounted twice, as in development' : 'mounted once'
    it(`${how}: a frame is waiting once the sheet is open, and the layers settle`, async () => {
      const m = await mount(createElement(ExamineSheet, { bp: BP, onClose: noop }), { strict })
      expect(waiting.size).toBe(1)
      // They come together within a few seconds, and then nothing more is asked for.
      const rounds = untilStill(performance.now())
      expect(rounds).toBeGreaterThan(1)
      expect(rounds).toBeLessThan(10)
      expect(waiting.size).toBe(0)
      await m.unmount()
    })

    it(`${how}: REPLAY plays them again`, async () => {
      const m = await mount(createElement(ExamineSheet, { bp: BP, onClose: noop }), { strict })
      untilStill(performance.now())
      expect(waiting.size).toBe(0)
      await m.press('REPLAY')
      expect(waiting.size).toBe(1)
      expect(untilStill(performance.now())).toBeGreaterThan(1)
      await m.unmount()
    })
  }

  it('closing the sheet leaves no frame waiting', async () => {
    const m = await mount(createElement(ExamineSheet, { bp: BP, onClose: noop }), { strict: true })
    expect(waiting.size).toBe(1)
    await m.unmount()
    expect(waiting.size).toBe(0)
  })
})
