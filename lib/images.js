const MAX_REFERENCES = 5
const DEFAULT_MODEL = 'gemini-nano-banana-3'
const GPT_SIZES = ['1024x1024', '1536x1024', '1024x1536']
const GEMINI_RATIOS = ['1:1', '2:3', '3:2', '3:4', '4:3', '4:5', '5:4', '9:16', '16:9', '21:9']
// Seedream takes exact sizes. These are its 2K sizes, 1K is half of each side.
const SEEDREAM_2K = {
  '1:1': [2048, 2048],
  '3:2': [2496, 1664],
  '2:3': [1664, 2496],
  '4:3': [2304, 1728],
  '3:4': [1728, 2304],
  '16:9': [2560, 1440],
  '9:16': [1440, 2560],
}

const FAMILIES = [
  {
    matches: /^gemini-3\.1-flash-lite-image/i,
    capabilities: capabilities({ maxCount: 1, aspectRatios: GEMINI_RATIOS, resolutions: ['1K'] }),
    generate: generateWithNanoBanana,
  },
  {
    matches: /^gemini/i,
    capabilities: capabilities({ maxCount: 1, aspectRatios: GEMINI_RATIOS, resolutions: ['1K', '2K', '4K'] }),
    generate: generateWithNanoBanana,
  },
  {
    matches: /^gpt-image/i,
    capabilities: capabilities({
      maxCount: 4,
      sizes: GPT_SIZES,
      qualities: ['low', 'medium', 'high', 'auto'],
      formats: ['png', 'jpeg', 'webp'],
    }),
    generate: generateWithGptImage,
  },
  {
    matches: /^grok-imagine-image/i,
    capabilities: capabilities({ maxCount: 1, aspectRatios: GEMINI_RATIOS, resolutions: ['1K', '2K'], references: 3 }),
    generate: generateWithGrok,
  },
  {
    // Only the Pro model makes 1K pictures.
    matches: /^seedream-5-0$/i,
    capabilities: capabilities({ maxCount: 1, aspectRatios: Object.keys(SEEDREAM_2K), resolutions: ['2K'] }),
    generate: generateWithSeedream,
  },
  {
    matches: /^seedream/i,
    capabilities: capabilities({ maxCount: 1, aspectRatios: Object.keys(SEEDREAM_2K), resolutions: ['1K', '2K'] }),
    generate: generateWithSeedream,
  },
]
const familyOf = model => FAMILIES.find(({ matches }) => matches.test(model))

export const IMAGE_MODELS = [
  DEFAULT_MODEL,
  'gemini-3-pro-image',
  'gemini-3.1-flash-image',
  'gemini-3.1-flash-lite-image',
  'gpt-image-2.6-flare',
  'gpt-image-2.6-sunburst',
  'seedream-5-0-pro',
  'seedream-5-0',
  'grok-imagine-image-2.0',
]

export function createImageProvider({ id, label, connect, isConfiguredAsync }) {
  return {
    id,
    label,
    defaultModel: DEFAULT_MODEL,
    models: IMAGE_MODELS,
    defaultTimeoutMs: 600_000,
    isConfiguredAsync,
    capabilities: familyOf(DEFAULT_MODEL).capabilities,
    capabilitiesByModel: Object.fromEntries(IMAGE_MODELS.map(model => [model, familyOf(model).capabilities])),
    async generateImage(request) {
      const model = request.model || DEFAULT_MODEL
      const family = familyOf(model)
      if (!family) throw new Error(`This plugin can't make pictures with ${model}. It knows ${IMAGE_MODELS.join(', ')}.`)
      const references = request.inputImages ?? []
      const { maxInputImages } = family.capabilities.edit
      if (references.length > maxInputImages) throw new Error(`${model} takes up to ${maxInputImages} reference pictures here.`)
      const found = await family.generate(await connect(request), { ...request, model, references })
      if (!found.length) throw new Error(`${model} returned no picture. Its safety filter may have refused the prompt.`)
      return { model, images: found.map(toImage) }
    },
  }
}

function capabilities({ maxCount, sizes, aspectRatios, resolutions, qualities, formats, references = MAX_REFERENCES }) {
  const mode = {
    maxCount,
    supportsSize: Boolean(sizes),
    supportsAspectRatio: Boolean(aspectRatios),
    supportsResolution: Boolean(resolutions),
  }
  return {
    generate: mode,
    edit: { ...mode, enabled: true, maxInputImages: references },
    geometry: { ...(sizes && { sizes }), ...(aspectRatios && { aspectRatios }), ...(resolutions && { resolutions }) },
    ...(qualities && { output: { qualities, formats } }),
  }
}

