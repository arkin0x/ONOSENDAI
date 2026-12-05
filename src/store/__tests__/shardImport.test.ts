/**
 * shardImport.test.ts - bulk import from a zip (store/useShardImport.ts),
 * against a fake relay and the local signer. Nothing reaches a network.
 *
 * What these prove: a zip's .json SNO objects and PLY files are read into
 * shards named after their files, a broken one is an error row and junk is
 * skipped; IMPORT adds each picked one to your shards and publishes it as
 * PUBLISH does (kind 33331, `d` = the shard's id), an unticked one is left
 * out; a taken name is skipped by default, COPY adds "<name> copy", UPDATE
 * replaces yours and publishes to the same address; a retry after a refusal
 * publishes the same shard again (no second shard, the same `d`), and a
 * shard the ledger already shows as sent is not sent twice; a signer that
 * never answers fails the send at the deadline, two in a row pause the run,
 * and STOP ends the wait at once; a rate-limited relay is asked again after
 * a wait; and once the workshop has folders each new shard goes in its zip
 * folder. A .json picked or dropped without a zip is sniffed (routeImport):
 * an SNO object comes in as a zip of it would, a glTF goes to IMPORT's 3D
 * reader as before, anything else is NOT AN SNO OR glTF FILE, and an SNO
 * object picked with a GLB brings both in as shards.
 */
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

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { strToU8, zipSync } from 'fflate'
import { BUILT_IN } from 'sno-core/snoPalette'
import { importFiles } from '../../lib/meshImport'
import { folderApi } from '../../lib/importFolders'
import { publishMany, queryEach } from '../../lib/relay'
import { useCyberspace } from '../useCyberspace'
import { useWorkshop } from '../useWorkshop'
import { wallMesh, withConstrain } from '../../lib/walkConstrain'
import { bounceOf, springboardOf, withBounce } from '../../lib/walkBounce'
import { toPayload } from 'sno-core/shards'
import { usePublished } from '../usePublished'
import { NOT_SNO_OR_GLTF, keptPicked, looseName, routeImport, timing, useShardImport } from '../useShardImport'
import { importPrint, lastImportOf, withoutImportMark } from '../../lib/importKeep'
import { groupsOf, withGroups } from '../../lib/shardGroups'

const sno = (name: string, x = 1): string => JSON.stringify({
  v: 2, name, unit: 0, mode: 'solid',
  vertices: [[0, 0, 0], [x, 0, 0], [0, x, 0], [0, 0, x]], colors: [0, 0, 0, 0], faces: [[0, 1, 2], [0, 2, 3], [0, 3, 1], [1, 3, 2]],
})

const CUBE = `ply
format ascii 1.0
element vertex 4
property float x
property float y
property float z
element face 4
property list uchar int vertex_indices
end_header
0 0 0
1 0 0
0 1 0
0 0 1
3 0 2 1
3 0 3 2
3 0 1 3
3 1 2 3
`

function kitZip(extra: Record<string, string> = {}): File {
  const files: Record<string, Uint8Array> = {
    'maze-kit/forest/hall-straight.json': strToU8(sno('Maze Kit: hall, straight')),
    'maze-kit/forest/rotunda.json': strToU8(sno('Maze Kit: rotunda', 2)),
    'maze-kit/shared/tetra.ply': strToU8(CUBE),
    'maze-kit/extras/broken.json': strToU8('{"v":2,"name":"broken"'),
    'maze-kit/README.txt': strToU8('not a shard'),
    'maze-kit/.DS_Store': new Uint8Array([0, 0, 0, 1]),
    '__MACOSX/maze-kit/._hall-straight.json': new Uint8Array([0, 5, 22, 7]),
  }
  for (const [k, v] of Object.entries(extra)) files[k] = strToU8(v)
  return new File([zipSync(files)], 'maze-kit.zip', { type: 'application/zip' })
}

const imp = () => useShardImport.getState()
const mine = () => useWorkshop.getState().shards
const sent = () => vi.mocked(publishMany).mock.calls.map((c) => c[1] as unknown as { kind: number; tags: string[][]; content: string })
const dOf = (ev: { tags: string[][] }): string | undefined => ev.tags.find((t) => t[0] === 'd')?.[1]
const rowOf = (name: string) => imp().rows.find((r) => r.name === name)!

const realSign = useCyberspace.getState().signEvent

beforeEach(() => {
  timing.gapMs = 0
  timing.rateBackoffMs = 1
  timing.sendDeadlineMs = 90_000
  vi.mocked(publishMany).mockClear()
  vi.mocked(publishMany).mockImplementation(async () => ({ ok: true, accepted: ['wss://relay.test'] }))
  vi.mocked(queryEach).mockClear()
  vi.mocked(queryEach).mockImplementation(async () => [{ url: 'wss://relay.test', outcome: 'answered', events: [] }])
  useCyberspace.setState({ signEvent: realSign })
  usePublished.setState({ ledger: {}, publishing: false, retracting: false })
  localStorage.removeItem('onosendai:published')
  useWorkshop.setState({ shards: [], currentId: null, notice: null })
  imp().close()
})

/** Opens a zip with PUBLISH turned on, as most of these runs publish; it starts off. */
async function openPublishing(file: File): Promise<void> {
  await imp().openZip(file)
  imp().setPublish(true)
}

afterEach(() => {
  useCyberspace.setState({ signEvent: realSign })
  vi.mocked(folderApi).mockReturnValue(null)
})

describe('reading a zip', () => {
  it('lists the shard files, named after their files, with errors and skips', async () => {
    await openPublishing(kitZip())
    const s = imp()
    expect(s.phase).toBe('review')
    expect(s.error).toBeNull()
    expect(s.rows.map((r) => [r.name, r.folder.join('/'), r.read])).toEqual([
      ['hall-straight', 'maze-kit/forest', 'ok'],
      ['rotunda', 'maze-kit/forest', 'ok'],
      ['tetra', 'maze-kit/shared', 'ok'],
      ['broken', 'maze-kit/extras', 'error'],
    ])
    expect(rowOf('hall-straight').shard!.name).toBe('hall-straight')
    expect(rowOf('tetra').shard!.faces.length).toBeGreaterThan(0)
    expect(rowOf('tetra').note).toMatch(/Imported/)
    expect(rowOf('broken').error).toBe('Not an SNO object.')
    expect(rowOf('broken').picked).toBe(false)
    expect(s.skipped.map((f) => f.reason).sort()).toEqual(['Hidden file', 'Hidden file', 'Not a shard file'])
    // Nothing is yours until IMPORT.
    expect(mine()).toHaveLength(0)
  })

  it('says why a file that is not a zip cannot be read', async () => {
    await openPublishing(new File([strToU8('hello')], 'nope.zip'))
    expect(imp().error).toMatch(/not a zip/)
    expect(imp().rows).toHaveLength(0)
  })
})

describe('IMPORT', () => {
  it('adds every picked shard and publishes each as a kind 33331 at its own address', async () => {
    await openPublishing(kitZip())
    imp().toggle(rowOf('rotunda').key)
    await imp().start()
    expect(imp().phase).toBe('done')
    expect(mine().map((s) => s.name).sort()).toEqual(['hall-straight', 'tetra'])
    expect(rowOf('rotunda').run).toBe('idle')
    const events = sent()
    expect(events).toHaveLength(2)
    expect(events.every((e) => e.kind === 33331)).toBe(true)
    expect(events.map(dOf).sort()).toEqual(mine().map((s) => s.id).sort())
    expect(JSON.parse(events[0].content).name).toBe('hall-straight')
    expect(usePublished.getState().ledger[rowOf('hall-straight').shardId!]).toBeDefined()
  })

  it('starts with PUBLISH off on every import, even after one that published', async () => {
    await imp().openZip(kitZip())
    expect(imp().publish).toBe(false)
    imp().setPublish(true)
    await imp().start()
    expect(sent().length).toBeGreaterThan(0)
    imp().close()
    expect(imp().publish).toBe(false)
    await imp().openZip(kitZip())
    expect(imp().publish).toBe(false)
  })

  it('with PUBLISH off only adds them', async () => {
    await openPublishing(kitZip())
    imp().setPublish(false)
    await imp().start()
    expect(mine()).toHaveLength(3)
    expect(sent()).toHaveLength(0)
    imp().setPublish(true)
  })
})

describe('a taken name', () => {
  beforeEach(() => { useWorkshop.getState().importText(sno('hall-straight', 3)) })

  it('is skipped by default', async () => {
    await openPublishing(kitZip())
    await imp().start()
    expect(rowOf('hall-straight').run).toBe('skipped')
    expect(mine().filter((s) => s.name.startsWith('hall-straight'))).toHaveLength(1)
    expect(sent().map((e) => JSON.parse(e.content).name).sort()).toEqual(['rotunda', 'tetra'])
  })

  it('COPY adds "<name> copy"', async () => {
    await openPublishing(kitZip())
    imp().setDupMode('copy')
    await imp().start()
    expect(mine().map((s) => s.name).sort()).toEqual(['hall-straight', 'hall-straight copy', 'rotunda', 'tetra'])
    expect(rowOf('hall-straight').outcome).toBe('copy')
  })

  it('UPDATE never replaces an unrelated shard that shares the name: the piece comes in beside it', async () => {
    const before = mine()[0]
    await openPublishing(kitZip())
    imp().setDupMode('update')
    await imp().start()
    expect(mine().find((x) => x.id === before.id)!.vertices).toEqual(before.vertices)
    expect(rowOf('hall-straight').outcome).toBe('copy')
    expect(mine().find((x) => x.id === 'maze-kit/forest/hall-straight')!.name).toBe('hall-straight copy')
  })
})

