/**
 * bySizeChip.test.tsx - BY SIZE on the move handles (owner, 2026-11-23: "move
 * the selection by units of the selection itself"): the handles' middle is a
 * chip that switches the store's stepBySize, lit while on, printing the step
 * a move takes on X, Y and Z in grid units either way, with X printed on it;
 * the eye keeps its own middle; the chip's box never changes; it floats up
 * and left of the point, never on it (owner, 2026-11-29), and goes to another
 * corner near the view's edges or a knob.
 */

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { type Host } from '../../test/elementRoot'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
}

const { mount, textOf } = await import('../../test/elementRoot')
const { MoveHandles, BYSIZE_GAP, BYSIZE_H, BYSIZE_W, bySizeBox, handleAt, stepLine } = await import('../shell/MoveHandles')
const { useWorkshop } = await import('../../store/useWorkshop')
const { newShard, TICKS_PER_UNIT } = await import('sno-core/shards')

const CSS = readFileSync(join(__dirname, '..', '..', 'styles.css'), 'utf8')
const cls = (h: Host): string => String(h.props.className ?? '')
const chip = (all: Host[]): Host | undefined => all.find((h) => cls(h).split(/\s+/).includes('ws__bysize'))
const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 5))

/** The eight corners of a block `n` units on a side. */
function block(n: number) {
  const s = newShard('Gibson block')
  const vertices: Array<{ p: [number, number, number]; c: [number, number, number] }> = []
  for (const x of [0, n]) for (const y of [0, n]) for (const z of [0, n]) vertices.push({ p: [x, y, z], c: [1, 1, 1] })
  return { ...s, extent: 40, vertices }
}

beforeEach(() => {
  const s = block(16)
  useWorkshop.setState({ open: true, shards: [s], currentId: s.id, tool: 'select', selection: [0, 1, 2, 3, 4, 5, 6, 7], partSel: [], selectedFaces: [], facePick: [], past: [], future: [], eyeEdit: false, division: 1, stepBySize: false })
})
afterEach(() => {
  useWorkshop.setState({ open: false, stepBySize: false })
  vi.unstubAllGlobals()
})

