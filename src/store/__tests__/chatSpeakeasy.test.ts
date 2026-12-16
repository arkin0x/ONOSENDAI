/**
 * chatSpeakeasy.test.ts - SPEAKEASY MODE: a chat line is sent only where it
 * was begun (store/useChat.ts draftRoom). Typed inside a speakeasy and sent
 * after a quiet return to normal cyberspace (or the other way round), it is
 * held: it stays in the box, nothing is sent, and a short toast says so.
 * Enter again sends it where you are then. No relay is touched.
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
import { forgetDraftRoomForTest, useChat } from '../useChat'
import { useSecrets } from '../useSecrets'
import { useToast } from '../useToast'
import { enterSpeakeasy, exitSpeakeasy, setSpeakeasyHere, useSpeakeasyMode } from '../speakeasyMode'
import type { Speakeasy } from '../../lib/speakeasy'

const region = 'dd'.repeat(32)
const keyHex = '11'.repeat(32)
const ROOM: Speakeasy = { region: 'abc', name: 'backroom', url: 'wss://relay.onosendai.tech/C/abc', created_at: 1 }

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

  it('typed inside, sent after the quiet return: held in the box, nothing sent, a short toast; Enter again sends it here', async () => {
    enter()
    useChat.getState().setDraft('meet at the bar')
    // The speakeasy turned you away meanwhile: back in normal cyberspace, quietly.
    exitSpeakeasy()
    await useChat.getState().send()
    expect(publishMany).not.toHaveBeenCalled()
    expect(useChat.getState().draft).toBe('meet at the bar')
    expect(useChat.getState().sendError).toBeNull()
    expect(useToast.getState().toast).toMatchObject({ label: 'NOT SENT', meta: 'Written in backroom' })
    // Seen, and sent again on purpose: it goes out where you are now.
    await useChat.getState().send()
    expect(publishMany).toHaveBeenCalledTimes(1)
    expect(useChat.getState().draft).toBe('')
  })

  it('typed outside, a speakeasy entered before Enter: held the same way', async () => {
    useChat.getState().setDraft('hello out there')
    enter()
    await useChat.getState().send()
    expect(publishMany).not.toHaveBeenCalled()
    expect(useChat.getState().draft).toBe('hello out there')
    expect(useToast.getState().toast).toMatchObject({ label: 'NOT SENT', meta: 'Written outside the speakeasy' })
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
