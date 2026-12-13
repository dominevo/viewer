/**
 * Release signing for a CI build (planning#1203). With no EAS Build, nothing
 * injects the upload keystore, and a prebuilt project signs `release` with the
 * debug key. When ANDROID_KEYSTORE_PATH is set, this writes a `release`
 * signing config into app/build.gradle that reads the keystore path and
 * passwords from the environment AT BUILD TIME (never from a file in the
 * repo) and points the release build type at it. With the variable unset
 * (local prebuild, a dev build) the project is left as Expo generates it.
 *
 * It fails the prebuild when the generated gradle no longer has the shape it
 * patches, so a template change cannot silently ship a debug-signed APK.
 */
const MARKER = '// dominevo-release-signing'

const SIGNING_CONFIG = `
        release {
            ${MARKER}
            storeFile file(System.getenv('ANDROID_KEYSTORE_PATH'))
            storePassword System.getenv('ANDROID_KEYSTORE_PASSWORD')
            keyAlias System.getenv('ANDROID_KEY_ALIAS')
            keyPassword System.getenv('ANDROID_KEY_PASSWORD')
        }`

function patchGradle(contents) {
  if (contents.includes(MARKER)) return contents
  const signingBlock = /signingConfigs\s*\{/
  if (!signingBlock.test(contents)) {
    throw new Error('withAndroidReleaseSigning: no signingConfigs block in app/build.gradle')
  }
  const withConfig = contents.replace(signingBlock, (m) => `${m}${SIGNING_CONFIG}`)
  const releaseType = /(buildTypes\s*\{[\s\S]*?release\s*\{[\s\S]*?)signingConfig\s+signingConfigs\.debug/
  if (!releaseType.test(withConfig)) {
    throw new Error('withAndroidReleaseSigning: the release build type does not use signingConfigs.debug')
  }
  return withConfig.replace(releaseType, '$1signingConfig signingConfigs.release')
}

function withAndroidReleaseSigning(config) {
  if (!process.env.ANDROID_KEYSTORE_PATH) return config
  const { withAppBuildGradle } = require('expo/config-plugins')
  return withAppBuildGradle(config, (cfg) => {
    cfg.modResults.contents = patchGradle(cfg.modResults.contents)
    return cfg
  })
}

module.exports = withAndroidReleaseSigning
module.exports.patchGradle = patchGradle
