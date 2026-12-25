/** loadModel.ts: the Voidsiren's shape, worked out once a page, in a worker; on the page itself where there is none. */
import type { VoidsirenParts } from './model'

let made: Promise<VoidsirenParts> | null = null

const here = async (): Promise<VoidsirenParts> => (await import('./model')).voidsirenParts()

export function loadVoidsiren(): Promise<VoidsirenParts> {
  made ??= new Promise<VoidsirenParts>((resolve, reject) => {
    let w: Worker
    try { w = new Worker(new URL('../../workers/voidsiren.worker.ts', import.meta.url), { type: 'module' }) } catch { here().then(resolve, reject); return }
    w.onmessage = (e: MessageEvent<VoidsirenParts>) => { w.terminate(); resolve(e.data) }
    w.onerror = () => { w.terminate(); here().then(resolve, reject) }
    w.postMessage(null)
  }).catch((e: unknown) => { made = null; throw e })
  return made
}