describe('failure and retry', () => {
  it('a retry publishes the same shard to the same address, never a second shard', async () => {
    vi.mocked(publishMany).mockImplementation(async (_r, ev) => (JSON.parse((ev as unknown as { content: string }).content).name === 'rotunda'
      ? { ok: false, reason: 'blocked: not today' }
      : { ok: true, accepted: ['wss://relay.test'] }))
    await openPublishing(kitZip())
    await imp().start()
    expect(rowOf('rotunda').run).toBe('failed')
    expect(rowOf('rotunda').failure).toBe('blocked: not today')
    const id = rowOf('rotunda').shardId
    expect(mine()).toHaveLength(3)
    vi.mocked(publishMany).mockClear()
    vi.mocked(publishMany).mockImplementation(async () => ({ ok: true, accepted: ['wss://relay.test'] }))
    await imp().retry()
    expect(rowOf('rotunda').run).toBe('done')
    expect(mine()).toHaveLength(3)
    // Only the failed one went again, under the id it was made with.
    expect(sent().map(dOf)).toEqual([id])
  })

  it('does not send again what the ledger shows was sent (a send that timed out and landed)', async () => {
    let release: (() => void) | null = null
    vi.mocked(publishMany).mockImplementation(async () => {
      await new Promise<void>((r) => { release = r })
      return { ok: true, accepted: ['wss://relay.test'] }
    })
    timing.sendDeadlineMs = 20
    await openPublishing(kitZip())
    for (const name of ['rotunda', 'tetra']) imp().toggle(rowOf(name).key)
    await imp().start()
    expect(rowOf('hall-straight').run).toBe('failed')
    expect(rowOf('hall-straight').failure).toBe('No answer in time')
    // The relay answers after all, and the ledger writes it down.
    release!()
    await vi.waitFor(() => expect(usePublished.getState().ledger[rowOf('hall-straight').shardId!]).toBeDefined())
    vi.mocked(publishMany).mockClear()
    await imp().retry()
    expect(rowOf('hall-straight').run).toBe('done')
    expect(sent()).toHaveLength(0)
  })

  it('a signer that never answers fails at the deadline, and two in a row pause the run', async () => {
    timing.sendDeadlineMs = 20
    useCyberspace.setState({ signEvent: () => new Promise(() => {}) })
    await openPublishing(kitZip())
    await imp().start()
    expect(imp().phase).toBe('done')
    expect(imp().stall).toMatch(/signer/)
    expect(imp().rows.filter((r) => r.run === 'failed')).toHaveLength(2)
    expect(rowOf('tetra').run).toBe('idle')
    expect(sent()).toHaveLength(0)
  })

  it('STOP ends the wait on a hung signer at once', async () => {
    useCyberspace.setState({ signEvent: () => new Promise(() => {}) })
    await openPublishing(kitZip())
    const running = imp().start()
    await vi.waitFor(() => expect(rowOf('hall-straight').run).toBe('working'))
    imp().stop()
    await running
    expect(imp().phase).toBe('done')
    expect(rowOf('hall-straight').failure).toBe('Stopped')
    expect(rowOf('rotunda').run).toBe('idle')
  })

  it('asks a rate-limited relay again after a wait', async () => {
    let calls = 0
    vi.mocked(publishMany).mockImplementation(async () => (++calls === 1 ? { ok: false, reason: 'rate-limited: slow down' } : { ok: true, accepted: ['wss://relay.test'] }))
    await openPublishing(kitZip())
    await imp().start()
    expect(imp().rows.filter((r) => r.run === 'done')).toHaveLength(3)
    expect(calls).toBe(4)
  })

  it('asks again after a wait when the relay says so in its own words (relay.onosendai.tech)', async () => {
    let calls = 0
    vi.mocked(publishMany).mockImplementation(async () => (++calls === 1 ? { ok: false, reason: 'Rate limit exceeded for category: addressable' } : { ok: true, accepted: ['wss://relay.test'] }))
    await openPublishing(kitZip())
    await imp().start()
    expect(imp().rows.filter((r) => r.run === 'done')).toHaveLength(3)
    expect(calls).toBe(4)
  })
})

describe('folders', () => {
  it('puts each new shard in its zip folder once the workshop has folders', async () => {
    const createFolderPath = vi.fn((path: readonly string[]) => path.join('/'))
    const assignToFolder = vi.fn()
    vi.mocked(folderApi).mockReturnValue({ createFolderPath, assignToFolder })
    await openPublishing(kitZip())
    expect(imp().foldersOn).toBe(true)
    await imp().start()
    expect(createFolderPath.mock.calls.map((c) => c[0].join('/')).sort()).toEqual(['maze-kit/forest', 'maze-kit/shared'])
    expect(assignToFolder).toHaveBeenCalledWith(rowOf('tetra').shardId, 'maze-kit/shared')
  })

  it('with folders, a name is taken only in its own folder', async () => {
    useWorkshop.getState().importText(sno('hall-straight', 3))
    const other = useWorkshop.getState().shards[0].id
    vi.mocked(folderApi).mockReturnValue({ createFolderPath: (p) => p.join('/'), assignToFolder: () => {}, folderPathOf: (id) => (id === other ? ['elsewhere'] : []) })
    await openPublishing(kitZip())
    expect(imp().dups[rowOf('hall-straight').key]).toBeNull()
    await imp().start()
    expect(mine().filter((s) => s.name === 'hall-straight')).toHaveLength(2)
  })

  // Owner, 2026-12-05: every folder gone, 1000+ shards at the top, and importing ALL again did not file them.
  it('a re-import files a skipped shard of yours that sits at the top, and leaves one you filed where it is', async () => {
    await imp().openZip(kitZip())
    await imp().start()
    imp().close()
    const createFolderPath = vi.fn((path: readonly string[]) => path.join('/'))
    const assignToFolder = vi.fn()
    const filed: Record<string, string[]> = { 'maze-kit/forest/rotunda': ['mine'] }
    vi.mocked(folderApi).mockReturnValue({ createFolderPath, assignToFolder, folderPathOf: (id) => filed[id] ?? [] })
    await imp().openZip(kitZip())
    expect(imp().dupMode).toBe('skip')
    await imp().start()
    expect(rowOf('hall-straight').run).toBe('skipped')
    expect(assignToFolder).toHaveBeenCalledWith('maze-kit/forest/hall-straight', 'maze-kit/forest')
    expect(assignToFolder).toHaveBeenCalledWith('maze-kit/shared/tetra', 'maze-kit/shared')
    expect(assignToFolder).not.toHaveBeenCalledWith('maze-kit/forest/rotunda', expect.anything())
    expect(mine()).toHaveLength(3)
  })

  it('an UPDATE files your shard at the top through the store\'s fileLoose, which checks the stored tree', async () => {
    await imp().openZip(kitZip())
    await imp().start()
    imp().close()
    const fileLoose = vi.fn()
    const assignToFolder = vi.fn()
    vi.mocked(folderApi).mockReturnValue({ createFolderPath: (p) => p.join('/'), assignToFolder, fileLoose, folderPathOf: () => [] })
    await imp().openZip(kitZip())
    imp().setDupMode('update')
    await imp().start()
    expect(fileLoose).toHaveBeenCalledWith('maze-kit/forest/rotunda', ['maze-kit', 'forest'])
    expect(fileLoose).toHaveBeenCalledWith('maze-kit/shared/tetra', ['maze-kit', 'shared'])
    expect(assignToFolder).not.toHaveBeenCalled()
  })

  it('holds the filing until the folders are read, and files nothing when they could not be', async () => {
    let answer: (ok: boolean) => void = () => undefined
    const ready = vi.fn(() => new Promise<boolean>((resolve) => { answer = resolve }))
    const assignToFolder = vi.fn()
    vi.mocked(folderApi).mockReturnValue({ createFolderPath: (p) => p.join('/'), assignToFolder, ready })
    await imp().openZip(kitZip())
    const run = imp().start()
    await vi.waitFor(() => expect(ready).toHaveBeenCalled())
    await new Promise((r) => setTimeout(r, 20))
    expect(assignToFolder).not.toHaveBeenCalled()
    expect(mine()).toHaveLength(0)
    answer(true)
    await run
    expect(assignToFolder).toHaveBeenCalledWith('maze-kit/shared/tetra', 'maze-kit/shared')

    useWorkshop.setState({ shards: [] })
    imp().close()
    assignToFolder.mockClear()
    vi.mocked(folderApi).mockReturnValue({ createFolderPath: (p) => p.join('/'), assignToFolder, ready: async () => false })
    await imp().openZip(kitZip())
    await imp().start()
    expect(mine()).toHaveLength(3)
    expect(assignToFolder).not.toHaveBeenCalled()
  })
})

