/**
 * viewFlyButtons.test.ts - VIEW's forward and back buttons (arkinox,
 * 2026-11-02): only in a free view, each wearing the shared 3D arrow, held
 * to fly and let go to stop.
 */

import { afterEach, describe, expect, it, vi } from 'vitest'
import { createElement, isValidElement, type ReactElement, type ReactNode } from 'react'
import { renderToString } from 'react-dom/server'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
}

vi.mock('../../lib/relay', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/relay')>()),
  publishMany: vi.fn(async () => ({ ok: true })),
  query: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
}))

// As in hudBuildOrder.test.ts: store hooks read the live state in a server render.
vi.mock('zustand', async (importOriginal) => {
  const real = await importOriginal<typeof import('zustand')>()
  const live = (init: Parameters<typeof real.create>[0]) => {
    const hook = real.create(init)
    return Object.assign((sel: (s: unknown) => unknown = (x) => x) => sel(hook.getState()), hook)
  }
  return { ...real, create: (init?: Parameters<typeof real.create>[0]) => (init === undefined ? live : live(init)) }
})

import { ViewFlyButtons } from '../ViewFlyButtons'
import { ForwardArrow3D, ReverseArrow3D } from '../ui/FlyArrows'
import { flySight, useViewFly } from '../../lib/viewFly'
import { useCyberspace } from '../../store/useCyberspace'
import { useBuilder } from '../../store/useBuilder'
import { useTutorial } from '../../store/useTutorial'
import { useNudge } from '../../store/nudge'

type Handlers = Record<string, (e?: unknown) => void>

/** The fly buttons as rendered now: each in a row of its own, its key on it (W and S past the tour, Space and Shift in it). */
function buttons(): Array<ReactElement<Handlers & { className: string; 'aria-label': string; children: ReactNode }>> {
  let tree: ReactNode = null
  renderToString(createElement(() => { tree = ViewFlyButtons(); return null }))
  if (!isValidElement(tree)) return []
  const rows = (tree as ReactElement<{ children: ReactNode[] }>).props.children
  const out: ReactElement[] = []
  for (const row of Array.isArray(rows) ? rows : [rows]) {
    if (!isValidElement(row)) continue
    const kids = (row as ReactElement<{ children: ReactNode }>).props.children
    for (const kid of Array.isArray(kids) ? kids : [kids]) {
      if (isValidElement(kid) && kid.type === 'button') out.push(kid)
    }
  }
  return out as never
}

const press = { pointerType: 'touch', button: 0, pointerId: 7, preventDefault: () => {}, stopPropagation: () => {}, currentTarget: { setPointerCapture: () => {} } }

afterEach(() => {
  useViewFly.setState({ button: 0, touch: 0 })
  useBuilder.getState().exit()
  useCyberspace.getState().clearFocus()
})

