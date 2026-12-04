/**
 * whatChanged.test.ts - WHAT CHANGED once per returning identity, never for new players or the teaching list, and
 * the in-place hints once per npub (store/whatChanged.ts; PROPOSAL-v2.md section 6).
 */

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
import { CHANGED_ROWS, changedCardDue, markHint, offerHints, returningPlayer, useWhatChanged } from '../whatChanged'

let n = 0
const fresh = (): string => { n++; return n.toString(16).padStart(64, '0') }
const as = (pubkey: string): void => { useCyberspace.setState({ identity: { pubkey, npub: '' }, events: [] }) }

beforeEach(() => {
  useNewcomer.setState({ record: { seen: [] } })
  useWhatChanged.setState({ open: false })
  useTerrain.setState({ active: false, message: null })
})

describe('WHAT CHANGED', () => {
  it('is for a returning identity: a chain of its own, or a tutorial finished or skipped; never a new one', () => {
    const a = fresh()
    expect(returningPlayer(a, 0)).toBe(false)
    expect(returningPlayer(a, 3)).toBe(true)
    writeProgress(a, { step: 'done', ended: 'skipped' })
    expect(returningPlayer(a, 0)).toBe(true)
    const b = fresh()
    writeProgress(b, { step: 'move' })
    expect(returningPlayer(b, 0)).toBe(false)
  })

  it('once: dismissed, it never shows again for that npub; another returning npub still gets it', () => {
    const a = fresh()
    as(a)
    writeProgress(a, { step: 'done', ended: 'finished' })
    expect(changedCardDue()).toBe(true)
    useWhatChanged.setState({ open: true })
    useWhatChanged.getState().dismiss()
    expect(useWhatChanged.getState().open).toBe(false)
    expect(changedCardDue()).toBe(false)
    const b = fresh()
    as(b)
    writeProgress(b, { step: 'done', ended: 'finished' })
    expect(changedCardDue()).toBe(true)
  })

  it('never on the teaching list (the newcomer view, the tour, /demo, TV)', () => {
    const a = fresh()
    as(a)
    writeProgress(a, { step: 'done', ended: 'finished' })
    useNewcomer.setState({ record: { stage: 'newcomer', choice: 'newcomer', seen: [] } as never })
    expect(changedCardDue()).toBe(false)
  })

  it('three lines with their keys, and the buttons\' names for a finger', () => {
    expect(CHANGED_ROWS.map((r) => r.keys[0])).toEqual(['You walk and build here.', 'TAB or VIEW to look around.', 'Hold SPACE in VIEW to hop.'])
    expect(CHANGED_ROWS.map((r) => r.finger[0])).toEqual(['You walk and build here.', 'VIEW to look around.', 'Hold HOP HERE in VIEW to hop.'])
  })
})

describe('the in-place hints', () => {
  it('after the card, in MAIN: TAB · VIEW in the line over the hotbar, until VIEW has been used', () => {
    const a = fresh()
    as(a)
    writeProgress(a, { step: 'done', ended: 'finished' })
    useWhatChanged.getState().dismiss()
    useTerrain.setState({ active: true, message: null })
    offerHints()
    expect(useTerrain.getState().message).toBe('TAB · VIEW')
    useTerrain.setState({ message: null })
    markHint('view')
    offerHints()
    expect(useTerrain.getState().message).toBeNull()
  })

  it('nothing before the card is dismissed', () => {
    const a = fresh()
    as(a)
    useTerrain.setState({ active: true, message: null })
    offerHints()
    expect(useTerrain.getState().message).toBeNull()
  })
})
