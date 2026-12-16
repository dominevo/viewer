// Design gallery (planning#1208) for a signed-in administrator, in a build that does not open it to everyone.
// Inside the (app) group, so the sign-in guard and the connection come first; `/dev/gallery` sends a build
// without the open flag here. Reached by typing the address: nothing in the navigation links to it.
import { AdminRouteGate } from "../../../../src/navigation/AdminRouteGate";
import { DesignGalleryScreen } from "../../../../src/gallery/DesignGalleryScreen";

export default function DesignGalleryAdminRoute() {
  return (
    <AdminRouteGate>
      <DesignGalleryScreen />
    </AdminRouteGate>
  );
}
