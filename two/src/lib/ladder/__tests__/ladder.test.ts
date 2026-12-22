/**
 * ladder.test.ts - the milestone ladder's rules and its table: a trigger met by what the client holds, every rung
 * counted once and kept with its time, retroactively and idempotently, the goal the first rung not earned, rewards owed
 * only for earned rungs, a stored record read back safely, two tabs' records merged; and the table itself: the core
 * items in their order, unique ids, rewards that are the game's own blueprints and never a block.
 */

import { describe, expect, it } from 'vitest'
import { NO_FACTS, NO_PROGRESS, currentRung, earnedCount, evaluate, hasUnseen, meets, mergeProgress, readProgress, rewardsOwed, writeProgress, type LadderFacts } from '../ladder'
import { LADDER_RUNGS, SINGULARITY_CORE, type LadderRung } from '../rungs'
import { CORE_BLOCK } from '../../gravityWell/wellRules'
import { GAME_GIFTS } from '../../blueprint/gameBlueprint'
import { CHRONITE, GLOWCORE } from '../../blueprint/recipes'
import { AURORIC } from '../../aurora/auroraRecipe'

const facts = (f: Partial<LadderFacts>): LadderFacts => ({ ...NO_FACTS, ...f })
const T: readonly LadderRung[] = [
  { id: 'a', title: 'A', goal: 'a', trigger: { kind: 'stat', stat: 'surveys', min: 1 } },
  { id: 'b', title: 'B', goal: 'b', trigger: { kind: 'held', block: 42 }, reward: { card: 'game:compiler' } },
  { id: 'c', title: 'C', goal: 'c', trigger: { kind: 'crafted', item: 'compiler' } },
]

describe('meets: a trigger over what the client holds', () => {
  it('stat: at least its minimum', () => {
    const t = { kind: 'stat', stat: 'charges', min: 2 } as const
    expect(meets(t, facts({ stats: { charges: 1 } }))).toBe(false)
    expect(meets(t, facts({ stats: { charges: 2 } }))).toBe(true)
    expect(meets(t, NO_FACTS)).toBe(false)
  })
  it('held, crafted, placed and card', () => {
    expect(meets({ kind: 'held', block: GLOWCORE }, facts({ held: { [GLOWCORE]: 1 } }))).toBe(true)
    expect(meets({ kind: 'held', block: GLOWCORE }, facts({ held: { [GLOWCORE]: 0 } }))).toBe(false)
    expect(meets({ kind: 'crafted', item: 'aurora' }, facts({ crafted: new Set(['aurora']) }))).toBe(true)
    expect(meets({ kind: 'crafted', item: 'aurora' }, facts({ crafted: new Set(['charge']) }))).toBe(false)
    expect(meets({ kind: 'placed', what: 'well' }, facts({ placed: new Set(['well']) }))).toBe(true)
    expect(meets({ kind: 'placed', what: 'aurora' }, facts({ placed: new Set(['well']) }))).toBe(false)
    expect(meets({ kind: 'card', card: 'game:aurora' }, facts({ cards: new Set(['game:aurora']) }))).toBe(true)
  })
  it('any: one of them is enough', () => {
    const t = { kind: 'any', of: [{ kind: 'stat', stat: 'mined', min: 1 }, { kind: 'stat', stat: 'collected', min: 1 }] } as const
    expect(meets(t, facts({ stats: { collected: 3 } }))).toBe(true)
    expect(meets(t, facts({ stats: { mined: 1 } }))).toBe(true)
    expect(meets(t, NO_FACTS)).toBe(false)
  })
})

describe('evaluate: counted once, kept forever', () => {
  it('counts every rung met, not only the goal: retroactive and out of order', () => {
    const { progress, fresh } = evaluate(T, NO_PROGRESS, facts({ stats: { surveys: 4 }, crafted: new Set(['compiler']) }), 100)
    expect(fresh).toEqual(['a', 'c'])
    expect(progress.earned).toEqual({ a: 100, c: 100 })
    expect(currentRung(T, progress)?.id).toBe('b')
  })
  it('the same facts again change nothing, and the same object comes back', () => {
    const once = evaluate(T, NO_PROGRESS, facts({ stats: { surveys: 1 } }), 100).progress
    const again = evaluate(T, once, facts({ stats: { surveys: 1 } }), 200)
    expect(again.fresh).toEqual([])
    expect(again.progress).toBe(once)
  })
  it('a rung keeps its first time, and stays earned when what earned it is gone', () => {
    const once = evaluate(T, NO_PROGRESS, facts({ held: { 42: 1 } }), 100).progress
    const later = evaluate(T, once, facts({ stats: { surveys: 1 }, held: {} }), 300).progress
    expect(later.earned).toEqual({ b: 100, a: 300 })
  })
  it('the goal is the first rung not earned, and null once all are', () => {
    expect(currentRung(T, NO_PROGRESS)?.id).toBe('a')
    expect(currentRung(T, { ...NO_PROGRESS, earned: { a: 1, b: 1, c: 1 } })).toBeNull()
    expect(earnedCount(T, { ...NO_PROGRESS, earned: { a: 1, zz: 1 } })).toBe(1)
  })
})

