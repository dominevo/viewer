// The widget designer drawn from fixtures (planning#1617), for screenshots: the same sign-in-free door as the design
// gallery (a development run, or a web export built with EXPO_PUBLIC_DESIGN_GALLERY=1); any other build redirects.
// `?view=<one of DESIGNER_SHOT_VIEWS>`. It reaches no hub.
import { Redirect, useLocalSearchParams } from "expo-router";
import { galleryOpenWithoutSignIn } from "../../src/gallery/gallery-exposure";
import { DESIGNER_SHOT_VIEWS, WidgetDesignerShotScreen } from "../../src/widgets/designer/fixtures/WidgetDesignerShotScreen";

export default function WidgetDesignerShotRoute() {
  const params = useLocalSearchParams<{ view?: string }>();
  const open = galleryOpenWithoutSignIn({
    dev: typeof __DEV__ !== "undefined" && __DEV__,
    flag: process.env.EXPO_PUBLIC_DESIGN_GALLERY,
  });
  if (!open) return <Redirect href="/" />;
  return <WidgetDesignerShotScreen view={DESIGNER_SHOT_VIEWS.find((v) => v === params.view) ?? "devices"} />;
}
