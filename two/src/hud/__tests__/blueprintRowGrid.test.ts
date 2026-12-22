/**
 * blueprintRowGrid.test.ts: a blueprint row's drafting grid stays inside the
 * row (review of #1126: drawn 6px past each side, it made DISCOVERED NEARBY's
 * list scroll sideways, 328 wide in a 322 box), its words are white, and the
 * focus flash is drawn over the grid rather than under it.
 */
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const css = fs.readFileSync(path.resolve(__dirname, '../../styles.css'), 'utf8')
/** The declarations of the first rule whose selector is exactly `sel`. */
function rule(sel: string): string {
  const at = css.indexOf(`\n${sel} {`)
  expect(at, sel).toBeGreaterThan(-1)
  return css.slice(css.indexOf('{', at) + 1, css.indexOf('}', at))
}

describe('the blueprint row’s grid', () => {
  it('fills exactly the row’s own box: no inset past it, so no list scrolls sideways', () => {
    const grid = rule('.bp-row__grid')
    expect(grid).toMatch(/\binset:\s*0;/)
    expect(grid).not.toMatch(/inset:[^;]*-/)
    expect(grid).toMatch(/position:\s*absolute/)
  })

  it('says BLUEPRINT and who in white', () => {
    expect(rule('.bp-kind')).toMatch(/color:\s*#fff/)
    expect(css).toMatch(/\.bp-row \.item__name, \.bp-row \.item__meta \{ color: #fff;/)
  })

  it('flashes focus on a layer over the grid', () => {
    expect(rule('.bp-row.held__row--focus::after')).toMatch(/animation:\s*held-row-focus/)
  })
})
