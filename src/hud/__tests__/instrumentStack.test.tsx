import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { INSTRUMENT_GROUPS, InstrumentStack } from '../InstrumentStack'
import { TOAST_MS, toastClockMs } from '../../store/useToast'

describe('the instrument stack groups (arkinox, 2026-10-14)', () => {
  it('draws the status row first, then RETURN chips, status in the middle, toasts at the bottom', () => {
    expect(INSTRUMENT_GROUPS).toEqual(['row', 'return', 'status', 'toast'])
  })

  it('keeps that order whatever order the groups are handed in', () => {
    const html = renderToStaticMarkup(
      <InstrumentStack groups={{ toast: <i>toast</i>, status: <i>status</i>, return: <i>return</i>, row: <i>row</i> }} />,
    )
    const at = (s: string): number => html.indexOf(`<i>${s}</i>`)
    expect(at('row')).toBeGreaterThanOrEqual(0)
    expect(at('row')).toBeLessThan(at('return'))
    expect(at('return')).toBeGreaterThanOrEqual(0)
    expect(at('return')).toBeLessThan(at('status'))
    expect(at('status')).toBeLessThan(at('toast'))
    expect(html).toContain('instruments__group--return')
  })

  it('folded, only the row, the statuses and the toasts go: a mode\'s working bars (BUILD\'s, a RETURN) stay (owner, 2026-12-03)', () => {
    const html = renderToStaticMarkup(
      <InstrumentStack folded groups={{ toast: <i>toast</i>, status: <i>status</i>, return: <i>build bar</i>, row: <i>row</i> }} />,
    )
    expect(html).toContain('<i>build bar</i>')
    for (const gone of ['row', 'status', 'toast']) expect(html).not.toContain(`<i>${gone}</i>`)
  })
})

describe('toast clocks', () => {
  it('a sticky toast has no clock: it waits for a tap', () => {
    expect(toastClockMs({ sticky: true, ms: 4000 })).toBeNull()
  })
  it('others keep their own time, or the default', () => {
    expect(toastClockMs({ ms: 4000 })).toBe(4000)
    expect(toastClockMs({})).toBe(TOAST_MS)
  })
})
