/**
 * Third mode of the contract vectors: alarm notifications as the HUB's own code builds them (planning#1550). The buttons come
 * from `buildAlarmButtons` and `buildSnoozeButtons`, the push from `buildRelayPush`, which is given everything a typed action
 * would need. So what the push does NOT carry (the hub's address, a capability) is the hub's doing and not this script's.
 *
 *   HUB_DIR=<hub checkout> npx tsx --tsconfig <its tsconfig> modules/push-kit/scripts/generate-alarm-vectors.ts
 *
 * Sealed for the TEST-ONLY phone key of `generate-phone-style-vectors.ts`: run this again after that one. Writes only
 * `vector-alarm-*.json`.
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { pathToFileURL } from "node:url";

const hubDir = process.env.HUB_DIR;
if (!hubDir) throw new Error("HUB_DIR is required");
const outDir = path.resolve(
  path.dirname(process.argv[1] ?? ""),
  "../ios/Tests/Fixtures",
);
const KEY_FILE = "TEST-ONLY-keypair-phone.json";
const HUB = "https://hub.example.test";
const NOW = 1_790_000_000_000;

interface Mint {
  readonly actionId: string;
  readonly unlock?: unknown;
}
interface ButtonsModule {
  buildAlarmButtons(input: Record<string, unknown>): readonly unknown[];
  buildSnoozeButtons(input: Record<string, unknown>): readonly unknown[];
}
interface PushModule {
  buildRelayPush(
    input: Record<string, unknown>,
  ): Promise<{ payload: Record<string, unknown>; step: { name: string } }>;
}
const load = <T>(file: string): Promise<T> =>
  import(pathToFileURL(path.join(hubDir, file)).href);

const kinds: Record<string, Record<string, unknown>> = {
  triggered: {
    kind: "alarm-triggered",
    current: "away",
    bypassable: {
      ruleId: "r",
      ruleName: "Rule",
      inputDeviceId: 7,
      cameraId: 3,
      notedAt: NOW,
    },
    bypassDeviceName: "Hall window",
  },
  disarmed: { kind: "alarm-disarmed" },
  refused: {
    kind: "alarm-arm-refused",
    current: "disarmed",
    refusalId: "refusal",
  },
};

async function main(): Promise<void> {
  const buttons = await load<ButtonsModule>(
    "packages/addon-post-analysis/src/notification-center/action-buttons.ts",
  );
  const push = await load<PushModule>(
    "packages/system/src/builtins/personal-devices/push/push-payload.ts",
  );
  const key: { publicKeyJwk: string; keyFingerprint: string } = JSON.parse(
    fs.readFileSync(path.join(outDir, KEY_FILE), "utf8"),
  );
  const label = (mode: string): string => `Arm ${mode}`;
  for (const [name, about] of Object.entries(kinds)) {
    const mintUrl = (mint: Mint): string =>
      `${HUB}/addon/pipeline-analytics/action/${mint.actionId}${mint.unlock === undefined ? "-page" : ""}`;
    const alarm = buttons.buildAlarmButtons({
      panel: { deviceId: 9, availableModes: ["home", "away", "night"] },
      mintUrl,
      labels: {
        disarm: "Disarm",
        arm: label,
        armAnyway: "Arm anyway",
        bypassInput: "Exclude until disarm",
      },
      ...about,
    });
    const snooze = buttons.buildSnoozeButtons({
      rule: { id: "r", conditions: { systemEvent: { kinds: [about.kind] } } },
      mintUrl,
      label: (minutes: number) => `Mute ${minutes}`,
    });
    const notification = {
      title: "Alarm",
      body: "A message about the alarm",
      priority: 4,
      deviceId: 3,
      clickUrl: `${HUB}/viewer/alarm`,
      attachments: [{ mediaType: "image", url: `${HUB}/artifact/still.jpg` }],
      actions: [...alarm, ...snooze],
    };
    const typed = { hub: HUB, k: "TEST-ONLY-capability" };
    const built = await push.buildRelayPush({
      notification,
      publicKeyJwk: key.publicKeyJwk,
      keyFingerprint: key.keyFingerprint,
      threadId: "device-9",
      notificationId: "dlv_AbCdEfGhIjKlMnOpQrStUv",
      nowMs: NOW,
      typed,
    });
    const file = `vector-alarm-${name}.json`;
    const vector = {
      name: `alarm-${name}`,
      key: KEY_FILE,
      sealedForOtherKey: false,
      userInfo: built.payload,
    };
    fs.writeFileSync(
      path.join(outDir, file),
      `${JSON.stringify(vector, null, 2)}\n`,
    );
    console.log(`wrote ${file} (${built.step.name})`);
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
