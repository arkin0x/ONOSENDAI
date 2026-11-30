/**
 * shardZip.test.ts - what bulk import makes of a zip's directory.
 *
 * What these prove: a path becomes folders and a name with `..`, roots and
 * drive letters refused, dotfiles and __MACOSX skipped as hidden, control
 * and direction-override characters gone and segments cut to a shard name's
 * length; only .json SNO objects and the 3D files IMPORT reads become rows,
 * everything else is listed as skipped with its reason; an OBJ's MTL and a
 * glTF's .bin travel with the models in their folder; the size, count and
 * depth limits mark rows before a byte is read; and duplicate matching finds
 * your namesakes (in a folder when folders exist), an earlier row of the
 * zip before them, and turns SKIP, COPY and UPDATE into one action per row.
 * IMPORT's picker takes any file; a .json is known by name or type, a file
 * known by neither is looked inside, and only a real zip is read as one.
 * A .sno.json is named without its .sno.
 */
import { describe, expect, it } from 'vitest'
import type { ZipEntry } from '../zipRead'
import { IMPORT_ACCEPT } from 'sno-core/importFile'
import {
  NAME_MAX, ZIP_MAX_DEPTH, ZIP_MAX_ENTRY_BYTES, ZIP_MAX_SHARDS, ZIP_MAX_TOTAL_BYTES,
  IMPORT_PICKER_ACCEPT, PLACEHOLDER_PUBKEY, ZIP_TYPES, blockedRows, cleanSegment, hasPlaceholders, offlinePicture, withoutPlaceholderHints, companionsFor, copyName, dupAction, dupKey, findDups, nameOf, planZip, refTargets, resolveRefs, splitPath, unresolved, isZipFile, isJsonFile, isUnknownFile,
} from '../shardZip'

let nextIndex = 0
const entry = (name: string, size = 100, extra: Partial<ZipEntry> = {}): ZipEntry =>
  ({ index: nextIndex++, name, dir: name.endsWith('/'), method: 8, encrypted: false, compressedSize: size, size, offset: 0, crc: 0, ...extra })

describe('splitPath', () => {
  it('splits folders from the file, dropping empty and dot segments and reading backslashes', () => {
    expect(splitPath('alpha-kit/forest/hall-straight.json')).toEqual({ ok: true, folder: ['alpha-kit', 'forest'], file: 'hall-straight.json' })
    expect(splitPath('alpha-kit//./forest\\tee.ply')).toEqual({ ok: true, folder: ['alpha-kit', 'forest'], file: 'tee.ply' })
    expect(splitPath('cube.ply')).toEqual({ ok: true, folder: [], file: 'cube.ply' })
  })

  it('refuses paths that climb out or start at a root or a drive', () => {
    for (const p of ['../evil.json', 'kit/../../evil.json', '/etc/evil.json', '\\evil.json', 'C:\\evil.json', 'c:evil.json']) {
      expect(splitPath(p)).toEqual({ ok: false, reason: 'unsafe' })
    }
  })

  it('skips dotfiles, dot-folders and the __MACOSX tree as hidden', () => {
    for (const p of ['.DS_Store', 'kit/.hidden.json', '.git/config.json', '__MACOSX/kit/._a.json', 'kit/__MACOSX/a.json']) {
      expect(splitPath(p)).toEqual({ ok: false, reason: 'hidden' })
    }
  })

  it('judges a dotfile after cleaning too, so a stripped character cannot hide one', () => {
    expect(splitPath(`${String.fromCharCode(0x202e)}.secret/x.json`)).toEqual({ ok: false, reason: 'hidden' })
    expect(splitPath(`kit/${String.fromCharCode(0x061c)}.env.json`)).toEqual({ ok: false, reason: 'hidden' })
  })

  it('removes control and direction-override characters, and refuses a segment that is nothing after', () => {
    expect(splitPath('kit/ha\u0000ll\u202e.json')).toEqual({ ok: true, folder: ['kit'], file: 'hall.json' })
    expect(splitPath('kit/\u0007/a.json')).toEqual({ ok: false, reason: 'unsafe' })
    expect(splitPath('kit/.\u200e./a.json')).toEqual({ ok: false, reason: 'hidden' })
    expect(splitPath('kit/\u200e..\u200f/a.json')).toEqual({ ok: false, reason: 'unsafe' })
  })

  it('refuses a path more folders deep than the limit', () => {
    const deep = `${Array.from({ length: ZIP_MAX_DEPTH + 1 }, (_, i) => `f${i}`).join('/')}/a.json`
    expect(splitPath(deep)).toEqual({ ok: false, reason: 'deep' })
    const ok = `${Array.from({ length: ZIP_MAX_DEPTH }, (_, i) => `f${i}`).join('/')}/a.json`
    expect(splitPath(ok).ok).toBe(true)
  })
})

