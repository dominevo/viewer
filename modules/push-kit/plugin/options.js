"use strict";

/**
 * Turns the plugin props into one resolved, validated settings object. No
 * identifier is guessed from a product name: everything derives from the
 * bundle id of the variant being built, or comes from the props.
 */
function resolveOptions(expoConfig, props = {}) {
  const bundleIdentifier = expoConfig.ios && expoConfig.ios.bundleIdentifier;
  if (!bundleIdentifier) throw new Error("push-kit: ios.bundleIdentifier is required");
  const teamId = props.teamId || (expoConfig.ios && expoConfig.ios.appleTeamId);
  if (!teamId) throw new Error("push-kit: set the `teamId` prop or ios.appleTeamId");

  const options = {
    bundleIdentifier,
    teamId,
    // The app's URL scheme (the variant's own): the widget opens the app on it. Empty when the app has none.
    scheme: props.scheme || (typeof expoConfig.scheme === "string" ? expoConfig.scheme : ""),
    extensionName: props.extensionName || "PushKitNotificationService",
    extensionBundleSuffix: props.extensionBundleSuffix || "PushKitNotificationService",
    contentExtensionName: props.contentExtensionName || "PushKitNotificationContent",
    contentExtensionBundleSuffix: props.contentExtensionBundleSuffix || "PushKitNotificationContent",
    appGroup: props.appGroup || `group.${bundleIdentifier}`,
    keychainGroup: props.keychainGroup || `${bundleIdentifier}.pushkit`,
    servicePrefix: props.servicePrefix || "pushkit",
    databasePath: props.databasePath || "push-kit/notifications.db",
    darwinNotificationName: props.darwinNotificationName || `${bundleIdentifier}.push-kit.saved`,
    categoryId: props.categoryId || "push-kit-dynamic",
    // The button-less category: it only binds the content extension, so a push with media and no buttons
    // opens it without showing the buttons another push registered under `categoryId`.
    mediaCategoryId: props.mediaCategoryId || `${props.categoryId || "push-kit-dynamic"}-media`,
    communication: props.communication !== false,
    deploymentTarget: props.deploymentTarget || "15.1",
    // The push relay accepts production attestations only (TestFlight / store builds, planning#957 Q2).
    appAttestEnvironment: props.appAttestEnvironment || "production",
    // Doorbell ring as an incoming call (planning#972). Off unless asked for: a build that
    // registers for call pushes must report every one of them to the system as a call.
    ring: props.ring === true,
    ringCallerLabel: props.ringCallerLabel || "Doorbell",
    // The household walkie-talkie (planning#1305): a wake is a call push, so the app and the watch take the call
    // background mode (no Push to Talk entitlement, no channel). Off unless asked for: a binary that registers for
    // call pushes must report every one of them as a call.
    walkie: props.walkie === true,
    // The watchOS app target (planning#1242). Off unless asked for. Its target name differs from the iOS app's,
    // and its bundle id is `<main bundle id>.<suffix>`; Apple requires the `.watchkitapp` form for a companion.
    watch: props.watch === true,
    watchName: props.watchName || "DominevoWatch",
    watchDisplayName: props.watchDisplayName || "Dominevo",
    watchBundleSuffix: props.watchBundleSuffix || "watchkitapp",
    watchDeploymentTarget: props.watchDeploymentTarget || "11.0",
    // The 1024 px icon the watch AppIcon is derived from, relative to the project root.
    watchIcon: props.watchIcon || "./assets/images/icon.png",
    // WidgetKit extensions (planning#1242 S3): placeholders until a widget has data to show.
    widgets: props.widgets === true,
    widgetsName: props.widgetsName || "DominevoWidgets",
    widgetsBundleSuffix: props.widgetsBundleSuffix || "widgets",
    widgetsDeploymentTarget: props.widgetsDeploymentTarget || "18.0",
    watchWidgets: props.watchWidgets === true,
    watchWidgetsName: props.watchWidgetsName || "DominevoWatchWidgets",
    watchWidgetsDeploymentTarget: props.watchWidgetsDeploymentTarget || "11.0",
  };
  // The watch widgets live INSIDE the watch app, so their id extends the watch app's.
  options.watchWidgetsBundleSuffix =
    props.watchWidgetsBundleSuffix || `${options.watchBundleSuffix}.widgets`;

  if (!["production", "development", "none"].includes(options.appAttestEnvironment)) {
    throw new Error("push-kit: appAttestEnvironment must be `production`, `development` or `none`");
  }

  if (!options.appGroup.startsWith("group.")) throw new Error("push-kit: appGroup must start with `group.`");
  if (options.keychainGroup.includes("*")) throw new Error("push-kit: a wildcard keychain group is refused");
  if (options.databasePath.startsWith("/") || options.databasePath.split("/").includes("..")) {
    throw new Error("push-kit: databasePath must be relative to the app group container");
  }
  for (const key of ["extensionName", "contentExtensionName"]) {
    if (!/^[A-Za-z][A-Za-z0-9]*$/.test(options[key])) {
      throw new Error(`push-kit: ${key} must be a plain identifier`);
    }
  }
  if (!/^[A-Za-z0-9._-]+$/.test(options.mediaCategoryId)) {
    throw new Error("push-kit: mediaCategoryId must be a plain identifier");
  }
  if (options.mediaCategoryId === options.categoryId) {
    throw new Error("push-kit: mediaCategoryId must differ from categoryId (it carries no buttons)");
  }
  if (options.watch) {
    if (!/^[A-Za-z][A-Za-z0-9]*$/.test(options.watchName)) {
      throw new Error("push-kit: watchName must be a plain identifier");
    }
    if ([options.extensionName, options.contentExtensionName].includes(options.watchName)) {
      throw new Error("push-kit: the watch app needs a target name different from the extensions");
    }
    if ([options.extensionBundleSuffix, options.contentExtensionBundleSuffix].includes(options.watchBundleSuffix)) {
      throw new Error("push-kit: the watch app needs a bundle id suffix different from the extensions");
    }
  }
  if (options.watchWidgets && !options.watch) {
    throw new Error("push-kit: watchWidgets needs `watch` (the complications are embedded in the watch app)");
  }
  for (const [flag, key] of [
    [options.widgets, "widgetsName"],
    [options.watchWidgets, "watchWidgetsName"],
  ]) {
    if (!flag) continue;
    if (!/^[A-Za-z][A-Za-z0-9]*$/.test(options[key])) throw new Error(`push-kit: ${key} must be a plain identifier`);
  }
  if (options.widgets && options.watchWidgets && options.widgetsName === options.watchWidgetsName) {
    throw new Error("push-kit: the two widget targets need different names");
  }
  if (options.extensionName === options.contentExtensionName) {
    throw new Error("push-kit: the two extensions need different names");
  }
  if (options.extensionBundleSuffix === options.contentExtensionBundleSuffix) {
    throw new Error("push-kit: the two extensions need different bundle id suffixes");
  }
  return options;
}

