import { describe, expect, it } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { patchGradle } = require("../../plugins/withAndroidReleaseSigning.js") as {
  patchGradle: (contents: string) => string;
};

const GENERATED = `android {
    signingConfigs {
        debug {
            storeFile file('debug.keystore')
        }
    }
    buildTypes {
        debug {
            signingConfig signingConfigs.debug
        }
        release {
            // Caution!
            signingConfig signingConfigs.debug
            minifyEnabled true
        }
    }
}
`;

describe("withAndroidReleaseSigning.patchGradle", () => {
  it("signs the release build type with an env-driven release config, debug stays on debug", () => {
    const out = patchGradle(GENERATED);
    expect(out).toContain("keyPassword System.getenv('ANDROID_KEY_PASSWORD')");
    const release = out.slice(out.indexOf("buildTypes"));
    expect(release).toMatch(/release \{[\s\S]*signingConfig signingConfigs\.release/);
    expect(release).toMatch(/debug \{\s*signingConfig signingConfigs\.debug/);
  });

  it("is idempotent", () => {
    const once = patchGradle(GENERATED);
    expect(patchGradle(once)).toBe(once);
  });

  it("refuses a gradle it no longer understands instead of shipping a debug-signed APK", () => {
    expect(() => patchGradle("android { }")).toThrow(/no signingConfigs/);
    expect(() => patchGradle(GENERATED.replace("release {\n            // Caution!\n            signingConfig signingConfigs.debug", "release {"))).toThrow(
      /does not use signingConfigs.debug/,
    );
  });
});