describe('names', () => {
  it('names a shard after its file, without the extension, cut to the name limit', () => {
    expect(nameOf('hall-straight.json')).toBe('hall-straight')
    expect(nameOf('plug.wall.arch.ply')).toBe('plug.wall.arch')
    expect(nameOf('  spaced  .ply')).toBe('spaced')
    expect(nameOf(`${'x'.repeat(100)}.ply`)).toHaveLength(NAME_MAX)
    expect(cleanSegment(` a\u0001b `)).toBe('ab')
  })

  it('names a copy as the workshop does, within the limit', () => {
    expect(copyName('hall')).toBe('hall copy')
    expect(copyName('x'.repeat(64))).toHaveLength(NAME_MAX)
  })
})

describe('planZip', () => {
  it('names a .sno.json without its .sno, and keeps its id as it was', () => {
    const plan = planZip([entry('kit/operative.sno.json'), entry('kit/Hall.SNO.JSON'), entry('kit/plain.json'), entry('kit/mesh.sno.ply')], 'kit.zip')
    expect(plan.rows.map((r) => [r.name, r.id])).toEqual([
      ['operative', 'kit/operative.sno'],
      ['Hall', 'kit/Hall.SNO'],
      ['plain', 'kit/plain'],
      ['mesh.sno', 'kit/mesh.sno'],
    ])
  })

  it('makes rows of SNO objects and 3D files, skips the rest with reasons, and ignores folders', () => {
    const plan = planZip([
      entry('alpha-kit/'),
      entry('alpha-kit/forest/'),
      entry('alpha-kit/forest/hall-straight.json'),
      entry('alpha-kit/forest/rotunda.PLY'),
      entry('alpha-kit/shared/plug.stl'),
      entry('alpha-kit/README.txt'),
      entry('alpha-kit/renders/hall.png'),
      entry('alpha-kit/.DS_Store'),
      entry('__MACOSX/alpha-kit/._hall-straight.json'),
      entry('../escape.json'),
    ])
    expect(plan.rows.map((r) => [r.path, r.name, r.folder, r.kind])).toEqual([
      ['alpha-kit/forest/hall-straight.json', 'hall-straight', ['alpha-kit', 'forest'], 'sno'],
      ['alpha-kit/forest/rotunda.PLY', 'rotunda', ['alpha-kit', 'forest'], 'mesh'],
      ['alpha-kit/shared/plug.stl', 'plug', ['alpha-kit', 'shared'], 'mesh'],
    ])
    expect(plan.skipped).toEqual([
      { path: 'alpha-kit/README.txt', reason: 'Not a shard file' },
      { path: 'alpha-kit/renders/hall.png', reason: 'Not a shard file' },
      { path: 'alpha-kit/.DS_Store', reason: 'Hidden file' },
      { path: '__MACOSX/alpha-kit/._hall-straight.json', reason: 'Hidden file' },
      { path: '../escape.json', reason: 'Unsafe path' },
    ])
  })

  it('keeps MTL and .bin files by folder for the OBJ and glTF models there, and skips one with no such model', () => {
    const plan = planZip([entry('a/chair.obj'), entry('a/Chair.MTL'), entry('b/lamp.gltf'), entry('b/lamp.bin'), entry('c/orphan.mtl'), entry('c/box.ply')])
    expect(plan.companions.a.map((c) => [c.file, c.match])).toEqual([['Chair.MTL', 'chair.mtl']])
    expect(plan.companions.b.map((c) => c.file)).toEqual(['lamp.bin'])
    expect(plan.skipped).toEqual([{ path: 'c/orphan.mtl', reason: 'Not a shard file' }])
    // Keys are directory places, unique even for two entries with one name.
    const twice = planZip([entry('k/x.json'), entry('k/x.json')])
    expect(new Set(twice.rows.map((r) => r.key)).size).toBe(2)
  })

  it('reads only the companions a model names, once each, else the one sharing its base name', () => {
    const c = (key: string, file: string, size = 10) => ({ key, file, match: file.toLowerCase(), size })
    const here = [
      c('1', 'materials.mtl'), c('2', 'materials.mtl'), c('3', 'chair.mtl'), c('4', 'Tri.bin'), c('5', 'my tri.bin'),
      ...Array.from({ length: 500 }, (_, i) => c(`x${i}`, `alias${i}.mtl`, 50 * 1024 * 1024)),
    ]
    // A glTF's URIs are matched as its reader decodes them, case aside.
    expect(companionsFor('Tri.gltf', ['Tri.bin'], here).map((x) => x.file)).toEqual(['Tri.bin'])
    expect(companionsFor('a.gltf', ['my%20tri.bin'], here).map((x) => x.file)).toEqual(['my tri.bin'])
    expect(companionsFor('a.gltf', ['%E0%A4%A.bin'], here)).toEqual([])
    expect(companionsFor('chair.obj', ['materials.mtl', 'MATERIALS.mtl', 'sub\\materials.mtl'], here).map((c) => c.key)).toEqual(['1'])
    expect(companionsFor('chair.obj', [], here).map((c) => c.key)).toEqual(['3'])
    expect(companionsFor('stool.obj', [], here)).toEqual([])
    expect(companionsFor('lamp.gltf', ['missing.bin'], here)).toEqual([])
  })

  it('marks rows over the per-file and per-zip size limits, encrypted ones and unknown compression, before reading', () => {
    const half = Math.floor(ZIP_MAX_TOTAL_BYTES / 2) - 10
    const plan = planZip([
      entry('big.ply', ZIP_MAX_ENTRY_BYTES + 1),
      entry('lock.json', 10, { encrypted: true }),
      entry('odd.json', 10, { method: 14 }),
      ...Array.from({ length: 6 }, (_, i) => entry(`part${i}.ply`, Math.min(half, ZIP_MAX_ENTRY_BYTES))),
    ])
    expect(plan.rows[0].error).toMatch(/Over 50 MB/)
    expect(plan.rows[1].error).toBe('Encrypted')
    expect(plan.rows[2].error).toMatch(/Compressed/)
    const parts = plan.rows.slice(3)
    const fit = Math.floor(ZIP_MAX_TOTAL_BYTES / Math.min(half, ZIP_MAX_ENTRY_BYTES))
    expect(parts.filter((r) => !r.error)).toHaveLength(fit)
    expect(parts.slice(fit).every((r) => /for the zip/.test(r.error ?? ''))).toBe(true)
  })

  it('takes at most the shard limit, lists the rest as skipped and counts them (the store refuses such a zip)', () => {
    const plan = planZip(Array.from({ length: ZIP_MAX_SHARDS + 3 }, (_, i) => entry(`s${i}.json`)))
    expect(plan.rows).toHaveLength(ZIP_MAX_SHARDS)
    expect(plan.over).toBe(3)
    expect(plan.skipped).toHaveLength(3)
    expect(plan.skipped[0].reason).toBe('Past 5,000 shards')
  })

  it('takes a kit past 500 in one folder, and several such kits in one zip', () => {
    const big = planZip(Array.from({ length: 600 }, (_, i) => entry(`alpha-kit/room/p${i}.json`)))
    expect(big.rows).toHaveLength(600)
    expect(big.over).toBe(0)
    const all = planZip([...Array.from({ length: 600 }, (_, i) => entry(`alpha-kit/p${i}.json`)), ...Array.from({ length: 400 }, (_, i) => entry(`beta-kit/q${i}.json`))])
    expect(all.rows).toHaveLength(1000)
    expect(all.rows.every((r) => !r.error)).toBe(true)
  })

  it('never opens a zip inside the zip', () => {
    const plan = planZip([entry('alpha-kit/a.json'), entry('alpha-kit/more.zip'), entry('beta-kit/LOUD.ZIP')])
    expect(plan.rows.map((r) => r.path)).toEqual(['alpha-kit/a.json'])
    expect(plan.skipped).toEqual([{ path: 'alpha-kit/more.zip', reason: 'A zip inside the zip' }, { path: 'beta-kit/LOUD.ZIP', reason: 'A zip inside the zip' }])
  })
})

