/**
 * commentSpeakeasy.test.tsx - SPEAKEASY MODE: a comment is posted only where
 * it was begun (hud/Comments.tsx Composer), as a chat line is. Written inside
 * a speakeasy and posted after a quiet return to normal cyberspace, it stays
 * in the box, nothing is posted, and a short toast says so; POST again posts
 * it where you are then.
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
  it('written inside, posted after the quiet return: kept in the box, nothing posted, a short toast; POST again posts it', async () => {
    mounted = await mount(<ActionComments action={target} />)
    enter()
    await type(mounted, 'nice spot')
    exitSpeakeasy()
    await mounted.press('POST')
    expect(posted).toEqual([])
    expect(box(mounted).props.value).toBe('nice spot')
    expect(useToast.getState().toast).toMatchObject({ label: 'NOT SENT', meta: 'Written in backroom' })
    await mounted.press('POST')
    expect(posted).toEqual(['nice spot'])
    expect(box(mounted).props.value).toBe('')
  })

  it('written and posted in one place: as ever, no toast', async () => {
    mounted = await mount(<ActionComments action={target} />)
    await type(mounted, 'plain comment')
    await mounted.press('POST')
    expect(posted).toEqual(['plain comment'])
    expect(useToast.getState().toast).toBeNull()
  })
})
