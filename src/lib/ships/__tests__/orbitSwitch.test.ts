import { describe, expect, it } from 'vitest'
import { ORBITS_KILLED, orbitsOn } from '../orbitSwitch'

describe('orbit switch', () => {
  it('parking orbits are on for everyone unless the kill switch is thrown', () => {
    expect(ORBITS_KILLED).toBe(false)
    expect(orbitsOn()).toBe(true)
  })
})
