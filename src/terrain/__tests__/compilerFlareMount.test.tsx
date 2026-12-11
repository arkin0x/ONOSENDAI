/**
 * compilerFlareMount.test.tsx - the held Compiler's halo and flash as boxes on the page (terrain/compilerFlare.ts), on
 * the real path: HeldCompiler makes the two boxes where the page knows plus-lighter, round its own canvas (the halo's
 * under it, the flash's over it), and takes them away when the Compiler is put away; the hammer in the canvas (Held)
 * leaves its own halo out only when the boxes are there, moves the box to the head every frame, reads where the canvas
 * is only when it must, and puts both out when its WebGL context is lost or it goes. The boxes never take a tap.
 */

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement, createRef, useState, type RefObject } from 'react'
import type { Mesh, Object3D } from 'three'

vi.mock('@react-three/fiber', async (orig) => ({ ...(await orig<typeof import('@react-three/fiber')>()), Canvas: () => null }))
vi.mock('../../scene/ShardMesh', () => ({ ShardMesh: () => null }))
vi.mock('../../scene/shardLight', () => ({ ShardLights: () => null }))
vi.mock('../../lib/blueprint/compilerModel', () => ({ compilerModel: async () => ({ shards: [] }) }))
vi.mock('../../lib/blueprint/smashSound', () => ({ preloadSmashSounds: () => {} }))
vi.mock('../compilerFlare', async (orig) => ({ ...(await orig<typeof import('../compilerFlare')>()), paintFlare: vi.fn() }))

import { mount, settled, type Host } from '../../test/elementRoot'
import { r3fRoot } from '../../test/r3fRoot'
import { HeldCompiler, Held } from '../HeldCompiler'
import { paintFlare } from '../compilerFlare'
import { useSmashHold } from '../smashHold'

const CSS_TEXT = readFileSync(resolve(__dirname, '../../styles.css'), 'utf8')
const classes = (h: Host): string[] => String(h.props.className ?? '').split(' ')
const has = (h: Host, name: string): boolean => classes(h).includes(name)

function plusLighter(known: boolean): void {
  vi.stubGlobal('CSS', { supports: (p: string, v: string) => known && p === 'mix-blend-mode' && v === 'plus-lighter' })
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.mocked(paintFlare).mockClear()
  useSmashHold.setState({ since: null, ms: 0, swingAt: null })
})

describe('HeldCompiler makes the boxes', () => {
  let show: (v: boolean) => void = () => {}
  function Equipped(): JSX.Element | null {
    const [shown, set] = useState(true)
    show = set
    return createElement(HeldCompiler, { shown })
  }

  it('where the page knows plus-lighter: the halo\'s box before the hammer\'s canvas, the flash\'s after, both painted; gone when put away', async () => {
    plusLighter(true)
    const m = await mount(createElement(Equipped))
    const top = (): Host[] => m.all().filter((h) => has(h, 'terrain-compiler-flare') || has(h, 'terrain-compiler'))
    const order = top().map((h) => (has(h, 'terrain-compiler-flare--halo') ? 'halo' : has(h, 'terrain-compiler-flare--flash') ? 'flash' : 'hammer'))
    expect(order).toEqual(['halo', 'hammer', 'flash'])
    for (const h of top().filter((x) => has(x, 'terrain-compiler-flare'))) {
      expect(h.type).toBe('canvas')
      expect(h.props['aria-hidden']).toBeTruthy()
    }
    expect(vi.mocked(paintFlare)).toHaveBeenCalledTimes(2)
    // Put away (another slot chosen): the boxes go at once, the hammer's canvas stays a while, hidden.
    show(false)
    await settled()
    expect(m.all().some((h) => has(h, 'terrain-compiler-flare'))).toBe(false)
    expect(m.all().find((h) => has(h, 'terrain-compiler'))!.props.style).toEqual({ visibility: 'hidden' })
    show(true)
    await settled()
    expect(m.all().filter((h) => has(h, 'terrain-compiler-flare'))).toHaveLength(2)
    await m.unmount()
    expect(m.all()).toHaveLength(0)
  })

  it('where it does not, makes none: the halo and the flash stay in the hammer\'s canvas', async () => {
    plusLighter(false)
    const m = await mount(createElement(HeldCompiler, { shown: true }))
    expect(m.all().some((h) => has(h, 'terrain-compiler'))).toBe(true)
    expect(m.all().some((h) => has(h, 'terrain-compiler-flare'))).toBe(false)
    expect(vi.mocked(paintFlare)).not.toHaveBeenCalled()
    await m.unmount()
  })

  it('each box is fixed, hidden until lit, added light, and never takes a tap', () => {
    const at = CSS_TEXT.indexOf('\n.terrain-compiler-flare {')
    expect(at).toBeGreaterThan(-1)
    const rule = CSS_TEXT.slice(at, CSS_TEXT.indexOf('}', at))
    expect(rule).toMatch(/pointer-events:\s*none/)
    expect(rule).toMatch(/mix-blend-mode:\s*plus-lighter/)
    expect(rule).toMatch(/visibility:\s*hidden/)
    expect(rule).toMatch(/position:\s*fixed/)
  })
})

