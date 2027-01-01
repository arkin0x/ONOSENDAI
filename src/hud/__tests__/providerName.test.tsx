/**
 * providerName.test.tsx: the invoice and the hop bar name the provider that does the work (owner decision 3,
 * 2026-12-31: a fork is never shown as HOSAKA). HOSAKA keeps its name; another provider shows its own.
 * No network: the relay is a mock and no provider is asked.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
;(globalThis as { window?: unknown }).window ??= globalThis
if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
}
;(globalThis as { document?: unknown }).document ??= { addEventListener: () => undefined, removeEventListener: () => undefined, body: { nodeType: 1 }, visibilityState: 'visible' }

// Nothing leaves the machine: a fetch that got this far is a test bug.
vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('no network in this test') }))
vi.mock('../../lib/relay', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/relay')>()),
  publishMany: vi.fn(async () => ({ ok: true })),
  query: vi.fn(async () => []),
  queryAny: vi.fn(async () => []),
  queryEach: vi.fn(async () => []),
  queryChecked: vi.fn(async () => ({ events: [], trouble: null })),
  queryAnyChecked: vi.fn(async () => ({ events: [], trouble: null })),
}))
// The modals land in place rather than in a portal, so the test reads them where they are mounted.
vi.mock('react-dom', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-dom')>()),
  createPortal: (el: unknown) => el,
}))
// The QR library is never loaded: the canvas is not what is checked.
vi.mock('qrcode', () => ({ default: { toCanvas: () => Promise.resolve() }, toCanvas: () => Promise.resolve() }))

import { mount } from '../../test/elementRoot'
import { useCyberspace } from '../../store/useCyberspace'
import { defaultHosakaUrl } from '../../lib/hosaka'
import { InvoiceModal } from '../InvoiceModal'
import { fakeBolt11 } from '../../store/fixtures/fakeBolt11'

const C = () => useCyberspace.getState()
const INVOICE = { depositId: 'd1', paymentHash: 'ab'.repeat(32), amountMsats: 21_000, bolt11: fakeBolt11(21_000, Math.floor(Date.now() / 1000) + 600), expiresAt: Math.floor(Date.now() / 1000) + 600 }

function as(apiUrl: string, provider: { version: number; name?: string } | null): void {
  useCyberspace.setState({
    cloudPrefs: { ...C().cloudPrefs, apiUrl },
    cloud: { ...C().cloud, provider: provider as never, status: 'awaiting_payment', invoice: INVOICE, invoiceOpen: true },
  })
}

afterEach(() => {
  useCyberspace.setState({ cloud: { ...C().cloud, status: 'idle', invoice: null, invoiceOpen: false, provider: null } })
})

describe('the invoice title', () => {
  it('says HOSAKA for HOSAKA', async () => {
    as(defaultHosakaUrl(), { version: 1, name: 'HOSAKA' })
    const m = await mount(<InvoiceModal />)
    expect(m.says('HOSAKA Offload for 21 sats')).toBe(true)
    await m.unmount()
  })

  it("says another provider's own name, never HOSAKA", async () => {
    as('https://compute.invalid', { version: 1, name: 'Example Compute' })
    const m = await mount(<InvoiceModal />)
    expect(m.says('Example Compute Offload for 21 sats')).toBe(true)
    expect(m.says('HOSAKA Offload')).toBe(false)
    await m.unmount()
  })

  it('names a provider that has not answered by its address', async () => {
    as('https://compute.invalid', null)
    const m = await mount(<InvoiceModal />)
    expect(m.says('compute.invalid Offload for 21 sats')).toBe(true)
    await m.unmount()
  })
})
