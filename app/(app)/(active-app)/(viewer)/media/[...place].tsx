// Every /media address without a file of its own (planning#1587). When the hub declares Media as a
// plugin app, MediaPluginGate has already opened it at that place; this renders only when the
// viewer's own Media pages are in use, and those have no such place.
import { Redirect } from "expo-router";

export default function MediaPlaceRoute() {
  return <Redirect href="/media" />;
}
