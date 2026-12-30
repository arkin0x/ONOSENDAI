/**
 * watchName.test.ts - a watch remembers which name of the wild wells it was made under (lib/wildWells/watch.ts
 * WELL_NAME; owner, 2026-12-30: "ship wells v1"). A watch from before 2.66.0 has none: its id named a well under
 * CYBERSPACE_WILD_WELL_DRAFT, which moved, and the same region may hold another well now, so it is never read as one.
 * An old watch, a new watch, a mixed list, and the same between two copies of the record.
 */
import { describe, expect, it } from 'vitest'
import {
  NO_WILD_WATCH, WELL_NAME, currentMark, currentWatched, draftWatched, isCurrentMark, mergeWildWatch, readWildWatch,
  withWildWatch, withoutDraftWatches, writeWildWatch, type WildWatchRecord,
} from '../watch'

const OLD = '12:4096,8192,12288:0'
const NEW = '12:8192,8192,12288:0'

/** A record as a device from before 2.66.0 left it: marks with no name. */
const draftEra: WildWatchRecord = readWildWatch(JSON.stringify({ v: 1, watched: { [OLD]: { at: 1_000, block: 930_000 } } }))

describe('the name a watch was made under', () => {
  it('a new watch carries the name; an old one, read back, has none', () => {
    expect(WELL_NAME).toBe('v1')
    const r = withWildWatch(NO_WILD_WATCH, NEW, { at: 5_000, block: 931_000 })
    expect(r.watched[NEW]).toEqual({ at: 5_000, block: 931_000, name: 'v1' })
    expect(readWildWatch(writeWildWatch(r)).watched[NEW]).toEqual({ at: 5_000, block: 931_000, name: 'v1' })
    expect(draftEra.watched[OLD]).toEqual({ at: 1_000, block: 930_000 })
    expect(isCurrentMark(draftEra.watched[OLD])).toBe(false)
    expect(isCurrentMark(r.watched[NEW])).toBe(true)
    // Any other name is read as none: never taken for a watch of these wells.
    expect(readWildWatch(JSON.stringify({ watched: { [OLD]: { at: 9, block: 1, name: 'draft' } } })).watched[OLD]).toEqual({ at: 9, block: 1 })
  })

  it('an old watch is not a watch of any well now: not current, listed as draft-era', () => {
    expect(currentMark(draftEra, OLD)).toBeNull()
    expect(currentWatched(draftEra)).toEqual({})
    expect(Object.keys(draftWatched(draftEra))).toEqual([OLD])
  })

  it('a mixed list splits in two, nothing lost', () => {
    const mixed = withWildWatch(draftEra, NEW, { at: 6_000, block: 931_000 })
    expect(Object.keys(currentWatched(mixed))).toEqual([NEW])
    expect(Object.keys(draftWatched(mixed))).toEqual([OLD])
    expect(currentMark(mixed, NEW)).toEqual({ at: 6_000, block: 931_000, name: 'v1' })
  })

  it('WATCH on the well its region holds now takes the old watch\'s place, later than it, so a merge keeps the new one', () => {
    const r = withWildWatch(draftEra, OLD, { at: 500, block: 931_000 })
    expect(r.watched[OLD]).toEqual({ at: 1_001, block: 931_000, name: 'v1' })
    expect(mergeWildWatch(draftEra, r).watched[OLD]).toEqual(r.watched[OLD])
    expect(mergeWildWatch(r, draftEra).watched[OLD]).toEqual(r.watched[OLD])
    // A watch already made under the name keeps its first mark.
    expect(withWildWatch(r, OLD, { at: 9_000, block: 1 })).toBe(r)
  })

  it('on a tie in time, the mark made under the name wins, whichever copy comes first', () => {
    const a: WildWatchRecord = { v: 1, watched: { [OLD]: { at: 7, block: 99 } } }
    const b: WildWatchRecord = { v: 1, watched: { [OLD]: { at: 7, block: 1, name: 'v1' } } }
    expect(mergeWildWatch(a, b).watched[OLD]).toEqual({ at: 7, block: 1, name: 'v1' })
    expect(mergeWildWatch(b, a).watched[OLD]).toEqual({ at: 7, block: 1, name: 'v1' })
  })

  it('old watches taken off leave tombstones; a current one of the same list stays', () => {
    const mixed = withWildWatch(draftEra, NEW, { at: 6_000, block: 931_000 })
    const dropped = withoutDraftWatches(mixed, [OLD, NEW], 8_000)
    expect(Object.keys(dropped.watched)).toEqual([NEW])
    expect(dropped.off).toEqual({ [OLD]: 8_000 })
    // Nothing to take off: the very same record.
    expect(withoutDraftWatches(dropped, [OLD, NEW], 9_000)).toBe(dropped)
  })

  it('two copies: the one that took the old watch off wins against a stale copy that still has it, in either order', () => {
    const stale = mergeWildWatch(draftEra, NO_WILD_WATCH)
    const fresh = withoutDraftWatches(withWildWatch(draftEra, NEW, { at: 6_000, block: 931_000 }), [OLD], 8_000)
    for (const m of [mergeWildWatch(stale, fresh), mergeWildWatch(fresh, stale)]) {
      expect(Object.keys(m.watched)).toEqual([NEW])
      expect(m.off?.[OLD]).toBe(8_000)
    }
    // Watched again under the name afterwards, it stands.
    const again = withWildWatch(fresh, OLD, { at: 7_000, block: 931_500 })
    expect(again.watched[OLD]).toEqual({ at: 8_001, block: 931_500, name: 'v1' })
    expect(currentMark(mergeWildWatch(stale, again), OLD)).toEqual({ at: 8_001, block: 931_500, name: 'v1' })
  })
})
