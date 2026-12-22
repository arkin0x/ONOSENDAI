/**
 * importMultiKit.test.tsx - every kit in one zip (store/useShardImport.ts,
 * lib/shardZip.ts, workshop/ZipImport.tsx), against a fake relay and the
 * local signer. Nothing reaches a network. Synthetic kits only.
 *
 * arkinox, 2026-11-28: one zip holding all his kits, each in its own top
 * folder, about a thousand shards, one kit alone past 500.
 *
 * What these prove: a zip of several kit folders gives each piece the id a
 * zip of its kit alone gives it, so importing it over those kits with UPDATE
 * updates them in place, never copies; references between pieces resolve
 * within a kit and across kits; a zip inside the zip is skipped; a thousand
 * shards are read and added in batches (the list changes a few times, not
 * once or more a file), with the progress line and bar following; with
 * PUBLISH on a run sends at most PUBLISH_MAX_RUN and pauses, and pressing
 * again sends the rest, each to its own address once; a zip past
 * ZIP_MAX_SHARDS is refused whole with a short line.
 */
import '../../test/quietClock'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
}
;(globalThis as { document?: unknown }).document ??= { addEventListener: () => undefined, removeEventListener: () => undefined, body: { nodeType: 1 } }

vi.mock('../../lib/relay', () => ({
  publishMany: vi.fn(async () => ({ ok: true, accepted: ['wss://relay.test'] })),
  query: vi.fn(async () => []),
  queryAny: vi.fn(async () => []),
  queryEach: vi.fn(async () => [{ url: 'wss://relay.test', outcome: 'answered', events: [] }]),
  relaySet: () => ['wss://relay.test'],
  connectRelay: vi.fn(async () => true),
  authForRead: vi.fn(async () => {}),
  subscribeOne: vi.fn(() => ({ close: () => {} })),
}))
vi.mock('../../lib/importFolders', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/importFolders')>()),
  folderApi: vi.fn(() => null),
}))
// Thumbnails draw through a shared WebGL stage; the box and the switch are Radix, which wants a DOM.
vi.mock('../../hud/ShardThumb', () => ({ ShardThumb: () => null }))
vi.mock('../../hud/ui/Switch', () => ({ Field: ({ children }: { children?: unknown }) => children ?? null, Switch: () => null }))
vi.mock('../../hud/ui/Checkbox', () => ({ Checkbox: () => null }))
vi.mock('react-dom', async (importOriginal) => ({ ...(await importOriginal<typeof import('react-dom')>()), createPortal: (el: unknown) => el }))

import { strToU8, zipSync } from 'fflate'
import { publishMany } from '../../lib/relay'
import { useCyberspace } from '../useCyberspace'
import { useWorkshop } from '../useWorkshop'
import { usePublished } from '../usePublished'
import { IMPORT_BATCH, PUBLISH_MAX_RUN, PUBLISH_PAUSED, timing, useShardImport, type ShardImportState } from '../useShardImport'
import { ZIP_MAX_SHARDS } from '../../lib/shardZip'
import { groupsOf, withGroups, type ShardGroup } from '../../lib/shardGroups'
import { ZipImport } from '../../workshop/ZipImport'
import { mount, settled, textOf } from '../../test/elementRoot'

const ZERO = '0'.repeat(64)
const sno = (name: string, x = 1): string => JSON.stringify({
  v: 2, name, unit: 0, mode: 'solid',
  vertices: [[0, 0, 0], [x, 0, 0], [0, x, 0], [0, 0, x]], colors: [0, 0, 0, 0], faces: [[0, 1, 2], [0, 2, 3], [0, 3, 1], [1, 3, 2]],
})
const placing = (name: string, targets: string[]): string => JSON.stringify({
  v: 2, name, unit: 0, mode: 'solid', vertices: [], colors: [], faces: [],
  refs: targets.map((t) => ['a', `33331:${ZERO}:${t}`]),
  parts: targets.map((_, i) => [i, 0, 0, 0, 0, 0, 0, 0]),
})

