// A camera's device list in edit mode and its device sheet, from fixtures (planning#1543), for screenshots: the same sign-in-free door as
// the design gallery (a development run, or a web export built with EXPO_PUBLIC_DESIGN_GALLERY=1); any other build
// redirects. `?width=<px>` pins the page's width. It reaches no hub.
import { Redirect, useLocalSearchParams } from "expo-router";
import { galleryOpenWithoutSignIn } from "../../src/gallery/gallery-exposure";
import { OwnChoiceShotScreen } from "../../src/components/camera/accessory-panel/fixtures/OwnChoiceShotScreen";

function widthOf(value: string | undefined): number | null {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export default function OwnChoiceShotRoute() {
  const params = useLocalSearchParams<{ width?: string }>();
  const open = galleryOpenWithoutSignIn({
    dev: typeof __DEV__ !== "undefined" && __DEV__,
    flag: process.env.EXPO_PUBLIC_DESIGN_GALLERY,
  });
  if (!open) return <Redirect href="/" />;
  return <OwnChoiceShotScreen width={widthOf(params.width)} />;
}
