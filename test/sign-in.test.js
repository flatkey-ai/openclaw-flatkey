import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { signIn } from '../lib/sign-in.js'

const LOGIN = { device_code: 'device-secret', user_code: 'ABCD-EFGH', expires_in: 600, interval: 5 }
const ok = data => [200, { success: true, data }]
const pending = ok({ status: 'pending' })
const approved = ok({ status: 'approved', api_key: 'sk-made-for-openclaw' })

// Answers in order; an Error stands for a dropped connection.
function setup(answers, { deviceCode = true, isRemote = false, signal } = {}) {
  const requests = [], opened = [], notes = [], shown = [], waits = [], stops = []
  const ctx = {
    signal,
    isRemote,
    openUrl: async url => void opened.push(url),
    prompter: {
      note: async text => void notes.push(text),
      progress: () => ({ stop: text => stops.push(text) }),
      ...(deviceCode && { deviceCode: async params => void shown.push(params) }),
    },
  }
  const guardedFetch = async (request) => {
    requests.push({ ...request, json: JSON.parse(request.init.body) })
    const answer = answers.shift()
    if (answer instanceof Error) throw answer
    return { response: Response.json(answer[1], { status: answer[0] }), release: async () => {} }
  }
  const run = () => signIn(ctx, { version: '1.2.3', guardedFetch, failure: reason => new Error(reason), wait: async ms => void waits.push(ms) })
  return { run, requests, opened, notes, shown, waits, stops }
}

test('shows the code, opens the console and returns the key after the approval', async () => {
  const { run, requests, opened, shown, waits, stops } = setup([ok(LOGIN), pending, approved])
  assert.equal(await run(), 'sk-made-for-openclaw')
  assert.equal(opened.length, 1)
  const page = new URL(opened[0])
  assert.equal(page.origin + page.pathname, 'https://console.flatkey.ai/cli/authorize')
  assert.equal(page.searchParams.get('user_code'), 'ABCD-EFGH')
  assert.equal(page.searchParams.get('utm_source'), 'openclaw')
  assert.equal(shown[0].code, 'ABCD-EFGH')
  assert.deepEqual(waits, [5000, 5000])
  assert.equal(requests[0].json.client_name, 'OpenClaw')
  assert.equal(requests[0].json.client_version, '1.2.3')
  assert.deepEqual(requests[1].json, { device_code: 'device-secret' })
  for (const { url, requireHttps } of requests) {
    assert.equal(new URL(url).host, 'console.flatkey.ai')
    assert.equal(requireHttps, true)
  }
  assert.deepEqual(stops, ['Signed in to Flatkey.'])
})

test('in the terminal it prints the address, and opens it only on this computer', async () => {
  for (const isRemote of [true, false]) {
    const { run, opened, notes } = setup([ok(LOGIN), approved], { deviceCode: false, isRemote })
    await run()
    assert.match(notes[0], /cli\/authorize\?user_code=ABCD-EFGH.*\n.*ABCD-EFGH/)
    assert.equal(opened.length, isRemote ? 0 : 1)
  }
})

test('asks again, less often, after a dropped connection, a 429 and a 503', async () => {
  const { run, waits } = setup([ok(LOGIN), new Error('socket hang up'), [429, {}], [503, {}], approved])
  assert.equal(await run(), 'sk-made-for-openclaw')
  assert.deepEqual(waits, [5000, 10000, 15000, 20000])
})

test('says why it stopped', async () => {
  const cases = [
    [[ok(LOGIN), ok({ status: 'denied' })], /device_code_denied/],
    [[ok(LOGIN), ok({ status: 'expired' })], /device_code_expired/],
    [[ok(LOGIN), ok({ status: 'approved' })], /already used/],
    [[ok(LOGIN), [200, { success: false, message: 'Unknown code' }]], /Unknown code/],
    [[ok({ ...LOGIN, user_code: '' })], /incomplete/],
    [[[503, {}]], /provider_unavailable/],
  ]
  for (const [answers, message] of cases) {
    const { run, stops } = setup(answers)
    await assert.rejects(run(), message)
    assert.ok(!stops.includes('Signed in to Flatkey.'))
  }
})

test('stops when the person cancels', async () => {
  const { run, requests } = setup([ok(LOGIN)], { signal: AbortSignal.abort() })
  await assert.rejects(run(), { name: 'AbortError' })
  assert.equal(requests.length, 0)
})

test('OpenClaw offers the browser first and the key second', () => {
  const { providerAuthChoices } = JSON.parse(readFileSync(new URL('../openclaw.plugin.json', import.meta.url)))
  assert.deepEqual(providerAuthChoices.map(choice => choice.method), ['device-code', 'api-key'])
  assert.equal(new Set(providerAuthChoices.map(choice => choice.groupHint)).size, 1)
})
