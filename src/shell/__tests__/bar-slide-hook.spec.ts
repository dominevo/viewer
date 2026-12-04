/**
 * @vitest-environment jsdom
 *
 * The slide-out ends on a callback that lands later. It must unmount the bar only if the bar
 * is still unwanted when it lands.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, cleanup, renderHook } from "@testing-library/react";

import {
  deferTimingCallbacks,
  flushTimingCallbacks,
} from "../../testing/native-stubs/reanimated.js";
import { useBarSlide } from "../bar-slide.js";

beforeEach(() => deferTimingCallbacks(true));
afterEach(() => {
  deferTimingCallbacks(false);
  cleanup();
});

function mount(initial: boolean) {
  return renderHook(({ visible }) => useBarSlide(visible, 80), {
    initialProps: { visible: initial },
  });
}

describe("the bar's slide-out", () => {
  it("stays mounted while sliding out, and unmounts when the slide ends", () => {
    const view = mount(true);
    view.rerender({ visible: false });
    expect(view.result.current.rendered).toBe(true);
    act(() => flushTimingCallbacks());
    expect(view.result.current.rendered).toBe(false);
  });

  it("a slide-out that ends after the bar is wanted again does not unmount it", () => {
    const view = mount(true);
    view.rerender({ visible: false });
    view.rerender({ visible: true });
    act(() => flushTimingCallbacks());
    expect(view.result.current.rendered).toBe(true);
  });
});
