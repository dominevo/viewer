// First run of the personal-device reporting: permissions, then what is sent (planning#946, planning#1098).
import { useViewerVisitPage } from "../../../../src/apps/use-viewer-visit";
import { useSetupPageUp } from "../../../../src/personal-device/setup-offer";
import { PersonalDeviceSetupScreen } from "../../../../src/screens/personal-device/PersonalDeviceSetupScreen";

export default function PersonalDeviceSetupRoute() {
  useViewerVisitPage();
  useSetupPageUp();
  return <PersonalDeviceSetupScreen />;
}
