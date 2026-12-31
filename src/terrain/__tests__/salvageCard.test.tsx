/**
 * salvageCard.test.tsx: the card that fits a Salvage to a tool, and the bag tile's picture (terrain/SalvageCard.tsx).
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement, type ReactNode } from 'react'

vi.hoisted(() => {
  const m = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage ??= {
    get length() { return m.size }, clear: () => m.clear(), getItem: (k: string) => m.get(k) ?? null,
    key: (i: number) => [...m.keys()][i] ?? null, removeItem: (k: string) => { m.delete(k) }, setItem: (k: string, v: string) => { m.set(k, String(v)) },
  }
})
vi.mock('../../hud/modalStack', () => ({ useModalStack: () => {}, Stacked: ({ children }: { children: ReactNode }) => children, leaveModals: () => {} }))

import { mount, settled, textOf, type Host, type Mounted } from '../../test/elementRoot'
import { SalvageCard, openSalvageCard, salvageFace, useSalvageCard } from '../SalvageCard'
import { useTerrain } from '../../store/useTerrain'
import { emptyInventory } from '../../lib/terrain/terrainDb'
import { fitName, madeName } from '../../lib/salvage/salvage'

const fits = (root: Mounted): Host[] => root.all().filter((h) => h.type === 'button' && String(h.props.className).includes('salvage-row__fit'))
const words = (root: Mounted): string => root.all().map(textOf).join(' ')

beforeEach(() => {
  useSalvageCard.setState({ open: false })
  useTerrain.setState({ active: true, inventory: { ...emptyInventory(), compiler: 'made', pod: 'made' } })
})

describe('the bag tile', () => {
  it('is not there until one was made; then shows the highest waiting and how many wait', () => {
    expect(salvageFace(undefined)).toBeNull()
    expect(salvageFace({ [madeName(1, 'a')]: 1 })).toEqual({ tier: 1, count: 1 })
    expect(salvageFace({ [madeName(1, 'a')]: 1, [madeName(2, 'b')]: 1 })).toEqual({ tier: 2, count: 2 })
    expect(salvageFace({ [madeName(1, 'a')]: 1, [fitName(1, 'compiler')]: 2 })).toEqual({ tier: 1, count: 0 })
    expect(salvageFace({ [madeName(2, 'a')]: 1, [fitName(2, 'pod')]: 2 })).toEqual({ tier: 2, count: 0 })
  })
})

describe('the card', () => {
  it('offers each tool the next tier only, and a press puts it on', async () => {
    useTerrain.setState((s) => ({ inventory: { ...s.inventory, salvage: { [madeName(1, 'a')]: 1, [madeName(2, 'b')]: 1 } } }))
    const root = await mount(createElement(SalvageCard))
    openSalvageCard()
    await settled()
    expect(fits(root).map((b) => b.props['aria-label'])).toEqual(['Fit Salvage I to the Compiler', 'Fit Salvage II to the Swarm Pod'])
    ;(fits(root)[0].props.onClick as () => void)()
    await settled()
    // The Compiler can take the II now as well: one of them, his choice.
    expect(fits(root).map((b) => b.props['aria-label'])).toEqual(['Fit Salvage II to the Compiler', 'Fit Salvage II to the Swarm Pod'])
    ;(fits(root)[0].props.onClick as () => void)()
    await settled()
    expect(fits(root)).toEqual([])
    expect(words(root)).toMatch(/Salvage II: 50% of a smash/)
    expect(words(root)).toMatch(/Salvage I: 25% of missiles/)
    await root.unmount()
  })

  it('counts the blocks picked up toward Salvage II, in the owner\'s words', async () => {
    useTerrain.setState((s) => ({ inventory: { ...s.inventory, salvage: { [madeName(1, 'a')]: 1 } } }))
    const root = await mount(createElement(SalvageCard))
    openSalvageCard()
    await settled()
    const line = root.all().find((h) => String(h.props.className) === 'salvage-next')!
    expect(line.props['aria-label']).toMatch(/^Next recipe: Blocks picked up [\d,]+ of 10,000$/)
    expect(textOf(line)).toMatch(/Blocks picked up/)
    expect(words(root)).not.toMatch(/salvaged/)
    await root.unmount()
  })

  it('a tool not made yet takes none, and names no later tier', async () => {
    useTerrain.setState({ inventory: { ...emptyInventory(), compiler: 'made', salvage: { [madeName(1, 'a')]: 1, [madeName(2, 'b')]: 1 } } })
    const root = await mount(createElement(SalvageCard))
    openSalvageCard()
    await settled()
    expect(fits(root).map((b) => b.props['aria-label'])).toEqual(['Fit Salvage I to the Compiler'])
    expect(words(root)).toMatch(/Not made yet/)
    expect(words(root)).not.toMatch(/Salvage III/)
    await root.unmount()
  })
})
