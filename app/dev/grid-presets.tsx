// The grids list and editor drawn from fixtures (planning#1431), for screenshots: the same sign-in-free door as the
// design gallery (a development run, or a web export built with EXPO_PUBLIC_DESIGN_GALLERY=1); any other build
// redirects. `?view=list|editor|compact`. It reaches no hub.
import { Redirect, useLocalSearchParams } from "expo-router";
import { galleryOpenWithoutSignIn } from "../../src/gallery/gallery-exposure";
import { GridPresetsShotScreen, type GridShotView } from "../../src/widgets/grid-presets/fixtures/GridPresetsShotScreen";

function viewOf(value: string | undefined): GridShotView {
  return value === "editor" || value === "compact" ? value : "list";
}

export default function GridPresetsShotRoute() {
  const params = useLocalSearchParams<{ view?: string }>();
  const open = galleryOpenWithoutSignIn({
    dev: typeof __DEV__ !== "undefined" && __DEV__,
    flag: process.env.EXPO_PUBLIC_DESIGN_GALLERY,
  });
  if (!open) return <Redirect href="/" />;
  return <GridPresetsShotScreen view={viewOf(params.view)} />;
}
