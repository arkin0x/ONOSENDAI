/**
 * examineArrow.test.tsx: the › on EXAMINE's sheet (hud/blueprint/ExamineSheet) is a button a finger can press. It
 * was a picture with pointer-events off (owner, 2026-12-17: "I can't drag nor press the right arrow button on a
 * blueprint"): on a touch screen a press now moves the strip on by most of a screen, and the › stays while the
 * strip has more to the right. A mouse drags the strip as a finger swipes it (the scrollbar is hidden). Mounted with no DOM: the strip's scroll box is a record the test fills in.
 */
import { afterEach, describe, expect, it } from 'vitest'

;(globalThis as { window?: unknown }).window ??= globalThis

import { createElement } from 'react'
import { fullView } from '../../lib/blueprint/format'
import { mount, settled, type Host } from '../../test/elementRoot'
import { ExamineSheet, PAN_SLOP_PX, moreToRight, nextStep, type ExamineBlueprint } from '../blueprint/ExamineSheet'

const BP: ExamineBlueprint = { name: 'The Compiler', maker: 'ONOSENDAI', description: '', view: fullView({ size: [2, 1, 1], cells: Uint16Array.from([1, 42]) }), prize: { reveal: 'hidden', views: {} }, lock: 'standard', drawnAt: 1_800_000_000 }
const noop = (): void => {}
const w = window as unknown as { matchMedia?: (q: string) => { matches: boolean } }
const had = w.matchMedia
const touchScreen = (coarse: boolean): void => { w.matchMedia = (q: string) => ({ matches: coarse && q === '(pointer: coarse)' }) }
afterEach(() => { w.matchMedia = had })

const arrowOf = (m: { all: () => Host[] }): Host | undefined => m.all().find((h) => /^bp-ex__hint( |$)/.test(String(h.props.className)))
const stripOf = (m: { all: () => Host[] }): Host => m.all().find((h) => /^bp-ex__wrap( |$)/.test(String(h.props.className)))!

describe('the › on a touch screen', () => {
  it('is a button, pressable (no pointer-events trick), with a name for a screen reader', async () => {
    touchScreen(true)
    const m = await mount(createElement(ExamineSheet, { bp: BP, onClose: noop }))
    const arrow = arrowOf(m)
    expect(arrow?.type).toBe('button')
    expect(arrow?.props['aria-hidden']).toBeUndefined()
    expect(String(arrow?.props['aria-label'])).toMatch(/right/)
    expect(typeof arrow?.props.onClick).toBe('function')
    await m.unmount()
  })

  it('a press moves the strip on by most of a screen', async () => {
    touchScreen(true)
    const m = await mount(createElement(ExamineSheet, { bp: BP, onClose: noop }))
    const strip = stripOf(m) as Host & { scrollLeft: number, clientWidth: number, scrollWidth: number, scrollBy: (o: ScrollToOptions) => void }
    const moves: ScrollToOptions[] = []
    Object.assign(strip, { scrollLeft: 0, clientWidth: 680, scrollWidth: 2400, scrollBy: (o: ScrollToOptions) => { moves.push(o); strip.scrollLeft += o.left ?? 0 } })
    ;(arrowOf(m)!.props.onClick as () => void)()
    expect(moves).toHaveLength(1)
    expect(moves[0]!.left).toBe(544)
    expect(strip.scrollLeft).toBe(544)
    await m.unmount()
  })

  it('stays while there is more to the right, and goes at the end of the strip', async () => {
    touchScreen(true)
    const m = await mount(createElement(ExamineSheet, { bp: BP, onClose: noop }))
    const strip = stripOf(m)
    Object.assign(strip, { scrollLeft: 600, clientWidth: 680, scrollWidth: 2400 })
    ;(strip.props.onScroll as () => void)()
    await settled()
    expect(arrowOf(m)).toBeDefined()
    Object.assign(strip, { scrollLeft: 1720 })
    ;(strip.props.onScroll as () => void)()
    await settled()
    expect(arrowOf(m)).toBeUndefined()
    await m.unmount()
  })

  it('a mouse and a fine pointer never get it', async () => {
    touchScreen(false)
    const m = await mount(createElement(ExamineSheet, { bp: BP, onClose: noop }))
    expect(arrowOf(m)).toBeUndefined()
    await m.unmount()
  })
})

