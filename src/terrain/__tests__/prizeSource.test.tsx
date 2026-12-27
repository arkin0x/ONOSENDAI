/**
 * prizeSource.test.tsx - who a waiting prize is from (owner, 2026-12-27, of "From its own recipe": "wtf does that even
 * mean?"): the game's own say nothing, on the tapped card and in the picker; one drawn from a player's blueprint says
 * "From <name>, by <maker>". No network.
 */

import { describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'

vi.mock('../../hud/ItemThumb', async () => {
  const { createElement: h } = await import('react')
  return { ItemThumb: () => h('i') }
})
vi.mock('../../scene/CardSpin', async () => {
  const { createElement: h } = await import('react')
  return { CardSpin: () => h('i') }
})
vi.mock('../../hooks/useProfile', () => ({ useProfile: () => null }))

import { mount, textOf, type Mounted } from '../../test/elementRoot'
import { useBlueprints } from '../../store/useBlueprints'
import { usePrizePick } from '../../store/usePrizePick'
import type { ToyRow } from '../../lib/blueprint/blueprintDb'
import { toolWhat } from '../../lib/blueprint/gameCard'
import { PrizeCard, PrizePicker } from '../PrizePanel'

const toy = (name: string, maker: string): ToyRow => ({ rowKey: `me/${name}`, owner: 'me', prize: { type: 'block', block: 5, count: 8 }, name, maker, lookup: 'f'.repeat(64), at: { x: '0', y: '0', z: '0', plane: 0 }, made: 1 })
const own = toy('Mossweave', 'game'), theirs = toy('Lantern', 'a'.repeat(64))
const line = (m: Mounted, className: string): string[] => m.all().filter((h) => h.props.className === className).map(textOf)

describe('who a prize is from', () => {
  it('the card: no line for the game\'s own, the blueprint and its maker for a player\'s', async () => {
    useBlueprints.setState({ toys: [own, theirs] })
    usePrizePick.getState().select(own.rowKey)
    const a = await mount(createElement(PrizeCard))
    expect(line(a, 'prize-card__what')).toEqual([toolWhat(own.prize)])
    expect(line(a, 'prize-card__by')).toEqual([])
    await a.unmount()
    usePrizePick.getState().select(theirs.rowKey)
    const b = await mount(createElement(PrizeCard))
    expect(line(b, 'prize-card__by')).toEqual([expect.stringMatching(/^From Lantern, by npub1/)])
    await b.unmount()
    usePrizePick.getState().select(null)
  })

  it('the picker: only the player\'s prize has the line', async () => {
    usePrizePick.getState().setPicker(true)
    const m = await mount(createElement(PrizePicker, { here: [own, theirs] }))
    expect(line(m, 'prize-row__by')).toEqual([expect.stringMatching(/^From Lantern, by npub1/)])
    await m.unmount()
    usePrizePick.getState().setPicker(false)
  })
})
