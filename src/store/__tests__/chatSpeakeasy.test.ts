/**
 * chatSpeakeasy.test.ts - SPEAKEASY MODE: a chat line is sent only where it
 * was written (store/useChat.ts draftRoom), ONE WAY. Typed inside a
 * speakeasy and sent after a quiet return, it stays in the box, nothing is
 * sent, and a short toast says so, however often Enter is pressed; only
 * emptying the box frees it. Typed outside and sent inside, it is held once,
 * then may go in. A double tap while the toast is up sends nothing. No relay
 * is touched.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
}

vi.mock('../../lib/relay', () => ({
  publishMany: vi.fn(async () => ({ ok: true })),
  query: vi.fn(async () => []),
  subscribe: vi.fn(() => () => {}),
  askEach: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
}))

import { publishMany } from '../../lib/relay'
import { SPEAKEASY_KEPT } from '../../lib/speakeasyRoute'
import { forgetDraftRoomForTest, useChat } from '../useChat'
import { useSecrets } from '../useSecrets'
import { useToast } from '../useToast'
import { enterSpeakeasy, exitSpeakeasy, setSpeakeasyHere, useSpeakeasyMode } from '../speakeasyMode'
import type { Speakeasy } from '../../lib/speakeasy'

const region = 'dd'.repeat(32)
const keyHex = '11'.repeat(32)
const ROOM: Speakeasy = { region: 'abc', name: 'backroom', url: 'wss://relay.onosendai.tech/C/abc', created_at: 1 }
const OTHER: Speakeasy = { region: 'ab', name: 'cellar', url: 'wss://relay.onosendai.tech/C/ab', created_at: 1 }

function enter(): void {
  setSpeakeasyHere('abc' + '0'.repeat(61), [ROOM])
  expect(enterSpeakeasy(ROOM)).toBe(true)
}

describe('a chat line and a speakeasy', () => {
  beforeEach(() => {
    vi.mocked(publishMany).mockClear()
    useSpeakeasyMode.setState({ place: null, here: [], active: null })
    useToast.setState({ toast: null })
    useSecrets.setState({ current: { [region]: { keyHex, height: 12 } } })
    useChat.setState({ lines: [], draft: '', picked: [], sendStatus: 'idle', sendError: null })
    forgetDraftRoomForTest()
  })

  it('typed inside, sent after the quiet return: kept in the box and never sent elsewhere, however often Enter is pressed', async () => {
    enter()
    useChat.getState().setDraft('meet at the bar')
    // The speakeasy turned you away meanwhile: back in normal cyberspace, quietly.
    exitSpeakeasy()
    await useChat.getState().send()
    expect(publishMany).not.toHaveBeenCalled()
    expect(useChat.getState().draft).toBe('meet at the bar')
    expect(useChat.getState().sendError).toBeNull()
    expect(useToast.getState().toast).toMatchObject({ label: 'NOT SENT', meta: 'Kept in backroom' })
    // A double tap, a held key: nothing while the toast is up.
    await useChat.getState().send()
    await useChat.getState().send()
    expect(publishMany).not.toHaveBeenCalled()
    // Pressed again once the toast is gone, as often as you like: still never sent outside its speakeasy.
    for (let i = 0; i < 3; i++) {
      useToast.setState({ toast: null })
      await useChat.getState().send()
    }
    expect(publishMany).not.toHaveBeenCalled()
    expect(useChat.getState().draft).toBe('meet at the bar')
    // Edited, not emptied: still written inside.
    useChat.getState().setDraft('meet at the bar now')
    useToast.setState({ toast: null })
    await useChat.getState().send()
    expect(publishMany).not.toHaveBeenCalled()
    // Back inside its speakeasy: it goes there.
    useToast.setState({ toast: null })
    enter()
    await useChat.getState().send()
    expect(publishMany).toHaveBeenCalledTimes(1)
    expect(useChat.getState().draft).toBe('')
  })

  it('typed inside, emptied and typed again outside: the new line goes out here', async () => {
    enter()
    useChat.getState().setDraft('inside words')
    exitSpeakeasy()
    await useChat.getState().send()
    expect(publishMany).not.toHaveBeenCalled()
    useChat.getState().setDraft('')
    useChat.getState().setDraft('outside words')
    useToast.setState({ toast: null })
    await useChat.getState().send()
    expect(publishMany).toHaveBeenCalledTimes(1)
  })

  it('typed outside, a speakeasy entered before Enter: held the same way', async () => {
    useChat.getState().setDraft('hello out there')
    enter()
    await useChat.getState().send()
    expect(publishMany).not.toHaveBeenCalled()
    expect(useChat.getState().draft).toBe('hello out there')
    expect(useToast.getState().toast).toMatchObject({ label: 'NOT SENT', meta: 'Written outside the speakeasy' })
    // A double tap while the toast is up: nothing.
    await useChat.getState().send()
    expect(publishMany).not.toHaveBeenCalled()
    // Pressed again once it is gone: written outside, it may go in (it leaks nothing).
    useToast.setState({ toast: null })
    await useChat.getState().send()
    expect(publishMany).toHaveBeenCalledTimes(1)
  })

  it('typed outside, held once inside, then EXIT: still written outside, it goes as ever, never "Kept in" a speakeasy', async () => {
    useChat.getState().setDraft('for out here')
    enter()
    await useChat.getState().send()
    expect(useToast.getState().toast).toMatchObject({ meta: 'Written outside the speakeasy' })
    useToast.setState({ toast: null })
    exitSpeakeasy()
    await useChat.getState().send()
    expect(publishMany).toHaveBeenCalledTimes(1)
    expect(useToast.getState().toast).toBeNull()
  })

  it('typed outside and let into one speakeasy: in another it is held again as written outside', async () => {
    useChat.getState().setDraft('for out here')
    enter()
    await useChat.getState().send()
    useToast.setState({ toast: null })
    setSpeakeasyHere('ab' + '0'.repeat(62), [OTHER])
    expect(enterSpeakeasy(OTHER)).toBe(true)
    await useChat.getState().send()
    expect(publishMany).not.toHaveBeenCalled()
    expect(useToast.getState().toast).toMatchObject({ label: 'NOT SENT', meta: 'Written outside the speakeasy' })
  })

  it('typed outside, held once inside, then more typed inside: tied to the speakeasy, never sent to main after EXIT', async () => {
    useChat.getState().setDraft('hello')
    enter()
    await useChat.getState().send()
    expect(publishMany).not.toHaveBeenCalled()
    useToast.setState({ toast: null })
    useChat.getState().setDraft('hello, the code is 42')
    exitSpeakeasy()
    await useChat.getState().send()
    expect(publishMany).not.toHaveBeenCalled()
    expect(useToast.getState().toast).toMatchObject({ label: 'NOT SENT', meta: 'Kept in backroom' })
    expect(useChat.getState().draft).toBe('hello, the code is 42')
  })

  it('typed outside, edited inside without a press (a deletion too), then EXIT: tied to the speakeasy, never sent to main', async () => {
    useChat.getState().setDraft('hello there')
    enter()
    useChat.getState().setDraft('hello')
    exitSpeakeasy()
    await useChat.getState().send()
    expect(publishMany).not.toHaveBeenCalled()
    expect(useToast.getState().toast).toMatchObject({ label: 'NOT SENT', meta: 'Kept in backroom' })
  })

  it('edited in two speakeasies: sent nowhere until the box is emptied', async () => {
    enter()
    useChat.getState().setDraft('in one')
    setSpeakeasyHere('ab' + '0'.repeat(62), [OTHER])
    expect(enterSpeakeasy(OTHER)).toBe(true)
    useChat.getState().setDraft('in one and two')
    await useChat.getState().send()
    expect(useToast.getState().toast).toMatchObject({ label: 'NOT SENT', meta: 'Written in more than one speakeasy' })
    for (const go of [() => exitSpeakeasy(), () => enter()]) {
      go()
      useToast.setState({ toast: null })
      await useChat.getState().send()
    }
    expect(publishMany).not.toHaveBeenCalled()
  })

  it('a speakeasy refusal reads plainly, never in the relay\'s words', async () => {
    vi.mocked(publishMany).mockResolvedValueOnce({ ok: false, reason: "restricted: your cyberspace position is outside this relay's region" } as never)
    enter()
    useChat.getState().setDraft('hello in here')
    await useChat.getState().send()
    expect(useChat.getState().sendError).toBe('The speakeasy refused it.')
    // No verdict: a signer still asking, a speakeasy too busy to look. Said as what happened.
    vi.mocked(publishMany).mockResolvedValueOnce({ ok: false, reason: 'auth-required: the signer has not answered' } as never)
    await useChat.getState().send()
    expect(useChat.getState().sendError).toBe('Your signer did not answer, so it was not sent.')
    vi.mocked(publishMany).mockResolvedValueOnce({ ok: false, reason: 'restricted: could not look up your chain, try again' } as never)
    await useChat.getState().send()
    expect(useChat.getState().sendError).toBe('The speakeasy was busy, so it was not sent.')
    vi.mocked(publishMany).mockResolvedValueOnce({ ok: false, reason: SPEAKEASY_KEPT, refused: true } as never)
    await useChat.getState().send()
    expect(useChat.getState().sendError).toBe(SPEAKEASY_KEPT)
    // Normal cyberspace: a relay's reason as ever.
    exitSpeakeasy()
    useChat.getState().setDraft('')
    useChat.getState().setDraft('plain')
    useToast.setState({ toast: null })
    vi.mocked(publishMany).mockResolvedValueOnce({ ok: false, reason: 'blocked: no' } as never)
    await useChat.getState().send()
    expect(useChat.getState().sendError).toBe('Not sent: blocked: no')
  })

  it('typed and sent in one place: as ever, no toast', async () => {
    useChat.getState().setDraft('plain line')
    await useChat.getState().send()
    expect(publishMany).toHaveBeenCalledTimes(1)
    expect(useToast.getState().toast).toBeNull()
    enter()
    useChat.getState().setDraft('inside line')
    await useChat.getState().send()
    expect(publishMany).toHaveBeenCalledTimes(2)
    expect(useToast.getState().toast).toBeNull()
  })

  it('a box emptied and typed again begins where you are then', async () => {
    enter()
    useChat.getState().setDraft('first thought')
    exitSpeakeasy()
    useChat.getState().setDraft('')
    useChat.getState().setDraft('second thought')
    await useChat.getState().send()
    expect(publishMany).toHaveBeenCalledTimes(1)
  })
})
