/**
 * shardFoldersNotRead.test.tsx: a shard list never draws folders not read as
 * no folders (owner, 2026-12-05: every folder gone, 1000+ shards at the top).
 * While they load: "Folders loading" and nothing else. When they could not be
 * read: "Folders could not be read" with RETRY, the tree peeked at on disk if
 * any, and every tool that changes a folder or a filing off. The bag's and
 * the prize picker's chips say the same. REBUILD FOLDERS FROM SHARD PATHS
 * shows in the workshop's own list only while it would file something.
 */
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { EMPTY_TREE, applyOps, folderOf, type FolderTree } from '../../lib/shardFolders'

vi.mock('../../store/useCyberspace', () => ({
  useCyberspace: Object.assign(
    (sel: (s: { identity: { pubkey: string } }) => unknown) => sel({ identity: { pubkey: 'ee'.repeat(32) } }),
    { getState: () => ({ identity: { pubkey: 'ee'.repeat(32) } }), subscribe: () => () => undefined },
  ),
}))

const { ShardFolders, folderNotice } = await import('../ShardFolders')
const { FolderChips, chipWhileRead } = await import('../FolderChips')
const { useShardFolders } = await import('../../store/useShardFolders')
type FolderStorage = import('../../store/useShardFolders').FolderStorage

interface Item { id: string; name: string }
const ITEMS: Item[] = [{ id: 'oak', name: 'oak tree' }, { id: 'pond', name: 'pond' }, { id: 'maze-kit/hall/arch', name: 'arch' }, { id: 'maze-kit/hall/door', name: 'door' }]
const refOf = (i: Item): string => i.id
const nameOf = (i: Item): string => i.name

const TREE: FolderTree = applyOps(EMPTY_TREE, [
  { op: 'create', id: 'kit', name: 'maze-kit', parent: null, at: 1 },
  { op: 'assign', refs: ['oak'], folder: 'kit' },
])

function render(storage: FolderStorage, tree: FolderTree = TREE, rebuild = false): string {
  useShardFolders.setState({ tree, storage })
  Object.assign(useShardFolders.getInitialState(), useShardFolders.getState())
  return renderToStaticMarkup(
    <ul>
      <ShardFolders items={ITEMS} refOf={refOf} nameOf={nameOf} rebuild={rebuild} row={(i, f) => <li key={i.id} data-row={i.id} {...f.drag}>{i.name}{f.tool}</li>} />
    </ul>,
  )
}

function chips(storage: FolderStorage, tree: FolderTree = TREE): string {
  useShardFolders.setState({ tree, storage })
  Object.assign(useShardFolders.getInitialState(), useShardFolders.getState())
  return renderToStaticMarkup(<FolderChips value="kit" onChange={() => undefined} />)
}

afterEach(() => { useShardFolders.setState({ tree: EMPTY_TREE, storage: 'loading' }); Object.assign(useShardFolders.getInitialState(), useShardFolders.getState()) })

