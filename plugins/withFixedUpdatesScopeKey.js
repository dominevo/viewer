/**
 * Pin the expo-updates scope key to one constant (planning#821).
 *
 * The scope key partitions the stored updates, and by default it is the ORIGIN
 * of the update URL. With a per-hub update URL override every hub would be its
 * own scope: an update cached from hub A would be invisible under hub B, and the
 * "newest createdAt wins" rule between hubs could not hold. One fixed key makes
 * the EAS server and every hub one scope.
 *
 * The value is the origin the default produced for the EAS URL, so an install
 * that already holds EAS updates keeps its scope when it moves to this build.
 */
const { withAndroidManifest, withExpoPlist, AndroidConfig } = require('expo/config-plugins')

const UPDATES_SCOPE_KEY = 'https://u.expo.dev'
const ANDROID_META = 'expo.modules.updates.EXPO_SCOPE_KEY'
const IOS_KEY = 'EXUpdatesScopeKey'

function withFixedUpdatesScopeKey(config) {
  config = withAndroidManifest(config, (cfg) => {
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(cfg.modResults)
    AndroidConfig.Manifest.addMetaDataItemToMainApplication(app, ANDROID_META, UPDATES_SCOPE_KEY)
    return cfg
  })
  return withExpoPlist(config, (cfg) => {
    cfg.modResults[IOS_KEY] = UPDATES_SCOPE_KEY
    return cfg
  })
}

module.exports = withFixedUpdatesScopeKey
module.exports.UPDATES_SCOPE_KEY = UPDATES_SCOPE_KEY
