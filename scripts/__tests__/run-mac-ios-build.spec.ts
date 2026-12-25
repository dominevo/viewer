import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
// @ts-expect-error — a plain .mjs script without type declarations
import { runMacBuild, UPLOAD_STEP, verdictOf } from '../ci/run-mac-ios-build.mjs'

const read = (path: string): string => readFileSync(fileURLToPath(new URL(`../../${path}`, import.meta.url)), 'utf8')

interface Step {
  readonly name: string
  readonly status: string
  readonly conclusion: string | null
}
const upload = (conclusion: string | null, status = 'completed'): readonly { readonly steps: readonly Step[] }[] => [
  { steps: [{ name: 'Archive with automatic signing', status: 'completed', conclusion: 'success' }, { name: UPLOAD_STEP, status, conclusion }] },
]

interface Run {
  readonly status: string
  readonly conclusion: string | null
}
interface Scene {
  /** The status of the dispatch; 0 = nothing answered. */
  readonly dispatch?: number
  readonly listed?: boolean
  /** What each read of the run answers; the last one repeats. */
  readonly runs?: readonly Run[]
  readonly afterCancel?: Run
  readonly jobs?: ReturnType<typeof upload>
}

function play(scene: Scene): { readonly result: Promise<string>; readonly calls: string[] } {
  const calls: string[] = []
  let clock = 0
  let reads = 0
  let cancelled = false
  const api = async (method: string, path: string): Promise<{ status: number; body: unknown }> => {
    calls.push(`${method} ${path}`)
    if (path.endsWith('/dispatches')) {
      if (scene.dispatch === 0) throw new Error('timeout')
      return { status: scene.dispatch ?? 204, body: null }
    }
    if (path.includes('/runs?')) {
      const other = { id: 1, display_title: 'iOS build beta-1 [8-1]', html_url: 'other' }
      const ours = { id: 7, display_title: 'iOS build beta-1 [9-1]', html_url: 'ours' }
      return { status: 200, body: { workflow_runs: scene.listed === false ? [other] : [other, ours] } }
    }
    if (path.endsWith('/cancel')) {
      cancelled = true
      return { status: 202, body: null }
    }
    if (path.includes('/jobs')) return { status: 200, body: { jobs: scene.jobs ?? [] } }
    if (cancelled && scene.afterCancel) return { status: 200, body: scene.afterCancel }
    const runs = scene.runs ?? []
    return { status: 200, body: runs[Math.min(reads++, runs.length - 1)] }
  }
  const result: Promise<string> = runMacBuild({
    api,
    request: '9-1',
    tag: 'beta-1',
    dryRun: false,
    sleep: async (ms: number) => {
      clock += ms
    },
    now: () => clock,
    log: () => undefined,
  })
  return { result, calls }
}

const queued: Run = { status: 'queued', conclusion: null }
const building: Run = { status: 'in_progress', conclusion: null }
const ended = (conclusion: string): Run => ({ status: 'completed', conclusion })

describe('the build on our own Mac, with the hosted machine behind it (planning#1286)', () => {
  it('reads its own run and is done when the upload went through', async () => {
    const { result, calls } = play({ runs: [queued, building, ended('success')], jobs: upload('success') })
    expect(await result).toBe('done')
    expect(calls).toContain('GET /actions/runs/7/jobs?per_page=100')
    expect(calls.some((call) => call.endsWith('/cancel'))).toBe(false)
  })

  it('no Mac takes the job: the run is stopped, then the hosted machine builds', async () => {
    const { result, calls } = play({ runs: [queued], afterCancel: ended('cancelled') })
    expect(await result).toBe('fallback')
    expect(calls).toContain('POST /actions/runs/7/cancel')
  })

  it('a run that cannot be stopped never lets a second build start', async () => {
    await expect(play({ runs: [queued] }).result).rejects.toThrow('did not stop')
  })

  it('the Mac takes the job while it is being stopped and uploads: done, not a second build', async () => {
    const { result } = play({ runs: [queued], afterCancel: ended('success'), jobs: upload('success') })
    expect(await result).toBe('done')
  })

  it('a refused start falls back; an unanswered one whose run is not listed does not', async () => {
    expect(await play({ dispatch: 403 }).result).toBe('fallback')
    await expect(play({ dispatch: 0, listed: false }).result).rejects.toThrow('not listed')
  })

  it('an unanswered start whose run is listed is followed', async () => {
    expect(await play({ dispatch: 0, runs: [ended('success')], jobs: upload('success') }).result).toBe('done')
  })

  it('a failure before the upload falls back, a failure of the upload does not', () => {
    const verdict = (jobs: ReturnType<typeof upload>, conclusion = 'failure'): string => verdictOf({ conclusion, jobs, dryRun: false })
    expect(verdict(upload('skipped'))).toBe('fallback')
    expect(verdict(upload(null, 'queued'))).toBe('fallback')
    expect(verdict(upload('failure'))).toBe('unknown')
    expect(verdict(upload('cancelled'), 'cancelled')).toBe('unknown')
    expect(verdict(upload(null, 'in_progress'))).toBe('unknown')
    expect(verdict([])).toBe('unknown')
    expect(verdict([], 'cancelled')).toBe('fallback')
  })

  it('an upload that went through counts although the clean-up after it failed', () => {
    expect(verdictOf({ conclusion: 'failure', jobs: upload('success'), dryRun: false })).toBe('done')
  })

  it('a green run that skipped the upload is not a release', () => {
    expect(verdictOf({ conclusion: 'success', jobs: upload('skipped'), dryRun: false })).toBe('unknown')
    expect(verdictOf({ conclusion: 'success', jobs: upload('skipped'), dryRun: true })).toBe('done')
  })

  it('ios-build.yml has the names this script reads', () => {
    const workflow = read('.github/workflows/ios-build.yml')
    expect(workflow).toContain(`- name: ${UPLOAD_STEP}\n`)
    expect(workflow).toMatch(/^run-name: .*\[\$\{\{ inputs\.request \}\}\]"?$/m)
  })
})
