/**
 * placeFromBagHandoff.test.ts - PLACE from a bag tile in MAIN with the mouse captured (terrain/bagPlace.ts), through
 * the real chain: MAIN's placing frees the mouse for its aim (store/mainPlace.ts beginMainPlacing), and again when
 * what is lined up comes in (store/placeSession.ts), both before the browser says the mouse is free. The yellow copy
 * of the cursor (hooks/cursorHandoff.ts) leaves from where the drawn triangle stood on the tile, never the centre,
 * and the reticle neither flashes nor fades (review of #1239). The lock and the triangle are the real modules; only
 * the page and the browser are stand-ins.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  ;(globalThis as { window?: unknown }).window ??= globalThis
  if (typeof localStorage === 'undefined') {
    const mem = new Map<string, string>()
    ;(globalThis as { localStorage?: unknown }).localStorage = {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => { mem.set(k, String(v)) },
      removeItem: (k: string) => { mem.delete(k) },
      clear: () => { mem.clear() },
      key: () => null,
      get length() { return mem.size },
    }
  }
})

// MAIN on screen, past the tour: what lined up from the bag opens its cards over MAIN (store/placeSession.ts).
const pad = vi.hoisted(() => ({ mode: 'terrain' as string }))
vi.mock('../../store/padMode', async (orig) => ({
  ...(await orig<typeof import('../../store/padMode')>()),
  currentPadMode: () => pad.mode,
  switchMode: (to: string) => { pad.mode = to },
  enterTerrainMode: () => { pad.mode = 'terrain'; return true },
}))
vi.mock('../../store/modeOrder', async (orig) => ({ ...(await orig<typeof import('../../store/modeOrder')>()), customModesApply: () => true }))

import { FREE_ATTR, resetMouseLockForTests, watchMouseFree } from '../../hooks/useMouseLock'
import { HANDOFF_ATTR, MOTION_ATTR } from '../../hooks/cursorHandoff'
import { CURSOR_HOTSPOT, armVirtualCursor, resetVirtualCursorForTests, startVirtualCursor, virtualCursorAt, virtualCursorOn, virtualCursorShown } from '../../hooks/virtualCursor'
import { setFingerInput } from '../../hooks/useFingerInput'
import { setTerrainSession, type TerrainSession } from '../../store/useTerrain'
import { terrainCursor } from '../../lib/terrain/terrainCursor'
import '../../store/placeSession'
import { useShards } from '../../store/useShards'
import { useCyberspace } from '../../store/useCyberspace'
import { placeFromBag } from '../bagPlace'

type Listener = (e: Event) => void
class Bus {
  private on = new Map<string, Set<Listener>>()
  addEventListener(t: string, f: Listener): void { (this.on.get(t) ?? this.on.set(t, new Set()).get(t)!).add(f) }
  removeEventListener(t: string, f: Listener): void { this.on.get(t)?.delete(f) }
  fire(t: string, props: Record<string, unknown> = {}): void { const e = new Event(t); for (const [k, v] of Object.entries(props)) Object.defineProperty(e, k, { value: v }); for (const f of [...(this.on.get(t) ?? [])]) f(e) }
}

/** An element made by the page: its class and its style. */
class FakeNode {
  className = ''
  isConnected = true
  style: Record<string, string> = {}
  setAttribute(): void {}
}
let made: FakeNode[] = []
let bagUp = false
const canvas = { tagName: 'CANVAS', dataset: { scene: 'main' } }
const doc = Object.assign(new Bus(), {
  pointerLockElement: null as unknown,
  /** The browser answers a moment later, as Chrome and Safari do: never in the same call. */
  exitPointerLock: vi.fn(() => { setTimeout(answer, 30) }),
  querySelector: (sel: string): unknown => (sel.includes('data-scene') ? canvas
    : sel === '.terrain-crosshair' ? { classList: { contains: () => false } }
    : sel === '.terrainview.is-bag' ? (bagUp ? {} : null) : null),
  querySelectorAll: (): unknown[] => [],
  elementFromPoint: (): unknown => null,
  body: { appendChild: (n: FakeNode): void => { made.push(n) } },
  createElement: (): FakeNode => new FakeNode(),
  documentElement: {
    marks: new Set<string>(),
    setAttribute(k: string): void { this.marks.add(k) },
    removeAttribute(k: string): void { this.marks.delete(k) },
    hasAttribute(k: string): boolean { return this.marks.has(k) },
  },
})
function answer(): void {
  if (!doc.pointerLockElement) return
  doc.pointerLockElement = null
  doc.fire('pointerlockchange')
}
const win = new Bus()
const marked = (k: string): boolean => doc.documentElement.hasAttribute(k)

