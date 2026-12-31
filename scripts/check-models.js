// Compares the models and prices of the plugin with Flatkey's public price list. Needs no key.
import { IMAGE_MODELS } from '../lib/images.js'
import { VIDEO_MODELS } from '../lib/videos.js'
import manifest from '../openclaw.plugin.json' with { type: 'json' }

const PRICES = 'https://flatkey.ai/api/models/price-index'

const response = await fetch(PRICES, { signal: AbortSignal.timeout(30_000) })
if (!response.ok) throw new Error(`${PRICES} answered ${response.status}`)
const { data } = await response.json()
const listed = new Map(data.items.map(item => [item.model, item]))

for (const model of manifest.modelCatalog.providers.flatkey.models) report(model.id, problemsWith(model, listed.get(model.id)))
for (const id of [...IMAGE_MODELS, ...VIDEO_MODELS]) report(id, listed.has(id) ? [] : ['not in the price list'])

function report(id, problems) {
  console.log(`${problems.length ? 'WRONG' : 'ok   '} ${[id, ...problems].join('\n      ')}`)
  if (problems.length) process.exitCode = 1
}

function problemsWith({ contextWindow, cost }, item) {
  if (!item) return ['not in the price list']
  const pairs = [
    ['tokens of context', contextWindow, item.context_tokens ?? contextWindow],
    ['input', cost.input, item.per_million_tokens.input],
    ['output', cost.output, item.per_million_tokens.output ?? 0],
    ['cached input', cost.cacheRead, item.per_million_tokens.cache_read ?? 0],
    ['cache writing', cost.cacheWrite, item.per_million_tokens.cache_write ?? 0],
  ]
  return pairs
    .filter(([, ours, theirs]) => ours !== theirs)
    .map(([what, ours, theirs]) => `${what}: ${ours} in the plugin, ${theirs} in the price list`)
}
