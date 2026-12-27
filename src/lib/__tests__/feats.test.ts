/**
 * feats.test.ts - FEATS' rules (lib/feats/feats.ts) and what they read from a chunk (lib/feats/ground.ts), pure.
 */

import { describe, expect, it } from 'vitest'
import {
  FEATS, NO_FEATS, NO_NUMBERS, afterBlast, afterSurvey, afterSweep, earnedAt, elsewhereOf, earnedTier, evaluateFeats, featsEarned, featsUnseen,
  mergeFeats, onDevice, readFeats, tierKey, tierOf, withMarks, writeFeats, type FeatFacts, type FeatProgress,
} from '../feats/feats'
import { RARE_BAND, groundLeft, rareKindsIn, sweptAlready, sweptBy } from '../feats/ground'

const feat = (id: string) => FEATS.find((f) => f.id === id)!
const facts = (p: FeatProgress, stats: Record<string, number> = {}, streak = 0, rareKinds = 0): FeatFacts => ({ n: p.n, begun: p.begun, stats, streak, rareKinds })
const withN = (n: Partial<typeof NO_NUMBERS>): FeatProgress => ({ ...NO_FEATS, n: { ...NO_NUMBERS, ...n } })

describe('the table', () => {
  it('holds the twelve, each with rising tiers and its own id', () => {
    expect(FEATS.map((f) => f.id)).toEqual(['clean-sweep', 'double-find', 'salvo', 'compiled', 'hot-streak', 'demolition', 'hoard', 'surveyor', 'deep-dig', 'daily', 'full-band', 'chain'])
    for (const f of FEATS) expect([...f.tiers].sort((a, b) => a - b)).toEqual([...f.tiers])
    expect(feat('salvo').tiers).toEqual([100, 1000, 10000, 100000])
    expect(feat('hoard').tiers).toEqual([10000, 100000, 1000000])
  })
  it('says nothing of ships, cores or how a secret thing is earned, and gives no instruction beyond what counts', () => {
    for (const f of FEATS) expect(`${f.title} ${f.goal}`).not.toMatch(/\b(ships?|cores?|secrets?|skiff|sailfin|tap|press|hold|click|swipe)\b/i)
  })
  it('reads each number where it lives', () => {
    const p = { ...withN({ sweeps: 4, double: 3, bestRun: 2, blast0: 30, blasts: 12, hoard: 5000, chain: 199.9 }), begun: true }
    const f = facts(p, { missiles: 150, compiles: 11, chunks: 99, mined: 5, smashed: 6, quarried: 7, charges: 999 }, 8, 6)
    const v = Object.fromEntries(FEATS.map((x) => [x.id, x.value(f)]))
    expect(v).toEqual({ 'clean-sweep': 4, 'double-find': 3, salvo: 150, compiled: 11, 'hot-streak': 2, demolition: 42, hoard: 5000, surveyor: 99, 'deep-dig': 18, daily: 8, 'full-band': 6, chain: 199 })
  })
})

describe('tiers', () => {
  it('a number reaches the tiers at or under it', () => {
    const s = feat('salvo')
    expect([0, 99, 100, 999, 1000, 99999, 100000, 5e6].map((n) => tierOf(s, n))).toEqual([0, 0, 1, 1, 2, 3, 4, 4])
  })
  it('lifetime numbers already past a tier earn it at the first check, every tier under it too, and the same facts again change nothing', () => {
    const f = facts(NO_FEATS, { missiles: 1200, compiles: 10 })
    const a = evaluateFeats(FEATS, NO_FEATS, f, 500)
    expect(a.fresh).toEqual(['salvo:1', 'salvo:2', 'compiled:1'])
    expect(earnedTier(feat('salvo'), a.progress)).toBe(2)
    expect(earnedAt(feat('salvo'), a.progress)).toBe(500)
    expect(featsEarned(FEATS, a.progress)).toBe(2)
    const b = evaluateFeats(FEATS, a.progress, f, 900)
    expect(b.fresh).toEqual([])
    expect(b.progress).toBe(a.progress)
  })
  it('a tier once earned stays when the number falls, with the time it was first seen', () => {
    const hi = evaluateFeats(FEATS, withN({ hoard: 10000 }), facts(withN({ hoard: 10000 })), 100).progress
    const lo = evaluateFeats(FEATS, { ...hi, n: NO_NUMBERS }, facts(NO_FEATS), 200)
    expect(earnedTier(feat('hoard'), lo.progress)).toBe(1)
    expect(lo.progress.earned[tierKey('hoard', 1)]).toBe(100)
  })
  it('the dot: a tier earned after BADGES was last seen', () => {
    const p = { ...NO_FEATS, earned: { 'salvo:1': 50 }, seen: 40 }
    expect(featsUnseen(p)).toBe(true)
    expect(featsUnseen({ ...p, seen: 50 })).toBe(false)
    expect(featsUnseen(NO_FEATS)).toBe(false)
  })
})

