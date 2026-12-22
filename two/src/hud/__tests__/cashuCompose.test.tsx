/**
 * cashuCompose.test.tsx - the CASHU tile on the BAG's MAKE and its composer (owner, 2026-12-05: "lets add cashu as a
 * final option here (similar interface to message but not literally the same - appropriate text.) the icon should have
 * the bitcoin B lucide icon but say 'cashu'").
 *
 * - The tile: last, after BLUEPRINT (AGAIN still after it when there is one), the coin's lucide Bitcoin, the word CASHU.
 * - It opens HIDE CASHU over the bag; what it lines up closes the bag for the cards and keeps MAKE for the way back.
 * - A token the (mocked) mint calls unspent shows its amount (in its own unit) and mint, and PLACE says the amount, asks
 *   the mint once more, and goes; one spent (then or since), being spent, cut short, mixing mints, or not a token keeps
 *   PLACE off and says why in the card, never in a toast. The chip and the sentence say the same word.
 * - What it lines up publishes exactly what MESSAGE publishes for the same words and token.
 * - /demo and something already lined up refuse it as they refuse MESSAGE.
 * - Its draft is its own, per identity, apart from MESSAGE's: neither overwrites the other, and a letter is never cut
 *   down into it.
 * - The window keeps above a phone's keyboard (useVisualViewport, on for this window only).
 * - useCashu keeps each answer with its token: a new token is never shown the last one's answer.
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
const fit = vi.hoisted(() => ({ calls: [] as boolean[] }))
vi.mock('../../hooks/useVisualViewport', () => ({ useVisualViewport: (_ref: unknown, active = true) => { fit.calls.push(active) } }))
// The windows go through a portal to document.body; drawn in place here.
vi.mock('react-dom', async (importOriginal) => ({ ...(await importOriginal<typeof import('react-dom')>()), createPortal: (children: unknown) => children }))

import { act, createElement, useState } from 'react'
import { renderToString } from 'react-dom/server'
import { mount, settled, textOf, type Host, type Mounted } from '../../test/elementRoot'
import { BagMake, MAKE_TILES, makeTile, makeTiles } from '../BagMake'
import { CASHU_INTRO, CashuCompose, cashuCheck, cashuDraftOf, cashuMessageText } from '../CashuCompose'
import { MessageCompose } from '../MessageCompose'
import { StashModals } from '../StashModals'
import { RECHECK_LIMIT_MS, SETTLE_MS, recheckCashu, useCashu, type CashuView } from '../useCashu'
import { useStash } from '../stash'
import { messageInnerTemplate } from '../../lib/hidden'
import { cashuLabel, decodeCashuToken, findCashuToken } from '../../lib/cashu'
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
function token(sats = 21, unit = 'sat', mint2?: string): string {
  n++
  const entries = [{ mint: MINT, proofs: [{ id: '00ad', amount: sats - 5, secret: `s${n}a`, C: '02aa' }, { id: '00ad', amount: 5, secret: `s${n}b`, C: '02bb' }] }]
  if (mint2) entries.push({ mint: mint2, proofs: [{ id: '00ae', amount: 1, secret: `s${n}c`, C: '02cc' }] })
  return 'cashuA' + btoa(JSON.stringify({ token: entries, unit }))
}

/** What the mocked mint answers for every proof, and every request it got. HANG: no answer, ever. */
let mintSays: 'UNSPENT' | 'SPENT' | 'PENDING' | 'DOWN' | 'HANG' = 'UNSPENT'
const asked: string[] = []
const fetchMock = vi.fn(async (url: string, init?: { body?: string }) => {
  asked.push(String(url))
  if (mintSays === 'DOWN') throw new Error('offline')
  if (mintSays === 'HANG') return new Promise<never>(() => {})
  const ys = (JSON.parse(init?.body ?? '{}') as { Ys?: string[] }).Ys ?? []
  return { ok: true, json: async () => ({ states: ys.map((Y) => ({ Y, state: mintSays })) }) }
})

