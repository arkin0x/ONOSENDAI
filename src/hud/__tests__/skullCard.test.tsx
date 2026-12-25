/**
 * skullCard.test.tsx - a skull's card and your own skull (hud/SkullCard.tsx; the owner's D7, ruled 12-25;
 * ideation/TRUST-THEN-VERIFY.md 5a and ruling 2): who, why in plain words, when it was found, where, how long it has
 * left, VIEW SKULL and PERSON; no instruction text. Your own chain's skull stands where it last held, a fork's at the
 * step both branches name, and none for a chain that stands or a tall hop the relay leaves unchecked.
 */
import { describe, expect, it, vi } from 'vitest'

;(globalThis as { window?: unknown }).window ??= globalThis
import { createElement } from 'react'
import { mount, textOf } from '../../test/elementRoot'
import { SkullCardView, fadesWords } from '../SkullCard'
import { ownSkullOf } from '../ownSkull'
import { SKULL_FADE_MS, type ChainSkull } from '../../lib/chainSkulls'
import type { ActionEvent } from '../../lib/events'
import type { ChainStop } from '../../lib/chainStop'

const T = 1_800_000_000_000
const PK = 'ab'.repeat(32)
const skull: ChainSkull = { spawnId: 'cd'.repeat(32), pubkey: PK, position: { x: 5n, y: 6n, z: 7n }, plane: 0, at: T - 3 * 3_600_000, why: 'fork' }

describe('the card', () => {
  it('says who, why, when, where and how long it has left, with VIEW SKULL and PERSON', async () => {
    const onView = vi.fn()
    const onPerson = vi.fn()
    const m = await mount(createElement(SkullCardView, { skull, name: 'MOLLY', mine: false, onClose: () => {}, onView, onPerson, now: T }))
    const words = textOf(m.all()[0])
    expect(words).toContain('BROKEN CHAIN')
    expect(words).toContain('MOLLY')
    expect(words).toContain('Moved from two places at once')
    expect(words).toContain('3 h ago')
    expect(words).toContain('In about 21 h')
    expect(words).toMatch(/npub1/)
    expect(words.toLowerCase()).not.toMatch(/\btap\b|\bclick\b|\bpress\b/)
    await m.press('VIEW SKULL')
    expect(onView).toHaveBeenCalledTimes(1)
    await m.press('PERSON')
    expect(onPerson).toHaveBeenCalledTimes(1)
    await m.unmount()
  })

  it('a player with no name is their short npub; your own says YOU', async () => {
    const m = await mount(createElement(SkullCardView, { skull, name: null, mine: false, onClose: () => {}, onView: () => {}, onPerson: () => {}, now: T }))
    expect(textOf(m.all().find((h) => h.type === 'h2')!)).toMatch(/^npub1/)
    await m.unmount()
    const mine = await mount(createElement(SkullCardView, { skull, name: 'MOLLY', mine: true, onClose: () => {}, onView: () => {}, onPerson: () => {}, now: T }))
    expect(textOf(mine.all().find((h) => h.type === 'h2')!)).toBe('YOU')
    await mine.unmount()
  })

  it('how long it has left', () => {
    expect(fadesWords(T, T)).toBe('In about 24 h')
    expect(fadesWords(T, T + SKULL_FADE_MS - 1000)).toBe('In under an hour')
    expect(fadesWords(T, T + SKULL_FADE_MS)).toBe('Gone')
  })
})

