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
const sharp = require("sharp");
const {
  withEntitlementsPlist,
  withInfoPlist,
  withXcodeProject,
} = require("expo/config-plugins");
const {
  resolveOptions,
  infoPlistKeys,
  ringInfoPlistKeys,
  liveActivityInfoPlistKeys,
  backgroundModes,
  appEntitlements,
  extensionEntitlements,
  extensionSpecs,
  watchSpec,
  watchLocalizedInfoPlist,
  widgetLocalizedStrings,
  iosWidgetLocalizedStrings,
  calendarUsageInfoPlist,
  infoPlistStringsFile,
  watchEntitlements,
  watchAssetContents,
  widgetSpecs,
  widgetEntitlements,
  widgetAssetContents,
  INTENT_ACTIVITY,
  unique,
} = require("./options");
const { addExtensionTarget, addWatchTarget } = require("./xcode-target");

const KIT_IOS_DIR = path.resolve(__dirname, "..", "ios");

function withPushKit(config, props) {
  const options = resolveOptions(config, props);

  config = withInfoPlist(config, (cfg) => {
    Object.assign(
      cfg.modResults,
      infoPlistKeys(options),
      ringInfoPlistKeys(options),
      liveActivityInfoPlistKeys(options),
      calendarUsageInfoPlist(readLocaleCatalogs(cfg.modRequest.projectRoot)),
    );
    if (options.ring || options.walkie) {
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

  config = withXcodeProject(config, async (cfg) => {
    const iosRoot = cfg.modRequest.platformProjectRoot;
    for (const spec of extensionSpecs(options)) {
      const extensionDir = path.join(iosRoot, spec.name);
      fs.mkdirSync(extensionDir, { recursive: true });
      fs.writeFileSync(path.join(extensionDir, "Info.plist"), plist.build(spec.infoPlist));
      if (spec.storyboard) {
        fs.writeFileSync(path.join(extensionDir, spec.storyboard.fileName), spec.storyboard.contents);
      }
      const iconSource = spec.appIcon && appIconSource(cfg);
      if (iconSource) fs.copyFileSync(iconSource, path.join(extensionDir, spec.appIcon.fileName));
      fs.writeFileSync(
        path.join(extensionDir, `${spec.name}.entitlements`),
        plist.build(extensionEntitlements(options)),
      );
      addExtensionTarget(cfg.modResults, {
        options,
        spec: iconSource ? spec : { ...spec, appIcon: undefined },
        iosRoot,
        kitIosDir: KIT_IOS_DIR,
        version: cfg.version,
        buildNumber: (cfg.ios && cfg.ios.buildNumber) || "1",
      });
    }
    const watch = watchSpec(options);
    if (watch) {
      const watchDir = path.join(iosRoot, watch.name);
      fs.mkdirSync(watchDir, { recursive: true });
      // The permission text comes from the app's locale catalogs: English is the base value, every shipped language
      // gets its own InfoPlist.strings.
      const localized = watchLocalizedInfoPlist(readLocaleCatalogs(cfg.modRequest.projectRoot));
      if (!localized.en) throw new Error("push-kit: locales/en.json is required");
      watch.infoPlist = { ...watch.infoPlist, ...localized.en };
      watch.localizedInfoPlist = localized;
      for (const [language, entries] of Object.entries(localized)) {
        const lproj = path.join(watchDir, `${language}.lproj`);
        fs.mkdirSync(lproj, { recursive: true });
        fs.writeFileSync(path.join(lproj, "InfoPlist.strings"), infoPlistStringsFile(entries));
      }
      fs.writeFileSync(path.join(watchDir, "Info.plist"), plist.build(watch.infoPlist));
      fs.writeFileSync(path.join(watchDir, `${watch.name}.entitlements`), plist.build(watchEntitlements(options)));
      await writeWatchAssets(watchDir, watch, path.resolve(cfg.modRequest.projectRoot, options.watchIcon));
      addWatchTarget(cfg.modResults, {
        options,
        spec: watch,
        iosRoot,
        kitIosDir: KIT_IOS_DIR,
        version: cfg.version,
        buildNumber: (cfg.ios && cfg.ios.buildNumber) || "1",
      });
    }
    // After the watch app: a watch widget is embedded in it.
    for (const spec of widgetSpecs(options)) {
      const widgetDir = path.join(iosRoot, spec.name);
      fs.mkdirSync(widgetDir, { recursive: true });
      fs.writeFileSync(path.join(widgetDir, "Info.plist"), plist.build(spec.infoPlist));
      fs.writeFileSync(path.join(widgetDir, `${spec.name}.entitlements`), plist.build(widgetEntitlements(options, spec)));
      if (spec.assetCatalog) await writeWidgetAssets(widgetDir, spec, path.resolve(cfg.modRequest.projectRoot, options.watchIcon));
      // Intent titles are build-time literals: each widget extension gets its own table, keyed by the English text.
      const catalogs = readLocaleCatalogs(cfg.modRequest.projectRoot);
      const localizedStrings = spec.assetCatalog ? widgetLocalizedStrings(catalogs) : iosWidgetLocalizedStrings(catalogs);
      writeWidgetStrings(widgetDir, localizedStrings);
      addExtensionTarget(cfg.modResults, {
        options,
        spec: { ...spec, localizedStrings },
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

/** `locales/<language>.json` of the app, parsed, keyed by language. */
function readLocaleCatalogs(projectRoot) {
  const dir = path.join(projectRoot, "locales");
  const catalogs = {};
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith(".json")).sort()) {
    catalogs[file.slice(0, -".json".length)] = JSON.parse(fs.readFileSync(path.join(dir, file), "utf8"));
  }
  return catalogs;
}

/** The app's PNG icon (`icon`; an Icon Composer bundle in `ios.icon` is no image file), or undefined. */
function appIconSource(cfg) {
  const icon = cfg.icon;
  if (typeof icon !== "string" || !icon.toLowerCase().endsWith(".png")) return undefined;
  const resolved = path.resolve(cfg.modRequest.projectRoot, icon);
  return fs.existsSync(resolved) ? resolved : undefined;
}

/** The AppIcon is the app's own 1024 px icon with the alpha channel dropped (store validation refuses one). */
async function writeWatchAssets(watchDir, watch, iconPath) {
  if (!fs.existsSync(iconPath)) throw new Error(`push-kit: watch icon not found: ${iconPath}`);
  const iconSet = path.join(watchDir, watch.assetCatalog, "AppIcon.appiconset");
  fs.mkdirSync(iconSet, { recursive: true });
  const contents = watchAssetContents("icon.png");
  fs.writeFileSync(path.join(watchDir, watch.assetCatalog, "Contents.json"), JSON.stringify(contents.catalog, null, 2));
  fs.writeFileSync(path.join(iconSet, "Contents.json"), JSON.stringify(contents.appIcon, null, 2));
  await sharp(iconPath).resize(1024, 1024).removeAlpha().png().toFile(path.join(iconSet, "icon.png"));
}

/** The launcher complication's mark: the watch icon, scaled down, as the `DominevoMark` image set of the widget's catalog. */
async function writeWidgetAssets(widgetDir, spec, iconPath) {
  if (!fs.existsSync(iconPath)) throw new Error(`push-kit: watch icon not found: ${iconPath}`);
  const contents = widgetAssetContents("mark.png");
  const imageSet = path.join(widgetDir, spec.assetCatalog, "DominevoMark.imageset");
  fs.mkdirSync(imageSet, { recursive: true });
  fs.writeFileSync(path.join(widgetDir, spec.assetCatalog, "Contents.json"), JSON.stringify(contents.catalog, null, 2));
  fs.writeFileSync(path.join(imageSet, "Contents.json"), JSON.stringify(contents.mark, null, 2));
  await sharp(iconPath).resize(256, 256).png().toFile(path.join(imageSet, "mark.png"));
}

/** One `<language>.lproj/Localizable.strings` per language: the intent parameter titles. */
function writeWidgetStrings(widgetDir, localizedStrings) {
  for (const [language, entries] of Object.entries(localizedStrings)) {
    const lproj = path.join(widgetDir, `${language}.lproj`);
    fs.mkdirSync(lproj, { recursive: true });
    fs.writeFileSync(path.join(lproj, "Localizable.strings"), infoPlistStringsFile(entries));
  }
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
  const watch = watchSpec(options);
  if (watch) {
    entries.push({
      targetName: watch.name,
      bundleIdentifier: `${options.bundleIdentifier}.${watch.bundleSuffix}`,
      entitlements: watchEntitlements(options),
    });
  }
  for (const spec of widgetSpecs(options)) {
    entries.push({
      targetName: spec.name,
      bundleIdentifier: `${options.bundleIdentifier}.${spec.bundleSuffix}`,
      // Explicit even for the iOS one: EAS otherwise infers the app, and the watch widget's parent is the watch app.
      parentBundleIdentifier: `${options.bundleIdentifier}${spec.parentSuffix ? `.${spec.parentSuffix}` : ""}`,
      entitlements: widgetEntitlements(options, spec),
    });
  }
  const names = new Set(entries.map((entry) => entry.targetName));
  ios.appExtensions = [...(ios.appExtensions || []).filter((existing) => !names.has(existing.targetName)), ...entries];
  return { ...config, extra: { ...extra, eas: { ...eas, build: { ...build, experimental: { ...experimental, ios } } } } };
}

module.exports = withPushKit;
module.exports.withEasExtension = withEasExtension;
module.exports.writeWidgetAssets = writeWidgetAssets;
module.exports.writeWidgetStrings = writeWidgetStrings;
