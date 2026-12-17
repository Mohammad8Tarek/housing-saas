import type { Request, Response, NextFunction } from "express";
import { ZodError } from "zod";
import { logger } from "../lib/logger.js";
import { formatZodError } from "../utils/error-response.js";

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
    res.status(400).json({ success: false, message });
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
    res.status(409).json({
      success: false,
      message: ar
        ? "هذه القيمة مستخدمة بالفعل (كود أو رقم مكرر)"
        : "That value is already in use (duplicate code or number)",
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
