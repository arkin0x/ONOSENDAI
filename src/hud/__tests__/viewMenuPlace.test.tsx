/**
 * viewMenuPlace.test.tsx: the view menu's BUILD past the tour (owner, 2026-12-03: "there should only be 2 modes").
 * Past the tour it is BUILD (owner, 2026-12-05: "I think BUILD was better"), which closes the menu and opens the BAG on
 * MAKE (terrain/openBag.ts openBagOnMake; unified BAG plan, PR 6), never a BUILD mode; the teaching list (the newcomer view, the tour, /demo, TV) keeps BUILD. No network.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
})

const calls = vi.hoisted(() => ({ placing: 0, closed: 0, modes: [] as string[] }))
vi.mock('../../terrain/openBag', async (orig) => ({
  ...(await orig() as object),
  openBagOnMake: () => { calls.placing++ },
}))
vi.mock('../../store/padMode', async (orig) => ({
  ...(await orig() as object),
  hotkeyMode: (to: string) => { calls.modes.push(to); return true },
}))

import { mount, type Host, type Mounted } from '../../test/elementRoot'
import { ViewMenu } from '../ViewMenu'
import { useCyberspace } from '../../store/useCyberspace'
import { useNewcomer } from '../../newcomer/useNewcomer'
import { useTeachingList } from '../../store/modeOrder'

;(globalThis as { window?: unknown }).window ??= globalThis

const buildBtn = (m: Mounted): Host | undefined => m.all().find((h) => typeof h.props.className === 'string' && (h.props.className as string).split(' ').includes('hyper__btn--build'))
const words = (h: Host): string => [h.props.children].flat().filter((c) => typeof c === 'string').join('').trim()
const press = (h: Host): void => { (h.props.onPointerDown as (e: unknown) => void)({ preventDefault() {}, stopPropagation() {}, button: 0, pointerType: 'mouse' }) }

const realViewing = useCyberspace.getState().viewing
afterEach(() => {
  useCyberspace.setState({ viewing: realViewing } as never)
  useNewcomer.setState({ record: { seen: [] } }); useTeachingList.setState({ on: false })
  calls.placing = 0
  calls.closed = 0
  calls.modes = []
})

describe('the view menu in VIEW', () => {
  it('past the tour: BUILD, which closes the menu and opens the bag on MAKE, no BUILD mode', async () => {
    useCyberspace.setState({ viewing: () => true } as never)
    const m = await mount(<ViewMenu onClose={() => { calls.closed++ }} />)
    const b = buildBtn(m)!
    expect(words(b)).toBe('BUILD')
    expect(String(b.props.title)).toMatch(/\(B\)$/)
    press(b)
    expect(calls.closed).toBe(1)
    expect(calls.placing).toBe(1)
    expect(calls.modes).toEqual([])
    await m.unmount()
  })

  it('on the teaching list: BUILD, as before', async () => {
    useNewcomer.setState({ record: { stage: 'newcomer', choice: 'newcomer', seen: [] } as never }); useTeachingList.setState({ on: true })
    useCyberspace.setState({ viewing: () => true } as never)
    const m = await mount(<ViewMenu onClose={() => {}} />)
    const b = buildBtn(m)!
    expect(words(b)).toBe('BUILD')
    press(b)
    expect(calls.modes).toEqual(['build'])
    expect(calls.placing).toBe(0)
    await m.unmount()
  })
})
