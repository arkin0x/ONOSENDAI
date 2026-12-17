/**
 * muteListAurora.test.ts - muting one Aurora (DECK-0010 §8.8.8): `["aurora", <owner>, <room lookup id>]`, private only,
 * one entry per owner and room, removed by the same three parts; read back as `Muted.auroras`.
 */

import { describe, expect, it } from 'vitest'
import { applyEdit, auroraMuteKey, mutedBy } from '../muteList'

const O = 'a'.repeat(64)
const R1 = '1'.repeat(64)
const R2 = '2'.repeat(64)

describe('an Aurora on the mute list', () => {
  it('goes in the private half, once per owner and room', () => {
    const a = applyEdit({ publicTags: [], privateTags: [] }, { op: 'add', tag: ['aurora', O, R1], private: true })
    expect(a.changed).toBe(true)
    expect(a.privateTags).toEqual([['aurora', O, R1]])
    expect(a.publicTags).toEqual([])
    const again = applyEdit(a, { op: 'add', tag: ['aurora', O, R1], private: true })
    expect(again.changed).toBe(false)
    const other = applyEdit(a, { op: 'add', tag: ['aurora', O, R2], private: true })
    expect(other.privateTags).toHaveLength(2)
    const gone = applyEdit(other, { op: 'remove', tag: ['aurora', O, R1] })
    expect(gone.privateTags).toEqual([['aurora', O, R2]])
  })

  it('reads back by owner and room, never your own, and leaves p and e as they were', () => {
    const m = mutedBy([['aurora', O, R1], ['aurora', 'b'.repeat(64), 'zz'], ['p', 'c'.repeat(64)], ['aurora', 'd'.repeat(64), R2]], 'd'.repeat(64))
    expect([...(m.auroras ?? [])]).toEqual([auroraMuteKey(O, R1)])
    expect([...m.pubkeys]).toEqual(['c'.repeat(64)])
    expect(mutedBy([['p', O]], null).auroras).toBeUndefined()
  })
})