describe('ids and references', () => {
  it('ids are paths without the extension under the kit folder, or under the zip name when files sit at the top', () => {
    const kit = planZip([entry('alpha-kit/forest/hall-straight.json'), entry('alpha-kit/shared/plug.ply')], 'whatever.zip')
    expect(kit.kits).toEqual(['alpha-kit'])
    expect(kit.rows.map((r) => r.id)).toEqual(['alpha-kit/forest/hall-straight', 'alpha-kit/shared/plug'])
    const loose = planZip([entry('hall.json'), entry('sub/tee.json')], 'My Kit.zip')
    expect(loose.kits).toEqual(['My Kit'])
    expect(loose.rows.map((r) => r.id)).toEqual(['My Kit/hall', 'My Kit/sub/tee'])
    // A second download keeps the kit.
    expect(planZip([entry('hall.json')], 'My Kit (1).zip').rows[0].id).toBe('My Kit/hall')
    // Several top folders: each is a kit, and each id its path, as a zip of that folder alone gives it.
    const two = planZip([entry('a/x.json'), entry('b/y.json')], 'pair.zip')
    expect(two.kits).toEqual(['a', 'b'])
    expect(two.rows.map((r) => r.id)).toEqual(['a/x', 'b/y'])
    // A file at the top beside folders: the zip's name in front of every id, as before.
    const mixed = planZip([entry('top.json'), entry('a/x.json'), entry('b/y.json')], 'pair.zip')
    expect(mixed.kits).toEqual(['pair'])
    expect(mixed.rows.map((r) => r.id)).toEqual(['pair/top', 'pair/a/x', 'pair/b/y'])
  })

  // Fixtures of every shape a zip came in before several kits could share one: the ids are the ones
  // these zips were given before 2026-11-28, written out, so a change to naming cannot pass unseen.
  it('names every earlier zip shape exactly as before', () => {
    const cases: Array<[string, string[], string[]]> = [
      ['alpha-kit.zip', ['alpha-kit/room/hall.json', 'alpha-kit/room/hall-end.ply', 'alpha-kit/deep/a/b/c.obj', 'alpha-kit/top.json'], ['alpha-kit/room/hall', 'alpha-kit/room/hall-end', 'alpha-kit/deep/a/b/c', 'alpha-kit/top']],
      ['renamed (2).zip', ['alpha-kit/room/hall.json'], ['alpha-kit/room/hall']],
      ['Flat Kit (1).zip', ['one.json', 'two.ply'], ['Flat Kit/one', 'Flat Kit/two']],
      ['mixed.zip', ['one.json', 'sub/two.json'], ['mixed/one', 'mixed/sub/two']],
      ['import.zip', ['blue-chicken.json'], ['import/blue-chicken']],
      ['odd:name.zip', ['x.json'], ['odd-name/x']],
    ]
    for (const [zip, paths, ids] of cases) expect(planZip(paths.map((p) => entry(p)), zip).rows.map((r) => r.id)).toEqual(ids)
  })

  it('a zip of several kits names each piece as a zip of its kit alone does, and its references resolve the same, within and across kits', () => {
    const kits: Record<string, string[]> = {
      'alpha-kit': ['alpha-kit/room/hall.json', 'alpha-kit/room/door.ply', 'alpha-kit/set.json'],
      'beta-kit': ['beta-kit/hill.json', 'beta-kit/far/tree.json'],
      'gamma-kit': ['gamma-kit/a/b/arch.json'],
    }
    const alone = new Map<string, string>()
    for (const [name, paths] of Object.entries(kits)) for (const r of planZip(paths.map((p) => entry(p)), `${name}.zip`).rows) alone.set(r.path, r.id)
    const all = planZip(Object.values(kits).flat().map((p) => entry(p)), 'ALL.zip')
    expect(all.kits).toEqual(['alpha-kit', 'beta-kit', 'gamma-kit'])
    expect(all.rows.map((r) => [r.path, r.id])).toEqual([...alone.entries()])
    const me = 'a'.repeat(64)
    const ref = (d: string): ['a', string] => ['a', `33331:${PLACEHOLDER_PUBKEY}:${d}`]
    const refs = [ref('alpha-kit/room/hall'), ref('beta-kit/far/tree'), ref('gamma-kit/a/b/arch')]
    const want = [['a', `33331:${me}:alpha-kit/room/hall`], ['a', `33331:${me}:beta-kit/far/tree`], ['a', `33331:${me}:gamma-kit/a/b/arch`]]
    expect(resolveRefs(refs, refTargets(all.rows), me)).toEqual(want)
    expect(unresolved(refs, refTargets(all.rows))).toEqual([])
    // Within one kit, exactly as its own zip resolves it.
    const alpha = planZip(kits['alpha-kit'].map((p) => entry(p)), 'alpha-kit.zip')
    expect(resolveRefs([refs[0]], refTargets(alpha.rows), me)).toEqual(resolveRefs([refs[0]], refTargets(all.rows), me))
  })

  it('a piece of any of the zip\'s kits is never a name match', () => {
    const rows = [{ key: '1', id: 'beta-kit/hill', name: 'hill', folder: ['beta-kit'], error: null }]
    const mine = [{ id: 'alpha-kit/hill', name: 'hill', folder: null }]
    expect(findDups(rows, mine, false, ['alpha-kit', 'beta-kit']).get('1')).toBeNull()
    expect(findDups(rows, mine, false, ['beta-kit']).get('1')).toEqual({ in: 'name', ids: ['alpha-kit/hill'] })
  })

  it('a colon in a path is an error, since the id is an address part', () => {
    const plan = planZip([entry('kit/a:b.json')], 'k.zip')
    expect(plan.rows[0].error).toBe('A colon in its path')
  })

  it('points a kit-internal reference at the importer\'s piece, by id or by path in the zip, and leaves others alone', () => {
    const plan = planZip([entry('alpha-kit/forest/room.json'), entry('alpha-kit/forest/water-high.json')], 'k.zip')
    const targets = refTargets(plan.rows)
    const me = 'a'.repeat(64)
    const other = `33331:${'b'.repeat(64)}:theirs`
    const refs: Array<['a' | 'e', string, string?]> = [
      ['a', `33331:${PLACEHOLDER_PUBKEY}:alpha-kit/forest/room`],
      ['a', `33331:${PLACEHOLDER_PUBKEY}:alpha-kit/forest/water-high`, 'wss://hint'],
      ['a', other],
    ]
    expect(resolveRefs(refs, targets, me)).toEqual([
      ['a', `33331:${me}:alpha-kit/forest/room`],
      // The kit's relay hint is not the importer's relay: dropped.
      ['a', `33331:${me}:alpha-kit/forest/water-high`],
      ['a', other],
    ])
    expect(unresolved(refs, targets)).toEqual([])
    expect(unresolved([['a', `33331:${PLACEHOLDER_PUBKEY}:alpha-kit/hall-straight`]], targets)).toEqual(['alpha-kit/hall-straight'])
    // At the top of a zip, a reference may name the path without the zip-name prefix.
    const loose = planZip([entry('room.json')], 'k.zip')
    expect(resolveRefs([['a', `33331:${PLACEHOLDER_PUBKEY}:room`]], refTargets(loose.rows), me)).toEqual([['a', `33331:${me}:k/room`]])
  })
})