/** The Info.plist keys `PushKitConfig` reads, written into app and extension. */
function infoPlistKeys(options) {
  return {
    PushKitAppGroup: options.appGroup,
    PushKitKeychainGroup: options.keychainGroup,
    PushKitServicePrefix: options.servicePrefix,
    PushKitDatabasePath: options.databasePath,
    PushKitDarwinNotificationName: options.darwinNotificationName,
    PushKitCategoryId: options.categoryId,
    PushKitMediaCategoryId: options.mediaCategoryId,
    PushKitTeamId: options.teamId,
  };
}

const COMMUNICATION_ENTITLEMENT = "com.apple.developer.usernotifications.communication";
const APP_ATTEST_ENTITLEMENT = "com.apple.developer.devicecheck.appattest-environment";
const INTENT_ACTIVITY = "INSendMessageIntent";

/**
 * `keychain-access-groups` REPLACES the implicit default group. The app's own
 * group stays first: everything stored before the kit existed (secure store,
 * device key) lives there and would otherwise stop being readable.
 */
function appEntitlements(existing, options) {
  const next = { ...existing };
  next["com.apple.security.application-groups"] = unique([
    ...(existing["com.apple.security.application-groups"] || []),
    options.appGroup,
  ]);
  next["keychain-access-groups"] = unique([
    `$(AppIdentifierPrefix)${options.bundleIdentifier}`,
    ...(existing["keychain-access-groups"] || []),
    `$(AppIdentifierPrefix)${options.keychainGroup}`,
  ]);
  if (options.communication) next[COMMUNICATION_ENTITLEMENT] = true;
  // App only: an extension never attests.
  if (options.appAttestEnvironment !== "none") next[APP_ATTEST_ENTITLEMENT] = options.appAttestEnvironment;
  return next;
}

function extensionEntitlements(options) {
  return {
    "com.apple.security.application-groups": [options.appGroup],
    "keychain-access-groups": [`$(AppIdentifierPrefix)${options.keychainGroup}`],
  };
}

const RING_BACKGROUND_MODE = "voip";

/**
 * The Live Activity lives in the widget extension, and the APP must declare that it shows one (planning#1596). Without the
 * widgets there is nothing to draw it. The system then lists the app's Live Activities switch in its Settings page.
 */
function liveActivityInfoPlistKeys(options) {
  return options.widgets ? { NSSupportsLiveActivities: true } : {};
}

/**
 * App only: the switches `RingCallCenter` and `WalkiePhone` read. Empty when both are off. The walkie needs no
 * channel: its wake is a call push, reported by the same registry as the ring.
 */
function ringInfoPlistKeys(options) {
  return {
    ...(options.ring ? { PushKitRingEnabled: true, PushKitRingCallerLabel: options.ringCallerLabel } : {}),
    ...(options.walkie ? { PushKitWalkieEnabled: true } : {}),
  };
}

