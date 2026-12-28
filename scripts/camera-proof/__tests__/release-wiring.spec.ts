import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const ROOT = join(import.meta.dirname, '..', '..', '..')
const WORKFLOWS = join(ROOT, '.github', 'workflows')
const read = (file: string): string => readFileSync(join(WORKFLOWS, file), 'utf8')

describe('the camera page trial in a release', () => {
  it('is built by the update job alone', () => {
    const builds = readdirSync(WORKFLOWS).filter((file) => read(file).includes('camera-proof/build.mjs'))
    expect(builds).toEqual(['ota-release.yml'])
  })

  it('comes before the export, may fail, and is cut off after two minutes', () => {
    const job = read('ota-release.yml')
    const at = job.indexOf('Build the camera page trial')
    const step = job.slice(at, job.indexOf('- name:', at))
    expect(step).toContain('continue-on-error: true')
    expect(step).toContain('timeout-minutes: 2')
    expect(at).toBeLessThan(job.indexOf('npx expo export'))
  })

  it.each(['ios', 'android', 'web'])('is a placeholder in the repository, and says so (%s)', (platform) => {
    const assets = join(ROOT, 'assets', 'camera-proof')
    expect(existsSync(join(assets, `page-${platform}.jsbundle`))).toBe(true)
    expect(JSON.parse(readFileSync(join(assets, `built-${platform}.json`), 'utf8'))).toEqual({ bytes: 0 })
  })
})