/** Two synthetic kits, each in its own top folder; a piece in each places a piece of its own kit and one of the other. */
const ALPHA: Record<string, string> = {
  'alpha-kit/room/hall.json': sno('hall'),
  'alpha-kit/room/door.json': sno('door', 2),
  'alpha-kit/set.json': placing('set', ['alpha-kit/room/hall']),
}
const BETA: Record<string, string> = {
  'beta-kit/hill.json': sno('hill', 3),
  'beta-kit/far/tree.json': sno('tree', 4),
  'beta-kit/far/grove.json': placing('grove', ['beta-kit/far/tree', 'beta-kit/hill']),
}
const ACROSS: Record<string, string> = { 'beta-kit/bridge.json': placing('bridge', ['alpha-kit/room/door', 'beta-kit/hill']) }

const zipOf = (files: Record<string, string | Uint8Array>, name: string): File =>
  new File([zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, typeof v === 'string' ? strToU8(v) : v])))], name, { type: 'application/zip' })
/** n pieces of one point each, in folders of `per`. */
const many = (n: number, per = 600): Record<string, string> =>
  Object.fromEntries(Array.from({ length: n }, (_, i) => [`${i < per ? 'alpha-kit' : 'beta-kit'}/p${i}.json`, sno(`p${i}`, 1 + (i % 5))]))

const imp = () => useShardImport.getState()
const mine = () => useWorkshop.getState().shards
const sent = () => vi.mocked(publishMany).mock.calls.map((c) => c[1] as unknown as { tags: string[][]; content: string })
const dOf = (ev: { tags: string[][] }): string | undefined => ev.tags.find((t) => t[0] === 'd')?.[1]
const me = () => useCyberspace.getState().identity.pubkey
const idsAndRefs = () => mine().map((s) => [s.id, s.name, (s.refs ?? []).map((r) => r[1])] as const).sort((a, b) => a[0].localeCompare(b[0]))

async function importZip(file: File, opts: { publish?: boolean; mode?: 'skip' | 'copy' | 'update' } = {}): Promise<void> {
  await imp().openZip(file)
  if (opts.mode) imp().setDupMode(opts.mode)
  imp().setPublish(!!opts.publish)
  await imp().start()
}

beforeEach(() => {
  timing.gapMs = 0
  timing.rateBackoffMs = 1
  vi.mocked(publishMany).mockClear()
  usePublished.setState({ ledger: {}, publishing: false, retracting: false })
  localStorage.removeItem('onosendai:published')
  useWorkshop.setState({ shards: [], currentId: null, notice: null })
  imp().close()
})
afterEach(() => { vi.restoreAllMocks() })

