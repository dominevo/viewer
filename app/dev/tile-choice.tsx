// The device page's Tile section drawn from fixtures (planning#1420), for screenshots: the same sign-in-free door as
// the design gallery (a development run, or a web export built with EXPO_PUBLIC_DESIGN_GALLERY=1); any other build
// redirects. `?width=<px>` pins the page's width. It reaches no hub.
import { Redirect, useLocalSearchParams } from "expo-router";
import { galleryOpenWithoutSignIn } from "../../src/gallery/gallery-exposure";
import { TileChoiceShotScreen } from "../../src/device-tile-choice/fixtures/TileChoiceShotScreen";

function widthOf(value: string | undefined): number | null {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export default function TileChoiceShotRoute() {
  const params = useLocalSearchParams<{ width?: string }>();
  const open = galleryOpenWithoutSignIn({
    dev: typeof __DEV__ !== "undefined" && __DEV__,
    flag: process.env.EXPO_PUBLIC_DESIGN_GALLERY,
  });
  if (!open) return <Redirect href="/" />;
  return <TileChoiceShotScreen width={widthOf(params.width)} />;
}
