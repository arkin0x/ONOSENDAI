/**
 * modeHints.test.ts - the in-place hints once per npub, for a returning identity, never for new players or the
 * teaching list (store/modeHints.ts; PROPOSAL-v2.md section 6); and the WHAT CHANGED card gone for good (owner,
 * 2026-12-11): it never renders, for a new player, a returning one, or one who closed the welcome.
 */

import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { beforeEach, describe, expect, it, vi } from 'vitest'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
    key: () => null,
    get length() { return mem.size },
  }
}

vi.mock('../../lib/relay', () => ({
  publishMany: vi.fn(async () => ({ ok: true })),
  query: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
}))
vi.mock('../../lib/contacts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/contacts')>()),
  followsOf: async () => [],
  fetchContacts: async () => [],
}))

import { useCyberspace } from '../useCyberspace'
import { useTerrain } from '../useTerrain'
import { useNewcomer } from '../../newcomer/useNewcomer'
import { writeProgress } from '../../tutorial/gate'
import * as hints from '../modeHints'
import { hintsFor, markHint, offerHints, returningPlayer, watchModeHints } from '../modeHints'

let n = 0
const fresh = (): string => { n++; return n.toString(16).padStart(64, '0') }
const as = (pubkey: string): void => { useCyberspace.setState({ identity: { pubkey, npub: '' }, events: [] }) }

beforeEach(() => {
  useNewcomer.setState({ record: { seen: [] } })
  useTerrain.setState({ active: false, message: null })
})

describe('who the hints are for', () => {
  it('a returning identity: a chain of its own, or a tutorial finished or skipped; never a new one', () => {
    const a = fresh()
    expect(returningPlayer(a, 0)).toBe(false)
    expect(returningPlayer(a, 3)).toBe(true)
    writeProgress(a, { step: 'done', ended: 'skipped' })
    expect(returningPlayer(a, 0)).toBe(true)
    const b = fresh()
    writeProgress(b, { step: 'move' })
    expect(returningPlayer(b, 0)).toBe(false)
  })

  it('not a first arrival who said no to the tutorial, while it has no chain', () => {
    const a = fresh()
    writeProgress(a, { step: 'welcome', ended: 'skipped', declined: true })
    expect(hintsFor(a, 0)).toBe(false)
    expect(hintsFor(a, 1)).toBe(true)
  })

  it('never on the teaching list (the newcomer view)', () => {
    const a = fresh()
    as(a)
    writeProgress(a, { step: 'done', ended: 'finished' })
    useNewcomer.setState({ record: { stage: 'newcomer', choice: 'newcomer', seen: [] } as never })
    useTerrain.setState({ active: true, message: null })
    offerHints()
    expect(useTerrain.getState().message).toBeNull()
  })
})

describe('the in-place hints', () => {
  it('in MAIN, for a returning player, with no card first: TAB · VIEW in the line over the hotbar, until VIEW has been used', () => {
    const a = fresh()
    as(a)
    writeProgress(a, { step: 'done', ended: 'finished' })
    useTerrain.setState({ active: true, message: null })
    offerHints()
    expect(useTerrain.getState().message).toBe('TAB · VIEW')
    useTerrain.setState({ message: null })
    markHint('view')
    offerHints()
    expect(useTerrain.getState().message).toBeNull()
  })

  it('a returning player\'s hint comes on its own from the watcher: nothing to dismiss first', () => {
    vi.useFakeTimers()
    const a = fresh()
    as(a)
    writeProgress(a, { step: 'done', ended: 'finished' })
    useTerrain.setState({ active: true, message: null })
    const stop = watchModeHints(10)
    try {
      vi.advanceTimersByTime(50)
      expect(useTerrain.getState().message).toBe('TAB · VIEW')
    } finally {
      stop()
      vi.useRealTimers()
    }
  })

  it('nothing for a new player', () => {
    const a = fresh()
    as(a)
    useTerrain.setState({ active: true, message: null })
    offerHints()
    expect(useTerrain.getState().message).toBeNull()
  })
})

describe('WHAT CHANGED is gone', () => {
  it('the module keeps no card: no rows, no open state, no due check', () => {
    const exported = Object.keys(hints)
    for (const name of ['CHANGED_ROWS', 'CHANGED_PREFIX', 'useWhatChanged', 'changedCardDue', 'watchWhatChanged']) expect(exported).not.toContain(name)
  })

  it('no component file for it, and the app renders none', () => {
    const src = (path: string): string => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8')
    expect(existsSync(fileURLToPath(new URL('../../hud/WhatChangedCard.tsx', import.meta.url)))).toBe(false)
    const app = src('../../App.tsx')
    expect(app).not.toMatch(/WhatChanged/)
    expect(src('../../styles.css')).not.toMatch(/\.changed__|modal__card\.changed/)
  })

  it('the watcher leaves the old seen flag alone: a player keeps what is stored', () => {
    vi.useFakeTimers()
    const a = fresh()
    localStorage.setItem('onosendai:changed:' + a, '1')
    as(a)
    writeProgress(a, { step: 'done', ended: 'finished' })
    const stop = watchModeHints(10)
    try {
      vi.advanceTimersByTime(50)
      expect(localStorage.getItem('onosendai:changed:' + a)).toBe('1')
    } finally {
      stop()
      vi.useRealTimers()
    }
  })
})
