import { setTimeout as sleep } from 'node:timers/promises'

const DEFAULT_MODEL = 'seedance-2.0-mini'
const DEFAULT_SECONDS = 5
const DEFAULT_MAX_MB = 16
const FAILED_CHECKS_IN_A_ROW = 5
const RATIOS = ['16:9', '9:16', '4:3', '3:4', '21:9', '1:1']

// resolutions in the model's own spelling, the default one second. images and videos are the most
// references. Kling 4 takes a first and a last frame only. Kling and Grok have request formats of their own.
const MODELS = {
  'seedance-2.5': rules(['480p', '720p', '1080p'], [4, 30], { images: 30, videos: 10 }),
  'seedance-2.5-flash': rules(['480p', '720p'], [4, 30], { images: 30, videos: 10 }),
  'seedance-2.0': rules(['480p', '720p', '1080p', '4k'], [4, 15], { images: 9, videos: 3 }),
  'seedance-2.0-fast': rules(['480p', '720p'], [4, 15], { images: 9, videos: 3 }),
  'seedance-2.0-mini': rules(['480p', '720p'], [4, 15], { images: 9, videos: 3 }),
  'kling-4.0': rules(['720p', '1080p'], [3, 30], { kling: true, usual: '720p' }),
  'kling-4.0-flash': rules(['720p', '1080p'], [3, 30], { kling: true, usual: '720p' }),
  'kling-4.5-preview': rules(['480p', '1080p'], [3, 45], { kling: true }),
  'wan3.0-video': rules(['480p', '720p', '1080p'], [2, 30], { images: 10, videos: 5 }),
  'wan3.0-video-prime': rules(['480p', '720p', '1080p'], [2, 30], { images: 10, videos: 5 }),
  'happywan': rules(['480p', '720p', '1080p'], [2, 45], { images: 50, videos: 10 }),
  'MiniMax-H3': rules(['768P', '2K'], [4, 15], { images: 9, videos: 3, usual: '768P', needsRatio: true }),
  'grok-imagine-video-1.5': rules(['480p', '720p', '1080p'], [1, 15], { images: 14, grok: true }),
}
export const VIDEO_MODELS = Object.keys(MODELS)

function rules(resolutions, seconds, { usual = resolutions[1], images = 0, videos = 0, kling = false, grok = false, needsRatio = false }) {
  return { resolutions, usual, seconds, images, videos, kling, grok, needsRatio }
}

export function createVideoProvider({ id, label, connect, isConfiguredAsync, pollMs = 5_000 }) {
  return {
    id,
    label,
    defaultModel: DEFAULT_MODEL,
    models: VIDEO_MODELS,
    defaultTimeoutMs: 1_200_000,
    isConfiguredAsync,
    capabilities: capabilitiesOf(MODELS[DEFAULT_MODEL]),
    catalogByModel: Object.fromEntries(VIDEO_MODELS.map(model => [model, { capabilities: capabilitiesOf(MODELS[model]) }])),
    resolveModelCapabilities: ({ model }) => MODELS[model] && capabilitiesOf(MODELS[model]),
    async generateVideo(request) {
      const model = request.model || DEFAULT_MODEL
      const media = mediaOf(request)
      // Everything that can be wrong with the request is said before a file is sent or a video is paid for.
      const draft = planVideo({ ...request, model, media })
      const client = await connect(request)
      const sent = await Promise.all(media.map(async item => ({ ...item, url: item.url ?? await upload(client, item) })))
      const body = sent.length ? planVideo({ ...request, model, media: sent }) : draft
      const task = await client.send('/v1/videos', { json: body })
      const taskId = task.id ?? task.task_id
      if (!taskId) throw new Error('Flatkey started no video: the answer has no ID.')
      const url = urlOf(await finished(client, task, taskId, pollMs))
      if (!url) throw new Error(`Flatkey sent no address for video ${taskId}.`)
      const maxBytes = (request.cfg?.agents?.defaults?.mediaMaxMb ?? DEFAULT_MAX_MB) * 1024 * 1024
      // A paid video isn't lost when its download fails: OpenClaw can deliver the address.
      const file = await client.download(url, maxBytes).catch(() => undefined)
      return {
        model,
        videos: [{ url, buffer: file?.buffer, mimeType: 'video/mp4', fileName: `flatkey-${taskId}.mp4` }],
        metadata: { taskId, durationSeconds: body.duration, resolution: body.resolution },
      }
    },
  }
}

function capabilitiesOf({ resolutions, seconds: [min, max], images, videos, kling, grok }) {
  const mode = {
    maxVideos: 1,
    maxDurationSeconds: max,
    supportedDurationSeconds: Array.from({ length: max - min + 1 }, (_, index) => min + index),
    resolutions: resolutions.map(value => value.toUpperCase()),
    supportsResolution: true,
    supportsDuration: true,
    supportsAspectRatio: !kling,
    supportsAudio: !kling,
    ...(!kling && { aspectRatios: RATIOS }),
  }
  return {
    ...mode,
    generate: mode,
    imageToVideo: {
      ...mode,
      enabled: true,
      maxInputImages: kling ? 2 : images,
      supportedImageRoles: ['first_frame', ...(grok ? [] : ['last_frame']), ...(kling ? [] : ['reference_image'])],
    },
    videoToVideo: { ...mode, enabled: videos > 0, maxInputVideos: videos, maxInputImages: images },
  }
}

