/**
 * commentSpeakeasy.test.tsx - SPEAKEASY MODE: a comment is posted only where
 * it was written (hud/Comments.tsx Composer), ONE WAY, as a chat line is.
 * Written inside a speakeasy and posted after a quiet return, it stays in the
 * box, nothing is posted, and a short toast says so, however often POST is
 * pressed; only emptying the box frees it. POST waits while the toast is up,
 * and a held Cmd+Enter posts once.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

;(globalThis as { window?: unknown }).window ??= globalThis

const thread = vi.hoisted(() => ({ post: null as unknown as (text: string) => Promise<boolean> }))

vi.mock('../../hooks/useSocial', () => ({
  useActionComments: () => ({ comments: [], loading: false, error: null, trouble: null, posting: false, unavailable: false, post: thread.post, refresh: () => {} }),
  useReactions: () => ({ groups: [], loading: false, busy: false, error: null, toggle: async () => {} }),
}))
vi.mock('../../lib/relay', async (real) => ({ ...(await real<typeof import('../../lib/relay')>()), onAuthChange: () => () => {}, signInFailed: () => false, askEach: vi.fn(async () => []) }))

import { mount, type Mounted } from '../../test/elementRoot'
import { ActionComments } from '../Comments'
import { noteToastChip, useToast } from '../../store/useToast'
import { enterSpeakeasy, exitSpeakeasy, setSpeakeasyHere, useSpeakeasyMode } from '../../store/speakeasyMode'
import type { Speakeasy } from '../../lib/speakeasy'

const ROOM: Speakeasy = { region: 'abc', name: 'backroom', url: 'wss://relay.onosendai.tech/C/abc', created_at: 1 }
const target = { id: 'move', pubkey: 'c'.repeat(64), kind: 3333 }

function enter(): void {
  setSpeakeasyHere('abc' + '0'.repeat(61), [ROOM])
  expect(enterSpeakeasy(ROOM)).toBe(true)
}

let mounted: Mounted | null = null
let posted: string[] = []

beforeEach(() => {
  posted = []
  thread.post = vi.fn(async (text: string) => { posted.push(text); return true })
  useSpeakeasyMode.setState({ place: null, here: [], active: null })
  useToast.setState({ toast: null })
})
afterEach(async () => {
  await mounted?.unmount()
  mounted = null
  useSpeakeasyMode.setState({ place: null, here: [], active: null })
})

const box = (m: Mounted) => m.all().find((h) => h.type === 'textarea')!
const type = async (m: Mounted, text: string): Promise<void> => {
  ;(box(m).props.onChange as (e: { target: { value: string } }) => void)({ target: { value: text } })
  await new Promise((r) => setTimeout(r, 5))
}

describe('a comment and a speakeasy', () => {
  it('written inside, posted after the quiet return: kept in the box, never posted elsewhere, however often POST is pressed', async () => {
    mounted = await mount(<ActionComments action={target} />)
    enter()
    await type(mounted, 'nice spot')
    exitSpeakeasy()
    await mounted.press('POST')
    expect(posted).toEqual([])
    expect(box(mounted).props.value).toBe('nice spot')
    expect(useToast.getState().toast).toMatchObject({ label: 'NOT SENT', meta: 'Kept in backroom' })
    // No toast chip on screen here (as with an item card open): the section's own line says it too.
    expect(mounted.says('Not sent. Kept in backroom.')).toBe(true)
    // POST waits while the toast is up: a double tap posts nothing.
    expect(mounted.buttons('POST')[0].props.disabled).toBe(true)
    // Pressed again once it is gone, edited or not: still never posted outside its speakeasy.
    useToast.setState({ toast: null })
    await new Promise((r) => setTimeout(r, 5))
    await mounted.press('POST')
    useToast.setState({ toast: null })
    await type(mounted, 'nice spot!')
    await mounted.press('POST')
    expect(posted).toEqual([])
    // Back inside: it posts there, with where it was written.
    useToast.setState({ toast: null })
    enter()
    await new Promise((r) => setTimeout(r, 5))
    await mounted.press('POST')
    expect(posted).toEqual(['nice spot!'])
    expect(box(mounted).props.value).toBe('')
  })

  it('POST waits only while the toast is within its time: one left up with nothing to dismiss it does not hold POST for good', async () => {
    mounted = await mount(<ActionComments action={target} />)
    await type(mounted, 'later')
    useToast.setState({ toast: { id: 'x', label: 'NOT SENT', meta: 'Kept in backroom', mark: 'block', ms: 4_000, at: Date.now() - 10_000 } })
    await new Promise((r) => setTimeout(r, 5))
    await mounted.press('POST')
    expect(posted).toEqual(['later'])
  })

  it('with a toast chip on screen, the toast alone says it', async () => {
    const leave = noteToastChip()
    try {
      mounted = await mount(<ActionComments action={target} />)
      enter()
      await type(mounted, 'inside')
      exitSpeakeasy()
      await mounted.press('POST')
      expect(posted).toEqual([])
      expect(mounted.says('Not sent.')).toBe(false)
    } finally {
      leave()
    }
  })

  it('a held Cmd+Enter posts once, never per repeat', async () => {
    mounted = await mount(<ActionComments action={target} />)
    await type(mounted, 'once')
    const keyDown = box(mounted).props.onKeyDown as (e: { key: string; metaKey: boolean; ctrlKey: boolean; repeat: boolean }) => void
    keyDown({ key: 'Enter', metaKey: true, ctrlKey: false, repeat: true })
    await new Promise((r) => setTimeout(r, 5))
    expect(posted).toEqual([])
    keyDown({ key: 'Enter', metaKey: true, ctrlKey: false, repeat: false })
    await new Promise((r) => setTimeout(r, 5))
    expect(posted).toEqual(['once'])
  })

  it('written inside, emptied, written again outside: the new one posts here', async () => {
    mounted = await mount(<ActionComments action={target} />)
    enter()
    await type(mounted, 'inside')
    exitSpeakeasy()
    await type(mounted, '')
    await type(mounted, 'outside')
    await mounted.press('POST')
    expect(posted).toEqual(['outside'])
  })

  it('written and posted in one place: as ever, no toast', async () => {
    mounted = await mount(<ActionComments action={target} />)
    await type(mounted, 'plain comment')
    await mounted.press('POST')
    expect(posted).toEqual(['plain comment'])
    expect(useToast.getState().toast).toBeNull()
  })
})
