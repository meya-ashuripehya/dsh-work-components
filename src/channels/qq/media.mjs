import { appendFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { Agent } from 'undici'
import { SecureRemoteMediaFetcher } from '../../../vendor/wsz987/channel-core/lib/media/secure-fetcher.js'

export function recordQQMedia(entry) {
  try {
    const dir = join(process.env.DSH_HOME || join(homedir(), '.dsh'), 'dsh-channels')
    mkdirSync(dir, { recursive: true })
    appendFileSync(join(dir, 'qq-media.jsonl'), JSON.stringify({ at: new Date().toISOString(), ...entry }) + '\n')
  } catch { /* diagnostics must not interrupt message delivery */ }
}

/** Apply the QQ proxy choice to media downloads as well as token/API requests. */
export function createQQMediaFetcher({ useSystemProxy = false, fetchImpl = globalThis.fetch,
  direct = new Agent(), report = recordQQMedia } = {}) {
  const fetcher = new SecureRemoteMediaFetcher({
    fetch: (url, options) => fetchImpl(url, useSystemProxy ? options : { ...options, dispatcher: direct }),
  })
  return {
    async fetchBounded(url, options) {
      let host = ''
      try { host = new URL(url).hostname } catch { /* validation stays with secure fetcher */ }
      try {
        const result = await fetcher.fetchBounded(url, options)
        report({ stage: 'download', ok: true, host, bytes: result.data.byteLength, mimeType: result.mimeType, useSystemProxy })
        return result
      } catch (error) {
        // Never persist the URL query: QQ download URLs contain short-lived credentials.
        report({ stage: 'download', ok: false, host, code: error?.code || error?.cause?.code || error?.name, useSystemProxy })
        throw error
      }
    },
    dispose: () => direct.close(),
  }
}

/** Record whether the native attachment service actually commits each QQ image. */
export function installQQImageDiagnostics(BridgeClass, report = recordQQMedia) {
  const proto = BridgeClass?.prototype
  if (!proto || typeof proto.saveImageHook !== 'function' || proto.__dshQQImageDiagnostics) return
  const original = proto.saveImageHook
  proto.saveImageHook = function (event, sessionId) {
    const commit = original.call(this, event, sessionId)
    if (event?.channel !== 'qq') return commit
    const images = event.message?.content?.filter((part) => part.type === 'image') || []
    for (const part of images) report({ stage: 'ingress', bytes: part.localData?.byteLength || 0,
      code: part.ingressFailure, saveHook: typeof commit === 'function' })
    if (typeof commit !== 'function') return commit
    return async (input) => {
      try {
        const ref = await commit(input)
        report({ stage: 'attachment', ok: true, bytes: ref.bytes, mediaType: ref.mediaType })
        return ref
      } catch (error) {
        report({ stage: 'attachment', ok: false, code: error?.code || error?.name })
        throw error
      }
    }
  }
  Object.defineProperty(proto, '__dshQQImageDiagnostics', { value: true })
}
