/**
 * portalCards.test.tsx - the deploy bar's PORTAL and PORTAL NAME cards
 * (hud/deploy/portalCards.tsx; DECK-0003 §3.6; the approved card design):
 * first in a portal's deck, SELECT · AVATAR · PICK · PASTE with RETURN kept
 * for the whole deploy once lined up, the destination as the value and its
 * distance and hop time as a one-line foot, the name off until it leads
 * somewhere, and during SELECT the PORTAL card alone with HIDE as CONFIRM.
 * PASTE text that is not a coordinate says so in red and hides nothing; a
 * PICK sheet closed with nothing picked leaves SELECT going.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { renderToStaticMarkup } from 'react-dom/server'
import { mount, type Host } from '../../test/elementRoot'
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

import { usePortalCards, destinationFoot, destinationValue, SELECT_STRIP } from '../deploy/portalCards'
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
async function cardsNow(on = true, tooBig = false): Promise<DeployCardSpec[]> {
  let out: DeployCardSpec[] = []
  function Probe(): null { out = usePortalCards({ on, tooBig }); return null }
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
  usePortalDraft.setState({ key: null, to: null, source: 'select', label: '', prefill: null, selecting: null, spot: null, returnTo: null, pasteBad: false })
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
    expect(html(portal)).toContain('PICK IT AFTER HIDE')
    expect(html(name)).not.toMatch(/<input[^>]*disabled/)
  })

  it('the value is where it leads, the foot how far and how long, on one line', async () => {
    usePortalDraft.getState().set({ source: 'avatar', to: portalTo(positionHex(there, 0)), label: 'Upper deck' })
    const [portal] = await cardsNow()
    expect(html(portal)).toContain('→ Upper deck')
    expect(html(portal)).toContain('dcard__oneline')
    // The time leads, so a phone that cuts the line never cuts the time.
    expect(destinationFoot(portalTo(positionHex(there, 0)), { x: 0n, y: 0n, z: 0n }, '40 s', false, 0)).toMatch(/^HOP 40 S · /)
    expect(destinationFoot(portalTo(positionHex(there, 1)), { x: 0n, y: 0n, z: 0n }, null, true, 0)).toMatch(/^ROUTE · I-SPACE · /)
    // An unnamed destination: the coordinate's first 8 hex, with no ellipsis of its own to double up with the cut.
    const hex = positionHex(there, 0)
    expect(destinationValue(portalTo(hex), '')).toBe(`→ ${hex.slice(0, 8)}`)
    expect(destinationValue(portalTo(hex), 'Upper deck')).toBe('→ Upper deck')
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
    // A dimmed card says why in its foot.
    expect(html(name)).toContain('NEEDS A DESTINATION')
    expect(html(name)).not.toContain('WHAT ENTER CALLS IT')
    expect(CARDS).toContain("if (p === null) set({ source: 'none', to: null })")
  })
})

/** The PORTAL card on its own, mounted, to press and type in. */
async function portalCard(): Promise<Awaited<ReturnType<typeof mount>>> {
  function Card(): JSX.Element { const [portal] = usePortalCards({ on: true }); return <>{portal.body}</> }
  return mount(<Card />)
}
const field = (all: Host[]): Host | undefined => all.find((h) => h.type === 'input' && h.props['aria-label'] === 'Destination coordinate')
const type = async (h: Host, value: string): Promise<void> => {
  ;(h.props.onChange as (e: { target: { value: string } }) => void)({ target: { value } })
  await new Promise((r) => setTimeout(r, 5))
}