describe('HOT STREAK and DOUBLE FIND', () => {
  it('new chunks with a rare block run on; a new chunk without one ends the run; the best is kept', () => {
    let p = NO_FEATS
    p = afterSurvey(p, 1, true, 1)
    p = afterSurvey(p, 1, true, 2)
    expect(p.n).toMatchObject({ run: 2, bestRun: 2 })
    p = afterSurvey(p, 0, true, 3)
    expect(p.n).toMatchObject({ run: 0, bestRun: 2 })
    p = afterSurvey(p, 1, true, 4)
    expect(p.n).toMatchObject({ run: 1, bestRun: 2 })
  })
  it('a chunk surveyed before neither feeds the run nor breaks it', () => {
    let p = afterSurvey(NO_FEATS, 1, true, 1)
    expect(afterSurvey(p, 1, false, 2)).toBe(p)
    expect(afterSurvey(p, 0, false, 2)).toBe(p)
    p = afterSurvey(p, 1, true, 3)
    expect(p.n.run).toBe(2)
  })
  it('two or three different rare blocks in one chunk are a double find; one is not', () => {
    expect(afterSurvey(NO_FEATS, 1, true, 1).n.double).toBe(0)
    expect(afterSurvey(NO_FEATS, 2, true, 1).n.double).toBe(2)
    expect(afterSurvey(afterSurvey(NO_FEATS, 3, true, 1), 2, true, 2).n.double).toBe(3)
    expect(afterSurvey(NO_FEATS, 2, false, 1).n.double).toBe(2)
  })
})

describe('DEMOLITION', () => {
  it('starts from the charges placed before, then counts each one that goes off', () => {
    // 40 placed so far, this one included: 39 before it, and it is the first counted going off.
    let p = afterBlast(NO_FEATS, 40)
    expect(feat('demolition').value(facts(p))).toBe(40)
    p = afterBlast(p, 41)
    p = afterBlast(p, 500)
    expect(p.n).toMatchObject({ blast0: 39, blasts: 3 })
    expect(feat('demolition').value(facts(p))).toBe(42)
  })
  it('charges still burning when the first goes off are counted as they go off, never twice', () => {
    // Five placed, all burning: the first goes off with four still to go.
    let p = afterBlast(NO_FEATS, 5, 4)
    expect(p.n).toMatchObject({ blast0: 0, blasts: 1 })
    for (let left = 3; left >= 0; left--) p = afterBlast(p, 5, left)
    expect(feat('demolition').value(facts(p, { charges: 5 }))).toBe(5)
  })
  it('until one goes off here it reads the charges placed, and never after', () => {
    expect(feat('demolition').value(facts(NO_FEATS, { charges: 12 }))).toBe(12)
    const p = afterBlast(NO_FEATS, 13)
    expect(p).toMatchObject({ begun: true, n: { blast0: 12, blasts: 1 } })
    expect(feat('demolition').value(facts(p, { charges: 13 }))).toBe(13)
    // Placed and not gone off: no longer counted.
    expect(feat('demolition').value(facts(p, { charges: 90 }))).toBe(13)
  })
  it('the start, once fixed, is never moved by an older copy of the record', () => {
    const begun = afterBlast(NO_FEATS, 1)
    expect(begun.n.blast0).toBe(0)
    const m = mergeFeats(begun, NO_FEATS)
    expect(m).toMatchObject({ begun: true, n: { blast0: 0, blasts: 1 } })
  })
})

