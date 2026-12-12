/**
 * chunkSoftDpr.test.ts: a touch screen's view draws softer while many surveyed chunks are drawn (owner, 2026-12-10:
 * "perf took a hit when I went from 3 > 4 surveyed chunks in my local area visible (on my phone)"; ruled B, a
 * softer picture at 4 or more). The rules in renderBudget.ts, then the frame driver itself, run under a small
 * stand-in for React as in frameDriverClock.test.ts, with a terrain group of chunks it counts.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { ChunkSoftener, DprGovernor, FAST_WINDOWS, SOFT_AT_CHUNKS, SOFT_DPR, SOFT_OFF_MS, SOFT_ON_MS, TOUCH_MAX_DPR, TOUCH_MIN_DPR, WINDOW_MS, countDrawnChunks, rememberGovernorDpr, softDpr } from '../renderBudget'

describe('the rules', () => {
  it('softens at 4 drawn chunks to 1.25, one governor step under a phone\'s 1.5', () => {
    expect(SOFT_AT_CHUNKS).toBe(4)
    expect(SOFT_DPR).toBe(1.25)
    expect(SOFT_DPR).toBeLessThan(TOUCH_MAX_DPR)
    expect(SOFT_DPR).toBeGreaterThan(TOUCH_MIN_DPR)
  })

  it('3 chunks never soften; 4 soften once they have stayed for a moment', () => {
    const s = new ChunkSoftener()
    for (let t = 0; t <= 10_000; t += 16) expect(s.update(3, t)).toBe(false)
    expect(s.update(4, 20_000)).toBe(false)
    expect(s.update(4, 20_000 + SOFT_ON_MS - 1)).toBe(false)
    expect(s.update(4, 20_000 + SOFT_ON_MS)).toBe(true)
    expect(s.update(9, 30_000)).toBe(true)
  })

  it('sharpens again only once fewer have been drawn for a while', () => {
    const s = new ChunkSoftener()
    s.update(4, 0)
    expect(s.update(4, SOFT_ON_MS)).toBe(true)
    expect(s.update(3, 10_000)).toBe(true)
    expect(s.update(3, 10_000 + SOFT_OFF_MS - 1)).toBe(true)
    expect(s.update(3, 10_000 + SOFT_OFF_MS)).toBe(false)
  })

  it('a count that wavers at the line never flickers the picture', () => {
    const s = new ChunkSoftener()
    s.update(4, 0)
    s.update(4, SOFT_ON_MS)
    let flips = 0
    let was = s.on
    // 3 and 4 by turns, every second for a minute: it stays soft.
    for (let t = SOFT_ON_MS; t < 60_000; t += 16) {
      const now = s.update(Math.floor(t / 1000) % 2 ? 3 : 4, t)
      if (now !== was) flips++
      was = now
    }
    expect(flips).toBe(0)
    expect(s.on).toBe(true)
    // A chunk meshed again blinks the count for a frame: still sharp.
    const sharp = new ChunkSoftener()
    for (let t = 0; t < 10_000; t += 16) sharp.update(t % 2000 < 32 ? 4 : 3, t)
    expect(sharp.on).toBe(false)
  })

  it('takes the lower of the governor and the soft ratio, never raising past the governor', () => {
    expect(softDpr(1.5, false)).toBe(1.5)
    expect(softDpr(1.5, true)).toBe(1.25)
    expect(softDpr(1.25, true)).toBe(1.25)
    // The governor stepped down further: it stands.
    expect(softDpr(1, true)).toBe(1)
    expect(softDpr(1, false)).toBe(1)
  })

  it('counts each shown chunk once: its solid mesh, not its see-through pass, and none while the field is hidden', () => {
    const m = (name: string, visible = true, renderOrder = 0): { name: string; visible: boolean; renderOrder: number } => ({ name, visible, renderOrder })
    const children = [m('terrain-chunk-a'), m('terrain-chunk-a-clear', true, 1), m('terrain-chunk-b'), m('terrain-chunk-c', false), m('other')]
    expect(countDrawnChunks({ visible: true, children })).toBe(2)
    expect(countDrawnChunks({ visible: false, children })).toBe(0)
    expect(countDrawnChunks(null)).toBe(0)
  })

  it('counts a chunk all water or glass (a see-through pass alone) once too', () => {
    const m = (name: string, renderOrder = 0): { name: string; visible: boolean; renderOrder: number } => ({ name, visible: true, renderOrder })
    // a: solid and see-through; w: see-through only; b: solid only; then c's pair.
    const children = [m('terrain-chunk-a'), m('terrain-chunk-a-clear', 1), m('terrain-chunk-w-clear', 1), m('terrain-chunk-b'), m('terrain-chunk-c'), m('terrain-chunk-c-clear', 1)]
    expect(countDrawnChunks({ visible: true, children })).toBe(4)
  })

  it('softened, the governor never steps itself up past the soft ratio on frames it did not draw at', () => {
    const fast = (g: DprGovernor, upTo: number): number[] => {
      const out: number[] = []
      for (let t = 0; t < WINDOW_MS * (FAST_WINDOWS + 2); t += 10) { const r = g.frame(t, undefined, upTo); if (r !== null) out.push(r) }
      return out
    }
    expect(fast(new DprGovernor(SOFT_DPR, TOUCH_MIN_DPR, TOUCH_MAX_DPR), SOFT_DPR)).toEqual([])
    expect(fast(new DprGovernor(1, TOUCH_MIN_DPR, TOUCH_MAX_DPR), SOFT_DPR)).toEqual([SOFT_DPR])
    expect(fast(new DprGovernor(SOFT_DPR, TOUCH_MIN_DPR, TOUCH_MAX_DPR), Infinity)).toEqual([TOUCH_MAX_DPR])
  })
})

// The driver, under a stand-in for React.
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

const device = vi.hoisted(() => ({ touch: true }))
vi.mock('../renderBudget', async (importOriginal) => ({ ...(await importOriginal<typeof import('../renderBudget')>()), touchScreen: () => device.touch }))

/** The terrain's group: `n` chunks, each a solid mesh and a see-through pass. */
const scene = { children: [] as unknown[], getObjectByName: (name: string): unknown => (name === 'terrain-chunks' ? group : undefined) }
const group = { name: 'terrain-chunks', visible: true, parent: scene as unknown, children: [] as Array<{ name: string; visible: boolean; renderOrder: number }> }
function chunks(n: number): void {
  group.children.length = 0
  for (let i = 0; i < n; i++) group.children.push({ name: `terrain-chunk-${i}`, visible: true, renderOrder: 0 }, { name: `terrain-chunk-${i}-clear`, visible: true, renderOrder: 1 })
}
const set: number[] = []
const three = {
  clock: { autoStart: true, stop: () => {} },
  scene,
  camera: {},
  viewport: { dpr: 1.5 },
  size: { width: 390, height: 844, top: 0, left: 0 },
  setDpr: (d: number) => { set.push(d); three.viewport.dpr = d },
  setSize: () => {},
}
const get = (): typeof three => three
vi.mock('@react-three/fiber', () => ({
  advance: () => {},
  useThree: (sel: (s: { get: typeof get }) => unknown) => sel({ get }),
}))
const bench = vi.hoisted(() => ({ open: false }))
vi.mock('../../store/useWorkshop', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../store/useWorkshop')>()
  return { ...actual, useWorkshop: Object.assign((sel: (s: { open: boolean }) => unknown) => sel(bench), actual.useWorkshop) }
})
vi.mock('../../store/useGame', () => ({ useGame: (sel: (s: { session: null }) => unknown) => sel({ session: null }) }))
vi.mock('../../store/useTerrain', () => ({ useTerrain: Object.assign((sel: (s: { active: boolean }) => unknown) => sel({ active: false }), { getState: () => ({ active: false }), subscribe: () => () => {} }) }))

