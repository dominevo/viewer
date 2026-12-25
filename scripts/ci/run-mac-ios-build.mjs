#!/usr/bin/env node
/**
 * run-mac-ios-build — start `ios-build.yml` (the build on our own Mac, planning#1286) for a release and wait for it.
 *
 * Writes `result` to GITHUB_OUTPUT:
 *   done     — the Mac built the app and, in a release, uploaded it to TestFlight;
 *   fallback — it certainly uploaded nothing (no Mac answered, or the build failed before the upload): build it hosted.
 * Anything else is an error: a second upload of the same build number is refused by Apple, so when the upload may have
 * started the hosted build must not run.
 *
 * Environment: GH_TOKEN (actions: write), GITHUB_REPOSITORY, GITHUB_RUN_ID, GITHUB_RUN_ATTEMPT, TAG, DRY_RUN.
 */
import { appendFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const WORKFLOW = 'ios-build.yml'
/** The name of the upload step in ios-build.yml. */
export const UPLOAD_STEP = 'Upload to TestFlight'
const MINUTE = 60_000

export const DEFAULT_LIMITS = {
  pollMs: 20_000,
  /** The dispatched run is listed within seconds. */
  appearMs: 3 * MINUTE,
  /** No Mac took the job in this time: it is off, or busy with another build. */
  queueMs: 15 * MINUTE,
  /** The build takes about 6 minutes. */
  buildMs: 60 * MINUTE,
  cancelMs: 10 * MINUTE,
}

/** 'done' | 'fallback' | 'unknown' for a run that has ended. */
export function verdictOf({ conclusion, jobs, dryRun }) {
  const steps = jobs.flatMap((job) => job.steps ?? [])
  // Stopped while it waited for a machine: no step was ever listed.
  if (steps.length === 0) return conclusion === 'cancelled' ? 'fallback' : 'unknown'
  if (dryRun) return conclusion === 'success' ? 'done' : 'fallback'
  const upload = steps.find((step) => step.name === UPLOAD_STEP)
  if (!upload) return 'unknown'
  if (upload.conclusion === 'success') return 'done'
  if (upload.conclusion === 'skipped') return conclusion === 'success' ? 'unknown' : 'fallback'
  // The machine went away before this step: GitHub leaves it as it was, never started.
  if (upload.conclusion == null && ['queued', 'pending'].includes(upload.status)) return 'fallback'
  return 'unknown'
}

export class UnclearUploadError extends Error {}

const waitingForMachine = (run) => run.status !== 'completed' && run.status !== 'in_progress'

/** `api(method, path, body)` resolves to `{ status, body }` and rejects when nothing answered. */
export async function runMacBuild({ api, request, tag, dryRun, sleep, now, log, limits = DEFAULT_LIMITS }) {
  const read = async (path) => {
    try {
      const answer = await api('GET', path)
      if (answer.status === 200) return answer.body
      log(`GitHub answered ${answer.status}, trying again`)
    } catch {
      log('GitHub did not answer, trying again')
    }
    return null
  }
  const until = async (limitMs, probe) => {
    const deadline = now() + limitMs
    for (;;) {
      const found = await probe()
      if (found) return found
      if (now() >= deadline) return null
      await sleep(limits.pollMs)
    }
  }

  let status = 0
  try {
    const answer = await api('POST', `/actions/workflows/${WORKFLOW}/dispatches`, {
      ref: 'main',
      inputs: { tag, dry_run: String(dryRun), request },
    })
    status = answer.status
  } catch {
    log('no answer to the start of the Mac build')
  }
  if (status >= 400 && status < 500) {
    log(`the Mac build could not be started (${status})`)
    return 'fallback'
  }

  const listed = await until(limits.appearMs, async () => {
    const answer = await read(`/actions/workflows/${WORKFLOW}/runs?event=workflow_dispatch&per_page=30`)
    return answer?.workflow_runs?.find((run) => (run.display_title ?? '').endsWith(`[${request}]`))
  })
  if (!listed) throw new UnclearUploadError('the Mac build was started and its run is not listed')
  log(`Mac build: ${listed.html_url}`)

  const path = `/actions/runs/${listed.id}`
  const ended = async () => {
    const run = await read(path)
    return run?.status === 'completed' ? run : null
  }
  const taken = await until(limits.queueMs, async () => {
    const run = await read(path)
    return run && !waitingForMachine(run) ? run : null
  })
  let finished = taken ? await until(limits.buildMs, ended) : null
  if (!finished) {
    log(taken ? 'the Mac build takes too long: stopping it' : 'no Mac took the build: stopping it')
    try {
      await api('POST', `${path}/cancel`)
    } catch {
      log('no answer to the stop')
    }
    finished = await until(limits.cancelMs, ended)
  }
  if (!finished) throw new UnclearUploadError('the Mac build did not stop')

  const answer = await until(limits.appearMs, () => read(`${path}/jobs?per_page=100`))
  if (!answer) throw new UnclearUploadError('the steps of the Mac build cannot be read')
  const verdict = verdictOf({ conclusion: finished.conclusion, jobs: answer.jobs ?? [], dryRun })
  log(`Mac build ended (${finished.conclusion}): ${verdict}`)
  if (verdict === 'unknown') throw new UnclearUploadError('the Mac build ended and its upload may have started')
  return verdict
}

function required(name) {
  const value = process.env[name]
  if (!value) throw new Error(`${name} is not set`)
  return value
}

async function main() {
  const base = `https://api.github.com/repos/${required('GITHUB_REPOSITORY')}`
  const token = required('GH_TOKEN')
  const api = async (method, path, body) => {
    const response = await fetch(`${base}${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(30_000),
    })
    const text = await response.text()
    return { status: response.status, body: text ? JSON.parse(text) : null }
  }
  const result = await runMacBuild({
    api,
    request: `${required('GITHUB_RUN_ID')}-${required('GITHUB_RUN_ATTEMPT')}`,
    tag: required('TAG'),
    dryRun: process.env.DRY_RUN === 'true',
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    now: Date.now,
    log: (line) => console.log(line),
  })
  if (result === 'fallback') console.log('::warning::The Mac did not build this release: a GitHub-hosted machine builds it.')
  appendFileSync(required('GITHUB_OUTPUT'), `result=${result}\n`)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    const reason = error instanceof Error ? error.message : 'unknown error'
    const next = error instanceof UnclearUploadError ? '. Look in App Store Connect (TestFlight, Build uploads) before building this number again.' : ''
    console.log(`::error::${reason}${next}`)
    process.exit(1)
  })
}
