/**
 * heldStage.test.tsx: every held thing is drawn in ONE shared canvas (owner, 2026-12-16: "put all held items into a
 * single shared context"; scene/heldStage.tsx). The canvas is stood in for here (setHeldBackend): what the stage asks
 * of it is what is checked. One canvas however many held things are kept; the one in hand is the one placed and
 * drawn; each thing's scene kept while it shows and canvasKeepMs after, as each canvas was (scene/canvasKeep.ts); the
 * canvas let go of with the last.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { create } from 'zustand'

vi.mock('@react-three/fiber', () => ({ useThree: () => () => {}, useFrame: () => {} }))

import { mount } from '../../test/elementRoot'
import { HeldView, inHandOnly, heldStageActive, heldStageCounts, heldStageViews, setHeldBackend, warmHeldView, type HeldBackend, type HeldViewEntry } from '../heldStage'
import { IDLE_DESKTOP_MS } from '../ThumbStage'

const CAMERA = { fov: 40, near: 0.05, far: 40 }

/** The stand-in canvas: what it was asked to mount, place and let go of. */
function fake(): { made: number; renders: string[][]; placed: string[]; disposed: number; make: () => HeldBackend } {
  const f = {
    made: 0, renders: [] as string[][], placed: [] as string[], disposed: 0,
    make: (): HeldBackend => {
      f.made++
      return {
        render: (list: readonly HeldViewEntry[]) => { f.renders.push(list.map((v) => v.id)) },
        place: (v: HeldViewEntry) => { f.placed.push(v.id) },
        invalidate: () => {},
        dispose: () => { f.disposed++ },
      }
    },
  }
  return f
}

/** Three held things, each shown while its slot is the chosen one, as TerrainView mounts them. */
const slot = create(() => ({ chosen: '' }))
function Held({ name }: { name: string }): JSX.Element {
  const shown = slot((s) => s.chosen === name)
  return createElement(HeldView, { shown, camera: CAMERA, className: `held-${name}` }, createElement('group', { name }))
}
const three = (): JSX.Element => createElement('div', null, ['a', 'b', 'c'].map((n) => createElement(Held, { key: n, name: n })))
/** A promise that waits on React's own timers, run under the fake clock. */
async function run<T>(p: Promise<T>): Promise<T> {
  await vi.advanceTimersByTimeAsync(100)
  return p
}
const choose = async (name: string): Promise<void> => { slot.setState({ chosen: name }); await vi.advanceTimersByTimeAsync(50) }
/** The kept views' names (each view's scene is a group named for it). */
const keptNames = (f: ReturnType<typeof fake>): string => (f.renders.at(-1) ?? []).length.toString()

describe('the one held canvas', () => {
  let f: ReturnType<typeof fake>
  beforeEach(() => { vi.useFakeTimers(); f = fake(); setHeldBackend(f.make); slot.setState({ chosen: '' }) })
  afterEach(() => { setHeldBackend(null); vi.useRealTimers() })

  it('is made only when a held thing first shows, and is one canvas however many are kept', async () => {
    const m = await run(mount(createElement(three)))
    await vi.advanceTimersByTimeAsync(50)
    // Owned, none in hand: no canvas, nothing kept.
    expect(f.made).toBe(0)
    expect(heldStageViews()).toEqual([])
    await choose('a')
    expect(f.made).toBe(1)
    expect(heldStageViews()).toHaveLength(1)
    await choose('b')
    await choose('c')
    await choose('a')
    // Every one kept (each shown inside the wait), still the one canvas.
    expect(f.made).toBe(1)
    expect(heldStageViews()).toHaveLength(3)
    expect(keptNames(f)).toBe('3')
    await run(m.unmount())
    expect(f.disposed).toBe(1)
  })

  it('places and draws the one in hand: each change of slot moves the canvas to the thing chosen', async () => {
    const m = await run(mount(createElement(three)))
    await choose('a')
    const a = heldStageActive()
    expect(a).not.toBeNull()
    expect(f.placed.at(-1)).toBe(a)
    await choose('b')
    const b = heldStageActive()
    expect(b).not.toBe(a)
    expect(f.placed.at(-1)).toBe(b)
    // A block in hand (none of them): nothing shows, the canvas stays where it was, hidden with that box.
    const placed = f.placed.length
    await choose('')
    expect(heldStageActive()).toBeNull()
    expect(f.placed.length).toBe(placed)
    await choose('a')
    expect(heldStageActive()).toBe(a)
    expect(f.placed.at(-1)).toBe(a)
    await run(m.unmount())
  })

  it('keeps each thing\'s scene while it shows and canvasKeepMs after, and lets the canvas go with the last', async () => {
    const m = await run(mount(createElement(three)))
    await choose('a')
    await choose('b')
    await choose('')
    expect(heldStageViews()).toHaveLength(2)
    // Node is no touch screen: the desktop's wait, 10 minutes, for each.
    await vi.advanceTimersByTimeAsync(IDLE_DESKTOP_MS - 1000)
    expect(heldStageViews()).toHaveLength(2)
    expect(f.disposed).toBe(0)
    await vi.advanceTimersByTimeAsync(2000)
    expect(heldStageViews()).toHaveLength(0)
    expect(f.disposed).toBe(1)
    // Shown again: the canvas made again.
    await choose('c')
    expect(f.made).toBe(2)
    expect(heldStageViews()).toHaveLength(1)
    await run(m.unmount())
  })

  it('a thing let go of while another is kept leaves the canvas to the others', async () => {
    const m = await run(mount(createElement(three)))
    await choose('a')
    await choose('b')
    // a hidden past its wait while b is in hand: a's scene goes, the canvas stays.
    await vi.advanceTimersByTimeAsync(IDLE_DESKTOP_MS + 1000)
    expect(heldStageViews()).toHaveLength(1)
    expect(f.disposed).toBe(0)
    expect(f.made).toBe(1)
    expect(heldStageActive()).toBe(heldStageViews()[0])
    await run(m.unmount())
    expect(heldStageCounts.made).toBeGreaterThan(0)
  })
})

