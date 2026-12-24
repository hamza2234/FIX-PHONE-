import { describe, expect, it } from "vitest";
import { deviceAllowed } from "../src/lib/device-limit";

describe("device limit", () => {
  it("always allows a device that already has an active session", () => {
    expect(deviceAllowed(1, ["d1"], "d1")).toBe(true);
    expect(deviceAllowed(3, ["d1", "d2"], "d2")).toBe(true);
  });

  it("allows a new device while under the limit", () => {
    expect(deviceAllowed(2, ["d1"], "d2")).toBe(true);
    expect(deviceAllowed(3, [], "d2")).toBe(true);
  });

  it("blocks a new device at or over the limit", () => {
    expect(deviceAllowed(1, ["d1"], "d2")).toBe(false);
    expect(deviceAllowed(2, ["d1", "d2"], "d3")).toBe(false);
    expect(deviceAllowed(0, [], "d1")).toBe(false);
  });
});
