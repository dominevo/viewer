import type { ConfigContext, ExpoConfig } from "expo/config";

// Set APP_VARIANT in .env (development | preview | production)
const { name, bundleIdentifier, scheme } = require("./config-shared");
const { getWebMountPrefix } = require("./config-web-base.js");
const { ALTERNATE_ICONS } = require("./config-alternate-icons.js");
const { PERMISSION_TEXTS } = require("./config-permission-texts.js");


// Web mount prefix: "/" = standalone (app at root); "<base>/dominevo/" under
// EXPO_PUBLIC_WEB_BASE_PATH (External hub, HA ingress, the hub's /viewer). The SAME
// helper renders public/index.html and public/manifest.json, so what Expo
// serves under and what the manifest names cannot drift apart again.
const webMountPrefix: string = getWebMountPrefix();

const isProduction: boolean = process.env.APP_VARIANT === "production";

// The universal-link host of the Dominevo app: the hosted viewer PWA on Railway,
// which serves apple-app-site-association and assetlinks.json for it.
const LINK_HOST = "viewer.dominevo.app";

// The permission texts, English as the base (config-permission-texts.js also holds the Italian ones). A text is passed
// to EVERY plugin that writes its key: `@config-plugins/react-native-webrtc`, for one, replaces the plist value with
// its generic text unless given its own.
const USAGE: Record<string, string> = PERMISSION_TEXTS.en;
const MICROPHONE_USAGE = USAGE.NSMicrophoneUsageDescription;
const CAMERA_USAGE = USAGE.NSCameraUsageDescription;
const SPEECH_RECOGNITION_USAGE = USAGE.NSSpeechRecognitionUsageDescription;

// The four public values of the Android app entry in the push project (planning#1756): every installed app holds them,
// the key only names the project and is limited to the push services. Without them a doorbell call does not reach an
// Android phone, and nothing of Firebase starts. All four or none.
const ANDROID_PUSH_FIREBASE = {
  projectId: "zentik-74748",
  applicationId: "1:397817373173:android:671b60344ccaab94b180bc",
  apiKey: "AIzaSyAvXIfU5UulJpbFuWe5mGNuoxssIJTMnS4",
  senderId: "397817373173",
};

