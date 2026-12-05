// Node 24.21's native multipart producer can enqueue after cancellation closed
// the stream. Materialize Files API image uploads before attaching the signal.
const KEY = Symbol.for('dsh-workbench.multipart-image-upload-guard')

function isImageFileUpload(input, init) {
  if (!(init?.body instanceof FormData) || !init.body.has('file') || !init.body.has('expires_after[seconds]')) return false
  try {
    const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url)
    return /\/files\/?$/.test(url.pathname) && String(init.method || 'GET').toUpperCase() === 'POST'
  } catch { return false }
}

export function guardMultipartImageFetch(fetchImpl) {
  return async function (input, init) {
    if (!isImageFileUpload(input, init)) return fetchImpl.call(this, input, init)
    init.signal?.throwIfAborted()
    // Do not wire cancellation to this local serialization stream. It must drain
    // completely; the aborted upload is rejected before any network request starts.
    const encoded = new Response(init.body)
    const body = new Uint8Array(await encoded.arrayBuffer())
    init.signal?.throwIfAborted()
    const headers = new Headers(init.headers)
    headers.set('content-type', encoded.headers.get('content-type'))
    return fetchImpl.call(this, input, { ...init, headers, body })
  }
}

export function installMultipartImageUploadGuard() {
  let holder = globalThis[KEY]
  if (!holder || holder.users === 0) {
    holder = { original: globalThis.fetch, users: 0 }
    holder.wrapped = guardMultipartImageFetch(holder.original)
    globalThis.fetch = holder.wrapped
    globalThis[KEY] = holder
  }
  holder.users++
  let released = false
  return () => {
    if (released) return
    released = true
    if (--holder.users === 0 && globalThis.fetch === holder.wrapped) globalThis.fetch = holder.original
  }
}