const { FrameDriver } = await import('../frameDriver')

let now = 0
let queue = new Map<number, (t: number) => void>()
let id = 0
/** Display frames every 16 ms up to `until`. */
function frames(until: number): void {
  for (let t = now + 16; t <= until; t += 16) {
    now = t
    const run = queue
    queue = new Map()
    for (const cb of run.values()) cb(t)
  }
}
const win = { addEventListener: () => {}, removeEventListener: () => {}, devicePixelRatio: 3 }
const saved = { window: (globalThis as { window?: unknown }).window, document: (globalThis as { document?: unknown }).document }

beforeAll(() => {
  vi.spyOn(performance, 'now').mockImplementation(() => now)
  ;(globalThis as { requestAnimationFrame?: unknown }).requestAnimationFrame = (cb: (t: number) => void) => { queue.set(++id, cb); return id }
  ;(globalThis as { cancelAnimationFrame?: unknown }).cancelAnimationFrame = (i: number) => { queue.delete(i) }
  ;(globalThis as { window?: unknown }).window = win
  ;(globalThis as { document?: unknown }).document = { addEventListener: () => {}, removeEventListener: () => {} }
})
afterAll(() => {
  vi.restoreAllMocks()
  ;(globalThis as { window?: unknown }).window = saved.window
  ;(globalThis as { document?: unknown }).document = saved.document
})
beforeEach(() => {
  for (const e of effects) e.cleanup?.()
  effects.length = 0
  refs.length = 0
  queue = new Map()
  set.length = 0
  three.viewport.dpr = 1.5
  bench.open = false
  // Nothing kept from before: as a fresh page load.
  rememberGovernorDpr(null)
})

