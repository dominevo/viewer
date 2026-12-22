/**
 * planning#1466 — the permission texts the shell apps' speech needs, as the BUILD sees them. The plist is read after
 * every config plugin ran: `@config-plugins/react-native-webrtc` writes a generic microphone text over ours unless
 * it is handed one, so reading the source literal would pass while the shipped value was wrong.
 */
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const root = join(__dirname, '../..')

interface Manifest {
  manifest: { $: Record<string, string>; application: { $: Record<string, string> }[]; queries?: unknown[]; 'uses-permission'?: { $: Record<string, string> }[] }
}

/** What `expo config --type introspect` prints: the config after every plugin ran, read-only (no prebuild). */
let cached: Record<string, unknown> | null = null
function finalIosPlist(): Record<string, unknown> {
  if (cached !== null) return cached
  const out = execFileSync('npx', ['expo', 'config', '--type', 'introspect', '--json'], { cwd: root, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 })
  const config = JSON.parse(out) as { ios?: { infoPlist?: Record<string, unknown> } }
  cached = config.ios?.infoPlist ?? {}
  return cached
}

describe('the iOS permission texts that ship', () => {
  it('the microphone text covers cameras and speaking exercises, and is not a plugin default', () => {
    const plist = finalIosPlist()
    expect(plist['NSMicrophoneUsageDescription']).toMatch(/two-way talk to your cameras and for the speaking exercises/)
    expect(String(plist['NSMicrophoneUsageDescription'])).not.toContain('$(PRODUCT_NAME)')
  })

  it('declares the speech recognition text', () => {
    const plist = finalIosPlist()
    expect(plist['NSSpeechRecognitionUsageDescription']).toMatch(/speaking exercises/)
    expect(String(plist['NSSpeechRecognitionUsageDescription'])).not.toContain('$(PRODUCT_NAME)')
  })

  it('keeps the camera text of the QR scanner', () => {
    const plist = finalIosPlist()
    expect(plist['NSCameraUsageDescription']).toMatch(/scan the QR code/)
  })
})

describe('the Android manifest of the speech plugin', () => {
  it('adds the recognizer visibility query and no permission beyond RECORD_AUDIO', async () => {
    const plugin = (await import(join(root, 'node_modules/expo-speech-recognition/app.plugin.js'))).default as (
      config: Record<string, unknown>,
      props: Record<string, string>,
    ) => { mods: { android: { manifest: (c: unknown) => Promise<{ modResults: Manifest }> } } }
    const config = plugin({ name: 'x', slug: 'x', ios: {}, _internal: { projectRoot: root } }, {})
    const fake: Manifest = { manifest: { $: {}, application: [{ $: {} }] } }
    const out = await config.mods.android.manifest({ ...config, modResults: fake, modRequest: { platform: 'android', projectRoot: root, modName: 'manifest', introspect: false } })
    const permissions = (out.modResults.manifest['uses-permission'] ?? []).map((p) => p.$['android:name'])
    expect(permissions).toEqual(['android.permission.RECORD_AUDIO'])
    expect(JSON.stringify(out.modResults.manifest.queries)).toContain('android.speech.RecognitionService')
  })
})

