// The answered doorbell call (planning#972). `CallRouting` opens it
// after the user answered a ring; `id` is the camera, `callId` the hub's event
// id of the press. A link can open it as well, and then the microphone stays
// closed until the user taps it (`isAnsweredCall`). A SHELL route (a sibling of general-settings), pushed
// over whichever app is active — a framed app such as Notifications included — and
// sharing the one connection of the (app) layout.
import { Stack, useLocalSearchParams } from "expo-router";
import { CallScreen } from "../../../src/screens/CallScreen";

export default function CallRoute() {
  const { id, callId } = useLocalSearchParams<{ id: string; callId?: string }>();
  const deviceId = Number(id);
  if (!Number.isInteger(deviceId) || deviceId <= 0) return null;
  return (
    <>
      <Stack.Screen options={{ headerShown: false, gestureEnabled: false, animation: "fade" }} />
      <CallScreen deviceId={deviceId} callId={typeof callId === "string" && callId !== "" ? callId : undefined} />
    </>
  );
}