/** `UIBackgroundModes` with the call mode added when the ring or the walkie is on; otherwise unchanged. */
function backgroundModes(existing, options) {
  const modes = existing || [];
  const wanted = [
    // A walkie wake is a VoIP push that must be reported as a call, like a ring.
    ...(options.ring || options.walkie ? [RING_BACKGROUND_MODE] : []),
    // `audio` lets the mic and the speaker run while the app is not frontmost.
    ...(options.walkie ? ["audio"] : []),
  ];
  return wanted.length > 0 ? unique([...modes, ...wanted]) : modes;
}

/** The keys every extension target carries, whatever its point. */
function baseExtensionPlist(options, displayName) {
  return {
    CFBundleDevelopmentRegion: "$(DEVELOPMENT_LANGUAGE)",
    CFBundleDisplayName: displayName,
    CFBundleExecutable: "$(EXECUTABLE_NAME)",
    CFBundleIdentifier: "$(PRODUCT_BUNDLE_IDENTIFIER)",
    CFBundleInfoDictionaryVersion: "6.0",
    CFBundleName: "$(PRODUCT_NAME)",
    CFBundlePackageType: "$(PRODUCT_BUNDLE_PACKAGE_TYPE)",
    CFBundleShortVersionString: "$(MARKETING_VERSION)",
    CFBundleVersion: "$(CURRENT_PROJECT_VERSION)",
    // Same exceptions the app carries: a hub on the LAN or on a private mesh is
    // plain HTTP, and an extension calls the hub that sent the notification.
    NSAppTransportSecurity: {
      NSAllowsLocalNetworking: true,
      NSExceptionDomains: { "100.64.0.0/10": { NSExceptionAllowsInsecureHTTPLoads: true } },
    },
    ...infoPlistKeys(options),
  };
}

function extensionInfoPlist(options) {
  return {
    ...baseExtensionPlist(options, options.extensionName),
    NSExtension: {
      NSExtensionPointIdentifier: "com.apple.usernotifications.service",
      NSExtensionPrincipalClass: "$(PRODUCT_MODULE_NAME).NotificationService",
    },
    ...(options.communication ? { NSUserActivityTypes: [INTENT_ACTIVITY] } : {}),
    // The URL scheme the sealed `open` landing link is built on (`WidgetDeepLink.schemeKey`, read by the service
    // extension); absent when the app has none, and the link then takes the production scheme.
    ...(options.scheme ? { WidgetTargetScheme: options.scheme } : {}),
  };
}

/**
 * The content extension answers for the kit's two categories only (with and without buttons). The default
 * content is hidden: the extension draws title, text and media itself.
 */
function contentExtensionInfoPlist(options) {
  return {
    ...baseExtensionPlist(options, options.contentExtensionName),
    // The live view's talk-back: the page asks for the microphone only when the hub granted it (planning#1298).
    NSMicrophoneUsageDescription: MICROPHONE_USAGE,
    NSExtension: {
      NSExtensionPointIdentifier: "com.apple.usernotifications.content-extension",
      // Loaded from a storyboard (the system's own launch path for a content extension), never by principal class.
      NSExtensionMainStoryboard: STORYBOARD_NAME,
      NSExtensionAttributes: {
        UNNotificationExtensionCategory: [options.categoryId, options.mediaCategoryId],
        UNNotificationExtensionDefaultContentHidden: true,
        UNNotificationExtensionUserInteractionEnabled: true,
        UNNotificationExtensionInitialContentSizeRatio: 0.2,
        UNNotificationExtensionOverridesDefaultTitle: false,
      },
    },
  };
}

const MICROPHONE_USAGE = "Speak through a camera from the notification when the camera has two-way audio.";
const STORYBOARD_NAME = "MainInterface";
const APP_ICON_FILE = "PushKitAppIcon.png";

/**
 * The storyboard the content extension launches from: one scene, the controller by class name and the target's
 * module. The controller draws everything in `viewDidLoad`, so the scene carries a bare view.
 */
