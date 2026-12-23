import { describe, it, expect } from "vitest";
import { errorHandler } from "../error-handler.js";

function run(err: unknown, lang = "en") {
  const call: { status?: number; body?: any } = {};
  const req: any = {
    url: "/api/x",
    method: "POST",
    headers: { "accept-language": lang },
  };
  const res: any = {
    status(code: number) {
      call.status = code;
      return { json: (body: any) => void (call.body = body) };
    },
  };
  errorHandler(err, req, res, () => {});
  return call;
}

describe("errorHandler", () => {
  it("turns a unique violation into a 409, also when Drizzle wraps it", () => {
    const pgErr = Object.assign(new Error("duplicate key value"), {
      code: "23505",
    });
    expect(run(pgErr).status).toBe(409);
    const wrapped = Object.assign(new Error("Failed query: insert ..."), {
      cause: pgErr,
    });
    const call = run(wrapped, "ar");
    expect(call.status).toBe(409);
    expect(call.body.message).toMatch(/مستخدمة/);
  });

  it("keeps other database errors a 500 with no detail", () => {
    const call = run(Object.assign(new Error("boom"), { code: "42P01" }));
    expect(call.status).toBe(500);
    expect(call.body.message).toBe("حدث خطأ في السيرفر");
    expect(call.body.messageEn).toBe("Internal server error");
  });
});