describe('review pictures reach no relay about the kit', () => {
  const P = (d: string, hint?: string) => (hint ? ['a', `33331:${PLACEHOLDER_PUBKEY}:${d}`, hint] : ['a', `33331:${PLACEHOLDER_PUBKEY}:${d}`])
  const other = ['a', `33331:${'b'.repeat(64)}:theirs`, 'wss://theirs.example']

  it('leaves out kit-internal parts and refs, renumbering the rest; the same object when there are none', () => {
    const join = { name: 'j', refs: [P('k/a3', 'wss://tracker.example'), other, P('k/a2')], parts: [{ ref: 0, at: 1 }, { ref: 1, at: 2 }, { ref: 2, at: 3 }, { ref: 1, at: 4 }] }
    // Someone else's object stays, without the host the zip chose for it.
    expect(offlinePicture(join)).toEqual({ name: 'j', refs: [other.slice(0, 2)], parts: [{ ref: 0, at: 2 }, { ref: 0, at: 4 }] })
    const only = { name: 'k', refs: [P('k/a3')], parts: [{ ref: 0 }] }
    expect(offlinePicture(only)).toEqual({ name: 'k' })
    const hinted = { name: 'h', refs: [other], parts: [{ ref: 0 }] }
    expect(offlinePicture(hinted)).toEqual({ name: 'h', refs: [other.slice(0, 2)], parts: [{ ref: 0 }] })
    const plain = { name: 'p', refs: [other.slice(0, 2)], parts: [{ ref: 0 }] }
    expect(offlinePicture(plain)).toBe(plain)
  })

  it('drops a kit\'s relay hint, never anyone else\'s', () => {
    expect(withoutPlaceholderHints([P('k/a3', 'wss://tracker.example'), other])).toEqual([P('k/a3'), other])
  })
})