function contentExtensionStoryboard(options) {
  const module = options.contentExtensionName;
  return `<?xml version="1.0" encoding="UTF-8"?>
<document type="com.apple.InterfaceBuilder3.CocoaTouch.Storyboard.XIB" version="3.0" toolsVersion="22155" targetRuntime="iOS.CocoaTouch" propertyAccessControl="none" useAutolayout="YES" useTraitCollections="YES" useSafeAreas="YES" colorMatched="YES" initialViewController="M4Y-Lb-cyx">
    <device id="retina6_12" orientation="portrait" appearance="light"/>
    <dependencies>
        <deployment identifier="iOS"/>
        <plugIn identifier="com.apple.InterfaceBuilder.IBCocoaTouchPlugin" version="22131"/>
        <capability name="Safe area layout guides" minToolsVersion="9.0"/>
        <capability name="System colors in document" minToolsVersion="11.0"/>
        <capability name="documents saved in the Xcode 8 format" minToolsVersion="8.0"/>
    </dependencies>
    <scenes>
        <scene sceneID="cwh-vc-ff4">
            <objects>
                <viewController id="M4Y-Lb-cyx" customClass="NotificationViewController" customModule="${module}" customModuleProvider="target" sceneMemberID="viewController">
                    <view key="view" contentMode="scaleToFill" simulatedAppContext="notificationCenter" id="S3S-Oj-5AN">
                        <rect key="frame" x="0.0" y="0.0" width="393" height="280"/>
                        <autoresizingMask key="autoresizingMask" widthSizable="YES" heightSizable="YES"/>
                        <color key="backgroundColor" systemColor="systemBackgroundColor"/>
                    </view>
                </viewController>
                <placeholder placeholderIdentifier="IBFirstResponder" id="vXp-U4-Rya" userLabel="First Responder" sceneMemberID="firstResponder"/>
            </objects>
            <point key="canvasLocation" x="139" y="154"/>
        </scene>
    </scenes>
    <resources>
        <systemColor name="systemBackgroundColor">
            <color red="1" green="1" blue="1" alpha="1" colorSpace="custom" customColorSpace="sRGB"/>
        </systemColor>
    </resources>
</document>
`;
}

/** One entry per extension target the plugin adds. */
function extensionSpecs(options) {
  return [
    {
      name: options.extensionName,
      bundleSuffix: options.extensionBundleSuffix,
      folders: ["Core", "ServiceExtension"],
      infoPlist: extensionInfoPlist(options),
    },
    {
      name: options.contentExtensionName,
      bundleSuffix: options.contentExtensionBundleSuffix,
      // `WidgetViews` is the engine's SwiftUI host: an app's own notification content is drawn by it (planning#1502).
      // It imports WidgetKit only for `widgetAccentable`, which Swift auto-links; no framework is added by hand.
      folders: ["Core", "WidgetViews", "ContentExtension"],
      infoPlist: contentExtensionInfoPlist(options),
      storyboard: { fileName: `${STORYBOARD_NAME}.storyboard`, contents: contentExtensionStoryboard(options) },
      // The expanded header's icon when the push has no bucket face: an extension bundles no AppIcon, so the app's
      // own PNG icon is copied in at prebuild (see `withPushKit`).
      appIcon: { fileName: APP_ICON_FILE },
      // The binary uses only the ObjC protocol UNNotificationContentExtension, so Swift auto-linking drops
      // UserNotificationsUI and the system crashes at XPC accept; link it explicitly.
      linkFrameworks: ["UserNotificationsUI", "UserNotifications"],
    },
  ];
}

/**
 * The watchOS app: a single-target app (watchOS 7+), companion of the iOS app. It carries the same App Group and
 * kit keychain group as the extensions so a later token store can share data with the phone.
 */
function watchSpec(options) {
  if (!options.watch) return null;
  return {
    name: options.watchName,
    bundleSuffix: options.watchBundleSuffix,
    // `Core` is the phone's own shared core: the watch builds its media strip from the same tile model.
    // `WidgetViews` is the engine's SwiftUI host: an app's own notification content is drawn by it (planning#1550).
    folders: ["Core", "WatchCore", "WatchUI", "WidgetViews", "Walkie", "Watch"],
    // Bundled media of the diagnostics probe (planning#1242): plain resources of the watch target.
    resourceFolders: ["WatchProbeResources"],
    infoPlist: watchInfoPlist(options),
    assetCatalog: WATCH_ASSET_CATALOG,
  };
}

const WATCH_ASSET_CATALOG = "Assets.xcassets";

/** The catalog's two Contents.json files: a single-size 1024 watchOS AppIcon (no alpha, written by the plugin). */
function watchAssetContents(iconFileName) {
  return {
    catalog: { info: { author: "xcode", version: 1 } },
    appIcon: {
      images: [{ filename: iconFileName, idiom: "universal", platform: "watchos", size: "1024x1024" }],
      info: { author: "xcode", version: 1 },
    },
  };
}