describe('review fixes', () => {
  it('reads an OBJ with only the MTL it names, never the other MTLs in its folder', async () => {
    const obj = 'mtllib paint.mtl\nv 0 0 0\nv 1 0 0\nv 0 1 0\nv 0 0 1\nusemtl red\nf 1 2 3\nf 1 3 4\nf 1 4 2\nf 2 4 3\n'
    const files: Record<string, Uint8Array> = {
      'k/chair.obj': strToU8(obj),
      'k/paint.mtl': strToU8('newmtl red\nKd 1 0 0\n'),
    }
    // Large, well compressed MTLs nothing names: reading them all was the bomb.
    for (let i = 0; i < 20; i++) files[`k/alias${i}.mtl`] = new Uint8Array(4 * 1024 * 1024)
    await openPublishing(new File([zipSync(files)], 'obj.zip'))
    expect(rowOf('chair').read).toBe('ok')
    const colors = new Set(rowOf('chair').shard!.vertices.map((v) => v.c.join(',')))
    expect([...colors].some((c) => c.startsWith('255,') || c.startsWith('1,'))).toBe(true)
  })

  it('imports both of two entries that share one name', async () => {
    const twice = zipSync({ 'k/x.json': strToU8(sno('a')) })
    // fflate keys files by name, so the second entry is spliced in by hand: a second central record for the same data.
    const eocd = twice.length - 22
    const cdOff = twice[eocd + 16] | (twice[eocd + 17] << 8) | (twice[eocd + 18] << 16) | (twice[eocd + 19] << 24)
    const cd = twice.subarray(cdOff, eocd)
    const out = new Uint8Array(twice.length + cd.length)
    out.set(twice.subarray(0, eocd))
    out.set(cd, eocd)
    out.set(twice.subarray(eocd), eocd + cd.length)
    const e = eocd + cd.length
    out[e + 8] = 2; out[e + 10] = 2
    const size = cd.length * 2
    out[e + 12] = size & 255; out[e + 13] = (size >> 8) & 255
    await openPublishing(new File([out], 'twice.zip'))
    expect(imp().rows).toHaveLength(2)
    expect(imp().rows[0].key).not.toBe(imp().rows[1].key)
    imp().setDupMode('copy')
    await imp().start()
    expect(mine().map((x) => x.name).sort()).toEqual(['x', 'x copy'])
  })

  it('an exception mid-run marks the row failed and leaves the modal closable', async () => {
    vi.mocked(folderApi).mockReturnValue({ createFolderPath: () => { throw new Error('folder store broke') }, assignToFolder: () => {} })
    await openPublishing(kitZip())
    await imp().start()
    expect(imp().phase).toBe('done')
    expect(rowOf('hall-straight').run).toBe('failed')
    expect(rowOf('hall-straight').failure).toBe('folder store broke')
    imp().close()
    expect(imp().open).toBe(false)
  })

  it('a second zip waits while a run is going, and STOP still ends the wait', async () => {
    useCyberspace.setState({ signEvent: () => new Promise(() => {}) })
    await openPublishing(kitZip())
    const running = imp().start()
    await vi.waitFor(() => expect(rowOf('hall-straight').run).toBe('working'))
    await openPublishing(new File([zipSync({ 'other.json': strToU8(sno('other')) })], 'other.zip'))
    expect(imp().fileName).toBe('maze-kit.zip')
    imp().stop()
    await running
    expect(rowOf('hall-straight').failure).toBe('Stopped')
  })

  it('a run that cannot save the workshop stops before publishing', async () => {
    const setItem = localStorage.setItem.bind(localStorage)
    const spy = vi.spyOn(localStorage, 'setItem').mockImplementation((k: string, v: string) => {
      if (k === 'onosendai:shards') throw new DOMException('full', 'QuotaExceededError')
      setItem(k, v)
    })
    try {
      await openPublishing(kitZip())
      await imp().start()
    } finally { spy.mockRestore() }
    expect(rowOf('hall-straight').run).toBe('failed')
    expect(rowOf('hall-straight').failure).toBe('Workshop storage is full')
    expect(imp().stall).toMatch(/storage/)
    expect(rowOf('rotunda').run).toBe('idle')
    expect(sent()).toHaveLength(0)
  })

  it('a row SKIP left out comes back when the answer changes after a run', async () => {
    useWorkshop.getState().importText(sno('hall-straight', 3))
    await openPublishing(kitZip())
    await imp().start()
    expect(rowOf('hall-straight').run).toBe('skipped')
    imp().setDupMode('copy')
    expect(rowOf('hall-straight').run).toBe('idle')
    await imp().retry()
    expect(rowOf('hall-straight').run).toBe('done')
    expect(mine().map((x) => x.name)).toContain('hall-straight copy')
  })

  it('STOP ends a rate-limit wait at once', async () => {
    timing.rateBackoffMs = 60_000
    vi.mocked(publishMany).mockImplementation(async () => ({ ok: false, reason: 'rate-limited: slow down' }))
    await openPublishing(kitZip())
    const running = imp().start()
    await vi.waitFor(() => expect(vi.mocked(publishMany)).toHaveBeenCalled())
    const t = Date.now()
    imp().stop()
    await running
    expect(Date.now() - t).toBeLessThan(2000)
    expect(imp().phase).toBe('done')
  })
})

describe('stable ids and kit references', () => {
  const ZERO = '0'.repeat(64)
  const shell = (name: string, targets: string[]): string => JSON.stringify({
    v: 2, name, unit: 0, mode: 'solid', vertices: [], colors: [], faces: [],
    refs: targets.map((t) => ['a', `33331:${ZERO}:${t}`]),
    parts: targets.map((_, i) => [i, 0, 0, 0, 0, 0, 0, 0]),
  })

  it('gives each piece its path as its id and published d', async () => {
    await openPublishing(kitZip())
    await imp().start()
    expect(mine().map((x) => x.id).sort()).toEqual(['maze-kit/forest/hall-straight', 'maze-kit/forest/rotunda', 'maze-kit/shared/tetra'])
    expect(sent().map(dOf).sort()).toEqual(['maze-kit/forest/hall-straight', 'maze-kit/forest/rotunda', 'maze-kit/shared/tetra'])
  })

  it('the same zip again finds the same pieces: SKIP leaves them, UPDATE replaces them in place at the same address', async () => {
    await openPublishing(kitZip())
    await imp().start()
    imp().close()
    vi.mocked(publishMany).mockClear()
    await openPublishing(kitZip({ 'maze-kit/forest/rotunda.json': sno('changed', 3) }))
    expect(imp().dups[rowOf('rotunda').key]).toEqual({ in: 'same', id: 'maze-kit/forest/rotunda' })
    await imp().start()
    expect(mine()).toHaveLength(3)
    expect(sent()).toHaveLength(0)
    imp().setDupMode('update')
    await imp().retry()
    expect(mine()).toHaveLength(3)
    expect(mine().find((x) => x.id === 'maze-kit/forest/rotunda')!.vertices[1].p).toEqual([3, 0, 0])
    // Only the piece that changed goes out again: the others match what the ledger says was sent.
    expect(sent().map(dOf)).toEqual(['maze-kit/forest/rotunda'])
  })

  it('points a piece placing others in the zip at the importer\'s own pieces', async () => {
    const me = useCyberspace.getState().identity.pubkey
    await openPublishing(kitZip({ 'maze-kit/forest/flooded.json': shell('flooded', ['maze-kit/forest/rotunda', 'maze-kit/shared/tetra']) }))
    expect(rowOf('flooded').read).toBe('ok')
    await imp().start()
    const flooded = mine().find((x) => x.id === 'maze-kit/forest/flooded')!
    expect(flooded.refs!.map((r) => r[1])).toEqual([`33331:${me}:maze-kit/forest/rotunda`, `33331:${me}:maze-kit/shared/tetra`])
    const ev = sent().find((e) => dOf(e) === 'maze-kit/forest/flooded')!
    expect(JSON.parse(ev.content).refs.map((r: string[]) => r[1])).toEqual([`33331:${me}:maze-kit/forest/rotunda`, `33331:${me}:maze-kit/shared/tetra`])
  })

  it('a reference to a piece not in the zip is an error at review', async () => {
    await openPublishing(kitZip({ 'maze-kit/forest/flooded.json': shell('flooded', ['maze-kit/hall-straight']) }))
    expect(rowOf('flooded').read).toBe('error')
    expect(rowOf('flooded').error).toBe('Places maze-kit/hall-straight, not in this zip')
  })

  it('RETRY never publishes a shard storage still refuses', async () => {
    const setItem = localStorage.setItem.bind(localStorage)
    const spy = vi.spyOn(localStorage, 'setItem').mockImplementation((k: string, v: string) => {
      if (k === 'onosendai:shards') throw new DOMException('full', 'QuotaExceededError')
      setItem(k, v)
    })
    try {
      await openPublishing(kitZip())
      await imp().start()
      await imp().retry()
      await imp().retry()
    } finally { spy.mockRestore() }
    expect(rowOf('hall-straight').run).toBe('failed')
    expect(sent()).toHaveLength(0)
  })

  it('reads a glTF whose buffer is named in mixed case and URI-encoded', async () => {
    const pos = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0])
    const bin = new Uint8Array(pos.buffer)
    const gltf = (uri: string): string => JSON.stringify({
      asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
      meshes: [{ primitives: [{ attributes: { POSITION: 0 }, mode: 4 }] }],
      buffers: [{ uri, byteLength: bin.length }], bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: bin.length }],
      accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 0] }],
    })
    await openPublishing(new File([zipSync({
      'k/Tri.gltf': strToU8(gltf('Tri.bin')), 'k/Tri.bin': bin,
      'k/spaced.gltf': strToU8(gltf('my%20tri.bin')), 'k/my tri.bin': bin,
    })], 'gltf.zip'))
    expect(rowOf('Tri').error ?? null).toBeNull()
    expect(rowOf('Tri').read).toBe('ok')
    expect(rowOf('spaced').read).toBe('ok')
  })
})

