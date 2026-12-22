import type { Request, Response, NextFunction } from "express";
import { ZodError } from "zod";
import { logger } from "../lib/logger.js";
import { badInput, formatZodError } from "../utils/error-response.js";

export interface HttpError extends Error {
  status?: number;
  statusCode?: number;
}

function getLang(req: Request): boolean {
  const lang = (req.headers["accept-language"] ?? "").toLowerCase();
  return lang.startsWith("ar");
}

export function notFoundHandler(req: Request, res: Response): void {
  const ar = getLang(req);
  res.status(404).json({
    success: false,
    message: ar ? "المسار غير موجود" : "Route not found",
  });
}

/**
 * A route that answers 500 with the driver's own words would show the person a
 * raw SQL statement, table names and values included. Those words stay in the
 * log; the screen gets a sentence.
 */
export function hideDatabaseErrors(
  _req: Request,
  res: Response,
  next: NextFunction,
): void {
  const json = res.json.bind(res);
  res.json = (body: unknown) => {
    if (
      res.statusCode >= 500 &&
      body &&
      typeof body === "object" &&
      /Failed query:|"stack":/.test(JSON.stringify(body))
    ) {
      const messageEn =
        "The server could not complete this. Nothing was saved.";
      return json({
        success: false,
        error: messageEn,
        messageEn,
        messageAr: "السيرفر ماقدرش يكمل العملية، ومفيش حاجة اتحفظت.",
      });
    }
    return json(body);
  };
  next();
}

export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction,
): void {
  const ar = getLang(req);

  if (err instanceof ZodError) {
    const message = formatZodError(err, ar);
    logger.warn({ url: req.url, errors: err.issues }, "Zod validation error");
    res.status(400).json({ ...badInput(err), message });
    return;
  }

  // A Postgres unique violation is the caller's mistake (a code or number
  // that is already taken), not a server fault. Drizzle wraps the driver
  // error, so look at the cause too.
  const pgCode =
    (err as { code?: string })?.code ??
    (err as { cause?: { code?: string } })?.cause?.code;
  if (pgCode === "23505") {
    logger.warn({ url: req.url, method: req.method }, "Unique violation");
    const messageAr = "هذه القيمة مستخدمة بالفعل (كود أو رقم مكرر)";
    const messageEn = "That value is already in use (duplicate code or number)";
    res.status(409).json({
      success: false,
      message: ar ? messageAr : messageEn,
      messageEn,
      messageAr,
    });
    return;
  }

  const error = err instanceof Error ? err : new Error(String(err));
  const status =
    (err as HttpError).status ?? (err as HttpError).statusCode ?? 500;

  logger.error(
    {
      err: { message: error.message, stack: error.stack, status },
      url: req.url,
      method: req.method,
    },
    status >= 500 ? "Internal server error" : "Request error",
  );

  if (status >= 500) {
    res.status(status).json({
      success: false,
      message: ar ? "حدث خطأ في السيرفر" : "Internal server error",
    });
    return;
  }

  res.status(status).json({
    success: false,
    message: error.message || (ar ? "حدث خطأ" : "Request error"),
  });
}