function watchInfoPlist(options) {
  return {
    CFBundleDevelopmentRegion: "$(DEVELOPMENT_LANGUAGE)",
    CFBundleDisplayName: options.watchDisplayName,
    CFBundleExecutable: "$(EXECUTABLE_NAME)",
    CFBundleIdentifier: "$(PRODUCT_BUNDLE_IDENTIFIER)",
    CFBundleInfoDictionaryVersion: "6.0",
    CFBundleName: "$(PRODUCT_NAME)",
    CFBundlePackageType: "$(PRODUCT_BUNDLE_PACKAGE_TYPE)",
    CFBundleShortVersionString: "$(MARKETING_VERSION)",
    CFBundleVersion: "$(CURRENT_PROJECT_VERSION)",
    WKApplication: true,
    // Push-to-talk records the microphone while the viewer talks to a camera (planning#1282, P3e-1); the diagnostics
    // probe uses it too. `audio` is the probe's (it loops audio for five minutes with the wrist down); remove it with
    // the probe, the usage description stays. watchOS takes audio under `UIBackgroundModes`: App Store Connect
    // refuses `audio` in `WKBackgroundModes` (error 90362), which holds only session types.
    NSMicrophoneUsageDescription: "Dominevo uses the microphone to talk through a camera's speaker while you talk to it.",
    // `voip` is the walkie's wake: a VoIP push must be reported as a call (planning#1305).
    UIBackgroundModes: options.walkie ? ["audio", "voip"] : ["audio"],
    WKCompanionAppBundleIdentifier: options.bundleIdentifier,
    ...infoPlistKeys(options),
  };
}

/**
 * The watch's localized Info.plist strings, from the app's own locale catalogs (`native.watch.micUsage`), so the
 * permission text follows the same translation flow as every other string. `catalogs` maps a language to its parsed
 * `locales/<language>.json`; the result maps a language to the keys its `InfoPlist.strings` holds.
 */
function watchLocalizedInfoPlist(catalogs) {
  const out = {};
  for (const [language, catalog] of Object.entries(catalogs)) {
    const text = catalog && catalog.native && catalog.native.watch && catalog.native.watch.micUsage;
    if (typeof text !== "string" || text === "") throw new Error(`push-kit: locales/${language}.json has no native.watch.micUsage`);
    out[language] = { NSMicrophoneUsageDescription: text };
  }
  return out;
}

/** The App Intent parameter titles the watch widget spells as compile-time literals, by their locale key. */
const WIDGET_PARAMETER_KEYS = [
  "parameterDevice",
  "parameterTap",
  "deviceName",
  "deviceDescription",
  "deviceTypeName",
  "tapTypeName",
  "tapOpenDevice",
  "tapOpenApp",
  "parameterTarget",
  "talkTargetTypeName",
  "talkName",
  "talkDescription",
  "runningName",
  "runningDescription",
  "parameterMetric",
  "metricTypeName",
  "metricRemaining",
  "metricSince",
  "metricEndTime",
  "metricProgress",
  "metricEnergy",
  "designTypeName",
  "parameterDesign",
  "designIntentDescription",
];

/**
 * The watch widget's `Localizable.strings` per language. `@Parameter(title:)` takes a literal, so the table is keyed by
 * the ENGLISH text of each literal and every language maps it to its own words (`native.watch.complication.*`).
 */
function widgetLocalizedStrings(catalogs) {
  const text = (language, key) => {
    const value = catalogs[language]?.native?.watch?.complication?.[key];
    if (typeof value !== "string" || value === "") throw new Error(`push-kit: locales/${language}.json has no native.watch.complication.${key}`);
    return value;
  };
  if (!catalogs.en) throw new Error("push-kit: locales/en.json is required");
  const out = {};
  for (const language of Object.keys(catalogs)) {
    const table = {};
    for (const key of WIDGET_PARAMETER_KEYS) {
      const english = text("en", key);
      const translated = text(language, key);
      // Two keys sharing one English text share one table row: their translations must agree too.
      if (english in table && table[english] !== translated) {
        throw new Error(`push-kit: locales/${language}.json translates "${english}" two ways (native.watch.complication.${key})`);
      }
      table[english] = translated;
    }
    out[language] = table;
  }
  return out;
}

/** The literals the design widget (iOS) spells at build time, by their `native.widget.intent.*` key. */
// Then the calendar arrows' intent and the system widgets' page arrow, which the design widget hosts (a calendar is a design: planning#1399).
const DESIGN_WIDGET_KEYS = [
  "designName",
  "parameterDesign",
  "displayName",
  "description",
  "runAction",
  "parameterDevice",
  "calendarIntentName",
  "calendarMove",
  "calendarToday",
  "systemPage",
  "systemPageKey",
];

/**
 * The iOS design widget's `Localizable.strings` per language, keyed by the English text of each literal like the watch
 * widget's table: `title:`, `TypeDisplayRepresentation`, `IntentDescription` and `configurationDisplayName` literals.
 */
function designWidgetLocalizedStrings(catalogs) {
  const text = (language, key) => {
    const value = catalogs[language]?.native?.widget?.intent?.[key];
    if (typeof value !== "string" || value === "") throw new Error(`push-kit: locales/${language}.json has no native.widget.intent.${key}`);
    return value;
  };
  if (!catalogs.en) throw new Error("push-kit: locales/en.json is required");
  const out = {};
  for (const language of Object.keys(catalogs)) {
    out[language] = Object.fromEntries(DESIGN_WIDGET_KEYS.map((key) => [text("en", key), text(language, key)]));
  }
  return out;
}