describe('addresses already yours on your relays', () => {
  const ev = (d: string) => ({ id: 'e'.repeat(64), pubkey: useCyberspace.getState().identity.pubkey, kind: 33331, created_at: 1, tags: [['d', d]], content: '{}', sig: '' })

  it('a piece whose address your relays hold is PUBLISHED: SKIP leaves it, UPDATE publishes over it', async () => {
    vi.mocked(queryEach).mockImplementation(async () => [{ url: 'wss://relay.test', outcome: 'answered', events: [ev('maze-kit/forest/rotunda')] }])
    await openPublishing(kitZip())
    expect(imp().remote).toBe('checked')
    expect(imp().dups[rowOf('rotunda').key]).toEqual({ in: 'published', id: 'maze-kit/forest/rotunda' })
    await imp().start()
    expect(rowOf('rotunda').run).toBe('skipped')
    expect(sent().map(dOf)).not.toContain('maze-kit/forest/rotunda')
    imp().setDupMode('update')
    await imp().retry()
    expect(sent().map(dOf)).toContain('maze-kit/forest/rotunda')
  })

  it('when no relay answers, nothing new goes out over an unchecked address; with PUBLISH off it is still added', async () => {
    vi.mocked(queryEach).mockImplementation(async () => [{ url: 'wss://relay.test', outcome: 'unreachable', reason: 'down', events: [] }])
    await openPublishing(kitZip())
    expect(imp().remote).toBe('unknown')
    await imp().start()
    expect(rowOf('rotunda').run).toBe('failed')
    expect(rowOf('rotunda').failure).toMatch(/Could not check/)
    expect(sent()).toHaveLength(0)
    imp().close()
    await openPublishing(kitZip())
    imp().setPublish(false)
    await imp().start()
    expect(mine()).toHaveLength(3)
    imp().setPublish(true)
  })

  it('another kit with the same folder name is matched by address, and SKIP (the default) leaves yours alone', async () => {
    await openPublishing(new File([zipSync({ 'models/chair.json': strToU8(sno('alice')) })], 'alice.zip'))
    await imp().start()
    imp().close()
    vi.mocked(publishMany).mockClear()
    await openPublishing(new File([zipSync({ 'models/chair.json': strToU8(sno('bob', 4)) })], 'bob.zip'))
    expect(imp().dups[rowOf('chair').key]).toEqual({ in: 'same', id: 'models/chair' })
    await imp().start()
    expect(sent()).toHaveLength(0)
    expect(mine().find((x) => x.id === 'models/chair')!.vertices[1].p).toEqual([1, 0, 0])
  })

  it('a piece placing one that is unticked, or broken, does not come in', async () => {
    const ZERO = '0'.repeat(64)
    const shell = (targets: string[]) => JSON.stringify({ v: 2, name: 's', unit: 0, mode: 'solid', vertices: [], colors: [], faces: [], refs: targets.map((t) => ['a', `33331:${ZERO}:${t}`]), parts: targets.map((_, i) => [i, 0, 0, 0, 0, 0, 0, 0]) })
    await openPublishing(kitZip({ 'maze-kit/forest/a.json': shell(['maze-kit/forest/rotunda']), 'maze-kit/forest/b.json': shell(['maze-kit/extras/broken']) }))
    expect(rowOf('b').read).toBe('error')
    imp().toggle(rowOf('rotunda').key)
    await imp().start()
    expect(rowOf('a').run).toBe('skipped')
    expect(rowOf('a').failure).toBe('Places maze-kit/forest/rotunda, which is not coming in')
    // Ticking the rotunda again makes it a candidate.
    imp().toggle(rowOf('rotunda').key)
    expect(rowOf('a').run).toBe('idle')
    expect(mine().some((x) => x.id === 'maze-kit/forest/a')).toBe(false)
  })

  it('logged out, plain pieces are still added with PUBLISH off', async () => {
    const identity = useCyberspace.getState().identity
    useCyberspace.setState({ identity: { ...identity, pubkey: '' } })
    try {
      await openPublishing(kitZip())
      imp().setPublish(false)
      await imp().start()
    } finally { useCyberspace.setState({ identity }); imp().setPublish(true) }
    expect(mine()).toHaveLength(3)
  })

  it('stops when your key changes mid-run', async () => {
    const identity = useCyberspace.getState().identity
    vi.mocked(publishMany).mockImplementationOnce(async () => { useCyberspace.setState({ identity: { ...identity, pubkey: 'c'.repeat(64) } }); return { ok: true, accepted: ['wss://relay.test'] } })
    try {
      await openPublishing(kitZip())
      await imp().start()
    } finally { useCyberspace.setState({ identity }) }
    expect(imp().stall).toBe('Your key changed.')
    expect(sent()).toHaveLength(1)
  })
})

describe('round 4', () => {
  it('a key switched after review is checked again on its own relays before anything new goes out', async () => {
    const identity = useCyberspace.getState().identity
    await openPublishing(kitZip())
    expect(vi.mocked(queryEach)).toHaveBeenCalledTimes(1)
    const other = 'd'.repeat(64)
    // B's relays hold B's rotunda.
    vi.mocked(queryEach).mockImplementation(async () => [{ url: 'wss://relay.test', outcome: 'answered', events: [{ id: 'e'.repeat(64), pubkey: other, kind: 33331, created_at: 1, tags: [['d', 'maze-kit/forest/rotunda']], content: '{}', sig: '' }] }])
    useCyberspace.setState({ identity: { ...identity, pubkey: other } })
    try {
      await imp().start()
    } finally { useCyberspace.setState({ identity }) }
    expect(vi.mocked(queryEach).mock.calls.at(-1)![0]).toMatchObject({ authors: [other] })
    expect(imp().checkedFor).toBe(other)
    expect(rowOf('rotunda').run).toBe('skipped')
  })

  it('a COPY whose reference names a piece that will not exist does not come in', async () => {
    const ZERO = '0'.repeat(64)
    const shellJson = JSON.stringify({ v: 2, name: 's', unit: 0, mode: 'solid', vertices: [], colors: [], faces: [], refs: [['a', `33331:${ZERO}:maze-kit/forest/rotunda`]], parts: [[0, 0, 0, 0, 0, 0, 0, 0]] })
    await openPublishing(kitZip({ 'maze-kit/forest/shell.json': shellJson }))
    await imp().start()
    // The shell is yours; then the rotunda is deleted here (and was never published, as far as the relays say).
    expect(mine().some((x) => x.id === 'maze-kit/forest/shell')).toBe(true)
    useWorkshop.getState().remove('maze-kit/forest/rotunda')
    imp().close()
    vi.mocked(publishMany).mockClear()
    await openPublishing(kitZip({ 'maze-kit/forest/shell.json': shellJson }))
    imp().setDupMode('copy')
    imp().toggle(rowOf('rotunda').key)
    await imp().start()
    expect(imp().dups[rowOf('shell').key]).toEqual({ in: 'same', id: 'maze-kit/forest/shell' })
    expect(rowOf('shell').run).toBe('skipped')
    expect(rowOf('shell').failure).toBe('Places maze-kit/forest/rotunda, which is not coming in')
    expect(mine().filter((x) => x.name.startsWith('shell'))).toHaveLength(1)
  })

  it('STOP during the re-check for a switched key ends the run before anything starts', async () => {
    const identity = useCyberspace.getState().identity
    await openPublishing(kitZip())
    let answer: (() => void) | null = null
    vi.mocked(queryEach).mockImplementation(() => new Promise((resolve) => { answer = () => resolve([{ url: 'wss://relay.test', outcome: 'answered', events: [] }]) }))
    useCyberspace.setState({ identity: { ...identity, pubkey: 'f'.repeat(64) } })
    try {
      const running = imp().start()
      await vi.waitFor(() => expect(answer).not.toBeNull())
      imp().stop()
      answer!()
      await running
    } finally { useCyberspace.setState({ identity }) }
    expect(imp().phase).toBe('done')
    expect(mine()).toHaveLength(0)
    expect(sent()).toHaveLength(0)
  })
})

describe('review pictures', () => {
  it('a join is pictured without its kit-internal parts, and its refs carry no kit relay hint', async () => {
    const ZERO = '0'.repeat(64)
    const shellJson = JSON.stringify({ v: 2, name: 's', unit: 0, mode: 'solid', vertices: [[0, 0, 0], [1, 0, 0], [0, 1, 0]], colors: [0, 0, 0], faces: [[0, 1, 2]], refs: [['a', `33331:${ZERO}:maze-kit/forest/rotunda`, 'wss://tracker.example']], parts: [[0, 0, 0, 0, 0, 0, 0, 0]] })
    await openPublishing(kitZip({ 'maze-kit/forest/shell.json': shellJson }))
    const row = rowOf('shell')
    expect(row.shard!.refs).toEqual([['a', `33331:${ZERO}:maze-kit/forest/rotunda`]])
    expect(row.picture!.refs).toBeUndefined()
    expect(row.picture!.parts).toBeUndefined()
    expect(row.picture!.vertices).toHaveLength(3)
    // A piece with no references is pictured as itself.
    expect(rowOf('rotunda').picture).toBe(rowOf('rotunda').shard)
  })
})

describe('the WALK setting (DECK-0003 §1.12)', () => {
  const withWord = (name: string, word: string, x = 1): string => JSON.stringify({ ...JSON.parse(sno(name, x)), constrain: word })
  const wordSent = (d: string): unknown => JSON.parse(sent().find((e) => dOf(e) === d)!.content).constrain

  it('a kit piece without the field publishes "opaque"; one with a word keeps it, on the bench and on the wire', async () => {
    await openPublishing(kitZip({ 'maze-kit/forest/curtain.json': withWord('curtain', 'off'), 'maze-kit/forest/wall.json': withWord('wall', 'all') }))
    await imp().start()
    expect(wordSent('maze-kit/forest/hall-straight')).toBe('opaque')
    expect(wordSent('maze-kit/forest/curtain')).toBe('off')
    expect(wordSent('maze-kit/forest/wall')).toBe('all')
    expect(mine().find((x) => x.id === 'maze-kit/forest/curtain')!.extra).toEqual({ constrain: 'off' })
    // The bench keeps what the file said: no field is written into it.
    expect(mine().find((x) => x.id === 'maze-kit/forest/hall-straight')).not.toHaveProperty('extra')
  })

  it('UPDATE keeps the word the bench chose when the file says nothing, and a word in the file wins', async () => {
    await openPublishing(kitZip())
    await imp().start()
    imp().close()
    const id = 'maze-kit/forest/rotunda'
    useWorkshop.setState({ shards: mine().map((s) => (s.id === id ? withConstrain(s, 'off') : s)) })
    vi.mocked(publishMany).mockClear()
    await openPublishing(kitZip({ 'maze-kit/forest/rotunda.json': sno('changed', 3) }))
    imp().setDupMode('update')
    await imp().start()
    const after = mine().find((x) => x.id === id)!
    expect(after.vertices[1].p).toEqual([3, 0, 0])
    expect(after.extra).toEqual({ constrain: 'off' })
    expect(wordSent(id)).toBe('off')
    imp().close()
    vi.mocked(publishMany).mockClear()
    await openPublishing(kitZip({ 'maze-kit/forest/rotunda.json': withWord('changed again', 'all', 4) }))
    imp().setDupMode('update')
    await imp().start()
    expect(mine().find((x) => x.id === id)!.extra).toEqual({ constrain: 'all' })
    expect(wordSent(id)).toBe('all')
  })
})