// No screen asks for the photo library, but linked libraries (expo-image, expo-file-system, react-native-video)
// reference its API, and Apple refuses a build without the read text (ITMS-90683, planning#1497). The add text
// is needed by "Save Image" in the share sheet.
const PHOTO_LIBRARY_USAGE = USAGE.NSPhotoLibraryUsageDescription;
const PHOTO_LIBRARY_ADD_USAGE = USAGE.NSPhotoLibraryAddUsageDescription;

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name,
  slug: "dominevo",
  // ONE source of truth for the app version: package.json. It used to be
  // duplicated here, and on 2026-07-29 the two silently diverged — four OTA
  // bumps (v1.0.200 → v1.0.203) moved package.json and left this literal at
  // 1.0.199, so every published bundle reported a version four releases old
  // and the app looked stale when it was current. A second copy of a value is
  // a second thing that can be wrong; there is now only one.
  version: require("./package.json").version,
  // Deliberately NOT derived: `runtimeVersion` is the OTA compatibility pin and
  // must stay FIXED across OTA bumps (it moves only on a native release).
  runtimeVersion: "0.1.261",
  orientation: "default",
  // The PNG stays the web/Android launcher source; iOS takes the Icon Composer
  // bundle through `ios.icon`.
  icon: "./assets/images/icon.png",
  scheme,
  userInterfaceStyle: "automatic",
  // One InfoPlist.strings per language. Under `ios`, or Android would get them as string resources. English is listed
  // too: with an Italian folder alone, iOS could pick Italian for a phone in English.
  locales: { en: { ios: PERMISSION_TEXTS.en }, it: { ios: PERMISSION_TEXTS.it } },
  ios: {
    supportsTablet: true,
    bitcode: false,
    bundleIdentifier,
    icon: "./app.icon",
    appleTeamId: process.env.EXPO_APPLE_TEAM_ID ?? "C3F24V5NS5",
    buildNumber: "118",
    associatedDomains: [`applinks:${LINK_HOST}`],
    entitlements: {
      // No "com.apple.developer.networking.wifi-info": the App ID lacks Access Wi-Fi Information, and a
      // profile without it fails signing. Until the operator enables it, iOS reports no Wi-Fi name (planning#946).
    },
    infoPlist: {
      // The status bar is decided by the screen's view controller
      // (react-native-screens `statusBarHidden` / `statusBarStyle`). Expo's
      // default is `false`, which routes React Native's `<StatusBar>` through
      // the app-level `UIApplication` setters — and an app built with the
      // iOS 27 SDK gets NO-OP versions of those (RCTStatusBarManager.mm), so
      // the bar stayed on screen over the grid and the camera fill mode.
      UIViewControllerBasedStatusBarAppearance: true,
      // `location`: the significant-location-change relaunch of personal-device reporting (planning#946).
      UIBackgroundModes: ["audio", "location"],
      ITSAppUsesNonExemptEncryption: false,
      // The grid embed runs in a WKWebView; talk-back captures the mic via
      // getUserMedia inside the WebView, which requires this usage string.
      NSMicrophoneUsageDescription: MICROPHONE_USAGE,
      NSSpeechRecognitionUsageDescription: SPEECH_RECOGNITION_USAGE,
      NSPhotoLibraryUsageDescription: PHOTO_LIBRARY_USAGE,
      NSPhotoLibraryAddUsageDescription: PHOTO_LIBRARY_ADD_USAGE,
      NSLocalNetworkUsageDescription: USAGE.NSLocalNetworkUsageDescription,
      // The hub advertises `_dominevo._tcp`; iOS answers a Bonjour browse only
      // for the types declared here.
      NSBonjourServices: ["_dominevo._tcp"],
      NSAppTransportSecurity: {
        // LAN HTTP sibling (Network → Local access). Remove when a
        // publicly-trusted LAN name ships (option D).
        NSAllowsLocalNetworking: true,
        // A private mesh (100.64.0.0/10) is not local to iOS, which refuses plain
        // HTTP there; the mesh itself encrypts it. Ranges are read from iOS 17.
        // The two extensions carry the same (`modules/push-kit/plugin/options.js`).
        NSExceptionDomains: { "100.64.0.0/10": { NSExceptionAllowsInsecureHTTPLoads: true } },
      },
    },
  },
  android: {
    adaptiveIcon: {
      backgroundColor: "#f5f5f4",
      foregroundImage: "./assets/images/android-icon-foreground.png",
      backgroundImage: "./assets/images/android-icon-background.png",
      monochromeImage: "./assets/images/android-icon-monochrome.png",
    },
    predictiveBackGestureEnabled: false,
    permissions: [
      "android.permission.ACCESS_NETWORK_STATE",
      // LAN hub discovery (mDNS): the zeroconf module needs to hold a
      // multicast lock while it browses.
      "android.permission.ACCESS_WIFI_STATE",
      "android.permission.CHANGE_WIFI_MULTICAST_STATE",
      // Android 17+ (API 37) gates LAN access behind this; older builds ignore it.
      "android.permission.ACCESS_LOCAL_NETWORK",
      "android.permission.CAMERA",
      "android.permission.INTERNET",
      "android.permission.MODIFY_AUDIO_SETTINGS",
      "android.permission.RECORD_AUDIO",
      "android.permission.SYSTEM_ALERT_WINDOW",
      "android.permission.WAKE_LOCK",
      "android.permission.BLUETOOTH",
      // Personal-device reporting (planning#946): position, in the background when the user allows it, and the
      // step counter. The Wi-Fi name rides on location.
      "android.permission.ACCESS_COARSE_LOCATION",
      "android.permission.ACCESS_FINE_LOCATION",
      "android.permission.ACCESS_BACKGROUND_LOCATION",
      "android.permission.ACTIVITY_RECOGNITION",
    ],
    package: bundleIdentifier,
    versionCode: 117,
    intentFilters: [
      {
        action: "VIEW",
        autoVerify: true,
        data: [
          {
            scheme: "https",
            host: LINK_HOST,
            pathPrefix: "/",
          },
        ],
        category: ["BROWSABLE", "DEFAULT"],
      },
    ],
  },
  web: {
    // The browser/PWA name. Native keeps `name` (Dominevo); the web shell and
    // manifest spell this literally too (public/*.template.*).
    name: "Dominevo",
    shortName: "Dominevo",
    output: "single",
    favicon: "./assets/images/favicon.png",
  },
  plugins: [
    ["expo-router", { asyncRoutes: { web: true, default: false } }],
    "expo-dev-client",
    [
      "expo-splash-screen",
      {
        image: "./assets/images/splash-icon.png",
        imageWidth: 200,
        resizeMode: "contain",
        backgroundColor: "#f5f5f4",
        dark: {
          image: "./assets/images/splash-icon-dark.png",
          backgroundColor: "#1c1917",
        },
      },
    ],
    "react-native-video",
    ["@config-plugins/react-native-webrtc", { cameraPermission: CAMERA_USAGE, microphonePermission: MICROPHONE_USAGE }],
    // Speaking exercises of apps (planning#1466). Android: RECORD_AUDIO (already declared) and the recognizer
    // package visibility `<queries>`; iOS: the two texts above, passed so no default can win.
    [
      "expo-speech-recognition",
      { microphonePermission: MICROPHONE_USAGE, speechRecognitionPermission: SPEECH_RECOGNITION_USAGE },
    ],
    "expo-pip",
    // SDK 56: modules with config plugins must be listed explicitly
    // (autolinking no longer auto-applies them during prebuild).
    "expo-font",
    "expo-image",
    "expo-localization",
    // Push entitlement (`aps-environment`). It only signs when the App ID has the
    // Push Notifications capability enabled. No `remote-notification` background
    // mode: this step shows notifications only.
    "expo-notifications",
    ["expo-secure-store", { faceIDPermission: USAGE.NSFaceIDUsageDescription }],
    // QR scanner for the device-enrollment code (D855); no microphone.
    [
      "expo-camera",
      {
        cameraPermission: CAMERA_USAGE,
        microphonePermission: false,
        recordAudioAndroid: false,
      },
    ],
    // Personal-device reporting (planning#946). The setup asks "While using" and then "Always"; the phone's own
    // permission alone decides what is sent (planning#1317): "Always" also with the app closed, through low-power
    // movement updates and place regions, which need the iOS location background mode and the Android background
    // permission. The app only reports the phone's own position to the user's own hub.
    [
      "expo-location",
      {
        isIosBackgroundLocationEnabled: true,
        isAndroidBackgroundLocationEnabled: true,
        isAndroidForegroundServiceEnabled: false,
        locationAlwaysAndWhenInUsePermission: USAGE.NSLocationAlwaysAndWhenInUseUsageDescription,
        locationAlwaysPermission: USAGE.NSLocationAlwaysUsageDescription,
        locationWhenInUsePermission: USAGE.NSLocationWhenInUseUsageDescription,
      },
    ],
    "expo-task-manager",
    [
      "expo-sensors",
      {
        motionPermission: USAGE.NSMotionUsageDescription,
      },
    ],
    "expo-sharing",
    "expo-sqlite",
    "expo-status-bar",
    "expo-web-browser",
    "./plugins/withAudioSessionControl",
    "./plugins/withNativeLogCapture",
    // Notification service extension + the shared App Group / keychain group
    // (planning#957). Per variant: `group.<bundle id>` and `<bundle id>.pushkit`.
    [
      "./modules/push-kit/plugin",
      {
        appGroup: `group.${bundleIdentifier}`,
        keychainGroup: `${bundleIdentifier}.pushkit`,
        servicePrefix: "dominevo-push",
        databasePath: "push-kit/notifications.db",
        darwinNotificationName: `${bundleIdentifier}.push-kit.saved`,
        categoryId: "dominevo-dynamic",
        // The relay accepts TestFlight / store attestations only (planning#957).
        appAttestEnvironment: "production",
        androidFirebase: ANDROID_PUSH_FIREBASE,
        // A doorbell press rings as a system call (planning#972): call-push registration and the `voip` background
        // mode. Every call push is reported to the system as a call, so only a real ring is ever sent on that class.
        ring: true,
        // The household walkie-talkie (planning#1305): a wake is a call push reported by the ring registry, so it
        // needs no capability of its own (no Push to Talk) and the `.dev` variant carries it too.
        walkie: true,
        // The watchOS app `<bundle id>.watchkitapp` (planning#1242): its App ID and profile exist only for the production bundle id, not the `.dev` variant.
        watch: !bundleIdentifier.endsWith(".dev"),
        // The WidgetKit extensions `<bundle id>.widgets` and `<bundle id>.watchkitapp.widgets` (planning#1242 S3): same gate, their App IDs exist only for the production bundle id.
        widgets: !bundleIdentifier.endsWith(".dev"),
        watchWidgets: !bundleIdentifier.endsWith(".dev"),
      },
    ],
    // The system share sheet as an entry (planning#1264): an iOS Share Extension (bundle id `<bundle id>.ShareTarget`,
    // the push kit's App Group) and Android ACTION_SEND / ACTION_SEND_MULTIPLE for any file. It opens `<scheme>://share`.
    ["./modules/push-kit/plugin/share", { appGroup: `group.${bundleIdentifier}`, scheme }],
    // LAN HTTP. Not `android.usesCleartextTraffic` — that key is not on
    // ExpoConfig.Android and fails `tsc --noEmit` (viewer CI typecheck).
    "./plugins/withCleartextTraffic",
    // Release signing from the CI environment; a no-op without ANDROID_KEYSTORE_PATH (planning#1203).
    "./plugins/withAndroidReleaseSigning",
    // One update scope for the EAS server and every hub (planning#821).
    "./plugins/withFixedUpdatesScopeKey",
    // Alternate launcher icons (iOS + Android); the list lives in
    // config-alternate-icons.js, the runtime switch in src/lib/app-icon.ts.
    [
      "expo-alternate-app-icons",
      ALTERNATE_ICONS.map(
        (icon: { name: string; file: string; background: string }) => ({
          name: icon.name,
          ios: `./assets/alternate-icons/${icon.file}`,
          android: {
            foregroundImage: `./assets/alternate-icons/${icon.file}`,
            backgroundColor: icon.background,
          },
        }),
      ),
    ],
  ],
  experiments: {
    typedRoutes: true,
    reactCompiler: true,
    // baseUrl: when set, app and assets are served under this path (e.g. External hub plugin or subfolder)
    ...(webMountPrefix !== "/"
      ? { baseUrl: webMountPrefix.replace(/\/$/, "") }
      : {}),
  },
  extra: {
    // Router root MUST stay pinned to ./app: expo prefers `src/app` when it
    // exists, and our src/ (ex-srcV2) ships a NON-route `src/app` module dir
    // (ServerProvider etc.) — without this pin the route tree silently becomes
    // src/app and every screen 404s to Unmatched Route (OTA 1.0.154/155 bug).
    router: { root: "app" },
    eas: {
      projectId: "b40de197-0a02-43f3-b141-3cf49c54e750",
    },
  },
  updates: {
    url: "https://u.expo.dev/b40de197-0a02-43f3-b141-3cf49c54e750",
    // Updates served by the hub (planning#821). Production builds only: a dev or
    // preview build keeps taking UNSIGNED updates from its own channel.
    //
    // - Code signing: the binary refuses any update not signed with the key whose
    //   PUBLIC certificate is embedded here. EVERY update for this runtime, from
    //   EAS or from a hub, must be signed (`ota-release.yml` does it). The private
    //   key lives only in the `ota-signing` GitHub environment.
    // - disableAntiBrickingMeasures: required by
    //   `Updates.setUpdateURLAndRequestHeadersOverride`, which the app
    //   calls at launch to take updates from its active hub. Brick risk and the way back to EAS:
    //   docs/hub-ota.md (patches/expo-updates+*.patch keeps the embedded bundle
    //   as the floor even with an override set).
    ...(isProduction
      ? {
          codeSigningCertificate: "./certs/certificate.pem",
          codeSigningMetadata: { keyid: "main", alg: "rsa-v1_5-sha256" },
          disableAntiBrickingMeasures: true,
          // EAS injected the channel from eas.json; without EAS Build it is set here.
          requestHeaders: { "expo-channel-name": "production" },
        }
      : {}),
  },
  // The new Expo organization for the Dominevo app (planning#757).
  owner: "dominevo",
});