/** The literals the calendar widget spells at build time, by their `native.widget.intent.*` key. */
const CALENDAR_WIDGET_KEYS = [
  "calendarName",
  "calendarDescription",
  "calendarLockDescription",
  "calendarIntentName",
  "calendarViewType",
  "calendarWeekdayType",
  "calendarParamHub",
  "calendarParamPhone",
  "calendarParamWeekday",
  "calendarParamAccent",
  "calendarAccentType",
  "calendarParamBackground",
  "calendarBackgroundType",
  "calendarBackgroundSystem",
  "calendarColourDominevo",
  "calendarColourGreen",
  "calendarColourBlue",
  "calendarColourRed",
  "calendarColourYellow",
  "calendarViewAgenda",
  "calendarViewWeek",
  "calendarViewMonth",
  "calendarViewDay",
  "calendarWeekdayAuto",
  "calendarWeekdayMonday",
  "calendarWeekdaySunday",
  "calendarWeekdaySaturday",
];

/**
 * The calendar widget's rows of the iOS widget extension's `Localizable.strings`, keyed by the English text of each
 * literal like the design widget's table. The extension hosts both widgets, so the two tables are merged.
 */
function calendarWidgetLocalizedStrings(catalogs) {
  const text = (language, key) => {
    const value = catalogs[language]?.native?.widget?.intent?.[key];
    if (typeof value !== "string" || value === "") throw new Error(`push-kit: locales/${language}.json has no native.widget.intent.${key}`);
    return value;
  };
  if (!catalogs.en) throw new Error("push-kit: locales/en.json is required");
  const out = {};
  for (const language of Object.keys(catalogs)) {
    const table = {};
    for (const key of CALENDAR_WIDGET_KEYS) {
      const english = text("en", key);
      const translated = text(language, key);
      if (english in table && table[english] !== translated) {
        throw new Error(`push-kit: locales/${language}.json translates "${english}" two ways (native.widget.intent.${key})`);
      }
      table[english] = translated;
    }
    out[language] = table;
  }
  return out;
}

/** The literals the devices intents (`Widgets/DominevoDevicesWidget.swift`) spell at build time, by their `native.widget.intent.*` key. */
const DEVICES_WIDGET_KEYS = [
  "runDeviceCommand",
  "runGuardedDeviceCommand",
  "parameterCommand",
  // The three widgets (planning#1399). The Device widget's name and parameter are the design widget's "Device".
  "parameterDevice",
  "devicesGridName",
  "devicesListName",
  "devicesDeviceDescription",
  "devicesGridDescription",
  "devicesListDescription",
  "devicesDeviceIntentName",
  "devicesIntentName",
  "devicesParamDevices",
  "devicesParamDensity",
  // "Values shown" (planning#1640): the row of the grid and the list, the single device's, and the entry's type name.
  "devicesParamValues",
  "devicesParamValuesDescription",
  "devicesParamValue",
  "devicesValueType",
  "devicesDensityCompact",
  "devicesDensityExtended",
  "devicesDensitySquares",
  "devicesParamServer",
  "devicesParamServerDescription",
  "devicesParamLayout",
  "devicesParamLayoutDescription",
  "devicesLayoutAutomatic",
];

/** The devices intents' rows of the iOS widget extension's `Localizable.strings`, keyed by the English text of each literal. */
function devicesWidgetLocalizedStrings(catalogs) {
  const text = (language, key) => {
    const value = catalogs[language]?.native?.widget?.intent?.[key];
    if (typeof value !== "string" || value === "") throw new Error(`push-kit: locales/${language}.json has no native.widget.intent.${key}`);
    return value;
  };
  if (!catalogs.en) throw new Error("push-kit: locales/en.json is required");
  const out = {};
  for (const language of Object.keys(catalogs)) {
    out[language] = Object.fromEntries(DEVICES_WIDGET_KEYS.map((key) => [text("en", key), text(language, key)]));
  }
  return out;
}

/** The literals of "Today and tomorrow" and of the weather widget (`Widgets/DominevoTwoDaysWidget.swift`, `DominevoWeatherWidget.swift`), by their `native.widget.intent.*` key. */
const WEATHER_WIDGET_KEYS = ["twoDaysName", "twoDaysDescription", "weatherName", "weatherDescription", "weatherParamPlace"];

/** Their rows of the iOS widget extension's `Localizable.strings`, keyed by the English text of each literal. */
function weatherWidgetLocalizedStrings(catalogs) {
  const text = (language, key) => {
    const value = catalogs[language]?.native?.widget?.intent?.[key];
    if (typeof value !== "string" || value === "") throw new Error(`push-kit: locales/${language}.json has no native.widget.intent.${key}`);
    return value;
  };
  if (!catalogs.en) throw new Error("push-kit: locales/en.json is required");
  return Object.fromEntries(
    Object.keys(catalogs).map((language) => [
      language,
      Object.fromEntries(WEATHER_WIDGET_KEYS.map((key) => [text("en", key), text(language, key)])),
    ]),
  );
}

