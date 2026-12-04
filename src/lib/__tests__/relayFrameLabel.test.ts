/**
 * relayFrameLabel.test.ts: the diagnostics name each relay frame by the shape
 * of the subscription it answers (owner's phone diag of 2026-12-03: a relay
 * frame's handler took 730 to 1431 ms while he walked, with nothing to say
 * which subscription's answer it was).
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { filterShape, relayFrameLabel } from '../taskStats'
import { safeLabel } from '../diagCore'

const HEX = 'ab'.repeat(32)

describe('relay frame labels', () => {
  it('a filter is told by its shape, never its values', () => {
    expect(filterShape({ kinds: [30078], authors: [HEX], '#d': ['a', 'b', 'c'], limit: 500 })).toBe('k30078-a1-#d3-l500')
    expect(filterShape([{ kinds: [1, 7, 9735, 30023], since: 5 }, { ids: [HEX, HEX] }])).toBe('k1.7.9735.n4-s_i2')
    expect(filterShape({})).toBe('all')
  })

  it('an EVENT, EOSE or CLOSED is told by its subscription, read from the frame head', () => {
    const subs = new Map([['sub:7', { filters: [{ kinds: [333], '#C': [HEX], limit: 50 }] }], ['sub:2', { filters: [{ ids: [HEX] }] }]])
    expect(relayFrameLabel(`["EVENT","sub:7",{"id":"${HEX}","kind":333}]`, subs)).toBe('relay:EVENT:k333-#C1-l50')
    expect(relayFrameLabel('["EOSE", "sub:7"]', subs)).toBe('relay:EOSE:k333-#C1-l50')
    expect(relayFrameLabel('["CLOSED","sub:2","error: no"]', subs)).toBe('relay:CLOSED:i1')
    expect(relayFrameLabel('["EOSE","sub:9"]', subs)).toBe('relay:EOSE:gone')
    expect(relayFrameLabel(`["OK","${HEX}",true,""]`, subs)).toBe('relay:OK')
    expect(relayFrameLabel('["AUTH","challenge"]', subs)).toBe('relay:AUTH')
    expect(relayFrameLabel('not json', subs)).toBe('relay:?')
    expect(relayFrameLabel(new ArrayBuffer(2), subs)).toBe('relay:binary')
  })

  it('a label survives the diagnostics cleaning whole', () => {
    const label = relayFrameLabel('["EOSE","s"]', new Map([['s', { filters: { kinds: [30078, 1, 3], authors: [HEX, HEX], '#d': ['x'], limit: 500, until: 9 } }]]))
    expect(label).toBe('relay:EOSE:k30078.1.3-a2-#d1-l500-u')
    expect(safeLabel(label)).toBe(label)
  })

  it('the app pool labels each frame before nostr-tools handles it, only while a capture counts', () => {
    const src = readFileSync(resolve(__dirname, '../relay.ts'), 'utf8')
    expect(src).toMatch(/if \(countingTasks\(\)\) \{ try \{ timeRestOfTask\(relayFrameLabel\(ev\?\.data, subs\)\) \} catch \{[^}]*\} \}[\s\S]{0,200}handle\.call\(ws, ev\)/)
  })
})
