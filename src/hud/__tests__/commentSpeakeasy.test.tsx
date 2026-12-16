/**
 * commentSpeakeasy.test.tsx - SPEAKEASY MODE: a comment is posted only where
 * it was written (hud/Comments.tsx Composer), ONE WAY, as a chat line is.
 * Written inside a speakeasy (or edited there) and posted after a quiet
 * return, it stays in the box, nothing is posted, and the section's own line
 * says so once (no toast: a comment section is often under a modal that
 * covers the toast chip), however often POST is pressed; only emptying the
 * box frees it. POST waits while the line is fresh, and a held Cmd+Enter
 * posts once.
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
import { useToast } from '../../store/useToast'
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
  clock?.mockRestore()
  clock = null
  await mounted?.unmount()
  mounted = null
  useSpeakeasyMode.setState({ place: null, here: [], active: null })
})

const box = (m: Mounted) => m.all().find((h) => h.type === 'textarea')!
const cmdEnter = async (m: Mounted): Promise<void> => {
  ;(box(m).props.onKeyDown as (e: { key: string; metaKey: boolean; ctrlKey: boolean; repeat: boolean }) => void)({ key: 'Enter', metaKey: true, ctrlKey: false, repeat: false })
  await new Promise((r) => setTimeout(r, 5))
}
/** The clock, `ms` on from now (the line's freshness is by its time). */
let clock: { mockRestore: () => void } | null = null
const later = (ms: number): void => {
  const at = Date.now() + ms
  clock?.mockRestore()
  clock = vi.spyOn(Date, 'now').mockReturnValue(at)
}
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
    // Said once, in the section's own line, not by the toast.
    expect(mounted.says('Not sent. Kept in backroom.')).toBe(true)
    expect(useToast.getState().toast).toBeNull()
    // POST waits while the line is fresh: a double tap (or Cmd+Enter) posts nothing.
    expect(mounted.buttons('POST')[0].props.disabled).toBe(true)
    await cmdEnter(mounted)
    // Edited, pressed again, and pressed again once the line is old: still never posted outside its speakeasy.
    await type(mounted, 'nice spot!')
    expect(mounted.says('Not sent.')).toBe(false)
    await mounted.press('POST')
    expect(mounted.says('Not sent. Kept in backroom.')).toBe(true)
    later(5_000)
    await cmdEnter(mounted)
    expect(posted).toEqual([])
    // Back inside: it posts there, with where it was written.
    enter()
    later(10_000)
    await cmdEnter(mounted)
    expect(posted).toEqual(['nice spot!'])
    expect(box(mounted).props.value).toBe('')
  })

  it('written outside, held once inside, then more written inside: tied to the speakeasy, never posted outside after EXIT', async () => {
    mounted = await mount(<ActionComments action={target} />)
    await type(mounted, 'hello')
    enter()
    await mounted.press('POST')
    expect(posted).toEqual([])
    expect(mounted.says('Not sent. Written outside the speakeasy.')).toBe(true)
    await type(mounted, 'hello, the code is 42')
    exitSpeakeasy()
    await mounted.press('POST')
    expect(posted).toEqual([])
    expect(mounted.says('Not sent. Kept in backroom.')).toBe(true)
  })

  it('written outside, edited inside without a press, then EXIT: tied to the speakeasy, never posted outside', async () => {
    mounted = await mount(<ActionComments action={target} />)
    await type(mounted, 'hello there')
    enter()
    await type(mounted, 'hello')
    exitSpeakeasy()
    await mounted.press('POST')
    expect(posted).toEqual([])
    expect(mounted.says('Not sent. Kept in backroom.')).toBe(true)
  })

  it('written outside and not edited inside: held once, then let in', async () => {
    mounted = await mount(<ActionComments action={target} />)
    await type(mounted, 'from outside')
    enter()
    await mounted.press('POST')
    expect(posted).toEqual([])
    later(5_000)
    await cmdEnter(mounted)
    expect(posted).toEqual(['from outside'])
  })

  it('a toast left up about anything else does not hold POST', async () => {
    mounted = await mount(<ActionComments action={target} />)
    await type(mounted, 'later')
    useToast.setState({ toast: { id: 'x', label: 'NOT SENT', meta: 'Kept in backroom', mark: 'block', ms: 4_000, at: Date.now() } })
    await new Promise((r) => setTimeout(r, 5))
    await mounted.press('POST')
    expect(posted).toEqual(['later'])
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
