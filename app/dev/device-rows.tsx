// The camera Devices panel's Row drawn from fixtures (planning#1422), for screenshots: the same sign-in-free door as
// the design gallery (a development run, or a web export built with EXPO_PUBLIC_DESIGN_GALLERY=1); any other build
// redirects. `?width=<px>` pins the list's width; `?state=pending` draws the placeholders; `?set=phone` draws the
// kinds a phone list meets and `?set=units` the rows made of the hub's units, both in Italian. It reaches no hub.
import { Redirect, useLocalSearchParams } from "expo-router";
import { galleryOpenWithoutSignIn } from "../../src/gallery/gallery-exposure";
import { DeviceRowsShotScreen } from "../../src/device-levels/fixtures/DeviceRowsShotScreen";

function widthOf(value: string | undefined): number | null {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export default function DeviceRowsShotRoute() {
  const params = useLocalSearchParams<{ width?: string; state?: string; set?: string }>();
  const open = galleryOpenWithoutSignIn({
    dev: typeof __DEV__ !== "undefined" && __DEV__,
    flag: process.env.EXPO_PUBLIC_DESIGN_GALLERY,
  });
  if (!open) return <Redirect href="/" />;
  return (
    <DeviceRowsShotScreen
      width={widthOf(params.width)}
      pending={params.state === "pending"}
      set={params.set === "phone" || params.set === "units" ? params.set : "rows"}
    />
  );
}
