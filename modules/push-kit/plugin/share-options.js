"use strict";

const { baseExtensionPlist, resolveOptions } = require("./options");

const SHARE_EXTENSION_NAME = "ShareTarget";
const SHARE_BUNDLE_SUFFIX = "ShareTarget";
/** Most attachments one share carries. */
const MAX_ATTACHMENTS = 20;

/**
 * The share target's options: the push kit's (it reuses the App Group and the signing team) plus the URL scheme
 * the extension opens the app on. The scheme is the variant's own (`dominevo`, `dominevo.dev`).
 */
function resolveShareOptions(expoConfig, props = {}) {
  const options = resolveOptions(expoConfig, props);
  const scheme = props.scheme || (typeof expoConfig.scheme === "string" ? expoConfig.scheme : undefined);
  if (!scheme || !/^[a-z][a-z0-9+.-]*$/i.test(scheme)) {
    throw new Error("share-target: set the `scheme` prop or the app `scheme` (a plain URL scheme)");
  }
  return { ...options, scheme };
}

/** Any file, image or movie, any count up to the limit: not `TRUEPREDICATE`, which the store refuses. */
function activationRule() {
  return {
    NSExtensionActivationSupportsAttachmentsWithMaxCount: MAX_ATTACHMENTS,
    NSExtensionActivationSupportsFileWithMaxCount: MAX_ATTACHMENTS,
    NSExtensionActivationSupportsImageWithMaxCount: MAX_ATTACHMENTS,
    NSExtensionActivationSupportsMovieWithMaxCount: MAX_ATTACHMENTS,
  };
}

function shareInfoPlist(options) {
  return {
    ...baseExtensionPlist(options, "Dominevo"),
    ShareTargetScheme: options.scheme,
    NSExtension: {
      NSExtensionPointIdentifier: "com.apple.share-services",
      NSExtensionPrincipalClass: "$(PRODUCT_MODULE_NAME).ShareViewController",
      NSExtensionAttributes: { NSExtensionActivationRule: activationRule() },
    },
  };
}

/** The extension writes into the App Group and nothing else: no keychain group (the App ID needs only the group). */
function shareEntitlements(options) {
  return { "com.apple.security.application-groups": [options.appGroup] };
}

function shareSpec(options) {
  return {
    name: SHARE_EXTENSION_NAME,
    bundleSuffix: SHARE_BUNDLE_SUFFIX,
    folders: ["ShareExtension"],
    infoPlist: shareInfoPlist(options),
  };
}

module.exports = {
  SHARE_EXTENSION_NAME,
  SHARE_BUNDLE_SUFFIX,
  resolveShareOptions,
  activationRule,
  shareInfoPlist,
  shareEntitlements,
  shareSpec,
};