describe('Held, the hammer in the canvas', () => {
  type Box = { style: Record<string, string> }
  const boxes = (): { halo: RefObject<HTMLCanvasElement>; flash: RefObject<HTMLCanvasElement> } => {
    const halo = createRef<HTMLCanvasElement>() as { current: unknown }, flash = createRef<HTMLCanvasElement>() as { current: unknown }
    halo.current = { style: {} } satisfies Box
    flash.current = { style: {} } satisfies Box
    return { halo, flash } as never
  }
  const byOrder = (root: Object3D, order: number): Mesh => {
    let found: Mesh | null = null
    root.traverse((o) => { if ((o as Mesh).isMesh && o.renderOrder === order) found = o as Mesh })
    return found!
  }

  let listeners: Record<string, Array<() => void>>
  let reads: number
  beforeEach(() => {
    // Held reads window only for the harness's held clock (none here) and its resize; no DOM otherwise.
    vi.stubGlobal('window', { addEventListener: () => {}, removeEventListener: () => {} })
    listeners = {}
    reads = 0
  })

  async function setUp(flares: ReturnType<typeof boxes> | null): Promise<Awaited<ReturnType<typeof r3fRoot>>> {
    const r = await r3fRoot({ width: 800, height: 600 })
    // First without the boxes, to give the stand-in canvas its listeners and its box on the page, then as asked.
    await r.render(createElement(Held, { shard: { shards: [] } as never, calm: false, flares: null }))
    const el = r.state().gl.domElement as unknown as Record<string, unknown>
    el.addEventListener = (type: string, fn: () => void) => { (listeners[type] ??= []).push(fn) }
    el.removeEventListener = (type: string, fn: () => void) => { listeners[type] = (listeners[type] ?? []).filter((f) => f !== fn) }
    el.getBoundingClientRect = () => { reads++; return { left: -16, top: -16, width: 832, height: 632 } }
    await r.render(createElement(Held, { shard: { shards: [] } as never, calm: false, flares }))
    return r
  }
  const charging = (): void => { useSmashHold.setState({ since: performance.now() - 2500, ms: 4000, swingAt: null }) }
  const style = (ref: RefObject<HTMLCanvasElement>): Record<string, string> => (ref.current as unknown as Box).style

  it('leaves its own halo out only when the boxes are there, and puts the halo\'s box on the head', async () => {
    charging()
    const without = await setUp(null)
    await without.frame()
    expect(byOrder(without.state().scene, 3).visible).toBe(true)
    await without.unmount()

    const flares = boxes()
    charging()
    const r = await setUp(flares)
    await r.frame()
    expect(byOrder(r.state().scene, 3).visible).toBe(false)
    expect(byOrder(r.state().scene, 6).visible).toBe(false)
    const s = style(flares.halo)
    expect(s.visibility).toBe('visible')
    const m = /translate\(([-\d.]+)px, ([-\d.]+)px\) scale\(([\d.]+)\)/.exec(s.transform)
    expect(m).not.toBeNull()
    // Its middle is on the canvas's box, and it is a sensible size: not off the page, not a speck.
    const r0 = (Number(m![3]) * 512) / 2
    const cx = Number(m![1]) + r0, cy = Number(m![2]) + r0
    expect(cx).toBeGreaterThan(-16); expect(cx).toBeLessThan(816)
    expect(cy).toBeGreaterThan(-16); expect(cy).toBeLessThan(616)
    expect(r0).toBeGreaterThan(20)
    expect(style(flares.flash).visibility ?? 'hidden').toBe('hidden')
    await r.unmount()
  })

  it('reads where the canvas is once through a held charge, not every frame (the hold pauses the breathing)', async () => {
    const flares = boxes()
    charging()
    const r = await setUp(flares)
    for (let i = 0; i < 6; i++) await r.frame()
    expect(style(flares.halo).visibility).toBe('visible')
    expect(reads).toBe(1)
    await r.unmount()
  })

  it('puts both out when its WebGL context is lost, keeps them out until it is back, and when it goes', async () => {
    const flares = boxes()
    charging()
    const r = await setUp(flares)
    await r.frame()
    expect(style(flares.halo).visibility).toBe('visible')
    for (const fn of listeners.webglcontextlost ?? []) fn()
    expect(listeners.webglcontextlost).toHaveLength(1)
    expect(style(flares.halo).visibility).toBe('hidden')
    await r.frame()
    expect(style(flares.halo).visibility).toBe('hidden')
    for (const fn of listeners.webglcontextrestored ?? []) fn()
    await r.frame()
    expect(style(flares.halo).visibility).toBe('visible')
    await r.unmount()
    expect(style(flares.halo).visibility).toBe('hidden')
    expect(style(flares.flash).visibility).toBe('hidden')
    expect(listeners.webglcontextlost).toHaveLength(0)
  })
})
