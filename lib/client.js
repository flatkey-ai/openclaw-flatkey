const ROUTER = 'https://router.flatkey.ai'
const HINTS = {
  401: 'The Flatkey API key is wrong or was deleted. Create one at https://console.flatkey.ai/keys and run: openclaw models auth login --provider flatkey',
  402: 'The Flatkey balance is used up. Add credit at https://console.flatkey.ai/wallet',
}

export class FlatkeyError extends Error {
  constructor(message, status) {
    super(message)
    this.name = 'FlatkeyError'
    this.status = status
  }
}

// One client per picture or video, so that all of its requests share one key and one deadline.
export async function createClient({ request, resolveApiKey, guardedFetch, defaultTimeoutMs = 600_000 }) {
  const { cfg, signal } = request
  // Whoever sets another address for the provider means that address, also when it is on their own network.
  const configured = cfg?.models?.providers?.flatkey?.baseUrl
  const router = (configured ?? ROUTER).replace(/\/+$/, '').replace(/\/v1$/, '')
  const policy = configured
    ? { ...request.ssrfPolicy, allowedOrigins: [...request.ssrfPolicy?.allowedOrigins ?? [], new URL(router).origin] }
    : request.ssrfPolicy
  const apiKey = await resolveApiKey(request)
  if (!apiKey) throw new FlatkeyError(HINTS[401], 401)
  const deadline = Date.now() + (request.timeoutMs ?? defaultTimeoutMs)
  const timeLeft = () => Math.max(0, deadline - Date.now())

  async function call(url, init, read) {
    const timeoutMs = timeLeft()
    if (!timeoutMs) throw new FlatkeyError('Flatkey did not answer in time.')
    const { response, release } = await guardedFetch({
      url,
      init,
      policy,
      signal,
      timeoutMs,
      requireHttps: !configured,
      auditContext: 'flatkey-media',
    })
    try {
      return await read(response)
    } finally {
      await release()
    }
  }

  return {
    timeLeft,

    // The key goes to the router only, in a header.
    send(path, { method = 'POST', json, form, headers } = {}) {
      return call(`${router}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${apiKey}`,
          ...(json && { 'Content-Type': 'application/json' }),
          ...(headers?.(apiKey)),
        },
        body: json ? JSON.stringify(json) : form,
      }, async (response) => {
        const body = await response.json().catch(() => undefined)
        if (!response.ok || body?.success === false) throw failure(response.status, body)
        if (!body) throw new FlatkeyError('Flatkey sent an answer that is not JSON.', response.status)
        return body
      })
    },

    // Resolves to nothing when the file is larger than maxBytes.
    download(url, maxBytes) {
      return call(url, { method: 'GET' }, async (response) => {
        if (!response.ok) throw new FlatkeyError(`The download failed with HTTP ${response.status}.`, response.status)
        if (Number(response.headers.get('content-length')) > maxBytes) return undefined
        const chunks = []
        let size = 0
        for await (const chunk of response.body) {
          size += chunk.length
          if (size > maxBytes) return undefined
          chunks.push(chunk)
        }
        return { buffer: Buffer.concat(chunks), mimeType: response.headers.get('content-type')?.split(';')[0] }
      })
    },
  }
}

function failure(status, body) {
  const said = [body?.error?.message, body?.message, body?.error].find(text => typeof text === 'string' && text)
  const parts = [`Flatkey answered HTTP ${status}${said ? `: ${said}` : ''}`, HINTS[status]]
  return new FlatkeyError(parts.filter(Boolean).join('\n'), status)
}
