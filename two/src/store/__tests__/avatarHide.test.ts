/**
 * avatarHide.test.ts - the avatars hidden from view in the sector chip
 * (store/avatarHide.ts; owner, 2026-12-09, item #14):
 *
 * - A row's eye hides one avatar and shows it again; the master hides
 *   everyone, someone arriving later included, and a row's eye then shows
 *   just that one. Flipping the master starts a clean list.
 * - The choice is kept per identity under its own pubkey in IndexedDB
 *   (kvStore's moved prefixes), another identity's its own, switching
 *   deleting nothing.
 * - A record that cannot be read is nobody hidden; the list is bounded.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  AVATAR_HIDE_KEPT, AVATAR_HIDE_PREFIX, SHOW_ALL, forgetAvatarHide, hiddenIn, hideChoiceFor, hidesAny, parseHide,
  serializeHide, setHideChoice, toggleAllHidden, toggleAvatarHidden, withAll, withOne, useAvatarHideTick, outOfView,
} from '../avatarHide'
import { kvGet, movesToKv } from '../../lib/kvStore'
import { useCyberspace } from '../useCyberspace'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
}

const ALICE = 'a'.repeat(64)
const BOB = 'b'.repeat(64)
const CAROL = 'c'.repeat(64)
const DAVE = 'd'.repeat(64)
const asWho = (pubkey: string): void => useCyberspace.setState({ identity: { ...useCyberspace.getState().identity, pubkey } })

const clear = (): void => {
  for (const pk of [ALICE, BOB]) localStorage.removeItem(AVATAR_HIDE_PREFIX + pk)
  forgetAvatarHide()
}

let before: { pubkey: string; npub: string }
beforeEach(() => {
  before = useCyberspace.getState().identity
  clear()
  asWho(ALICE)
})
afterEach(() => {
  useCyberspace.setState({ identity: before })
  clear()
})

describe('the choice, worked out', () => {
  it('nobody is hidden to start with', () => {
    expect(hiddenIn(SHOW_ALL, CAROL)).toBe(false)
    expect(hidesAny(SHOW_ALL)).toBe(false)
  })

  it('a row hides one avatar and shows it again, leaving the rest alone', () => {
    const one = withOne(SHOW_ALL, CAROL, true)
    expect(hiddenIn(one, CAROL)).toBe(true)
    expect(hiddenIn(one, DAVE)).toBe(false)
    expect(hidesAny(one)).toBe(true)
    const back = withOne(one, CAROL, false)
    expect(hiddenIn(back, CAROL)).toBe(false)
    expect(back.except).toEqual([])
  })

  it('asking for what is already so changes nothing', () => {
    const one = withOne(SHOW_ALL, CAROL, true)
    expect(withOne(one, CAROL, true)).toBe(one)
    expect(withOne(SHOW_ALL, CAROL, false)).toBe(SHOW_ALL)
  })

  it('the master hides everyone, someone not yet seen included, and a row then shows just that one', () => {
    const all = withAll(true)
    expect(hiddenIn(all, CAROL)).toBe(true)
    expect(hiddenIn(all, 'e'.repeat(64))).toBe(true)
    const butCarol = withOne(all, CAROL, false)
    expect(hiddenIn(butCarol, CAROL)).toBe(false)
    expect(hiddenIn(butCarol, DAVE)).toBe(true)
    expect(butCarol.all).toBe(true)
    // Hiding her again takes her off the exceptions.
    expect(withOne(butCarol, CAROL, true).except).toEqual([])
  })

  it('a target or the avatar you follow is never out of view, hidden or not', () => {
    const all = withAll(true)
    expect(outOfView(all, CAROL, { targets: {} })).toBe(true)
    expect(outOfView(all, CAROL, { targets: { [CAROL]: {} } })).toBe(false)
    expect(outOfView(all, CAROL, { targets: {}, focus: CAROL })).toBe(false)
    expect(outOfView(SHOW_ALL, CAROL, { targets: {} })).toBe(false)
  })

  it('flipping the master starts a clean list either way', () => {
    expect(withAll(false)).toEqual({ all: false, except: [] })
    expect(withAll(true)).toEqual({ all: true, except: [] })
  })

  it('keeps at most AVATAR_HIDE_KEPT pubkeys, the newest', () => {
    let c = SHOW_ALL
    const keys = Array.from({ length: AVATAR_HIDE_KEPT + 3 }, (_, i) => i.toString(16).padStart(64, '0'))
    for (const k of keys) c = withOne(c, k, true)
    expect(c.except).toHaveLength(AVATAR_HIDE_KEPT)
    expect(hiddenIn(c, keys[0])).toBe(false)
    expect(hiddenIn(c, keys[keys.length - 1])).toBe(true)
  })
})

describe('the record', () => {
  it('reads back what was written', () => {
    const c = withOne(withAll(true), CAROL, false)
    expect(parseHide(serializeHide(c))).toEqual(c)
  })

  it('anything unreadable is nobody hidden', () => {
    for (const raw of [null, '', 'x', '1', 'null', '[]', '{"all":"yes"}']) {
      const c = parseHide(raw)
      expect(hidesAny(c), String(raw)).toBe(false)
    }
  })

  it('drops entries that are not pubkeys, and repeats', () => {
    const c = parseHide(JSON.stringify({ all: false, except: [CAROL, 'nope', 7, CAROL, DAVE.toUpperCase(), DAVE] }))
    expect(c.except).toEqual([CAROL, DAVE])
  })
})

describe('kept per identity in IndexedDB', () => {
  it('is a record IndexedDB keeps, under the identity\'s own pubkey', () => {
    expect(movesToKv(AVATAR_HIDE_PREFIX + ALICE)).toBe(true)
    toggleAvatarHidden(CAROL)
    expect(parseHide(kvGet(AVATAR_HIDE_PREFIX + ALICE))).toEqual({ all: false, except: [CAROL] })
  })

  it('a row\'s eye and the master turn and stay across a reload', () => {
    toggleAvatarHidden(CAROL)
    forgetAvatarHide()
    expect(hiddenIn(hideChoiceFor(ALICE), CAROL)).toBe(true)
    toggleAvatarHidden(CAROL)
    expect(hiddenIn(hideChoiceFor(ALICE), CAROL)).toBe(false)
    toggleAllHidden()
    forgetAvatarHide()
    expect(hideChoiceFor(ALICE).all).toBe(true)
    toggleAllHidden()
    expect(hidesAny(hideChoiceFor(ALICE))).toBe(false)
  })

  it('another identity has its own choice, and switching between them deletes neither', () => {
    toggleAvatarHidden(CAROL)
    asWho(BOB)
    expect(hidesAny(hideChoiceFor(BOB))).toBe(false)
    toggleAllHidden()
    asWho(ALICE)
    expect(hideChoiceFor(ALICE)).toEqual({ all: false, except: [CAROL] })
    expect(hideChoiceFor(BOB).all).toBe(true)
  })

  it('the same text reads as the same object, so a memo keyed on it holds', () => {
    toggleAvatarHidden(CAROL)
    expect(hideChoiceFor(ALICE)).toBe(hideChoiceFor(ALICE))
  })

  it('every change ticks, so what reads it draws again', () => {
    const n = useAvatarHideTick.getState().n
    toggleAvatarHidden(CAROL)
    expect(useAvatarHideTick.getState().n).toBe(n + 1)
  })

  it('without an identity, nothing is written', () => {
    setHideChoice(withAll(true), '')
    expect(kvGet(AVATAR_HIDE_PREFIX)).toBeNull()
  })
})
