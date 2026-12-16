/**
 * chatRepeat.test.tsx - SPEAKEASY MODE: an Enter made by the key's
 * auto-repeat sends nothing (hud/ChatDock.tsx repeatedEnter), so a key held
 * down never sends a line held back, nor one line many times.
 */
import { describe, expect, it } from 'vitest'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
}

const { repeatedEnter } = await import('../ChatDock')

describe('a held Enter', () => {
  it('the first press sends; its repeats do not', () => {
    expect(repeatedEnter({ key: 'Enter', repeat: false })).toBe(false)
    expect(repeatedEnter({ key: 'Enter', repeat: true })).toBe(true)
    expect(repeatedEnter({ key: 'a', repeat: true })).toBe(false)
  })
})
