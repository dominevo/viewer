#!/usr/bin/env node
/**
 * Build the hub-served update from an `expo export` (planning#821).
 *
 * For each platform it writes one tarball holding an Expo Updates v1 manifest,
 * its detached signature and the exported files, content-addressed:
 *
 *   ota-<version>-<platform>.tar.gz
 *     manifest.json     the signed bytes, exactly (the hub serves them verbatim)
 *     manifest.sig      base64 RSA-SHA256 signature of manifest.json
 *     assets/<key>      every file the manifest names; <key> = md5 hex of the bytes
 *
 * Asset URLs in the manifest are RELATIVE (`assets/<key>`): expo-updates resolves
 * them against the manifest URL, so one pre-signed manifest is valid on any hub.
 * The hub never holds the private key; it answers with
 *   expo-signature: sig="<manifest.sig>", keyid="main", alg="rsa-v1_5-sha256".
 *
 * Usage:
 *   node scripts/build-hub-update.mjs --dist <export dir> --out <dir> \
 *     --private-key-path <pem> --created-at <ISO time> --version <x.y.z>
 * The key is read from the path, never printed, never echoed in an error.
 */
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

export const SIGNING_KEY_ID = 'main'
export const SIGNING_ALG = 'rsa-v1_5-sha256'
export const PLATFORMS = ['ios', 'android']

const CONTENT_TYPES = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  ttf: 'font/ttf',
  otf: 'font/otf',
  json: 'application/json',
  webp: 'image/webp',
  gif: 'image/gif',
  mp3: 'audio/mpeg',
  mp4: 'video/mp4',
  svg: 'image/svg+xml',
}

/** A stable UUID-shaped id from a seed: the same export always yields the same update id. */
export function uuidFromSeed(seed) {
  const h = crypto.createHash('sha256').update(seed).digest('hex')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`
}

/** One manifest asset entry for file bytes. `url` is relative on purpose. */
export function describeAsset(data, ext, isLaunch) {
  const key = crypto.createHash('md5').update(data).digest('hex')
  return {
    hash: crypto.createHash('sha256').update(data).digest('base64url'),
    key,
    contentType: isLaunch ? 'application/javascript' : (CONTENT_TYPES[ext] ?? 'application/octet-stream'),
    fileExtension: isLaunch ? '.bundle' : `.${ext}`,
    url: `assets/${key}`,
  }
}

/**
 * The manifest of one platform. `readFile(rel)` returns the bytes of an export
 * file. Returns the manifest object and the key -> export path map of the files
 * it names.
 */
export function buildManifest({ platform, platformMetadata, runtimeVersion, createdAt, expoClient, readFile }) {
  const files = new Map()
  const asset = (rel, ext, isLaunch) => {
    const data = readFile(rel)
    const entry = describeAsset(data, ext, isLaunch)
    files.set(entry.key, rel)
    return entry
  }
  const launchAsset = asset(platformMetadata.bundle, 'bundle', true)
  const assets = platformMetadata.assets.map((a) => asset(a.path, a.ext, false))
  const manifest = {
    id: uuidFromSeed(`${launchAsset.hash}|${platform}|${runtimeVersion}|${createdAt}`),
    createdAt,
    runtimeVersion,
    launchAsset,
    assets,
    metadata: {},
    extra: { expoClient },
  }
  return { manifest, files }
}

/** Detached RSA-SHA256 signature, base64, over the exact manifest bytes. */
export function signManifest(manifestBytes, privateKeyPem) {
  return crypto.createSign('RSA-SHA256').update(manifestBytes).sign(privateKeyPem, 'base64')
}

/** Verify a signature against a certificate or public key PEM (used by the spec and the release check). */
export function verifyManifest(manifestBytes, signature, certificatePem) {
  return crypto.createVerify('RSA-SHA256').update(manifestBytes).verify(certificatePem, signature, 'base64')
}

function parseArgs(argv) {
  const out = {}
  for (let i = 0; i < argv.length; i += 2) {
    if (!argv[i].startsWith('--')) throw new Error(`unexpected argument ${argv[i]}`)
    out[argv[i].slice(2)] = argv[i + 1]
  }
  return out
}

function main() {
  const args = parseArgs(process.argv.slice(2))
  for (const required of ['dist', 'out', 'private-key-path', 'created-at', 'version']) {
    if (!args[required]) throw new Error(`--${required} is required`)
  }
  if (Number.isNaN(Date.parse(args['created-at']))) throw new Error('--created-at must be an ISO time')
  const dist = path.resolve(args.dist)
  const out = path.resolve(args.out)
  const privateKey = fs.readFileSync(args['private-key-path'], 'utf8')
  const metadata = JSON.parse(fs.readFileSync(path.join(dist, 'metadata.json'), 'utf8'))
  const expoClient = JSON.parse(fs.readFileSync(path.join(dist, 'expoConfig.json'), 'utf8'))
  const runtimeVersion = args.runtime ?? expoClient.runtimeVersion
  if (typeof runtimeVersion !== 'string' || runtimeVersion === '') throw new Error('no runtime version (--runtime or expoConfig.json)')
  const createdAt = new Date(args['created-at']).toISOString()

  fs.mkdirSync(out, { recursive: true })
  for (const platform of PLATFORMS) {
    const platformMetadata = metadata.fileMetadata?.[platform]
    if (!platformMetadata) throw new Error(`the export has no ${platform} bundle`)
    const { manifest, files } = buildManifest({
      platform,
      platformMetadata,
      runtimeVersion,
      createdAt,
      expoClient,
      readFile: (rel) => fs.readFileSync(path.join(dist, rel)),
    })
    const stage = path.join(out, `stage-${platform}`)
    fs.rmSync(stage, { recursive: true, force: true })
    fs.mkdirSync(path.join(stage, 'assets'), { recursive: true })
    const manifestBytes = Buffer.from(JSON.stringify(manifest))
    fs.writeFileSync(path.join(stage, 'manifest.json'), manifestBytes)
    fs.writeFileSync(path.join(stage, 'manifest.sig'), signManifest(manifestBytes, privateKey))
    for (const [key, rel] of files) fs.copyFileSync(path.join(dist, rel), path.join(stage, 'assets', key))
    const tarball = path.join(out, `ota-${args.version}-${platform}.tar.gz`)
    execFileSync('tar', ['-czf', tarball, '-C', stage, '.'])
    fs.rmSync(stage, { recursive: true, force: true })
    console.log(`${platform}: ${path.basename(tarball)} update ${manifest.id} runtime ${runtimeVersion} assets ${files.size}`)
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main()
  } catch (e) {
    console.error(`build-hub-update: ${e instanceof Error ? e.message : 'failed'}`)
    process.exit(1)
  }
}
