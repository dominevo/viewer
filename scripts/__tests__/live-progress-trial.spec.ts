import { spawnSync } from 'node:child_process'
import { constants, createDecipheriv, createPrivateKey, generateKeyPairSync, privateDecrypt } from 'node:crypto'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it, vi } from 'vitest'
// @ts-expect-error untyped ops helper
import { MAX_PAYLOAD_BYTES, activityIdOf, buildPush, documentOf, failureText, payloadBytes, readOptions, run } from '../../modules/push-kit/scripts/live-progress-trial.mjs'

const pair = generateKeyPairSync('rsa', { modulusLength: 2048 })
const jwk = JSON.stringify(pair.publicKey.export({ format: 'jwk' }))
const CREDENTIAL = 'rdc_a-secret-of-the-test'
const config = { relayBaseUrl: 'https://relay.example', credential: CREDENTIAL, publicKeyJwk: jwk, keyFingerprint: 'f'.repeat(43) }
const SCRIPT = path.join(__dirname, '../../modules/push-kit/scripts/live-progress-trial.mjs')
const NOW = 1_798_000_000_000

function open(sealed: string): unknown {
  const wire = JSON.parse(Buffer.from(sealed, 'base64').toString('utf8'))
  const part = (name: string) => Buffer.from(wire[name], 'base64')
  const key = privateDecrypt(
    { key: createPrivateKey(pair.privateKey.export({ type: 'pkcs8', format: 'pem' })), padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' },
    part('k'),
  )
  const decipher = createDecipheriv('aes-256-gcm', key, part('i'))
  decipher.setAuthTag(part('t'))
  return JSON.parse(Buffer.concat([decipher.update(part('p')), decipher.final()]).toString('utf8'))
}

function privateFile(mode = 0o600, content: object = config): string {
  const file = path.join(mkdtempSync(path.join(tmpdir(), 'live-trial-')), 'private.json')
  writeFileSync(file, JSON.stringify(content), { mode })
  return file
}

const options = (args: string[]) => readOptions(['x.json', 'start', ...args]).options

describe('live progress test sender', () => {
  it('seals content and attributes for the phone, and nothing readable is left outside', () => {
    const o = options(['--title', 'Secret name'])
    const push = buildPush('start', config, o, NOW)
    const { aps } = push.payload
    expect(open(aps['content-state'].e)).toEqual(documentOf('start', o, NOW))
    expect(open(aps.attributes.e)).toEqual({ v: 1, group: 'devices' })
    expect(JSON.stringify(push)).not.toContain('Secret name')
    expect(push).toMatchObject({ pushType: 'liveactivity', priority: 10 })
    expect(aps).toMatchObject({ event: 'start', 'attributes-type': 'DominevoLiveAttributes', 'input-push-token': 1 })
  })

  it('stays under the 4 KB of ActivityKit with three long rows, a poster and a design key', () => {
    const title = 'Dishwasher of the upstairs kitchen, by the window'
    const image = `artifact:art_${'x'.repeat(28)}`
    const design = `design:${'d'.repeat(43)}`
    const o = options(['--kind', 'list', '--title', title, '--poster', image, '--design', design])
    const push = buildPush('start', config, o, NOW)
    expect(open(push.payload.aps['content-state'].e)).toMatchObject({
      design: { v: 1, key: design },
      items: [{ title, image }, { title }, { title }],
    })
    expect(payloadBytes(push)).toBeLessThanOrEqual(MAX_PAYLOAD_BYTES - 300)
  })

  it('an end is a finished row that stays for a while, at the activity the start named', () => {
    const push = buildPush('end', config, options(['--keep', '30']), NOW, 'a'.repeat(43))
    expect(push.activityId).toBe('a'.repeat(43))
    expect(push.payload.aps['dismissal-date']).toBe(NOW / 1000 + 1800)
    expect(open(push.payload.aps['content-state'].e)).toMatchObject({ items: [{ state: 'done' }] })
  })

  it('names an activity as the relay and the phone do', () => {
    expect(activityIdOf('YXR0cmlidXRlcw==')).toBe('D35pKmrZJSEJZkAQwEIsHIoik8CkiydTMRuBHyFzE1Y')
  })

  it('keeps the activity id for the next event and never answers a credential', async () => {
    const file = privateFile()
    const fetch = vi.fn(async (_url: string, init: { body: string }) => {
      const body = JSON.parse(init.body)
      return new Response(JSON.stringify({ status: 'sent', activityId: body.activityId ?? 'b'.repeat(43) }), { status: 201 })
    })
    const started = await run([file, 'start'], { fetch, now: NOW })
    expect(started).toMatchObject({ sent: true, status: 'sent', activity: 'bbbbbbbb' })
    await run([file, 'update'], { fetch, now: NOW })
    expect(JSON.parse(fetch.mock.calls[1]?.[1].body ?? '{}')).toMatchObject({ activityId: 'b'.repeat(43), priority: 5 })
    expect(JSON.stringify(started)).not.toContain(CREDENTIAL)
    expect(readFileSync(`${file}.state.json`, 'utf8')).not.toContain(CREDENTIAL)
  })

  it('refuses a private file others can read, and an update before any start', async () => {
    await expect(run([privateFile(0o644), 'start'])).rejects.toThrow(/chmod 600/)
    await expect(run([privateFile(), 'update'])).rejects.toThrow(/run start first/)
  })

  /** The command as the operator runs it: what reaches the terminal, and nothing sent (every case stops before a request). */
  const terminal = (text: string, ...args: string[]) => {
    const file = privateFile()
    writeFileSync(file, text)
    const { stdout, stderr, status } = spawnSync(process.execPath, [SCRIPT, file, 'start', ...args], { encoding: 'utf8' })
    return { status, text: `${stdout}${stderr}` }
  }

  it('never prints a credential with a newline in it', () => {
    const answer = terminal(JSON.stringify({ ...config, relayBaseUrl: 'https://127.0.0.1:1', credential: `${CREDENTIAL}\nmore` }))
    expect(answer.text).not.toContain('secret-of')
    expect(answer).toEqual({ status: 1, text: 'the credential in the private file has not the form rdc_... (one line, no spaces)\n' })
  })

  it('never prints the start of a credential without quotes', () => {
    const answer = terminal(`{"credential": ${CREDENTIAL}, "relayBaseUrl": "https://127.0.0.1:1"}`)
    expect(answer.text).not.toContain('rdc_')
    expect(answer).toEqual({ status: 1, text: 'the private file is not valid JSON\n' })
  })

  it('says a fixed text for an error it does not know, a refused option or a broken key', () => {
    expect(failureText(new Error(`header ${CREDENTIAL}`))).toBe('the command failed for an unexpected reason')
    expect(terminal(JSON.stringify(config), `--${CREDENTIAL}`).text).not.toContain(CREDENTIAL)
    expect(terminal(JSON.stringify({ ...config, publicKeyJwk: '{"kty":"RSA"}' })).text).toBe('the publicKeyJwk in the private file is not a public key\n')
  })

  it('says the relay did not answer without repeating what was asked', async () => {
    const fetch = vi.fn().mockRejectedValue(new Error(`Bearer ${CREDENTIAL}`))
    await expect(run([privateFile(), 'start'], { fetch, now: NOW })).rejects.toThrow(/^the relay could not be reached$/)
  })
})
