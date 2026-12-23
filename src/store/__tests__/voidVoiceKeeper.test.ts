/** voidVoiceKeeper.test.ts: the Voidsiren's voice is made ready while it is on the bar and the page is seen, and gives its room back when not. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const calls: string[] = []
vi.mock('../../lib/voidsiren/voidVoice', () => ({ holdVoidVoice: () => { calls.push('hold') }, releaseVoidVoice: () => { calls.push('release') } }))

import { VOIDSIREN_ID } from '../../lib/voidsiren/item'
import { emptyInventory } from '../../lib/terrain/terrainDb'
import { useTerrain } from '../useTerrain'

const page = { visibilityState: 'visible', on: [] as Array<() => void> }
const bar = (on: boolean): void => useTerrain.setState({ inventory: { ...emptyInventory(), hotbar: [on ? VOIDSIREN_ID : 5, 0, 0, 0, 0, 0, 0, 0, 0] } })
const see = (state: string): void => { page.visibilityState = state; for (const f of page.on) f() }
const settle = async (): Promise<void> => { await vi.dynamicImportSettled(); await Promise.resolve() }

describe('the voice made ready', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.stubGlobal('document', { get visibilityState() { return page.visibilityState }, addEventListener: (_: string, f: () => void) => { page.on.push(f) } }) })
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

  it('with it on the bar; given back off the bar, and with the page long hidden, but not for a glance away', async () => {
    const { HIDDEN_MS, keepVoidVoice } = await import('../voidVoiceKeeper')
    bar(false)
    keepVoidVoice()
    keepVoidVoice()
    expect(page.on).toHaveLength(1)
    await settle()
    expect(calls).toEqual([])
    bar(true)
    await settle()
    expect(calls).toEqual(['hold'])
    see('hidden')
    vi.advanceTimersByTime(HIDDEN_MS - 1000)
    see('visible')
    vi.advanceTimersByTime(HIDDEN_MS)
    await settle()
    expect(calls).toEqual(['hold'])
    see('hidden')
    vi.advanceTimersByTime(HIDDEN_MS)
    await settle()
    expect(calls).toEqual(['hold', 'release'])
    see('visible')
    await settle()
    expect(calls).toEqual(['hold', 'release', 'hold'])
    bar(false)
    await settle()
    expect(calls).toEqual(['hold', 'release', 'hold', 'release'])
  })
})
