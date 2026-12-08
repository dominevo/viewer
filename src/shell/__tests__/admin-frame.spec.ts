/**
 * The admin frame flag (planning#1055): `?frame=admin` read once, kept in sessionStorage, any other
 * value ignored, storage failures never throw.
 */
import { describe, expect, it } from "vitest";

import {
  ADMIN_FRAME_STORAGE_KEY,
  resolveAdminFrame,
  type AdminFrameStorage,
} from "../admin-frame.js";

function memoryStorage(initial: Record<string, string> = {}): AdminFrameStorage & { data: Record<string, string> } {
  const data = { ...initial };
  return {
    data,
    getItem: (k) => data[k] ?? null,
    setItem: (k, v) => {
      data[k] = v;
    },
  };
}

describe("resolveAdminFrame", () => {
  it("frame=admin turns the mode on and persists it", () => {
    const storage = memoryStorage();
    expect(resolveAdminFrame({ search: "?frame=admin", storage })).toBe(true);
    expect(storage.data[ADMIN_FRAME_STORAGE_KEY]).toBe("1");
  });

  it("a later page without the query keeps the mode (in-app navigation drops it)", () => {
    const storage = memoryStorage();
    resolveAdminFrame({ search: "?frame=admin", storage });
    expect(resolveAdminFrame({ search: "", storage })).toBe(true);
  });

  it("any other value is ignored: it neither sets nor clears the flag", () => {
    const fresh = memoryStorage();
    for (const search of ["?frame=1", "?frame=ADMIN", "?frame=", "?frame=admin2", "?other=admin"]) {
      expect(resolveAdminFrame({ search, storage: fresh }), search).toBe(false);
    }
    expect(fresh.data[ADMIN_FRAME_STORAGE_KEY]).toBeUndefined();
    const set = memoryStorage({ [ADMIN_FRAME_STORAGE_KEY]: "1" });
    expect(resolveAdminFrame({ search: "?frame=other", storage: set })).toBe(true);
  });

  it("blocked storage never throws: the URL alone carries the page load", () => {
    const blocked: AdminFrameStorage = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("denied");
      },
    };
    expect(resolveAdminFrame({ search: "?frame=admin", storage: blocked })).toBe(true);
    expect(resolveAdminFrame({ search: "", storage: blocked })).toBe(false);
    expect(resolveAdminFrame({ search: "", storage: null })).toBe(false);
  });
});