beforeEach(() => {
  vi.useFakeTimers()
  made = []
  bagUp = false
  pad.mode = 'terrain'
  doc.pointerLockElement = null
  doc.documentElement.marks.clear()
  doc.exitPointerLock.mockClear()
  vi.stubGlobal('document', doc)
  const w = globalThis as unknown as Record<string, unknown>
  w.matchMedia = (q: string) => ({ matches: !q.includes('reduced-motion') })
  w.innerWidth = 1280
  w.innerHeight = 800
  w.addEventListener = win.addEventListener.bind(win)
  w.removeEventListener = win.removeEventListener.bind(win)
  resetMouseLockForTests()
  resetVirtualCursorForTests()
  armVirtualCursor(win)
  setFingerInput(false)
  // MAIN's crosshair on a block's top face: the cell above it is where the shard goes.
  const cs = useCyberspace.getState()
  setTerrainSession({ owner: cs.identity.pubkey || 'local', plane: cs.plane, kept: 'memory', db: null, pending: new Map(), ready: new Promise(() => {}), world: { origin: { x: 1000n, y: 2000n, z: 3000n } } } as unknown as TerrainSession)
  terrainCursor.hit = { cell: [1, 2, 3], normal: [0, 1, 0], distance: 2 }
  terrainCursor.air = null
  terrainCursor.ahead = [0, 0, 3]
  useShards.setState({ pending: null, placedLast: null, deployStatus: 'idle' })
})
afterEach(() => {
  useShards.getState().cancelDeploy()
  useCyberspace.setState({ placeAim: null })
  setTerrainSession(null)
  terrainCursor.hit = null
  terrainCursor.ahead = null
  resetMouseLockForTests()
  resetVirtualCursorForTests()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('PLACE from a bag tile in MAIN, the mouse captured', () => {
  it('the yellow copy leaves from the drawn triangle on the tile, and the reticle neither flashes nor fades', () => {
    watchMouseFree()
    win.fire('pointermove', { pointerType: 'mouse', clientX: 980, clientY: 520 })
    // Captured by a click on the scene, then the bag opened: the drawn triangle works it, moved onto a tile.
    doc.pointerLockElement = canvas
    doc.fire('pointerlockchange')
    vi.advanceTimersByTime(400)
    bagUp = true
    startVirtualCursor()
    win.fire('pointerdown', { pointerType: 'mouse', button: 0, target: canvas })
    win.fire('pointermove', { pointerType: 'mouse', movementX: -200, movementY: 90, target: canvas })
    expect(virtualCursorShown()).toBe(true)
    const tile = virtualCursorAt()

    // PLACE on the tile: the real chain frees the mouse twice before the browser answers.
    expect(placeFromBag('shards', () => { useShards.setState({ pending: { type: 'shard', shardId: 'lantern-1' } as never }); return null })).toBeNull()
    bagUp = false
    expect(doc.exitPointerLock).toHaveBeenCalledTimes(2)
    expect(useCyberspace.getState().placeAim).not.toBeNull()
    // The drawn triangle is down and the browser has not answered: the reticle is held hidden, with no fade.
    expect(virtualCursorOn()).toBe(false)
    expect(doc.pointerLockElement).toBe(canvas)
    expect(marked(FREE_ATTR)).toBe(true)
    expect(marked(MOTION_ATTR)).toBe(false)

    vi.advanceTimersByTime(30)
    expect(doc.pointerLockElement).toBeNull()
    const copy = made.find((n) => n.className === 'cursor-ghost')!
    expect(copy.style.display).toBe('block')
    expect(copy.style.transform).toBe(`translate3d(${tile.x - CURSOR_HOTSPOT.x}px, ${tile.y - CURSOR_HOTSPOT.y}px, 0)`)
    expect(marked(HANDOFF_ATTR)).toBe(true)
    expect(marked(MOTION_ATTR)).toBe(false)
    expect(marked(FREE_ATTR)).toBe(true)
  })
})
