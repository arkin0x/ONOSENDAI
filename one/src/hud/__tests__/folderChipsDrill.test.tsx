/**
 * folderChipsDrill.test.tsx - the folder chips walked one level at a time (hud/FolderChips.tsx; owner, 2026-12-10: "We
 * should only show tabs for top level folders; tapping one hides all tabs and shows the subfolders while filtering the
 * shown shards; a back button on the left side of the folder tabs appears to return up one level ... I have like 80
 * folders"). At the top: ALL and the top folders only. In a folder: back, the folder's name (on), and the folders
 * directly in it; the list shows everything in it and under it. Back is one level up, and from a top folder to ALL. A
 * folder with nothing under it is back and its name. Every picker that filters by folder draws this one component.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { createElement, useState } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { EMPTY_TREE, applyOps, type FolderOp, type FolderTree } from '../../lib/shardFolders'
import { mount, settled, textOf, type Host, type Mounted } from '../../test/elementRoot'
import { FolderChips, folderFilter, folderLevel, inFolder } from '../FolderChips'
import { useShardFolders } from '../../store/useShardFolders'

/**
 * 80 folders: kit-00 .. kit-19 at the top, each with three rooms (60 more), and kit-00's rooms each one deeper
 * (kit-00 / room-0 / nook), so some paths are three deep. A shard in every folder, and one loose at the top.
 */
function bigTree(): { tree: FolderTree; refs: string[] } {
  const ops: FolderOp[] = []
  const refs: string[] = ['loose']
  const pad = (n: number): string => String(n).padStart(2, '0')
  for (let k = 0; k < 20; k += 1) {
    ops.push({ op: 'create', id: `k${k}`, name: `kit-${pad(k)}`, parent: null, at: k })
    ops.push({ op: 'assign', refs: [`s-k${k}`], folder: `k${k}` })
    refs.push(`s-k${k}`)
    for (let r = 0; r < 3; r += 1) {
      ops.push({ op: 'create', id: `k${k}r${r}`, name: `room-${r}`, parent: `k${k}`, at: 100 + k * 3 + r })
      ops.push({ op: 'assign', refs: [`s-k${k}r${r}`], folder: `k${k}r${r}` })
      refs.push(`s-k${k}r${r}`)
    }
  }
  for (let r = 0; r < 3; r += 1) {
    ops.push({ op: 'create', id: `k0r${r}n`, name: 'nook', parent: `k0r${r}`, at: 500 + r })
    ops.push({ op: 'assign', refs: [`s-k0r${r}n`], folder: `k0r${r}n` })
    refs.push(`s-k0r${r}n`)
  }
  return { tree: applyOps(EMPTY_TREE, ops), refs }
}

const BIG = bigTree()

/** A picker holding its chip as a caller does, the chips in the BAG's classes. */
let chosen: string | null = null
function Picker(): JSX.Element {
  const [folder, setFolder] = useState<string | null>(null)
  chosen = folder
  const within = folderFilter(useShardFolders((s) => s.tree), folder)
  return createElement('div', null,
    createElement(FolderChips, { value: folder, onChange: setFolder, rowClass: 'bagshards__chips', chipClass: 'bagshards__chip chamfered' }),
    createElement('ul', null, BIG.refs.filter(within).map((r) => createElement('li', { key: r, 'data-ref': r }))),
  )
}

const chips = (m: Mounted): Host[] => m.all().filter((h) => h.type === 'button' && String(h.props.className).includes('bagshards__chip'))
const words = (m: Mounted): string[] => chips(m).map((h) => (h.props['aria-label'] as string | undefined) ?? textOf(h))
const on = (m: Mounted): string[] => chips(m).filter((h) => h.props['aria-selected'] === true).map(textOf)
const shown = (m: Mounted): string[] => m.all().filter((h) => h.type === 'li').map((h) => String(h.props['data-ref']))
const tap = async (m: Mounted, word: string): Promise<void> => {
  const b = chips(m).find((h) => ((h.props['aria-label'] as string | undefined) ?? textOf(h)) === word)
  if (!b) throw new Error(`no chip ${word}: ${words(m).join(' | ')}`)
  ;(b.props.onClick as () => void)()
  await settled()
}

