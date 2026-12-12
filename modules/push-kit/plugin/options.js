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
  };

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

/** App only: the switch `RingCallCenter` reads. Empty when the ring is off. */
function ringInfoPlistKeys(options) {
  if (!options.ring) return {};
  return { PushKitRingEnabled: true, PushKitRingCallerLabel: options.ringCallerLabel };
}

/** `UIBackgroundModes` with the call mode added when the ring is on; otherwise unchanged. */
function backgroundModes(existing, options) {
  const modes = existing || [];
  return options.ring ? unique([...modes, RING_BACKGROUND_MODE]) : modes;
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
    // Same exception the app carries: a hub on the LAN is plain HTTP, and an
    // extension calls the hub that sent the notification.
    NSAppTransportSecurity: { NSAllowsLocalNetworking: true },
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
  };
}

/**
 * The content extension answers for the kit's two categories only (with and without buttons). The default
 * content is hidden: the extension draws title, text and media itself.
 */
function contentExtensionInfoPlist(options) {
  return {
    ...baseExtensionPlist(options, options.contentExtensionName),
    NSExtension: {
      NSExtensionPointIdentifier: "com.apple.usernotifications.content-extension",
      NSExtensionPrincipalClass: "$(PRODUCT_MODULE_NAME).NotificationViewController",
      NSExtensionAttributes: {
        UNNotificationExtensionCategory: [options.categoryId, options.mediaCategoryId],
        UNNotificationExtensionDefaultContentHidden: true,
        UNNotificationExtensionUserInteractionEnabled: true,
        UNNotificationExtensionMediaPlayback: true,
        UNNotificationExtensionInitialContentSizeRatio: 0.2,
        UNNotificationExtensionOverridesDefaultTitle: false,
      },
    },
  };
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
      folders: ["Core", "ContentExtension"],
      infoPlist: contentExtensionInfoPlist(options),
    },
  ];
}

function unique(list) {
  return Array.from(new Set(list));
}

module.exports = {
  resolveOptions,
  infoPlistKeys,
  ringInfoPlistKeys,
  backgroundModes,
  appEntitlements,
  extensionEntitlements,
  extensionInfoPlist,
  contentExtensionInfoPlist,
  extensionSpecs,
  INTENT_ACTIVITY,
  COMMUNICATION_ENTITLEMENT,
  APP_ATTEST_ENTITLEMENT,
  unique,
};