describe('a shard list whose folders are not read', () => {
  it('while loading holds a "Folders loading" line unseen (shown once slow) over the shards drawn flat, read only', () => {
    // Even with a tree half made by early changes: flat, so nothing is drawn in a folder that may not be there.
    const html = render('loading')
    // Under LOADING_SHOWN_AFTER_MS it is there but hidden: its place kept, nothing flashes.
    expect(html).toContain('class="sfold__status chamfered is-quiet" role="status" aria-hidden="true">Folders loading')
    for (const i of ITEMS) expect(html).toContain(`data-row="${i.id}"`)
    expect(html).not.toContain('maze-kit</span>')
    expect(html).not.toContain('FOLDER</button>')
    expect(html).not.toContain('SELECT</button>')
    expect(html).not.toContain('RETRY')
    expect(html.match(/<button class="sfold__mini"[^>]*disabled=""/g)?.length).toBe(ITEMS.length)
    expect(html).not.toContain('draggable')
  })

  it('when they could not be read says so, with RETRY, and changes nothing', () => {
    // Nothing read: the shards are listed, and the line says why there is no folder.
    const html = render('failed', EMPTY_TREE)
    expect(html).toContain('Folders could not be read')
    expect(html).toContain('RETRY</button>')
    expect(html).not.toContain('Folders loading')
    expect(html).not.toContain('FOLDER</button>')
    expect(html).not.toContain('SELECT</button>')
    for (const i of ITEMS) expect(html).toContain(`data-row="${i.id}"`)
    // MOVE TO FOLDER is there, off; nothing drags.
    expect(html.match(/<button class="sfold__mini"[^>]*disabled=""/g)?.length).toBe(ITEMS.length)
    expect(html).not.toContain('draggable')
  })

  it('read only, shows the folders peeked at on disk, the warning above them, and every folder tool off', () => {
    const html = render('readonly')
    expect(html).toContain('Folders could not be read')
    expect(html).toContain('maze-kit')
    for (const label of ['Rename maze-kit', 'New folder inside maze-kit', 'Move maze-kit', 'Delete maze-kit']) {
      expect(html).toMatch(new RegExp(`aria-label="${label}" disabled=""`))
    }
    expect(html).not.toContain('draggable')
    expect(html).not.toContain('FOLDER</button>')
  })

  it('read, draws the bar as always', () => {
    for (const storage of ['indexeddb', 'memory'] as const) {
      const html = render(storage)
      expect(html).toContain('FOLDER</button>')
      expect(html).not.toContain('Folders loading')
      expect(html).not.toContain('Folders could not be read')
      expect(html).not.toMatch(/aria-label="Delete maze-kit" disabled/)
    }
  })

  it('says it in plain words, chamfered, and never with an em dash', () => {
    expect(folderNotice('loading')).toEqual({ text: 'Folders loading', retry: false })
    expect(folderNotice('failed')).toEqual({ text: 'Folders could not be read', retry: true })
    expect(folderNotice('readonly')).toEqual({ text: 'Folders could not be read', retry: true })
    expect(folderNotice('indexeddb')).toBeNull()
    const html = render('failed', EMPTY_TREE) + render('loading')
    expect(html).toContain('class="sfold__status chamfered')
    expect(html).toContain('class="sfold__retry chamfered"')
    expect(html).not.toContain('—')
  })

  it('RETRY reads the folders again', async () => {
    useShardFolders.setState({ storage: 'failed' })
    const load = vi.spyOn(useShardFolders.getState(), 'load').mockResolvedValue()
    // The button's own handler, as a tap runs it.
    const { FolderNotice } = await import('../ShardFolders')
    const el = FolderNotice({ storage: 'failed' })!
    const retry = (el.props.children as JSX.Element[])[1]
    retry.props.onClick()
    expect(load).toHaveBeenCalledTimes(1)
  })
})

describe('the chips (the bag\'s SHARDS, the prize picker)', () => {
  it('say nothing for a load that answers at once, then could not be read with RETRY, and never filter by a chip kept from before', () => {
    // Under LOADING_SHOWN_AFTER_MS no row at all: nothing flashes for someone with no folders.
    expect(chips('loading')).toBe('')
    expect(chips('loading', EMPTY_TREE)).toBe('')
    const failed = chips('failed', EMPTY_TREE)
    expect(failed).toContain('Folders could not be read')
    expect(failed).toContain('RETRY')
    const peeked = chips('readonly')
    expect(peeked).toContain('Folders could not be read')
    expect(peeked).toContain('maze-kit')
    expect(chips('indexeddb')).not.toMatch(/Folders loading|could not be read/)
    expect(chipWhileRead('loading', 'kit')).toBeNull()
    expect(chipWhileRead('failed', 'kit')).toBeNull()
    expect(chipWhileRead('readonly', 'kit')).toBe('kit')
    expect(chipWhileRead('indexeddb', 'kit')).toBe('kit')
  })
})

describe('REBUILD FOLDERS FROM SHARD PATHS', () => {
  it('shows in the workshop\'s list only while shards with zip-path ids sit at the top, and files them', () => {
    expect(render('memory', TREE, false)).not.toContain('REBUILD FOLDERS FROM SHARD PATHS')
    expect(render('failed', EMPTY_TREE, true)).not.toContain('REBUILD FOLDERS FROM SHARD PATHS')
    expect(render('loading', TREE, true)).not.toContain('REBUILD FOLDERS FROM SHARD PATHS')
    const shown = render('memory', TREE, true)
    expect(shown).toContain('REBUILD FOLDERS FROM SHARD PATHS')
    expect(shown).toContain('class="modal-close sfold__rebuild-x" aria-label="Hide for now"')
    useShardFolders.setState({ tree: TREE, storage: 'memory' })
    expect(useShardFolders.getState().rebuildFromPaths(ITEMS.map(refOf))).toBe(2)
    const t = useShardFolders.getState().tree
    expect(folderOf(t, 'maze-kit/hall/arch')).not.toBeNull()
    expect(folderOf(t, 'oak')).toBe('kit')
    expect(folderOf(t, 'pond')).toBeNull()
    expect(render('memory', t, true)).not.toContain('REBUILD FOLDERS FROM SHARD PATHS')
  })

  it('its ✕ puts it away for the session', () => {
    expect(render('memory', TREE, true)).toContain('REBUILD FOLDERS FROM SHARD PATHS')
    useShardFolders.getState().hideRebuild()
    expect(render('memory', TREE, true)).not.toContain('REBUILD FOLDERS FROM SHARD PATHS')
    useShardFolders.setState({ rebuildHidden: false })
  })
})