function mount(): void {
  ei = 0
  ri = 0
  pending = []
  FrameDriver()
  for (const run of pending) run()
}

describe('the frame driver', () => {
  it('a DPR 3 phone at 1.5 softens to 1.25 at 4 chunks and goes back to 1.5 under 4', () => {
    device.touch = true
    now = 100_000
    chunks(3)
    mount()
    frames(now + 10_000)
    expect(set).toEqual([])
    chunks(4)
    frames(now + SOFT_ON_MS + 100)
    expect(set).toEqual([1.25])
    expect(three.viewport.dpr).toBe(1.25)
    chunks(3)
    frames(now + SOFT_OFF_MS - 200)
    expect(set).toEqual([1.25])
    frames(now + 400)
    expect(set).toEqual([1.25, 1.5])
  })

  it('a phone whose governor never stepped comes back to 1.5 after the bench opens and closes while softened', () => {
    device.touch = true
    now = 150_000
    chunks(4)
    mount()
    frames(now + SOFT_ON_MS + 100)
    expect(three.viewport.dpr).toBe(1.25)
    bench.open = true
    mount()
    frames(now + 5000)
    bench.open = false
    mount()
    frames(now + 1000)
    expect(three.viewport.dpr).toBe(1.25)
    chunks(3)
    frames(now + SOFT_OFF_MS + 500)
    expect(three.viewport.dpr).toBe(1.5)
  })

  it('never raises a ratio the governor has stepped down below the soft one', () => {
    device.touch = true
    now = 200_000
    rememberGovernorDpr(1)
    three.viewport.dpr = 1
    chunks(6)
    mount()
    frames(now + 5000)
    chunks(0)
    frames(now + 10_000)
    expect(set.every((d) => d <= 1)).toBe(true)
    expect(three.viewport.dpr).toBe(1)
  })

  it('leaves a desktop as it was, however many chunks are drawn', () => {
    device.touch = false
    now = 300_000
    three.viewport.dpr = 2
    chunks(12)
    mount()
    frames(now + 10_000)
    expect(set).toEqual([])
    expect(three.viewport.dpr).toBe(2)
  })
})