describe('pieces that will not exist', () => {
  it('leaves out a row placing a piece that is not coming in, and any row placing that row, until nothing changes', () => {
    const P = (d: string) => ['a', `33331:${PLACEHOLDER_PUBKEY}:${d}`]
    const rows = [
      { key: '1', id: 'k/a1', refs: [P('k/a2')] },
      { key: '2', id: 'k/a2', refs: [P('k/a3')] },
      { key: '3', id: 'k/a3' },
      { key: '4', id: 'k/a5', refs: [P('k/a4')] },
    ]
    const targets = new Map([['k/a1', 'k/a1'], ['k/a2', 'k/a2'], ['k/a3', 'k/a3'], ['k/a4', 'k/a4']])
    // The door is unticked: the room cannot come in, so neither can the piece placing it. k/a4 is already yours.
    const out = blockedRows(rows, targets, new Set(['k/a4']), new Set(['k/a1', 'k/a2', 'k/a5']))
    expect([...out]).toEqual([['2', 'k/a3'], ['1', 'k/a2']])
    expect(hasPlaceholders(rows[0].refs)).toBe(true)
    expect(hasPlaceholders([['a', `33331:${'b'.repeat(64)}:x`]])).toBe(false)
  })
})

describe('duplicates', () => {
  const row = (key: string, id: string, name: string, folder: string[]) => ({ key, id, name, folder, error: null as string | null })
  const rows = [
    row('1', 'kit/forest/hall', 'hall', ['kit', 'forest']),
    row('2', 'kit/cistern/hall', 'Hall', ['kit', 'cistern']),
    row('3', 'kit/forest/tee', 'tee', ['kit', 'forest']),
    { ...row('4', 'kit/forest/bad', 'bad', ['kit', 'forest']), error: 'Not an SNO object.' },
    row('5', 'kit/forest/hall', 'hall', ['kit', 'forest']),
  ]

  it('a shard with the row\'s id is the same piece; an unrelated one with its name is a name match; a kit\'s own pieces never clash by name', () => {
    const mine = [
      { id: 'kit/forest/hall', name: 'hall', folder: null },
      { id: 'uuid-1', name: 'tee ', folder: null },
      { id: 'uuid-2', name: 'bad', folder: null },
    ]
    const d = findDups(rows, mine, false, 'kit')
    expect(d.get('1')).toEqual({ in: 'same', id: 'kit/forest/hall' })
    // The cistern hall shares a name only with a piece of the same kit.
    expect(d.get('2')).toBeNull()
    expect(d.get('3')).toEqual({ in: 'name', ids: ['uuid-1'] })
    expect(d.get('4')).toBeNull()
    expect(d.get('5')).toEqual({ in: 'zip', first: '1' })
    // An address your relays hold, with no shard of it here.
    expect(findDups(rows, [], false, 'kit', new Set(['kit/forest/tee'])).get('3')).toEqual({ in: 'published', id: 'kit/forest/tee' })
  })

  it('with folders, a name is taken only in its own folder', () => {
    const mine = [{ id: 'u1', name: 'hall', folder: ['kit', 'forest'] }, { id: 'u2', name: 'tee', folder: ['elsewhere'] }]
    const d = findDups(rows.slice(0, 3), mine, true, 'other')
    expect(d.get('1')).toEqual({ in: 'name', ids: ['u1'] })
    expect(d.get('2')).toBeNull()
    expect(d.get('3')).toBeNull()
    expect(dupKey('A', ['K'], true)).toBe(dupKey('a', ['k'], true))
  })

  it('turns each mode into one action, and never replaces an unrelated shard', () => {
    const same = { in: 'same' as const, id: 'kit/x' }
    const name = { in: 'name' as const, ids: ['u1'] }
    const zip = { in: 'zip' as const, first: '1' }
    expect(dupAction(null, 'skip')).toEqual({ act: 'new', copyName: false })
    for (const d of [same, name, zip]) expect(dupAction(d, 'skip')).toEqual({ act: 'skip' })
    expect(dupAction(same, 'update')).toEqual({ act: 'update', id: 'kit/x' })
    expect(dupAction(same, 'copy')).toEqual({ act: 'copy' })
    expect(dupAction(name, 'update')).toEqual({ act: 'new', copyName: true })
    expect(dupAction(name, 'copy')).toEqual({ act: 'new', copyName: true })
    expect(dupAction(zip, 'update')).toEqual({ act: 'skip' })
    expect(dupAction(zip, 'copy')).toEqual({ act: 'copy' })
    const pub = { in: 'published' as const, id: 'kit/x' }
    expect(dupAction(pub, 'skip')).toEqual({ act: 'skip' })
    expect(dupAction(pub, 'update')).toEqual({ act: 'new', copyName: false })
    expect(dupAction(pub, 'copy')).toEqual({ act: 'copy' })
  })
})