const S = () => useShards.getState()
const tiles = (m: Mounted): Host[] => m.all().filter((h) => h.type === 'button' && h.props['data-make'] !== undefined)
const box = (m: Mounted): Host => m.all().find((h) => h.type === 'textarea')!
const noteBox = (m: Mounted): Host => m.all().find((h) => h.type === 'input' && h.props['aria-label'] === 'Note')!
/** The row's last button: PLACE, or CHECKING… while it asks the mint again. */
const placeButton = (m: Mounted): Host => m.buttons(/^(PLACE|CHECKING)/)[0]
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
  useBuilder.setState({ messageDraft: null, cashuDraft: null })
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
  it('opens over the bag as HIDE CASHU, kept above the keyboard; what it lines up closes the bag and keeps MAKE', async () => {
    openBagOnMake()
    const m = await mount(<StashModals />)
    fit.calls.length = 0
    await act(async () => { makeTile('cashu') })
    expect(useStash.getState().cashu).toBe(true)
    expect(useTerrain.getState().sheet).toBe(true)
    expect(m.says('Hide cashu')).toBe(true)
    expect(m.says(CASHU_INTRO)).toBe(true)
    expect(box(m).props.placeholder).toBe('Paste a cashu token')
    // The window follows the visual viewport (above a phone's keyboard), and lays out to keep PLACE in sight.
    expect(fit.calls).toContain(true)
    expect(m.all().some((h) => String(h.props.className).includes('stash-modal--cashu'))).toBe(true)
    // One shared ✕ (ModalClose), as every window over the bag has.
    expect(m.all().filter((h) => h.type === 'button' && String(h.props.className).includes('modal-close')).length).toBe(1)

    await write(box(m), token())
    await settle()
    await act(async () => { (placeButton(m).props.onClick as () => void)() })
    await settled(20)
    expect(useStash.getState().cashu).toBe(false)
    expect(useTerrain.getState().sheet).toBe(false)
    expect(useBagOpen.getState().returnTo).toMatchObject({ tab: 'make' })
    await m.unmount()
  })

  it('MESSAGE\'s window is not held to the keyboard: only this one asks', async () => {
    const m = await mount(<StashModals />)
    fit.calls.length = 0
    await act(async () => { useStash.getState().openMessage() })
    expect(fit.calls.length).toBeGreaterThan(0)
    expect(fit.calls.every((on) => on === false)).toBe(true)
    await m.unmount()
  })

  it('a token the mint calls unspent: its amount and mint, then PLACE 21 SATS asks again and lines up the message', async () => {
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
    // What the mint says, said as the mint's: not a promise that the token is good.
    expect(cardText(m)).toContain('The mint says this is unclaimed so far. Whoever finds it can claim the 21 sats.')
    expect(textOf(placeButton(m))).toBe('PLACE 21 SATS')
    await write(noteBox(m), 'for the first one here ')
    await m.press('PLACE 21 SATS')
    await settled(20)
    // Asked once more as PLACE was pressed.
    expect(asked.length).toBe(2)
    expect(done).toBe(1)
    expect(S().pending).toEqual({ type: 'message', text: `for the first one here\n\n${t}`, cashu: true })
    expect(useTerrain.getState().message).toBeNull()
    await m.unmount()
  })

  it('spent since the box asked: PLACE asks again, refuses in the card, and lines up nothing', async () => {
    let done = 0
    const m = await mount(createElement(CashuCompose, { onDone: () => { done++ } }))
    await write(box(m), token())
    await settle()
    expect(cardText(m)).toContain('UNCLAIMED')
    mintSays = 'SPENT'
    await m.press('PLACE 21 SATS')
    await settled(20)
    expect(done).toBe(0)
    expect(S().pending).toBeNull()
    expect(cardText(m)).toContain('SPENT')
    expect(cardText(m)).toContain('The mint says this token is spent.')
    expect(placeButton(m).props.disabled).toBe(true)
    expect(useTerrain.getState().message).toBeNull()
    await m.unmount()
  })

  it('under StrictMode (as the app boots, effects run twice): PLACE still asks, and goes', async () => {
    let done = 0
    const m = await mount(createElement(CashuCompose, { onDone: () => { done++ } }), { strict: true })
    await write(box(m), token())
    await settle()
    expect(textOf(placeButton(m))).toBe('PLACE 21 SATS')
    await m.press('PLACE 21 SATS')
    await settled(30)
    expect(textOf(placeButton(m))).not.toBe('CHECKING…')
    expect(done).toBe(1)
    expect(S().pending).toMatchObject({ type: 'message', cashu: true })
    await m.unmount()
  })

  it('a mint that answered, then stalls when PLACE asks again: CHECKING… for at most 8s, then the warning, and it goes; the boxes are locked meanwhile', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      let done = 0
      const m = await mount(createElement(CashuCompose, { onDone: () => { done++ } }))
      await write(box(m), token())
      await settle()
      mintSays = 'HANG'
      await m.press('PLACE 21 SATS')
      expect(textOf(placeButton(m))).toBe('CHECKING…')
      expect(placeButton(m).props.disabled).toBe(true)
      expect(box(m).props.readOnly).toBe(true)
      expect(noteBox(m).props.readOnly).toBe(true)
      // The fake clock also moves with real time (shouldAdvanceTime): a wide margin either side of the limit.
      await act(async () => { vi.advanceTimersByTime(RECHECK_LIMIT_MS - 2000) })
      expect(done).toBe(0)
      expect(textOf(placeButton(m))).toBe('CHECKING…')
      await act(async () => { vi.advanceTimersByTime(2500) })
      await settled(20)
      expect(done).toBe(1)
      expect(S().pending).toMatchObject({ type: 'message', cashu: true })
      await m.unmount()
    } finally {
      vi.useRealTimers()
    }
  })

  it('a recheck that timed out does not hold the next one: a retry asks the mint afresh', async () => {
    const t = token()
    const read = decodeCashuToken(t)!
    const raw = findCashuToken(t)!
    mintSays = 'HANG'
    const before = asked.length
    expect(await recheckCashu(raw, read, 30)).toBe('unknown')
    expect(asked.length).toBe(before + 1)
    mintSays = 'UNSPENT'
    expect(await recheckCashu(raw, read, 1000)).toBe('unclaimed')
    expect(asked.length).toBe(before + 2)
  })

  it('a mint gone quiet when PLACE asks again is the same warning as before: PLACE goes', async () => {
    let done = 0
    const m = await mount(createElement(CashuCompose, { onDone: () => { done++ } }))
    await write(box(m), token())
    await settle()
    mintSays = 'DOWN'
    await m.press('PLACE 21 SATS')
    await settled(20)
    expect(done).toBe(1)
    expect(S().pending).toMatchObject({ type: 'message', cashu: true })
    await m.unmount()
  })

  it('a mint that cannot be reached is a warning, as in MESSAGE: PLACE still goes', async () => {
    mintSays = 'DOWN'
    const m = await mount(createElement(CashuCompose, { onDone: () => {} }))
    await write(box(m), token(8))
    await settle()
    expect(cardText(m)).toContain('NOT CHECKED')
    expect(cardText(m)).toContain('so it is not checked')
    expect(placeButton(m).props.disabled).toBe(false)
    await m.unmount()
  })

  it.each([
    ['spent', 'SPENT' as const, 'SPENT', /The mint says this token is spent/],
    ['being spent', 'PENDING' as const, 'BEING SPENT', /is being spent right now/],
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
    ['cut short', () => token().slice(0, 60), 'UNREADABLE', /unreadable/],
    ['not a token', () => 'twenty one sats', 'NOT A TOKEN', /not a token/],
    ['two tokens', () => `${token()} ${token()}`, 'TWO TOKENS', /two tokens/],
    ['words around it', () => `here ${token()}`, 'NOT JUST A TOKEN', /not just a token/],
    ['two mints in one token', () => token(21, 'sat', 'https://other.example'), 'MIXED MINTS', /mixed mints/],
  ])('%s: PLACE stays off, and the chip and the sentence say the same', async (_, field, status, line) => {
    const m = await mount(createElement(CashuCompose, { onDone: () => {} }))
    await write(box(m), field())
    await settle()
    expect(cardText(m)).toContain(status)
    expect(cardText(m)).toMatch(line)
    expect(placeButton(m).props.disabled).toBe(true)
    await m.unmount()
  })

  it('every state\'s chip word is in its sentence', () => {
    const t = decodeCashuToken(token())!
    const views: CashuView[] = (['checking', 'unclaimed', 'redeemed', 'pending', 'unknown'] as const).map((state) => ({ found: true, token: t, state }))
    const raw = `cashuA${'x'.repeat(40)}`
    const checks = [cashuCheck('', true, views[0]), cashuCheck('words', true, views[0]), ...views.map((v) => cashuCheck(raw, true, v))]
    for (const c of checks) {
      const word = { 'NO TOKEN': 'no token', SPENT: 'spent', 'BEING SPENT': 'being spent', 'NOT CHECKED': 'not checked', 'NOT A TOKEN': 'not a token' }[c.status] ?? c.status.toLowerCase()
      expect(c.line.toLowerCase(), c.status).toContain(word)
    }
  })

  it('shows the amount in the token\'s own unit: sats as sats, a usd token\'s cents as dollars', async () => {
    const m = await mount(createElement(CashuCompose, { onDone: () => {} }))
    await write(box(m), token(105, 'usd'))
    await settle()
    expect(cardText(m)).toContain('$1.05')
    expect(cardText(m)).not.toMatch(/105 usd/i)
    expect(textOf(placeButton(m))).toBe('PLACE $1.05')
    await m.unmount()
    expect(cashuLabel(decodeCashuToken(token(21))!)).toBe('21 sats')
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
    const t = decodeCashuToken(token())!
    const lines = (['checking', 'unclaimed', 'redeemed', 'pending', 'unknown'] as const).map((state) => cashuCheck(`cashuA${'x'.repeat(40)}`, true, { found: true, token: t, state }).line)
    for (const w of [CASHU_INTRO, MAKE_TILES.at(-1)!.title, ...lines]) {
      expect(w).not.toMatch(/—/)
      expect(w.replace(/(mint|network) fees?/g, '')).not.toMatch(/\bfees?\b/i)
    }
  })
})

