/**
 * frameDriverBroadcast.test.ts: the stream's page draws 30 frames a second
 * (lib/tv/broadcast BROADCAST_FPS, lib/framePacer), every other frame of its
 * 60 Hz virtual display; fps=25 and fps=60 on its address for testing. Off the
 * stream, nothing changes: every frame of a 60 Hz display is drawn as before.
 *
 * The driver runs here under the same stand-in for React as frameDriverClock.test.ts,
 * with R3F's advance recorded and the display's frames driven by hand.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

interface Effect { deps?: unknown[]; cleanup?: () => void }
const effects: Effect[] = []
const refs: Array<{ current: unknown }> = []
let pending: Array<() => void> = []
let ei = 0
let ri = 0
vi.mock('react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react')>()),
  useRef: (v: unknown) => { refs[ri] ??= { current: v }; return refs[ri++] },
  useEffect: (fn: () => void | (() => void), deps?: unknown[]) => {
    const k = ei++
    const prev = effects[k]
    if (prev && deps && prev.deps && deps.every((d, n) => d === prev.deps![n])) return
    pending.push(() => { prev?.cleanup?.(); effects[k] = { deps, cleanup: fn() || undefined } })
  },
}))

const fiber = vi.hoisted(() => ({ advanced: [] as number[] }))
const three = { clock: { autoStart: true, stop: () => {} }, scene: { children: [] }, camera: {} }
const get = (): typeof three => three
vi.mock('@react-three/fiber', () => ({
  advance: (at: number) => { fiber.advanced.push(at) },
  useThree: (sel: (s: { get: typeof get }) => unknown) => sel({ get }),
}))
const bench = vi.hoisted(() => ({ open: false }))
vi.mock('../../store/useWorkshop', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../store/useWorkshop')>()
  // The hook reads the bench here; the store's own methods stay for everything else.
  return { ...actual, useWorkshop: Object.assign((sel: (s: { open: boolean }) => unknown) => sel(bench), actual.useWorkshop) }
})

// A game on screen covers the scene too (game/GameView.tsx); none is, here.
vi.mock('../../store/useGame', () => ({ useGame: (sel: (s: { session: null }) => unknown) => sel({ session: null }) }))
vi.mock('../../store/useTerrain', () => ({ useTerrain: Object.assign((sel: (s: { active: boolean }) => unknown) => sel({ active: false }), { getState: () => ({ active: false }), subscribe: () => () => {} }) }))

const { FrameDriver } = await import('../frameDriver')
const { setBroadcastForTest } = await import('../../lib/tv/broadcast')

/** The display: frame callbacks queued, run by `frame(t)` at time t, with performance.now at t too. */
let now = 0
let queue = new Map<number, (t: number) => void>()
let id = 0
const frame = (t: number): void => {
  now = t
  const run = queue
  queue = new Map()
  for (const cb of run.values()) cb(t)
}
const listening = { addEventListener: () => {}, removeEventListener: () => {} }
const saved = { window: (globalThis as { window?: unknown }).window, document: (globalThis as { document?: unknown }).document }

beforeAll(() => {
  vi.spyOn(performance, 'now').mockImplementation(() => now)
  ;(globalThis as { requestAnimationFrame?: unknown }).requestAnimationFrame = (cb: (t: number) => void) => { queue.set(++id, cb); return id }
  ;(globalThis as { cancelAnimationFrame?: unknown }).cancelAnimationFrame = (i: number) => { queue.delete(i) }
  ;(globalThis as { window?: unknown }).window = listening
  ;(globalThis as { document?: unknown }).document = listening
})
afterAll(() => {
  vi.restoreAllMocks()
  ;(globalThis as { window?: unknown }).window = saved.window
  ;(globalThis as { document?: unknown }).document = saved.document
})

function render(): void {
  ei = 0
  ri = 0
  pending = []
  FrameDriver()
  for (const run of pending) run()
}

/** Mount the driver afresh (the bench opening and closing again), with the stream as given. */
function mount(on: boolean, fps?: number): void {
  bench.open = true
  render()
  setBroadcastForTest(on, 'normal', 'landscape', fps)
  bench.open = false
  render()
}

/** How many of `n` 60 Hz display frames, from `t0`, the driver draws. */
function draws(n: number, t0: number): number {
  const before = fiber.advanced.length
  for (let i = 1; i <= n; i++) frame(t0 + (i * 1000) / 60)
  return fiber.advanced.length - before
}

afterEach(() => { setBroadcastForTest(null) })

describe('the stream\'s frame rate', () => {
  it('draws every other frame of a 60 Hz display on the stream: 30 a second', () => {
    now = 100_000
    mount(true)
    expect(draws(600, 100_000)).toBe(300)
  })

  it('keeps the scene\'s clock whole: a skipped frame is a longer delta, not lost time', () => {
    now = 200_000
    mount(true)
    const from = fiber.advanced.length
    draws(60, 200_000)
    const at = fiber.advanced.slice(from)
    expect(at.at(-1)! - at[0]).toBeCloseTo(58 / 60, 5)
    for (let i = 1; i < at.length; i++) expect(at[i] - at[i - 1]).toBeCloseTo(2 / 60, 5)
  })

  it('draws 25 a second at fps=25, and every frame at fps=60', () => {
    now = 300_000
    mount(true, 25)
    const n = draws(600, 300_000)
    expect(n).toBeGreaterThanOrEqual(249)
    expect(n).toBeLessThanOrEqual(250)
    now = 400_000
    mount(true, 60)
    expect(draws(600, 400_000)).toBe(600)
  })

  it('leaves every other page alone: every frame of a 60 Hz display drawn', () => {
    now = 500_000
    mount(false)
    expect(draws(600, 500_000)).toBe(600)
  })
})