describe('DEMOLITION on two devices', () => {
  it('each device starts from its own charges, so the two never count the same charge', () => {
    const demolition = FEATS.find((f) => f.id === 'demolition')!
    // Phone A placed 50 and then set off 30 more; phone B placed 0 before, and sets off 20. 50 + 30 placed on A, 20 on B.
    const devices = { a: { c: { charges: 80 } }, b: { c: { charges: 20 } } }
    const stats = { charges: 100 }
    // On B: the first goes off with 1 placed here; then 19 more.
    let b = afterBlast(NO_FEATS, 1)
    for (let i = 0; i < 19; i++) b = afterBlast(b, 2 + i)
    expect(b.n).toMatchObject({ blast0: 0, blasts: 20 })
    expect(demolition.value({ ...facts(b, stats), elsewhere: elsewhereOf(devices, 'b') })).toBe(100)
    // On A: started at 50, 30 gone off since.
    let a = afterBlast(NO_FEATS, 51)
    for (let i = 0; i < 29; i++) a = afterBlast(a, 52 + i)
    expect(demolition.value({ ...facts(a, stats), elsewhere: elsewhereOf(devices, 'a') })).toBe(100)
    // A device that has not seen one go off reads the charges placed everywhere.
    expect(demolition.value({ ...facts(NO_FEATS, stats), placedHere: 20, elsewhere: elsewhereOf(devices, 'b') })).toBe(100)
  })
})

describe('CLEAN SWEEP, HOARD and CHAIN', () => {
  it('a chunk counts once', () => {
    let p = afterSweep(NO_FEATS, 'aa')
    expect(afterSweep(p, 'aa')).toBe(p)
    p = afterSweep(p, 'bb')
    expect(p.n.sweeps).toBe(2)
  })
  it('a chunk swept under an earlier device id is never counted again under the new one', () => {
    let p = onDevice(NO_FEATS, '0123456789abcdef')
    p = afterSweep(afterSweep(p, 'aa'), 'bb')
    // MINING gives this device a new id: its own counts start again (the old id's are added as another device's).
    const moved = onDevice(p, 'fedcba9876543210')
    expect(moved.n.sweeps).toBe(0)
    expect(moved.swept).toEqual([])
    expect([...(moved.gone ?? [])].sort()).toEqual(['aa', 'bb'])
    expect(afterSweep(moved, 'aa')).toBe(moved)
    expect(afterSweep(moved, 'cc').n.sweeps).toBe(1)
    // Kept, read back, merged with a copy under the old id, and moved again: still known.
    const back = readFeats(writeFeats(moved))
    expect(back.gone).toEqual(moved.gone)
    const merged = mergeFeats(back, p, 'fedcba9876543210')
    expect(merged.n.sweeps).toBe(0)
    expect(afterSweep(merged, 'bb')).toBe(merged)
    expect(afterSweep(onDevice(merged, '1111111111111111'), 'aa').n.sweeps).toBe(0)
  })
  it('the high marks only rise', () => {
    let p = withMarks(NO_FEATS, { carried: 300, chain: 12.5 })
    expect(p.n).toMatchObject({ hoard: 300, chain: 12.5 })
    expect(withMarks(p, { carried: 10, chain: 1 })).toBe(p)
    p = withMarks(p, { carried: 301, chain: 1 })
    expect(p.n).toMatchObject({ hoard: 301, chain: 12.5 })
  })
})

