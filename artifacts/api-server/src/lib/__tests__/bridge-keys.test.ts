import { describe, it, expect } from "vitest";
import { authenticateBridge, parseBridgeKeys } from "../bridge-keys.js";

const env = (o: Record<string, string>) => o as unknown as NodeJS.ProcessEnv;
const e = env({ HOTEK_BRIDGE_SECRETS: "1:s1,2:s2" });

describe("parseBridgeKeys", () => {
  it("reads property:secret pairs", () => {
    expect(parseBridgeKeys(e)).toEqual([
      { propertyId: 1, key: "s1" },
      { propertyId: 2, key: "s2" },
    ]);
  });
  it("ignores a legacy secret with no property", () => {
    expect(parseBridgeKeys(env({ HOTEK_BRIDGE_SECRET: "old" }))).toEqual([]);
  });
  it("binds a legacy secret to HOTEK_BRIDGE_PROPERTY_ID", () => {
    expect(
      parseBridgeKeys(
        env({ HOTEK_BRIDGE_SECRET: "old", HOTEK_BRIDGE_PROPERTY_ID: "4" }),
      ),
    ).toEqual([{ propertyId: 4, key: "old" }]);
  });
});

describe("authenticateBridge", () => {
  it("accepts the secret for the property it names", () => {
    expect(
      authenticateBridge({
        providedSecret: "s2",
        requestedPropertyId: 2,
        env: e,
      }),
    ).toBe(2);
  });
  it("refuses a valid secret claiming another property", () => {
    expect(
      authenticateBridge({
        providedSecret: "s1",
        requestedPropertyId: 2,
        env: e,
      }),
    ).toBeNull();
  });
  it("refuses when no property is named (no default of 1)", () => {
    expect(
      authenticateBridge({
        providedSecret: "s1",
        requestedPropertyId: 0,
        env: e,
      }),
    ).toBeNull();
  });
  it("refuses a wrong, empty or missing secret", () => {
    for (const s of ["nope", "", undefined]) {
      expect(
        authenticateBridge({
          providedSecret: s,
          requestedPropertyId: 1,
          env: e,
        }),
      ).toBeNull();
    }
  });
  it("refuses everything when nothing is configured", () => {
    expect(
      authenticateBridge({
        providedSecret: "",
        requestedPropertyId: 1,
        env: env({}),
      }),
    ).toBeNull();
  });
});
