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

const chip = (m: { all: () => Host[] }): Host => m.all().find((h) => String(h.props.className ?? '').split(' ').includes('terrain-gravity'))!
/** The chip's word, without its key (Z). */
const word = (h: Host): string => textOf(h).replace(/Z$/, '')

beforeEach(() => {
  moss.let = 0
  useMossCaught.setState({ caught: false })
  useWalk.setState({ gravity: true })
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
