/**
 * coverGuards.test.ts: the HUD a target marker on the screen's edge keeps
 * clear of (hooks/useCover guards) is measured only while a marker stands on
 * the edge (the 'guards' watch), never as part of BUILD's framing or the
 * chevrons' covers, and a guard out of sight but keeping its box (the
 * hidden compass, TERRAIN's hotbar folded with the pad) is left out. The
 * pad's unfolded box is kept while it is folded away and the deploy bar's
 * widest while it narrows, until the layout changes (the phone turned).
 * They are measured too while a scene label is drawn (the 'labels' watch): a
 * label fades where it meets them (scene/WorldLabel.tsx), measured when
 * something changes and never on the clock for the labels alone; a folding
 * guard says where it stands now (`live`), absent while it is folded away, so
 * a label never fades against a pad that is not there. A row with gaps
 * (TERRAIN's bottom row) guards cell by cell.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

const events = vi.hoisted(() => {
  const g = globalThis as Record<string, unknown>
  const on = new Map<string, Set<() => void>>()
  g.window ??= globalThis
  g.innerWidth = 375
  g.addEventListener = (type: string, f: () => void) => { if (!on.has(type)) on.set(type, new Set()); on.get(type)!.add(f) }
  g.removeEventListener = (type: string, f: () => void) => { on.get(type)?.delete(f) }
  return { fire: (type: string) => { for (const f of [...(on.get(type) ?? [])]) f() } }
})

import { readCovers, readGuards, registerCover, remeasureCovers, setCoverWatch, type GuardFolds } from '../useCover'
import { meetsHud } from '../../lib/labelClear'

interface FakeEl { reads: number; seen: boolean; getBoundingClientRect: () => DOMRect; checkVisibility: () => boolean }

function el(box: { left: number; top: number; right: number; bottom: number }, seen = true): FakeEl {
  const e: FakeEl = {
    reads: 0,
    seen,
    getBoundingClientRect: () => { e.reads++; return { ...box, width: box.right - box.left, height: box.bottom - box.top, x: box.left, y: box.top, toJSON: () => ({}) } as DOMRect },
    checkVisibility: () => e.seen,
  }
  return e
}

const offs: Array<() => void> = []
afterEach(() => {
  for (const w of ['targets', 'guards', 'lens', 'labels']) setCoverWatch(false, w)
  while (offs.length) offs.pop()!()
})

const reg = (e: FakeEl, guard: boolean, cover: boolean, markers = true, folds?: GuardFolds): () => void => {
  const off = registerCover(e as unknown as HTMLElement, 'bottom', markers, guard, cover, folds)
  offs.push(off)
  return off
}
const boxes = (): unknown[] => readGuards().map((g) => g.box)
/** The guards as the markers read them: their box and whether they fold (the box a folding one stands at now aside). */
const kept = (): unknown[] => readGuards().map((g) => ({ box: g.box, folds: g.folds }))

