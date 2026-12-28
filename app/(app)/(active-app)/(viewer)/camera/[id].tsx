// Single-camera live detail. A stacked route in the (app) group, pushed OVER the
// tabs via the parent (app)/_layout.tsx Stack — reached with
// `router.push('/camera/<id>')` from the cameras list. Not a tab (not registered
// in TabsNavigator's TabList); router.back() pops back to the tabs.
import { Stack, useLocalSearchParams } from "expo-router";
import { useViewerVisitPage } from "../../../../../src/apps/use-viewer-visit";
import { BuiltInCameraMeasured } from "../../../../../src/camera-proof/CameraPageMeasured";
import { CameraProofScreen, useCameraProof } from "../../../../../src/camera-proof/CameraProofScreen";
import { CameraDetailScreen } from "../../../../../src/screens/CameraDetailScreen";

export default function CameraDetailRoute() {
  // Optional `at` (epoch ms): open the camera ALREADY seeked to a recorded
  // moment — the events page / reel "go to this moment" navigation carries it
  // (without it the screen always opened LIVE and the button felt broken).
  // `carried`: the instant came along from another camera, nobody asked for a recording of this one.
  const { id, at, carried } = useLocalSearchParams<{ id: string; at?: string; carried?: string }>();
  // An app of the shell may have opened this page, or the camera this one replaced.
  useViewerVisitPage();
  const deviceId = Number(id);
  const atMs = at !== undefined ? Number(at) : Number.NaN;
  const proof = useCameraProof();
  if (!Number.isFinite(deviceId)) return null;
  // NOT keyed by device id (D483): when only the params of this route change (`setParams`, a link to another camera while
  // one is up) the screen stays and swaps the camera in place, in one render-time block of `CameraDetailScreen` (search
  // `shownDeviceId`). Anything added there which describes THE CAMERA rather than THE SCREEN has to be reset in it.
  //
  // `router.replace('/camera/<id>')`, what a switch from inside the screen does, is NOT that case: the stack router makes a
  // new route with a new key, so this page is mounted again. Nothing of this page may assume it lives as long as a visit.
  return (
    <>
      <Stack.Screen
        options={{
          gestureEnabled: false,
          fullScreenGestureEnabled: false,
          // Contained-transparent from FIRST mount, never flipped later.
          // Changing `presentation` on an already-pushed native screen remounts
          // it and renegotiates WebRTC (operator-visible error, 2026-08-23), so
          // this value is FIXED here rather than derived from any screen state.
          // `transparentModal` would be a separate iOS UIViewController whose
          // root view eats every touch; contained stays IN the stack
          // (OverCurrentContext).
          presentation: "containedTransparentModal",
          animation: "slide_from_right",
          contentStyle: { backgroundColor: "transparent" },
        }}
      />
      {proof ? (
        <CameraProofScreen camera={{ deviceId, atMs: Number.isFinite(atMs) && atMs > 0 ? atMs : null, carried: carried !== undefined }} />
      ) : (
        <>
          <CameraDetailScreen
            deviceId={deviceId}
            initialSeekMs={Number.isFinite(atMs) && atMs > 0 ? atMs : undefined}
            seekIsCarried={carried !== undefined}
          />
          <BuiltInCameraMeasured deviceId={deviceId} />
        </>
      )}
    </>
  );
}
