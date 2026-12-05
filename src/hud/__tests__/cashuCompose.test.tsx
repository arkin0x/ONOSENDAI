/**
 * cashuCompose.test.tsx - the CASHU tile on the BAG's MAKE and its composer (owner, 2026-12-05: "lets add cashu as a
 * final option here (similar interface to message but not literally the same - appropriate text.) the icon should have
 * the bitcoin B lucide icon but say 'cashu'").
 *
 * - The tile: last, after BLUEPRINT (AGAIN still after it when there is one), the coin's lucide Bitcoin, the word CASHU.
 * - It opens HIDE CASHU over the bag; what it lines up closes the bag for the cards and keeps MAKE for the way back.
 * - A token the (mocked) mint calls unspent shows its amount and mint, and PLACE says the amount and goes; one spent,
 *   being spent, cut short, or not a token keeps PLACE off and says why in the card, never in a toast.
 * - What it lines up is exactly what MESSAGE lines up for the same words and token, so the same event goes out.
 * - /demo and something already lined up refuse it as they refuse MESSAGE.
 * - Its draft is MESSAGE's per-identity draft: a coin stood down by a switch comes back to its own identity only.
 *
 * The mint is a mock (fetch stubbed): nothing reaches a mint or a relay.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

;(globalThis as { window?: unknown }).window ??= globalThis
;(globalThis as { addEventListener?: unknown }).addEventListener ??= () => {}
;(globalThis as { removeEventListener?: unknown }).removeEventListener ??= () => {}
;(globalThis as { document?: unknown }).document ??= { body: { nodeType: 1 }, addEventListener: () => undefined, removeEventListener: () => undefined, querySelector: () => null, querySelectorAll: () => [] }
if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
    key: () => null,
    get length() { return mem.size },
  }
}

vi.mock('../../lib/relay', async (orig) => ({ ...(await orig() as object), onAuthChange: () => () => {}, signInFailed: () => false, publishMany: vi.fn(async () => ({ ok: true })), query: vi.fn(async () => []), queryAny: vi.fn(async () => []), queryEach: vi.fn(async () => []), relaySet: () => ['wss://relay.test'] }))
vi.mock('../../scene/CardSpin', () => ({ CardSpin: () => null }))
vi.mock('../../scene/ShardSpin', () => ({ ShardSpin: () => null }))
vi.mock('../../hooks/useCover', () => ({ useCover: () => () => undefined }))
// The windows go through a portal to document.body; drawn in place here.
vi.mock('react-dom', async (importOriginal) => ({ ...(await importOriginal<typeof import('react-dom')>()), createPortal: (children: unknown) => children }))

import { act, createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { mount, settled, textOf, type Host, type Mounted } from '../../test/elementRoot'
import { BagMake, MAKE_TILES, makeTile, makeTiles } from '../BagMake'
import { CASHU_INTRO, CashuCompose, cashuDraftOf, cashuMessageText } from '../CashuCompose'
import { MessageCompose } from '../MessageCompose'
import { StashModals } from '../StashModals'
import { SETTLE_MS } from '../useCashu'
import { useStash } from '../stash'
import { messageInnerTemplate } from '../../lib/hidden'
import { useBuilder } from '../../store/useBuilder'
import { useCyberspace } from '../../store/useCyberspace'
import { useShards, type PlacedLast } from '../../store/useShards'
import { useTerrain } from '../../store/useTerrain'
import { TOUR_BUILDS_NOTHING, setTouring } from '../../store/tourBuilds'
import { bagClosed, useBagOpen } from '../../terrain/bagOpen'
import { openBagOnMake } from '../../terrain/openBag'

const MINT = 'https://mint.example'
let n = 0
/** A fresh v3 token each time (useCashu keeps each token's answer for a minute): `sats` in two proofs. */
function token(sats = 21): string {
  n++
  const json = { token: [{ mint: MINT, proofs: [{ id: '00ad', amount: sats - 5, secret: `s${n}a`, C: '02aa' }, { id: '00ad', amount: 5, secret: `s${n}b`, C: '02bb' }] }], unit: 'sat' }
  return 'cashuA' + btoa(JSON.stringify(json))
}

