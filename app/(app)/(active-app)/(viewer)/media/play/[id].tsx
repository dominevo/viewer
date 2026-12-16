import { useLocalSearchParams } from "expo-router";
import { MediaPlayerScreen } from "../../../../../../src/media/MediaPlayerScreen";

export default function MediaPlayRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  // Keyed by item: the next episode replaces this route and must start a fresh player.
  return <MediaPlayerScreen key={id} itemId={id} />;
}
