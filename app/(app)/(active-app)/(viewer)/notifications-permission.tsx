// Pre-permission screen for notifications; opened from Settings → App → Notifications, or by an app (`useKitPushStatus`).
import { useViewerVisitPage } from "../../../../src/apps/use-viewer-visit";
import { NotificationsPermissionScreen } from "../../../../src/screens/NotificationsPermissionScreen";

export default function NotificationsPermissionRoute() {
  useViewerVisitPage();
  return <NotificationsPermissionScreen />;
}
