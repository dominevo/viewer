// The unconfirmed-detection surfaces (planning#1377) drawn from fixtures, for screenshots: the same sign-in-free door
// as the design gallery (a development run, or a web export built with EXPO_PUBLIC_DESIGN_GALLERY=1); any other build
// redirects. `?view=timeline|filter|detail|library&on=1&admin=1&origin=<url>`. It reaches no hub.
import { Redirect, useLocalSearchParams } from "expo-router";
import { galleryOpenWithoutSignIn } from "../../src/gallery/gallery-exposure";
import { UnconfirmedShotScreen, type UnconfirmedShotView } from "../../src/components/events/fixtures/UnconfirmedShotScreen";

const VIEWS: readonly UnconfirmedShotView[] = ["timeline", "filter", "detail", "library"];

export default function UnconfirmedShotRoute() {
  const params = useLocalSearchParams<{ view?: string; on?: string; admin?: string; origin?: string }>();
  const open = galleryOpenWithoutSignIn({
    dev: typeof __DEV__ !== "undefined" && __DEV__,
    flag: process.env.EXPO_PUBLIC_DESIGN_GALLERY,
  });
  if (!open) return <Redirect href="/" />;
  const view = VIEWS.find((v) => v === params.view) ?? "timeline";
  return <UnconfirmedShotScreen view={view} on={params.on === "1"} admin={params.admin === "1"} origin={params.origin ?? "http://127.0.0.1:8799"} />;
}
