import { definePluginEntry } from 'openclaw/plugin-sdk/plugin-entry'
import {
  ProviderAuthFailure,
  buildApiKeyCredential,
  createProviderApiKeyAuthMethod,
  isProviderApiKeyConfiguredAsync,
  resolveProviderAuthProfileApiKey,
} from 'openclaw/plugin-sdk/provider-auth'
import { fetchWithSsrFGuard } from 'openclaw/plugin-sdk/ssrf-runtime'
import { createClient } from './lib/client.js'
import { createImageProvider } from './lib/images.js'
import { signIn } from './lib/sign-in.js'
import { createVideoProvider } from './lib/videos.js'
import manifest from './openclaw.plugin.json' with { type: 'json' }

const PROVIDER = manifest.id
const ENV_VAR = manifest.setup.providers[0].envVars[0]
const KEYS_PAGE = 'https://console.flatkey.ai/sign-up?redirect=/keys&utm_source=openclaw&utm_medium=plugin&utm_campaign=own_openclaw'
const choices = Object.fromEntries(manifest.providerAuthChoices.map(choice => [choice.method, choice]))
const choice = choices['api-key']
const browser = choices['device-code']
// The manifest is the only list of chat models.
const catalog = manifest.modelCatalog.providers[PROVIDER]

const DEFAULT_MODEL = `${PROVIDER}/${catalog.models[0].id}`

// Any other chat model of the account works by its ID. Its price and its limits are unknown here.
const chatModel = id => catalog.models.find(model => model.id === id) ?? {
  id,
  name: id,
  input: ['text'],
  reasoning: false,
  contextWindow: 128_000,
  maxTokens: 16_000,
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  compat: catalog.models.find(model => !model.reasoning).compat,
}

const wizard = ({ choiceId, choiceLabel, choiceHint, groupId, groupLabel, groupHint, onboardingFeatured }) =>
  ({ choiceId, choiceLabel, choiceHint, groupId, groupLabel, groupHint, onboardingFeatured })

export default definePluginEntry({
  id: PROVIDER,
  name: manifest.name,
  description: manifest.description,
  register(api) {
    async function resolveApiKey({ cfg, agentDir }) {
      const ofAgent = agentDir && await resolveProviderAuthProfileApiKey({ provider: PROVIDER, cfg, agentDir })
      if (ofAgent) return ofAgent
      return (await api.runtime.modelAuth.resolveApiKeyForProvider({ provider: PROVIDER, cfg }))?.apiKey
    }

    const connect = request => createClient({ request, resolveApiKey, guardedFetch: fetchWithSsrFGuard })
    const isConfiguredAsync = context => isProviderApiKeyConfiguredAsync({ provider: PROVIDER, ...context })

    api.registerProvider({
      id: PROVIDER,
      label: manifest.name,
      docsPath: '/providers/models',
      envVars: [ENV_VAR],
      auth: [createProviderApiKeyAuthMethod({
        providerId: PROVIDER,
        methodId: choice.method,
        label: choice.choiceLabel,
        hint: choice.choiceHint,
        optionKey: choice.optionKey,
        flagName: choice.cliFlag,
        envVar: ENV_VAR,
        promptMessage: 'Enter your Flatkey API key',
        noteTitle: 'Flatkey',
        noteMessage: `Create a key at ${KEYS_PAGE}\nAn agent sends many requests on its own, so give it a separate key with its own credit limit.`,
        defaultModel: DEFAULT_MODEL,
        wizard: wizard(choice),
      }), {
        id: browser.method,
        label: browser.choiceLabel,
        hint: browser.choiceHint,
        kind: 'device_code',
        starterModel: DEFAULT_MODEL,
        wizard: wizard(browser),
        async run(ctx) {
          const key = await signIn(ctx, {
            version: manifest.version,
            guardedFetch: fetchWithSsrFGuard,
            failure: reason => new ProviderAuthFailure(reason),
          })
          return {
            profiles: [{ profileId: `${PROVIDER}:default`, credential: buildApiKeyCredential(PROVIDER, key) }],
            ...(!ctx.credentialOnly && { defaultModel: DEFAULT_MODEL }),
          }
        },
      }],
      catalog: {
        order: 'simple',
        run: async (context) => {
          const { apiKey } = context.resolveProviderApiKey(PROVIDER)
          return apiKey ? { provider: { ...catalog, apiKey } } : null
        },
      },
      staticCatalog: { order: 'simple', run: async () => ({ provider: catalog }) },
      resolveDynamicModel: ({ modelId, providerConfig }) => ({
        ...chatModel(modelId),
        provider: PROVIDER,
        api: catalog.api,
        baseUrl: providerConfig?.baseUrl ?? catalog.baseUrl,
      }),
    })

    api.registerImageGenerationProvider(createImageProvider({ id: PROVIDER, label: manifest.name, connect, isConfiguredAsync }))
    api.registerVideoGenerationProvider(createVideoProvider({ id: PROVIDER, label: manifest.name, connect, isConfiguredAsync }))
  },
})
