import { describe, it, expect } from "vitest";
import { parseHrKeys, resolveHrWebhookProperty } from "../hr-sync-keys.js";

const env = (o: Record<string, string>) => o as unknown as NodeJS.ProcessEnv;
const keys = env({
  HR_SYNC_API_KEYS: "1:keyA, 2:keyB",
  NODE_ENV: "production",
});

describe("parseHrKeys", () => {
  it("reads property:key pairs", () => {
    expect(parseHrKeys(keys)).toEqual([
      { propertyId: 1, key: "keyA" },
      { propertyId: 2, key: "keyB" },
    ]);
  });
  it("ignores a legacy key that has no property", () => {
    expect(parseHrKeys(env({ HR_SYNC_API_KEY: "old" }))).toEqual([]);
  });
  it("binds a legacy key to its property", () => {
    expect(
      parseHrKeys(
        env({ HR_SYNC_API_KEY: "old", HR_SYNC_API_KEY_PROPERTY_ID: "3" }),
      ),
    ).toEqual([{ propertyId: 3, key: "old" }]);
  });
  it("skips malformed entries", () => {
    expect(parseHrKeys(env({ HR_SYNC_API_KEYS: "x:k,2,:k,0:k,3:" }))).toEqual(
      [],
    );
  });
});

describe("resolveHrWebhookProperty", () => {
  it("takes the property from the key", () => {
    expect(
      resolveHrWebhookProperty({
        providedKey: "keyB",
        requestedPropertyId: 0,
        env: keys,
      }),
    ).toEqual({ ok: true, propertyId: 2 });
  });
  it("accepts a matching propertyId in the request", () => {
    expect(
      resolveHrWebhookProperty({
        providedKey: "keyA",
        requestedPropertyId: 1,
        env: keys,
      }),
    ).toEqual({ ok: true, propertyId: 1 });
  });
  it("refuses a key aimed at another property", () => {
    const r = resolveHrWebhookProperty({
      providedKey: "keyA",
      requestedPropertyId: 2,
      env: keys,
    });
    expect(r).toMatchObject({ ok: false, status: 403 });
  });
  it("refuses an unknown or missing key", () => {
    for (const k of ["nope", "", undefined]) {
      expect(
        resolveHrWebhookProperty({
          providedKey: k,
          requestedPropertyId: 1,
          env: keys,
        }),
      ).toMatchObject({ ok: false, status: 401 });
    }
  });
  it("denies everything in production when no key is configured", () => {
    expect(
      resolveHrWebhookProperty({
        providedKey: "x",
        requestedPropertyId: 1,
        env: env({ NODE_ENV: "production", HR_SYNC_API_KEY: "old" }),
      }),
    ).toMatchObject({ ok: false, status: 403 });
  });
  it("allows keyless calls outside production, with an explicit property", () => {
    expect(
      resolveHrWebhookProperty({
        providedKey: undefined,
        requestedPropertyId: 5,
        env: env({}),
      }),
    ).toEqual({ ok: true, propertyId: 5 });
    expect(
      resolveHrWebhookProperty({
        providedKey: undefined,
        requestedPropertyId: 0,
        env: env({}),
      }),
    ).toMatchObject({ ok: false, status: 400 });
  });
});
