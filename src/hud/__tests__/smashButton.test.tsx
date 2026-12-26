/**
 * smashButton.test.tsx - TERRAIN's SMASH button (owner, 2026-11-27): a
 * hammer icon always (owner, 2026-12-26: no more bare-hand smash), and its
 * hold bar runs for the tool in hand: the Compiler's COMPILER_HOLD_MS, the
 * Hammer's BARE_HOLD_MS (lib/blueprint/smash.ts, the owner's tuning block).
 */

import { afterEach, describe, expect, it, vi } from 'vitest'

// The held Compiler is a WebGL canvas of its own; this test is about the button.
vi.mock('../../terrain/HeldCompiler', () => ({ HeldCompiler: () => null, HeldHammer: () => null }))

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
import { TerrainView } from '../../terrain/TerrainView'
import { useTerrain } from '../../store/useTerrain'
import { useCyberspace } from '../../store/useCyberspace'
import { HAMMER_ID, emptyInventory, withCompiler, withHammer } from '../../lib/terrain/terrainDb'
import { BARE_HOLD_MS, BARE_REACH, COMPILER_HOLD_MS, COMPILER_REACH } from '../../lib/blueprint/smash'

const smash = (m: Mounted): Host | undefined => m.all().find((h) => String(h.props.className ?? '').includes('terrain-act--smash'))
const icon = (m: Mounted): string | undefined => {
  const b = smash(m)
  if (!b) return undefined
  return m.all().map((h) => h.props['data-icon'] as string | undefined).find((v) => v === 'fist' || v === 'hammer')
}

afterEach(() => {
  useTerrain.setState({ active: false, inventory: emptyInventory() })
  useCyberspace.setState({ walking: false })
})

describe('the owner\'s tuning', () => {
  it('a bare hand holds 7 seconds and reaches 3 cells; the Compiler holds 4 and reaches 16', () => {
    expect(BARE_HOLD_MS).toBe(7000)
    expect(COMPILER_HOLD_MS).toBe(4000)
    expect(BARE_REACH).toBe(3)
    expect(COMPILER_REACH).toBe(16)
  })
})

describe('SMASH shows the tool you smash with', () => {
  it('the Hammer\'s hold with the Hammer chosen, and the same icon and title for each tool', async () => {
    useCyberspace.setState({ walking: true })
    const inv = withHammer(emptyInventory())
    expect(inv.hotbar[0]).toBe(HAMMER_ID)
    useTerrain.setState({ active: true, loading: false, sheet: false, inventory: { ...inv, slot: 0 } })
    const m = await mount(createElement(TerrainView))
    try {
      expect(icon(m)).toBe('hammer')
      expect((smash(m)!.props.style as Record<string, string>)['--hold-ms']).toBe(`${BARE_HOLD_MS}ms`)
      expect(smash(m)!.props.title).toBe('Smash with the Hammer (hold F)')
      expect(String(smash(m)!.props.className)).not.toContain('is-away')
      // An empty slot chosen: SMASH is not shown, its place kept (owner, 2026-12-26), and out of reach of keys and readers.
      useTerrain.setState({ inventory: { ...useTerrain.getState().inventory, slot: 3 } })
      await settled()
      expect(String(smash(m)!.props.className)).toContain('is-away')
      expect(smash(m)!.props['aria-hidden']).toBe(true)
      expect(smash(m)!.props.tabIndex).toBe(-1)
    } finally {
      await m.unmount()
    }
  })

  it('the Compiler\'s hold with the Compiler chosen, and no fist anywhere', async () => {
    useCyberspace.setState({ walking: true })
    const inv = withCompiler(emptyInventory(), 'granted')
    useTerrain.setState({ active: true, loading: false, sheet: false, inventory: { ...inv, slot: 0 } })
    const m = await mount(createElement(TerrainView))
    try {
      expect(icon(m)).toBe('hammer')
      expect((smash(m)!.props.style as Record<string, string>)['--hold-ms']).toBe(`${COMPILER_HOLD_MS}ms`)
      useTerrain.setState({ inventory: { ...useTerrain.getState().inventory, slot: 3 } })
      await settled()
      expect(icon(m)).toBe('hammer')
      useTerrain.setState({ inventory: { ...useTerrain.getState().inventory, slot: 0 } })
      await settled()
      expect(icon(m)).toBe('hammer')
    } finally {
      await m.unmount()
    }
  })
})