// A single picture without a role is where the video starts, several are references.
function mediaOf({ inputImages = [], inputVideos = [], inputAudios = [] }) {
  if (inputAudios.length) throw new Error('This plugin sends no reference sound. Leave it out.')
  const usual = inputImages.length === 1 && !inputVideos.length ? 'first_frame' : 'reference_image'
  return [
    ...inputImages.map(image => ({ ...image, kind: 'image', role: image.role ?? usual })),
    ...inputVideos.map(video => ({ ...video, kind: 'video', role: 'reference_video' })),
  ]
}

export function planVideo({ model, prompt, media, resolution, durationSeconds = DEFAULT_SECONDS, aspectRatio, audio }) {
  const rule = MODELS[model]
  if (!rule) throw new Error(`This plugin can't make videos with ${model}. It knows ${VIDEO_MODELS.join(', ')}.`)
  const named = role => media.filter(item => item.role === role)
  const [first, last] = [named('first_frame'), named('last_frame')]
  const [images, videos] = [named('reference_image'), named('reference_video')]
  if (first.length + last.length + images.length + videos.length < media.length) throw new Error(`${model} takes the picture roles first_frame, last_frame and reference_image.`)
  if (first.length > 1 || last.length > 1) throw new Error('A video has one first and one last frame.')
  if (last.length && rule.grok) throw new Error(`${model} takes no last frame.`)
  if (last.length && !first.length) throw new Error('A last frame needs a first frame.')
  if (first.length && images.length + videos.length) throw new Error('Send either first and last frames or references, not both.')
  if (images.length > rule.images) throw new Error(rule.images ? `${model} takes up to ${rule.images} reference pictures.` : `${model} takes no reference pictures, only a first and a last frame.`)
  if (videos.length > rule.videos) throw new Error(rule.videos ? `${model} takes up to ${rule.videos} reference videos.` : `${model} takes no reference videos.`)

  // Length and resolution are always named: left out, some models choose their most expensive ones.
  const [min, max] = rule.seconds
  if (!Number.isInteger(durationSeconds) || durationSeconds < min || durationSeconds > max) throw new Error(`${model} makes videos of ${min} to ${max} whole seconds.`)
  const chosen = resolution ? rule.resolutions.find(value => value.toLowerCase() === resolution.toLowerCase()) : rule.usual
  if (!chosen) throw new Error(`${model} takes the resolutions ${rule.resolutions.join(', ')}.`)
  const body = { model, prompt, resolution: chosen, duration: durationSeconds }

  if (rule.kling) {
    return { ...body, ...(first.length && { image: first[0].url }), ...(last.length && { metadata: { image_tail: last[0].url } }) }
  }
  if (rule.grok) {
    return {
      ...body,
      ...(first.length && { image: first[0].url }),
      ...(images.length && { reference_images: images.map(({ url }) => ({ url })) }),
      ...(aspectRatio && { aspect_ratio: aspectRatio }),
      ...(audio !== undefined && { generate_audio: audio }),
    }
  }
  const isSeedance25 = model.startsWith('seedance-2.5')
  const ratio = aspectRatio ?? (rule.needsRatio && !media.length ? RATIOS[0] : undefined)
  return {
    ...body,
    content: [
      { type: 'text', text: prompt },
      ...media.map(({ kind, role, url }) => ({ type: `${kind}_url`, [`${kind}_url`]: { url }, role })),
    ],
    generate_audio: audio ?? true,
    // Seedance 2.5 takes the shape of the first frame and refuses another one.
    ...(isSeedance25 && first.length ? { ratio: 'adaptive' } : ratio && { ratio }),
    ...(isSeedance25 && images.length + videos.length > 0 && { omni_reference_task_type: 'auto' }),
  }
}

async function upload(client, { kind, buffer, mimeType, fileName }) {
  if (!buffer) throw new Error(`A reference ${kind} has neither a file nor an address.`)
  const type = mimeType ?? (kind === 'video' ? 'video/mp4' : 'image/png')
  const form = new FormData()
  form.append('file', new Blob([buffer], { type }), fileName ?? `reference.${type.split('/')[1]}`)
  const { data } = await client.send(`/v1/temp-media/${kind}s`, { form })
  const url = data?.signed_url ?? data?.url
  if (!url) throw new Error(`Flatkey took a reference ${kind} but sent no address for it.`)
  return url
}

async function finished(client, task, taskId, pollMs) {
  let current = task
  let failedChecks = 0
  while (true) {
    if (current.status === 'completed') return current
    if (current.status === 'failed') throw new Error(`Flatkey could not make the video: ${reasonOf(current)}`)
    // The video is paid for once it has started, so a new order would cost again.
    if (client.timeLeft() <= pollMs) throw new Error(`Video ${taskId} is still being made and is already ordered. Look for it at https://console.flatkey.ai/usage-logs/task before ordering it again.`)
    await sleep(pollMs)
    try {
      current = await client.send(`/v1/videos/${encodeURIComponent(taskId)}`, { method: 'GET' })
      failedChecks = 0
    } catch (error) {
      failedChecks += 1
      const passing = !error.status || error.status === 429 || error.status >= 500
      if (!passing || failedChecks === FAILED_CHECKS_IN_A_ROW) throw new Error(`Video ${taskId} is ordered, but asking for it failed: ${error.message}`, { cause: error })
    }
  }
}

const reasonOf = ({ error }) => (typeof error === 'string' ? error : error?.message) ?? 'no reason given'
const urlOf = ({ metadata, url, video_url: video }) => metadata?.url ?? url ?? video?.url
