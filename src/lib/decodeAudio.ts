/**
 * decodeAudio.ts: decode a file's bytes into a buffer on a context, by the
 * callback form of decodeAudioData, which every Safari has (the promise form
 * came only with iOS 14.5; store/useHiddenAudio.ts decodeWhole does the same).
 * Rejects when the bytes cannot be decoded here.
 */
export function decodeAudio(ac: BaseAudioContext, bytes: ArrayBuffer): Promise<AudioBuffer> {
  return new Promise<AudioBuffer>((resolve, reject) => {
    try {
      const p = ac.decodeAudioData(bytes, resolve, () => reject(new Error('This browser cannot decode this file.')))
      // Where it also answers with a promise, its answer is the callback's too (settling twice is harmless).
      if (p && typeof (p as Promise<AudioBuffer>).then === 'function') (p as Promise<AudioBuffer>).then(resolve, () => { /* told by the callback */ })
    } catch (e) { reject(e) }
  })
}