describe('kept and merged', () => {
  it('is read back as written, and anything else as nothing', () => {
    const p: FeatProgress = { n: { ...NO_NUMBERS, sweeps: 2, hoard: 99, chain: 3.25, run: 1, bestRun: 2 }, runAt: 7, begun: true, swept: ['aa', 'bb'], earned: { 'clean-sweep:1': 10 }, seen: 5 }
    expect(readFeats(writeFeats(p))).toEqual(p)
    for (const bad of [null, '', 'x', '[]', '7', '{"n":7,"earned":"x","swept":3}']) expect(readFeats(bad)).toEqual(NO_FEATS)
    expect(readFeats('{"n":{"hoard":-4,"sweeps":"9","blasts":2.9},"earned":{"a:1":-1,"b:1":4}}')).toMatchObject({ n: { hoard: 0, sweeps: 0, blasts: 2 }, earned: { 'b:1': 4 } })
  })
  it('two copies become one by the higher value of each number, never their sum', () => {
    const a = withN({ blasts: 7, hoard: 100, bestRun: 2, chain: 10, blast0: 5, double: 2 })
    const b = withN({ blasts: 5, hoard: 400, bestRun: 3, chain: 4, blast0: 5, double: 0 })
    const m = mergeFeats(a, b)
    expect(m.n).toMatchObject({ blasts: 7, hoard: 400, bestRun: 3, chain: 10, blast0: 5, double: 2 })
    expect(mergeFeats(b, a).n).toEqual(m.n)
    expect(mergeFeats(m, m)).toEqual(m)
  })
  it('the run stands as whichever copy changed it last left it; swept chunks are joined; a tier keeps its earlier time', () => {
    const a: FeatProgress = { ...withN({ run: 3, bestRun: 3, sweeps: 1 }), runAt: 10, swept: ['aa'], earned: { 'x:1': 50 }, seen: 1 }
    const b: FeatProgress = { ...withN({ run: 0, bestRun: 3, sweeps: 1 }), runAt: 20, swept: ['bb'], earned: { 'x:1': 40, 'y:1': 60 }, seen: 9, begun: true }
    const m = mergeFeats(a, b)
    expect(m.n.run).toBe(0)
    expect(m.n.sweeps).toBe(2)
    expect([...m.swept].sort()).toEqual(['aa', 'bb'])
    expect(m.earned).toEqual({ 'x:1': 40, 'y:1': 60 })
    expect(m).toMatchObject({ seen: 9, begun: true, runAt: 20 })
  })
})