describe('useCashu keeps each answer with its token (review of #1158)', () => {
  it('a new token is never shown the last one\'s answer, not even for a frame', async () => {
    const a = token()
    const b = token()
    const seen: Array<[string, CashuView['state']]> = []
    let swap: (t: string) => void = () => {}
    function Probe({ text }: { text: string }): null { const v = useCashu(text); seen.push([text, v.state]); return null }
    function Host(): JSX.Element { const [t, set] = useState(a); swap = set; return <Probe text={t} /> }
    const m = await mount(<Host />)
    await settled(20)
    expect(seen.at(-1)).toEqual([a, 'unclaimed'])
    mintSays = 'HANG'
    seen.length = 0
    await act(async () => { swap(b) })
    await settled(20)
    expect(seen.length).toBeGreaterThan(0)
    expect(seen.filter(([t]) => t === b).map(([, s]) => s).every((s) => s === 'checking')).toBe(true)
    await m.unmount()
  })
})

describe('what goes out', () => {
  it('publishes exactly what MESSAGE publishes for the same words and token', async () => {
    const t = token(13)
    const cashu = await mount(createElement(CashuCompose, { onDone: () => {} }))
    await write(box(cashu), t)
    await write(noteBox(cashu), 'under the bridge')
    await settle()
    await cashu.press('PLACE 13 SATS')
    await settled(20)
    const fromCashu = S().pending as { type: string; text: string; cashu?: true }
    S().cancelDeploy()
    await cashu.unmount()

    const message = await mount(createElement(MessageCompose, { onDone: () => {} }))
    await write(message.all().find((h) => h.type === 'textarea')!, `under the bridge\n\n${t}`)
    await settle()
    await message.press('PLACE MESSAGE')
    const fromMessage = S().pending as { type: string; text: string }
    await message.unmount()

    // The same message; CASHU's mark only sends a stood-down one back to its own draft, and is never published.
    expect(fromMessage).toEqual({ type: 'message', text: `under the bridge\n\n${t}` })
    expect(fromCashu).toEqual({ ...fromMessage, cashu: true })
    const at = { x: 1n, y: 2n, z: 3n }
    expect(messageInnerTemplate(fromCashu.text, at, 0, 1700000000)).toEqual(messageInnerTemplate(fromMessage.text, at, 0, 1700000000))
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

describe('the draft: its own, per identity', () => {
  it('takes back only its own form: a token, or a one-line note of at most 200 characters, a blank line, the token', () => {
    const t = token()
    expect(cashuDraftOf(t)).toEqual({ token: t, note: '' })
    expect(cashuDraftOf(`see you\n\n${t}`)).toEqual({ token: t, note: 'see you' })
    expect(cashuDraftOf('just words')).toBeNull()
    expect(cashuDraftOf(`${t} ${token()}`)).toBeNull()
    expect(cashuDraftOf(`${'a'.repeat(201)}\n\n${t}`)).toBeNull()
    expect(cashuDraftOf(`line one\nline two\n\n${t}`)).toBeNull()
    expect(cashuDraftOf(`${t}\n\nPS more words`)).toBeNull()
  })

  it('a long letter carrying a token is never cut down into it: it stays MESSAGE\'s, whole', async () => {
    const t = token()
    const letter = `${'Dear finder, '.repeat(40)}\n\nThere is more.\n\n${t}`
    useBuilder.setState({ messageDraft: letter, cashuDraft: letter })
    const m = await mount(createElement(CashuCompose, { onDone: () => {} }))
    expect(box(m).props.value).toBe('')
    expect(noteBox(m).props.value).toBe('')
    await m.unmount()
    expect(useBuilder.getState().messageDraft).toBe(letter)
    expect(useBuilder.getState().cashuDraft).toBe(letter)
  })

  it('a stood-down coin goes to its own slot: a plain MESSAGE draft beside it is kept', async () => {
    const t = token()
    const cs = useCyberspace.getState()
    const was = cs.identity
    useCyberspace.setState({ identity: { ...was, pubkey: 'c'.repeat(64) } })
    useBuilder.setState({ messageDraft: 'a letter in progress' })
    S().startDeployMessage(cashuMessageText(t, 'hi'), 'cashu')
    useShards.setState({ deployStatus: 'idle' })
    useCyberspace.setState({ identity: { ...was, pubkey: 'd'.repeat(64) } })
    useCyberspace.setState({ identity: { ...was, pubkey: 'c'.repeat(64) } })
    expect(useBuilder.getState().messageDraft).toBe('a letter in progress')
    expect(useBuilder.getState().cashuDraft).toBe(cashuMessageText(t, 'hi'))
    const m = await mount(createElement(CashuCompose, { onDone: () => {} }))
    expect(box(m).props.value).toBe(t)
    expect(noteBox(m).props.value).toBe('hi')
    await m.unmount()
    expect(useBuilder.getState().cashuDraft).toBeNull()
    expect(useBuilder.getState().messageDraft).toBe('a letter in progress')
    useCyberspace.setState({ identity: was })
  })

  it('a coin stood down by a switch comes back to its own identity, never to another', async () => {
    const cs = useCyberspace.getState()
    const was = cs.identity
    const A = 'a'.repeat(64)
    const B = 'b'.repeat(64)
    useCyberspace.setState({ identity: { ...was, pubkey: A } })
    const t = token()
    useShards.setState({ pending: { type: 'message', text: cashuMessageText(t, 'for you'), cashu: true }, deployStatus: 'idle' })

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
    expect(useBuilder.getState().cashuDraft).toBeNull()
    await underA.unmount()
    useCyberspace.setState({ identity: was })
  })
})
