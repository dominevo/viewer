/**
 * Custom entry point. Buffer polyfill runs here (require is available at entry).
 * getPolyfills runs before require exists → use index.js instead.
 */
// First: plugin bundles evaluate later and call ES2023 array methods Hermes lacks (planning#1058).
require("./src/lib/array-copy-polyfill");
if (typeof global.Buffer === "undefined") {
  global.Buffer = require("buffer").Buffer;
}
if (typeof globalThis.Buffer === "undefined") {
  globalThis.Buffer = global.Buffer;
}
// Defined at startup so the OS can wake the app for a position while it is closed (planning#946).
require("./src/personal-device/task");
require("expo-router/entry");
// After the router: on web its runtime has to load before React does. The one import of Cameras here (planning#909).
require("./src/cameras/contributions").registerCameraContributions();
