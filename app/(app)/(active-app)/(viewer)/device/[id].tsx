// A device's detail, in a sheet over the screen it was opened from (a bottom
// sheet on the phone, a centred dialog on the web — `DeviceDetailScreen`).
// Reached with `router.push('/device/<id>')` from an accessory row. The route
// is a transparent modal, so the screen underneath stays drawn. The sheet
// itself is `DeviceCardSheetHost`, beside the navigator: this route only
// presents it, and leaving the route parks the document instead of destroying
// it. router.back() closes it.
import { useEffect, useRef } from "react";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { parseDeviceConfirm } from "../../../../../src/device-embed/device-confirm";
import { armDeviceCardConfirm, parkDeviceCard, presentDeviceCard } from "../../../../../src/device-embed/device-card-session";

function param(value: string | string[] | undefined): string {
  return typeof value === "string" ? value : "";
}

export default function DeviceRoute() {
  const { id, name, type, confirm } = useLocalSearchParams<{ id: string; name?: string; type?: string; confirm?: string }>();
  const router = useRouter();
  const deviceId = Number(id);
  const known = Number.isFinite(deviceId) && deviceId > 0;
  useEffect(() => {
    if (!known) return;
    presentDeviceCard({ deviceId, deviceName: param(name), deviceType: param(type) });
    return () => parkDeviceCard();
  }, [deviceId, known, name, type]);
  // One arming per link: the param is consumed as soon as it is armed, so a re-render, a reload of the route or a changed name
  // never arms it again, and a second link to this mounted route (the param appears again) arms a fresh prompt.
  useEffect(() => {
    if (!known || confirm === undefined) return;
    const word = parseDeviceConfirm(param(confirm));
    if (word !== null) armDeviceCardConfirm(deviceId, word);
    router.setParams({ confirm: undefined });
  }, [confirm, deviceId, known, router]);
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
