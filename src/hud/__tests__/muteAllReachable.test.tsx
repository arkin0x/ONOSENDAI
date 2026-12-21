/**
 * muteAllReachable.test.tsx: MUTE ALL can always be undone (owner, 2026-12-21: "If I muted audio somewhere else and
 * then I go to a place where there's no audio, everything is muted and I can't unmute it. I can't hear sound effects").
 *
 * MUTE ALL is over hidden audio and the game's sound effects, never TV (ruled 2026-11-03; sound effects 2026-11-24),
 * and that stays. Its only switch was in NOW PLAYING's list, and NOW PLAYING drew nothing where nothing plays. Now the
 * chip stands wherever MUTE ALL is on, and Settings > Effects has its row, for when the chips are folded away.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { createElement, isValidElement, type ReactElement, type ReactNode } from 'react'
import { renderToString } from 'react-dom/server'

vi.hoisted(() => {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
})
vi.mock('../../lib/workers', async (orig) => ({ ...(await orig() as object), postProof: () => {}, cancelProof: () => {} }))
vi.mock('react-dom', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-dom')>()),
  createPortal: (el: ReactElement) => el,
}))
// A server render reads a store's first state; here each hook reads the live one, as in the browser.
vi.mock('zustand', async (importOriginal) => {
  const real = await importOriginal<typeof import('zustand')>()
  const live = (init: Parameters<typeof real.create>[0]) => {
    const hook = real.create(init)
    return Object.assign((sel: (s: unknown) => unknown = (x) => x) => sel(hook.getState()), hook)
  }
  return { ...real, create: (init?: Parameters<typeof real.create>[0]) => (init === undefined ? live : live(init)) }
})

import { MutedChip, NowPlayingChip } from '../NowPlaying'
import { ViewPanel } from '../ViewPanel'
import { sfxAllowed } from '../../lib/sfx'
import { useHiddenAudio, worldKey } from '../../store/useHiddenAudio'
import { useTvMusic } from '../../store/useTvMusic'
import { useSoundMutes } from '../../store/useSoundMutes'
import { useNewcomer } from '../../newcomer/useNewcomer'

type Pressable = ReactElement<{ id?: string; 'aria-label'?: string; onClick?: () => void; onCheckedChange?: (on: boolean) => void; children?: ReactNode }>

/** The first element `test` accepts in what `component` draws. */
function findIn(component: () => ReactNode, test: (el: Pressable) => boolean): Pressable | null {
  let out: ReactNode = null
  renderToString(createElement(() => { out = component(); return null }))
  const walk = (node: ReactNode): Pressable | null => {
    if (Array.isArray(node)) { for (const n of node) { const hit = walk(n); if (hit) return hit } return null }
    if (!isValidElement(node)) return null
    const el = node as Pressable
    return test(el) ? el : walk(el.props.children)
  }
  return walk(out)
}

const chip = (): string => renderToString(createElement(NowPlayingChip))

beforeEach(() => {
  useHiddenAudio.setState({ entries: {} })
  useTvMusic.setState({ track: null, muted: false })
  useSoundMutes.setState({ tracks: new Set(), master: false, ready: true })
})

describe('MUTE ALL, where nothing plays', () => {
  it('muted at a place with audio, then gone from it: the chip stays, and one tap brings the sound effects back', () => {
    useHiddenAudio.setState({ entries: { [worldKey('w1')]: { phase: 'playing', title: 'Trickling water', mode: 'world', itemKey: 'w1' } } })
    useSoundMutes.setState({ master: true })
    expect(sfxAllowed()).toBe(false)
    // Walked on: nothing plays here.
    useHiddenAudio.setState({ entries: {} })
    const unmute = findIn(NowPlayingChip, (el) => el.props['aria-label'] === 'Unmute all')
    expect(unmute).not.toBeNull()
    unmute!.props.onClick!()
    expect(useSoundMutes.getState().master).toBe(false)
    expect(sfxAllowed()).toBe(true)
    // Nothing plays and nothing is muted: no chip, as ever.
    expect(chip()).toBe('')
  })

  it('a track muted on its own keeps no chip up: it silences nothing else', () => {
    useSoundMutes.setState({ tracks: new Set(['t1']) })
    expect(sfxAllowed()).toBe(true)
    expect(chip()).toBe('')
  })

  it('with audio playing the chip opens the list as before, never unmutes by itself', () => {
    useHiddenAudio.setState({ entries: { [worldKey('w1')]: { phase: 'playing', title: 'Trickling water', mode: 'world', itemKey: 'w1' } } })
    useSoundMutes.setState({ master: true })
    expect(chip()).toContain('aria-label="NOW PLAYING 1, all muted"')
  })

  it('Settings has its switch too, for when the chips are folded away', () => {
    useSoundMutes.setState({ master: true })
    const row = findIn(ViewPanel, (el) => el.props.id === 'view-mute-all' && !!el.props.onCheckedChange)
    expect(row).not.toBeNull()
    row!.props.onCheckedChange!(false)
    expect(useSoundMutes.getState().master).toBe(false)
    expect(sfxAllowed()).toBe(true)
    findIn(ViewPanel, (el) => el.props.id === 'view-mute-all' && !!el.props.onCheckedChange)!.props.onCheckedChange!(true)
    expect(useSoundMutes.getState().master).toBe(true)
  })

  it('the newcomer view has the switch while it is on, though it shows Interface alone', () => {
    const was = useNewcomer.getState().record
    const muteRow = (): Pressable | null => findIn(ViewPanel, (el) => el.props.id === 'view-mute-all' && !!el.props.onCheckedChange)
    const heads = (): string[] => [...renderToString(createElement(ViewPanel)).matchAll(/class="view__subhead"[^>]*>([^<]*)</g)].map((m) => m[1]!)
    useNewcomer.setState({ record: { ...was, choice: 'newcomer' } })
    try {
      expect(heads()).toEqual(['Interface'])
      expect(muteRow()).toBeNull()
      useSoundMutes.setState({ master: true })
      expect(heads()).toEqual(['Interface', 'Effects'])
      expect(findIn(ViewPanel, (el) => el.props.id === 'view-sfx')).toBeNull()
      muteRow()!.props.onCheckedChange!(false)
      expect(sfxAllowed()).toBe(true)
      expect(heads()).toEqual(['Interface'])
    } finally {
      useNewcomer.setState({ record: was })
    }
  })

  it('the tutorial\'s row has the chip while MUTE ALL is on, and only then', () => {
    expect(renderToString(createElement(MutedChip))).toBe('')
    useSoundMutes.setState({ master: true })
    expect(renderToString(createElement(MutedChip))).toContain('aria-label="Unmute all"')
    // Both of its rows: with CHAIN's chip, and before a step names it.
    const app = readFileSync(new URL('../../App.tsx', import.meta.url), 'utf8')
    const row = app.slice(app.indexOf('row: tutorialActive'), app.indexOf('<NoticeLine />'))
    expect(row.match(/<MutedChip \/>/g)).toHaveLength(2)
  })
})
