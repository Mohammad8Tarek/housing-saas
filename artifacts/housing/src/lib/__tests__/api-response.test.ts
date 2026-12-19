import { describe, expect, it } from "vitest";
import { ensureOk, errorMessage } from "../api-response";

describe("ensureOk", () => {
  it("passes a successful response through and leaves its body readable", async () => {
    const res = new Response(JSON.stringify({ id: 7 }), { status: 201 });
    const same = await ensureOk(res, "fallback");
    expect(same).toBe(res);
    await expect(same.json()).resolves.toEqual({ id: 7 });
  });

  it("throws the server's own message on a refused write", async () => {
    const res = new Response(
      JSON.stringify({ error: "Permission denied: activities.create" }),
      { status: 403 },
    );
    await expect(ensureOk(res, "fallback")).rejects.toThrow(
      "Permission denied: activities.create",
    );
  });

  it("reads message before error, and errorEn last", async () => {
    const withMessage = new Response(JSON.stringify({ message: "الرسالة" }), {
      status: 400,
    });
    await expect(ensureOk(withMessage, "fallback")).rejects.toThrow("الرسالة");

    const withBoth = new Response(
      JSON.stringify({ error: "بالعربي", errorEn: "in English" }),
      { status: 400 },
    );
    await expect(ensureOk(withBoth, "fallback")).rejects.toThrow("بالعربي");
  });

  it("falls back to the caller's text and the status when the body is not JSON", async () => {
    const res = new Response("<html>Bad Gateway</html>", { status: 502 });
    await expect(ensureOk(res, "Could not save")).rejects.toThrow(
      "Could not save (502)",
    );
  });

  it("does not treat a body with no message as success", async () => {
    const res = new Response("", { status: 500 });
    await expect(ensureOk(res, "Could not save")).rejects.toThrow(
      "Could not save (500)",
    );
  });
});

describe("errorMessage", () => {
  it("prefers the error's own message", () => {
    expect(errorMessage(new Error("server said no"), "fallback")).toBe(
      "server said no",
    );
  });

  it("falls back for a non-error, an empty message, or a blank one", () => {
    expect(errorMessage(null, "fallback")).toBe("fallback");
    expect(errorMessage({}, "fallback")).toBe("fallback");
    expect(errorMessage(new Error("   "), "fallback")).toBe("fallback");
  });
});