describe('a zip of several kit folders', () => {
  it('names every piece as the zip of its kit alone does, and resolves references within and across kits the same', async () => {
    await importZip(zipOf(ALPHA, 'alpha-kit.zip'))
    imp().close()
    await importZip(zipOf(BETA, 'beta-kit.zip'))
    imp().close()
    const alone = idsAndRefs()
    expect(alone.map((x) => x[0])).toEqual(['alpha-kit/room/door', 'alpha-kit/room/hall', 'alpha-kit/set', 'beta-kit/far/grove', 'beta-kit/far/tree', 'beta-kit/hill'])

    useWorkshop.setState({ shards: [] })
    await importZip(zipOf({ ...ALPHA, ...BETA, ...ACROSS, 'beta-kit/nested.zip': zipSync({ 'x.json': strToU8(sno('x')) }) }, 'ALL.zip'))
    expect(imp().kits).toEqual(['alpha-kit', 'beta-kit'])
    expect(imp().skipped).toEqual([{ path: 'beta-kit/nested.zip', reason: 'A zip inside the zip' }])
    const all = idsAndRefs()
    // The same ids, names and resolved references, plus the piece placing across kits.
    expect(all.filter((x) => x[0] !== 'beta-kit/bridge')).toEqual(alone)
    expect(all.find((x) => x[0] === 'beta-kit/bridge')![2]).toEqual([`33331:${me()}:alpha-kit/room/door`, `33331:${me()}:beta-kit/hill`])
    expect(all.find((x) => x[0] === 'alpha-kit/set')![2]).toEqual([`33331:${me()}:alpha-kit/room/hall`])
  })

  it('imported over the kits brought in one by one, UPDATE updates every piece in place and makes no copy', async () => {
    await importZip(zipOf(ALPHA, 'alpha-kit.zip'))
    imp().close()
    await importZip(zipOf(BETA, 'beta-kit.zip'))
    imp().close()
    const before = mine().map((s) => s.id).sort()
    await importZip(zipOf({ ...ALPHA, ...BETA, 'beta-kit/hill.json': sno('hill', 7) }, 'ALL.zip'), { mode: 'update' })
    // The piece that changed is updated; every other one is UP TO DATE (lib/importKeep.ts).
    expect(imp().rows.every((r) => r.run === 'done')).toBe(true)
    expect(imp().rows.filter((r) => r.outcome === 'update').map((r) => r.id)).toEqual(['beta-kit/hill'])
    expect(imp().rows.filter((r) => r.outcome !== 'update').every((r) => r.outcome === 'current')).toBe(true)
    expect(mine().map((s) => s.id).sort()).toEqual(before)
    expect(mine().find((s) => s.id === 'beta-kit/hill')!.vertices[1].p).toEqual([7, 0, 0])
  })

  it('UPDATE keeps the groups the new version still holds, and the row says when one is dropped', async () => {
    await importZip(zipOf(ALPHA, 'alpha-kit.zip'))
    imp().close()
    // Local editor groups on hall: its tip (a point) and its base (a face).
    const g = (id: string, m: Partial<ShardGroup>): ShardGroup => ({ id, name: id, vertices: [], faces: [], parts: [], ...m })
    const grouped = [g('tip', { vertices: [3] }), g('base', { faces: [0] })]
    useWorkshop.setState({ shards: mine().map((s) => (s.id === 'alpha-kit/room/hall' ? withGroups(s, grouped) : s)) })
    const hall = () => mine().find((s) => s.id === 'alpha-kit/room/hall')!
    const hallRow = () => imp().rows.find((r) => r.id === 'alpha-kit/room/hall')!

    // The same hall again: both groups as they were, nothing said.
    await importZip(zipOf(ALPHA, 'alpha-kit.zip'), { mode: 'update' })
    expect(groupsOf(hall())).toEqual(grouped)
    expect(hallRow().groupsNote).toBeNull()
    imp().close()

    // Its tip moved: the base face is still there, the tip is not.
    const moved = JSON.stringify({ ...JSON.parse(sno('hall')), vertices: [[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 5]] })
    await importZip(zipOf({ ...ALPHA, 'alpha-kit/room/hall.json': moved }, 'alpha-kit.zip'), { mode: 'update' })
    expect(hallRow()).toMatchObject({ run: 'done', outcome: 'update', groupsNote: 'Groups: 1 kept, 1 dropped' })
    expect(groupsOf(hall())).toEqual([grouped[1]])
    expect(imp().rows.filter((r) => r.groupsNote)).toHaveLength(1)
    const m = await mount(<ZipImport />)
    expect(m.all().filter((h) => textOf(h) === 'Groups: 1 kept, 1 dropped')).not.toHaveLength(0)
    await m.unmount()
  })

  it('UPDATE says UP TO DATE and KEPT YOUR EDITS on its rows, and COPY on a kept row brings the kit\'s version in beside yours', async () => {
    await importZip(zipOf(ALPHA, 'alpha-kit.zip'))
    imp().close()
    // An edit on the bench to the hall (lib/importKeep.ts: the mark rides along).
    useWorkshop.getState().select('alpha-kit/room/hall')
    useWorkshop.getState().setMode('points')
    await importZip(zipOf({ ...ALPHA, 'alpha-kit/room/hall.json': sno('hall', 6) }, 'alpha-kit.zip'), { mode: 'update' })
    const m = await mount(<ZipImport />)
    expect(m.says('UP TO DATE')).toBe(true)
    expect(m.says('KEPT YOUR EDITS')).toBe(true)
    expect(m.says('Kit changed too.')).toBe(true)
    // Kept rows are not counted DONE.
    expect(m.says('2 DONE · 1 KEPT YOURS')).toBe(true)
    expect(m.buttons(/^OVERWRITE$/)).toHaveLength(1)
    // OVERWRITE asks once more: the first press only turns it to SURE?, and it turns back.
    await m.press(/^OVERWRITE$/)
    expect(m.buttons(/^SURE\?$/)).toHaveLength(1)
    expect(imp().rows.find((r) => r.id === 'alpha-kit/room/hall')!.outcome).toBe('kept')
    await new Promise((r) => setTimeout(r, 4100))
    await settled()
    expect(m.buttons(/^SURE\?$/)).toHaveLength(0)
    // The row's COPY, not the COPY that answers a taken name above the list.
    const copy = m.buttons(/^COPY$/).filter((b) => b.props.className === 'workshop__link')
    expect(copy).toHaveLength(1)
    ;(copy[0].props.onClick as () => void)()
    await vi.waitFor(() => expect(imp().rows.find((r) => r.id === 'alpha-kit/room/hall')!.outcome).toBe('copy'))
    await settled()
    expect(m.says('COPIED')).toBe(true)
    expect(m.buttons(/^OVERWRITE$/)).toHaveLength(0)
    await m.unmount()
    expect(mine().find((s) => s.id === 'alpha-kit/room/hall')!.mode).toBe('points')
    expect(mine().find((s) => s.name === 'hall copy')!.vertices[1].p).toEqual([6, 0, 0])
  })

  it('a double tap on a row\'s OVERWRITE never confirms: SURE? answers only after a moment, away from where OVERWRITE was', async () => {
    await importZip(zipOf(ALPHA, 'alpha-kit.zip'))
    imp().close()
    useWorkshop.getState().select('alpha-kit/room/hall')
    useWorkshop.getState().setMode('points')
    await importZip(zipOf({ ...ALPHA, 'alpha-kit/room/hall.json': sno('hall', 6) }, 'alpha-kit.zip'), { mode: 'update' })
    const hall = () => imp().rows.find((r) => r.id === 'alpha-kit/room/hall')!
    const m = await mount(<ZipImport />)
    const first = Date.now()
    await m.press(/^OVERWRITE$/)
    // KEEP takes OVERWRITE's place; SURE? comes after it.
    const take = m.all().find((h) => h.props.className === 'zipimport__take')!
    expect(take.children.filter((c) => typeof c !== 'string' && c.type === 'button').map((c) => textOf(c))).toEqual(['COPY', 'KEEP', 'SURE?'])
    // A second press 50 ms after the first: nothing happens.
    await new Promise((r) => setTimeout(r, Math.max(0, first + 50 - Date.now())))
    await m.press(/^SURE\?$/)
    expect(hall().outcome).toBe('kept')
    expect(m.buttons(/^SURE\?$/)).toHaveLength(1)
    // At 800 ms it does.
    await new Promise((r) => setTimeout(r, Math.max(0, first + 800 - Date.now())))
    await m.press(/^SURE\?$/)
    await vi.waitFor(() => expect(hall().outcome).toBe('update'))
    await m.unmount()
    expect(mine().find((s) => s.id === 'alpha-kit/room/hall')!.mode).toBe('solid')
  })

  it('OVERWRITE n KEPT asks first, naming the count, and leaves an unticked row kept', async () => {
    await importZip(zipOf(ALPHA, 'alpha-kit.zip'))
    imp().close()
    for (const id of ['alpha-kit/room/hall', 'alpha-kit/room/door']) {
      useWorkshop.getState().select(id)
      useWorkshop.getState().setMode('points')
    }
    await importZip(zipOf({ ...ALPHA, 'alpha-kit/room/hall.json': sno('hall', 6), 'alpha-kit/room/door.json': sno('door', 7) }, 'alpha-kit.zip'), { mode: 'update' })
    const m = await mount(<ZipImport />)
    await m.press('OVERWRITE 2 KEPT')
    expect(m.says('Replace your edits on 2 pieces with the kit')).toBe(true)
    await m.press('KEEP')
    expect(m.says('Replace your edits')).toBe(false)
    // The confirm goes when nothing it names is left ticked, and does not come back on its own.
    await m.press('OVERWRITE 2 KEPT')
    for (const r of imp().rows.filter((x) => x.outcome === 'kept')) imp().toggle(r.key)
    await settled()
    expect(m.says('Replace your edits')).toBe(false)
    for (const r of imp().rows.filter((x) => x.outcome === 'kept')) imp().toggle(r.key)
    await settled()
    expect(m.buttons('OVERWRITE 2 KEPT')).toHaveLength(1)
    expect(m.says('Replace your edits')).toBe(false)
    expect(mine().find((s) => s.id === 'alpha-kit/room/hall')!.mode).toBe('points')
    imp().toggle(imp().rows.find((r) => r.id === 'alpha-kit/room/door')!.key)
    await settled()
    await m.press('OVERWRITE 1 KEPT')
    expect(m.says('Replace your edits on 1 piece with the kit')).toBe(true)
    await m.press(/^OVERWRITE 1$/)
    await vi.waitFor(() => expect(imp().rows.find((r) => r.id === 'alpha-kit/room/hall')!.outcome).toBe('update'))
    await settled()
    // Closed with the confirm up, the next list starts without it.
    imp().toggle(imp().rows.find((r) => r.id === 'alpha-kit/room/door')!.key)
    await settled()
    await m.press('OVERWRITE 1 KEPT')
    expect(m.says('Replace your edits')).toBe(true)
    imp().close()
    await settled()
    await importZip(zipOf({ ...ALPHA, 'alpha-kit/room/door.json': sno('door', 8) }, 'alpha-kit.zip'), { mode: 'update' })
    await settled()
    expect(m.buttons('OVERWRITE 1 KEPT')).toHaveLength(1)
    expect(m.says('Replace your edits')).toBe(false)
    await m.unmount()
    expect(mine().find((s) => s.id === 'alpha-kit/room/hall')!.mode).toBe('solid')
    expect(mine().find((s) => s.id === 'alpha-kit/room/door')!.mode).toBe('points')
    expect(imp().rows.find((r) => r.id === 'alpha-kit/room/door')!.outcome).toBe('kept')
  })

  it('publishes each piece to the address its kit alone publishes it to', async () => {
    await importZip(zipOf({ ...ALPHA, ...BETA, ...ACROSS }, 'ALL.zip'), { publish: true })
    expect(sent().map(dOf).sort()).toEqual(['alpha-kit/room/door', 'alpha-kit/room/hall', 'alpha-kit/set', 'beta-kit/bridge', 'beta-kit/far/grove', 'beta-kit/far/tree', 'beta-kit/hill'])
  })
})

