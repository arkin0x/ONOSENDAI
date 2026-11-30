/**
 * foldAll.test.tsx: the workshop list's COLLAPSE ALL / EXPAND ALL button
 * (arkinox, 2026-11-29), next to FOLDER and SELECT under the search. Any
 * folder open makes it collapse all; otherwise it expands all. The icon and
 * label switch with it, it acts on the folders the search shows, and the
 * folds are stored like a tap on a folder's head.
 */
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { EMPTY_TREE, applyOps, type FolderOp } from '../../lib/shardFolders'

;(globalThis as { window?: unknown }).window ??= globalThis
vi.mock('../../store/useCyberspace', () => ({
  useCyberspace: Object.assign(
    (sel: (s: { identity: { pubkey: string } }) => unknown) => sel({ identity: { pubkey: 'ee'.repeat(32) } }),
    { getState: () => ({ identity: { pubkey: 'ee'.repeat(32) } }), subscribe: () => () => undefined },
  ),
}))

const { ShardFolders } = await import('../ShardFolders')
const { SearchField } = await import('../ui/SearchField')
const { useShardFolders } = await import('../../store/useShardFolders')
const { mount } = await import('../../test/elementRoot')
type Host = import('../../test/elementRoot').Host

interface Item { id: string; name: string }
const ITEMS: Item[] = [{ id: 'oak', name: 'oak tree' }, { id: 'pond', name: 'pond' }, { id: 'gate', name: 'stone gate' }]
const mk = (id: string, name: string, parent: string | null = null): FolderOp => ({ op: 'create', id, name, parent, at: 1 })

function store(collapsed: Record<string, true>): void {
  const tree = applyOps(EMPTY_TREE, [
    mk('kit', 'north-set'), mk('water', 'water', 'kit'), mk('other', 'south-set'),
    { op: 'assign', refs: ['oak'], folder: 'kit' }, { op: 'assign', refs: ['pond'], folder: 'water' }, { op: 'assign', refs: ['gate'], folder: 'other' },
  ])
  useShardFolders.setState({ tree: { ...tree, collapsed }, storage: 'indexeddb' })
}

function List(): JSX.Element {
  const [query, setQuery] = useState('')
  return (
    <>
      <SearchField value={query} onChange={setQuery} placeholder="Search" label="Search your shards and folders" />
      <ul><ShardFolders items={ITEMS} refOf={(i) => i.id} nameOf={(i) => i.name} query={query} row={(i) => <li key={i.id} data-row={i.id}>{i.name}</li>} /></ul>
    </>
  )
}

const btn = (all: Host[]): Host | undefined => all.find((h) => h.type === 'button' && String(h.props.className).includes('sfold__foldall'))
const label = (all: Host[]): unknown => btn(all)?.props['aria-label']
const icons = (all: Host[]): string[] => all.filter((h) => h.type === 'svg').map((h) => String(h.props.className))
const heads = (all: Host[]): Host[] => all.filter((h) => h.type === 'button' && h.props.className === 'sfold__toggle')
const open = (all: Host[]): boolean[] => heads(all).map((h) => h.props['aria-expanded'] as boolean)
const click = async (m: Awaited<ReturnType<typeof mount>>): Promise<void> => {
  ;(btn(m.all())?.props.onClick as () => void)()
  await new Promise((r) => setTimeout(r, 5))
}

afterEach(() => { useShardFolders.setState({ tree: EMPTY_TREE }) })

describe('COLLAPSE ALL / EXPAND ALL', () => {
  it('collapses every folder while one is open, then expands every folder, switching icon and label', async () => {
    store({})
    const m = await mount(<List />)
    expect(label(m.all())).toBe('Collapse all folders')
    expect(icons(m.all()).some((c) => c.includes('chevrons-down-up'))).toBe(true)
    await click(m)
    const t = useShardFolders.getState().tree
    expect(t.collapsed.kit).toBe(true)
    expect(t.collapsed.water).toBe(true)
    expect(t.collapsed.other).toBe(true)
    expect(open(m.all())).toEqual([false, false])
    expect(label(m.all())).toBe('Expand all folders')
    expect(icons(m.all()).some((c) => c.includes('chevrons-up-down'))).toBe(true)
    await click(m)
    expect(Object.values(useShardFolders.getState().tree.collapsed).some(Boolean)).toBe(false)
    expect(open(m.all())).toEqual([true, true, true])
    expect(label(m.all())).toBe('Collapse all folders')
    await m.unmount()
  })

  it('says Expand all when every folder is already folded', async () => {
    store({ kit: true, other: true })
    const m = await mount(<List />)
    expect(label(m.all())).toBe('Expand all folders')
    await m.unmount()
  })

  it('acts on the folders the search shows and leaves the stored folds alone', async () => {
    store({ kit: true, water: true, other: true })
    const before = useShardFolders.getState().tree
    const m = await mount(<List />)
    const input = m.all().find((h) => h.type === 'input' && h.props['aria-label'] === 'Search your shards and folders')
    ;(input?.props.onChange as (e: { target: { value: string } }) => void)({ target: { value: 'stone' } })
    await new Promise((r) => setTimeout(r, 5))
    // The search opens "south-set" for its match, so the button collapses it.
    expect(heads(m.all()).length).toBe(1)
    expect(label(m.all())).toBe('Collapse all folders')
    await click(m)
    expect(open(m.all())).toEqual([false])
    expect(label(m.all())).toBe('Expand all folders')
    expect(useShardFolders.getState().tree).toBe(before)
    await m.unmount()
  })

  it('is not drawn when there are no folders', async () => {
    useShardFolders.setState({ tree: EMPTY_TREE, storage: 'indexeddb' })
    const m = await mount(<List />)
    expect(btn(m.all())).toBeUndefined()
    await m.unmount()
  })
})
