import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { stacks } from '../useIsMobile'

/** Exactly 1100 is narrow, as the stylesheet's `max-width: 1100px` stack says (review of #1134). */
describe('useIsMobile agrees with the stylesheet at 1100', () => {
  it('1099 and 1100 stack; 1101 sits in columns', () => {
    expect(stacks(1099)).toBe(true)
    expect(stacks(1100)).toBe(true)
    expect(stacks(1101)).toBe(false)
  })
  it('the stylesheet stacks the menu at max-width 1100px', () => {
    const css = readFileSync(new URL('../../styles.css', import.meta.url), 'utf8')
    expect(css).toContain('@media (max-width: 1100px)')
  })
})