describe('a thousand shards', () => {
  it('are read and added in batches, the list changing a few times rather than once a file, and every one comes in', async () => {
    // Time held still: only IMPORT_BATCH makes a breath, so the count below is exact.
    vi.spyOn(performance, 'now').mockReturnValue(0)
    const file = zipOf(many(1000), 'ALL.zip')
    const reads: number[] = []
    const snaps: Record<string, ShardImportState> = {}
    let runUpdates = 0
    const off = useShardImport.subscribe((s, prev) => {
      if (s.rows === prev.rows || s.rows.length === 0) return
      if (s.phase === 'reading') {
        const n = s.rows.filter((r) => r.read === 'ok').length
        reads.push(n)
        if (n > 0 && n < 1000) snaps.reading ??= s
      } else if (s.phase === 'running') {
        runUpdates++
        const n = s.rows.filter((r) => r.run === 'done').length
        if (n > 0 && n < 1000) snaps.running ??= s
      }
    })
    try {
      await imp().openZip(file)
      expect(reads).toEqual([0, 1, 2, 3, 4].map((k) => k * IMPORT_BATCH))
      expect(imp().rows).toHaveLength(1000)
      expect(imp().rows.every((r) => r.read === 'ok')).toBe(true)
      imp().setPublish(false)
      await imp().start()
    } finally { off() }
    expect(imp().rows.filter((r) => r.run === 'done')).toHaveLength(1000)
    expect(mine()).toHaveLength(1000)
    expect(mine().filter((s) => s.id.startsWith('alpha-kit/'))).toHaveLength(600)
    // Three changes a row before batching: thousands. Now a breath's worth at a time.
    expect(runUpdates).toBeLessThan(60)
    expect(snaps.reading && snaps.running).toBeTruthy()

    // The progress line and bar, drawn from what the list held midway.
    const final = imp()
    const line = (m: Awaited<ReturnType<typeof mount>>) => textOf(m.all().find((h) => String(h.props.className ?? '').startsWith('zipimport__line'))!)
    const bar = (m: Awaited<ReturnType<typeof mount>>) => (m.all().find((h) => String(h.props.className ?? '').startsWith('zipimport__bar'))!.children[0] as unknown as { props: { style: { width: string } } }).props.style.width
    useShardImport.setState(snaps.reading)
    let m = await mount(<ZipImport />)
    expect(line(m)).toBe('READING 250 OF 1000')
    expect(bar(m)).toBe('25%')
    await m.unmount()
    useShardImport.setState(snaps.running)
    m = await mount(<ZipImport />)
    expect(line(m)).toMatch(/^ADDING \d+ OF 1000$/)
    expect(Number(bar(m).replace('%', ''))).toBeGreaterThan(0)
    await m.unmount()
    useShardImport.setState(final)
    m = await mount(<ZipImport />)
    expect(line(m)).toBe('1000 DONE')
    expect(bar(m)).toBe('100%')
    await m.unmount()
  }, 60_000)
})