describe('what a chunk holds', () => {
  const cells = 64
  const ground = (ids: Record<number, number>): Uint8Array => { const g = new Uint8Array(cells).fill(1); for (const [i, id] of Object.entries(ids)) g[Number(i)] = id; return g }
  it('the rare band is the seven, without Glowcore', () => {
    expect([...RARE_BAND].sort((a, b) => a - b)).toEqual([43, 192, 193, 194, 195, 196, 197])
  })
  it('counts different rare blocks, each kind once', () => {
    expect(rareKindsIn(null)).toBe(0)
    expect(rareKindsIn(ground({}))).toBe(0)
    expect(rareKindsIn(ground({ 3: 42 }))).toBe(0)
    expect(rareKindsIn(ground({ 3: 193 }))).toBe(1)
    expect(rareKindsIn(ground({ 3: 193, 9: 197, 10: 197 }))).toBe(2)
    expect(rareKindsIn(ground({ 3: 193, 9: 197, 12: 43 }))).toBe(3)
  })
  it('a chunk is swept when the dig of a ground block leaves the player\'s own blocks bare', () => {
    const g = ground({})
    const bare = new Uint8Array(cells)
    expect(sweptBy({ generated: g, revision: 5, own: bare }, 7, 1)).toBe(true)
    const left = new Uint8Array(cells); left[20] = 1
    expect(sweptBy({ generated: g, revision: 5, own: left }, 7, 1)).toBe(false)
  })
  it('never a developed chunk, one that is not the player\'s, or a block placed and taken down again', () => {
    const g = ground({})
    const bare = new Uint8Array(cells)
    expect(sweptBy({ generated: new Uint8Array(cells), revision: 0, own: bare }, 7, 1)).toBe(false)
    expect(sweptBy({ generated: g, revision: 0, own: bare }, 7, 1)).toBe(false)
    expect(sweptBy({ generated: g, revision: 5, own: null }, 7, 1)).toBe(false)
    expect(sweptBy(null, 7, 1)).toBe(false)
    // The ground had stone there; what was taken down was a block of another kind the player had placed.
    expect(sweptBy({ generated: g, revision: 5, own: bare }, 7, 9)).toBe(false)
    // An air cell of the ground, built on and cleared.
    const holed = ground({ 7: 0 })
    expect(sweptBy({ generated: holed, revision: 5, own: bare }, 7, 9)).toBe(false)
  })

  it('holes the player did not dig count as dug: what stands is read as drawn', () => {
    const g = ground({})
    // The player's own blocks still hold the ground everywhere but the cell just dug; what stands is empty: someone else
    // (or another device of the player's) dug the rest.
    const own = g.slice(); own[7] = 0
    const shown = new Uint8Array(cells)
    const allBase = () => true
    expect(sweptBy({ generated: g, revision: 5, own, blocks: shown }, 7, 1, allBase)).toBe(true)
    // Drawn from another layer (theirs, or another device's), empty: dug.
    expect(sweptBy({ generated: g, revision: 5, own, blocks: shown }, 7, 1, () => false)).toBe(true)
    // Not drawn yet: only the player's own blocks are read, and those still hold ground.
    expect(sweptBy({ generated: g, revision: 5, own, blocks: shown }, 7, 1, null)).toBe(false)
    expect(sweptBy({ generated: g, revision: 5, own, blocks: shown }, 7, 1)).toBe(false)
  })

  it('a ground block still standing as drawn stops the sweep; a block someone else put over the ground does not', () => {
    const g = ground({})
    const own = g.slice(); own[7] = 0
    // One cell of the ground still stands, untouched by any layer.
    const shown = new Uint8Array(cells); shown[30] = 1
    expect(groundLeft({ generated: g, own, blocks: shown }, () => true)).toBe(true)
    expect(sweptBy({ generated: g, revision: 5, own, blocks: shown }, 7, 1, () => true)).toBe(false)
    // The same cell drawn from someone else's layer (their block over the ground): not the ground's.
    expect(sweptBy({ generated: g, revision: 5, own, blocks: shown }, 7, 1, (c) => c !== 30)).toBe(true)
    // Another revision's ground shown where the player's own ground is air, untouched: it still stands.
    const holed = ground({ 40: 0 })
    const own2 = holed.slice(); own2[7] = 0
    const shown2 = new Uint8Array(cells); shown2[40] = 3
    expect(sweptBy({ generated: holed, revision: 5, own: own2, blocks: shown2 }, 7, 1, () => true)).toBe(false)
    // A block the player placed (their own blocks are not the ground's there), drawn stale as the base: not the ground's.
    const own3 = new Uint8Array(cells); own3[30] = 9
    expect(sweptBy({ generated: g, revision: 5, own: own3, blocks: shown }, 7, 1, () => true)).toBe(true)
  })

  it('a chunk already mined out is found when drawn, only where the player dug ground and nothing of it stands', () => {
    const g = ground({})
    const bare = new Uint8Array(cells)
    expect(sweptAlready({ generated: g, revision: 5, own: bare, blocks: bare }, () => true)).toBe(true)
    // Not drawn: the player's own blocks alone, all dug.
    expect(sweptAlready({ generated: g, revision: 5, own: bare, blocks: bare }, null)).toBe(true)
    // The player dug nothing there: holes all someone else's.
    expect(sweptAlready({ generated: g, revision: 5, own: g.slice(), blocks: bare }, () => false)).toBe(false)
    // One of the player's own, the rest someone else's: it counts.
    const own = g.slice(); own[3] = 0
    expect(sweptAlready({ generated: g, revision: 5, own, blocks: bare }, () => false)).toBe(true)
    // Ground still standing; a developed chunk; not the player's.
    const left = new Uint8Array(cells); left[20] = 1
    expect(sweptAlready({ generated: g, revision: 5, own: left, blocks: left }, () => true)).toBe(false)
    expect(sweptAlready({ generated: g, revision: 0, own: bare, blocks: bare }, () => true)).toBe(false)
    expect(sweptAlready({ generated: g, revision: 5, own: null, blocks: bare }, () => true)).toBe(false)
  })
})
