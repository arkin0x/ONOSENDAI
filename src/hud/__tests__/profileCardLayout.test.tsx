/**
 * profileCardLayout.test.tsx - someone's profile card (hud/ProfileView.tsx) measured in a real browser with the app's
 * own stylesheet at a 360x640 phone and a 1440x900 desktop: TARGET, and the whole action row under it, stands at the
 * same place while the kind 0 is looked for and once it is here, with its banner, about text, website and lightning
 * address, and when the kind 0 brings no banner (review of #1255: the row moved down about 170px when the profile
 * loaded; the owner's rule is no layout jumps).
 *
 * Nothing reaches a relay: the card is drawn for a kind 0 given here, and the page is set from a string with every
 * request refused but the stand-in pictures. Skipped, saying so, where Playwright's Chromium is not installed.
 */

import 'fake-indexeddb/auto'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { chromium, type Browser } from 'playwright'
import { layoutBrowser } from '../../test/layoutBrowser'

vi.hoisted(() => {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage ??= { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, String(v)) }, removeItem: (k: string) => { mem.delete(k) }, clear: () => { mem.clear() } }
  ;(globalThis as { WebSocket?: unknown }).WebSocket = class { static OPEN = 1; readyState = 0; send(): void {} close(): void {} addEventListener(): void {} removeEventListener(): void {} }
  ;(globalThis as { window?: unknown }).window ??= globalThis
})
vi.mock('../../lib/workers', () => ({ postProof: vi.fn(), cancelProof: vi.fn(), setProofHandler: vi.fn() }))
// Nothing here may reach a relay.
vi.mock('../../lib/relay', async (orig) => ({ ...(await orig() as object), publishMany: vi.fn(async () => ({ ok: true })), query: vi.fn(async () => []), queryAny: vi.fn(async () => []), relaySet: () => ['wss://relay.test'] }))
vi.mock('../../lib/chains', async (o) => ({ ...(await o<typeof import('../../lib/chains')>()), fetchChainEvents: vi.fn(async () => []), confirmChainEvents: vi.fn(async () => []), watchAuthor: vi.fn(() => () => {}) }))
vi.mock('../../scene/CardSpin', () => ({ CardSpin: () => null }))
// The profile cache knows them by their name alone, as it does once they have been seen in the world.
const P = 'ab'.repeat(32)
vi.mock('../../hooks/useProfile', () => ({ useProfile: (pk: string | null) => (pk === 'ab'.repeat(32) ? { pubkey: pk, name: 'Goose', picture: null, about: null, nip05: null, at: 1 } : null) }))
// A server render reads a zustand store's initial state; here each hook reads the live state.
vi.mock('zustand', async (importOriginal) => {
  const real = await importOriginal<typeof import('zustand')>()
  const live = (init: Parameters<typeof real.create>[0]) => { const hook = real.create(init); return Object.assign((sel: (s: unknown) => unknown = (x) => x) => sel(hook.getState()), hook) }
  return { ...real, create: (init?: Parameters<typeof real.create>[0]) => (init === undefined ? live : live(init)) }
})

import { ProfileCardView } from '../ProfileView'
import type { NostrEvent } from '../../lib/events'

const CSS = readFileSync(fileURLToPath(new URL('../../styles.css', import.meta.url)), 'utf8')
const CHAMFER = readFileSync(fileURLToPath(new URL('../ui/chamfer.css', import.meta.url)), 'utf8')
const HAVE_CHROMIUM = (() => { try { return existsSync(chromium.executablePath()) } catch { return false } })()
if (!HAVE_CHROMIUM) console.warn('profileCardLayout: Playwright Chromium is not installed here; the profile card layout test is skipped')

/** A 1x1 picture for the stand-in banner and avatar. */
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')

