import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { IMAGE_MODELS } from '../lib/images.js'
import { VIDEO_MODELS, createVideoProvider } from '../lib/videos.js'

const file = name => new URL(`../${name}`, import.meta.url)
const read = name => readFileSync(file(name), 'utf8')
const pkg = JSON.parse(read('package.json'))
const manifest = JSON.parse(read('openclaw.plugin.json'))
const readme = read('README.md')
const { models } = manifest.modelCatalog.providers.flatkey
const levels = ({ thinkingLevelMap: map }) => map ? ['off', 'low', 'high', 'max'].filter(level => map[level] !== null) : []
const row = cells => `| ${cells.join(' | ')} |`.replace('|  |', '| |')

test('the versions agree', () => {
  assert.equal(manifest.version, pkg.version)
  assert.ok(read('CHANGELOG.md').includes(`## ${pkg.version} - `))
})

test('the package holds what it names and runs no install scripts', () => {
  for (const name of [...pkg.files, ...pkg.openclaw.extensions]) assert.ok(existsSync(file(name)), name)
  assert.equal(pkg.dependencies, undefined)
  for (const name of ['preinstall', 'install', 'postinstall', 'prepare']) assert.equal(pkg.scripts[name], undefined)
})

test('models that always think offer no "off", the others in the list do', () => {
  const always = models.filter(model => model.reasoning && model.compat.thinkingRequired).map(model => model.id)
  assert.deepEqual(always, ['glm-5.4', 'kimi-k3.1-pro'])
  for (const model of models.filter(model => model.reasoning)) assert.equal(levels(model).includes('off'), !always.includes(model.id), model.id)
})

test('the README lists the text models of the manifest', () => {
  for (const model of models) {
    const line = row([`\`${model.id}\``, model.contextWindow.toLocaleString('en-US'), model.input.includes('image') ? 'yes' : 'no', levels(model).join(', ')])
    assert.ok(readme.includes(line), line)
  }
})

test('the README lists the image and video models with their limits', () => {
  for (const model of IMAGE_MODELS) assert.ok(readme.includes(`| \`${model}\` |`), model)
  const { catalogByModel } = createVideoProvider({})
  for (const model of VIDEO_MODELS) {
    const { generate, imageToVideo, videoToVideo } = catalogByModel[model].capabilities
    const seconds = generate.supportedDurationSeconds
    const references = imageToVideo.supportedImageRoles.includes('reference_image') ? imageToVideo.maxInputImages : 0
    const line = row([`\`${model}\``, generate.resolutions.join(', '), `${seconds[0]} to ${seconds.at(-1)}`, references, videoToVideo.maxInputVideos])
    assert.ok(readme.toUpperCase().includes(line.toUpperCase()), line)
  }
})