describe('moreToRight and nextStep', () => {
  it('a strip not laid out yet counts as having more; the last 8 px count as the end', () => {
    expect(moreToRight({ scrollLeft: 0, clientWidth: 0, scrollWidth: 0 })).toBe(true)
    expect(moreToRight({ scrollLeft: 0, clientWidth: 680, scrollWidth: 2400 })).toBe(true)
    expect(moreToRight({ scrollLeft: 1714, clientWidth: 680, scrollWidth: 2400 })).toBe(false)
    expect(moreToRight({ scrollLeft: 0, clientWidth: 1180, scrollWidth: 1180 })).toBe(false)
  })
  it('a step is most of a screen, never under 160 px', () => {
    expect(nextStep({ scrollLeft: 0, clientWidth: 680, scrollWidth: 2400 })).toBe(544)
    expect(nextStep({ scrollLeft: 0, clientWidth: 100, scrollWidth: 2400 })).toBe(160)
  })
})

describe('a mouse drags the strip', () => {
  type Ev = { pointerId: number; pointerType: string; button: number; buttons: number; clientX: number; clientY: number; target: unknown; currentTarget: unknown }
  const ev = (x: number, y: number, more: Partial<Ev> = {}): Ev => ({ pointerId: 1, pointerType: 'mouse', button: 0, buttons: 1, clientX: x, clientY: y, target: null, currentTarget: null, ...more })
  const call = (h: Host, name: string, e: unknown): void => { (h.props[name] as (e: unknown) => void)(e) }

  it('a press and a drag left moves the strip on by as much, and the click it ends in presses nothing', async () => {
    touchScreen(false)
    const m = await mount(createElement(ExamineSheet, { bp: BP, onClose: noop }))
    const strip = stripOf(m) as Host & { scrollLeft: number; scrollTop: number }
    Object.assign(strip, { scrollLeft: 100, scrollTop: 0, clientWidth: 680, scrollWidth: 2400 })
    call(strip, 'onPointerDown', ev(500, 300))
    call(strip, 'onPointerMove', ev(500 - PAN_SLOP_PX + 1, 300))
    expect(strip.scrollLeft).toBe(100)
    call(strip, 'onPointerMove', ev(300, 310))
    await settled()
    expect(strip.scrollLeft).toBe(300)
    expect(strip.scrollTop).toBe(-10)
    // While it drags, the strip selects no text (styles.css .is-panning).
    expect(String(stripOf(m).props.className)).toContain('is-panning')
    call(strip, 'onPointerUp', ev(300, 310, { buttons: 0 }))
    await settled()
    expect(String(stripOf(m).props.className)).not.toContain('is-panning')
    let stopped = 0
    call(strip, 'onClickCapture', { preventDefault: () => { stopped++ }, stopPropagation: () => { stopped++ } })
    expect(stopped).toBe(2)
    await m.unmount()
  })

  it('a plain click is a click; a finger and a press on a button are left to the browser and the button', async () => {
    touchScreen(false)
    const m = await mount(createElement(ExamineSheet, { bp: BP, onClose: noop }))
    const strip = stripOf(m) as Host & { scrollLeft: number; scrollTop: number }
    Object.assign(strip, { scrollLeft: 0, scrollTop: 0, clientWidth: 680, scrollWidth: 2400 })
    call(strip, 'onPointerDown', ev(500, 300))
    call(strip, 'onPointerUp', ev(501, 300))
    let stopped = 0
    call(strip, 'onClickCapture', { preventDefault: () => { stopped++ }, stopPropagation: () => { stopped++ } })
    expect(stopped).toBe(0)
    call(strip, 'onPointerDown', ev(500, 300, { pointerType: 'touch' }))
    call(strip, 'onPointerMove', ev(200, 300, { pointerType: 'touch' }))
    expect(strip.scrollLeft).toBe(0)
    call(strip, 'onPointerDown', ev(500, 300, { target: { closest: (q: string) => (q.includes('button') ? {} : null) } }))
    call(strip, 'onPointerMove', ev(200, 300))
    expect(strip.scrollLeft).toBe(0)
    await m.unmount()
  })
})

