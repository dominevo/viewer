/**
 * @vitest-environment jsdom
 *
 * A 401 on the hub-session exchange inside the admin frame (planning#1055): the page never bounces to
 * /login and never falls back to the manual login — it says the session expired and offers a reload.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, waitFor } from "@testing-library/react";
import React from "react";

import { setAdminFrameForTest } from "../../shell/admin-frame.js";
import { setTestPlatform } from "../../testing/platform-control.js";
import { mountScreen } from "../../testing/mount.js";
import { hubExchangeFailureAction } from "../hub-session-exchange.js";
import { HubSessionBootstrap, unauthenticatedGate } from "../HubSessionBootstrap.js";

const exchange = vi.hoisted(() => vi.fn());
vi.mock("../hub-session-exchange.js", async (orig) => ({
  ...(await orig<typeof import("../hub-session-exchange.js")>()),
  exchangeHubSession: exchange,
}));

const assign = vi.fn();
const reload = vi.fn();

beforeEach(() => {
  window.sessionStorage.clear();
  setAdminFrameForTest(false);
  setTestPlatform("web");
  exchange.mockReset();
  exchange.mockResolvedValue({ status: "unauthorized" });
  assign.mockReset();
  reload.mockReset();
  Object.defineProperty(window, "location", {
    configurable: true,
    value: { origin: "https://hub.test", pathname: "/viewer/dominevo/cameras", search: "", assign, reload },
  });
});
afterEach(() => {
  cleanup();
  setAdminFrameForTest(null);
});

function boot(): ReturnType<typeof mountScreen> {
  return mountScreen(
    React.createElement(HubSessionBootstrap, { fallback: React.createElement("div", { "data-testid": "manual-login" }) }),
  );
}

describe("hubExchangeFailureAction", () => {
  const base = { status: "unauthorized", standalone: false, bounced: false } as const;
  it("bounces a plain 401 outside the frame", () => {
    expect(hubExchangeFailureAction({ ...base, adminFrame: false })).toBe("bounce");
  });
  it("says expired for every failure in the frame, never bounce or manual", () => {
    for (const status of ["unauthorized", "network", "error"]) {
      expect(hubExchangeFailureAction({ ...base, status, adminFrame: true })).toBe("expired");
    }
  });
});

describe("HubSessionBootstrap in the admin frame", () => {
  it("a 401 renders the expired state and never bounces", async () => {
    setAdminFrameForTest(true);
    const view = boot();
    await waitFor(() => expect(view.getByTestId("admin-frame-session-expired")).toBeTruthy());
    expect(view.queryByTestId("manual-login")).toBeNull();
    expect(assign).not.toHaveBeenCalled();
    expect(window.sessionStorage.getItem("v2.hubLoginBounced")).toBeNull();
  });

  it("the button reloads the top window, falling back to this page", async () => {
    setAdminFrameForTest(true);
    const topReload = vi.fn();
    Object.defineProperty(window, "top", { configurable: true, value: { location: { reload: topReload } } });
    const view = boot();
    await waitFor(() => view.getByTestId("admin-frame-reload"));
    fireEvent.click(view.getByTestId("admin-frame-reload"));
    expect(topReload).toHaveBeenCalledTimes(1);
    expect(reload).not.toHaveBeenCalled();

    Object.defineProperty(window, "top", {
      configurable: true,
      value: {
        get location(): never {
          throw new Error("cross-origin");
        },
      },
    });
    fireEvent.click(view.getByTestId("admin-frame-reload"));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("outside the frame the same 401 still bounces to the hub login", async () => {
    boot();
    await waitFor(() => expect(assign).toHaveBeenCalledTimes(1));
  });
});

describe("unauthenticatedGate (also reached when the renewer signed the session out)", () => {
  it("the exchange when the origin can serve it, in or out of the frame", () => {
    expect(unauthenticatedGate({ adminFrame: true, canReuse: true })).toBe("bootstrap");
    expect(unauthenticatedGate({ adminFrame: false, canReuse: true })).toBe("bootstrap");
  });
  it("in the frame, never the login: session expired", () => {
    expect(unauthenticatedGate({ adminFrame: true, canReuse: false })).toBe("expired");
  });
  it("outside the frame the login stays", () => {
    expect(unauthenticatedGate({ adminFrame: false, canReuse: false })).toBe("login");
  });
});

describe("the root gate", () => {
  it("renders SessionExpired in the frame when no hub-served session can be exchanged", async () => {
    setAdminFrameForTest(true);
    // An origin that is not a hub's viewer mount: the exchange cannot run.
    Object.defineProperty(window, "location", {
      configurable: true,
      value: { origin: "https://other.test", pathname: "/", search: "", assign, reload },
    });
    const { default: Index } = await import("../../../app/index.js");
    const view = mountScreen(React.createElement(Index));
    await waitFor(() => expect(view.getByTestId("admin-frame-session-expired")).toBeTruthy());
    expect(exchange).not.toHaveBeenCalled();
  });
});

describe("a cold framed load with no session (the redirect drops the query)", () => {
  it("still reaches the gate as the admin frame: SessionExpired, not the login", async () => {
    Object.defineProperty(window, "top", { configurable: true, get: () => ({}) });
    // Boot: the page opens at /viewer/dominevo/cameras?frame=admin on an origin that cannot exchange.
    Object.defineProperty(window, "location", {
      configurable: true,
      value: { origin: "https://other.test", pathname: "/viewer/dominevo/cameras", search: "?frame=admin", assign, reload },
    });
    setAdminFrameForTest(null);
    // The (app) layout's <Redirect href="/" /> lands on the gate with the query gone.
    Object.defineProperty(window, "location", {
      configurable: true,
      value: { origin: "https://other.test", pathname: "/", search: "", assign, reload },
    });
    const { default: Index } = await import("../../../app/index.js");
    const view = mountScreen(React.createElement(Index));
    await waitFor(() => expect(view.getByTestId("admin-frame-session-expired")).toBeTruthy());
    Object.defineProperty(window, "top", { configurable: true, get: () => window.self });
  });
});

describe("an installed web app (standalone) never bounces to the hub login", () => {
  afterEach(() => {
    Reflect.deleteProperty(window, "matchMedia");
  });
  it("a 401 shows the manual login and never calls location.assign", async () => {
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      value: (q: string) => ({ matches: q === "(display-mode: standalone)" }),
    });
    const view = boot();
    await waitFor(() => expect(view.getByTestId("manual-login")).toBeTruthy());
    expect(assign).not.toHaveBeenCalled();
  });
});
