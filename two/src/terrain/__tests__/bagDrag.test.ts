/**
 * bagDrag.test.ts - picking a BAG tile up and dropping it on a hotbar slot (terrain/bagDrag.ts; owner, 2026-12-05:
 * "touch-hold-drag from bag modal to hotbar should be a feature"). The pure step first: a finger picks up by holding
 * still, a finger that moves first is a scroll, a mouse picks up by moving, a tap stays a tap, a drop needs a slot
 * under it. Then the wiring on a stand-in window: the hold timer, the slot under the pointer, the drop running the
 * tile's own equip once, Esc and the bag closing putting it down, the click a drag ends in swallowed. Which slots
 * light. Real gestures in a real browser: bagDragBrowser.test.tsx. No network.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const page = vi.hoisted(() => {
  const classes = new Set<string>()
  // The slot under each point: x 100 + 50i, y 900, for slots 0 to 8; anything else is no slot.
  const slotEl = (i: number) => ({ getAttribute: (k: string) => (k === 'data-hotbar-slot' ? String(i) : null) })
  const doc = new EventTarget() as EventTarget & Record<string, unknown>
  Object.assign(doc, {
    documentElement: { classList: { toggle: (c: string, on: boolean) => (on ? classes.add(c) : classes.delete(c)), contains: (c: string) => classes.has(c) } },
    elementFromPoint: (x: number, y: number) => {
      const i = Math.round((x - 100) / 50)
      const hit = y >= 880 && y <= 920 && i >= 0 && i <= 8 && Math.abs(x - (100 + 50 * i)) <= 20
      return { closest: (sel: string) => (sel === '[data-hotbar-slot]' && hit ? slotEl(i) : null) }
    },
  })
  ;(globalThis as { document?: unknown }).document = doc
  // Node's EventTarget does not take a listener added with capture back off by the same call: a stand-in that has no
  // capture phase (the window is the only target here, so there is nothing to capture from).
  class Win extends EventTarget {
    addEventListener(t: string, f: EventListenerOrEventListenerObject | null, o?: boolean | AddEventListenerOptions): void { super.addEventListener(t, f, typeof o === 'object' ? { ...o, capture: false } : undefined) }
    removeEventListener(t: string, f: EventListenerOrEventListenerObject | null): void { super.removeEventListener(t, f) }
  }
  const win = new Win()
  ;(globalThis as { window?: unknown }).window = win
  return { classes, win }
})

import {
  HOLD_MS, IDLE, MOUSE_START_PX, SLOP_PX, SWALLOW_CLICK_MS, bagDropTakes, cancelBagDrag, clickIsDrags, escapeBagDrag, installBagDragGuards, pressTile, slotAt, stepDrag, useBagDrag,
  type BagLoad, type DragState,
} from '../bagDrag'
import { COMPILER_ID, QUARRY_ID } from '../../lib/terrain/terrainDb'
import { GHOST_CLEAR_PX, GHOST_LIFT_TOUCH_PX, GHOST_PX, ghostCentre } from '../BagDragGhost'

const BLOCK: BagLoad = { kind: 'block', id: 3 }
const SHARD: BagLoad = { kind: 'held', entry: { kind: 'shard', id: 'abc', name: 'Lantern' } }
const SLOT = (i: number): { x: number; y: number } => ({ x: 100 + 50 * i, y: 900 })

/** Run inputs through the pure step from idle; the last state and every out. */
function run(...inputs: Parameters<typeof stepDrag>[1][]): { s: DragState; outs: string[] } {
  let s = IDLE
  const outs: string[] = []
  for (const i of inputs) {
    const r = stepDrag(s, i)
    s = r.s
    outs.push(r.out.do === 'drop' ? `drop ${r.out.slot}` : r.out.do)
  }
  return { s, outs }
}