/** What the mocked mint answers for every proof, and every request it got. */
let mintSays: 'UNSPENT' | 'SPENT' | 'PENDING' | 'DOWN' = 'UNSPENT'
const asked: string[] = []
const fetchMock = vi.fn(async (url: string, init?: { body?: string }) => {
  asked.push(String(url))
  if (mintSays === 'DOWN') throw new Error('offline')
  const ys = (JSON.parse(init?.body ?? '{}') as { Ys?: string[] }).Ys ?? []
  return { ok: true, json: async () => ({ states: ys.map((Y) => ({ Y, state: mintSays })) }) }
})

const S = () => useShards.getState()
const tiles = (m: Mounted): Host[] => m.all().filter((h) => h.type === 'button' && h.props['data-make'] !== undefined)
const box = (m: Mounted): Host => m.all().find((h) => h.type === 'textarea')!
const noteBox = (m: Mounted): Host => m.all().find((h) => h.type === 'input' && h.props['aria-label'] === 'Note')!
const placeButton = (m: Mounted): Host => m.buttons(/^PLACE/)[0]
const write = async (h: Host, text: string): Promise<void> => {
  await act(async () => { (h.props.onChange as (e: { target: { value: string } }) => void)({ target: { value: text } }) })
}
/** Past the settle timer, and the mock mint's answer in. */
const settle = async (): Promise<void> => {
  await new Promise((r) => setTimeout(r, SETTLE_MS + 30))
  await settled(20)
}
const cardText = (m: Mounted): string => textOf(m.all().find((h) => h.type === 'section' && String(h.props.className).includes('cashucompose__card'))!)

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock)
  mintSays = 'UNSPENT'
  asked.length = 0
  setTouring(false)
  useShards.setState({ pending: null, placedLast: null, deployStatus: 'idle', deployInto: null, mine: [] })
  useBuilder.setState({ messageDraft: null })
  useStash.getState().close()
  useTerrain.setState({ sheet: false, message: null })
  bagClosed()
  useBagOpen.setState({ returnTo: null })
})

afterEach(() => {
  setTouring(false)
  if (S().pending) S().cancelDeploy()
  useStash.getState().close()
  useBuilder.getState().exit()
  useTerrain.setState({ sheet: false })
  vi.unstubAllGlobals()
})

