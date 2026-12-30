/**
 * The other end of the socket tests, for Swift and for Kotlin: a WebSocket server over TLS on this machine alone. The
 * ticket says what it does. It also has a plain port that nobody may ever ask for a call.
 */
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { createServer as createSecureServer } from 'node:https'
import { tmpdir } from 'node:os'
import path from 'node:path'
import WebSocket from 'ws'
import { makeCertificate } from './certificate.mjs'

export const LIVE_ROUTE = '/addon/stream-broker/live-ws'
const PROTOCOL = 'dominevo.media.v1'

export async function startTestServer() {
  const dir = mkdtempSync(path.join(tmpdir(), 'live-call-server-'))
  const { key, cert, authority } = makeCertificate(dir, ['127.0.0.1', 'localhost'])
  let plainAsked = 0
  const plain = createServer((_, response) => {
    plainAsked += 1
    response.writeHead(404).end()
  })
  plain.on('upgrade', (_, socket) => {
    plainAsked += 1
    socket.destroy()
  })
  plain.listen(0, '127.0.0.1')
  await once(plain, 'listening')

  /** `/plain-asked`: how often the plain port was asked. */
  const server = createSecureServer({ key, cert }, (_, response) => response.end(String(plainAsked)))
  const behaviours = {
    // This version hands text over as a string.
    echo: (socket) => socket.on('message', (data) => socket.send(typeof data === 'string' ? `heard ${data}` : data)),
    // Whether the phone offered to have messages compressed.
    compression: (socket, request) => socket.send(String(request.headers['sec-websocket-extensions']?.includes('deflate') ?? false)),
    'deflates-unasked': () => undefined,
    closes: (socket) => socket.close(4001, 'a word nobody reads'),
    drops: (socket) => socket.terminate(),
    large: (socket) => socket.send(Buffer.alloc(200 * 1024)),
    // What it closes with, told on the next connection.
    'close-code': (socket) => socket.on('close', (code) => { closedWith = code }),
    'closed-with': (socket) => socket.send(String(closedWith)),
  }
  let closedWith = 0
  const sockets = new WebSocket.Server({ noServer: true, handleProtocols: (offered) => [...offered].includes(PROTOCOL) && PROTOCOL })
  const wrong = new WebSocket.Server({ noServer: true, handleProtocols: () => false })
  // A hub that answers with a compression nobody offered.
  sockets.on('headers', (headers, request) => {
    if (request.url.includes('ticket=deflates-unasked')) headers.push('Sec-WebSocket-Extensions: permessage-deflate')
  })
  server.on('upgrade', (request, socket, head) => {
    const url = new URL(request.url, 'https://127.0.0.1')
    const ticket = url.searchParams.get('ticket') ?? ''
    const answer = (line, ...headers) => socket.end([`HTTP/1.1 ${line}`, ...headers, 'Content-Length: 0', 'Connection: close', '', ''].join('\r\n'))
    if (url.pathname !== LIVE_ROUTE) return answer('404 Not Found')
    const { port } = plain.address()
    if (ticket === 'redirect-http') return answer('302 Found', `Location: http://127.0.0.1:${port}${request.url}`)
    if (ticket === 'redirect-ws') return answer('307 Temporary Redirect', `Location: ws://127.0.0.1:${port}${request.url}`)
    if (ticket === 'silent') return undefined
    const [name] = ticket.split(' ')
    if (name === 'no-protocol') return wrong.handleUpgrade(request, socket, head, () => undefined)
    const behaviour = behaviours[name]
    if (behaviour === undefined) return answer('403 Forbidden')
    return sockets.handleUpgrade(request, socket, head, behaviour)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return {
    address: `https://127.0.0.1:${server.address().port}`,
    authority,
    stop() {
      for (const one of [server, plain]) {
        one.closeAllConnections()
        one.close()
      }
      rmSync(dir, { recursive: true, force: true })
    },
  }
}
