// The system share sheet's landing: `dominevo://share?inbox=<id>` (iOS share extension, Android share intent).
import { Redirect, useGlobalSearchParams, useRouter } from "expo-router";

import { VIEWER_HOME_ROUTE } from "../../../../src/apps/native-route";
import { isInboxId } from "../../../../src/share/share-manifest";
import { ShareSheet } from "../../../../src/share/ShareSheet";

export default function ShareScreen() {
  const { inbox } = useGlobalSearchParams<{ inbox?: string | string[] }>();
  const router = useRouter();
  const id = Array.isArray(inbox) ? inbox[0] : inbox;
  if (!isInboxId(id)) return <Redirect href={VIEWER_HOME_ROUTE} />;
  return <ShareSheet inboxId={id} onDone={() => router.replace(VIEWER_HOME_ROUTE)} />;
}
