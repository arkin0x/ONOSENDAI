/**
 * emptyAnswerTrusted.test.ts - which relays' empty answers a bag lookup may take as "nothing there" when it decides
 * whether its answer was whole (lib/relay.ts CheckedRead `whole`, store/useShards.ts rescan). A relay that gates reads
 * without saying so answers a reader it does not know with an empty EOSE; reused as whole, that would hide a bag for
 * minutes (lib/regionAsks.ts RESCAN_FRESH_MS).
 */
import { afterEach, describe, expect, it } from 'vitest'
import { CYBERSPACE_RELAY, emptyAnswerTrusted, forgetRelayGates, noteRelayGates } from '../relay'

afterEach(() => { forgetRelayGates() })

describe('emptyAnswerTrusted', () => {
  it('the canonical relay, open to anyone, unless it said it gates this visit', () => {
    expect(emptyAnswerTrusted(CYBERSPACE_RELAY)).toBe(true)
    noteRelayGates(CYBERSPACE_RELAY)
    expect(emptyAnswerTrusted(CYBERSPACE_RELAY)).toBe(false)
  })

  it('any other relay not signed in to is not believed', () => {
    expect(emptyAnswerTrusted('wss://some.other.relay')).toBe(false)
  })
})
