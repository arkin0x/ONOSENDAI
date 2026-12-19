/**
 * ladderHud.test.tsx - the milestone ladder on screen: the NEXT chip shows the goal's name and nothing else, stands
 * aside in the tutorial, the /demo tour and BUILD, and is gone once every rung is earned; BADGES lists every rung,
 * earned ones with their day, the goal marked NEXT with its one line, later ones locked, a reward's blueprint by name,
 * and its dot while something is new.
 */

import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount, textOf, type Host, type Mounted } from '../../test/elementRoot'
import { NextChip, nameWidth } from '../NextChip'
import { BadgesPanel, rewardName } from '../BadgesPanel'
import { useLadder } from '../../store/useLadder'
import { useCyberspace } from '../../store/useCyberspace'
import { useTutorial } from '../../store/useTutorial'
import { useDemo } from '../../store/useDemo'
import { useBuilder } from '../../store/useBuilder'
import { LADDER_RUNGS } from '../../lib/ladder/rungs'
import { NO_PROGRESS } from '../../lib/ladder/ladder'

const PK = 'ab'.repeat(32)
const at = (earned: Record<string, number>, seen = 0): void => {
  useCyberspace.setState({ identity: { ...useCyberspace.getState().identity, pubkey: PK } })
  useLadder.setState({ owner: PK, progress: { ...NO_PROGRESS, earned, seen }, decode: null })
}
const withClass = (m: Mounted, name: string): Host[] => m.all().filter((h) => String(h.props.className ?? '').split(/\s+/).includes(name))
const words = (m: Mounted): string => m.all().filter((h) => h.type !== '#text').slice(0, 1).map(textOf).join(' ')
let open: Mounted | null = null
const show = async (el: JSX.Element): Promise<Mounted> => { open = await mount(el); return open }

afterEach(async () => {
  await open?.unmount()
  open = null
  useTutorial.setState({ active: false })
  useDemo.setState({ active: false })
  useBuilder.setState({ active: false })
  useLadder.setState({ owner: '', progress: NO_PROGRESS, decode: null })
})

describe('the NEXT chip', () => {
  it('shows the goal\'s name only: no sentence, no count', async () => {
    at({ 'first-survey': 1, 'first-dig': 2 })
    const m = await show(<NextChip />)
    const [name] = withClass(m, 'nextchip__name')
    expect(textOf(name)).toBe('QUARRY CHARGE')
    expect(m.says('Compile the Quarry Charge')).toBe(false)
    expect(words(m)).not.toMatch(/\d+ \/ \d+/)
  })
  it('reserves the longest name\'s width, so nothing moves when the name changes', async () => {
    at({})
    expect(nameWidth()).toBe(Math.max(...LADDER_RUNGS.map((r) => r.title.length)))
    const m = await show(<NextChip />)
    const [chip] = withClass(m, 'nextchip')
    expect((chip.props.style as Record<string, unknown>)['--next-ch']).toBe(nameWidth())
  })
  it('stands aside in the tutorial, the /demo tour and BUILD', async () => {
    at({})
    const m = await show(<NextChip />)
    expect(withClass(m, 'nextchip')).toHaveLength(1)
    for (const [on, off] of [
      [() => useTutorial.setState({ active: true }), () => useTutorial.setState({ active: false })],
      [() => useDemo.setState({ active: true }), () => useDemo.setState({ active: false })],
      [() => useBuilder.setState({ active: true }), () => useBuilder.setState({ active: false })],
    ] as const) {
      on()
      await new Promise((r) => setTimeout(r, 5))
      expect(withClass(m, 'nextchip')).toHaveLength(0)
      off()
      await new Promise((r) => setTimeout(r, 5))
      expect(withClass(m, 'nextchip')).toHaveLength(1)
    }
  })
  it('a rung earned on screen: the name decodes into the next rung\'s, same length all the way, then rests', async () => {
    at({ 'first-survey': 1 })
    useLadder.setState({ decode: { from: 'first-survey', to: 'first-dig', at: performance.now() } })
    const m = await show(<NextChip />)
    const name = (): string => textOf(withClass(m, 'nextchip__name')[0])
    expect(withClass(m, 'is-decoding')).toHaveLength(1)
    expect(name()).toHaveLength('FIRST DIG'.length)
    expect(name()).not.toBe('FIRST DIG')
    await vi.waitFor(() => expect(useLadder.getState().decode).toBeNull(), { timeout: 3000 })
    await new Promise((r) => setTimeout(r, 5))
    expect(name()).toBe('FIRST DIG')
    expect(withClass(m, 'is-decoding')).toHaveLength(0)
  })
  it('is gone once every rung is earned, and before the ladder knows whose it is', async () => {
    at(Object.fromEntries(LADDER_RUNGS.map((r) => [r.id, 1])))
    const m = await show(<NextChip />)
    expect(withClass(m, 'nextchip')).toHaveLength(0)
    useLadder.setState({ owner: '', progress: NO_PROGRESS })
    await new Promise((r) => setTimeout(r, 5))
    expect(withClass(m, 'nextchip')).toHaveLength(0)
  })
})

describe('the BADGES panel', () => {
  it('every rung, earned ones with their day, the goal marked NEXT with its one line, later ones locked', async () => {
    at({ 'first-survey': 1_797_000_000 }, 1_797_000_000)
    const m = await show(<BadgesPanel />)
    for (const r of LADDER_RUNGS) expect(m.says(r.title)).toBe(true)
    expect(withClass(m, 'badges__row--earned')).toHaveLength(1)
    expect(withClass(m, 'badges__row--goal')).toHaveLength(1)
    expect(withClass(m, 'badges__row--later')).toHaveLength(LADDER_RUNGS.length - 2)
    expect(m.says(new Date(1_797_000_000 * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }))).toBe(true)
    expect(m.says('NEXT')).toBe(true)
    expect(m.says('Mine a block.')).toBe(true)
    // Only the goal's line is drawn.
    expect(m.says('Place a gravity well.')).toBe(false)
    expect(m.says(`1 / ${LADDER_RUNGS.length}`)).toBe(true)
  })
  it('a reward\'s blueprint by name; no dot once seen, a dot while something is new', async () => {
    at({ 'first-survey': 10 }, 10)
    const m = await show(<BadgesPanel />)
    expect(m.says('BLUEPRINT: QUARRY CHARGE')).toBe(true)
    expect(m.says('BLUEPRINT: MISSILES')).toBe(true)
    expect(withClass(m, 'badges__dot')).toHaveLength(0)
    at({ 'first-survey': 10, 'first-dig': 11 }, 10)
    await new Promise((r) => setTimeout(r, 5))
    expect(withClass(m, 'badges__dot')).toHaveLength(1)
  })
  it('rewardName: the game blueprint\'s title, or nothing', () => {
    expect(rewardName(LADDER_RUNGS.find((r) => r.id === 'first-dig')!)).toBe('Quarry Charge')
    expect(rewardName(LADDER_RUNGS.find((r) => r.id === 'glowcore')!)).toBeNull()
  })
})
