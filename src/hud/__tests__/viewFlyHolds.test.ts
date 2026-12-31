/**
 * viewFlyHolds.test.ts - VIEW's fly, after the 2026-11-11 rework: Space flies
 * forward and Shift back (keys), the two fly buttons do the same held, and a
 * drag on a held button steers (orbits). R and F are FAR and NEAR again, a
 * cell at a time, not a fly. The pad no longer flies.
 */

import { afterEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'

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

import { flyHold } from '../ViewFlyButtons'
import { tourFlyUp } from '../../hooks/useKeyboard'
import { flyDir, takeSteer, useViewFly } from '../../lib/viewFly'
import { isValidElement, type ReactElement } from 'react'
import { cursorMoveKeys } from '../cursorMoves'
import { ForwardArrow3D, ReverseArrow3D } from '../ui/FlyArrows'
import { stepCursor } from '../../store/cursorStep'
import { useCyberspace } from '../../store/useCyberspace'

const press = (pointerId = 7, x = 100, y = 100) => ({ pointerType: 'touch', button: 0, pointerId, clientX: x, clientY: y, preventDefault: () => {}, stopPropagation: () => {}, currentTarget: { setPointerCapture: () => {} } })

afterEach(() => { useViewFly.setState({ button: 0, pad: 0, key: 0, touch: 0 }); takeSteer() })

describe('the fly buttons fly while held', () => {
  it('Forward flies forward and Back flies back while held, and stop when let go', () => {
    const fwd = flyHold('button', 1)
    fwd.onPointerDown(press() as never)
    expect(useViewFly.getState().button).toBe(1)
    expect(flyDir()).toBe(1)
    fwd.onPointerUp(press() as never)
    expect(flyDir()).toBe(0)
    const back = flyHold('button', -1)
    back.onPointerDown(press() as never)
    expect(flyDir()).toBe(-1)
    back.onLostPointerCapture(press() as never)
    expect(flyDir()).toBe(0)
  })

  it('a drag on a held fly button gathers steer, in CSS pixels, for the scene to orbit by', () => {
    const fwd = flyHold('button', 1)
    fwd.onPointerDown(press(7, 100, 100) as never)
    fwd.onPointerMove(press(7, 130, 112) as never)
    const s = takeSteer()
    expect(s.dx).toBe(30)
    expect(s.dy).toBe(12)
    // Drained: nothing left for the next frame.
    expect(takeSteer()).toEqual({ dx: 0, dy: 0 })
    fwd.onPointerUp(press(7, 130, 112) as never)
  })
})

describe('the tour\'s Space and Shift fly the view in VIEW; past it W A S D, Space and C (hooks/useKeyboard.ts)', () => {
  it('the tour\'s Space keyup ends the forward fly, Shift\'s the back one', () => {
    useViewFly.getState().setKey(1)
    tourFlyUp(-1)
    expect(useViewFly.getState().key).toBe(1)
    tourFlyUp(1)
    expect(useViewFly.getState().key).toBe(0)
    useViewFly.getState().setKey(-1)
    tourFlyUp(-1)
    expect(flyDir()).toBe(0)
  })

  it('useKeyboard: the tour\'s Space forward and Shift back, past it Shift flies nothing; R and F move the cursor; keyup and blur let go', () => {
    const src = readFileSync('src/hooks/useKeyboard.ts', 'utf8')
    // SCAN rides VIEW's view and does not fly (store/useScan.ts): `flies` is canFly outside SCAN.
    expect(src).toMatch(/const flies = canFly\(store, building\) && !scanning/)
    expect(src).toMatch(/const viewKeys = viewKeysApply\(\)/)
    expect(src).toMatch(/if \(flies\) \{ useViewFly\.getState\(\)\.setKey\(1\); return \}/)
    // Shift flies back only in the tour, the first press only. Shift with W A S D no longer turns the world (the arrows
    // do, owner 2026-12-01), so no rotate key holds the fly off.
    expect(src).toMatch(/ShiftLeft' \|\| event\.code === 'ShiftRight'\) && \(flies \|\| viewKeys\)\) \{\s*event\.preventDefault\(\)\s*if \(event\.repeat \|\| viewKeys \|\| customModesApply\(\)\) return\s*useViewFly\.getState\(\)\.setKey\(-1\)/)
    expect(src).not.toMatch(/if \(event\.shiftKey\) \{\s*const rotation/)
    expect(src).not.toMatch(/ROTATE_KEYS|rotateHeld/)
    // R and F just move the cursor, no fly branch.
    expect(src).toMatch(/if \(event\.code === 'KeyR' \|\| event\.code === 'KeyF'\) \{[\s\S]*?store\.moveCursor\(moveDirection\(axes, MOVE_KEYS\[event\.code\]\)\)/)
    expect(src).not.toMatch(/canFly\(store, building\)\) \{\s*useViewFly\.getState\(\)\.setKey\(event\.code === 'KeyR'/)
    // Keyup and blur release the key fly; HOP HERE's hold ends on its key's keyup (store/hopHold.ts): Space past the
    // tour, Enter on it (owner, 2026-12-15).
    expect(src).toMatch(/flyKeyUp\(event\.code\)\n/)
    expect(src).toMatch(/if \(event\.code === 'Space'\) tourFlyUp\(1\)\n/)
    // The hold's key let go: the hold ends and the cursor stays where it was left (store/hopHold.ts liftHopHold, owner item 58).
    expect(src).toMatch(/const up = event\.code === 'Space' \? 'Space' : isEnter\(event\) \? 'Enter' : null\n\s*if \(up !== null && up === hopKey\) \{ hopKey = null; liftHopHold\('key'\) \}/)
    expect(src).toMatch(/window\.addEventListener\('blur', flyKeysReleased\)/)
  })

  it('the pad no longer flies: FAR and NEAR bind their cursor step, arrow only, the word kept in the title', () => {
    // The six arrows are one list, the pad's and the placing cards' MOVE card's (hud/cursorMoves.tsx).
    const keys = cursorMoveKeys((letter) => letter)
    const far = keys.find((k) => k.cell === 'away')!
    const near = keys.find((k) => k.cell === 'toward')!
    // Arrow only: the face is the 3D arrow at full size, no word on it; the word is in the title, with the key.
    for (const [k, Arrow, word, key] of [[far, ForwardArrow3D, 'FAR', 'R'], [near, ReverseArrow3D, 'NEAR', 'F']] as const) {
      expect(isValidElement(k.glyph)).toBe(true)
      const g = k.glyph as ReactElement<{ size?: number }>
      expect(g.type).toBe(Arrow)
      expect(g.props.size).toBe(24)
      expect(k.title.startsWith(`${word}: `)).toBe(true)
      expect(k.title).toContain(`(${key})`)
      expect(k.keyHint).toBe(key)
    }
    // Their press is a cursor step (store/cursorStep.ts stepCursor, which the pad's move and the MOVE card both call):
    // the cursor moves a cell, opposite ways for FAR and NEAR, and nothing flies.
    const cs = useCyberspace.getState()
    const start = { ...cs.cursor }
    stepCursor('away')
    const a = useCyberspace.getState().cursor
    const d1 = [a.x - start.x, a.y - start.y, a.z - start.z]
    useCyberspace.setState({ cursor: start })
    stepCursor('toward')
    const b = useCyberspace.getState().cursor
    const d2 = [b.x - start.x, b.y - start.y, b.z - start.z]
    useCyberspace.setState({ cursor: start })
    expect(d1.some((v) => v !== 0n)).toBe(true)
    expect(d2).toEqual(d1.map((v) => -v))
    expect(useViewFly.getState()).toMatchObject({ button: 0, pad: 0, key: 0, touch: 0 })
    // The pad builds its six from that list, each bound to its own cursor step (hud/hideCards.test.tsx presses each and
    // compares it with the MOVE card's); no fly hold on the pad, no FAR / NEAR words on its faces.
    const src = readFileSync('src/hud/TouchControls.tsx', 'utf8')
    expect(src).not.toMatch(/sub: 'FAR'/)
    expect(src).not.toMatch(/sub: 'NEAR'/)
    expect(src).not.toMatch(/flyHold\('pad'/)
    // A one-press key (DOWN's GRAVITY face, padTap) and a ground seat's ACCEL (padPress) are the only other ways; FAR and
    // NEAR are neither pressed, single nor WALK's.
    expect(src).toMatch(/\{\.\.\.\(b\.press \? padPress\(b\) : b\.single \? padTap\(b\) : walking && b\.hold \? padHold\(b\) : bind\(b\.act\)\)\}/)
  })
})
