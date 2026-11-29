/**
 * Pure pieces of `scripts/release-native.js`: the one native release that moves
 * both platforms together. No file or git access here, so it is unit-tested.
 */

/** The git tag that starts `.github/workflows/native-beta-release.yml`. */
function releaseTag(version) {
  return `beta-${version}`;
}

/**
 * Rewrites the native pins in `app.config.ts` source: the OTA compatibility pin
 * (`runtimeVersion`), the iOS `buildNumber` and the Android `versionCode` all
 * move with the new binary. `version` is derived from package.json, never written.
 */
function bumpNativeConfig(source, newVersion) {
  const build = source.match(/buildNumber: "(\d+)"/);
  const code = source.match(/versionCode: (\d+)/);
  if (!build || !code || !/runtimeVersion: "[^"]+"/.test(source)) {
    throw new Error("runtimeVersion, buildNumber or versionCode not found in app.config.ts");
  }
  const buildNumber = parseInt(build[1], 10) + 1;
  const versionCode = parseInt(code[1], 10) + 1;
  const config = source
    .replace(/runtimeVersion: "[^"]+"/, `runtimeVersion: "${newVersion}"`)
    .replace(/buildNumber: "\d+"/, `buildNumber: "${buildNumber}"`)
    .replace(/versionCode: \d+/, `versionCode: ${versionCode}`);
  return { config, buildNumber, versionCode };
}

/** `public/native-release.json`: the newest native build, compared by the app. */
function nativeReleaseJson({ version, buildNumber, storeAppId, publishedAt }) {
  return (
    JSON.stringify(
      { version, buildNumber, runtimeVersion: version, channel: "testflight", publishedAt, storeAppId },
      null,
      2,
    ) + "\n"
  );
}

module.exports = { releaseTag, bumpNativeConfig, nativeReleaseJson };
