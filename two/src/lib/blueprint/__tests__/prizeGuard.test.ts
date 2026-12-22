/**
 * prizeGuard.test.ts - no object is barred from being a blueprint's prize
 * (the owner's ruling of 2026-11-30: no client-side protection; finding is
 * the moat). The list the old guard kept on the device is left where it is,
 * unread, and the published test stands behind the picker's note. That an
 * object never published, one imported from a zip with PUBLISH off and a
 * DUPLICATE of it each seal as a prize is hud/blueprintPrizePicker.test.tsx's.
 */

import { describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  const m = new Map<string, string>()
  ;(globalThis as { localStorage?: Storage }).localStorage = {
    get length() { return m.size }, clear: () => m.clear(), getItem: (k: string) => m.get(k) ?? null,
    key: (i: number) => [...m.keys()][i] ?? null, removeItem: (k: string) => { m.delete(k) }, setItem: (k: string, v: string) => { m.set(k, String(v)) },
  }
})

import { fromPayload } from 'sno-core/shards'
import { UNPUBLISHED_NOTE, publishedByMe } from '../prizeGuard'

const me = 'a'.repeat(64)
const other = 'b'.repeat(64)

describe('no object is barred from being a prize', () => {
  it('the old kit list kept on the device is left as it is', async () => {
    localStorage.setItem('onosendai:kit-pieces', JSON.stringify(['sample-kit/piece-a']))
    const { useWorkshop } = await import('../../../store/useWorkshop')
    const piece = fromPayload({ v: 2, name: 'Piece', unit: 0, mode: 'solid', vertices: [[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]], colors: Array(4).fill([200, 60, 60]), faces: [[0, 1, 2], [0, 1, 3], [0, 2, 3], [1, 2, 3]] }, 'sample-kit/piece-a')!
    useWorkshop.setState({ shards: [piece] })
    useWorkshop.getState().duplicate(piece.id)
    expect(localStorage.getItem('onosendai:kit-pieces')).toBe(JSON.stringify(['sample-kit/piece-a']))
  })
})

describe('the note behind the picker', () => {
  it('published under the identity on screen, or not', () => {
    expect(publishedByMe({ id: 'pub' }, me, { pub: { at: 1, fp: '', pubkey: me } })).toBe(true)
    expect(publishedByMe({ id: 'pub' }, me, { pub: { at: 1, fp: '', pubkey: other } })).toBe(false)
    expect(publishedByMe({ id: 'new' }, me, {})).toBe(false)
    expect(publishedByMe({ id: 'pub' }, '', { pub: { at: 1, fp: '', pubkey: '' } })).toBe(false)
    expect(UNPUBLISHED_NOTE).toBe('Unpublished. Finders get a copy.')
  })
})