const hit = (i: number): { i: number; top: number } => ({ i, top: 880 })
const fingerDown = { t: 'down' as const, pointerId: 1, touch: true, x: 50, y: 300, load: BLOCK }
const mouseDown = { t: 'down' as const, pointerId: 7, touch: false, x: 50, y: 300, load: SHARD }

describe('the step', () => {
  it('a finger held still picks the tile up; let go over a slot, it drops there', () => {
    const r = run(fingerDown, { t: 'move', pointerId: 1, x: 53, y: 304, over: null }, { t: 'hold' }, { t: 'move', pointerId: 1, x: 300, y: 900, over: hit(4) }, { t: 'up', pointerId: 1 })
    expect(r.outs).toEqual(['none', 'none', 'picked', 'none', 'drop 4'])
    expect(r.s).toEqual(IDLE)
  })

  it('a finger that moves past the slop before the hold is a scroll: the hold then does nothing', () => {
    const r = run(fingerDown, { t: 'move', pointerId: 1, x: 50, y: 300 - SLOP_PX - 1, over: null }, { t: 'hold' })
    expect(r.outs).toEqual(['none', 'none', 'none'])
    expect(r.s.phase).toBe('idle')
  })

  it('a finger held past the hold and let go within the slop is a slow tap, answered as a tap', () => {
    const r = run(fingerDown, { t: 'hold' }, { t: 'move', pointerId: 1, x: 50 + SLOP_PX, y: 300, over: null }, { t: 'up', pointerId: 1 })
    expect(r.outs).toEqual(['none', 'picked', 'none', 'tap'])
    // Gone past the slop and back to where it began: a drag put down, not a tap.
    const back = run(fingerDown, { t: 'hold' }, { t: 'move', pointerId: 1, x: 50 + SLOP_PX + 20, y: 300, over: null }, { t: 'move', pointerId: 1, x: 50, y: 300, over: null }, { t: 'up', pointerId: 1 })
    expect(back.outs).toEqual(['none', 'picked', 'none', 'none', 'ended'])
  })

  it('the slot under the drag comes with its top edge, for the ghost to stand clear of', () => {
    const r = run(fingerDown, { t: 'hold' }, { t: 'move', pointerId: 1, x: 300, y: 900, over: hit(4) })
    expect(r.s).toMatchObject({ over: 4, overTop: 880, moved: true })
  })

  it('a finger let go before the hold is a tap: nothing of the drag\'s', () => {
    const r = run(fingerDown, { t: 'up', pointerId: 1 })
    expect(r.outs).toEqual(['none', 'none'])
    expect(r.s.phase).toBe('idle')
  })

  it('a mouse picks up by moving past a few pixels; its hold does nothing; a click without moving is a tap', () => {
    expect(run(mouseDown, { t: 'hold' }).s.phase).toBe('pressing')
    expect(run(mouseDown, { t: 'move', pointerId: 7, x: 50 + MOUSE_START_PX, y: 300, over: null }).s.phase).toBe('pressing')
    const r = run(mouseDown, { t: 'move', pointerId: 7, x: 50 + MOUSE_START_PX + 1, y: 300, over: null }, { t: 'move', pointerId: 7, x: 100, y: 900, over: hit(0) }, { t: 'up', pointerId: 7 })
    expect(r.outs).toEqual(['none', 'picked', 'none', 'drop 0'])
    expect(run(mouseDown, { t: 'up', pointerId: 7 }).outs).toEqual(['none', 'none'])
  })

  it('let go anywhere but a slot, or cancelled, it ends with nothing dropped', () => {
    expect(run(fingerDown, { t: 'hold' }, { t: 'move', pointerId: 1, x: 200, y: 500, over: null }, { t: 'up', pointerId: 1 }).outs).toEqual(['none', 'picked', 'none', 'ended'])
    expect(run(fingerDown, { t: 'hold' }, { t: 'move', pointerId: 1, x: 300, y: 900, over: hit(4) }, { t: 'cancel' }).outs).toEqual(['none', 'picked', 'none', 'ended'])
    expect(run(fingerDown, { t: 'cancel' }).outs).toEqual(['none', 'none'])
  })

  it('one pointer at a time: a second finger changes nothing', () => {
    const r = run(fingerDown, { t: 'hold' }, { ...fingerDown, pointerId: 2, load: SHARD }, { t: 'move', pointerId: 2, x: 300, y: 900, over: hit(4) }, { t: 'up', pointerId: 2 })
    expect(r.outs).toEqual(['none', 'picked', 'none', 'none', 'none'])
    expect(r.s.phase).toBe('dragging')
    expect(r.s.load).toBe(BLOCK)
    expect(r.s.over).toBeNull()
  })
})

