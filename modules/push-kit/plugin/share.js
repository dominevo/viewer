"use strict";

/**
 * Expo config plugin for the share target (planning#1264), the sibling of `index.js`: adds the iOS Share Extension
 * target (it compiles `ios/ShareExtension` straight from the kit, like the push extensions) and the Android
 * `ACTION_SEND` / `ACTION_SEND_MULTIPLE` intent filters for any MIME type. It reuses the push kit's App Group and
 * signing team; the only new identifier is the extension's own bundle id, `<bundle id>.ShareTarget`.
 */
const fs = require("fs");
const path = require("path");
const plist = require("@expo/plist").default;
const { withAndroidManifest, withXcodeProject } = require("expo/config-plugins");
const { addExtensionTarget } = require("./xcode-target");
const { resolveShareOptions, shareEntitlements, shareSpec } = require("./share-options");

const KIT_IOS_DIR = path.resolve(__dirname, "..", "ios");
const MAIN_ACTIVITY_NAME = ".MainActivity";

function withShareTarget(config, props) {
  const options = resolveShareOptions(config, props);
  const spec = shareSpec(options);

  config = withXcodeProject(config, (cfg) => {
    const iosRoot = cfg.modRequest.platformProjectRoot;
    const extensionDir = path.join(iosRoot, spec.name);
    fs.mkdirSync(extensionDir, { recursive: true });
    fs.writeFileSync(path.join(extensionDir, "Info.plist"), plist.build(spec.infoPlist));
    fs.writeFileSync(path.join(extensionDir, `${spec.name}.entitlements`), plist.build(shareEntitlements(options)));
    addExtensionTarget(cfg.modResults, {
      options,
      spec,
      iosRoot,
      kitIosDir: KIT_IOS_DIR,
      version: cfg.version,
      buildNumber: (cfg.ios && cfg.ios.buildNumber) || "1",
    });
    return cfg;
  });

  config = withAndroidManifest(config, (cfg) => {
    const application = cfg.modResults.manifest.application && cfg.modResults.manifest.application[0];
    const activity = application && (application.activity || []).find((a) => a.$["android:name"] === MAIN_ACTIVITY_NAME);
    if (!activity) throw new Error("share-target: MainActivity not found in AndroidManifest.xml");
    activity["intent-filter"] = withSendFilters(activity["intent-filter"] || []);
    return cfg;
  });

  return withEasExtension(config, options, spec);
}

/** Adds one `<intent-filter>` per missing send action. Idempotent. */
function withSendFilters(existing) {
  const mimeAny = (filter) => (filter.data || []).some((d) => d.$["android:mimeType"] === "*/*");
  const has = (action) =>
    existing.some((f) => (f.action || []).some((a) => a.$["android:name"] === `android.intent.action.${action}`) && mimeAny(f));
  const missing = ["SEND", "SEND_MULTIPLE"].filter((action) => !has(action));
  return [
    ...existing,
    ...missing.map((action) => ({
      action: [{ $: { "android:name": `android.intent.action.${action}` } }],
      category: [{ $: { "android:name": "android.intent.category.DEFAULT" } }],
      data: [{ $: { "android:mimeType": "*/*" } }],
    })),
  ];
}

/** EAS must know the extra App ID to create its profile. */
function withEasExtension(config, options, spec) {
  const extra = { ...(config.extra || {}) };
  const eas = { ...(extra.eas || {}) };
  const build = { ...(eas.build || {}) };
  const experimental = { ...(build.experimental || {}) };
  const ios = { ...(experimental.ios || {}) };
  const entry = {
    targetName: spec.name,
    bundleIdentifier: `${options.bundleIdentifier}.${spec.bundleSuffix}`,
    entitlements: shareEntitlements(options),
  };
  ios.appExtensions = [...(ios.appExtensions || []).filter((existing) => existing.targetName !== spec.name), entry];
  return { ...config, extra: { ...extra, eas: { ...eas, build: { ...build, experimental: { ...experimental, ios } } } } };
}

module.exports = withShareTarget;
module.exports.withSendFilters = withSendFilters;