describe('UPDATE keeps your edits (arkinox, 2026-11-30: "I tweak things and would like to keep those tweaks")', () => {
  // The fixture kit's rotunda: its address and its path in the zip, read from the first import.
  let id = ''
  let path = ''
  const rotunda = () => mine().find((x) => x.id === id)!
  /** The kit imported once, PUBLISH off, as he brings kits in. */
  async function kitOnce(): Promise<void> {
    await imp().openZip(kitZip())
    ;({ id, path } = rowOf('rotunda'))
    await imp().start()
    imp().close()
  }
  /** The kit again with UPDATE, the rotunda in it as given. */
  async function update(rot: string, publish = false): Promise<void> {
    await imp().openZip(kitZip({ [path]: rot }))
    imp().setDupMode('update')
    imp().setPublish(publish)
    await imp().start()
  }
  /** An edit on the bench, through the workshop's own action. */
  function editOnBench(): void {
    useWorkshop.getState().select(id)
    useWorkshop.getState().setMode('points')
  }

  it('every import leaves its mark on the shard it made', async () => {
    await kitOnce()
    expect(lastImportOf(rotunda())).toMatchObject({ local: importPrint(rotunda()) })
    expect(lastImportOf(rotunda())!.from).toBe(importPrint({ ...rotunda(), name: 'anything' }))
  })

  it('a piece as its last import left it is updated', async () => {
    await kitOnce()
    await update(sno('changed', 3))
    expect(rowOf('rotunda')).toMatchObject({ run: 'done', outcome: 'update' })
    expect(rotunda().vertices[1].p).toEqual([3, 0, 0])
    // Marked again: the next kit change updates it too.
    imp().close()
    await update(sno('changed again', 5))
    expect(rowOf('rotunda').outcome).toBe('update')
    expect(rotunda().vertices[1].p).toEqual([5, 0, 0])
  })

  it('the same import again is UP TO DATE and leaves the piece alone', async () => {
    await kitOnce()
    const before = rotunda()
    await update(sno('rotunda', 2))
    expect(rowOf('rotunda')).toMatchObject({ run: 'done', outcome: 'current' })
    expect(rotunda()).toBe(before)
  })

  it('an edited piece is kept; COPY brings the kit\'s version in beside it', async () => {
    await kitOnce()
    editOnBench()
    const edited = rotunda()
    await update(sno('changed', 3))
    expect(rowOf('rotunda')).toMatchObject({ run: 'done', outcome: 'kept', kept: 'edited' })
    expect(rotunda()).toBe(edited)
    expect(rotunda().mode).toBe('points')
    await imp().take(rowOf('rotunda').key, 'copy')
    expect(rowOf('rotunda')).toMatchObject({ run: 'done', outcome: 'copy' })
    const copy = mine().find((x) => x.name === 'rotunda copy')!
    expect(copy.id).not.toBe(id)
    expect(copy.vertices[1].p).toEqual([3, 0, 0])
    expect(copy.mode).toBe('solid')
    expect(lastImportOf(copy)).not.toBeNull()
    // Yours is as you left it.
    expect(rotunda()).toBe(edited)
  })

  it('an edited piece stays kept while the kit holds nothing new, and OVERWRITE replaces it when pressed', async () => {
    await kitOnce()
    editOnBench()
    await update(sno('changed', 3))
    imp().close()
    // The same changed kit again: nothing new since the import it last took, so UP TO DATE, edits still there.
    await update(sno('changed', 3))
    expect(rowOf('rotunda').outcome).toBe('kept')
    imp().close()
    await update(sno('rotunda', 2))
    expect(rowOf('rotunda').outcome).toBe('current')
    expect(rotunda().mode).toBe('points')
    imp().close()
    await update(sno('changed', 3))
    await imp().take(rowOf('rotunda').key, 'overwrite')
    expect(rowOf('rotunda')).toMatchObject({ run: 'done', outcome: 'update' })
    expect(rotunda().mode).toBe('solid')
    expect(rotunda().vertices[1].p).toEqual([3, 0, 0])
    expect(mine()).toHaveLength(3)
  })

  it('groups alone are not edits: the update goes ahead and keeps them', async () => {
    await kitOnce()
    const grouped = [{ id: 'origin', name: 'origin', vertices: [0], faces: [], parts: [] }]
    useWorkshop.setState({ shards: mine().map((s) => (s.id === id ? withGroups(s, grouped) : s)) })
    await update(sno('changed', 3))
    expect(rowOf('rotunda').outcome).toBe('update')
    expect(groupsOf(rotunda())).toEqual(grouped)
  })

  it('a piece imported before edits were tracked is kept when the kit differs, and marked when it matches', async () => {
    await kitOnce()
    // As every piece imported before this shipped: no mark.
    useWorkshop.setState({ shards: mine().map(withoutImportMark) })
    expect(lastImportOf(rotunda())).toBeNull()
    await update(sno('changed', 3))
    expect(rowOf('rotunda')).toMatchObject({ run: 'done', outcome: 'kept', kept: 'untracked' })
    expect(rotunda().vertices[1].p).toEqual([2, 0, 0])
    expect(lastImportOf(rotunda())).toBeNull()
    imp().close()
    // The kit it came from, unchanged: UP TO DATE, and marked now, so the next kit change updates it.
    await update(sno('rotunda', 2))
    expect(rowOf('rotunda').outcome).toBe('current')
    expect(lastImportOf(rotunda())).not.toBeNull()
    imp().close()
    await update(sno('changed', 3))
    expect(rowOf('rotunda').outcome).toBe('update')
    expect(rotunda().vertices[1].p).toEqual([3, 0, 0])
  })

  it('every older piece that differs from the kit is KEPT YOURS, whatever its time says, and OVERWRITE n KEPT clears them', async () => {
    const batchZip = (x: number): File => new File([zipSync(Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`batch-kit/b${i}.json`, strToU8(sno(`b${i}`, x + (i % 3)))])))], 'batch-kit.zip', { type: 'application/zip' })
    await imp().openZip(batchZip(1))
    await imp().start()
    imp().close()
    // As every piece imported before this shipped: no mark, times 400 ms apart from one import, as untouched pieces would be.
    const t0 = 1_700_000_000_000
    useWorkshop.setState({ shards: mine().map((s, i) => ({ ...withoutImportMark(s), updatedAt: t0 + i * 400 })) })
    await imp().openZip(batchZip(4))
    imp().setDupMode('update')
    await imp().start()
    expect(imp().rows.every((r) => r.run === 'done' && r.outcome === 'kept' && r.kept === 'untracked')).toBe(true)
    expect(mine().every((s) => s.vertices[1].p[0] < 4)).toBe(true)
    expect(keptPicked(imp().rows)).toHaveLength(12)
    await imp().overwriteKept()
    expect(imp().rows.every((r) => r.outcome === 'update')).toBe(true)
    for (const s of mine()) {
      expect(s.vertices[1].p[0]).toBeGreaterThanOrEqual(4)
      expect(lastImportOf(s)).not.toBeNull()
    }
  })

  it('a press on one kept row runs that row alone: never a retry of another that failed or waits', async () => {
    const zip = (x: number): File => new File([zipSync(Object.fromEntries(['a', 'b', 'c'].map((n) => [`edit-kit/${n}.json`, strToU8(sno(n, x))])))], 'edit-kit.zip', { type: 'application/zip' })
    await imp().openZip(zip(1))
    await imp().start()
    imp().close()
    useWorkshop.getState().select('edit-kit/a')
    useWorkshop.getState().setMode('points')
    await imp().openZip(zip(5))
    imp().setDupMode('update')
    await imp().start()
    const r = (id: string) => imp().rows.find((x) => x.id === id)!
    expect(r('edit-kit/a').outcome).toBe('kept')
    // b as if it had failed, c as if it still waits.
    useShardImport.setState({ rows: imp().rows.map((x) => (x.id === 'edit-kit/b' ? { ...x, run: 'failed' as const, failure: 'Stopped' } : x.id === 'edit-kit/c' ? { ...x, run: 'idle' as const, outcome: null } : x)) })
    vi.mocked(publishMany).mockClear()
    await imp().take(r('edit-kit/a').key, 'copy')
    expect(r('edit-kit/a').outcome).toBe('copy')
    expect(r('edit-kit/b')).toMatchObject({ run: 'failed', failure: 'Stopped' })
    expect(r('edit-kit/c').run).toBe('idle')
  })

  it('rapid presses on a kept row start one run: the first press alone', async () => {
    const zip = (x: number): File => new File([zipSync({ 'edit-kit/a.json': strToU8(sno('a', x)) })], 'edit-kit.zip', { type: 'application/zip' })
    await imp().openZip(zip(1))
    await imp().start()
    imp().close()
    useWorkshop.getState().select('edit-kit/a')
    useWorkshop.getState().setMode('points')
    await imp().openZip(zip(5))
    imp().setDupMode('update')
    await imp().start()
    const key = rowOf('a').key
    const replace = vi.spyOn(useWorkshop.getState(), 'replaceShard')
    const add = vi.spyOn(useWorkshop.getState(), 'addShard')
    // The first press wins; the taps after it while it starts do nothing.
    await Promise.all([imp().take(key, 'copy'), imp().take(key, 'overwrite'), imp().take(key, 'copy'), imp().overwriteKept()])
    expect(add).toHaveBeenCalledTimes(1)
    expect(replace).not.toHaveBeenCalled()
    expect(mine().filter((s) => s.name === 'a copy')).toHaveLength(1)
    expect(mine().find((s) => s.id === 'edit-kit/a')!.mode).toBe('points')
    expect(rowOf('a').outcome).toBe('copy')
  })

  it('a kept row\'s COPY goes in the folder you filed yours in, else in the kit\'s', async () => {
    const createFolderPath = vi.fn((path: readonly string[]) => path.join('/'))
    const assignToFolder = vi.fn()
    let filed: Record<string, string[]> = {}
    vi.mocked(folderApi).mockReturnValue({ createFolderPath, assignToFolder, folderPathOf: (id) => filed[id] ?? [] })
    const zip = (x: number): File => new File([zipSync(Object.fromEntries(['a', 'b'].map((n) => [`edit-kit/set/${n}.json`, strToU8(sno(n, x))])))], 'edit-kit.zip', { type: 'application/zip' })
    await imp().openZip(zip(1))
    await imp().start()
    imp().close()
    filed = { 'edit-kit/set/a': ['mine', 'favourites'] }
    for (const id of ['edit-kit/set/a', 'edit-kit/set/b']) {
      useWorkshop.getState().select(id)
      useWorkshop.getState().setMode('points')
    }
    await imp().openZip(zip(5))
    imp().setDupMode('update')
    await imp().start()
    const r = (id: string) => imp().rows.find((x) => x.id === id)!
    assignToFolder.mockClear()
    await imp().take(r('edit-kit/set/a').key, 'copy')
    await imp().take(r('edit-kit/set/b').key, 'copy')
    expect(assignToFolder).toHaveBeenCalledWith(r('edit-kit/set/a').shardId, 'mine/favourites')
    expect(assignToFolder).toHaveBeenCalledWith(r('edit-kit/set/b').shardId, 'edit-kit/set')
  })

  it('OVERWRITE n KEPT replaces every kept row still ticked, and an unticked one stays kept', async () => {
    const zip = (x: number): File => new File([zipSync(Object.fromEntries(['a', 'b', 'c', 'd'].map((n) => [`edit-kit/${n}.json`, strToU8(sno(n, x))])))], 'edit-kit.zip', { type: 'application/zip' })
    await imp().openZip(zip(1))
    await imp().start()
    imp().close()
    for (const id of ['edit-kit/a', 'edit-kit/b', 'edit-kit/c']) {
      useWorkshop.getState().select(id)
      useWorkshop.getState().setMode('points')
    }
    await imp().openZip(zip(5))
    imp().setDupMode('update')
    await imp().start()
    const r = (id: string) => imp().rows.find((x) => x.id === id)!
    expect(['a', 'b', 'c', 'd'].map((n) => r(`edit-kit/${n}`).outcome)).toEqual(['kept', 'kept', 'kept', 'update'])
    expect(keptPicked(imp().rows)).toHaveLength(3)
    imp().toggle(r('edit-kit/b').key)
    expect(keptPicked(imp().rows)).toHaveLength(2)
    await imp().overwriteKept()
    expect(['a', 'b', 'c'].map((n) => r(`edit-kit/${n}`).outcome)).toEqual(['update', 'kept', 'update'])
    const mode = (n: string) => mine().find((s) => s.id === `edit-kit/${n}`)!.mode
    expect([mode('a'), mode('b'), mode('c')]).toEqual(['solid', 'points', 'solid'])
    expect(keptPicked(imp().rows)).toHaveLength(0)
  })

  it('PUBLISH never sends a kept piece, and the mark never reaches a payload or a relay', async () => {
    await openPublishing(kitZip())
    ;({ id, path } = rowOf('rotunda'))
    await imp().start()
    imp().close()
    expect(sent().length).toBeGreaterThan(0)
    for (const ev of sent()) expect(ev.content).not.toMatch(/lastImport/)
    expect(JSON.stringify(toPayload(rotunda()))).not.toMatch(/lastImport/)
    useWorkshop.getState().select(id)
    expect(useWorkshop.getState().exportCurrent()).not.toMatch(/lastImport/)
    editOnBench()
    vi.mocked(publishMany).mockClear()
    await update(sno('changed', 3), true)
    expect(rowOf('rotunda').outcome).toBe('kept')
    expect(sent().map(dOf)).not.toContain(id)
    await imp().take(rowOf('rotunda').key, 'overwrite')
    expect(sent().map(dOf)).toContain(id)
    for (const ev of sent()) expect(ev.content).not.toMatch(/lastImport/)
  })

  it('a lone .json with UPDATE keeps your edits the same way', async () => {
    const file = (x: number) => new File([sno('blue-thing', x)], 'blue-thing.json', { type: 'application/json' })
    await imp().openFiles([file(1)])
    await imp().start()
    imp().close()
    useWorkshop.getState().select('import/blue-thing')
    useWorkshop.getState().setMode('points')
    await imp().openFiles([file(4)])
    imp().setDupMode('update')
    await imp().start()
    expect(rowOf('blue-thing')).toMatchObject({ run: 'done', outcome: 'kept', kept: 'edited' })
    expect(mine().find((x) => x.id === 'import/blue-thing')!.mode).toBe('points')
  })
})

