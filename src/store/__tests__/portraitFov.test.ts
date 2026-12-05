/**
 * portraitFov.test.ts - Settings > Interface > Field of view (portrait)
 * (store/portraitFov.ts; owner, 2026-12-05): the angle across, kept per
 * identity in IndexedDB, `?fov=NN` over it for a page's life, and the camera
 * angle it makes: only on a screen taller than wide, never on TV, and FOV
 * whenever no choice is made.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  PORTRAIT_FOV_MAX, PORTRAIT_FOV_MIN, PORTRAIT_FOV_PREFIX, acrossFor, lensFov, parseAcross, portraitAcross,
  resetPortraitFov, setPortraitAcross, storedAcrossFor, urlAcross,
} from '../portraitFov'
import { kvGet, movesToKv } from '../../lib/kvStore'
import { useCyberspace } from '../useCyberspace'
import { FOV, FOV_VERTICAL_MAX, FOV_VERTICAL_MIN, acrossFov, verticalFov } from '../../scene/camera'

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
const asWho = (pubkey: string): void => useCyberspace.setState({ identity: { ...useCyberspace.getState().identity, pubkey } })
/** A phone held upright, 412 by 915 CSS px. */
const PHONE = 412 / 915

const clear = (): void => {
  localStorage.removeItem(PORTRAIT_FOV_PREFIX + ALICE)
  localStorage.removeItem(PORTRAIT_FOV_PREFIX + BOB)
  resetPortraitFov()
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

describe('the setting, kept per identity', () => {
  it('makes no choice until one is made, and its record is one IndexedDB keeps', () => {
    expect(portraitAcross()).toBeNull()
    expect(movesToKv(PORTRAIT_FOV_PREFIX + ALICE)).toBe(true)
  })

  it('keeps a choice under the identity\'s own pubkey, across a reload', () => {
    setPortraitAcross(60)
    expect(kvGet(PORTRAIT_FOV_PREFIX + ALICE)).toBe('60')
    resetPortraitFov()
    expect(portraitAcross()).toBe(60)
  })

  it('keeps another identity\'s choice its own, and switching deletes nothing', () => {
    setPortraitAcross(70)
    asWho(BOB)
    expect(portraitAcross()).toBeNull()
    setPortraitAcross(40)
    asWho(ALICE)
    expect(portraitAcross()).toBe(70)
    expect(storedAcrossFor(BOB)).toBe(40)
  })

  it('RESET goes back to no choice', () => {
    setPortraitAcross(80)
    setPortraitAcross(null)
    expect(portraitAcross()).toBeNull()
    expect(kvGet(PORTRAIT_FOV_PREFIX + ALICE)).toBe('default')
  })

  it('holds a choice to the slider\'s ends and whole degrees', () => {
    setPortraitAcross(5)
    expect(portraitAcross()).toBe(PORTRAIT_FOV_MIN)
    setPortraitAcross(300)
    expect(portraitAcross()).toBe(PORTRAIT_FOV_MAX)
    setPortraitAcross(61.6)
    expect(portraitAcross()).toBe(62)
  })

  it('reads anything that is not a number as no choice', () => {
    for (const t of [null, '', 'default', 'wide', '-5', '1e9', 'NaN']) expect(parseAcross(t)).toBeNull()
    localStorage.setItem(PORTRAIT_FOV_PREFIX + ALICE, 'wide')
    expect(storedAcrossFor(ALICE)).toBeNull()
  })
})

describe('?fov=NN', () => {
  it('reads the angle across from the address, held to the slider\'s ends', () => {
    expect(urlAcross('?fov=60')).toBe(60)
    expect(urlAcross('?tv=1&fov=10')).toBe(PORTRAIT_FOV_MIN)
    expect(urlAcross('?fov=500')).toBe(PORTRAIT_FOV_MAX)
    expect(urlAcross('?fov=wide')).toBeNull()
    expect(urlAcross('')).toBeNull()
  })

  it('wins over the stored choice for the page, without writing it', () => {
    setPortraitAcross(40)
    resetPortraitFov('?fov=75')
    expect(portraitAcross()).toBe(75)
    expect(acrossFor(BOB)).toBe(75)
    expect(storedAcrossFor(ALICE)).toBe(40)
  })

  it('ends once the slider moves or RESET is pressed', () => {
    resetPortraitFov('?fov=75')
    setPortraitAcross(50)
    expect(portraitAcross()).toBe(50)
    resetPortraitFov('?fov=75')
    setPortraitAcross(null)
    expect(portraitAcross()).toBeNull()
  })
})

describe('the camera angle it makes (lensFov)', () => {
  it('is FOV with no choice made, upright or not, on TV or not: nothing changes at the default', () => {
    for (const aspect of [PHONE, 0.75, 1, 16 / 9]) for (const tv of [false, true]) expect(lensFov(null, aspect, tv)).toBe(FOV)
  })

  it('applies only while the screen is taller than wide', () => {
    expect(lensFov(60, PHONE, false)).not.toBe(FOV)
    expect(lensFov(60, 1, false)).toBe(FOV)
    expect(lensFov(60, 16 / 9, false)).toBe(FOV)
    expect(lensFov(60, 0, false)).toBe(FOV)
  })

  it('never applies on TV', () => {
    expect(lensFov(60, PHONE, true)).toBe(FOV)
  })

  it('gives the chosen angle across on the screen it is worked out for', () => {
    const v = lensFov(60, PHONE, false)
    expect(acrossFov(v, PHONE)).toBeCloseTo(60, 6)
    expect(v).toBeGreaterThan(FOV)
  })

  it('today\'s look on this phone is about 26 degrees across', () => {
    expect(acrossFov(FOV, PHONE)).toBeCloseTo(26.4, 1)
    expect(verticalFov(acrossFov(FOV, PHONE), PHONE)).toBeCloseTo(FOV, 6)
  })

  it('stays between the narrowest and widest vertical angles, so the picture never flips', () => {
    expect(lensFov(PORTRAIT_FOV_MAX, PHONE, false)).toBe(FOV_VERTICAL_MAX)
    expect(lensFov(PORTRAIT_FOV_MIN, 0.99, false)).toBe(FOV_VERTICAL_MIN)
    for (const aspect of [0.2, PHONE, 0.75, 0.99]) for (let a = PORTRAIT_FOV_MIN; a <= PORTRAIT_FOV_MAX; a += 5) {
      const v = lensFov(a, aspect, false)
      expect(v).toBeGreaterThanOrEqual(FOV_VERTICAL_MIN)
      expect(v).toBeLessThanOrEqual(FOV_VERTICAL_MAX)
    }
  })
})
