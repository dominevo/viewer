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
    appGroup: props.appGroup || `group.${bundleIdentifier}`,
    keychainGroup: props.keychainGroup || `${bundleIdentifier}.pushkit`,
    servicePrefix: props.servicePrefix || "pushkit",
    databasePath: props.databasePath || "push-kit/notifications.db",
    darwinNotificationName: props.darwinNotificationName || `${bundleIdentifier}.push-kit.saved`,
    categoryId: props.categoryId || "push-kit-dynamic",
    communication: props.communication !== false,
    deploymentTarget: props.deploymentTarget || "15.1",
  };

  if (!options.appGroup.startsWith("group.")) throw new Error("push-kit: appGroup must start with `group.`");
  if (options.keychainGroup.includes("*")) throw new Error("push-kit: a wildcard keychain group is refused");
  if (options.databasePath.startsWith("/") || options.databasePath.split("/").includes("..")) {
    throw new Error("push-kit: databasePath must be relative to the app group container");
  }
  if (!/^[A-Za-z][A-Za-z0-9]*$/.test(options.extensionName)) {
    throw new Error("push-kit: extensionName must be a plain identifier");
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
    PushKitTeamId: options.teamId,
  };
}

const COMMUNICATION_ENTITLEMENT = "com.apple.developer.usernotifications.communication";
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
  return next;
}

function extensionEntitlements(options) {
  return {
    "com.apple.security.application-groups": [options.appGroup],
    "keychain-access-groups": [`$(AppIdentifierPrefix)${options.keychainGroup}`],
  };
}

function extensionInfoPlist(options) {
  return {
    CFBundleDevelopmentRegion: "$(DEVELOPMENT_LANGUAGE)",
    CFBundleDisplayName: options.extensionName,
    CFBundleExecutable: "$(EXECUTABLE_NAME)",
    CFBundleIdentifier: "$(PRODUCT_BUNDLE_IDENTIFIER)",
    CFBundleInfoDictionaryVersion: "6.0",
    CFBundleName: "$(PRODUCT_NAME)",
    CFBundlePackageType: "$(PRODUCT_BUNDLE_PACKAGE_TYPE)",
    CFBundleShortVersionString: "$(MARKETING_VERSION)",
    CFBundleVersion: "$(CURRENT_PROJECT_VERSION)",
    NSExtension: {
      NSExtensionPointIdentifier: "com.apple.usernotifications.service",
      NSExtensionPrincipalClass: "$(PRODUCT_MODULE_NAME).NotificationService",
    },
    // Same exception the app carries: a hub on the LAN is plain HTTP, and the
    // extension downloads its media from the hub that sent the notification.
    NSAppTransportSecurity: { NSAllowsLocalNetworking: true },
    ...(options.communication ? { NSUserActivityTypes: [INTENT_ACTIVITY] } : {}),
    ...infoPlistKeys(options),
  };
}

function unique(list) {
  return Array.from(new Set(list));
}

module.exports = {
  resolveOptions,
  infoPlistKeys,
  appEntitlements,
  extensionEntitlements,
  extensionInfoPlist,
  INTENT_ACTIVITY,
  COMMUNICATION_ENTITLEMENT,
  unique,
};