describe('rewards and the dot', () => {
  it('a reward is owed only for an earned rung, until it is marked given', () => {
    expect(rewardsOwed(T, NO_PROGRESS)).toEqual([])
    const p = { ...NO_PROGRESS, earned: { a: 1, b: 2 } }
    expect(rewardsOwed(T, p).map((r) => r.id)).toEqual(['b'])
    expect(rewardsOwed(T, { ...p, rewarded: { b: 3 } })).toEqual([])
  })
  it('the dot: a rung earned after the panel was last seen', () => {
    expect(hasUnseen(NO_PROGRESS)).toBe(false)
    expect(hasUnseen({ ...NO_PROGRESS, earned: { a: 10 } })).toBe(true)
    expect(hasUnseen({ ...NO_PROGRESS, earned: { a: 10 }, seen: 10 })).toBe(false)
    expect(hasUnseen({ ...NO_PROGRESS, earned: { a: 10, b: 11 }, seen: 10 })).toBe(true)
  })
})

describe('the stored record', () => {
  it('reads back what was written', () => {
    const p = { earned: { a: 100, b: 200 }, rewarded: { b: 201 }, seen: 150 }
    expect(readProgress(writeProgress(p))).toEqual(p)
  })
  it('anything else reads as nothing earned; bad times are dropped', () => {
    expect(readProgress(null)).toEqual(NO_PROGRESS)
    expect(readProgress('not json')).toEqual(NO_PROGRESS)
    expect(readProgress('[1,2]')).toEqual(NO_PROGRESS)
    expect(readProgress(JSON.stringify({ earned: { a: 'x', b: -1, c: 5.7 }, seen: 'no' }))).toEqual({ earned: { c: 5 }, rewarded: {}, seen: 0 })
  })
  it('two tabs merge: every rung in either at its earlier time, every reward, the later view', () => {
    const a = { earned: { x: 100, y: 300 }, rewarded: {}, seen: 50 }
    const b = { earned: { y: 200, z: 400 }, rewarded: { y: 201 }, seen: 80 }
    expect(mergeProgress(a, b)).toEqual({ earned: { x: 100, y: 200, z: 400 }, rewarded: { y: 201 }, seen: 80 })
  })
})

