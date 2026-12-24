/**
 * canvasKeep.test.tsx: a held thing's canvas holds a WebGL context only while
 * it shows and a while after (scene/canvasKeep.ts). On the owner's phone at
 * block 101 (?diag=1, 2026-12-06) the held Compiler and Quarry Charge kept
 * theirs, hidden, the whole time a block was in hand: two of the page's five
 * contexts, about 46 MB of its 54 MB of canvases.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'

vi.mock('@react-three/fiber', async () => {
  const { createElement: h } = await import('react')
  return {
    Canvas: (props: { dpr?: unknown }) => h('gl-canvas', { dpr: props.dpr }),
    useThree: () => () => {},
    useFrame: () => {},
  }
})
vi.mock('../ShardMesh', () => ({ ShardMesh: () => null }))
vi.mock('../shardLight', () => ({ ShardLights: () => null }))
vi.mock('../../lib/blueprint/quarryModel', () => ({
  QUARRY_BOX: { min: [-2.08, -3, -2.32], max: [2.08, 3.6, 1.61] },
  QUARRY_FRAMES: { charge: { box: { min: [-2.08, -3, -2.32], max: [2.08, 3.6, 1.61] }, lamp: [0, 3.5, 0] }, plus: { box: { min: [-2.08, -3, -2.32], max: [2.08, 3.6, 1.61] }, lamp: [0, 3.5, 0] } },
  quarryArmedModel: async () => null,
  useQuarryModel: () => ({ shards: [] }),
}))

import { create } from 'zustand'
import { mount, type Mounted } from '../../test/elementRoot'
import { mountHook } from '../../test/hookRoot'
import { canvasKeepMs, useCanvasKept } from '../canvasKeep'
import { IDLE_DESKTOP_MS, IDLE_MS } from '../ThumbStage'
import { compassDpr, heldDpr, previewDpr, TOUCH_MAX_DPR, TOUCH_MIN_DPR } from '../renderBudget'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { HeldCharge } from '../../terrain/HeldCharge'
import { useTerrain } from '../../store/useTerrain'
import { heldStageViews } from '../heldStage'

/** The held things' scenes kept in the one shared canvas (scene/heldStage.tsx): each was a canvas of its own. */
const canvases = (_m: Mounted): number => heldStageViews().length

/** A promise that waits on React's own timers, run under the fake clock. */
async function run<T>(p: Promise<T>): Promise<T> {
  await vi.advanceTimersByTimeAsync(100)
  return p
}

describe('how long a hidden canvas keeps its context', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('waits as the pictures\' stage does: 8 s on a phone, 10 minutes with a mouse', () => {
    expect(canvasKeepMs(true)).toBe(IDLE_MS)
    expect(canvasKeepMs(false)).toBe(IDLE_DESKTOP_MS)
  })

  it('is never made for a thing not yet shown', async () => {
    const h = mountHook((p: { shown: boolean }) => useCanvasKept(p.shown, true), { shown: false })
    await vi.advanceTimersByTimeAsync(60_000)
    expect(h.current()).toBe(false)
    await run(h.unmount())
  })

  it('on a phone: kept while shown, through a change of slot and back, and gone once hidden 8 s', async () => {
    const h = mountHook((p: { shown: boolean }) => useCanvasKept(p.shown, true), { shown: true })
    await vi.advanceTimersByTimeAsync(0)
    expect(h.current()).toBe(true)
    await run(h.render({ shown: false }))
    await vi.advanceTimersByTimeAsync(IDLE_MS - 1000)
    expect(h.current()).toBe(true)
    // Back inside the wait: the same context, and the wait starts again when it is hidden again.
    await run(h.render({ shown: true }))
    await vi.advanceTimersByTimeAsync(IDLE_MS * 2)
    expect(h.current()).toBe(true)
    await run(h.render({ shown: false }))
    await vi.advanceTimersByTimeAsync(IDLE_MS - 200)
    expect(h.current()).toBe(true)
    await vi.advanceTimersByTimeAsync(200)
    expect(h.current()).toBe(false)
    // Shown again: made again.
    await run(h.render({ shown: true }))
    expect(h.current()).toBe(true)
    await run(h.unmount())
  })

  it('with a mouse: kept through a long while hidden, gone after 10 minutes', async () => {
    const h = mountHook((p: { shown: boolean }) => useCanvasKept(p.shown, false), { shown: true })
    await run(h.render({ shown: false }))
    await vi.advanceTimersByTimeAsync(IDLE_DESKTOP_MS - 200)
    expect(h.current()).toBe(true)
    await vi.advanceTimersByTimeAsync(200)
    expect(h.current()).toBe(false)
    await run(h.unmount())
  })

  it('the held Quarry Charge: its box always, its scene in the shared canvas only while it shows and a while after', async () => {
    useTerrain.setState({ inventory: { ...useTerrain.getState().inventory, charges: 3 } })
    const slot = create(() => ({ shown: false }))
    const Held = (): JSX.Element | null => createElement(HeldCharge, { shown: slot((s) => s.shown) })
    // Owned but another slot chosen: nothing kept at all (it was a canvas, hidden, the whole visit).
    const m = await run(mount(createElement(Held)))
    expect(m.all().some((h) => String(h.props.className ?? '').includes('terrain-held--charge'))).toBe(true)
    expect(canvases(m)).toBe(0)
    slot.setState({ shown: true })
    await vi.advanceTimersByTimeAsync(100)
    expect(canvases(m)).toBe(1)
    slot.setState({ shown: false })
    await vi.advanceTimersByTimeAsync(100)
    expect(canvases(m)).toBe(1)
    // Node is no touch screen: the desktop's wait.
    await vi.advanceTimersByTimeAsync(IDLE_DESKTOP_MS)
    expect(canvases(m)).toBe(0)
    await run(m.unmount())
  })
})

describe('the small canvases\' ratio', () => {
  it('a phone draws the held things and the previews at 1; a desktop at 1 to 2 as ever', () => {
    expect(heldDpr(true)).toBe(TOUCH_MIN_DPR)
    expect(previewDpr(true)).toBe(TOUCH_MIN_DPR)
    expect(TOUCH_MIN_DPR).toBe(1)
    expect(heldDpr(false)).toEqual([1, 2])
    expect(previewDpr(false)).toEqual([1, 2])
  })

  it('the compass, a HUD plate always on screen, at up to 1.5 on a phone', () => {
    expect(compassDpr(true)).toEqual([TOUCH_MIN_DPR, TOUCH_MAX_DPR])
    expect(TOUCH_MAX_DPR).toBe(1.5)
    expect(compassDpr(false)).toEqual([1, 2])
  })

  it('a card\'s turning shard keeps its ratio: CardSpin\'s showcase art is drawn through ShardSpin', () => {
    const src = (f: string): string => readFileSync(resolve(__dirname, f), 'utf8')
    expect(src('../ShardSpin.tsx')).toContain('dpr={[1, 2]}')
    expect(src('../ShardSpin.tsx')).not.toContain('previewDpr')
    expect(src('../ItemModelPreview.tsx')).toContain('dpr={previewDpr()}')
    expect(src('../../workshop/EyePreview.tsx')).toContain('dpr={previewDpr()}')
    expect(src('../Compass3D.tsx')).toContain('dpr={compassDpr()}')
  })
})
