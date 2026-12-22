/**
 * paidRideAsk.test.tsx - the question before a move that would give up a paid ride (hud/PaidRideAsk.tsx): its words,
 * RESUME, FORFEIT and the ✕, and that a press the moment it opens (a thumb still stepping) answers nothing.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

;(globalThis as { window?: unknown }).window ??= globalThis

import { createElement } from 'react'
import { mount, settled, textOf, type Host } from '../../test/elementRoot'
import { PAID_HOP_TITLE, PAID_RIDE_TITLE, PaidRideAsk } from '../PaidRideAsk'
import { SETTLE_MS } from '../twoPress'
import { usePaidRideAsk } from '../../store/paidRide'

const body = Object.defineProperties({ type: 'body', props: {}, children: [] as Array<Host | string> }, { nodeType: { value: 1 } }) as Host
const hadDocument = 'document' in globalThis
beforeEach(() => { body.children.length = 0; if (!hadDocument) (globalThis as { document?: unknown }).document = { body } })
afterEach(() => { usePaidRideAsk.setState({ ask: null }); if (!hadDocument) delete (globalThis as { document?: unknown }).document })

function all(h: Host | string, out: Host[] = []): Host[] {
  if (typeof h === 'string') return out
  out.push(h)
  h.children.forEach((c) => all(c, out))
  return out
}
const button = (words: string): Host => all(body).find((h) => h.type === 'button' && textOf(h) === words)!

describe('the paid ride question', () => {
  for (const [word, said] of [['RESUME', 'resume'], ['FORFEIT', 'leave'], ['✕', 'aside']] as const) {
    it.skipIf(hadDocument)(`${word}: never on the press that was already under way, then ${said}`, async () => {
      const answer = vi.fn()
      const m = await mount(createElement(PaidRideAsk))
      expect(all(body).some((h) => h.props.role === 'dialog')).toBe(false)
      usePaidRideAsk.setState({ ask: { id: 1, what: 'ride', toHeight: 850000, costMsats: 21_000, answer } })
      await settled()
      const dialog = all(body).find((h) => h.props.role === 'dialog')!
      expect(dialog.props['aria-label']).toBe(PAID_RIDE_TITLE)
      expect(textOf(dialog)).toContain('To block 850000, 21 sats.')
      ;(button(word).props.onClick as () => void)()
      expect(answer).not.toHaveBeenCalled()
      await new Promise((r) => setTimeout(r, SETTLE_MS + 20))
      ;(button(word).props.onClick as () => void)()
      expect(answer).toHaveBeenCalledExactlyOnceWith(said)
      await m.unmount()
    })
  }

  it.skipIf(hadDocument)('a paid hop: its own words, and its price', async () => {
    const m = await mount(createElement(PaidRideAsk))
    usePaidRideAsk.setState({ ask: { id: 2, what: 'hop', toHeight: null, costMsats: 1_000, answer: vi.fn() } })
    await settled()
    const dialog = all(body).find((h) => h.props.role === 'dialog')!
    expect(dialog.props['aria-label']).toBe(PAID_HOP_TITLE)
    expect(textOf(dialog)).toContain('1 sat.')
    expect(textOf(dialog)).not.toContain('block')
    await m.unmount()
  })
})
