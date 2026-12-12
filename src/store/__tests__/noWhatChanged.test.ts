/**
 * noWhatChanged.test.ts - the WHAT CHANGED card and the VIEW hint that followed it are gone (owner, 2026-12-11: no
 * player should ever see the card again; and his permanent rule, no instruction text in the HUD). Nothing is left
 * that could open the card or put TAB · VIEW (TAP VIEW TO LOOK AROUND on a finger) in the line over the hotbar, for a
 * new player, a returning one, or one who closed the welcome. The stored `onosendai:changed:<pubkey>` and
 * `onosendai:hints:<pubkey>` records stay on disk untouched, just unread.
 */

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const SRC = fileURLToPath(new URL('../../', import.meta.url))
const at = (path: string): string => join(SRC, path)

/** Every source file the app ships (tests and fixtures left out). */
function appFiles(dir = SRC): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) { if (name !== '__tests__' && name !== 'fixtures' && name !== 'test') out.push(...appFiles(p)); continue }
    if (/\.(ts|tsx|css)$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(p)
  }
  return out
}

describe('WHAT CHANGED is gone', () => {
  it('no card, no store for it, no hints module', () => {
    expect(existsSync(at('hud/WhatChangedCard.tsx'))).toBe(false)
    expect(existsSync(at('store/whatChanged.ts'))).toBe(false)
    expect(existsSync(at('store/modeHints.ts'))).toBe(false)
  })

  it('the app draws none and starts no watcher for it', () => {
    const app = readFileSync(at('App.tsx'), 'utf8')
    expect(app).not.toMatch(/WhatChanged|whatChanged|modeHints|watchModeHints/)
    expect(readFileSync(at('styles.css'), 'utf8')).not.toMatch(/\.changed__|modal__card\.changed/)
  })
})

describe('no player gets the VIEW hint', () => {
  it('nothing the app ships says TAB · VIEW, TAP VIEW TO LOOK AROUND, or the card\'s lines', () => {
    const words = /TAB · VIEW|TAP VIEW TO LOOK AROUND|HOLD ENTER · HOP|HOLD HOP HERE TO HOP|You walk and build here|Let go early and nothing happens/
    const found = appFiles().filter((p) => words.test(readFileSync(p, 'utf8')))
    expect(found).toEqual([])
  })

  it('nothing reads or writes the hints\' or the card\'s seen records any more', () => {
    const found = appFiles().filter((p) => /onosendai:hints:|onosendai:changed:/.test(readFileSync(p, 'utf8')))
    expect(found).toEqual([])
  })
})