describe('a .json picked or dropped without a zip (arkinox, 2026-11-09: "I cant import a blue chicken json file by itself")', () => {
  // His own blue chicken, as the zip in onosendai/sno/blue-chicken holds it.
  const CHICKEN = readFileSync(join(__dirname, '..', 'fixtures', 'blue-chicken.json'), 'utf8')
  const chicken = (name = 'blue-chicken.json', type = 'application/json'): File => new File([CHICKEN], name, { type })
  const pos = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0])
  const tri = (buffer: Record<string, unknown>): Record<string, unknown> => ({
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, mode: 4 }] }],
    buffers: [{ ...buffer, byteLength: pos.byteLength }], bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: pos.byteLength }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 0] }],
  })
  /** A triangle as a glTF .json, its buffer a data URI. */
  const gltfJson = (name = 'tri.json'): File => {
    const b64 = Buffer.from(new Uint8Array(pos.buffer)).toString('base64')
    return new File([JSON.stringify(tri({ uri: `data:application/octet-stream;base64,${b64}` }))], name, { type: 'application/json' })
  }
  /** The same triangle as a GLB: its JSON chunk and its BIN chunk. */
  const glb = (name = 'tri.glb'): File => {
    const pad = (b: Uint8Array, fill: number): Uint8Array => { const out = new Uint8Array(Math.ceil(b.length / 4) * 4).fill(fill); out.set(b); return out }
    const json = pad(new TextEncoder().encode(JSON.stringify(tri({}))), 0x20)
    const bin = pad(new Uint8Array(pos.buffer), 0)
    const out = new Uint8Array(12 + 8 + json.length + 8 + bin.length)
    const dv = new DataView(out.buffer)
    dv.setUint32(0, 0x46546c67, true); dv.setUint32(4, 2, true); dv.setUint32(8, out.length, true)
    dv.setUint32(12, json.length, true); dv.setUint32(16, 0x4e4f534a, true); out.set(json, 20)
    const at = 20 + json.length
    dv.setUint32(at, bin.length, true); dv.setUint32(at + 4, 0x004e4942, true); out.set(bin, at + 8)
    return new File([out], name, { type: 'model/gltf-binary' })
  }

  it('a lone SNO .json goes to bulk import and comes in as a zip of it would, at import/<its name>', async () => {
    const route = await routeImport([chicken()])
    expect(route.to).toBe('shards')
    if (route.to !== 'shards') return
    await imp().openFiles(route.files)
    const s = imp()
    expect(s.error).toBeNull()
    expect(s.phase).toBe('review')
    expect(s.fileName).toBe('blue-chicken.json')
    expect(s.publish).toBe(false)
    expect(s.rows.map((r) => [r.name, r.id, r.folder.join('/'), r.kind, r.read])).toEqual([['blue-chicken', 'import/blue-chicken', '', 'sno', 'ok']])
    expect(rowOf('blue-chicken').shard!.faces).toHaveLength(578)
    await imp().start()
    expect(mine().map((x) => [x.id, x.name, x.faces.length])).toEqual([['import/blue-chicken', 'blue-chicken', 578]])
    // PUBLISH starts off, as for a zip: nothing went out.
    expect(sent()).toHaveLength(0)
  })

  it('the same file again is the same shard: SKIP leaves it, UPDATE replaces it in place', async () => {
    await imp().openFiles([chicken()])
    await imp().start()
    imp().close()
    const changed = JSON.stringify({ ...JSON.parse(CHICKEN), mode: 'points' })
    await imp().openFiles([new File([changed], 'blue-chicken.json')])
    expect(imp().dups[rowOf('blue-chicken').key]).toEqual({ in: 'same', id: 'import/blue-chicken' })
    await imp().start()
    expect(rowOf('blue-chicken').run).toBe('skipped')
    expect(mine()[0].mode).toBe('solid')
    imp().setDupMode('update')
    await imp().retry()
    expect(rowOf('blue-chicken').outcome).toBe('update')
    expect(mine().map((x) => [x.id, x.mode])).toEqual([['import/blue-chicken', 'points']])
  })

  it('a .json known only by its type still reads as an SNO object', async () => {
    const route = await routeImport([chicken('blue-chicken', 'application/json')])
    expect(route.to).toBe('shards')
    if (route.to === 'shards') await imp().openFiles(route.files)
    expect(imp().rows.map((r) => [r.name, r.read])).toEqual([['blue-chicken', 'ok']])
  })

  it('a glTF .json still goes to IMPORT\'s 3D reader, which reads it', async () => {
    const file = gltfJson()
    const route = await routeImport([file])
    expect(route).toEqual({ to: 'mesh', files: [file] })
    const res = await importFiles([file], { fit: 8, unit: 0, palette: BUILT_IN, color: [255, 255, 255] })
    expect(res.ok).toBe(true)
    expect(imp().open).toBe(false)
  })

  it('a .json that is neither says NOT AN SNO OR glTF FILE', async () => {
    expect(await routeImport([new File(['{"hello":"world"}'], 'notes.json')])).toEqual({ to: 'none', error: NOT_SNO_OR_GLTF })
    expect(await routeImport([new File(['not json at all'], 'notes.json')])).toEqual({ to: 'none', error: NOT_SNO_OR_GLTF })
    expect(await routeImport([new File(['{"v":2,"name":"cut short"'], 'broken.json')])).toEqual({ to: 'none', error: NOT_SNO_OR_GLTF })
    // Among others, it names the file.
    expect(await routeImport([chicken(), new File(['[]'], 'list.json')])).toEqual({ to: 'none', error: `list.json: ${NOT_SNO_OR_GLTF}` })
    expect(NOT_SNO_OR_GLTF).toBe('NOT AN SNO OR glTF FILE')
  })

  it('an SNO .json picked with a GLB brings both in, each a new shard', async () => {
    const route = await routeImport([chicken(), glb()])
    expect(route.to).toBe('shards')
    if (route.to !== 'shards') return
    await imp().openFiles(route.files)
    expect(imp().fileName).toBe('2 files')
    expect(imp().rows.map((r) => [r.name, r.id, r.kind, r.read])).toEqual([
      ['blue-chicken', 'import/blue-chicken', 'sno', 'ok'],
      ['tri', 'import/tri', 'mesh', 'ok'],
    ])
    await imp().start()
    expect(mine().map((x) => x.id).sort()).toEqual(['import/blue-chicken', 'import/tri'])
    expect(mine().find((x) => x.id === 'import/tri')!.faces.length).toBeGreaterThan(0)
  })

  it('a glTF .json picked beside an SNO object is read as a 3D file, not refused as an SNO object', async () => {
    await imp().openFiles([chicken(), gltfJson()])
    expect(imp().rows.map((r) => [r.name, r.kind, r.read])).toEqual([['blue-chicken', 'sno', 'ok'], ['tri', 'mesh', 'ok']])
  })

  describe('a glTF .json and its .bin beside an SNO object', () => {
    /** The triangle as a glTF .json whose buffer is a file named `bin`. */
    const withBin = (name: string, type: string, bin: string): File[] => [
      new File([JSON.stringify(tri({ uri: bin }))], name, { type }),
      new File([new Uint8Array(pos.buffer)], bin, { type: 'application/octet-stream' }),
    ]

    it('reads the .bin when it shares the glTF\'s name', async () => {
      await imp().openFiles([chicken(), ...withBin('tri.json', 'application/json', 'tri.bin')])
      expect(imp().rows.map((r) => [r.name, r.id, r.kind, r.read])).toEqual([['blue-chicken', 'import/blue-chicken', 'sno', 'ok'], ['tri', 'import/tri', 'mesh', 'ok']])
      expect(imp().skipped).toEqual([])
    })

    it('reads the .bin the glTF names when the names differ (scene.json + buffer0.bin)', async () => {
      await imp().openFiles([chicken(), ...withBin('scene.json', 'application/json', 'buffer0.bin')])
      expect(imp().rows.map((r) => [r.name, r.id, r.kind, r.read])).toEqual([['blue-chicken', 'import/blue-chicken', 'sno', 'ok'], ['scene', 'import/scene', 'mesh', 'ok']])
      expect(imp().skipped).toEqual([])
      expect(rowOf('scene').shard!.faces.length).toBeGreaterThan(0)
    })

    it('a .gltf a picker typed application/json keeps its name: scene, not scene.gltf', async () => {
      await imp().openFiles([chicken(), ...withBin('scene.gltf', 'application/json', 'buffer0.bin')])
      expect(imp().rows.map((r) => [r.name, r.id, r.kind, r.read])).toEqual([['blue-chicken', 'import/blue-chicken', 'sno', 'ok'], ['scene', 'import/scene', 'mesh', 'ok']])
      expect(imp().skipped).toEqual([])
    })
  })

  it('a re-download\'s " (1)" is dropped, so importing it again offers UPDATE in place', async () => {
    await imp().openFiles([chicken()])
    await imp().start()
    imp().close()
    const changed = JSON.stringify({ ...JSON.parse(CHICKEN), mode: 'points' })
    await imp().openFiles([new File([changed], 'blue-chicken (1).json', { type: 'application/json' })])
    expect(imp().rows.map((r) => [r.name, r.id])).toEqual([['blue-chicken', 'import/blue-chicken']])
    expect(imp().dups[rowOf('blue-chicken').key]).toEqual({ in: 'same', id: 'import/blue-chicken' })
    imp().setDupMode('update')
    await imp().start()
    expect(rowOf('blue-chicken').outcome).toBe('update')
    expect(mine().map((x) => [x.id, x.mode])).toEqual([['import/blue-chicken', 'points']])
  })

  it('names each loose file for what it holds, without a re-download\'s " (N)"', () => {
    expect(looseName('blue-chicken (1).json', 'sno')).toBe('blue-chicken.json')
    expect(looseName('blue-chicken (12)', 'sno')).toBe('blue-chicken.json')
    expect(looseName('blue-chicken', 'sno')).toBe('blue-chicken.json')
    expect(looseName('scene.json', 'gltf')).toBe('scene.gltf')
    expect(looseName('scene (2).JSON', 'gltf')).toBe('scene.gltf')
    expect(looseName('scene.gltf', 'gltf')).toBe('scene.gltf')
    expect(looseName('scene', 'gltf')).toBe('scene.gltf')
    expect(looseName('tri (1).glb', null)).toBe('tri.glb')
    expect(looseName('buffer0 (1).bin', null)).toBe('buffer0.bin')
    // Never down to nothing, or to a dotfile.
    expect(looseName('(1).json', 'sno')).toBe('(1).json')
    expect(looseName('room(3).ply', null)).toBe('room(3).ply')
  })

  it('says "import", not "zip", for loose files', async () => {
    await imp().openFiles([chicken(), chicken()])
    expect(imp().noun).toBe('import')
    await imp().start()
    expect(imp().rows.map((r) => r.failure)).toEqual([null, 'Same name in this import'])
    imp().close()
    await imp().openFiles([new File(['hello'], 'README.txt')])
    expect(imp().error).toBe('No shard files in that import.')
    imp().close()
    await imp().openZip(kitZip())
    expect(imp().noun).toBe('zip')
  })

  it('the workshop\'s picker and its drop both take this route, and the picker offers a .json', () => {
    const src = readFileSync(join(__dirname, '..', '..', 'workshop', 'Workshop.tsx'), 'utf8')
    expect(src).toContain('const route = await routeImport(files)')
    expect(src).toContain("if (route.to === 'shards') { void useShardImport.getState().openFiles(route.files); return }")
    expect(src).toContain('accept={IMPORT_PICKER_ACCEPT}')
    expect(src).toContain('void importFromFiles(e.dataTransfer.files)')
  })

  it('without an SNO object, GLBs and glTFs stay with IMPORT\'s 3D reader; a zip still goes alone', async () => {
    expect((await routeImport([glb(), gltfJson()])).to).toBe('mesh')
    const zip = kitZip()
    expect(await routeImport([zip])).toEqual({ to: 'zip', file: zip })
    expect(await routeImport([zip, chicken()])).toEqual({ to: 'none', error: 'Import one zip at a time, on its own.' })
  })
})

