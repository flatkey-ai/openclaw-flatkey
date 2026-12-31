import assert from 'node:assert/strict'
import { after, before, beforeEach, test } from 'node:test'
import { createClient } from '../lib/client.js'
import { IMAGE_MODELS, createImageProvider } from '../lib/images.js'
import { VIDEO_MODELS, createVideoProvider, planVideo } from '../lib/videos.js'
import { MP4, PNG, startStandin } from './standin.js'

const answers = {}
let standin
let cfg
let guards
before(async () => {
  standin = await startStandin({ answers })
  cfg = { models: { providers: { flatkey: { baseUrl: `${standin.url}/v1` } } } }
})
after(() => standin.close())
beforeEach(() => {
  standin.requests.length = 0
  guards = []
  for (const name of Object.keys(answers)) delete answers[name]
})

async function guardedFetch({ url, init, ...guard }) {
  guards.push(guard)
  return { response: await fetch(url, init), release: async () => {} }
}
const setUp = (create, apiKey = 'test-key') => create({
  id: 'flatkey',
  label: 'Flatkey',
  pollMs: 1,
  isConfiguredAsync: async () => true,
  connect: request => createClient({ request, guardedFetch, resolveApiKey: async () => apiKey }),
})
const image = (request, apiKey) => setUp(createImageProvider, apiKey).generateImage({ cfg, prompt: 'A red fox', ...request })
const video = (request, apiKey) => setUp(createVideoProvider, apiKey).generateVideo({ cfg, prompt: 'A red fox', ...request })
const picture = { buffer: PNG, mimeType: 'image/png', fileName: 'fox.png' }

test('Nano Banana gets the shape, the size and its references inline', async () => {
  const result = await image({ model: 'gemini-nano-banana-3', aspectRatio: '16:9', resolution: '2K', inputImages: [picture] })
  assert.deepEqual(result, { model: 'gemini-nano-banana-3', images: [{ buffer: PNG, mimeType: 'image/png', fileName: 'flatkey-1.png' }] })
  const [{ path, headers, body }] = standin.requests
  assert.equal(path, '/v1beta/models/gemini-nano-banana-3:generateContent')
  assert.equal(headers['x-goog-api-key'], 'test-key')
  assert.deepEqual(body.generationConfig, { responseModalities: ['TEXT', 'IMAGE'], imageConfig: { aspectRatio: '16:9', imageSize: '2K' } })
  assert.deepEqual(body.contents[0].parts, [{ inlineData: { mimeType: 'image/png', data: PNG.toString('base64') } }, { text: 'A red fox' }])
})

test('GPT Image gets its options, and references as a form', async () => {
  await image({ model: 'gpt-image-2.6-flare', count: 2, size: '1536x1024', quality: 'low', outputFormat: 'webp' })
  await image({ model: 'gpt-image-2.6-flare', inputImages: [picture] })
  await image({ model: 'gpt-image-2.6-flare', inputImages: [picture, picture] })
  const [made, edited, combined] = standin.requests
  assert.equal(made.path, '/v1/images/generations')
  assert.deepEqual(made.body, { model: 'gpt-image-2.6-flare', prompt: 'A red fox', n: 2, size: '1536x1024', quality: 'low', output_format: 'webp' })
  assert.equal(edited.path, '/v1/images/edits')
  assert.match(edited.body, /name="image"; filename="fox\.png"/)
  assert.equal(combined.body.match(/name="image\[\]"/g).length, 2)
})

test('Seedream gets an exact size and no label in the corner', async () => {
  await image({ model: 'seedream-5-0-pro', aspectRatio: '9:16', resolution: '1K', inputImages: [picture] })
  const [{ body }] = standin.requests
  assert.equal(body.size, '720x1280')
  assert.equal(body.watermark, false)
  assert.equal(body.image, `data:image/png;base64,${PNG.toString('base64')}`)
  assert.equal(body.n, undefined)
})

test('Grok makes and changes pictures in its own words', async () => {
  await image({ model: 'grok-imagine-image-2.0', aspectRatio: '16:9', resolution: '2K' })
  await image({ model: 'grok-imagine-image-2.0', inputImages: [picture] })
  const [made, edited] = standin.requests
  assert.deepEqual(made.body, { model: 'grok-imagine-image-2.0', prompt: 'A red fox', response_format: 'b64_json', aspect_ratio: '16:9', resolution: '2k' })
  assert.equal(edited.path, '/v1/images/edits')
})

test('every image model says what it takes', () => {
  const { models, capabilitiesByModel, defaultModel } = setUp(createImageProvider)
  assert.deepEqual(models, IMAGE_MODELS)
  assert.ok(models.includes(defaultModel))
  for (const model of models) assert.equal(capabilitiesByModel[model].edit.maxInputImages, model.startsWith('grok') ? 3 : 5, model)
})

