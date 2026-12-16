// The shell's base screen: whichever child app is active. The Viewer is a route group (`(viewer)`, rendered by the Slot);
// a hub web app or a plugin app is a frame, drawn over it by AppFrames. Every page of the shell itself is a sibling
// screen of this one in the shell stack, pushed over it.
import { Slot } from "expo-router";
import { AppFrames } from "../../../src/apps/AppFrames";

export default function ActiveAppLayout() {
  return (
    <>
      <Slot />
      <AppFrames />
    </>
  );
}