describe('your own skull', () => {
  const act = (id: string, y: bigint, extra: Partial<ActionEvent> = {}): ActionEvent => ({ id, position: { x: 1n, y, z: 1n }, plane: 0, ...extra }) as ActionEvent
  const spawn = act('s0', 0n)
  const hop1 = act('h1', 1n)
  const hop2 = act('h2', 2n)

  it('a step that does not follow: at the last valid step', () => {
    const stop = { source: 'rules', broken: { index: 2, action: hop2, lastValid: hop1 } } as unknown as ChainStop
    expect(ownSkullOf(stop, [spawn, hop1, hop2], PK, T)).toEqual({ spawnId: 's0', pubkey: PK, position: hop1.position, plane: 0, at: T, why: 'step' })
  })

  it('a fork: at the step both branches name', () => {
    // Every row of a forked chain is drawn at the spawn, with where it claimed to be kept as `declared`.
    const forked = act('s0', 0n, { fork: { previousId: 'h1', branchIds: ['a', 'b'] } } as Partial<ActionEvent>)
    const drawnHome = act('h1', 0n, { declared: { coordHex: 'x', position: hop1.position, plane: 0, sector: '' } } as unknown as Partial<ActionEvent>)
    const stop = { source: 'rules', broken: { index: 0, action: forked, lastValid: null } } as unknown as ChainStop
    expect(ownSkullOf(stop, [forked, drawnHome], PK, T)).toMatchObject({ position: hop1.position, why: 'fork' })
  })

  it('a spawn before the fork rule whose chain forked after it: its own skull, the fork dated by its second branch', () => {
    const forked = act('s0', 0n, { createdAt: 1_000, fork: { previousId: 'h1', branchIds: ['a', 'b'], at: 1_795_000_000 }, breakSince: { effectiveAt: 1_791_435_600 } } as unknown as Partial<ActionEvent>)
    const stop = { source: 'rules', broken: { index: 0, action: forked, lastValid: null } } as unknown as ChainStop
    expect(ownSkullOf(stop, [forked, hop1], PK, T)).toMatchObject({ position: hop1.position, why: 'fork' })
    const old = { ...forked, fork: { previousId: 'h1', branchIds: ['a', 'b'], at: 1_000 } } as ActionEvent
    expect(ownSkullOf({ source: 'rules', broken: { index: 0, action: old, lastValid: null } } as unknown as ChainStop, [old, hop1], PK, T)).toBeNull()
  })

  it('a proof the relay rejects: at the step before it, as a proof that does not hold', () => {
    const late = act('h2', 2n, { createdAt: 1_800_000_000 } as Partial<ActionEvent>)
    const stop = { source: 'relay', stop: { index: 2, action: late, lastValid: hop1, kind: 'broken', rule: 'v1-sidestep' } } as unknown as ChainStop
    expect(ownSkullOf(stop, [spawn, hop1, late], PK, T)).toMatchObject({ position: hop1.position, why: 'proof' })
  })

  it('none for a stop only a later rule makes: an old version 1 sidestep, or a break the notice apologizes for', () => {
    const oldStep = act('h2', 2n, { createdAt: 1_000 } as Partial<ActionEvent>)
    const relay = { source: 'relay', stop: { index: 2, action: oldStep, lastValid: hop1, kind: 'broken', rule: 'v1-sidestep' } } as unknown as ChainStop
    expect(ownSkullOf(relay, [spawn, hop1, oldStep], PK, T)).toBeNull()
    const ruled = act('h2', 2n, { createdAt: 1_000, breakSince: { effectiveAt: 2_000 } } as unknown as Partial<ActionEvent>)
    const rules = { source: 'rules', broken: { index: 2, action: ruled, lastValid: hop1 } } as unknown as ChainStop
    expect(ownSkullOf(rules, [spawn, hop1, ruled], PK, T)).toBeNull()
  })

  it('none for a chain that stands, a tall hop, or no key', () => {
    expect(ownSkullOf(null, [spawn], PK, T)).toBeNull()
    expect(ownSkullOf(undefined, [spawn], PK, T)).toBeNull()
    const tall = { source: 'relay', stop: { index: 1, action: hop1, lastValid: spawn, kind: 'tall', rule: 'tall-hop' } } as unknown as ChainStop
    expect(ownSkullOf(tall, [spawn, hop1], PK, T)).toBeNull()
    const stop = { source: 'rules', broken: { index: 2, action: hop2, lastValid: hop1 } } as unknown as ChainStop
    expect(ownSkullOf(stop, [spawn, hop1, hop2], '', T)).toBeNull()
  })
})