describe('BY SIZE on the move handles', () => {
  it('is the handles\' middle, off, printing the grid step; a tap lights it and prints the held size', async () => {
    const m = await mount(<MoveHandles />)
    const c = (): Host => chip(m.all()) as Host
    expect(c()).toBeDefined()
    expect(cls(c())).toContain('ws__handle-hub')
    expect(c().props['aria-pressed']).toBe(false)
    expect(textOf(c())).toContain('BY SIZE')
    expect(m.all().filter((h) => h.type === 'kbd').map((h) => textOf(h))).toEqual(['X'])
    expect(textOf(m.all().find((h) => cls(h) === 'ws__bysize-step') as Host)).toBe('1 × 1 × 1')
    ;(c().props.onClick as () => void)()
    await tick()
    expect(useWorkshop.getState().stepBySize).toBe(true)
    expect(c().props['aria-pressed']).toBe(true)
    expect(cls(c())).toContain('is-on')
    expect(textOf(m.all().find((h) => cls(h) === 'ws__bysize-step') as Host)).toBe('16 × 16 × 16')
    ;(c().props.onClick as () => void)()
    await tick()
    expect(useWorkshop.getState().stepBySize).toBe(false)
    await m.unmount()
  })

  it('follows X from the keyboard (the store), and a flat selection steps by the grid across its plane', async () => {
    useWorkshop.setState({ selection: [0, 2, 4, 6] })
    const m = await mount(<MoveHandles />)
    useWorkshop.getState().setStepBySize(true)
    await tick()
    expect(chip(m.all())?.props['aria-pressed']).toBe(true)
    expect(textOf(m.all().find((h) => cls(h) === 'ws__bysize-step') as Host)).toBe('16 × 16 × 1')
    await m.unmount()
  })

  it('gives way to the eye in SET EYE', async () => {
    useWorkshop.setState({ eyeEdit: true, selection: [] })
    const m = await mount(<MoveHandles />)
    expect(chip(m.all())).toBeUndefined()
    expect(m.all().some((h) => cls(h).includes('ws__handle-hub--eye'))).toBe(true)
    await m.unmount()
  })

  it('prints the step from the store: grid units, fractions as the level prints them', () => {
    expect(stepLine((a) => [16, 16, 16][a] * TICKS_PER_UNIT)).toBe('16 × 16 × 16')
    expect(stepLine(() => TICKS_PER_UNIT / 2)).toBe('1/2 × 1/2 × 1/2')
  })

  it('keeps one box on and off, a 44px target placed by its top left corner', () => {
    const at = CSS.indexOf('\n.ws__handle-hub.ws__bysize {')
    expect(at).toBeGreaterThan(-1)
    const rule = CSS.slice(at, CSS.indexOf('}', at))
    const px = (k: string): number => Number(new RegExp(`\\n  ${k}: (-?\\d+)(px)?;`).exec(rule)?.[1])
    expect(px('height')).toBe(BYSIZE_H)
    expect(px('width')).toBe(BYSIZE_W)
    expect(px('left')).toBe(0)
    expect(px('top')).toBe(0)
    // The lit rule changes colors only.
    const lit = CSS.slice(CSS.indexOf('.ws__handle-hub.ws__bysize.is-on {'), CSS.indexOf('}', CSS.indexOf('.ws__handle-hub.ws__bysize.is-on {')))
    expect(lit).not.toMatch(/width|height|padding|left|top/)
  })

  it('floats up and left of the point, its bottom right corner the gap away (owner, 2026-11-29)', () => {
    const VIEW = { left: 0, top: 0, right: 1400, bottom: 900 }
    // The shot's view: +X down left, +Y up, +Z end on, the point mid screen.
    const f = { center: [700, 450] as [number, number], perUnit: [[-60, 40], [0, -90], [0, 0]] as [[number, number], [number, number], [number, number]] }
    const [x, y] = bySizeBox(f, VIEW)
    expect([x + BYSIZE_W, y + BYSIZE_H]).toEqual([700 - BYSIZE_GAP, 450 - BYSIZE_GAP])
  })

  /** Whether the chip at `box` hides the point (and a dot as large as any drawn, 8px round), or meets a knob or its line. */
  function clash(box: [number, number], f: Parameters<typeof bySizeBox>[0]): boolean {
    const [x, y] = box
    const near = (p: [number, number], r: number): boolean => Math.hypot(p[0] - Math.max(x, Math.min(x + BYSIZE_W, p[0])), p[1] - Math.max(y, Math.min(y + BYSIZE_H, p[1]))) <= r
    if (near(f.center, 8)) return true
    for (const axis of [0, 1, 2] as const) {
      const k = handleAt(f, axis)
      if (!k) continue
      if (near(k, 22)) return true
      for (let t = 0; t <= 1; t += 1 / 64) if (near([f.center[0] + (k[0] - f.center[0]) * t, f.center[1] + (k[1] - f.center[1]) * t], 0)) return true
    }
    return false
  }

  it('never hides the point, a knob or a handle line, however the axes turn', () => {
    const VIEW = { left: 0, top: 0, right: 1400, bottom: 900 }
    for (let a = 0; a < 360; a += 7) for (let b = 0; b < 360; b += 11) {
      const r = (d: number): [number, number] => [Math.cos((d * Math.PI) / 180) * 80, Math.sin((d * Math.PI) / 180) * 80]
      const f = { center: [700, 450] as [number, number], perUnit: [r(a), [0, -90], r(b)] as [[number, number], [number, number], [number, number]] }
      expect(clash(bySizeBox(f, VIEW), f)).toBe(false)
    }
  })

  it('goes to another corner at the view\'s edges, and stays inside what the sheets leave', () => {
    const VIEW = { left: 0, top: 60, right: 1000, bottom: 700 }
    const perUnit = [[-60, 40], [0, -90], [0, 0]] as [[number, number], [number, number], [number, number]]
    const inside = ([x, y]: [number, number]): boolean => x >= VIEW.left && y >= VIEW.top && x + BYSIZE_W <= VIEW.right && y + BYSIZE_H <= VIEW.bottom
    // Near the top left: below it, still clear.
    const tl = { center: [40, 90] as [number, number], perUnit }
    const a = bySizeBox(tl, VIEW)
    expect(inside(a)).toBe(true)
    expect(clash(a, tl)).toBe(false)
    expect(a[1]).toBeGreaterThan(90)
    // Near the right edge: to the left.
    const r = { center: [990, 400] as [number, number], perUnit }
    const b = bySizeBox(r, VIEW)
    expect(inside(b)).toBe(true)
    expect(b[0] + BYSIZE_W).toBeLessThanOrEqual(990)
    // Off every corner (a point at the very edge): still inside the view.
    const c = bySizeBox({ center: [2, 62] as [number, number], perUnit }, VIEW)
    expect(inside(c)).toBe(true)
  })

  it('has no em dash in its source or its CSS', () => {
    const src = readFileSync(join(__dirname, '..', 'shell', 'MoveHandles.tsx'), 'utf8')
    expect(src).not.toContain('\u2014')
    expect(CSS.slice(CSS.indexOf('/* BY SIZE (shell/MoveHandles.tsx'))).not.toContain('\u2014')
  })
})