describe('which slot lights', () => {
  it('any slot lights for anything, the tools\' slots too (owner, 2026-12-05: "we should be able to put anything in hotbar slot 1 and 2"); none out of range', () => {
    const inv = { hotbar: [COMPILER_ID, QUARRY_ID, 0, 5, 0, 0, 0, 0, 0] }
    const all = new Array(9).fill(true)
    expect(inv.hotbar.map((_, i) => bagDropTakes(BLOCK, inv, i))).toEqual(all)
    expect(inv.hotbar.map((_, i) => bagDropTakes(SHARD, inv, i))).toEqual(all)
    expect(inv.hotbar.map((_, i) => bagDropTakes({ kind: 'charges' }, inv, i))).toEqual(all)
    expect(bagDropTakes(BLOCK, inv, -1)).toBe(false)
    expect(bagDropTakes(BLOCK, inv, 9)).toBe(false)
  })
})

/** A pointer event on the stand-in window. */
function fire(type: string, fields: Record<string, unknown>): Event {
  const ev = new Event(type, { cancelable: true })
  Object.assign(ev, fields)
  page.win.dispatchEvent(ev)
  return ev
}
const press = (pointerType: string, button = 0, at = { x: 50, y: 300 }, pointerId = 1) => {
  const preventDefault = vi.fn()
  return { ev: { pointerId, pointerType, button, clientX: at.x, clientY: at.y, preventDefault }, preventDefault }
}

