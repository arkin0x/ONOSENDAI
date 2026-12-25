/** toastKeep.test.ts - a toast that must be read (useToast.ts keep) waits its turn, and is not lost to another. */

import { beforeEach, describe, expect, it } from 'vitest'
import { useToast } from '../useToast'

const S = useToast.getState
const up = (): string | undefined => S().toast?.label
const full = { label: 'STORAGE FULL', meta: '', mark: 'block' as const, sticky: true }
const aside = { label: '2 MOVES SET ASIDE', meta: '', mark: 'block' as const, sticky: true, keep: true }
beforeEach(() => { useToast.setState({ toast: null, waiting: [] }) })

describe('a toast to keep', () => {
  it('comes after the one that is up', () => {
    S().show(full); S().show(aside)
    expect(up()).toBe('STORAGE FULL')
    S().dismiss()
    expect(up()).toBe('2 MOVES SET ASIDE')
    S().dismiss()
    expect(up()).toBeUndefined()
  })

  it('comes back after one that came over it, however many do', () => {
    S().show(aside); S().show(full); S().show({ ...full, label: 'ANOTHER' })
    expect(up()).toBe('ANOTHER')
    S().dismiss()
    expect(up()).toBe('2 MOVES SET ASIDE')
  })

  it('others replace each other, as ever', () => {
    S().show(full); S().show({ ...full, label: 'ANOTHER' }); S().dismiss()
    expect(up()).toBeUndefined()
  })
})