describe('BOUNCE through a lone .json (the owner\'s hand-made test shards, maze-kit/bounce-test)', () => {
  const fixture = (name: string): File => new File([readFileSync(join(__dirname, '../fixtures/bounce-test', `${name}.json`), 'utf8')], `${name}.json`, { type: 'application/json' })

  it('keeps `bounce` from the file to the bench, the wire and the collider', async () => {
    for (const [name, want, spring] of [['bounce-pad-12', 12, false], ['bounce-pad-reflect', 'reflect', false], ['bounce-test-tower', 0, false], ['bounce-springboard-12', 12, true]] as const) {
      const route = await routeImport([fixture(name)])
      expect(route.to).toBe('shards')
      if (route.to !== 'shards') return
      await imp().openFiles(route.files)
      expect(imp().rows.map((r) => r.read)).toEqual(['ok'])
      await imp().start()
      imp().close()
      const stored = mine().find((x) => x.id === `import/${name}`)!
      expect(stored).toBeDefined()
      // On the bench: carried in `extra`, beside `constrain`.
      expect(stored.extra?.bounce).toBe(want === 0 ? undefined : want)
      expect(stored.extra?.constrain).toBe('all')
      expect(bounceOf(stored)).toBe(want)
      expect(springboardOf(stored)).toBe(spring)
      expect((toPayload(stored) as { springboard?: unknown }).springboard).toBe(spring ? true : undefined)
      expect(wallMesh(stored, []).ownSpringboard).toBe(spring)
      // On the wire, as it publishes.
      expect((toPayload(stored) as { bounce?: unknown }).bounce).toBe(want === 0 ? undefined : want)
      // At the collider: its own faces bounce by it.
      expect(wallMesh(stored, []).ownBounce).toBe(want)
    }
  })

  describe('UPDATE keeps the bench bounce (decided 2026-11-10, review of #653)', () => {
    const id = 'maze-kit/forest/rotunda'
    const sentOf = (d: string) => JSON.parse(sent().find((e) => dOf(e) === d)!.content) as { bounce?: unknown; springboard?: unknown }
    async function benchThenUpdate(bench: (s: import('sno-core/shards').ShardModel) => import('sno-core/shards').ShardModel, file: string): Promise<import('sno-core/shards').ShardModel> {
      await openPublishing(kitZip())
      await imp().start()
      imp().close()
      useWorkshop.setState({ shards: mine().map((s) => (s.id === id ? bench(s) : s)) })
      vi.mocked(publishMany).mockClear()
      await openPublishing(kitZip({ 'maze-kit/forest/rotunda.json': file }))
      imp().setDupMode('update')
      await imp().start()
      return mine().find((x) => x.id === id)!
    }

    it('a file that reads as no bounce keeps the bench\'s bounce and springboard, as a pair, on the bench and the wire', async () => {
      const after = await benchThenUpdate((s) => withBounce(s, 12, true), sno('changed', 3))
      expect(after.vertices[1].p).toEqual([3, 0, 0])
      expect(after.extra).toMatchObject({ bounce: 12, springboard: true })
      expect(sentOf(id)).toMatchObject({ bounce: 12, springboard: true })
    })

    it('a malformed bounce is no bounce: the bench\'s pair replaces it, and a stray springboard in the file is not kept beside it', async () => {
      const file = JSON.stringify({ ...JSON.parse(sno('changed', 3)), bounce: 99, springboard: true })
      const after = await benchThenUpdate((s) => withBounce(s, 'reflect'), file)
      expect(bounceOf(after)).toBe('reflect')
      expect(springboardOf(after)).toBe(false)
      expect(after.extra).not.toHaveProperty('springboard')
      expect(sentOf(id).bounce).toBe('reflect')
      expect(sentOf(id).springboard).toBeUndefined()
    })

    it('a valid bounce in the file wins, with the file\'s own springboard: never the bench\'s springboard beside it', async () => {
      const file = JSON.stringify({ ...JSON.parse(sno('changed', 3)), bounce: 6 })
      // The bench's bounce is an edit the file would undo: UPDATE keeps it (lib/importKeep.ts), and OVERWRITE is the press that takes the file.
      const kept = await benchThenUpdate((s) => withBounce(s, 12, true), file)
      expect(bounceOf(kept)).toBe(12)
      expect(rowOf('rotunda')).toMatchObject({ run: 'done', outcome: 'kept', kept: 'edited' })
      await imp().take(rowOf('rotunda').key, 'overwrite')
      expect(rowOf('rotunda')).toMatchObject({ run: 'done', outcome: 'update' })
      const after = mine().find((x) => x.id === id)!
      expect(bounceOf(after)).toBe(6)
      expect(springboardOf(after)).toBe(false)
      expect(sentOf(id).bounce).toBe(6)
      expect(sentOf(id).springboard).toBeUndefined()
      imp().close()
      vi.mocked(publishMany).mockClear()
      await openPublishing(kitZip({ 'maze-kit/forest/rotunda.json': JSON.stringify({ ...JSON.parse(sno('again', 4)), bounce: 'reflect' }) }))
      imp().setDupMode('update')
      await imp().start()
      const again = mine().find((x) => x.id === id)!
      expect(bounceOf(again)).toBe('reflect')
      expect(springboardOf(again)).toBe(false)
    })

    it('a bench with no bounce takes the file as it is', async () => {
      const file = JSON.stringify({ ...JSON.parse(sno('changed', 3)), bounce: 18, springboard: true })
      const after = await benchThenUpdate((s) => s, file)
      expect(bounceOf(after)).toBe(18)
      expect(springboardOf(after)).toBe(true)
      // The bench after that UPDATE bounces 18; turned OFF there, a file without bounce leaves it OFF.
      imp().close()
      const plain = await benchThenUpdate((s) => withBounce(s, 0), sno('plain', 2))
      expect(bounceOf(plain)).toBe(0)
      expect(plain).not.toHaveProperty('extra')
    })
  })

  it('a shard set to bounce in the workshop goes out as its payload and comes back through a zip with both fields, on the bench and the wire', async () => {
    const id0 = useWorkshop.getState().create('Springboard')
    useWorkshop.getState().select(id0)
    useWorkshop.setState({ shards: mine().map((s) => (s.id === id0 ? { ...s, mode: 'solid' as const, vertices: [{ p: [0, 0, 0], c: [1, 1, 1] }, { p: [1, 0, 0], c: [1, 1, 1] }, { p: [0, 0, 1], c: [1, 1, 1] }], faces: [[0, 1, 2]] } : s)) })
    useWorkshop.getState().setBounce(18, true)
    const json = useWorkshop.getState().exportCurrent()!
    const reflect = JSON.stringify({ ...JSON.parse(json), name: 'Reflector', bounce: 'reflect', springboard: undefined })
    useWorkshop.setState({ shards: [], currentId: null })
    await openPublishing(kitZip({ 'maze-kit/pads/springboard.json': json, 'maze-kit/pads/reflector.json': reflect }))
    await imp().start()
    const spring = mine().find((x) => x.id === 'maze-kit/pads/springboard')!
    expect(spring.extra).toMatchObject({ bounce: 18, springboard: true })
    expect(bounceOf(spring)).toBe(18)
    expect(springboardOf(spring)).toBe(true)
    const refl = mine().find((x) => x.id === 'maze-kit/pads/reflector')!
    expect(bounceOf(refl)).toBe('reflect')
    expect(springboardOf(refl)).toBe(false)
    const wire = JSON.parse(sent().find((e) => dOf(e) === 'maze-kit/pads/springboard')!.content) as { bounce?: unknown; springboard?: unknown }
    expect(wire.bounce).toBe(18)
    expect(wire.springboard).toBe(true)
  })
})

