/**
 * markerGrantHost.test.ts - `?marker=<n>` gives Markers, and with them the Region Marker's blueprint at once, only where
 * the page may grant (lib/blueprint/devGrant.ts previewHost): a preview deployment or localhost. On the production host
 * (www.onosendai.tech, onosendai.tech) the switch is never read: no Markers, and the blueprint comes only the usual way,
 * with one of its four blocks held.
 */

import { afterEach, describe, expect, it, vi } from 'vitest'
import { MARKER_GIFT, giftDue } from '../../blueprint/gameBlueprint'
import { MARKER_TYPES } from '../markerRecipe'
import { markersGranted, readMarkerSwitch } from '../markerFlag'

const PK = 'c'.repeat(64)

/** A page at `host` opened with `?marker=3`, on a fresh device. */
function openAt(host: string): Map<string, string> {
  const store = new Map<string, string>()
  vi.stubGlobal('window', globalThis)
  vi.stubGlobal('location', { hostname: host, search: '?marker=3', href: `https://${host}/?marker=3` })
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, String(v)) },
    removeItem: (k: string) => { store.delete(k) },
  })
  readMarkerSwitch()
  return store
}

afterEach(() => {
  vi.unstubAllGlobals()
  readMarkerSwitch()
})

describe('the ?marker=<n> blueprint grant', () => {
  for (const host of ['www.onosendai.tech', 'onosendai.tech']) {
    it(`is never on at ${host}: no Markers, nothing remembered, the blueprint only with one of its blocks`, () => {
      const store = openAt(host)
      expect(markersGranted()).toBe(0)
      expect(store.size).toBe(0)
      expect(giftDue(MARKER_GIFT, PK, {})).toBe(false)
      for (const id of MARKER_TYPES) expect(giftDue(MARKER_GIFT, PK, { [id]: 1 })).toBe(true)
    })
  }

  it('is on at localhost: three Markers, and the blueprint at once', () => {
    openAt('localhost')
    expect(markersGranted()).toBe(3)
    expect(giftDue(MARKER_GIFT, PK, {})).toBe(true)
  })
})