describe('the fly buttons', () => {
  it('are not there at your head', () => {
    expect(renderToString(createElement(ViewFlyButtons))).toBe('')
  })

  it('are there in VIEW: forward over back, each with its 3D arrow', () => {
    useCyberspace.getState().viewHere()
    const [fwd, back] = buttons()
    expect(fwd.props['aria-label']).toBe('Fly forward')
    expect(back.props['aria-label']).toBe('Fly back')
    const fwdKids = fwd.props.children as ReactElement[]
    expect(fwdKids[0].type).toBe(ForwardArrow3D)
    expect(renderToString(fwdKids[1])).toMatch(/>W</)
    const backKids = back.props.children as ReactElement[]
    expect(backKids[0].type).toBe(ReverseArrow3D)
    // Its key printed on it, as a pad key has its letter (owner, 2026-12-03: every button has its key on it).
    expect(renderToString(backKids[1])).toMatch(/>S</)
    const html = renderToString(createElement(ViewFlyButtons))
    expect(html).toContain('class="flyorbs"')
    expect(html.match(/<svg/g)).toHaveLength(2)
  })

  it('past the tour forward says W and back says S, and no SHIFT anywhere (owner, 2026-12-04: "SHIFT doesnt have a purpose in VIEW mode anymore")', () => {
    useCyberspace.getState().viewHere()
    const html = renderToString(createElement(ViewFlyButtons))
    expect(html).toMatch(/flyorb__key[^>]*>W</)
    expect(html).toMatch(/flyorb__key[^>]*>S</)
    expect(html).not.toMatch(/SHIFT|Shift/)
    expect(html).not.toMatch(/SPACE|Space/)
  })

  it('gone while NUDGE is open, back when it shuts (owner, 2026-12-11: "when nudge is open, the two arrow buttons for W and S should disappear")', () => {
    useCyberspace.getState().viewHere()
    try {
      useNudge.setState({ open: true })
      expect(renderToString(createElement(ViewFlyButtons))).toBe('')
      useNudge.setState({ open: false })
      expect(buttons().map((b) => b.props['aria-label'])).toEqual(['Fly forward', 'Fly back'])
    } finally { useNudge.setState({ open: false }) }
  })

  it('in the tour\'s VIEW they keep Space and Shift, the keys that still fly there', () => {
    useCyberspace.getState().viewHere()
    useTutorial.setState({ active: true })
    try {
      const html = renderToString(createElement(ViewFlyButtons))
      expect(html).toMatch(/flyorb__key[^>]*>SPACE</)
      expect(html).toMatch(/flyorb__key[^>]*>SHIFT</)
    } finally { useTutorial.setState({ active: false }) }
  })

  it('fly while held and stop when let go', () => {
    useCyberspace.getState().viewHere()
    const [fwd, back] = buttons()
    fwd.props.onPointerDown(press)
    expect(useViewFly.getState().button).toBe(1)
    fwd.props.onPointerUp()
    expect(useViewFly.getState().button).toBe(0)
    back.props.onPointerDown(press)
    expect(useViewFly.getState().button).toBe(-1)
    back.props.onPointerCancel()
    expect(useViewFly.getState().button).toBe(0)
    back.props.onPointerDown(press)
    back.props.onLostPointerCapture()
    expect(useViewFly.getState().button).toBe(0)
  })

  it("a lift on one does not stop the other's fly", () => {
    useCyberspace.getState().viewHere()
    const [fwd, back] = buttons()
    back.props.onPointerDown(press)
    fwd.props.onPointerUp()
    expect(useViewFly.getState().button).toBe(-1)
  })

  it('a finger\'s press flies the line of sight and a mouse\'s or a pen\'s flies level, decided per press (owner, 2026-12-04, revised on #1118)', () => {
    useCyberspace.getState().viewHere()
    const [fwd, back] = buttons()
    fwd.props.onPointerDown(press)
    expect(useViewFly.getState()).toMatchObject({ button: 1, buttonTouch: true })
    expect(flySight()).toBe(true)
    fwd.props.onPointerUp()
    expect(useViewFly.getState()).toMatchObject({ button: 0, buttonTouch: false })
    back.props.onPointerDown({ ...press, pointerType: 'mouse' })
    expect(useViewFly.getState()).toMatchObject({ button: -1, buttonTouch: false })
    expect(flySight()).toBe(false)
    back.props.onPointerUp()
    fwd.props.onPointerDown({ ...press, pointerType: 'pen' })
    expect(useViewFly.getState()).toMatchObject({ button: 1, buttonTouch: false })
    fwd.props.onPointerUp()
  })

  it('a right click does not fly', () => {
    useCyberspace.getState().viewHere()
    const [fwd] = buttons()
    fwd.props.onPointerDown({ ...press, pointerType: 'mouse', button: 2 })
    expect(useViewFly.getState().button).toBe(0)
  })

  it('are not there in BUILD, which moves by its own pad', () => {
    useBuilder.getState().enter('build')
    expect(renderToString(createElement(ViewFlyButtons))).toBe('')
  })
})