afterEach(() => { useShardFolders.setState({ tree: EMPTY_TREE, storage: 'loading' }) })

describe('folder chips, a level at a time', () => {
  it('at the top: ALL (on) and the top folders only, with no back', async () => {
    useShardFolders.setState({ tree: BIG.tree, storage: 'memory' })
    const m = await mount(createElement(Picker))
    try {
      const w = words(m)
      expect(w[0]).toBe('ALL')
      expect(w.slice(1)).toEqual(Array.from({ length: 20 }, (_, k) => `kit-${String(k).padStart(2, '0')}`))
      expect(w.some((x) => x.startsWith('Back'))).toBe(false)
      expect(w.some((x) => x.includes('/'))).toBe(false)
      expect(on(m)).toEqual(['ALL'])
      expect(shown(m)).toHaveLength(BIG.refs.length)
    } finally { await m.unmount() }
  })

  it('a folder tapped is gone into: back, its name on, its own folders; the list is it and everything under it', async () => {
    useShardFolders.setState({ tree: BIG.tree, storage: 'memory' })
    const m = await mount(createElement(Picker))
    try {
      await tap(m, 'kit-00')
      expect(words(m)).toEqual(['Back to ALL', 'kit-00', 'room-0', 'room-1', 'room-2'])
      expect(on(m)).toEqual(['kit-00'])
      expect(shown(m).sort()).toEqual(['s-k0', 's-k0r0', 's-k0r0n', 's-k0r1', 's-k0r1n', 's-k0r2', 's-k0r2n'])
      // Two levels in: only that room's folders, and back names the kit.
      await tap(m, 'room-1')
      expect(words(m)).toEqual(['Back to kit-00', 'room-1', 'nook'])
      expect(on(m)).toEqual(['room-1'])
      expect(shown(m).sort()).toEqual(['s-k0r1', 's-k0r1n'])
      // Three deep, a folder with nothing under it: back and its name.
      await tap(m, 'nook')
      expect(words(m)).toEqual(['Back to room-1', 'nook'])
      expect(shown(m)).toEqual(['s-k0r1n'])
      // Back, one level at a time, to ALL.
      await tap(m, 'Back to room-1')
      expect(on(m)).toEqual(['room-1'])
      await tap(m, 'Back to kit-00')
      expect(on(m)).toEqual(['kit-00'])
      await tap(m, 'Back to ALL')
      expect(on(m)).toEqual(['ALL'])
      expect(words(m)).toHaveLength(21)
      expect(shown(m)).toHaveLength(BIG.refs.length)
    } finally { await m.unmount() }
  })

  it('the back chevron and the chip on stand outside the row that scrolls; the folders past them are in it', async () => {
    useShardFolders.setState({ tree: BIG.tree, storage: 'memory' })
    const m = await mount(createElement(Picker))
    try {
      await tap(m, 'kit-03')
      const row = m.all().find((h) => String(h.props.className).includes('folderchips__inside'))!
      expect(String(row.props.className)).toContain('bagshards__chips')
      const inRow = m.all().filter((h) => h.type === 'button').filter((b) => isUnder(m, b, row)).map(textOf)
      expect(inRow).toEqual(['room-0', 'room-1', 'room-2'])
      // A leaf: no scrolling row at all.
      await tap(m, 'room-0')
      expect(m.all().some((h) => String(h.props.className).includes('folderchips__inside'))).toBe(false)
    } finally { await m.unmount() }
  })

  it('a chip whose folder went shows ALL, and filters nothing', () => {
    expect(folderLevel(BIG.tree, 'gone').here).toBeNull()
    expect(folderLevel(BIG.tree, 'gone').up).toBeUndefined()
    expect(inFolder(BIG.tree, 's-k5', 'gone')).toBe(true)
    expect(inFolder(BIG.tree, 'loose', 'k5')).toBe(false)
    expect(inFolder(BIG.tree, 's-k5r2', 'k5')).toBe(true)
  })

  it('stays quick with 80 folders and a thousand shards: the tree is walked once per chip, never per shard', () => {
    const refs = Array.from({ length: 1000 }, (_, i) => BIG.refs[i % BIG.refs.length])
    // Counted, not timed: every folder read while filtering goes through tree.folders, so a proxy counts the reads.
    let reads = 0
    const counted: FolderTree = { ...BIG.tree, folders: new Proxy(BIG.tree.folders, { get: (t, k) => { reads += 1; return Reflect.get(t, k) } }) }
    for (const id of [null, 'k0', 'k0r1', 'k0r1n', 'k7']) {
      const within = folderFilter(counted, id)
      const before = reads
      refs.filter(within)
      // Per shard: one look at its folder (folderOf) and a set; never a walk up the tree.
      expect(reads - before).toBeLessThanOrEqual(refs.length)
    }
    expect(reads).toBeLessThan(refs.length * 5 + 1000)
  })

  it('back stands just outside the tab list, and a step in or out puts focus on back, or on ALL at the top', async () => {
    useShardFolders.setState({ tree: BIG.tree, storage: 'memory' })
    const m = await mount(createElement(Picker))
    const focused: string[] = []
    const watch = (): void => {
      for (const b of chips(m)) (b as unknown as { focus: () => void }).focus = () => { focused.push((b.props['aria-label'] as string | undefined) ?? textOf(b)) }
    }
    try {
      await tap(m, 'kit-02')
      const list = m.all().find((h) => h.props.role === 'tablist')!
      const back = chips(m).find((h) => String(h.props.className).includes('folderchips__back'))!
      expect(isUnder(m, back, list)).toBe(false)
      expect(chips(m).filter((h) => h.props.role === 'tab').every((h) => isUnder(m, h, list))).toBe(true)
      watch()
      await tap(m, 'room-1')
      watch()
      expect(focused.at(-1)).toBe('Back to kit-02')
      await tap(m, 'Back to kit-02')
      watch()
      await tap(m, 'Back to ALL')
      expect(focused.at(-1)).toBe('ALL')
      // The chip already on moves nothing, and takes nothing.
      const n = focused.length
      await tap(m, 'ALL')
      expect(focused.length).toBe(n)
    } finally { await m.unmount() }
  })

  it('a folder chosen that is deleted puts the caller back on ALL', async () => {
    useShardFolders.setState({ tree: BIG.tree, storage: 'memory' })
    const m = await mount(createElement(Picker))
    try {
      await tap(m, 'kit-04')
      expect(on(m)).toEqual(['kit-04'])
      useShardFolders.setState({ tree: applyOps(BIG.tree, [{ op: 'delete', id: 'k4', confirmed: true }]) })
      await settled()
      expect(on(m)).toEqual(['ALL'])
      expect(chosen).toBeNull()
    } finally { await m.unmount() }
  })
})

/** Every .tsx under src, tests left out. */
function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f)
    if (statSync(p).isDirectory()) return f === '__tests__' ? [] : sources(p)
    return p.endsWith('.tsx') ? [p] : []
  })
}

describe('one folder row everywhere', () => {
  it('every picker that filters by folder draws FolderChips, and no file writes folder paths into chips of its own', () => {
    const files = sources(join(__dirname, '..', '..'))
    const users = files.filter((p) => readFileSync(p, 'utf8').includes('<FolderChips')).map((p) => p.slice(p.indexOf('src')))
    expect(users.sort()).toEqual(['src/hud/blueprint/BlueprintTool.tsx', 'src/terrain/BagShards.tsx'])
    for (const p of files) {
      if (p.endsWith('FolderChips.tsx')) continue
      expect([p, /pathOf\([^)]*\)\.join\(' \/ '\)/.test(readFileSync(p, 'utf8'))]).toEqual([p, false])
    }
  })
})

function isUnder(m: Mounted, node: Host, parent: Host): boolean {
  const walk = (h: Host): boolean => (h.children ?? []).some((c) => typeof c !== 'string' && (c === node || walk(c as Host)))
  void m
  return walk(parent)
}
