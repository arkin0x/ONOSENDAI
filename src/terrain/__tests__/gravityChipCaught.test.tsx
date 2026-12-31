/**
 * gravityChipCaught.test.tsx - the chip beside the hotbar with a mouse
 * (terrain/TerrainView.tsx GravityChip): GRAVITY as ever, and CAUGHT while
 * Mossweave has you (owner, 2026-12-25), when a click lets go and leaves
 * gravity on.
 */
import { beforeEach, expect, it, vi } from 'vitest'
import { createElement } from 'react'

vi.hoisted(() => {
  const m = new Map<string, string>()
  ;(globalThis as { localStorage?: Storage }).localStorage = {
    get length() { return m.size },
    clear: () => m.clear(),
    getItem: (k: string) => m.get(k) ?? null,
    key: (i: number) => [...m.keys()][i] ?? null,
    removeItem: (k: string) => { m.delete(k) },
    setItem: (k: string, v: string) => { m.set(k, String(v)) },
  }
})
vi.mock('../../lib/workers', () => ({ postProof: vi.fn(), cancelProof: vi.fn(), setProofHandler: vi.fn() }))
const moss = vi.hoisted(() => ({ let: 0 }))
vi.mock('../../store/mossCaught', async () => {
  const { create } = await import('zustand')
  const useMossCaught = create<{ caught: boolean }>(() => ({ caught: false }))
  return { useMossCaught, mossLetGo: () => { if (!useMossCaught.getState().caught) return false; moss.let++; useMossCaught.setState({ caught: false }); return true }, mossCaughtFrame: () => {}, resetMossCaught: () => {} }
})

import { mount, settled, textOf, type Host } from '../../test/elementRoot'
import { GravityChip } from '../TerrainView'
import { useMossCaught } from '../../store/mossCaught'
import { useWalk } from '../../store/useWalk'
import { setMossWallsForTest } from '../../lib/materials/mossWalls'

const chip = (m: { all: () => Host[] }): Host => m.all().find((h) => String(h.props.className ?? '').split(' ').includes('terrain-gravity'))!
/** The chip's word, without its key (Z). */
const word = (h: Host): string => textOf(h).replace(/Z$/, '')

beforeEach(() => {
  moss.let = 0
  useMossCaught.setState({ caught: false })
  useWalk.setState({ gravity: true })
  setMossWallsForTest(false)
})

it('reads GRAVITY, and CAUGHT while Mossweave has you; a click on CAUGHT lets go and gravity stays on; the next click is gravity\'s own', async () => {
  const m = await mount(createElement(GravityChip))
  expect([word(chip(m)), chip(m).props.title]).toEqual(['GRAVITY', 'Gravity (Z)'])
  useMossCaught.setState({ caught: true })
  await settled()
  expect([word(chip(m)), chip(m).props.title, chip(m).props['aria-pressed']]).toEqual(['CAUGHT', 'Mossweave has you. Click to let go (Z)', true])
  ;(chip(m).props.onClick as (e: unknown) => void)({ currentTarget: { blur: () => {} } })
  await settled()
  expect([moss.let, useWalk.getState().gravity, word(chip(m))]).toEqual([1, true, 'GRAVITY'])
  ;(chip(m).props.onClick as (e: unknown) => void)({ currentTarget: { blur: () => {} } })
  expect([moss.let, useWalk.getState().gravity]).toEqual([1, false])
  await m.unmount()
})

it('never CAUGHT with gravity off', async () => {
  useWalk.setState({ gravity: false })
  useMossCaught.setState({ caught: true })
  const m = await mount(createElement(GravityChip))
  expect(word(chip(m))).toBe('GRAVITY')
  await m.unmount()
})

/** The vines laid in the chip (hud/MossVines.tsx), or none. */
const vines = (m: { all: () => Host[] }): Host | undefined => m.all().find((h) => String(h.props.className ?? '').split(' ').includes('mossvines'))
const grown = (h: Host | undefined): boolean => String(h?.props.className ?? '').split(' ').includes('is-on')
const classes = (h: Host): string[] => String(h.props.className ?? '').split(' ')

it('walls and ceilings on: the vines grow when Mossweave has you, stay for as long as it does, and pull back when it lets go; no word is added', async () => {
  setMossWallsForTest(true)
  const m = await mount(createElement(GravityChip))
  // In the chip from the start, not grown: so their pulling back can be seen, and nothing is added or taken as it has you.
  expect([vines(m) !== undefined, grown(vines(m)), classes(chip(m)).includes('is-caught')]).toEqual([true, false, false])
  useMossCaught.setState({ caught: true })
  await settled()
  expect([grown(vines(m)), classes(chip(m)).includes('is-caught'), word(chip(m))]).toEqual([true, true, 'CAUGHT'])
  // Still caught, whatever else is drawn again: still grown.
  useWalk.setState({ falling: true })
  await settled()
  useWalk.setState({ falling: false })
  await settled()
  expect(grown(vines(m))).toBe(true)
  ;(chip(m).props.onClick as (e: unknown) => void)({ currentTarget: { blur: () => {} } })
  await settled()
  expect([vines(m) !== undefined, grown(vines(m)), classes(chip(m)).includes('is-caught'), word(chip(m))]).toEqual([true, false, false, 'GRAVITY'])
  await m.unmount()
})

it('the vines are a picture only: two tendrils and their leaves, hidden from a screen reader, with no text of their own', async () => {
  setMossWallsForTest(true)
  useMossCaught.setState({ caught: true })
  const m = await mount(createElement(GravityChip))
  const v = vines(m)!
  expect(v.props['aria-hidden']).toBe('true')
  expect(textOf(v)).toBe('')
  const paths = m.all().filter((h) => h.type === 'path')
  expect(paths.filter((h) => classes(h).includes('mossvines__stem') && !classes(h).includes('mossvines__stem--lit'))).toHaveLength(2)
  expect(paths.filter((h) => classes(h).includes('mossvines__leaf')).length).toBeGreaterThan(6)
  await m.unmount()
})

it('never grown with gravity off; and with walls and ceilings off there are no vines at all', async () => {
  setMossWallsForTest(true)
  useWalk.setState({ gravity: false })
  useMossCaught.setState({ caught: true })
  const m = await mount(createElement(GravityChip))
  expect(grown(vines(m))).toBe(false)
  await m.unmount()
  setMossWallsForTest(false)
  useWalk.setState({ gravity: true })
  const n = await mount(createElement(GravityChip))
  expect([vines(n), classes(chip(n)).includes('has-vines'), word(chip(n))]).toEqual([undefined, false, 'CAUGHT'])
  await n.unmount()
})