describe('the guards', () => {
  it('are not measured while the markers watch only for their covers', () => {
    const hotbar = el({ left: 8, top: 700, right: 367, bottom: 744 })
    reg(hotbar, true, false)
    setCoverWatch(true, 'targets')
    expect(hotbar.reads).toBe(0)
    expect(readGuards()).toEqual([])
  })

  it('are measured once a marker stands on the edge, and never become covers', () => {
    const hotbar = el({ left: 8, top: 700, right: 367, bottom: 744 })
    reg(hotbar, true, false)
    setCoverWatch(true, 'targets')
    setCoverWatch(true, 'guards')
    expect(hotbar.reads).toBeGreaterThan(0)
    expect(readGuards()).toEqual([{ box: { left: 8, top: 700, right: 367, bottom: 744 }, folds: false }])
    expect(readCovers()).toEqual([])
  })

  it('do not pull in the covers only BUILD\'s framing uses', () => {
    const pad = el({ left: 230, top: 520, right: 375, bottom: 700 })
    // The pad: a cover for the framing, not for the chevrons, and a guard.
    reg(pad, true, true, false)
    setCoverWatch(true, 'targets')
    setCoverWatch(true, 'guards')
    expect(readGuards()).toHaveLength(1)
    expect(readCovers()).toEqual([])
  })

  it('leave out one that is out of sight but keeps its box', () => {
    const shown = el({ left: 280, top: 12, right: 365, bottom: 130 })
    const hidden = el({ left: 8, top: 700, right: 367, bottom: 744 }, false)
    reg(shown, true, false)
    reg(hidden, true, false)
    setCoverWatch(true, 'guards')
    expect(boxes()).toEqual([{ left: 280, top: 12, right: 365, bottom: 130 }])
  })

  it('are measured while a scene label is drawn (scene/WorldLabel.tsx fades against them), never pulling in a cover', () => {
    const hotbar = el({ left: 8, top: 700, right: 367, bottom: 744 })
    const pad = el({ left: 230, top: 520, right: 375, bottom: 700 })
    reg(hotbar, true, false)
    reg(pad, true, true, false)
    setCoverWatch(true, 'labels')
    expect(boxes()).toEqual([{ left: 8, top: 700, right: 367, bottom: 744 }, { left: 230, top: 520, right: 375, bottom: 700 }])
    expect(readCovers()).toEqual([])
    setCoverWatch(false, 'labels')
    const before = hotbar.reads
    setCoverWatch(true, 'targets')
    expect(hotbar.reads).toBe(before)
  })

  it('stop being measured when the edge is empty again', () => {
    const hotbar = el({ left: 8, top: 700, right: 367, bottom: 744 })
    reg(hotbar, true, false)
    setCoverWatch(true, 'guards')
    setCoverWatch(false, 'guards')
    const before = hotbar.reads
    setCoverWatch(true, 'targets')
    expect(hotbar.reads).toBe(before)
  })

  it('keep the pad at its unfolded box after it folds away, until it comes back', () => {
    const PAD = { left: 230, top: 520, right: 375, bottom: 700 }
    const folds: GuardFolds = { kind: 'keep', slot: 'pad-test' }
    // Mounted (unfolded) before any marker reached the edge: measured as it comes.
    const off = reg(el(PAD), true, true, false, folds)
    setCoverWatch(true, 'guards')
    expect(kept()).toContainEqual({ box: PAD, folds: true })
    // A tap folds it: the pad unmounts. Its box stays.
    off()
    setCoverWatch(false, 'guards')
    setCoverWatch(true, 'guards')
    expect(kept()).toContainEqual({ box: PAD, folds: true })
    // It comes back taller (a mode with a status row): the new box replaces the old.
    const TALL = { ...PAD, top: 480 }
    reg(el(TALL), true, true, false, folds)
    expect(kept()).toContainEqual({ box: TALL, folds: true })
    expect(kept()).not.toContainEqual({ box: PAD, folds: true })
  })

  it('keep the deploy bar at its widest while it narrows with the pad, and drop it when it goes', () => {
    const wide = { left: 20, top: 600, right: 355, bottom: 680 }
    const bar = el(wide)
    const off = reg(bar, true, true, false, { kind: 'widest' })
    setCoverWatch(true, 'guards')
    expect(kept()).toContainEqual({ box: wide, folds: true })
    // The pad folds: the bar narrows. It is still kept at its widest.
    bar.getBoundingClientRect = () => ({ left: 20, top: 600, right: 200, bottom: 680, width: 180, height: 80, x: 20, y: 600, toJSON: () => ({}) }) as DOMRect
    setCoverWatch(false, 'guards')
    setCoverWatch(true, 'guards')
    expect(kept()).toContainEqual({ box: wide, folds: true })
    off()
    setCoverWatch(false, 'guards')
    setCoverWatch(true, 'guards')
    expect(kept()).not.toContainEqual({ box: wide, folds: true })
  })

  it('forget the folded pad and the widest deploy bar when the phone turns, and keep what stands afresh', () => {
    const PAD = { left: 230, top: 520, right: 375, bottom: 700 }
    const bar = el({ left: 20, top: 600, right: 355, bottom: 680 })
    const hotbar = el({ left: 8, top: 700, right: 367, bottom: 744 })
    reg(hotbar, true, false)
    const offPad = reg(el(PAD), true, true, false, { kind: 'keep', slot: 'pad-turn' })
    reg(bar, true, true, false, { kind: 'widest' })
    setCoverWatch(true, 'guards')
    offPad()
    expect(kept()).toContainEqual({ box: PAD, folds: true })
    // Only the height changing (the URL bar): the folded pad stays.
    events.fire('resize')
    expect(kept()).toContainEqual({ box: PAD, folds: true })
    // Turned: landscape. The folded pad's old box goes; the bar is kept at its new widest only.
    ;(globalThis as Record<string, unknown>).innerWidth = 812
    bar.getBoundingClientRect = () => ({ left: 400, top: 300, right: 700, bottom: 360, width: 300, height: 60, x: 400, y: 300, toJSON: () => ({}) }) as DOMRect
    events.fire('orientationchange')
    expect(kept()).not.toContainEqual({ box: PAD, folds: true })
    expect(kept()).toContainEqual({ box: { left: 400, top: 300, right: 700, bottom: 360 }, folds: true })
    expect(kept()).not.toContainEqual({ box: { left: 20, top: 300, right: 700, bottom: 680 }, folds: true })
    ;(globalThis as Record<string, unknown>).innerWidth = 375
  })

  it('say where a folding guard stands now, and nothing while it is folded away (a label never fades against it then)', () => {
    const PAD = { left: 230, top: 520, right: 375, bottom: 700 }
    const off = reg(el(PAD), true, true, false, { kind: 'keep', slot: 'pad-live' })
    setCoverWatch(true, 'labels')
    expect(readGuards().find((g) => g.folds)).toEqual({ box: PAD, folds: true, live: PAD })
    off()
    expect(readGuards().find((g) => g.folds)).toEqual({ box: PAD, folds: true })
  })

  it('are measured for the labels alone on a change, when asked, and on a slow sweep, never twice a second', () => {
    const spy = vi.spyOn(globalThis, 'setInterval')
    try {
      const hint = el({ left: 300, top: 12, right: 430, bottom: 60 })
      reg(hint, true, false)
      setCoverWatch(true, 'labels')
      expect(spy).toHaveBeenCalledTimes(1)
      expect(spy.mock.calls[0][1]).toBe(2000)
      const before = hint.reads
      remeasureCovers()
      expect(hint.reads).toBe(before + 1)
      // A marker on the edge brings the twice-a-second clock.
      setCoverWatch(true, 'guards')
      expect(spy).toHaveBeenCalledTimes(2)
      expect(spy.mock.calls[1][1]).toBe(500)
    } finally {
      spy.mockRestore()
    }
  })

  it('follow HUD that moves without resizing (JUMP and DOWN easing up) once its transition ends, and a label then fades against it', () => {
    const jump = el({ left: 520, top: 200, right: 580, bottom: 260 })
    reg(jump, true, false)
    setCoverWatch(true, 'labels')
    // EARTH's label, just over where JUMP stood.
    const label = { left: 503, top: 128, right: 530, bottom: 153 }
    expect(meetsHud(label, readGuards())).toBe(false)
    // JUMP eases up 80px: the same size, so no ResizeObserver hears it.
    jump.getBoundingClientRect = () => ({ left: 520, top: 120, right: 580, bottom: 180, width: 60, height: 60, x: 520, y: 120, toJSON: () => ({}) }) as DOMRect
    events.fire('transitionend')
    expect(meetsHud(label, readGuards())).toBe(true)
  })

  it('let a label come back once HUD over it goes out of sight with no transition (the chat hiding), on the slow sweep', () => {
    vi.useFakeTimers()
    try {
      const chat = el({ left: 100, top: 100, right: 300, bottom: 200 })
      reg(chat, true, false)
      setCoverWatch(true, 'labels')
      const label = { left: 150, top: 150, right: 250, bottom: 162 }
      expect(meetsHud(label, readGuards())).toBe(true)
      chat.seen = false
      vi.advanceTimersByTime(2000)
      expect(meetsHud(label, readGuards())).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })

  it('guard a row with gaps cell by cell, the gaps and the empty cells clear', () => {
    const cell = (left: number, right: number): FakeEl => el({ left, top: 270, right, bottom: 314 })
    // The columns held for HOP HERE: an empty cell, which draws nothing.
    const held = { ...cell(220, 306), childElementCount: 0, matches: () => false }
    const cells = [cell(88, 128), cell(176, 216), held, cell(351, 391)]
    const row = { ...el({ left: 88, top: 270, right: 391, bottom: 314 }), children: cells }
    offs.push(registerCover(row as unknown as HTMLElement, 'bottom', false, true, false, undefined, true))
    setCoverWatch(true, 'labels')
    expect(readGuards().filter((g) => !g.folds).map((g) => g.box)).toEqual([{ left: 88, top: 270, right: 128, bottom: 314 }, { left: 176, top: 270, right: 216, bottom: 314 }, { left: 351, top: 270, right: 391, bottom: 314 }])
  })
})