async function generateWithNanoBanana(client, { model, prompt, references, aspectRatio, resolution }) {
  const answer = await client.send(`/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    headers: key => ({ 'x-goog-api-key': key }),
    json: {
      contents: [{
        role: 'user',
        parts: [
          ...references.map(({ buffer, mimeType }) => ({ inlineData: { mimeType, data: buffer.toString('base64') } })),
          { text: prompt },
        ],
      }],
      generationConfig: {
        responseModalities: ['TEXT', 'IMAGE'],
        ...((aspectRatio || resolution) && {
          imageConfig: { ...(aspectRatio && { aspectRatio }), ...(resolution && { imageSize: resolution }) },
        }),
      },
    },
  })
  return (answer.candidates ?? [])
    .flatMap(({ content }) => content?.parts ?? [])
    // A picture marked as a thought is a draft of the final one.
    .filter(part => part.inlineData?.data && !part.thought)
    .map(({ inlineData }) => ({ base64: inlineData.data, mimeType: inlineData.mimeType }))
}

async function generateWithGptImage(client, { model, prompt, references, count, size, quality, outputFormat }) {
  const fields = {
    model,
    prompt,
    n: count ?? 1,
    size: size ?? GPT_SIZES[0],
    ...(quality && { quality }),
    ...(outputFormat && { output_format: outputFormat }),
  }
  return base64Of(await makeOrEdit(client, fields, references), outputFormat)
}

async function generateWithGrok(client, { model, prompt, references, aspectRatio, resolution }) {
  return base64Of(await makeOrEdit(client, {
    model,
    prompt,
    response_format: 'b64_json',
    ...(aspectRatio && { aspect_ratio: aspectRatio }),
    ...(resolution && { resolution: resolution.toLowerCase() }),
  }, references))
}

async function makeOrEdit(client, fields, references) {
  if (!references.length) return client.send('/v1/images/generations', { json: fields })
  const form = new FormData()
  for (const [name, value] of Object.entries(fields)) form.append(name, String(value))
  for (const [index, { buffer, mimeType, fileName }] of references.entries()) {
    form.append(references.length > 1 ? 'image[]' : 'image', new Blob([buffer], { type: mimeType }), fileName ?? `reference-${index + 1}.${extension(mimeType)}`)
  }
  return client.send('/v1/images/edits', { form })
}

async function generateWithSeedream(client, { model, prompt, references, aspectRatio = '1:1', resolution = '2K' }) {
  const sides = SEEDREAM_2K[aspectRatio]
  if (!sides) throw new Error(`${model} has no ${aspectRatio} here. It takes ${Object.keys(SEEDREAM_2K).join(', ')}.`)
  const images = references.map(({ buffer, mimeType }) => `data:${mimeType};base64,${buffer.toString('base64')}`)
  return base64Of(await client.send('/v1/images/generations', {
    json: {
      model,
      prompt,
      size: sides.map(side => resolution === '1K' ? side / 2 : side).join('x'),
      response_format: 'b64_json',
      watermark: false,
      ...(images.length && { image: images.length > 1 ? images : images[0] }),
    },
  }))
}

function base64Of(answer, format) {
  return (answer.data ?? [])
    .filter(item => item.b64_json)
    .map(item => ({ base64: item.b64_json, mimeType: format && `image/${format}` }))
}

function toImage({ base64, mimeType }, index) {
  const buffer = Buffer.from(base64.replace(/^data:[^,]*,/, ''), 'base64')
  const type = sniff(buffer) ?? mimeType ?? 'image/png'
  return { buffer, mimeType: type, fileName: `flatkey-${index + 1}.${extension(type)}` }
}

// Models don't always deliver the format they name.
function sniff(buffer) {
  if (buffer.subarray(1, 4).toString('latin1') === 'PNG') return 'image/png'
  if (buffer.subarray(0, 3).toString('hex') === 'ffd8ff') return 'image/jpeg'
  if (buffer.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp'
  return undefined
}

const extension = mimeType => mimeType === 'image/jpeg' ? 'jpg' : mimeType.split('/')[1]