describe('a thing made ready before it is in hand', () => {
  it('is kept but not placed, built once asked, and its canvas shrinks after the wait; let go of when no longer wanted', async () => {
    vi.useFakeTimers()
    const f = fake(), warmed: string[] = []
    let rests = 0
    setHeldBackend(() => ({ ...f.make(), warm: (v) => { warmed.push(v.id) }, rest: () => { rests++ } }))
    const s = create(() => ({ shown: false, keep: false }))
    const One = (): JSX.Element => { const { shown, keep } = s(); return createElement(HeldView, { shown, keep, camera: CAMERA, className: 'one' }, createElement('group')) }
    const m = await run(mount(createElement(One)))
    expect(heldStageViews()).toHaveLength(0)
    s.setState({ keep: true }); await vi.advanceTimersByTimeAsync(50)
    const [id] = heldStageViews()
    expect(id).toBeDefined(); expect(heldStageActive()).toBeNull(); expect(f.placed).toEqual([])
    warmHeldView(id, () => true)
    expect(warmed).toEqual([id])
    // In hand it is drawn already: nothing to make ready.
    s.setState({ shown: true }); await vi.advanceTimersByTimeAsync(50)
    warmHeldView(id, () => true)
    expect(warmed).toEqual([id]); expect(f.placed.at(-1)).toBe(id)
    const before = rests
    s.setState({ shown: false }); await vi.advanceTimersByTimeAsync(IDLE_DESKTOP_MS + 1000)
    expect(heldStageViews()).toEqual([id]); expect(rests).toBe(before + 1)
    s.setState({ keep: false }); await vi.advanceTimersByTimeAsync(50)
    expect(heldStageViews()).toHaveLength(0)
    await run(m.unmount())
    setHeldBackend(null); vi.useRealTimers()
  })
})

describe('a kept view out of hand', () => {
  it('runs none of its frame callbacks until it is in hand again, then the newest of them, with its own delta', () => {
    const subs: { ref: { current: (...a: unknown[]) => void }; priority: number }[] = []
    const root = { subscribe: (ref: { current: (...a: unknown[]) => void }, priority: number) => { subs.push({ ref, priority }); return () => {} }, priority: 0 }
    let inHand = false
    const own = inHandOnly(root as never, () => inHand, () => 2.5)
    const calls: string[] = []
    const ref = { current: (_s: unknown, delta: number): void => { calls.push(`first ${delta}`) } }
    own.subscribe(ref as never, 2, {} as never)
    expect(subs).toHaveLength(1)
    expect(subs[0].priority).toBe(2)
    subs[0].ref.current({}, 0.016)
    expect(calls).toEqual([])
    inHand = true
    subs[0].ref.current({}, 0.016)
    ref.current = (_s: unknown, delta: number) => { calls.push(`newer ${delta}`) }
    subs[0].ref.current({}, 0.016)
    // Its own time since its last frame, not the shared canvas's.
    expect(calls).toEqual(['first 2.5', 'newer 2.5'])
    // What it does not override is the root's own.
    expect((own as unknown as { priority: number }).priority).toBe(0)
  })
})
