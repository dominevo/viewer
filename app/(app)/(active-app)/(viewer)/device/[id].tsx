// A device's detail, in a sheet over the screen it was opened from (a bottom
// sheet on the phone, a centred dialog on the web — `DeviceDetailScreen`).
// Reached with `router.push('/device/<id>')` from an accessory row. The route
// is a transparent modal, so the screen underneath stays drawn. The sheet
// itself is `DeviceCardSheetHost`, beside the navigator: this route only
// presents it, and leaving the route parks the document instead of destroying
// it. router.back() closes it.
import { useEffect, useRef } from "react";
import { Stack, useLocalSearchParams } from "expo-router";
import { parseDeviceConfirm } from "../../../../../src/device-embed/device-confirm";
import { parkDeviceCard, presentDeviceCard } from "../../../../../src/device-embed/device-card-session";

function param(value: string | string[] | undefined): string {
  return typeof value === "string" ? value : "";
}

export default function DeviceRoute() {
  const { id, name, type, confirm } = useLocalSearchParams<{ id: string; name?: string; type?: string; confirm?: string }>();
  // The link arms its prompt for this mount only: a re-run of the effect (name or type changing) never arms it again.
  const armed = useRef(false);
  const deviceId = Number(id);
  const known = Number.isFinite(deviceId) && deviceId > 0;
  useEffect(() => {
    if (!known) return;
    const word = armed.current ? null : parseDeviceConfirm(param(confirm));
    armed.current = true;
    presentDeviceCard({ deviceId, deviceName: param(name), deviceType: param(type), confirm: word });
    return () => parkDeviceCard();
  }, [confirm, deviceId, known, name, type]);
  if (!known) return null;
  return (
    <Stack.Screen
      options={{
        // Contained: stays IN the stack (OverCurrentContext) like camera/[id];
        // `transparentModal` would be a separate iOS view controller.
        presentation: "containedTransparentModal",
        animation: "none",
        gestureEnabled: false,
        contentStyle: { backgroundColor: "transparent" },
      }}
    />
  );
}
