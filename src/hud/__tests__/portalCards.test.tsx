/**
 * portalCards.test.tsx - the deploy bar's PORTAL and PORTAL NAME cards
 * (hud/deploy/portalCards.tsx; DECK-0003 §3.6; the approved card design):
 * first in a portal's deck, SELECT · AVATAR · PICK · PASTE with RETURN kept
 * for the whole deploy once lined up, the destination as the value and its
 * distance and hop time as a one-line foot, the name off until it leads
 * somewhere, and during SELECT the PORTAL card alone with HIDE as CONFIRM.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { renderToStaticMarkup } from 'react-dom/server'
import { mount } from '../../test/elementRoot'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../ShardThumb', () => ({ ShardThumb: () => null }))

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
}

import { usePortalCards, destinationFoot, SELECT_STRIP } from '../deploy/portalCards'
import { CARD_ART } from '../deploy/cardArt'
import { stripFor, type StripInput } from '../deploy/strip'
import type { DeployCardSpec } from '../deploy/DeployCards'
import { portalDraftKey, seedPortalDraft, usePortalDraft } from '../../store/portalDraft'
import { useShards } from '../../store/useShards'
import { portalTo } from '../../lib/portal'
import { positionHex } from '../../lib/events'

const BAR = readFileSync(join(__dirname, '..', 'DeployBar.tsx'), 'utf8')
const CARDS = readFileSync(join(__dirname, '..', 'deploy', 'portalCards.tsx'), 'utf8')

/** The cards the hook gives, from a component that calls it, mounted as the app mounts it (the stores read live). */
async function cardsNow(on = true): Promise<DeployCardSpec[]> {
  let out: DeployCardSpec[] = []
  function Probe(): null { out = usePortalCards({ on }); return null }
  const m = await mount(<Probe />)
  await m.unmount()
  return out
}
const html = (c: DeployCardSpec): string => renderToStaticMarkup(<>{c.body}</>)
const lit = (markup: string): string[] => [...markup.matchAll(/aria-pressed="true"[^>]*>([^<]+)</g)].map((m) => m[1])
const choices = (markup: string): string[] => [...markup.matchAll(/aria-pressed="(?:true|false)"[^>]*>([^<]+)</g)].map((m) => m[1])

const there = { x: 1n << 40n, y: 5n, z: 9n }

beforeEach(() => {
  useShards.setState({ pending: { type: 'shard', shardId: 'door' } as never })
  usePortalDraft.setState({ key: null, to: null, source: 'select', label: '', prefill: null, selecting: null, spot: null, returnTo: null })
  seedPortalDraft(portalDraftKey(useShards.getState().pending))
})

describe('the PORTAL cards', () => {
  it('two cards, PORTAL then PORTAL NAME, each with its own animation; none for a build with no portal', async () => {
    const cards = await cardsNow()
    expect(cards.map((c) => c.id)).toEqual(['portal', 'portalname'])
    expect(cards.map((c) => c.label)).toEqual(['PORTAL', 'PORTAL NAME'])
    for (const c of cards) expect(Object.keys(CARD_ART)).toContain(c.art)
    expect(await cardsNow(false)).toEqual([])
  })

  it('SELECT first and lit by default; NONE lives in PICK\'s sheet; the name is open for SELECT', async () => {
    const [portal, name] = await cardsNow()
    expect(choices(html(portal))).toEqual(['SELECT', 'AVATAR', 'PICK', 'PASTE'])
    expect(lit(html(portal))).toEqual(['SELECT'])
    expect(html(portal)).toContain('ENDPOINT: CURSOR, AFTER HIDE')
    expect(html(name)).not.toMatch(/<input[^>]*disabled/)
  })

  it('the value is where it leads, the foot how far and how long, on one line', async () => {
    usePortalDraft.getState().set({ source: 'avatar', to: portalTo(positionHex(there, 0)), label: 'Upper deck' })
    const [portal] = await cardsNow()
    expect(html(portal)).toContain('→ Upper deck')
    expect(html(portal)).toContain('dcard__oneline')
    expect(destinationFoot(portalTo(positionHex(there, 0)), { x: 0n, y: 0n, z: 0n }, '40 s', false, 0)).toMatch(/ · HOP 40 S$/)
    expect(destinationFoot(portalTo(positionHex(there, 1)), { x: 0n, y: 0n, z: 0n }, null, true, 0)).toMatch(/ · I-SPACE · ROUTE$/)
  })

  it('RETURN, once lined up, stays a choice for the whole deploy', async () => {
    usePortalDraft.setState({ prefill: { to: portalTo(positionHex(there, 0)), label: 'Start' }, key: null })
    seedPortalDraft(portalDraftKey(useShards.getState().pending))
    expect(lit(html((await cardsNow())[0]))).toEqual(['RETURN'])
    usePortalDraft.getState().set({ source: 'avatar', to: portalTo(positionHex(there, 0)) })
    expect(choices(html((await cardsNow())[0]))).toEqual(['SELECT', 'AVATAR', 'PICK', 'PASTE', 'RETURN'])
  })

  it('NONE (from PICK\'s sheet) lights PICK, leads nowhere, and turns the name off', async () => {
    usePortalDraft.getState().set({ source: 'none', to: null })
    const [portal, name] = await cardsNow()
    expect(lit(html(portal))).toEqual(['PICK'])
    expect(html(portal)).toContain('NOWHERE')
    expect(name.dim).toBe(true)
    expect(html(name)).toMatch(/<input[^>]*disabled/)
    expect(CARDS).toContain("if (p === null) set({ source: 'none', to: null })")
  })
})

describe('SELECT in the bar', () => {
  const QUIET: StripInput = { lookRefusal: null, objectRefusal: null, bagRefusal: null, placedHere: false, roomName: null, chestName: null, cardsLocal: null, leftRegion: false, cut: null, outside: null, shallow: true, shallowTitle: 'shallow', pastTitle: 'past' }

  it('the status line says what SELECT needs; a portal too big for inline says so in red', async () => {
    expect(stripFor({ ...QUIET, selecting: true })).toMatchObject({ label: SELECT_STRIP.label, text: SELECT_STRIP.text, go: 'portal' })
    expect(stripFor({ ...QUIET, portalTooBig: 'too big' })).toMatchObject({ tone: 'red', label: 'TOO BIG', go: 'portal' })
  })

  it('the deck shows PORTAL alone, HIDE reads CONFIRM (off on the portal itself), and CANCEL and Escape go back to aiming', async () => {
    expect(BAR).toContain('const cards = selecting && portalCards.length > 0 ? [portalCards[0]] :')
    expect(BAR).toContain("{selecting ? 'CONFIRM' :")
    expect(BAR).toContain('disabled={selecting ? working || selfLoop :')
    expect(BAR.match(/if \(usePortalDraft\.getState\(\)\.selecting\) cancelPortalSelect\(\)/g)?.length).toBe(2)
  })
})
