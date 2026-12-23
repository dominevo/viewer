#!/usr/bin/env node
/**
 * wait-testflight-build — after the upload, wait until App Store Connect has PROCESSED the build and fail when it was
 * refused. `altool` answers "UPLOAD SUCCEEDED" before that: 0.1.205 and 0.1.206 were green here and never reached a
 * tester (ITMS-90683, planning#1497). A refused build may never be listed at all, so the time limit is a failure too.
 *
 * Reads the API key from the environment (ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_P8_BASE64) and never prints it.
 */
import { createPrivateKey, sign } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const API = 'https://api.appstoreconnect.apple.com/v1/builds'
const POLL_MS = 60_000
const LIMIT_MS = 60 * 60_000
const TOKEN_SECONDS = 10 * 60

const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url')

/** The ES256 token App Store Connect asks for. */
export function apiToken({ keyId, issuerId, privateKeyPem, nowSeconds }) {
  const head = encode({ alg: 'ES256', kid: keyId, typ: 'JWT' })
  const body = encode({ iss: issuerId, iat: nowSeconds, exp: nowSeconds + TOKEN_SECONDS, aud: 'appstoreconnect-v1' })
  const signature = sign('sha256', Buffer.from(`${head}.${body}`), { key: createPrivateKey(privateKeyPem), dsaEncoding: 'ieee-p1363' })
  return `${head}.${body}.${signature.toString('base64url')}`
}

export function buildsUrl({ appId, version, buildNumber }) {
  const query = new URLSearchParams({
    'filter[app]': appId,
    'filter[version]': buildNumber,
    'filter[preReleaseVersion.version]': version,
    'fields[builds]': 'version,processingState',
  })
  return `${API}?${query.toString()}`
}

/** 'accepted' | 'refused' | 'waiting' from the API's answer. A build that is not listed yet is still waiting. */
export function verdictOf(answer) {
  const states = (answer?.data ?? []).map((build) => build?.attributes?.processingState)
  if (states.includes('VALID')) return 'accepted'
  if (states.some((state) => state === 'INVALID' || state === 'FAILED')) return 'refused'
  return 'waiting'
}

function required(name) {
  const value = process.env[name]
  if (!value) throw new Error(`${name} is not set`)
  return value
}

async function main() {
  const { version, buildNumber } = JSON.parse(readFileSync('public/native-release.json', 'utf8'))
  const appId = JSON.parse(readFileSync('eas.json', 'utf8')).submit.production.ios.ascAppId
  if (!version || !buildNumber || !appId) throw new Error('version, buildNumber or ascAppId is missing')
  const key = {
    keyId: required('ASC_KEY_ID'),
    issuerId: required('ASC_ISSUER_ID'),
    privateKeyPem: Buffer.from(required('ASC_KEY_P8_BASE64'), 'base64').toString('utf8'),
  }
  const name = `${version} (${buildNumber})`
  const url = buildsUrl({ appId, version, buildNumber: String(buildNumber) })
  const deadline = Date.now() + LIMIT_MS
  while (Date.now() < deadline) {
    try {
      const token = apiToken({ ...key, nowSeconds: Math.floor(Date.now() / 1000) })
      const response = await fetch(url, { headers: { Authorization: `Bearer ${token}` } })
      if (response.ok) {
        const verdict = verdictOf(await response.json())
        console.log(`${name}: ${verdict}`)
        if (verdict === 'accepted') return
        if (verdict === 'refused') throw new RefusedError(name)
      } else {
        console.log(`${name}: App Store Connect answered ${response.status}`)
      }
    } catch (error) {
      if (error instanceof RefusedError) throw error
      console.log(`${name}: read failed, trying again (${error instanceof Error ? error.name : 'unknown'})`)
    }
    await new Promise((resolve) => setTimeout(resolve, POLL_MS))
  }
  throw new Error(`${name} was not accepted within ${LIMIT_MS / 60_000} minutes. Read the reason in App Store Connect, TestFlight, Build uploads.`)
}

class RefusedError extends Error {
  constructor(name) {
    super(`Apple refused ${name}. Read the reason in App Store Connect, TestFlight, Build uploads.`)
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.log(`::error::${error instanceof Error ? error.message : 'unknown error'}`)
    process.exit(1)
  })
}
