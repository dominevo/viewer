// One camera's page in Alerts, stacked over the tabs so Back returns to the list. The frame draws
// the inner top bar and keeps the bottom bar, with Alerts lit.
import { useLocalSearchParams } from "expo-router";
import { CameraAlertsScreen } from "../../../../../src/screens/alerts/CameraAlertsScreen";

export default function CameraAlertsRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <CameraAlertsScreen deviceId={Number(id)} />;
}
