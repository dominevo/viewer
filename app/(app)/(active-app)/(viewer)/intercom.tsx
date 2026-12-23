// The household walkie-talkie (planning#1305): groups and devices with hold-to-talk, and this device's do-not-disturb.
// When the hub declares Intercom as a bundle (`rn-plugin`), a link here opens that app instead (NativeAppLinkGate).
import { NativeAppLinkGate } from "../../../../src/apps/NativeAppLinkGate";
import { IntercomScreen } from "../../../../src/screens/IntercomScreen";

export default function IntercomRoute() {
  return (
    <NativeAppLinkGate appId="intercom">
      <IntercomScreen />
    </NativeAppLinkGate>
  );
}