describe('PUBLISH on', () => {
  it('does not pause for rows the run would only skip: nothing is left to press for', async () => {
    // Three pieces already yours, listed after the 500 new ones: SKIP leaves them out.
    const mine3 = Object.fromEntries([0, 1, 2].map((i) => [`alpha-kit/zz${i}.json`, sno(`zz${i}`)]))
    await importZip(zipOf(mine3, 'alpha-kit.zip'))
    imp().close()
    const files = { ...many(PUBLISH_MAX_RUN, PUBLISH_MAX_RUN), ...mine3 }
    await importZip(zipOf(files, 'alpha-kit.zip'), { publish: true })
    expect(sent()).toHaveLength(PUBLISH_MAX_RUN)
    expect(imp().stall).toBeNull()
    expect(imp().phase).toBe('done')
  }, 20_000)
  it(`sends at most ${PUBLISH_MAX_RUN} a run, pauses, and pressing again sends the rest, each once`, async () => {
    const n = PUBLISH_MAX_RUN + 3
    await importZip(zipOf(many(n, n), 'alpha-kit.zip'), { publish: true })
    expect(sent()).toHaveLength(PUBLISH_MAX_RUN)
    expect(imp().stall).toBe(PUBLISH_PAUSED)
    expect(imp().rows.filter((r) => r.run === 'idle')).toHaveLength(3)
    const m = await mount(<ZipImport />)
    expect(m.says('PAUSED AFTER 500 SENDS. PRESS AGAIN FOR THE REST.')).toBe(true)
    await m.press('IMPORT 3')
    await vi.waitFor(() => expect(imp().phase).toBe('done'))
    await m.unmount()
    expect(sent()).toHaveLength(n)
    expect(new Set(sent().map(dOf)).size).toBe(n)
    expect(imp().stall).toBeNull()
    expect(imp().rows.every((r) => r.run === 'done')).toBe(true)
  }, 60_000)
})

describe('past the limit', () => {
  it(`a zip of more than ${ZIP_MAX_SHARDS} shards is refused whole, with a short line, before a file is read`, async () => {
    const files = Object.fromEntries(Array.from({ length: ZIP_MAX_SHARDS + 1 }, (_, i) => [`alpha-kit/p${i}.json`, '{}']))
    await imp().openZip(zipOf(files, 'huge.zip'))
    expect(imp().error).toBe('That zip holds 5,001 shards. Import reads up to 5,000.')
    expect(imp().rows).toHaveLength(0)
    expect(imp().phase).toBe('review')
  }, 20_000)

  it('every new line is short, with no long dash and none of the words the owner keeps out', () => {
    for (const copy of [PUBLISH_PAUSED, 'That zip holds 5,001 shards. Import reads up to 5,000.', 'A zip inside the zip', 'Past 5,000 shards']) {
      expect(copy.length).toBeLessThanOrEqual(60)
      expect(copy).not.toMatch(/[\u2013\u2014]/)
      expect(copy).not.toMatch(/\bstand(s|ing)?\b/i)
    }
  })
})
