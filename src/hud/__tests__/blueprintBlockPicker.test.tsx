/**
 * blueprintBlockPicker.test.tsx: the BLUEPRINT tool's blocks to compose with (hud/blueprint/BlueprintTool.tsx), the
 * blocks the ground gives and the materials apart (owner, 2026-12-25), each kind in exactly one group, in DECK order.
 */

import 'fake-indexeddb/auto'
import { expect, it, vi } from 'vitest'
import { createElement } from 'react'

vi.hoisted(() => {
  const page = globalThis as { window?: unknown; addEventListener?: unknown; removeEventListener?: unknown }
  page.window ??= globalThis
  page.addEventListener ??= () => {}
  page.removeEventListener ??= () => {}
  const m = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    get length() { return m.size }, key: (i: number) => [...m.keys()][i] ?? null, getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => { m.set(k, String(v)) }, removeItem: (k: string) => { m.delete(k) }, clear: () => { m.clear() },
  }
})
vi.mock('../../lib/relay', async (orig) => ({ ...(await orig<object>()), ...(await import('../../test/offlineRelay')).offlineRelay }))
vi.mock('../../hooks/useProfile', () => ({ useProfile: () => null }))
vi.mock('../../scene/CardSpin', () => ({ CardSpin: () => null }))
vi.mock('../blueprint/BlueprintModel', () => ({ BlueprintModel: () => null }))

import { useBlueprintTool } from '../../store/useBlueprintTool'
import { BlueprintTool } from '../blueprint/BlueprintTool'
import { mount, type Host } from '../../test/elementRoot'
import { KINDS, isMade } from '../../lib/terrain/blocks'

it('the blocks, ERASE first, then the materials in a group of their own', async () => {
  useBlueprintTool.setState({ open: true, view: 'make', step: 0, composing: true, error: null })
  const m = await mount(createElement(BlueprintTool))
  const palette = m.all().find((h) => String(h.props.className ?? '').split(' ').includes('bpt-palette'))!
  expect(palette).toBeDefined()
  const groups = palette.children.filter((k): k is Host => typeof k !== 'string')
  expect(groups.map((g) => [g.props.role, g.props['aria-label']])).toEqual([['group', 'Blocks'], ['group', 'Materials']])
  const names = (g: Host): string[] => g.children.filter((k): k is Host => typeof k !== 'string' && k.type === 'button').map((b) => String(b.props['aria-label']))
  const ground = KINDS.filter((k) => !isMade(k.id)), made = KINDS.filter((k) => isMade(k.id))
  expect(made.map((k) => k.name)).toEqual(['Hullplate', 'Chromeblade', 'Darkglass', 'Strut', 'Coil', 'Thruster', 'Lens'])
  expect(names(groups[0])).toEqual(['Erase', ...ground.map((k) => k.name)])
  expect(names(groups[1])).toEqual(made.map((k) => k.name))
  // A material is still picked as any block is.
  const lens = groups[1].children.find((k): k is Host => typeof k !== 'string' && k.props['aria-label'] === 'Lens')!
  ;(lens.props.onClick as () => void)()
  expect(useBlueprintTool.getState().brush).toBe(70)
  useBlueprintTool.setState({ open: false, composing: false })
  await m.unmount?.()
})
