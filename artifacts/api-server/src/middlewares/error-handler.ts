import type { Request, Response, NextFunction } from "express";
import { ZodError } from "zod";
import { logger } from "../lib/logger.js";
import { formatZodError } from "../utils/error-response.js";

export interface HttpError extends Error {
  status?: number;
  statusCode?: number;
}

export function notFoundHandler(_req: Request, res: Response): void {
  res.status(404).json({
    success: false,
    message: "المسار غير موجود",
    messageEn: "Route not found",
  });
}

export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction,
): void {
  if (err instanceof ZodError) {
    logger.warn({ url: req.url, errors: err.issues }, "Zod validation error");
    // Arabic leads and the English rides beside it, the same shape the route
    // validation middleware sends, so a screen never gets one language only.
    res.status(400).json({
      success: false,
      message: formatZodError(err, true),
      messageEn: formatZodError(err, false),
      details: err.issues,
    });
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
      message: "هذه القيمة مستخدمة بالفعل (كود أو رقم مكرر)",
      messageEn: "That value is already in use (duplicate code or number)",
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
      message: "حدث خطأ في السيرفر",
      messageEn: "Internal server error",
    });
    return;
  }

  res.status(status).json({
    success: false,
    message: "حدث خطأ في الطلب",
    messageEn: error.message || "Request error",
  });
}