describe('the wiring', () => {
  // Each case on its own clock, well past the last case's swallowed click.
  let hour = 0
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(Date.UTC(2027, 0, 1) + ++hour * 3_600_000) })
  afterEach(() => { cancelBagDrag(); vi.useRealTimers(); useBagDrag.setState(IDLE, true) })

  it('finds the slot under a point by its data-hotbar-slot', () => {
    expect(slotAt(SLOT(3).x, SLOT(3).y)).toEqual({ i: 3, top: SLOT(3).y })
    expect(slotAt(10, 10)).toBeNull()
  })

  it('a finger held HOLD_MS picks up; over slot 3 and let go, the tile\'s own equip runs once for slot 3, and the next click is swallowed', () => {
    const drop = vi.fn()
    const { ev, preventDefault } = press('touch')
    pressTile(ev, BLOCK, drop)
    // A finger's press is left alone, so the list can still scroll from it.
    expect(preventDefault).not.toHaveBeenCalled()
    vi.advanceTimersByTime(HOLD_MS - 1)
    expect(useBagDrag.getState().phase).toBe('pressing')
    vi.advanceTimersByTime(1)
    expect(useBagDrag.getState().phase).toBe('dragging')
    expect(page.classes.has('is-bagdragging')).toBe(true)
    fire('pointermove', { pointerId: 1, clientX: SLOT(3).x, clientY: SLOT(3).y })
    expect(useBagDrag.getState()).toMatchObject({ over: 3, overTop: SLOT(3).y, x: SLOT(3).x, y: SLOT(3).y })
    fire('pointerup', { pointerId: 1, clientX: SLOT(3).x, clientY: SLOT(3).y })
    expect(drop).toHaveBeenCalledTimes(1)
    expect(drop).toHaveBeenCalledWith(3)
    expect(useBagDrag.getState().phase).toBe('idle')
    expect(page.classes.has('is-bagdragging')).toBe(false)
    expect(clickIsDrags()).toBe(true)
    vi.advanceTimersByTime(SWALLOW_CLICK_MS + 1)
    expect(clickIsDrags()).toBe(false)
    // The listeners are gone: a later move or let-go does nothing.
    fire('pointerup', { pointerId: 1, clientX: SLOT(3).x, clientY: SLOT(3).y })
    expect(drop).toHaveBeenCalledTimes(1)
  })

  it('the slot is the one it is let go over, not the last move\'s', () => {
    const drop = vi.fn()
    pressTile(press('pen').ev, SHARD, drop)
    vi.advanceTimersByTime(HOLD_MS)
    fire('pointermove', { pointerId: 1, clientX: SLOT(2).x, clientY: SLOT(2).y })
    fire('pointerup', { pointerId: 1, clientX: SLOT(5).x, clientY: SLOT(5).y })
    expect(drop).toHaveBeenCalledWith(5)
  })

  it('a finger that moves first scrolls: no pick up, no drop, and a tap after it is not swallowed', () => {
    const drop = vi.fn()
    pressTile(press('touch').ev, BLOCK, drop)
    fire('pointermove', { pointerId: 1, clientX: 50, clientY: 300 - SLOP_PX - 4 })
    vi.advanceTimersByTime(HOLD_MS * 2)
    expect(useBagDrag.getState().phase).toBe('idle')
    fire('pointerup', { pointerId: 1, clientX: SLOT(1).x, clientY: SLOT(1).y })
    expect(drop).not.toHaveBeenCalled()
    expect(clickIsDrags()).toBe(false)
  })

  it('the browser taking the gesture (pointercancel) puts it down', () => {
    const drop = vi.fn()
    pressTile(press('touch').ev, BLOCK, drop)
    vi.advanceTimersByTime(HOLD_MS)
    fire('pointermove', { pointerId: 1, clientX: SLOT(1).x, clientY: SLOT(1).y })
    fire('pointercancel', { pointerId: 1 })
    expect(useBagDrag.getState().phase).toBe('idle')
    expect(drop).not.toHaveBeenCalled()
  })

  it('a mouse: only the main button, the press keeps the text unselected, moving picks up, let go off the bar drops nothing', () => {
    const drop = vi.fn()
    pressTile(press('mouse', 2).ev, SHARD, drop)
    expect(useBagDrag.getState().phase).toBe('idle')
    const { ev, preventDefault } = press('mouse', 0)
    pressTile(ev, SHARD, drop)
    expect(preventDefault).toHaveBeenCalled()
    vi.advanceTimersByTime(HOLD_MS * 3)
    expect(useBagDrag.getState().phase).toBe('pressing')
    fire('pointermove', { pointerId: 1, clientX: 60, clientY: 300 })
    expect(useBagDrag.getState().phase).toBe('dragging')
    fire('pointerup', { pointerId: 1, clientX: 400, clientY: 400 })
    expect(drop).not.toHaveBeenCalled()
    expect(useBagDrag.getState().phase).toBe('idle')
  })

  it('a slow tap: a finger held past HOLD_MS and let go where it began runs the tile\'s tap once, and the browser\'s click after it is not a second', () => {
    const drop = vi.fn()
    const tap = vi.fn()
    const off = installBagDragGuards()
    try {
      pressTile(press('touch').ev, BLOCK, drop, tap)
      vi.advanceTimersByTime(HOLD_MS + 200)
      expect(useBagDrag.getState().phase).toBe('dragging')
      fire('pointermove', { pointerId: 1, clientX: 50 + SLOP_PX - 1, clientY: 300 })
      fire('pointerup', { pointerId: 1, clientX: 50 + SLOP_PX - 1, clientY: 300 })
      expect(tap).toHaveBeenCalledTimes(1)
      expect(drop).not.toHaveBeenCalled()
      expect(fire('click', {}).defaultPrevented).toBe(true)
    } finally { off() }
  })

  it('a new press disarms the swallow: a quick tap right after a drop is a tap', () => {
    const off = installBagDragGuards()
    try {
      pressTile(press('touch').ev, BLOCK, vi.fn())
      vi.advanceTimersByTime(HOLD_MS)
      fire('pointermove', { pointerId: 1, clientX: SLOT(2).x, clientY: SLOT(2).y })
      fire('pointerup', { pointerId: 1, clientX: SLOT(2).x, clientY: SLOT(2).y })
      expect(clickIsDrags()).toBe(true)
      vi.advanceTimersByTime(60)
      fire('pointerdown', { pointerId: 2 })
      expect(clickIsDrags()).toBe(false)
      expect(fire('click', {}).defaultPrevented).toBe(false)
    } finally { off() }
  })

  it('escapeBagDrag: only with a tile up, which it puts down', () => {
    expect(escapeBagDrag()).toBe(false)
    pressTile(press('touch').ev, BLOCK, vi.fn())
    expect(escapeBagDrag()).toBe(false)
    vi.advanceTimersByTime(HOLD_MS)
    expect(escapeBagDrag()).toBe(true)
    expect(useBagDrag.getState().phase).toBe('idle')
  })

  it('Esc puts it down and goes no further (the bag stays open); the bag closing puts it down', () => {
    const drop = vi.fn()
    pressTile(press('touch').ev, BLOCK, drop)
    vi.advanceTimersByTime(HOLD_MS)
    fire('pointermove', { pointerId: 1, clientX: SLOT(4).x, clientY: SLOT(4).y })
    const later = vi.fn()
    page.win.addEventListener('keydown', later)
    const esc = fire('keydown', { key: 'Escape' })
    page.win.removeEventListener('keydown', later)
    expect(esc.defaultPrevented).toBe(true)
    expect(later).not.toHaveBeenCalled()
    expect(useBagDrag.getState().phase).toBe('idle')
    pressTile(press('touch').ev, BLOCK, drop)
    vi.advanceTimersByTime(HOLD_MS)
    cancelBagDrag()
    expect(useBagDrag.getState().phase).toBe('idle')
    fire('pointerup', { pointerId: 1, clientX: SLOT(4).x, clientY: SLOT(4).y })
    expect(drop).not.toHaveBeenCalled()
  })

  it('a long press raises no menu while a tile is pressed', () => {
    pressTile(press('touch').ev, BLOCK, vi.fn())
    expect(fire('contextmenu', {}).defaultPrevented).toBe(true)
    cancelBagDrag()
    expect(fire('contextmenu', {}).defaultPrevented).toBe(false)
  })
})

describe('the ghost across a phone\'s screen (review of #1157: cut off over slot 1)', () => {
  it('never closer than half its width to either edge; anywhere between, right over the finger', () => {
    expect(ghostCentre(10, 900, true, null, 360).x).toBe(GHOST_PX / 2)
    expect(ghostCentre(355, 900, true, null, 360).x).toBe(360 - GHOST_PX / 2)
    expect(ghostCentre(180, 900, true, null, 360)).toEqual({ x: 180, y: 900 - GHOST_LIFT_TOUCH_PX })
    // Over a slot it still stands clear above it.
    expect(ghostCentre(10, 900, true, 860, 360)).toEqual({ x: GHOST_PX / 2, y: 860 - GHOST_CLEAR_PX - GHOST_PX / 2 })
    // No width known: kept off the left edge only.
    expect(ghostCentre(10, 900, false, null).x).toBe(GHOST_PX / 2)
    expect(ghostCentre(5000, 900, false, null).x).toBe(5000)
  })
})
