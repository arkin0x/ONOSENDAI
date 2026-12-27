/**
 * playerSync.test.ts - the player record made from the real stores and handed back to them (store/playerSync.ts):
 * the wild wells and sprites you WATCH, the sprites seen, your earlier chains' CODEX finds, Stirring colours, the
 * badges earned and when BADGES was looked at, and things made. What another device adds is merged in, an UNWATCH
 * from another device takes the watch off here, and nothing kept here is lost. Nothing here reaches a network.
 */

import { beforeEach, describe, expect, it } from 'vitest'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) }, clear: () => { mem.clear() }, key: () => null, get length() { return mem.size },
  }
}

import { kvGet } from '../../lib/kvStore'
import { mergeSelf, sameSelf, standing, type SelfRecord } from '../../lib/selfRecord'
import { WILD_WATCH_PREFIX, readWildWatch } from '../../lib/wildWells/watch'
import { useCyberspace } from '../useCyberspace'
import { loadWildWatch, setWildWatch, useWildWatch } from '../wildWatch'
import { loadSprites, useSpriteWatch } from '../spriteWatch'
import { ladderFor, resetLadderForTest } from '../useLadder'
import { featsFor, resetFeatsForTest } from '../useFeats'
import { craftMarks, noteCraft } from '../craftMarks'
import { resetStirColours, rarestStirColour } from '../stirColours'
import { forgetCodexPast, keepPast, pastFinds } from '../codexPast'
import { PLAYER_RULES, playerAdopt, playerLocal } from '../playerSync'

const W1 = '12:4,5,6:0'
const W2 = '14:-7,8,9:1'
const S1 = `${'ab'.repeat(32)}:3`
const S2 = `${'cd'.repeat(32)}:4`
const COORD = 'ef'.repeat(32)
let me = ''
let n = 0

beforeEach(() => {
  me = (++n).toString(16).padStart(64, '0')
  useCyberspace.setState({ identity: { pubkey: me, npub: '' } } as never)
  localStorage.clear()
  resetLadderForTest()
  resetFeatsForTest()
  resetStirColours()
  forgetCodexPast()
  loadWildWatch()
  loadSprites()
})

const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 0))

describe('the player record and the stores', () => {
  it('a guest with no identity has nothing to send', () => {
    expect(playerLocal('')).toEqual({})
  })

  it('a well watched here is in the record; an UNWATCH from another device takes it off here and is kept', async () => {
    await setWildWatch(W1, true, 1_000_000)
    await setWildWatch(W2, true, 1_000_500)
    expect(Object.keys(standing(playerLocal(me).ww)).sort()).toEqual([W1, W2].sort())
    // Another device unwatched W1 after this watch.
    playerAdopt(me, { ww: { [W1]: { x: 2_000_000 } } })
    await settle()
    expect(useWildWatch.getState().record.watched[W1]).toBeUndefined()
    expect(useWildWatch.getState().record.watched[W2]).toBeDefined()
    const stored = readWildWatch(kvGet(WILD_WATCH_PREFIX + me))
    expect(stored.watched[W1]).toBeUndefined()
    expect(stored.off?.[W1]).toBe(2_000_000)
    // An older copy with the mark does not bring it back.
    playerAdopt(me, { ww: { [W1]: { m: { at: 1_000_000, block: 5 } } } })
    await settle()
    expect(useWildWatch.getState().record.watched[W1]).toBeUndefined()
    // Watched again here, later: it stands.
    await setWildWatch(W1, true, 3_000_000)
    expect(standing(playerLocal(me).ww)[W1]).toBeDefined()
  })

  it('sprites watched and seen on another device are merged in; this device keeps its own', async () => {
    playerAdopt(me, { sw: { [S1]: { m: { at: 5_000, block: 10, from: [1, 2, 3] } } }, ss: { [S1]: 5, [S2]: 50 } })
    await settle()
    const r = useSpriteWatch.getState().record
    expect(r.watched[S1]?.at).toBe(5_000)
    expect(r.seen).toMatchObject({ [S1]: 5, [S2]: 50 })
    const local = playerLocal(me)
    expect(local.ss).toMatchObject({ [S1]: 5, [S2]: 50 })
    expect(standing(local.sw)[S1]).toEqual({ at: 5_000, block: 10, from: [1, 2, 3] })
    // Unwatched elsewhere: off here too, and seen stays.
    playerAdopt(me, { sw: { [S1]: { x: 6_000 } } })
    await settle()
    expect(useSpriteWatch.getState().record.watched[S1]).toBeUndefined()
    expect(useSpriteWatch.getState().record.seen[S1]).toBe(5)
  })

  it('badges earned elsewhere are earned here at their first time; BADGES looked at elsewhere clears the dot here', () => {
    playerAdopt(me, { lr: { 'first-survey': 1_700_000_100 }, ft: { 'clean-sweep:1': 1_700_000_200 }, bs: { ladder: 1_700_000_300, feats: 1_700_000_300 } })
    expect(ladderFor(me).earned['first-survey']).toBe(1_700_000_100)
    expect(ladderFor(me).seen).toBe(1_700_000_300)
    expect(featsFor(me).earned['clean-sweep:1']).toBe(1_700_000_200)
    expect(featsFor(me).seen).toBe(1_700_000_300)
    // An earlier time elsewhere wins; a later one does not move it.
    playerAdopt(me, { lr: { 'first-survey': 1_700_000_000 } })
    playerAdopt(me, { lr: { 'first-survey': 1_800_000_000 } })
    expect(ladderFor(me).earned['first-survey']).toBe(1_700_000_000)
    const local = playerLocal(me)
    expect(local.lr).toEqual({ 'first-survey': 1_700_000_000 })
    expect(local.ft).toEqual({ 'clean-sweep:1': 1_700_000_200 })
    // Rewards stay this device's own.
    expect(ladderFor(me).rewarded).toEqual({})
  })

  it('things made, Stirring colours and earlier chains\' finds come over too', () => {
    noteCraft(me, 'shard', 900)
    keepPast(me, { firsts: { 'nebula:blue:1': 400 }, arrivals: {} })
    playerAdopt(me, {
      cm: { missile_battery: 800, shard: 950 },
      sc: { magenta: 0 },
      pf: { 'nebula:blue:1': 500, 'block:0': 600 },
      pa: { 840000: { f: 700, c: COORD }, 840001: { f: 650 } },
    })
    expect(craftMarks(me)).toEqual({ shard: 900, missile_battery: 800 })
    expect(rarestStirColour(me)).toBe('magenta')
    expect(pastFinds(me).firsts).toEqual({ 'nebula:blue:1': 400, 'block:0': 600 })
    expect(pastFinds(me).arrivals[840000]).toEqual({ height: 840000, first: 700, landfall: true, coordHex: COORD })
    expect(pastFinds(me).arrivals[840001]).toMatchObject({ height: 840001, first: 650, landfall: false })
  })

  it('after the relay\'s copy is handed back, the record made here holds everything of both: nothing lost', async () => {
    await setWildWatch(W2, true, 1_000_000)
    noteCraft(me, 'shard', 900)
    const before = playerLocal(me)
    const remote: SelfRecord = { ww: { [W1]: { m: { at: 2_000_000, block: 1 } } }, ss: { [S1]: 7 }, lr: { 'first-dig': 1_700_000_000 } }
    playerAdopt(me, remote)
    await settle()
    const after = playerLocal(me)
    expect(sameSelf(after, mergeSelf(PLAYER_RULES, before, remote))).toBe(true)
  })
})
