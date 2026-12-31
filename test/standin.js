// A local stand-in for the Flatkey API that records what it was asked.
import { createServer } from 'node:http'

export const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
export const MP4 = Buffer.concat([Buffer.from('000000206674797069736f6d0000020069736f6d69736f32617663316d703431', 'hex'), Buffer.alloc(2048)])

export async function startStandin({ key = 'test-key', port = 0, answers = {} } = {}) {
  const requests = []
  const server = createServer(async (request, response) => {
    const chunks = []
    for await (const chunk of request) chunks.push(chunk)
    const raw = Buffer.concat(chunks)
    const isJson = request.headers['content-type']?.startsWith('application/json')
    const entry = { method: request.method, path: request.url, headers: request.headers, body: isJson ? JSON.parse(raw) : raw.toString('latin1') }
    requests.push(entry)
    const json = (status, body) => response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body))
    const base = `http://${request.headers.host}`

    if (request.url === '/files/video.mp4') return response.writeHead(200, { 'content-type': 'video/mp4', 'content-length': MP4.length }).end(MP4)
    if (request.headers.authorization !== `Bearer ${key}`) return json(401, { error: { message: 'Invalid token' } })
    const planned = answers[`${request.method} ${request.url}`]
    if (planned) return json(...(typeof planned === 'function' ? planned(entry) : planned))
    if (request.url.endsWith(':generateContent')) {
      return json(200, { candidates: [{ content: { parts: [{ text: 'Here it is' }, { inlineData: { mimeType: 'image/png', data: PNG.toString('base64') } }] } }] })
    }
    if (request.url.startsWith('/v1/images/')) return json(200, { data: [{ b64_json: PNG.toString('base64') }] })
    if (request.url.startsWith('/v1/temp-media/')) return json(200, { success: true, data: { signed_url: `${base}/files/upload-${requests.length}` } })
    if (request.url === '/v1/videos') return json(200, { id: 'video_1', status: 'queued' })
    if (request.url === '/v1/videos/video_1') return json(200, { id: 'video_1', status: 'completed', metadata: { url: `${base}/files/video.mp4` } })
    if (request.url === '/v1/chat/completions') {
      response.writeHead(200, { 'content-type': 'text/event-stream' })
      const event = data => response.write(`data: ${JSON.stringify({ id: 'c1', object: 'chat.completion.chunk', model: entry.body.model, ...data })}\n\n`)
      event({ choices: [{ index: 0, delta: { role: 'assistant', content: 'Hello from the stand-in.' }, finish_reason: null }] })
      event({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] })
      event({ choices: [], usage: { prompt_tokens: 1000, completion_tokens: 6, total_tokens: 1006 } })
      return response.end('data: [DONE]\n\n')
    }
    return json(404, { error: { message: `The stand-in knows no ${request.url}` } })
  })
  await new Promise(resolve => server.listen(port, '127.0.0.1', resolve))
  return { url: `http://127.0.0.1:${server.address().port}`, requests, close: () => new Promise(resolve => server.close(resolve)) }
}
