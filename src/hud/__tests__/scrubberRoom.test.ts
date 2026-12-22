/** scrubberRoom.test.ts - hud/scrubberRoom.ts and App.tsx draw the HYPERSPACE chip by the same rule: every place App draws it, it is under the same four. */
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const src = (...p: string[]): string => readFileSync(join(__dirname, '..', '..', ...p), 'utf8')

describe('room for the HYPERSPACE chip', () => {
  it('App draws it only outside BUILD, the tour, region mode and the tutorial', () => {
    const app = src('App.tsx')
    const drawn = app.split('\n').filter((l) => l.includes('<LineScrubber />'))
    expect(drawn.length).toBe(2)
    for (const l of drawn) expect(l).toContain('!building && !touring && !regionOn && <LineScrubber />')
    // The statuses' one stands in the branch the tutorial does not take.
    expect(app.lastIndexOf('<LineScrubber />')).toBeGreaterThan(app.indexOf('status: tutorialActive ?'))
    const rule = src('hud', 'scrubberRoom.ts')
    for (const store of ['useBuilder', 'useDemo', 'useRegion', 'useTutorial']) expect(rule).toContain(`!${store}.getState().active`)
  })
})