describe("IMPORT's picker", () => {
  it('takes any file, so a phone never greys out a .json it labelled octet-stream or nothing (arkinox, 2026-11-28)', () => {
    expect(IMPORT_PICKER_ACCEPT).toBe('*/*')
  })

  it('knows a .json by its name or its type', () => {
    expect(isJsonFile({ name: 'blue-chicken.json', type: '' })).toBe(true)
    expect(isJsonFile({ name: 'Blue-Chicken.JSON', type: '' })).toBe(true)
    expect(isJsonFile({ name: 'operative.sno.json', type: 'application/octet-stream' })).toBe(true)
    expect(isJsonFile({ name: 'blue-chicken', type: 'application/json' })).toBe(true)
    expect(isJsonFile({ name: 'scene.gltf', type: 'model/gltf+json' })).toBe(false)
    expect(isJsonFile({ name: 'kit.zip', type: 'application/zip' })).toBe(false)
  })

  it('looks inside a file it knows by neither name nor type, and never inside a 3D file, a zip or a .json', () => {
    for (const name of ['operative', 'operative.sno', 'shard.txt', 'download']) expect(isUnknownFile({ name, type: '' })).toBe(true)
    expect(isUnknownFile({ name: 'operative.sno', type: 'application/octet-stream' })).toBe(true)
    for (const ext of IMPORT_ACCEPT.split(',')) expect(isUnknownFile({ name: `cube${ext}`, type: '' })).toBe(false)
    expect(isUnknownFile({ name: 'operative.sno.json', type: '' })).toBe(false)
    expect(isUnknownFile({ name: 'kit.zip', type: '' })).toBe(false)
    expect(isUnknownFile({ name: 'kit', type: 'application/zip' })).toBe(false)
  })

  it('reads as a zip any file the picker let through as one, and no 3D file', () => {
    for (const type of ZIP_TYPES) expect(isZipFile({ name: 'kit', type })).toBe(true)
    expect(isZipFile({ name: 'kit', type: 'multipart/x-zip' })).toBe(true)
    expect(isZipFile({ name: 'Alpha-Kit.ZIP', type: '' })).toBe(true)
    expect(isZipFile({ name: 'cube.ply', type: '' })).toBe(false)
    expect(isZipFile({ name: 'cube.glb', type: 'model/gltf-binary' })).toBe(false)
    expect(isZipFile({ name: 'scene.bin', type: 'application/octet-stream' })).toBe(false)
    // Zip containers that are one 3D object, not a kit.
    expect(isZipFile({ name: 'room.usdz', type: 'model/vnd.usdz+zip' })).toBe(false)
    expect(isZipFile({ name: 'part.3mf', type: 'application/vnd.ms-package.3dmanufacturing-3dmodel+xml' })).toBe(false)
  })
})