describe('PASTE', () => {
  it('text that is not a coordinate: no destination, NOT A COORDINATE in red, a red dot on PORTAL', async () => {
    const m = await portalCard()
    try {
      await m.press('PASTE')
      await type(field(m.all())!, 'upper deck')
      expect(usePortalDraft.getState()).toMatchObject({ source: 'paste', to: null, pasteBad: true })
      const [portal] = await cardsNow()
      expect(portal.warn).toBe('red')
      // A coordinate after all: it leads there, and the warning goes.
      await type(field(m.all())!, positionHex(there, 0))
      expect(usePortalDraft.getState().to?.hex).toBe(positionHex(there, 0))
      expect(usePortalDraft.getState().pasteBad).toBe(false)
      expect((await cardsNow())[0].warn).toBeNull()
    } finally {
      await m.unmount()
    }
    const QUIET: StripInput = { lookRefusal: null, objectRefusal: null, bagRefusal: null, placedHere: false, roomName: null, chestName: null, cardsLocal: null, leftRegion: false, cut: null, outside: null, shallow: true, shallowTitle: 'shallow', pastTitle: 'past' }
    expect(stripFor({ ...QUIET, portalPasteBad: true })).toMatchObject({ tone: 'red', label: 'NOT A COORDINATE', go: 'portal' })
    expect(BAR).toContain('|| portalTooBig || pasteBad}')
    // Only this deploy's draft, and only while the PORTAL card is there to fix it (never under LIVE LINK).
    expect(BAR).toContain("usePortalDraft((s) => s.key === deployKey && s.source === 'paste' && s.pasteBad) && portalHere")
  })

  it('the field can be emptied: it stays empty, and leads where it did before PASTE', async () => {
    usePortalDraft.getState().set({ source: 'avatar', to: portalTo(positionHex(there, 0)) })
    const m = await portalCard()
    try {
      await m.press('PASTE')
      expect(field(m.all())!.props.value).toBe(positionHex(there, 0))
      await type(field(m.all())!, '')
      expect(field(m.all())!.props.value).toBe('')
      expect(usePortalDraft.getState()).toMatchObject({ pasteBad: false })
      expect(usePortalDraft.getState().to?.hex).toBe(positionHex(there, 0))
    } finally {
      await m.unmount()
    }
  })

  it('junk, BACK, PASTE again: an emptied field still leads where the portal led before the first PASTE', async () => {
    usePortalDraft.getState().set({ source: 'avatar', to: portalTo(positionHex(there, 0)) })
    const m = await portalCard()
    try {
      await m.press('PASTE')
      await type(field(m.all())!, 'junk')
      await m.press('BACK')
      await m.press('PASTE')
      await type(field(m.all())!, '')
      expect(usePortalDraft.getState().to?.hex).toBe(positionHex(there, 0))
    } finally {
      await m.unmount()
    }
  })

  it('another choice clears the warning', async () => {
    usePortalDraft.setState({ source: 'paste', pasteBad: true })
    usePortalDraft.getState().set({ source: 'select', to: null })
    expect(usePortalDraft.getState().pasteBad).toBe(false)
  })
})

describe('PICK during SELECT', () => {
  it('opening the sheet leaves SELECT going: only a place picked ends it', async () => {
    // The sheet goes to the body (createPortal): a host the test renderer can hold.
    vi.stubGlobal('document', { body: Object.defineProperties({ type: 'body', props: {}, children: [] }, { nodeType: { value: 1 } }) })
    usePortalDraft.setState({ selecting: { at: there, plane: 0, cursor: there, buildStep: null, height: 4, heightAuto: false } })
    const m = await portalCard()
    try {
      await m.press('PICK')
      expect(usePortalDraft.getState().selecting).not.toBeNull()
      expect(usePortalDraft.getState().source).toBe('select')
    } finally {
      await m.unmount()
      vi.unstubAllGlobals()
    }
  })
})

describe('the PORTAL tile', () => {
  it('a red dot when the portal is too big to go inline', async () => {
    expect((await cardsNow(true, true))[0].warn).toBe('red')
    expect((await cardsNow(true, false))[0].warn).toBeNull()
  })
})

describe('SELECT in the bar', () => {
  const QUIET: StripInput = { lookRefusal: null, objectRefusal: null, bagRefusal: null, placedHere: false, roomName: null, chestName: null, cardsLocal: null, leftRegion: false, cut: null, outside: null, shallow: true, shallowTitle: 'shallow', pastTitle: 'past' }

  it('the status line says what SELECT needs; a portal too big for inline says so in red', async () => {
    expect(stripFor({ ...QUIET, selecting: true })).toMatchObject({ label: SELECT_STRIP.label, text: SELECT_STRIP.text, go: 'portal' })
    expect(stripFor({ ...QUIET, portalTooBig: 'too big' })).toMatchObject({ tone: 'red', label: 'TOO BIG', go: 'portal' })
  })

  it('the deck shows PORTAL after MOVE and STEP, as placing has them (review of #1149; owner, 2026-12-18), HIDE reads CONFIRM (off on the portal itself), and CANCEL and Escape go back to aiming', async () => {
    expect(BAR).toContain('const cards = selecting && portalCards.length > 0 ? [...lead, stepCard, portalCards[0]] :')
    expect(BAR).toContain("{selecting ? 'CONFIRM' :")
    expect(BAR).toContain('disabled={selecting ? working || selfLoop :')
    expect(BAR.match(/if \(usePortalDraft\.getState\(\)\.selecting\) cancelPortalSelect\(\)/g)?.length).toBe(2)
  })
})
