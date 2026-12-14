"use strict";

/**
 * Expo config plugin for the push kit (planning#957): adds the notification
 * service extension target and the notification content extension target,
 * the App Group and the shared keychain group, the
 * communication-notification entitlement, and the Info.plist keys
 * `PushKitConfig` reads. Props are set per variant in app.config.ts.
 *
 * Each extension target compiles the pure core (`ios/Core`) and its own
 * sources (`ios/ServiceExtension`, `ios/ContentExtension`) straight from this folder: nothing is
 * copied, so a change here is a change in the build.
 */
const fs = require("fs");
const path = require("path");
const plist = require("@expo/plist").default;
const {
  withEntitlementsPlist,
  withInfoPlist,
  withXcodeProject,
} = require("expo/config-plugins");
const {
  resolveOptions,
  infoPlistKeys,
  ringInfoPlistKeys,
  backgroundModes,
  appEntitlements,
  extensionEntitlements,
  extensionSpecs,
  INTENT_ACTIVITY,
  unique,
} = require("./options");
const { addExtensionTarget } = require("./xcode-target");

const KIT_IOS_DIR = path.resolve(__dirname, "..", "ios");

function withPushKit(config, props) {
  const options = resolveOptions(config, props);

  config = withInfoPlist(config, (cfg) => {
    Object.assign(cfg.modResults, infoPlistKeys(options), ringInfoPlistKeys(options));
    if (options.ring) {
      cfg.modResults.UIBackgroundModes = backgroundModes(cfg.modResults.UIBackgroundModes, options);
    }
    if (options.communication) {
      cfg.modResults.NSUserActivityTypes = unique([
        ...(cfg.modResults.NSUserActivityTypes || []),
        INTENT_ACTIVITY,
      ]);
    }
    return cfg;
  });

  config = withEntitlementsPlist(config, (cfg) => {
    cfg.modResults = appEntitlements(cfg.modResults, options);
    return cfg;
  });

  config = withXcodeProject(config, (cfg) => {
    const iosRoot = cfg.modRequest.platformProjectRoot;
    for (const spec of extensionSpecs(options)) {
      const extensionDir = path.join(iosRoot, spec.name);
      fs.mkdirSync(extensionDir, { recursive: true });
      fs.writeFileSync(path.join(extensionDir, "Info.plist"), plist.build(spec.infoPlist));
      if (spec.storyboard) {
        fs.writeFileSync(path.join(extensionDir, spec.storyboard.fileName), spec.storyboard.contents);
      }
      fs.writeFileSync(
        path.join(extensionDir, `${spec.name}.entitlements`),
        plist.build(extensionEntitlements(options)),
      );
      addExtensionTarget(cfg.modResults, {
        options,
        spec,
        iosRoot,
        kitIosDir: KIT_IOS_DIR,
        version: cfg.version,
        buildNumber: (cfg.ios && cfg.ios.buildNumber) || "1",
      });
    }
    return cfg;
  });

  return withEasExtension(config, options);
}

/** EAS must know each extra App ID to create its profile. */
function withEasExtension(config, options) {
  const extra = { ...(config.extra || {}) };
  const eas = { ...(extra.eas || {}) };
  const build = { ...(eas.build || {}) };
  const experimental = { ...(build.experimental || {}) };
  const ios = { ...(experimental.ios || {}) };
  const entries = extensionSpecs(options).map((spec) => ({
    targetName: spec.name,
    bundleIdentifier: `${options.bundleIdentifier}.${spec.bundleSuffix}`,
    entitlements: extensionEntitlements(options),
  }));
  const names = new Set(entries.map((entry) => entry.targetName));
  ios.appExtensions = [...(ios.appExtensions || []).filter((existing) => !names.has(existing.targetName)), ...entries];
  return { ...config, extra: { ...extra, eas: { ...eas, build: { ...build, experimental: { ...experimental, ios } } } } };
}

module.exports = withPushKit;
