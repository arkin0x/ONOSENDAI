/**
 * deployDoneBar.test.tsx - the deploy bar's second button reads CANCEL until
 * a copy has been placed, then DONE (owner, 2026-12-02), and Escape does
 * what it says: DONE goes back to the bag it came from (SHARDS with its
 * search kept, or MAKE; unified BAG plan, PR 6). Mounted for real
 * (elementRoot.ts); the relay is a mock. No network.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
}
;(globalThis as { window?: unknown }).window ??= globalThis
;(globalThis as { document?: unknown }).document ??= { addEventListener: () => undefined, removeEventListener: () => undefined, body: { nodeType: 1 } }

vi.mock('../../lib/relay', () => ({
  publishMany: vi.fn(async () => ({ ok: true })),
  query: vi.fn(async () => []),
  queryAny: vi.fn(async () => []),
  queryChecked: vi.fn(async () => ({ events: [], trouble: null })),
  queryAnyChecked: vi.fn(async () => ({ events: [], trouble: null })),
  queryEach: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
  onAuthChange: () => () => {},
  signInFailed: () => false,
}))
vi.mock('../../scene/ShardSpin', () => ({ ShardSpin: () => null }))
vi.mock('../../hooks/useCover', () => ({ useCover: () => () => undefined }))
vi.mock('../ui/Switch', () => ({ Field: () => null, Switch: () => null }))

import { act } from 'react'
import { newShard } from 'sno-core/shards'
import { mount, textOf } from '../../test/elementRoot'
import { escapeTop } from '../../hooks/useEscape'
import { useShards, type DeployPending, type PlacedLast } from '../../store/useShards'
import { useWorkshop } from '../../store/useWorkshop'
import { useBuilder } from '../../store/useBuilder'
import { DeployBar, cancelLabel, doneTitle } from '../DeployBar'
import { useStash } from '../stash'
import { useTerrain } from '../../store/useTerrain'
import { bagClosed, useBagOpen } from '../../terrain/bagOpen'
import { placeFromBag } from '../../terrain/bagPlace'
import '../../terrain/openBag'

/** The bag comes back a task later (terrain/openBag.ts reopenBag). */
const later = (): Promise<void> => new Promise((r) => setTimeout(r, 5))
/** PLACE on a shard in the bag open on SHARDS with a search typed. */
function placeFromShards(id: string): void {
  useBagOpen.setState({ tab: 'shards', source: 'mine', query: 'hedge' })
  useTerrain.setState({ sheet: true })
  placeFromBag('shards', () => { S().startDeployShard(id); return null })
}

const S = () => useShards.getState()

beforeEach(() => {
  S().cancelDeploy?.()
  useShards.setState({ pending: null, placedLast: null, deployStatus: 'idle', deployMining: false })
  // BUILD on, as it is wherever a copy is lined up again (useBuilder stands a copy down without it).
  useBuilder.setState({ active: true, via: 'build', leftAvatar: true })
  useStash.setState({ doneTo: null })
  useTerrain.setState({ sheet: false })
  bagClosed()
  useBagOpen.setState({ returnTo: null })
})

describe('the second button\'s word', () => {
  it('CANCEL before a placement, DONE after, CANCEL while a copy mines', () => {
    expect(cancelLabel(false, false)).toBe('CANCEL')
    expect(cancelLabel(true, false)).toBe('DONE')
    expect(cancelLabel(true, true)).toBe('CANCEL')
    expect(cancelLabel(false, true)).toBe('CANCEL')
  })

  it('DONE says where it goes', () => {
    const view = { tab: 'shards' as const, query: '', folder: null, itemsChip: 'loot' as const, blueprintsList: null }
    expect(doneTitle({ to: 'bag', view })).toContain('your bag')
    expect(doneTitle({ to: 'bag', view: { ...view, tab: 'make' } })).toContain('MAKE')
    expect(doneTitle({ to: 'workshop', shardId: 'x' })).toContain('workshop')
    expect(doneTitle(null)).toContain('Stop placing')
  })
})

describe('the bar', () => {
  it('reads CANCEL, then DONE once a copy is lined up, and DONE (or Escape) goes back to the bag with the search', async () => {
    const model = { ...newShard('basilica-hedge-tee'), id: 'done-bar-shard' }
    useWorkshop.setState({ shards: [model] })
    placeFromShards(model.id)
    const bar = await mount(<DeployBar />)
    const second = () => bar.all().find((h) => h.type === 'button' && String(h.props.className).includes('deploybar__cancel'))!
    // The word, then Esc's keycap (owner, 2026-12-17: "CANCEL needs a key, probably ESC").
    expect(textOf(second())).toBe('CANCELESC')

    // A placement: the copy lined up again, as useShards deploy leaves it.
    const copy: DeployPending = { type: 'shard', shardId: model.id }
    const placedLast = { pending: copy, settings: {}, step: null, spot: 'elsewhere', count: 1 } as unknown as PlacedLast
    await act(async () => {
      useShards.setState({ deployStatus: 'working' })
      useShards.setState({ pending: copy, placedLast, deployStatus: 'done' })
    })
    expect(textOf(second())).toBe('DONEESC')
    expect(String(second().props.title)).toContain('your bag')
    expect(useTerrain.getState().sheet).toBe(false)

    // Escape is DONE: the copy stands down and the bag is back as it was left.
    await act(async () => { escapeTop(); await later() })
    expect(S().pending).toBeNull()
    expect(useTerrain.getState().sheet).toBe(true)
    expect(useBagOpen.getState()).toMatchObject({ tab: 'shards', query: 'hedge' })
    await bar.unmount()
  })

  it('the button itself does the same', async () => {
    const model = { ...newShard('tee'), id: 'done-bar-tap' }
    useWorkshop.setState({ shards: [model] })
    placeFromShards(model.id)
    const bar = await mount(<DeployBar />)
    const copy: DeployPending = { type: 'shard', shardId: model.id }
    await act(async () => {
      useShards.setState({ deployStatus: 'working' })
      useShards.setState({ pending: copy, placedLast: { pending: copy, settings: {}, step: null, spot: 'x', count: 2 } as unknown as PlacedLast, deployStatus: 'done' })
    })
    const done = bar.buttons('DONE')[0]!
    await act(async () => { (done.props.onClick as () => void)(); await later() })
    expect(S().pending).toBeNull()
    expect(useTerrain.getState().sheet).toBe(true)
    await bar.unmount()
  })
})
