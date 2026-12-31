"use strict";

const { AndroidConfig, withStringsXml } = require("expo/config-plugins");

const NAMES = {
  projectId: "dominevo_firebase_project_id",
  applicationId: "dominevo_firebase_application_id",
  apiKey: "dominevo_firebase_api_key",
  senderId: "dominevo_firebase_sender_id",
};

/** `[name, value]` of the string resources: none while every value is empty, an error when only some are. */
function androidFirebaseStrings(values = {}) {
  const missing = Object.keys(NAMES).filter((key) => !values[key]);
  if (missing.length === Object.keys(NAMES).length) return [];
  if (missing.length > 0) throw new Error(`push-kit: androidFirebase lacks ${missing.join(", ")}`);
  return Object.entries(NAMES).map(([key, name]) => [name, values[key]]);
}

/** The Android app's Firebase values (planning#1756), read by the call pushes. No `google-services` file or plugin. */
function withAndroidFirebase(config, values) {
  const strings = androidFirebaseStrings(values);
  if (strings.length === 0) return config;
  return withStringsXml(config, (cfg) => {
    cfg.modResults = AndroidConfig.Strings.setStringItem(
      strings.map(([name, value]) => ({ _: value, $: { name, translatable: "false" } })),
      cfg.modResults,
    );
    return cfg;
  });
}

module.exports = { androidFirebaseStrings, withAndroidFirebase };
