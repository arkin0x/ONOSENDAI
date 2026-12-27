/**
 * lookUnderHand.test.tsx - in TERRAIN what you hold is drawn over the LOOK ball, both where they stand (owner,
 * 2026-12-27, from a tablet on its side: "I like the position, but I don't like them being covered").
 *
 * The button keeps its place over everything and takes the drag, drawing nothing of its own; a copy of the ball in the
 * same place, touching nothing, is drawn at the hand's layer (z-index 0, as the held Compiler, Hammer, charge, pod,
 * block and the rest), earlier in the page, so the hand's layers paint over it. Outside TERRAIN the ball is as it was.
 */

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// Mid-ride the ball stands at rest in its place (hud/RideDock.tsx): which ride screen is on, set here.
const ride = vi.hoisted(() => ({ screen: 'off' as string }))
vi.mock('../../store/rideScreen', async (orig) => ({ ...(await orig<typeof import('../../store/rideScreen')>()), useRideScreen: () => ride.screen }))

;(globalThis as { window?: unknown }).window ??= globalThis
;(globalThis as { addEventListener?: unknown }).addEventListener ??= () => {}
;(globalThis as { removeEventListener?: unknown }).removeEventListener ??= () => {}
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

import { createElement } from 'react'
import { mount, settled, type Host, type Mounted } from '../../test/elementRoot'
import { WalkLookSphere } from '../WalkLookSphere'
import { useCyberspace } from '../../store/useCyberspace'
import { useLayers } from '../../store/useLayers'
import { usePad } from '../../store/usePad'
import { useTerrain } from '../../store/useTerrain'

const CSS = readFileSync(resolve(__dirname, '../../styles.css'), 'utf8')
const cls = (h: Host): string[] => String(h.props.className ?? '').split(' ')
const balls = (m: Mounted): Host[] => m.all().filter((h) => cls(h).includes('walklook'))
/** The declarations of the rule written exactly with this selector. */
const rule = (sel: string): string => {
  const at = CSS.indexOf(`\n${sel} {`)
  if (at < 0) throw new Error(`no rule ${sel}`)
  return CSS.slice(at, CSS.indexOf('}', at))
}

beforeEach(() => {
  useCyberspace.setState({ walking: true })
  useLayers.getState().setLayer('walkLookSphere', true)
  usePad.setState({ open: true })
})
afterEach(() => {
  ride.screen = 'off'
  useTerrain.setState({ active: false })
  useCyberspace.setState({ walking: false })
})

describe('the LOOK ball and what you hold', () => {
  it('outside TERRAIN: the one button, drawing its own ball, as before', async () => {
    const m = await mount(createElement(WalkLookSphere))
    try {
      const [b, ...rest] = balls(m)
      expect(rest).toEqual([])
      expect(b!.type).toBe('button')
      expect(cls(b!)).not.toContain('is-under')
    } finally { await m.unmount() }
  })

  it('in TERRAIN: the button first, in its place, drawing nothing; then the ball as a picture, touching nothing', async () => {
    useTerrain.setState({ active: true })
    const m = await mount(createElement(WalkLookSphere))
    try {
      const [b, pic, ...rest] = balls(m)
      expect(rest).toEqual([])
      expect(b!.type).toBe('button')
      expect(cls(b!)).toEqual(expect.arrayContaining(['orbsquare', 'walklook', 'is-under']))
      expect(pic!.type).toBe('span')
      expect(pic!.props['aria-hidden']).toBe(true)
      expect(cls(pic!)).toEqual(expect.arrayContaining(['orbsquare', 'walklook', 'walklook--picture']))
      // The same ball inside, with its LOOK.
      const inner = pic!.children.find((c): c is Host => typeof c !== 'string')!
      expect(cls(inner)).toEqual(['benchorb', 'benchorb--inside'])
      // TERRAIN left: back to the one button.
      useTerrain.setState({ active: false })
      await settled()
      expect(balls(m)).toHaveLength(1)
      expect(cls(balls(m)[0]!)).not.toContain('is-under')
    } finally { await m.unmount() }
  })

  it('mid-ride at rest in TERRAIN: the resting button drawing nothing, and the picture, resting too', async () => {
    useTerrain.setState({ active: true })
    ride.screen = 'home'
    const m = await mount(createElement(WalkLookSphere))
    try {
      const [b, pic, ...rest] = balls(m)
      expect(rest).toEqual([])
      expect(b!.type).toBe('button')
      expect(cls(b!)).toEqual(expect.arrayContaining(['is-riding', 'is-under']))
      expect(pic!.type).toBe('span')
      expect(cls(pic!)).toEqual(expect.arrayContaining(['walklook--picture', 'is-riding']))
    } finally { await m.unmount() }
  })

  it('TERRAIN opening or closing keeps the same button on the page (a drag on it goes on)', async () => {
    const m = await mount(createElement(WalkLookSphere))
    try {
      const before = balls(m)[0]
      useTerrain.setState({ active: true })
      await settled()
      expect(balls(m)[0]).toBe(before)
      useTerrain.setState({ active: false })
      await settled()
      expect(balls(m)[0]).toBe(before)
    } finally { await m.unmount() }
  })

  it("the picture sits at the hand's layer and takes no touch; the button's own ball is hidden there", () => {
    expect(rule('.orbsquare.walklook.walklook--picture')).toMatch(/z-index: 0;/)
    expect(rule('.orbsquare.walklook.walklook--picture')).toMatch(/pointer-events: none;/)
    expect(rule('.orbsquare.walklook.is-under > .benchorb--inside')).toMatch(/visibility: hidden;/)
    // Every hand layer is at z-index 0, so later in the page it paints over the picture; the button stays at 100.
    expect(rule('.terrain-compiler')).toMatch(/z-index: 0;/)
    expect(rule('.terrain-held')).toMatch(/z-index: 0;/)
    expect(rule('.orbsquare.walklook')).toMatch(/z-index: 100;/)
  })

  it('on a short screen in TERRAIN the ball stands a gap over the thumb column, so no tool is under its button', () => {
    // The column: 44 + 44 + 54 with two 4px gaps, from --tools-bottom (the rows written where the column is laid out).
    expect(CSS).toContain('grid-template-rows: 44px 44px 54px;\n  column-gap: 4px;\n  row-gap: 4px;')
    const at = CSS.indexOf('@media (max-height: 520px) {\n  .app:has(.terrainview) .orbsquare.walklook {')
    expect(at).toBeGreaterThan(0)
    const body = CSS.slice(at, CSS.indexOf('}', at))
    expect(body).toContain('calc(var(--tools-bottom) + 150px + var(--routeov-gap))')
    // Never past the top of the screen.
    expect(body).toContain('min(calc(100% - 88px - 8px),')
    // After the short-screen place it lifts.
    expect(at).toBeGreaterThan(CSS.indexOf('@media (max-height: 520px) {\n  .orbsquare.walklook {\n    right:'))
  })
})