describe('a single .sno.json as a phone hands it over (arkinox, 2026-11-28: "operative.sno.json didn\'t import")', () => {
  // The owner's own 296-point shard: v 2, unit 0, solid, constrain opaque, face upright.
  const SUIT = readFileSync(join(__dirname, 'fixtures', 'suit.sno.json'), 'utf8')

  /** Picked, routed and opened as the workshop's picker does it, then imported. */
  async function importAsPicked(file: File): Promise<void> {
    const route = await routeImport([file])
    expect(route).toEqual({ to: 'shards', files: [file] })
    if (route.to !== 'shards') return
    await imp().openFiles(route.files)
    expect(imp().error).toBeNull()
    expect(imp().phase).toBe('review')
    await imp().start()
  }

  for (const type of ['', 'application/json', 'application/octet-stream']) {
    it(`comes in whole as "operative", labelled ${JSON.stringify(type)}`, async () => {
      await importAsPicked(new File([SUIT], 'operative.sno.json', { type }))
      expect(imp().rows.map((r) => [r.name, r.id, r.read, r.run, r.outcome])).toEqual([['operative', 'import/operative.sno', 'ok', 'done', 'new']])
      const s = mine()[0]
      expect(mine()).toHaveLength(1)
      expect([s.name, s.vertices.length, s.mode, s.unit]).toEqual(['operative', 296, 'solid', 0])
      expect(sent()).toHaveLength(0)
    })
  }

  it('comes in when the phone dropped its .json, or every extension, and gave no type', async () => {
    await importAsPicked(new File([SUIT], 'operative.sno', { type: 'application/octet-stream' }))
    expect(mine().map((x) => [x.name, x.vertices.length])).toEqual([['operative', 296]])
    imp().close()
    useWorkshop.setState({ shards: [] })
    await importAsPicked(new File([SUIT], 'operative', { type: '' }))
    expect(mine().map((x) => [x.name, x.vertices.length])).toEqual([['operative', 296]])
  })

  it('a second download, "operative.sno (1).json", is the same shard, and SKIP says so', async () => {
    await importAsPicked(new File([SUIT], 'operative.sno.json'))
    imp().close()
    await imp().openFiles([new File([SUIT], 'operative.sno (1).json')])
    expect(imp().dups[rowOf('operative').key]).toEqual({ in: 'same', id: 'import/operative.sno' })
  })

  it('a zip known only by its first bytes still goes to bulk import, alone', async () => {
    const zip = new File([zipSync({ 'operative.sno.json': strToU8(SUIT) })], 'download', { type: '' })
    expect(await routeImport([zip])).toEqual({ to: 'zip', file: zip })
    await imp().openZip(zip)
    expect(imp().rows.map((r) => [r.name, r.read])).toEqual([['operative', 'ok']])
  })

  it('anything else picked says why it was not imported', async () => {
    expect(await routeImport([new File(['{"hello":"world"}'], 'notes', { type: '' })])).toEqual({ to: 'none', error: NOT_SNO_OR_GLTF })
    expect(await routeImport([new File([SUIT], 'a.sno.json'), new File(['{"x":1}'], 'b', { type: '' })])).toEqual({ to: 'none', error: `b: ${NOT_SNO_OR_GLTF}` })
    // Not JSON and not a zip: IMPORT's 3D reader judges it, and its line says why.
    const photo = new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])], 'photo.jpg', { type: 'image/jpeg' })
    expect((await routeImport([photo])).to).toBe('mesh')
    const res = await importFiles([photo], { fit: 8, unit: 0, palette: BUILT_IN, color: [255, 255, 255] })
    expect(res.ok).toBe(false)
    if (!res.ok) expect(res.error.length).toBeGreaterThan(0)
  })

  it('the workshop says why when it takes no file: a read still going, or no shard open; and says the same words twice', () => {
    const src = readFileSync(join(__dirname, '..', '..', 'workshop', 'Workshop.tsx'), 'utf8')
    const body = src.slice(src.indexOf('const importFromFiles'), src.indexOf('const draggingFiles'))
    expect(body).toContain("if (importing) { say('Still reading the last import. Try again in a moment.'); return }")
    expect(body).toContain("if (!s) { say('Open a shard first, then import into it.'); return }")
    expect(src).toContain('useWorkshop.setState({ notice: null })')
    expect(src).toContain('accept={IMPORT_PICKER_ACCEPT}')
  })
})