test('a video is ordered once, awaited and handed over as file and address', async () => {
  let checks = 0
  answers['GET /v1/videos/video_1'] = () => {
    checks += 1
    if (checks === 1) return [502, {}]
    if (checks === 2) return [200, { status: 'in_progress' }]
    return [200, { status: 'completed', metadata: { url: `${standin.url}/files/video.mp4` } }]
  }
  const result = await video({ model: 'seedance-2.5', resolution: '1080P', durationSeconds: 8, aspectRatio: '9:16', audio: false })
  assert.deepEqual(result.videos, [{ url: `${standin.url}/files/video.mp4`, buffer: MP4, mimeType: 'video/mp4', fileName: 'flatkey-video_1.mp4' }])
  assert.equal(standin.requests.filter(({ method }) => method === 'POST').length, 1)
  assert.deepEqual(standin.requests[0].body, {
    model: 'seedance-2.5',
    prompt: 'A red fox',
    resolution: '1080p',
    duration: 8,
    content: [{ type: 'text', text: 'A red fox' }],
    generate_audio: false,
    ratio: '9:16',
  })
  assert.equal(standin.requests.at(-1).headers.authorization, undefined, 'the key must not go to the file host')
})

test('length and resolution are always named', async () => {
  for (const model of VIDEO_MODELS) await video({ model })
  for (const { body } of standin.requests.filter(({ method }) => method === 'POST')) {
    assert.equal(body.duration, 5, body.model)
    assert.ok(body.resolution, body.model)
  }
})

test('files are uploaded, and one picture is the first frame', async () => {
  await video({ model: 'kling-4.0', inputImages: [picture] })
  const [upload, order] = standin.requests
  assert.equal(upload.path, '/v1/temp-media/images')
  assert.match(order.body.image, /\/files\/upload-1$/)
  assert.deepEqual(Object.keys(order.body), ['model', 'prompt', 'resolution', 'duration', 'image'])
})

test('a video too large for OpenClaw keeps its address', async () => {
  const [{ url, buffer }] = (await video({ cfg: { ...cfg, agents: { defaults: { mediaMaxMb: 0.001 } } } })).videos
  assert.ok(url)
  assert.equal(buffer, undefined)
})

test('Grok videos get one field per kind of picture', () => {
  const media = ['a', 'b'].map(url => ({ kind: 'image', role: 'reference_image', url }))
  const model = 'grok-imagine-video-1.5'
  assert.deepEqual(planVideo({ model, prompt: 'x', media, aspectRatio: '9:16' }), { model, prompt: 'x', resolution: '720p', duration: 5, reference_images: [{ url: 'a' }, { url: 'b' }], aspect_ratio: '9:16' })
  assert.throws(() => planVideo({ model, prompt: 'x', media: [{ kind: 'image', role: 'last_frame', url: 'a' }] }), /no last frame/)
})

test('several pictures are references', () => {
  const media = ['a', 'b'].map(url => ({ kind: 'image', role: 'reference_image', url }))
  const body = planVideo({ model: 'seedance-2.5', prompt: 'x', media })
  assert.deepEqual(body.content.slice(1).map(item => [item.type, item.image_url.url, item.role]), [['image_url', 'a', 'reference_image'], ['image_url', 'b', 'reference_image']])
  assert.equal(body.omni_reference_task_type, 'auto')
})

test('a request that would waste money stops before anything is sent', async () => {
  const wrong = [
    [{ model: 'seedance-2.0', durationSeconds: 60 }, /4 to 15/],
    [{ model: 'seedance-2.0-mini', resolution: '1080P' }, /480p, 720p/],
    [{ model: 'kling-4.0', inputImages: [picture, picture] }, /no reference pictures/],
    [{ model: 'kling-4.0', inputVideos: [{ url: 'https://example.com/a.mp4' }] }, /no reference videos/],
    [{ model: 'happywan', inputImages: [{ ...picture, role: 'last_frame' }] }, /needs a first frame/],
    [{ model: 'happywan', inputAudios: [{ url: 'https://example.com/a.mp3' }] }, /no reference sound/],
    [{ model: 'something-else' }, /can't make videos/],
  ]
  for (const [request, message] of wrong) await assert.rejects(video(request), message)
  await assert.rejects(image({ model: 'something-else' }), /can't make pictures/)
  await assert.rejects(image({ inputImages: Array(6).fill(picture) }), /up to 5/)
  assert.equal(standin.requests.length, 0)
})

test('errors say what to do and never show the key', async () => {
  await assert.rejects(image({}, 'wrong-key'), error => error.message.includes('Invalid token') && error.message.includes('auth login') && !error.message.includes('wrong-key'))
  await assert.rejects(image({}, ''), /auth login/)
  answers['POST /v1/videos'] = [402, { error: { message: 'No credit' } }]
  await assert.rejects(video({}), /No credit\n.*wallet/)
  delete answers['POST /v1/videos']
  answers['GET /v1/videos/video_1'] = [200, { status: 'failed', error: { message: 'Refused' } }]
  await assert.rejects(video({}), /Refused/)
  answers['GET /v1/videos/video_1'] = [200, { status: 'in_progress' }]
  await assert.rejects(video({ timeoutMs: 60 }), /already ordered|in time/)
})

test('requests are guarded', async () => {
  await image({ ssrfPolicy: { blockedHostnames: ['x'] } })
  assert.deepEqual(guards[0].policy, { blockedHostnames: ['x'], allowedOrigins: [standin.url] })
  const seen = []
  const client = await createClient({
    request: {},
    resolveApiKey: async () => 'test-key',
    guardedFetch: async (options) => {
      seen.push(options)
      return { response: Response.json({}), release: async () => {} }
    },
  })
  await client.send('/v1/videos', { json: {} })
  assert.equal(seen[0].url, 'https://router.flatkey.ai/v1/videos')
  assert.equal(seen[0].requireHttps, true)
  assert.equal(seen[0].policy, undefined)
})