describe('the rung table (owner, 2026-12-19: drive players to the core game items)', () => {
  it('ids are unique, titles short and upper case, every rung has its one line', () => {
    const ids = LADDER_RUNGS.map((r) => r.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const r of LADDER_RUNGS) {
      expect(r.title).toBe(r.title.toUpperCase())
      expect(r.title.length).toBeLessThanOrEqual(15) // MISSILE BATTERY and BUILD IN A ROOM, the longest: a BADGES row and the NEXT card fit them on a 360 phone
      expect(r.goal.length).toBeGreaterThan(0)
      expect(r.goal).not.toMatch(/\u2014/)
    }
  })
  it('walks the core items in the owner\'s order (RULED 2026-12-19): dig, Quarry Charge, Compiler, Aurora, the flare, the gravity well, then the Swarm Pod and Missiles', () => {
    expect(LADDER_RUNGS.map((r) => r.id)).toEqual([
      'first-survey', 'first-dig', 'quarry-charge', 'charge-placed', 'glowcore', 'compiler', 'auroric', 'aurora', 'aurora-placed',
      'flare', 'flare-lit', 'singularity', 'gravity-well', 'chronite', 'swarm-pod', 'missiles', 'first-launch', 'missile-battery',
      // The builder's five (owner, 2026-12-19), after the Missile Battery, in his order.
      'create-shard', 'place-shard', 'forge-item', 'seal-room', 'build-in-room',
    ])
  })
  it('the builder\'s five: their names, no rewards, each met by its own fact only', () => {
    const t = (id: string) => LADDER_RUNGS.find((r) => r.id === id)!
    expect(['create-shard', 'place-shard', 'forge-item', 'seal-room', 'build-in-room'].map((id) => t(id).title))
      .toEqual(['CREATE A SHARD', 'PLACE A SHARD', 'FORGE AN ITEM', 'SEAL A ROOM', 'BUILD IN A ROOM'])
    for (const id of ['create-shard', 'place-shard', 'forge-item', 'seal-room', 'build-in-room']) expect(t(id).reward).toBeUndefined()
    expect(meets(t('create-shard').trigger, facts({ crafted: new Set(['shard']) }))).toBe(true)
    expect(meets(t('create-shard').trigger, facts({ placed: new Set(['shard']) }))).toBe(false)
    expect(meets(t('place-shard').trigger, facts({ placed: new Set(['shard']) }))).toBe(true)
    expect(meets(t('forge-item').trigger, facts({ placed: new Set(['item']) }))).toBe(true)
    expect(meets(t('forge-item').trigger, facts({ placed: new Set(['shard']) }))).toBe(false)
    expect(meets(t('seal-room').trigger, facts({ placed: new Set(['room']) }))).toBe(true)
    expect(meets(t('build-in-room').trigger, facts({ placed: new Set(['in-room']) }))).toBe(true)
    expect(meets(t('build-in-room').trigger, facts({ placed: new Set(['room', 'shard']) }))).toBe(false)
  })
  it('the Missile Battery is its own craft, not its 400 missiles, and earns no reward', () => {
    const r = LADDER_RUNGS.find((x) => x.id === 'missile-battery')!
    expect(r.title).toBe('MISSILE BATTERY')
    expect(r.reward).toBeUndefined()
    expect(meets(r.trigger, facts({ crafted: new Set(['missile']), stats: { missiles: 400 } }))).toBe(false)
    expect(meets(r.trigger, facts({ crafted: new Set(['missile_battery']) }))).toBe(true)
  })
  it('the flare questline: one made, then one lit', () => {
    const t = (id: string) => LADDER_RUNGS.find((r) => r.id === id)!
    expect(t('flare').title).toBe('FLARE')
    expect(t('flare-lit').title).toBe('FLARE LIT')
    expect(meets(t('flare').trigger, facts({ crafted: new Set(['flare']) }))).toBe(true)
    expect(meets(t('flare-lit').trigger, facts({ placed: new Set(['flare']) }))).toBe(true)
    expect(meets(t('flare-lit').trigger, facts({ crafted: new Set(['flare']) }))).toBe(false)
  })
  it('the rare finds are the right blocks; the Singularity core is the well\'s', () => {
    expect(SINGULARITY_CORE).toBe(CORE_BLOCK)
    const held = (id: string): unknown => { const t = LADDER_RUNGS.find((r) => r.id === id)?.trigger; return t?.kind === 'held' ? t.block : null }
    expect(held('glowcore')).toBe(GLOWCORE)
    expect(held('auroric')).toBe(AURORIC)
    expect(held('chronite')).toBe(CHRONITE)
    expect(held('singularity')).toBe(CORE_BLOCK)
  })
  it('a reward is one of the game\'s own blueprints, never a block or a festive piece', () => {
    const cards = new Set(GAME_GIFTS.map((g) => g.cardId))
    const rewards = LADDER_RUNGS.filter((r) => r.reward)
    expect(rewards.length).toBeGreaterThan(0)
    for (const r of rewards) expect(cards.has(r.reward!.card)).toBe(true)
  })
  it('the flare earns no reward: its gift is granted by a Glowcore, held since GLOWCORE', () => {
    const flare = LADDER_RUNGS.find((r) => r.id === 'flare')!
    expect(flare.reward).toBeUndefined()
    expect(GAME_GIFTS.find((g) => g.cardId === 'game:beacon-flare')?.types).toContain(GLOWCORE)
    expect(LADDER_RUNGS.findIndex((r) => r.id === 'glowcore')).toBeLessThan(LADDER_RUNGS.indexOf(flare))
  })
  it('rewards stay on FIRST DIG and SWARM POD only', () => {
    expect(LADDER_RUNGS.filter((r) => r.reward).map((r) => r.id)).toEqual(['first-dig', 'swarm-pod'])
  })
  it('no reward where the gift\'s own rule already covers the trigger (a Glowcore, an Auroric, a Chronite)', () => {
    for (const id of ['glowcore', 'auroric', 'chronite']) {
      const rung = LADDER_RUNGS.find((r) => r.id === id)!
      expect(rung.reward).toBeUndefined()
      const block = rung.trigger.kind === 'held' ? rung.trigger.block : -1
      expect(GAME_GIFTS.some((g) => g.types.includes(block))).toBe(true)
    }
  })
})