/** The reviewer's stand-in profile (scratch-rev1255/shots.mjs), with or without its banner. */
function kind0(withBanner: boolean): NostrEvent {
  const content: Record<string, string> = {
    name: 'Goose', display_name: 'Goose Prime',
    about: 'Builder of shards and keeper of the midwest speakeasy. Long about text that wraps over a few lines on a phone.',
    picture: 'https://img.test/pic.png', website: 'https://goose.example', lud16: 'goose@getalby.com',
  }
  if (withBanner) content.banner = 'https://img.test/banner.png'
  return { id: 'e'.repeat(64), pubkey: P, kind: 0, created_at: 1_700_000_000, sig: 'f'.repeat(128), tags: [], content: JSON.stringify(content) }
}

const page = (body: string): string => '<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1">'
  + `<style>${CHAMFER}\n${CSS}</style></head><body><div class="app">${body}</div></body></html>`

const draw = (event: NostrEvent | null, loading: boolean): string => renderToString(createElement(ProfileCardView, { pubkey: P, event, loading, onClose: () => {} }))

let browser: Browser | null = null
beforeAll(async () => { if (HAVE_CHROMIUM) browser = await layoutBrowser() }, 60_000)
afterAll(async () => { await browser?.close() })

type Seen = { target: number | null; row: number[]; banner: number | null; about: boolean; facts: number; status: boolean; bannerImg: boolean }

async function measure(w: number, h: number, html: string): Promise<Seen> {
  const touch = w < 800
  const ctx = await browser!.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch })
  try {
    const tab = await ctx.newPage()
    await tab.route('**/*', (r) => {
      const url = r.request().url()
      if (url.startsWith('data:')) return r.continue()
      if (url.startsWith('https://img.test/')) return r.fulfill({ status: 200, contentType: 'image/png', body: PNG })
      return r.abort()
    })
    await tab.setContent(page(html), { waitUntil: 'load' })
    return await tab.evaluate(() => {
      const buttons = [...document.querySelectorAll('.profilev__actions button')]
      const target = buttons.find((b) => /^TARGET/.test(b.textContent ?? ''))
      const banner = document.querySelector('.profilev__banner')
      const img = banner?.querySelector('img') as HTMLImageElement | null | undefined
      return {
        target: target ? target.getBoundingClientRect().top : null,
        row: buttons.map((b) => Math.round(b.getBoundingClientRect().top)),
        banner: banner ? banner.getBoundingClientRect().height : null,
        about: !!document.querySelector('.profilev__about'),
        facts: document.querySelectorAll('.profilev__facts > div').length,
        status: !!document.querySelector('.profilev__status'),
        bannerImg: !!img && img.complete && img.naturalWidth > 0,
      }
    })
  } finally {
    await ctx.close()
  }
}

describe.skipIf(!HAVE_CHROMIUM)('the profile card\'s actions do not move when the profile loads (no layout jumps)', () => {
  for (const [w, h] of [[360, 640], [1440, 900]] as const) {
    it(`at ${w}x${h}: TARGET stands at the same y while loading, loaded with a banner, and loaded without one`, async () => {
      const loading = await measure(w, h, draw(null, true))
      const loaded = await measure(w, h, draw(kind0(true), false))
      const bare = await measure(w, h, draw(kind0(false), false))
      // What is measured: the card while looking (status line, no kind 0 yet), then with everything the kind 0 brings.
      expect(loading.status).toBe(true)
      expect(loading.about).toBe(false)
      expect(loaded.about && loaded.facts === 2 && loaded.bannerImg).toBe(true)
      expect(loaded.status).toBe(false)
      expect(bare.bannerImg).toBe(false)
      // The banner's place is kept in every case.
      expect([loading.banner, loaded.banner, bare.banner]).toEqual([110, 110, 110])
      expect(loading.target).not.toBeNull()
      expect(loaded.target).toBe(loading.target)
      expect(bare.target).toBe(loading.target)
      // The whole row stays, not TARGET alone, and it is on the screen.
      expect(loaded.row).toEqual(loading.row)
      expect(bare.row).toEqual(loading.row)
      expect(loading.row).toHaveLength(5)
      expect(loading.target! + 34).toBeLessThanOrEqual(h)
    }, 60_000)
  }
})