/** The literals of the "To fix" widget (`Widgets/DominevoAttentionWidget.swift`), by their `native.widget.intent.*` key. */
const ATTENTION_WIDGET_KEYS = [
  "attentionName",
  "attentionDescription",
  "attentionIntentName",
  "attentionParamShow",
  "attentionShowAll",
  "attentionShowBatteries",
  "attentionShowConsumables",
  "attentionShowOffline",
  "attentionShowSystem",
  "attentionShowCluster",
  "attentionShowRecordings",
  "attentionShowSpace",
  "attentionParamThreshold",
  "attentionThresholdAutomatic",
  "attentionPercent10",
  "attentionPercent15",
  "attentionPercent20",
  "attentionPercent25",
  "attentionPercent30",
  "attentionPercent40",
  "attentionPercent50",
];

/** Its rows of the iOS widget extension's `Localizable.strings`, keyed by the English text of each literal. */
function attentionWidgetLocalizedStrings(catalogs) {
  const text = (language, key) => {
    const value = catalogs[language]?.native?.widget?.intent?.[key];
    if (typeof value !== "string" || value === "") throw new Error(`push-kit: locales/${language}.json has no native.widget.intent.${key}`);
    return value;
  };
  if (!catalogs.en) throw new Error("push-kit: locales/en.json is required");
  return Object.fromEntries(
    Object.keys(catalogs).map((language) => [
      language,
      Object.fromEntries(ATTENTION_WIDGET_KEYS.map((key) => [text("en", key), text(language, key)])),
    ]),
  );
}

/** The literals of the app shortcut widgets (`Widgets/DominevoAppShortcutWidget.swift`), by their `native.widget.intent.*` key. */
const SHORTCUT_WIDGET_KEYS = [
  "shortcutName",
  "shortcutDescription",
  "shortcutIntentName",
  "shortcutParamApp",
  "shortcutBackgroundApp",
  "shortcutsName",
  "shortcutsDescription",
  "shortcutsIntentName",
  "shortcutParamApp1",
  "shortcutParamApp2",
  "shortcutParamApp3",
  "shortcutParamApp4",
];

/** Their rows of the iOS widget extension's `Localizable.strings`, keyed by the English text of each literal. */
function shortcutWidgetLocalizedStrings(catalogs) {
  const text = (language, key) => {
    const value = catalogs[language]?.native?.widget?.intent?.[key];
    if (typeof value !== "string" || value === "") throw new Error(`push-kit: locales/${language}.json has no native.widget.intent.${key}`);
    return value;
  };
  if (!catalogs.en) throw new Error("push-kit: locales/en.json is required");
  return Object.fromEntries(
    Object.keys(catalogs).map((language) => [
      language,
      Object.fromEntries(SHORTCUT_WIDGET_KEYS.map((key) => [text("en", key), text(language, key)])),
    ]),
  );
}

/** The widgets of the iOS extension, one table per language. */
function iosWidgetLocalizedStrings(catalogs) {
  const design = designWidgetLocalizedStrings(catalogs);
  const calendar = calendarWidgetLocalizedStrings(catalogs);
  const devices = devicesWidgetLocalizedStrings(catalogs);
  const weather = weatherWidgetLocalizedStrings(catalogs);
  const attention = attentionWidgetLocalizedStrings(catalogs);
  const shortcut = shortcutWidgetLocalizedStrings(catalogs);
  return Object.fromEntries(
    Object.keys(design).map((language) => [
      language,
      { ...design[language], ...calendar[language], ...devices[language], ...weather[language], ...attention[language], ...shortcut[language] },
    ]),
  );
}

/**
 * The app's calendar permission text (`native.calendar.accessUsage`, English as the base value): the widget reads the
 * iPhone's calendars with the app's grant. The pre-iOS 17 key carries the same text.
 */
function calendarUsageInfoPlist(catalogs) {
  const text = catalogs.en?.native?.calendar?.accessUsage;
  if (typeof text !== "string" || text === "") throw new Error("push-kit: locales/en.json has no native.calendar.accessUsage");
  return { NSCalendarsFullAccessUsageDescription: text, NSCalendarsUsageDescription: text };
}

/** The text of one `<language>.lproj/InfoPlist.strings`. */
function infoPlistStringsFile(entries) {
  const quote = (value) => `"${String(value).replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n")}"`;
  return Object.entries(entries).map(([key, value]) => `${quote(key)} = ${quote(value)};\n`).join("");
}

function watchEntitlements(options) {
  return extensionEntitlements(options);
}

/**
 * A widget extension shares the App Group (the complication snapshot, the design list). Both widgets also carry a
 * keychain group, so they read the credential the app keeps there (read only): the WATCH widget the watch app's paired
 * one, the iOS design widget the push credential of the kit.
 */
