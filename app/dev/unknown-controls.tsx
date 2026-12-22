// The accessory controls with an UNKNOWN state next to a known one (planning#1465), for screenshots: the same
// sign-in-free door as the design gallery (a development run, or a web export built with
// EXPO_PUBLIC_DESIGN_GALLERY=1); any other build redirects. It reaches no hub.
import { Redirect } from "expo-router";
import { galleryOpenWithoutSignIn } from "../../src/gallery/gallery-exposure";
import { UnknownControlsShotScreen } from "../../src/components/camera/accessory-controls/fixtures/UnknownControlsShotScreen";

export default function UnknownControlsShotRoute() {
  const open = galleryOpenWithoutSignIn({
    dev: typeof __DEV__ !== "undefined" && __DEV__,
    flag: process.env.EXPO_PUBLIC_DESIGN_GALLERY,
  });
  if (!open) return <Redirect href="/" />;
  return <UnknownControlsShotScreen />;
}
