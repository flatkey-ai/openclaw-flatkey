import { setTimeout as sleep } from 'node:timers/promises'

const ADDRESS = 'https://console.flatkey.ai/api/cli/device_authorizations'
const SOURCE = { utm_source: 'openclaw', utm_medium: 'plugin', utm_campaign: 'own_openclaw' }
const AGAIN = 'Start the sign-in again, or use an API key.'

// Built here and not taken from the answer: the person is signed in on the console's own address.
const approvalPage = code => `https://console.flatkey.ai/cli/authorize?${new URLSearchParams({ user_code: code, ...SOURCE })}`

/**
 * Sign-in with the browser: Flatkey shows a page where the person approves
 * OpenClaw, and answers with an API key made for it. Resolves to that key.
 */
export async function signIn(ctx, { version, guardedFetch, failure, wait = sleep }) {
  const check = () => {
    ctx.signal?.throwIfAborted()
    ctx.assertCurrent?.()
  }

  // Resolves to undefined when it is worth asking again: offline for a moment, too many requests, a server error.
  async function ask(path, json) {
    check()
    let answer
    try {
      answer = await guardedFetch({
        url: `${ADDRESS}${path}`,
        init: { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(json) },
        signal: ctx.signal,
        timeoutMs: 20_000,
        requireHttps: true,
        policy: { hostnameAllowlist: ['console.flatkey.ai'] },
        auditContext: 'flatkey-sign-in',
      })
    } catch {
      check()
      return undefined
    }
    try {
      const { response } = answer
      if (response.status === 429 || response.status >= 500) return undefined
      const body = await response.json().catch(() => undefined)
      if (response.ok && !body) return undefined
      if (!response.ok || !body.success || !body.data) {
        throw new Error(`Flatkey did not accept the sign-in: ${body?.message || `HTTP ${response.status}`}. ${AGAIN}`)
      }
      return body.data
    } finally {
      await answer.release()
    }
  }

  // The device ID is random: nothing about the computer is sent.
  const login = await ask('', { client_name: 'OpenClaw', client_version: version, device_id: crypto.randomUUID() })
  if (!login) throw failure('provider_unavailable')
  const { user_code: code, device_code: deviceCode, expires_in: lifetime } = login
  if (!code || !deviceCode || !(lifetime > 0)) throw new Error(`Flatkey sent an incomplete answer. ${AGAIN}`)
  const page = approvalPage(code)
  const deadline = Date.now() + lifetime * 1000
  check()

  if (ctx.prompter.deviceCode) {
    await ctx.openUrl(page)
    await ctx.prompter.deviceCode({
      title: 'Sign in with Flatkey',
      code,
      expiresInMinutes: Math.ceil(lifetime / 60),
      message: 'Approve this code on the Flatkey page. You can create an account there too.',
    })
  } else {
    await ctx.prompter.note(`Open ${page}\nand approve the code ${code}.`, 'Sign in with Flatkey')
    // The note already shows the address.
    if (!ctx.isRemote) await ctx.openUrl(page).catch(() => {})
  }

  const progress = ctx.prompter.progress('Waiting for your approval in the browser…')
  let done = false
  try {
    let seconds = login.interval > 0 ? login.interval : 5
    while (Date.now() < deadline) {
      await wait(Math.min(seconds * 1000, deadline - Date.now()), undefined, { signal: ctx.signal })
      const answer = await ask('/token', { device_code: deviceCode })
      check()
      if (!answer) {
        seconds = Math.min(seconds + 5, 30)
        continue
      }
      if (answer.status === 'denied') throw failure('device_code_denied')
      if (answer.status === 'expired') break
      if (answer.status === 'approved') {
        // Flatkey hands out the key once.
        if (!answer.api_key) throw new Error(`This code was already used. ${AGAIN}`)
        done = true
        return answer.api_key
      }
      if (answer.status !== 'pending') throw new Error(`Flatkey sent an answer this plugin does not know. ${AGAIN}`)
    }
    throw failure('device_code_expired')
  } finally {
    progress.stop(done ? 'Signed in to Flatkey.' : 'Not signed in to Flatkey.')
  }
}
