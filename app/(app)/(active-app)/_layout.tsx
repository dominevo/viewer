// The shell's base screen: whichever child app is active. Today only the Viewer is a route group (`(viewer)`); a plugin
// app is a frame (C2). Every page of the shell itself (`../general-settings.tsx`, C3) is a sibling screen of this one,
// pushed over it in the shell stack.
import { Slot } from "expo-router";

export default function ActiveAppLayout() {
  return <Slot />;
}
