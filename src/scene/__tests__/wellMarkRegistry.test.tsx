/**
 * wellMarkRegistry.test.tsx - where each wild well is on screen for the HUD's marks over watched wells
 * (scene/wellMarkRegistry.ts): a well's first core only, a nearer copy as its well; each look holds a mark of its own while
 * it is mounted, so a look replaced in one commit, or a well and its nearer copy both drawn, never takes the other's mark
 * away; no mark behind you or out of sight. And the scene's wild well look writes it so, every frame.
 */

import { afterEach, describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { createElement, useState, type ReactElement } from 'react'
import { mount } from '../../test/elementRoot'
import { hideWellMark, placeWellMark, readWellMark, useWellMark, wellMarkIdOf, type WellMark } from '../wellMarkRegistry'

const got: WellMark[] = []
function Look({ id }: { id: string | null }): null {
  const m = useWellMark(id)
  if (m) got.push(m)
  return null
}
afterEach(() => { got.length = 0 })

describe('the id a well writes its mark under', () => {
  it('its first core only; a pair\'s second never', () => {
    expect(wellMarkIdOf('12:1,2,3:0', 0)).toBe('12:1,2,3:0')
    expect(wellMarkIdOf('12:1,2,3:0', 1)).toBeNull()
  })
  it('a nearer copy writes as its well', () => {
    expect(wellMarkIdOf('near:12:1,2,3:0@5,6,7', 0)).toBe('12:1,2,3:0')
  })
})

describe('a look holds its own mark while mounted', () => {
  it('readable while the look is drawn, gone when it is not', async () => {
    const m = await mount(createElement(Look, { id: 'W1' }))
    expect(readWellMark('W1')).toBe(got[got.length - 1])
    await m.unmount()
    expect(readWellMark('W1')).toBeUndefined()
  })

  it('no id, no mark', async () => {
    const m = await mount(createElement(Look, { id: null }))
    expect(got.length).toBe(0)
    await m.unmount()
  })

  it('a look replaced by another for the same well in one commit: the new look\'s mark is the one read', async () => {
    let swap: (k: string) => void = () => {}
    function Host(): ReactElement {
      const [k, setK] = useState('A')
      swap = setK
      return createElement(Look, { key: k, id: 'W2' })
    }
    const m = await mount(createElement(Host))
    const first = got[got.length - 1]
    expect(readWellMark('W2')).toBe(first)
    swap('B')
    await new Promise((r) => setTimeout(r, 20))
    const second = got[got.length - 1]
    expect(second).not.toBe(first)
    expect(readWellMark('W2')).toBe(second)
    await m.unmount()
    expect(readWellMark('W2')).toBeUndefined()
  })

  it('a well and its nearer copy both drawn: either going leaves the other\'s mark', async () => {
    let drop: (which: 'well' | 'copy') => void = () => {}
    function Both(): ReactElement {
      const [shown, setShown] = useState({ well: true, copy: true })
      drop = (which) => setShown((s) => ({ ...s, [which]: false }))
      return createElement('group', null,
        shown.well ? createElement(Look, { key: 'well', id: wellMarkIdOf('12:9,9,9:0', 0) }) : null,
        shown.copy ? createElement(Look, { key: 'copy', id: wellMarkIdOf('near:12:9,9,9:0@1,1,1', 0) }) : null)
    }
    const m = await mount(createElement(Both))
    const [wellMark, copyMark] = got.slice(-2)
    expect(readWellMark('12:9,9,9:0')).toBe(copyMark)
    drop('copy')
    await new Promise((r) => setTimeout(r, 20))
    expect(readWellMark('12:9,9,9:0')).toBe(wellMark)
    await m.unmount()
    expect(readWellMark('12:9,9,9:0')).toBeUndefined()
  })
})

describe('what a frame writes', () => {
  const fresh = (): WellMark => ({ x: 0, y: 0, r: 0, seen: 0 })
  it('drawn ahead: where its core is and how much it is seen', () => {
    const m = fresh()
    placeWellMark(m, { x: 0.3, y: 0.6, r: 0.04 }, true, 0.8)
    expect(m).toEqual({ x: 0.3, y: 0.6, r: 0.04, seen: 0.8 })
  })
  it('behind you: no mark', () => {
    const m = fresh()
    placeWellMark(m, { x: 0.3, y: 0.6, r: 0.04 }, false, 0.8)
    expect(m.seen).toBe(0)
  })
  it('out of sight: no mark, wherever it was last', () => {
    const m = fresh()
    placeWellMark(m, { x: 0.3, y: 0.6, r: 0.04 }, true, 1)
    hideWellMark(m)
    expect(m.seen).toBe(0)
  })
  it('a look that writes none: nothing to write', () => {
    expect(() => { hideWellMark(null); placeWellMark(null, { x: 0, y: 0, r: 0 }, true, 1) }).not.toThrow()
  })
})

describe('the wild well look writes it every frame', () => {
  const src = readFileSync(new URL('../WildWells.tsx', import.meta.url), 'utf8')
  it('holds a mark for its first core only, under its well\'s id', () => {
    expect(src).toMatch(/const mark = useWellMark\(wellMarkIdOf\(well\.id, member\)\)/)
  })
  it('clears it each frame before anything else can stop the frame, then places it once drawn, ahead or not', () => {
    const hide = src.indexOf('hideWellMark(mark)')
    const gone = src.indexOf('if (!on) return', hide)
    const ahead = src.indexOf('const ahead =', gone)
    const place = src.indexOf('placeWellMark(mark, slot, ahead, seen)', ahead)
    expect(hide).toBeGreaterThan(0)
    expect(src.lastIndexOf('useFrame(', hide)).toBeGreaterThan(0)
    expect(gone).toBeGreaterThan(hide)
    expect(ahead).toBeGreaterThan(gone)
    expect(place).toBeGreaterThan(ahead)
  })
})