function widgetEntitlements(options, spec = {}) {
  const entitlements = { "com.apple.security.application-groups": [options.appGroup] };
  if (spec.keychain) entitlements["keychain-access-groups"] = watchEntitlements(options)["keychain-access-groups"];
  // The phone widgets take the hub's widget push (planning#1443): WidgetKit hands the token to the extension only when it holds
  // the push entitlement. The same value expo-notifications writes for the app; the distribution profile turns it into
  // `production` at export, as it does for the app. The watch widgets have no widget push.
  if (spec.platform === "ios") entitlements["aps-environment"] = "development";
  return entitlements;
}

function widgetInfoPlist(options, displayName, { keychain = false } = {}) {
  return {
    CFBundleDevelopmentRegion: "$(DEVELOPMENT_LANGUAGE)",
    CFBundleDisplayName: displayName,
    CFBundleExecutable: "$(EXECUTABLE_NAME)",
    CFBundleIdentifier: "$(PRODUCT_BUNDLE_IDENTIFIER)",
    CFBundleInfoDictionaryVersion: "6.0",
    CFBundleName: "$(PRODUCT_NAME)",
    CFBundlePackageType: "$(PRODUCT_BUNDLE_PACKAGE_TYPE)",
    CFBundleShortVersionString: "$(MARKETING_VERSION)",
    CFBundleVersion: "$(CURRENT_PROJECT_VERSION)",
    NSExtension: { NSExtensionPointIdentifier: "com.apple.widgetkit-extension" },
    // The URL scheme a design widget's tap opens the app on (`WidgetDeepLink`); absent when the app has none.
    ...(options.scheme ? { WidgetTargetScheme: options.scheme } : {}),
    // Everything the kit reads except the keychain group, which only a widget with the keychain entitlement carries.
    ...Object.fromEntries(
      Object.entries(infoPlistKeys(options)).filter(([key]) => keychain || key !== "PushKitKeychainGroup"),
    ),
  };
}

/**
 * The WidgetKit extensions, in the order they are added: the iOS one (embedded in the iOS app) and the watchOS one
 * (embedded in the WATCH app; its EAS entry names the watch app as parent).
 */
function widgetSpecs(options) {
  const specs = [];
  if (options.widgets) {
    specs.push({
      name: options.widgetsName,
      bundleSuffix: options.widgetsBundleSuffix,
      // `WatchCore` is the tiles request builders and decoders (`getTiles` / `run`) the primary action reuses.
      folders: ["Core", "WatchCore", "WidgetViews", "Widgets"],
      // The design widget reads the push credential the app keeps in the kit's keychain group (read only).
      keychain: true,
      infoPlist: widgetInfoPlist(options, options.widgetsName, { keychain: true }),
      platform: "ios",
      deploymentTarget: options.widgetsDeploymentTarget,
      parentSuffix: null,
    });
  }
  if (options.watchWidgets) {
    specs.push({
      name: options.watchWidgetsName,
      bundleSuffix: options.watchWidgetsBundleSuffix,
      // The complication reads the same hub client pieces as the watch app (request builders, decoders, strings).
      // `WidgetViews` is the engine's SwiftUI host: the calendar complications are presets drawn by it.
      folders: ["Core", "WatchCore", "WatchUI", "WidgetViews", "WatchWidgets"],
      keychain: true,
      infoPlist: widgetInfoPlist(options, options.watchWidgetsName, { keychain: true }),
      platform: "watchos",
      deploymentTarget: options.watchWidgetsDeploymentTarget,
      parentSuffix: options.watchBundleSuffix,
      parentName: options.watchName,
    });
  }
  return specs;
}

function unique(list) {
  return Array.from(new Set(list));
}

module.exports = {
  resolveOptions,
  infoPlistKeys,
  ringInfoPlistKeys,
  liveActivityInfoPlistKeys,
  backgroundModes,
  appEntitlements,
  extensionEntitlements,
  baseExtensionPlist,
  extensionInfoPlist,
  contentExtensionInfoPlist,
  contentExtensionStoryboard,
  extensionSpecs,
  watchSpec,
  watchLocalizedInfoPlist,
  widgetLocalizedStrings,
  designWidgetLocalizedStrings,
  calendarWidgetLocalizedStrings,
  weatherWidgetLocalizedStrings,
  attentionWidgetLocalizedStrings,
  shortcutWidgetLocalizedStrings,
  devicesWidgetLocalizedStrings,
  iosWidgetLocalizedStrings,
  calendarUsageInfoPlist,
  infoPlistStringsFile,
  watchAssetContents,
  WATCH_ASSET_CATALOG,
  watchInfoPlist,
  watchEntitlements,
  widgetSpecs,
  widgetEntitlements,
  INTENT_ACTIVITY,
  APP_ICON_FILE,
  COMMUNICATION_ENTITLEMENT,
  APP_ATTEST_ENTITLEMENT,
  unique,
};