describe('the CASHU tile', () => {
  it('is last, after BLUEPRINT, on both lists, with words of its own', () => {
    expect(MAKE_TILES.at(-1)).toMatchObject({ id: 'cashu', word: 'CASHU', kind: 'message', coin: true })
    expect(makeTiles(false).map((t) => t.word).slice(-2)).toEqual(['BLUEPRINT', 'CASHU'])
    expect(makeTiles(true).at(-1)?.word).toBe('CASHU')
    expect(MAKE_TILES.at(-1)!.title).toMatch(/claim the sats/)
    expect(MAKE_TILES.at(-1)!.title).not.toMatch(/—/)
  })

  it('is drawn last with the coin\'s lucide Bitcoin and the word CASHU; AGAIN stays after it', async () => {
    const m = await mount(<BagMake />)
    const last = tiles(m).at(-1)!
    expect(last.props['data-make']).toBe('cashu')
    expect(textOf(last)).toBe('CASHU')
    const html = renderToString(<BagMake />)
    const cell = html.slice(html.indexOf('data-make="cashu"'))
    expect(cell.slice(0, cell.indexOf('</button>'))).toMatch(/lucide-bitcoin[^"]*itemthumb__icon--cashu/)
    await m.unmount()

    useShards.setState({ placedLast: { pending: { type: 'message', text: 'hello' } } as unknown as PlacedLast })
    const again = await mount(<BagMake />)
    expect(tiles(again).map(textOf).slice(-2)).toEqual(['CASHU', 'AGAIN'])
    await again.unmount()
  })
})

describe('the composer', () => {
  it('opens over the bag as HIDE CASHU; what it lines up closes the bag for the cards and keeps MAKE', async () => {
    openBagOnMake()
    const m = await mount(<StashModals />)
    await act(async () => { makeTile('cashu') })
    expect(useStash.getState().cashu).toBe(true)
    expect(useTerrain.getState().sheet).toBe(true)
    expect(m.says('Hide cashu')).toBe(true)
    expect(m.says(CASHU_INTRO)).toBe(true)
    expect(box(m).props.placeholder).toBe('Paste a cashu token')
    // One shared ✕ (ModalClose), as every window over the bag has.
    expect(m.all().filter((h) => h.type === 'button' && String(h.props.className).includes('modal-close')).length).toBe(1)

    await write(box(m), token())
    await settle()
    await act(async () => { (placeButton(m).props.onClick as () => void)() })
    expect(useStash.getState().cashu).toBe(false)
    expect(useTerrain.getState().sheet).toBe(false)
    expect(useBagOpen.getState().returnTo).toMatchObject({ tab: 'make' })
    await m.unmount()
  })

  it('a token the mint calls unspent: its amount and mint, then PLACE 21 SATS lines up the message carrying it', async () => {
    let done = 0
    const m = await mount(createElement(CashuCompose, { onDone: () => { done++ } }))
    expect(placeButton(m).props.disabled).toBe(true)
    expect(cardText(m)).toContain('NO TOKEN')
    const t = token(21)
    await write(box(m), `  cashu:${t}\n`)
    await settle()
    expect(asked).toEqual([`${MINT}/v1/checkstate`])
    expect(cardText(m)).toContain('21 sats')
    expect(cardText(m)).toContain('mint.example')
    expect(cardText(m)).toContain('UNCLAIMED')
    expect(cardText(m)).toMatch(/Whoever finds it can claim the 21 sats/)
    expect(textOf(placeButton(m))).toBe('PLACE 21 SATS')
    await write(noteBox(m), 'for the first one here ')
    await m.press('PLACE 21 SATS')
    expect(done).toBe(1)
    expect(S().pending).toEqual({ type: 'message', text: `for the first one here\n\n${t}` })
    expect(useTerrain.getState().message).toBeNull()
    await m.unmount()
  })

  it('a mint that cannot be reached is a warning, as in MESSAGE: PLACE still goes', async () => {
    mintSays = 'DOWN'
    const m = await mount(createElement(CashuCompose, { onDone: () => {} }))
    await write(box(m), token(8))
    await settle()
    expect(cardText(m)).toContain('COULD NOT BE CHECKED')
    expect(placeButton(m).props.disabled).toBe(false)
    await m.unmount()
  })

  it.each([
    ['spent', 'SPENT' as const, 'REDEEMED', /Already spent at mint\.example/],
    ['being spent', 'PENDING' as const, 'PENDING', /being spent right now/],
  ])('a token %s keeps PLACE off and says why in the card, never in a toast', async (_, says, status, line) => {
    mintSays = says
    const m = await mount(createElement(CashuCompose, { onDone: () => {} }))
    await write(box(m), token())
    await settle()
    expect(cardText(m)).toContain(status)
    expect(cardText(m)).toMatch(line)
    expect(placeButton(m).props.disabled).toBe(true)
    expect(textOf(placeButton(m))).toBe('PLACE CASHU')
    expect(useTerrain.getState().message).toBeNull()
    expect(S().pending).toBeNull()
    await m.unmount()
  })

  it.each([
    ['cut short', () => token().slice(0, 60), /will not read/],
    ['not a token', () => 'twenty one sats', /not a cashu token/],
    ['two tokens', () => `${token()} ${token()}`, /one token at a time/],
    ['words around it', () => `here ${token()}`, /Only the token goes in this box/],
  ])('%s: PLACE stays off and the card says why', async (_, field, line) => {
    const m = await mount(createElement(CashuCompose, { onDone: () => {} }))
    await write(box(m), field())
    await settle()
    expect(cardText(m)).toMatch(line)
    expect(placeButton(m).props.disabled).toBe(true)
    await m.unmount()
  })

  it('a token in the note keeps PLACE off and says so under it', async () => {
    const m = await mount(createElement(CashuCompose, { onDone: () => {} }))
    await write(box(m), token())
    await write(noteBox(m), `and ${token()}`)
    await settle()
    expect(placeButton(m).props.disabled).toBe(true)
    expect(m.says('The note cannot hold a token')).toBe(true)
    await m.unmount()
  })

  it('its words: plain, no em dash, no bare fee', () => {
    const words = [CASHU_INTRO, MAKE_TILES.at(-1)!.title]
    for (const w of words) {
      expect(w).not.toMatch(/—/)
      expect(w.replace(/(mint|network) fees?/g, '')).not.toMatch(/\bfees?\b/i)
    }
  })
})

describe('what goes out', () => {
  it('is exactly what MESSAGE lines up, and publishes, for the same words and token', async () => {
    const t = token(13)
    const cashu = await mount(createElement(CashuCompose, { onDone: () => {} }))
    await write(box(cashu), t)
    await write(noteBox(cashu), 'under the bridge')
    await settle()
    await cashu.press('PLACE 13 SATS')
    const fromCashu = S().pending
    S().cancelDeploy()
    await cashu.unmount()

    const message = await mount(createElement(MessageCompose, { onDone: () => {} }))
    await write(message.all().find((h) => h.type === 'textarea')!, `under the bridge\n\n${t}`)
    await settle()
    await message.press('PLACE MESSAGE')
    const fromMessage = S().pending
    await message.unmount()

    expect(fromCashu).toEqual(fromMessage)
    const at = { x: 1n, y: 2n, z: 3n }
    const text = (p: typeof fromCashu): string => (p as { text: string }).text
    expect(messageInnerTemplate(text(fromCashu), at, 0, 1700000000)).toEqual(messageInnerTemplate(text(fromMessage), at, 0, 1700000000))
    // A token alone is the token alone.
    expect(cashuMessageText(t, '  ')).toBe(t)
  })
})

describe('refused as MESSAGE is', () => {
  it('in /demo: the tile opens nothing and the line over the grid says why', () => {
    openBagOnMake()
    setTouring(true)
    makeTile('cashu')
    expect(useStash.getState().cashu).toBe(false)
    expect(useBagOpen.getState().refusal).toBe(TOUR_BUILDS_NOTHING)
  })

  it('with something already lined up: the tile opens nothing and says why', () => {
    openBagOnMake()
    useShards.setState({ pending: { type: 'message', text: 'mine' } as never })
    makeTile('cashu')
    expect(useStash.getState().cashu).toBe(false)
    expect(useBagOpen.getState().refusal).toBe('Finish or cancel what is lined up first.')
    useShards.setState({ pending: null })
  })
})

describe('the draft, per identity', () => {
  it('takes back a coin\'s draft as its token and note; a plain message\'s is left for MESSAGE', async () => {
    const t = token()
    expect(cashuDraftOf(`see you\n\n${t}`)).toEqual({ token: t, note: 'see you' })
    expect(cashuDraftOf('just words')).toBeNull()
    expect(cashuDraftOf(`${t} ${token()}`)).toBeNull()

    useBuilder.setState({ messageDraft: 'just words' })
    const m = await mount(createElement(CashuCompose, { onDone: () => {} }))
    expect(box(m).props.value).toBe('')
    expect(useBuilder.getState().messageDraft).toBe('just words')
    await m.unmount()
  })

  it('a coin stood down by a switch comes back to its own identity, never to another', async () => {
    const cs = useCyberspace.getState()
    const was = cs.identity
    const A = 'a'.repeat(64)
    const B = 'b'.repeat(64)
    useCyberspace.setState({ identity: { ...was, pubkey: A } })
    const t = token()
    useShards.setState({ pending: { type: 'message', text: cashuMessageText(t, 'for you') }, deployStatus: 'idle' })

    useCyberspace.setState({ identity: { ...was, pubkey: B } })
    expect(S().pending).toBeNull()
    const underB = await mount(createElement(CashuCompose, { onDone: () => {} }))
    expect(box(underB).props.value).toBe('')
    expect(noteBox(underB).props.value).toBe('')
    await underB.unmount()

    useCyberspace.setState({ identity: { ...was, pubkey: A } })
    const underA = await mount(createElement(CashuCompose, { onDone: () => {} }))
    expect(box(underA).props.value).toBe(t)
    expect(noteBox(underA).props.value).toBe('for you')
    // Taken: it does not come back a second time.
    expect(useBuilder.getState().messageDraft).toBeNull()
    await underA.unmount()
    useCyberspace.setState({ identity: was })
  })
})
