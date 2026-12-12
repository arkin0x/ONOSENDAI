/**
 * cursorHandoff.test.ts - the quick handoff between the free mouse's yellow triangle and the captured mouse's inverted
 * reticle (hooks/cursorHandoff.ts; owner, 2026-12-11: "like making the yellow fade in, or fade out", "i liked your ideas
 * too. lets try them").
 *
 * - each part (the fade, the reticle's scale, the glide) is switched by its own flag, and the frames follow it;
 * - captured: the drawn yellow triangle starts opaque where the pointer stood and is gone by the end; the reticle
 *   settles in (settle or settle-scale), after the glide's start when it glides; all within 200 ms;
 * - freed: the real cursor is none and the drawn triangle fades in under the pointer, following it; at the end the real
 *   cursor is back and the triangle gone, in the same step; the reticle lets go (release or release-scale);
 * - reduced motion, touch: nothing at all, the switch is instant;
 * - a card up as the mouse is captured (the drawn .vcursor takes over at once): no second triangle;
 * - the real cursor is never left hidden: frames that never come, the window losing focus, the page hidden.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  ;(globalThis as { window?: unknown }).window ??= globalThis
})

import { HANDOFF, HANDOFF_ATTR, MOTION_ATTR, RETICLE_POP, endHandoff, ghostFrame, handLock, handUnlock, installHandoff, notePointer, resetHandoffForTests, reticleMotion, reticleTip } from '../cursorHandoff'
import { CURSOR_HOTSPOT, RETICLE_CENTRE } from '../virtualCursor'

type Listener = (e: Event) => void
class Bus {
  private on = new Map<string, Set<Listener>>()
  addEventListener(t: string, f: Listener): void { (this.on.get(t) ?? this.on.set(t, new Set()).get(t)!).add(f) }
  removeEventListener(t: string, f: Listener): void { this.on.get(t)?.delete(f) }
  fire(t: string, props: Record<string, unknown> = {}): void { const e = new Event(t); for (const [k, v] of Object.entries(props)) Object.defineProperty(e, k, { value: v }); for (const f of [...(this.on.get(t) ?? [])]) f(e) }
}

class Node {
  className = ''
  isConnected = true
  attrs = new Map<string, string>()
  props = new Map<string, string>()
  style = { display: '', opacity: '', transform: '', setProperty: (k: string, v: string): void => { this.props.set(k, v) } } as Record<string, unknown> & { setProperty: (k: string, v: string) => void }
  setAttribute(k: string, v: string): void { this.attrs.set(k, v) }
  removeAttribute(k: string): void { this.attrs.delete(k) }
  hasAttribute(k: string): boolean { return this.attrs.has(k) }
  getAttribute(k: string): string | null { return this.attrs.get(k) ?? null }
}

let reduce = false
let made: Node[] = []
const win = new Bus()
const docBus = new Bus()
let doc: Bus & { documentElement: Node; body: { appendChild: (n: Node) => void }; createElement: () => Node; querySelector: (sel: string) => Node | null }
/** MAIN's reticle: the handoff sets its length and delay on it, never on the page's root. */
let reticleNode = new Node()
/** What the drawn triangle's element is made with: a Web Animation where the page has them (a test sets it). */
let animate: ((keys: Keyframe[], opts: KeyframeAnimationOptions) => { cancel: () => void }) | null = null
const flags = { ...HANDOFF }

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance', 'Date'] })
  reduce = false
  made = []
  reticleNode = new Node()
  animate = null
  doc = Object.assign(docBus, {
    documentElement: new Node(),
    body: { appendChild: (n: Node): void => { made.push(n) } },
    createElement: (): Node => { const n = new Node(); if (animate) Object.assign(n, { animate }); return n },
    querySelector: (sel: string): Node | null => (sel === '.terrain-crosshair' ? reticleNode : null),
  })
  vi.stubGlobal('document', doc)
  const w = globalThis as unknown as Record<string, unknown>
  w.matchMedia = (q: string) => ({ matches: q.includes('reduced-motion') ? reduce : true })
  w.innerWidth = 1440
  w.innerHeight = 900
  w.addEventListener = win.addEventListener.bind(win)
  w.removeEventListener = win.removeEventListener.bind(win)
  // Frames on the fake clock, 16 ms apart.
  vi.stubGlobal('requestAnimationFrame', (f: (t: number) => void) => setTimeout(() => f(performance.now()), 16) as unknown as number)
  vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id))
  resetHandoffForTests()
  installHandoff(() => false)
})
afterEach(() => {
  resetHandoffForTests()
  Object.assign(HANDOFF, flags)
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const root = (): Node => doc.documentElement
const ghost = (): Node | undefined => made[0]
const ghostAt = (): { x: number; y: number } => {
  const m = /translate3d\(([-\d.]+)px, ([-\d.]+)px/.exec(String(ghost()!.style.transform))!
  return { x: Number(m[1]) + CURSOR_HOTSPOT.x, y: Number(m[2]) + CURSOR_HOTSPOT.y }
}
const mouseAt = (x: number, y: number): void => win.fire('pointermove', { pointerType: 'mouse', clientX: x, clientY: y })

describe('the frames, part by part', () => {
  const from = { x: 100, y: 200 }
  const mid = { x: 720, y: 450 }
  it('captured, the triangle fades out where it stood, or glides to the centre as it fades; without the fade it stays opaque', () => {
    expect(ghostFrame('lock', 0, from, mid, { fade: true, glide: false })).toEqual({ x: 100, y: 200, opacity: 1 })
    expect(ghostFrame('lock', 0.5, from, mid, { fade: true, glide: false })).toEqual({ x: 100, y: 200, opacity: 0.5 })
    expect(ghostFrame('lock', 1, from, mid, { fade: true, glide: false }).opacity).toBe(0)
    const half = ghostFrame('lock', 0.5, from, mid, { fade: true, glide: true })
    expect(half.x).toBeGreaterThan(from.x + (mid.x - from.x) / 2)
    expect(half.opacity).toBeCloseTo(0.75, 5)
    expect(ghostFrame('lock', 1, from, mid, { fade: true, glide: true })).toEqual({ x: 720, y: 450, opacity: 0 })
    expect(ghostFrame('lock', 0.5, from, mid, { fade: false, glide: true }).opacity).toBe(1)
  })
  it('freed, it fades in under the pointer, or glides out from the centre to it', () => {
    expect(ghostFrame('unlock', 0, mid, from, { fade: true, glide: false })).toEqual({ x: 100, y: 200, opacity: 0 })
    expect(ghostFrame('unlock', 1, mid, from, { fade: true, glide: false })).toEqual({ x: 100, y: 200, opacity: 1 })
    expect(ghostFrame('unlock', 0, mid, from, { fade: true, glide: true })).toEqual({ x: 720, y: 450, opacity: 0 })
    expect(ghostFrame('unlock', 1, mid, from, { fade: true, glide: true })).toEqual({ x: 100, y: 200, opacity: 1 })
  })
  it('the reticle settles in and lets go, scaling only with its flag; after a glide it settles as the triangle lands; all within 200 ms', () => {
    expect(reticleMotion('lock', { scale: true, glide: false, ms: 170 })).toEqual({ value: 'settle-scale', delay: 0, ms: 170 })
    expect(reticleMotion('lock', { scale: false, glide: false, ms: 170 })).toEqual({ value: 'settle', delay: 0, ms: 170 })
    expect(reticleMotion('unlock', { scale: true, glide: true, ms: 170 })).toEqual({ value: 'release-scale', delay: 0, ms: 170 })
    expect(reticleMotion('unlock', { scale: false, glide: true, ms: 170 })).toEqual({ value: 'release', delay: 0, ms: 170 })
    const glided = reticleMotion('lock', HANDOFF, true)
    expect(glided.delay).toBeGreaterThan(0)
    expect(glided.delay + glided.ms).toBeLessThanOrEqual(200)
    expect(HANDOFF.ms).toBeGreaterThanOrEqual(150)
    expect(HANDOFF.ms).toBeLessThanOrEqual(200)
    // Twice the old 1.35's growth (owner, 2026-12-11: "too subtle").
    expect(RETICLE_POP).toBe(1.7)
  })
})

describe('captured', () => {
  it('the triangle starts where the pointer stood, opaque, and is gone by the end; the reticle settles in; the real cursor is never touched', () => {
    mouseAt(300, 600)
    handLock(true, false)
    expect(root().hasAttribute(HANDOFF_ATTR)).toBe(false)
    expect(root().getAttribute(MOTION_ATTR)).toBe('settle-scale')
    expect(reticleNode.props.get('--reticle-delay')).toBe(`${Math.round(HANDOFF.ms * 0.35)}ms`)
    expect(root().props.size).toBe(0)
    expect(ghost()!.style.display).toBe('block')
    expect(Number(ghost()!.style.opacity)).toBe(1)
    expect(ghostAt()).toEqual({ x: 300, y: 600 })
    vi.advanceTimersByTime(100)
    expect(Number(ghost()!.style.opacity)).toBeLessThan(1)
    expect(ghostAt().x).toBeGreaterThan(300)
    // Its last frame lands on the reticle (the glide's end): the drawn triangle covers it exactly.
    expect(ghostFrame('lock', 1, { x: 300, y: 600 }, reticleTip())).toEqual({ ...reticleTip(), opacity: 0 })
    vi.advanceTimersByTime(100)
    expect(ghost()!.style.display).toBe('none')
    expect(root().hasAttribute(MOTION_ATTR)).toBe(false)
  })
  it('fade only: the triangle stays where it stood; with the scale off the reticle only fades', () => {
    Object.assign(HANDOFF, { fade: true, scale: false, glide: false })
    mouseAt(300, 600)
    handLock(true, false)
    expect(root().getAttribute(MOTION_ATTR)).toBe('settle')
    expect(reticleNode.props.get('--reticle-delay')).toBe('0ms')
    expect(reticleNode.props.get('--reticle-ms')).toBe(`${HANDOFF.ms}ms`)
    vi.advanceTimersByTime(96)
    expect(ghostAt()).toEqual({ x: 300, y: 600 })
    expect(Number(ghost()!.style.opacity)).toBeLessThan(0.6)
  })
  it('with a card up (the drawn triangle takes the pointer\'s place at once) no second triangle is drawn', () => {
    mouseAt(300, 600)
    handLock(true, true)
    expect(ghost()).toBeUndefined()
    expect(root().getAttribute(MOTION_ATTR)).toBe('settle-scale')
  })
})

describe('freed', () => {
  it('the real cursor is none while the triangle fades in under the pointer, following it; then both are handed back at once', () => {
    mouseAt(300, 600)
    handUnlock(true)
    expect(root().hasAttribute(HANDOFF_ATTR)).toBe(true)
    expect(root().getAttribute(MOTION_ATTR)).toBe('release-scale')
    expect(Number(ghost()!.style.opacity)).toBe(0)
    // Gliding, it leaves the reticle: its centre on the reticle's, on the aim.
    expect(ghostAt().x).toBeCloseTo(720 + CURSOR_HOTSPOT.x - RETICLE_CENTRE.x, 5)
    expect(ghostAt().y).toBeCloseTo(450 + CURSOR_HOTSPOT.y - RETICLE_CENTRE.y, 5)
    vi.advanceTimersByTime(80)
    mouseAt(500, 500)
    vi.advanceTimersByTime(32)
    expect(Number(ghost()!.style.opacity)).toBeGreaterThan(0.5)
    vi.advanceTimersByTime(80)
    // Done: the real cursor back and the triangle gone, together.
    expect(root().hasAttribute(HANDOFF_ATTR)).toBe(false)
    expect(ghost()!.style.display).toBe('none')
    expect(root().hasAttribute(MOTION_ATTR)).toBe(false)
  })
  it('without the glide it stands under the pointer from the start, and follows it', () => {
    Object.assign(HANDOFF, { fade: true, scale: true, glide: false })
    mouseAt(300, 600)
    handUnlock(true)
    expect(ghostAt()).toEqual({ x: 300, y: 600 })
    mouseAt(310, 590)
    vi.advanceTimersByTime(16)
    expect(ghostAt()).toEqual({ x: 310, y: 590 })
  })
  it('freed over a card (the drawn triangle stood in, the reticle hidden): the reticle stays hidden, only the yellow triangle comes back', () => {
    mouseAt(300, 600)
    handUnlock(true, false)
    expect(root().hasAttribute(MOTION_ATTR)).toBe(false)
    expect(root().hasAttribute(HANDOFF_ATTR)).toBe(true)
    vi.advanceTimersByTime(200)
    expect(root().hasAttribute(HANDOFF_ATTR)).toBe(false)
  })
  it('freed while the drawn triangle showed over a card (a picker): the copy glides from where it was, not from the hidden reticle', () => {
    mouseAt(300, 600)
    handUnlock(true, false, { x: 900, y: 250 })
    expect(ghostAt()).toEqual({ x: 900, y: 250 })
    expect(Number(ghost()!.style.opacity)).toBe(0)
  })
  it('captured under the bag (the reticle hidden): only the yellow triangle goes, nothing of the reticle settles in', () => {
    mouseAt(300, 600)
    handLock(true, false, false)
    expect(root().hasAttribute(MOTION_ATTR)).toBe(false)
    expect(ghost()!.style.display).toBe('block')
  })
  it('with neither the fade nor the glide the real cursor is never hidden; the reticle still lets go', () => {
    Object.assign(HANDOFF, { fade: false, scale: true, glide: false })
    mouseAt(300, 600)
    handUnlock(true)
    expect(root().hasAttribute(HANDOFF_ATTR)).toBe(false)
    expect(ghost()).toBeUndefined()
    expect(root().getAttribute(MOTION_ATTR)).toBe('release-scale')
  })
})

describe('instant, and never stuck', () => {
  it('reduced motion: nothing at all', () => {
    reduce = true
    mouseAt(300, 600)
    handUnlock(true)
    handLock(true, false)
    expect(root().attrs.size).toBe(0)
    expect(ghost()).toBeUndefined()
  })
  it('touch, or a finger last on a touch-screen laptop: nothing at all, and a finger never moves the pointer it knows', () => {
    win.fire('pointermove', { pointerType: 'touch', clientX: 5, clientY: 5 })
    handUnlock(false)
    handLock(false, false)
    expect(root().attrs.size).toBe(0)
    expect(ghost()).toBeUndefined()
    // A captured mouse's events are not where the pointer stands either.
    notePointer({ pointerType: 'mouse', clientX: 9, clientY: 9 }, true)
    handUnlock(true)
    expect(ghost()).toBeUndefined()
  })
  it('frames that never come: a hard stop hands the real cursor back', () => {
    vi.stubGlobal('requestAnimationFrame', () => 0)
    mouseAt(300, 600)
    handUnlock(true)
    expect(root().hasAttribute(HANDOFF_ATTR)).toBe(true)
    vi.advanceTimersByTime(HANDOFF.ms + 150)
    expect(root().hasAttribute(HANDOFF_ATTR)).toBe(false)
    expect(ghost()!.style.display).toBe('none')
  })
  it('the window losing focus or the page hidden ends it at once', () => {
    mouseAt(300, 600)
    handUnlock(true)
    win.fire('blur')
    expect(root().hasAttribute(HANDOFF_ATTR)).toBe(false)
    expect(root().hasAttribute(MOTION_ATTR)).toBe(false)
    handUnlock(true)
    docBus.fire('visibilitychange')
    expect(root().hasAttribute(HANDOFF_ATTR)).toBe(false)
  })
  it('a capture during a free\'s handoff ends it first: one triangle, the real cursor back', () => {
    mouseAt(300, 600)
    handUnlock(true)
    vi.advanceTimersByTime(48)
    handLock(true, false)
    expect(root().hasAttribute(HANDOFF_ATTR)).toBe(false)
    expect(made.length).toBe(1)
    expect(root().getAttribute(MOTION_ATTR)).toBe('settle-scale')
    endHandoff()
    expect(root().attrs.size).toBe(0)
  })
})

describe('on the compositor (owner, 2026-12-11: "the animation from cursor to reticle seems choppy")', () => {
  it('the drawn triangle is one Web Animation of its transform and opacity only, from frame 0 to the last, then handed back at its end', () => {
    const runs: Array<{ keys: Keyframe[]; opts: KeyframeAnimationOptions; cancel: ReturnType<typeof vi.fn> }> = []
    animate = (keys, opts) => { const run = { keys, opts, cancel: vi.fn() }; runs.push(run); return run }
    const raf = vi.fn(() => 0)
    vi.stubGlobal('requestAnimationFrame', raf)
    mouseAt(300, 600)
    handUnlock(true)
    expect(runs).toHaveLength(1)
    // No frame of it is stepped from script.
    expect(raf).not.toHaveBeenCalled()
    const { keys, opts } = runs[0]
    expect(opts).toMatchObject({ duration: HANDOFF.ms, fill: 'both' })
    for (const k of keys) expect(Object.keys(k).sort()).toEqual(['offset', 'opacity', 'transform'])
    // From the reticle's centre to the pointer, fading in, as its frames say.
    const at = (k: Keyframe): string => String(k.transform)
    const tip = reticleTip()
    expect(at(keys[0])).toBe(`translate3d(${tip.x - CURSOR_HOTSPOT.x}px, ${tip.y - CURSOR_HOTSPOT.y}px, 0)`)
    expect(at(keys[keys.length - 1])).toBe(`translate3d(${300 - CURSOR_HOTSPOT.x}px, ${600 - CURSOR_HOTSPOT.y}px, 0)`)
    expect(keys[0].opacity).toBe(0)
    expect(keys[keys.length - 1].opacity).toBe(1)
    expect(root().hasAttribute(HANDOFF_ATTR)).toBe(true)
    vi.advanceTimersByTime(HANDOFF.ms)
    expect(root().hasAttribute(HANDOFF_ATTR)).toBe(false)
    expect(ghost()!.style.display).toBe('none')
    expect(runs[0].cancel).toHaveBeenCalled()
  })

  it('freed, the pointer moving off where the copy is heading hands the real cursor back at once; a tremble does not', () => {
    animate = () => ({ cancel: vi.fn() })
    mouseAt(300, 600)
    handUnlock(true)
    win.fire('pointermove', { pointerType: 'mouse', clientX: 302, clientY: 601 })
    expect(root().hasAttribute(HANDOFF_ATTR)).toBe(true)
    win.fire('pointermove', { pointerType: 'mouse', clientX: 340, clientY: 600 })
    expect(root().hasAttribute(HANDOFF_ATTR)).toBe(false)
    expect(ghost()!.style.display).toBe('none')
  })
})
