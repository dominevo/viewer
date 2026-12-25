// The app's own device page over invented devices (planning#1422), for screenshots: the same sign-in-free door as the
// design gallery (a development run, or a web export built with EXPO_PUBLIC_DESIGN_GALLERY=1); any other build redirects.
// `?sample=<name>` picks the device, `?width=<px>` pins the page's width, `?reader=person` drops the administrator.
// It reaches no hub.
import { Redirect, useLocalSearchParams } from "expo-router";
import { galleryOpenWithoutSignIn } from "../../src/gallery/gallery-exposure";
import { DevicePageShotScreen } from "../../src/device-page/fixtures/DevicePageShotScreen";

function widthOf(value: string | undefined): number | null {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export default function DevicePageShotRoute() {
  const params = useLocalSearchParams<{ sample?: string; width?: string; reader?: string }>();
  const open = galleryOpenWithoutSignIn({
    dev: typeof __DEV__ !== "undefined" && __DEV__,
    flag: process.env.EXPO_PUBLIC_DESIGN_GALLERY,
  });
  if (!open) return <Redirect href="/" />;
  return <DevicePageShotScreen sample={params.sample ?? ""} width={widthOf(params.width)} admin={params.reader !== "person"} />;
}
