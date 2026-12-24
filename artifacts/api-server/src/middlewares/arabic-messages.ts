import type { NextFunction, Request, Response } from "express";
import { MESSAGES_AR } from "../lib/messages-ar.js";

/** Adds the Arabic to a refusal that only says it in English. */
export function arabicMessages(
  _req: Request,
  res: Response,
  next: NextFunction,
): void {
  const send = res.json.bind(res);
  res.json = (body: unknown) => {
    if (res.statusCode >= 400 && body && typeof body === "object") {
      const said = body as Record<string, unknown>;
      const english = said.message ?? said.error;
      const arabic =
        typeof english === "string" && Object.hasOwn(MESSAGES_AR, english)
          ? MESSAGES_AR[english]
          : undefined;
      if (arabic && !said.messageAr)
        return send({ ...said, messageAr: arabic });
    }
    return send(body);
  };
  next();
}
