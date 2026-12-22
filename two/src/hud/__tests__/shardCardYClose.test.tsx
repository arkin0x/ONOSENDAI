/**
 * Y again closes the shard card it opened (owner, 2026-12-14: "pressing Y while the shard modal is open should close
 * it. So you can press again and you'll go back to having a locked cursor"). hud/shardOffer.ts useCloseByOfferKey.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { mount, settled } from '../../test/elementRoot'
import { useCloseByOfferKey } from '../shardCardKey'

type Handler = (e: unknown) => void
let handlers: Handler[] = []
let modals = 1

beforeEach(() => {
  handlers = []
  modals = 1
  vi.stubGlobal('window', {
    addEventListener: (_t: string, h: Handler) => { handlers.push(h) },
    removeEventListener: (_t: string, h: Handler) => { handlers = handlers.filter((x) => x !== h) },
  })
  vi.stubGlobal('document', { querySelectorAll: () => ({ length: modals }) })
})
afterEach(() => { vi.unstubAllGlobals() })

function press(code: string, extra: Record<string, unknown> = {}): { prevented: boolean } {
  const out = { prevented: false }
  const e = { code, repeat: false, ctrlKey: false, metaKey: false, altKey: false, target: { tagName: 'CANVAS', isContentEditable: false }, preventDefault: () => { out.prevented = true }, stopPropagation: () => {}, ...extra }
  for (const h of [...handlers]) h(e)
  return out
}

function Card({ open, close }: { open: boolean; close: () => void }): null {
  useCloseByOfferKey(open, close)
  return null
}

describe('Y on an open shard card', () => {
  it('closes it, once per press, and only Y', async () => {
    const close = vi.fn()
    const root = await mount(createElement(Card, { open: true, close }))
    await settled()
    press('KeyX')
    expect(close).not.toHaveBeenCalled()
    expect(press('KeyY').prevented).toBe(true)
    expect(close).toHaveBeenCalledTimes(1)
    press('KeyY', { repeat: true })
    expect(close).toHaveBeenCalledTimes(1)
    await root.unmount()
    expect(handlers).toHaveLength(0)
  })

  it('leaves it open while typing, with a modifier, or under another dialog, and does nothing while shut', async () => {
    const close = vi.fn()
    const root = await mount(createElement(Card, { open: true, close }))
    await settled()
    press('KeyY', { target: { tagName: 'TEXTAREA', isContentEditable: false } })
    press('KeyY', { metaKey: true })
    modals = 2
    press('KeyY')
    expect(close).not.toHaveBeenCalled()
    await root.unmount()
    const shut = await mount(createElement(Card, { open: false, close }))
    await settled()
    expect(handlers).toHaveLength(0)
    await shut.unmount()
  })
})
