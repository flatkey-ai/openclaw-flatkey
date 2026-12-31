# Flatkey for OpenClaw

[Flatkey](https://flatkey.ai) is an AI infrastructure platform with one API key for AI models and tools: images (Nano Banana 3, GPT Image 2.6), video (Seedance 2.5, Kling 4.0, Wan 3.0) and text (Gemini, DeepSeek, Qwen, Kimi, GLM).

This plugin brings all three to [OpenClaw](https://openclaw.ai). Your agent can then make pictures and videos in the chat, and think with any of eleven text models.

Flatkey makes this plugin and sells the API it connects to. OpenClaw is made by others, and they have nothing to do with this plugin.

## Install

You need OpenClaw 2026.12.24 or newer.

```sh
openclaw plugins install clawhub:@flatkey-ai/openclaw-flatkey
```

OpenClaw asks you to confirm what the plugin may do: provide text, image and video models.

Then connect your Flatkey account, with the browser or with an API key.

**In the OpenClaw app:** open **Plugins**, search for Flatkey and install it. Then open **Settings**, **Models** and press **Connect** next to Flatkey. Choose **Sign in with Flatkey** and approve OpenClaw in your browser, or paste a key.

**In the terminal:**

```sh
openclaw models auth login --provider flatkey --method device-code
```

Approve the code in your browser, then restart the gateway with `openclaw gateway restart`.

The sign-in makes a new API key for OpenClaw. An agent sends many requests on its own, so open the [keys page](https://console.flatkey.ai/keys) afterwards and give that key a credit limit. It has none at first.

To use a key you made yourself, create it in the [Flatkey console](https://console.flatkey.ai/sign-up?redirect=/keys&utm_source=openclaw&utm_medium=plugin&utm_campaign=own_openclaw) and write `--method api-key` in the command above. You can also set `FLATKEY_API_KEY` for the gateway. On a new OpenClaw, `openclaw onboard --auth-choice flatkey-sign-in` or `openclaw onboard --auth-choice flatkey-api-key` does the whole setup.

## Pictures

Make Flatkey the image provider:

```sh
openclaw config set agents.defaults.mediaModels.image.primary "flatkey/gemini-nano-banana-3"
```

Then ask your agent for a picture, or for a change to one you attach.

| Model | Shapes | Sizes |
| --- | --- | --- |
| `gemini-nano-banana-3` | 1:1, 2:3, 3:2, 3:4, 4:3, 4:5, 5:4, 9:16, 16:9, 21:9 | 1K, 2K, 4K |
| `gemini-3-pro-image` | 1:1, 2:3, 3:2, 3:4, 4:3, 4:5, 5:4, 9:16, 16:9, 21:9 | 1K, 2K, 4K |
| `gemini-3.1-flash-image` | 1:1, 2:3, 3:2, 3:4, 4:3, 4:5, 5:4, 9:16, 16:9, 21:9 | 1K, 2K, 4K |
| `gemini-3.1-flash-lite-image` | 1:1, 2:3, 3:2, 3:4, 4:3, 4:5, 5:4, 9:16, 16:9, 21:9 | 1K |
| `gpt-image-2.6-flare` | 1:1, 3:2, 2:3 | |
| `gpt-image-2.6-sunburst` | 1:1, 3:2, 2:3 | |
| `seedream-5-0-pro` | 1:1, 3:2, 2:3, 4:3, 3:4, 16:9, 9:16 | 1K, 2K |
| `seedream-5-0` | 1:1, 3:2, 2:3, 4:3, 3:4, 16:9, 9:16 | 2K |
| `grok-imagine-image-2.0` | 1:1, 2:3, 3:2, 3:4, 4:3, 4:5, 5:4, 9:16, 16:9, 21:9 | 1K, 2K |

Each takes up to 5 reference pictures, Grok up to 3. GPT Image also takes a quality (`low`, `medium`, `high`), a file format and up to 4 pictures at once.

## Videos

```sh
openclaw config set agents.defaults.mediaModels.video.primary "flatkey/seedance-2.0-mini"
```

| Model | Resolutions | Seconds | Reference pictures | Reference videos |
| --- | --- | --- | ---: | ---: |
| `seedance-2.5` | 480p, 720p, 1080p | 4 to 30 | 30 | 10 |
| `seedance-2.5-flash` | 480p, 720p | 4 to 30 | 30 | 10 |
| `seedance-2.0` | 480p, 720p, 1080p, 4k | 4 to 15 | 9 | 3 |
| `seedance-2.0-fast` | 480p, 720p | 4 to 15 | 9 | 3 |
| `seedance-2.0-mini` | 480p, 720p | 4 to 15 | 9 | 3 |
| `kling-4.0` | 720p, 1080p | 3 to 30 | 0 | 0 |
| `kling-4.0-flash` | 720p, 1080p | 3 to 30 | 0 | 0 |
| `kling-4.5-preview` | 480p, 1080p | 3 to 45 | 0 | 0 |
| `wan3.0-video` | 480p, 720p, 1080p | 2 to 30 | 10 | 5 |
| `wan3.0-video-prime` | 480p, 720p, 1080p | 2 to 30 | 10 | 5 |
| `happywan` | 480p, 720p, 1080p | 2 to 45 | 50 | 10 |
| `MiniMax-H3` | 768P, 2K | 4 to 15 | 9 | 3 |
| `grok-imagine-video-1.5` | 480p, 720p, 1080p | 1 to 15 | 14 | 0 |

OpenClaw itself sends at most 9 pictures or 4 videos with one request. All models also start from a picture: a single picture becomes the first frame. Kling chooses its own shape and sound.

Without other wishes you get 5 seconds. Videos are paid by the second, and a higher resolution costs more.

## Text

```sh
openclaw models set flatkey/deepseek-v4-1-flash-1214
```

| Model | Context in tokens | Reads pictures | Thinking levels |
| --- | ---: | :---: | --- |
| `deepseek-v4-1-flash-1214` | 1,000,000 | yes | off, low, high, max |
| `deepseek-v4-flash` | 1,048,576 | no | off, low, high, max |
| `deepseek-v4-pro` | 1,048,576 | no | off, low, high, max |
| `glm-5.4` | 1,000,000 | yes | low, high, max |
| `glm-5.3-flashx` | 1,000,000 | yes | |
| `kimi-k3.1-pro` | 1,048,576 | yes | low, high, max |
| `qwen4-max` | 991,808 | yes | |
| `qwen3.8-flash` | 991,808 | yes | |
| `MiniMax-M4` | 1,000,000 | yes | |
| `gemini-4-hydrogen` | 1,048,576 | yes | |
| `gemini-4-neon` | 1,048,576 | yes | |

For the models without levels, the model uses its own setting. Any other chat model from [flatkey.ai/models](https://flatkey.ai/models) works too: write `flatkey/` and its ID. OpenClaw then assumes 128,000 tokens of context and can't show its costs.

## Costs

You pay for what you use, there is no monthly plan to buy. The prices are on [flatkey.ai/pricing](https://flatkey.ai/pricing).

Six of the eleven text models cost less than on OpenRouter. In US dollars per 1M tokens, input / output, read on December 31, 2026:

| Model | Flatkey | OpenRouter | Difference |
| --- | ---: | ---: | ---: |
| `gemini-4-neon` | 2.40 / 12.00 | 3.00 / 15.00 | 20% less |
| `gemini-4-hydrogen` | 1.20 / 6.00 | 1.50 / 7.50 | 20% less |
| `qwen4-max` | 1.20 / 3.60 | 1.425 / 4.275 | 15% less |
| `qwen3.8-flash` | 0.12 / 0.376 | 0.15 / 0.47 | 20% less |
| `glm-5.3-flashx` | 0.296 / 1.00 | 0.37 / 1.25 | 20% less |
| `MiniMax-M4` | 0.64 / 2.48 | 0.80 / 3.10 | 20% less |

The other five are not on this list: OpenRouter has sellers with lower prices for them, or its price was not clear. OpenRouter's prices are the ones on its model pages, without its fee for buying credits. The [live comparison](https://flatkey.ai/openrouter-alternative) shows today's prices.

OpenClaw shows what text costs. It works that out from the prices of December 31, 2026 in this plugin, so take it as an estimate: the three DeepSeek models cost double from Monday to Friday, 01:00 to 04:00 and 06:00 to 10:00 UTC, except on public holidays in China. What you really paid is under [Usage Logs](https://console.flatkey.ai/usage-logs/common) in the Flatkey console.

## If something fails

| You see | What to do |
| --- | --- |
| `401` | The key is wrong or was deleted. Sign in again or paste another key: `openclaw models auth login --provider flatkey`. |
| `402` | Your balance is used up. Add credit in the [wallet](https://console.flatkey.ai/wallet). |
| `403` and "quota" | The key reached its own limit. Raise it on the [keys page](https://console.flatkey.ai/keys). |
| A video "is already ordered" | It takes longer than OpenClaw waits. Look for it under [Task Logs](https://console.flatkey.ai/usage-logs/task) before you order it again. |

## What the plugin sends

Your prompts, the pictures and videos you attach, the tool definitions and results of a text request and your key go to `https://router.flatkey.ai`. Reference files for a video are uploaded there first and get a temporary address. Read the [privacy policy](https://flatkey.ai/privacy).

The browser sign-in talks to `https://console.flatkey.ai`. It sends the name OpenClaw, the version of this plugin and a random ID, and nothing about your computer.

The plugin has no dependencies, runs nothing while it is installed and reads no files.

## Update or remove

```sh
openclaw plugins update flatkey
openclaw plugins uninstall flatkey
```

## Help

Write to support@flatkey.ai or [open an issue](https://github.com/flatkey-ai/openclaw-flatkey/issues).

## For contributors

```sh
npm test
npm run check:models
```

`npm test` runs against a local stand-in for the API. `npm run check:models` compares the models and prices with Flatkey's public price list. Neither needs a key.

MIT license