describe('a mouse drag that loses its button, or meets a picture', () => {
  type Ev = { pointerId: number; pointerType: string; button: number; buttons: number; clientX: number; clientY: number; target: unknown; currentTarget: unknown }
  const ev = (x: number, y: number, more: Partial<Ev> = {}): Ev => ({ pointerId: 1, pointerType: 'mouse', button: 0, buttons: 1, clientX: x, clientY: y, target: null, currentTarget: null, ...more })
  const call = (h: Host, name: string, e: unknown): void => { (h.props[name] as (e: unknown) => void)(e) }

  it('a move with the button up (let go outside the window) ends the drag, and no click is swallowed after', async () => {
    touchScreen(false)
    const m = await mount(createElement(ExamineSheet, { bp: BP, onClose: noop }))
    const strip = stripOf(m) as Host & { scrollLeft: number; scrollTop: number }
    Object.assign(strip, { scrollLeft: 0, scrollTop: 0, clientWidth: 680, scrollWidth: 2400 })
    call(strip, 'onPointerDown', ev(500, 300))
    call(strip, 'onPointerMove', ev(400, 300))
    expect(strip.scrollLeft).toBe(100)
    call(strip, 'onPointerMove', ev(200, 300, { buttons: 0 }))
    expect(strip.scrollLeft).toBe(100)
    call(strip, 'onPointerMove', ev(100, 300))
    expect(strip.scrollLeft).toBe(100)
    let stopped = 0
    call(strip, 'onClickCapture', { preventDefault: () => { stopped++ }, stopPropagation: () => { stopped++ } })
    expect(stopped).toBe(0)
    await m.unmount()
  })

  it('a drag marks the strip at once, before the selection is let go; a key or a new press disarms the click swallow', async () => {
    touchScreen(false)
    const m = await mount(createElement(ExamineSheet, { bp: BP, onClose: noop }))
    const strip = stripOf(m) as Host & { scrollLeft: number; scrollTop: number }
    const marks: string[] = []
    Object.assign(strip, { scrollLeft: 0, scrollTop: 0, clientWidth: 680, scrollWidth: 2400, classList: { add: (c: string) => { marks.push(c) } } })
    call(strip, 'onPointerDown', ev(500, 300))
    call(strip, 'onPointerMove', ev(400, 300))
    expect(marks).toEqual(['is-panning'])
    call(strip, 'onPointerUp', ev(400, 300, { buttons: 0 }))
    // The drag's click never came; Enter on REPLAY later is a click of its own.
    call(strip, 'onKeyDownCapture', {})
    let stopped = 0
    const click = { preventDefault: () => { stopped++ }, stopPropagation: () => { stopped++ } }
    call(strip, 'onClickCapture', click)
    expect(stopped).toBe(0)
    // The same after a new press.
    call(strip, 'onPointerDown', ev(500, 300))
    call(strip, 'onPointerMove', ev(400, 300))
    call(strip, 'onPointerUp', ev(400, 300, { buttons: 0 }))
    call(strip, 'onPointerDownCapture', {})
    call(strip, 'onClickCapture', click)
    expect(stopped).toBe(0)
    await m.unmount()
  })

  it('the strip never lets a picture be lifted (the browser\'s image drag would cancel the pointer)', async () => {
    touchScreen(false)
    const m = await mount(createElement(ExamineSheet, { bp: BP, onClose: noop }))
    let prevented = false
    call(stripOf(m), 'onDragStart', { preventDefault: () => { prevented = true } })
    expect(prevented).toBe(true)
    await m.unmount()
  })
})

describe('the › once the strip has moved', () => {
  it('stops nudging but stays a button while there is more', async () => {
    touchScreen(true)
    const m = await mount(createElement(ExamineSheet, { bp: BP, onClose: noop }))
    expect(String(arrowOf(m)!.props.className)).not.toContain('is-still')
    const strip = stripOf(m)
    Object.assign(strip, { scrollLeft: 300, clientWidth: 680, scrollWidth: 2400 })
    ;(strip.props.onScroll as () => void)()
    await settled()
    // Not mid-nudge: it keeps going until the nudge under way is back at rest, so it never snaps.
    expect(String(arrowOf(m)!.props.className)).not.toContain('is-still')
    ;(arrowOf(m)!.props.onAnimationIteration as () => void)()
    await settled()
    expect(arrowOf(m)!.type).toBe('button')
    expect(String(arrowOf(m)!.props.className)).toContain('is-still')
    await m.unmount()
  })
})
