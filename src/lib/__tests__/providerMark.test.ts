import { describe, expect, it } from 'vitest'
import type { HosakaProvider } from '../hosaka'
import { HOSAKA_MARK, NEUTRAL_MARK, providerMark } from '../providerMark'

const HOSAKA = 'https://arkin0x--hosaka-api-api-server.modal.run'
const OTHER = 'https://compute.example.org/'
const p = (over: Partial<HosakaProvider>): HosakaProvider => ({ version: 1, name: '', ...over })

describe('providerMark', () => {
  it('shows the logo and name a provider serves', () => {
    expect(providerMark(p({ name: 'Example Compute', logo: 'https://cdn.example.org/m.png' }), OTHER, HOSAKA))
      .toEqual({ src: 'https://cdn.example.org/m.png', name: 'Example Compute' })
  })

  it('shows the HOSAKA mark only for HOSAKA', () => {
    expect(providerMark(null, HOSAKA, HOSAKA)).toEqual({ src: HOSAKA_MARK, name: 'HOSAKA' })
    expect(providerMark(p({ name: 'HOSAKA' }), `${HOSAKA}/`, HOSAKA)).toEqual({ src: HOSAKA_MARK, name: 'HOSAKA' })
  })

  it('never shows the HOSAKA mark for another provider', () => {
    expect(providerMark(p({ name: 'Cantor compute provider' }), OTHER, HOSAKA))
      .toEqual({ src: NEUTRAL_MARK, name: 'Cantor compute provider' })
    // Not even one that calls itself HOSAKA but serves no logo.
    expect(providerMark(p({ name: 'HOSAKA' }), OTHER, HOSAKA).src).toBe(NEUTRAL_MARK)
  })

  it('names a provider that has not answered yet by its host', () => {
    expect(providerMark(null, OTHER, HOSAKA)).toEqual({ src: NEUTRAL_MARK, name: 'compute.example.org' })
    expect(providerMark(p({ name: '  ', logo: ' ' }), 'not a url', HOSAKA)).toEqual({ src: NEUTRAL_MARK, name: 'Cloud compute' })
  })
})
