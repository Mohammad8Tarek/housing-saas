import type { Request, Response, NextFunction } from "express";
import { ZodError } from "zod";
import { logger } from "../lib/logger.js";
import { badInput } from "../utils/error-response.js";

export interface HttpError extends Error {
  status?: number;
  statusCode?: number;
}

/** The columns the database checks, by constraint name, as a person calls them. */
const CHECKED_FIELDS: Record<string, { ar: string; en: string }> = {
  chk_profiles_employment_type: { ar: "نوع التوظيف", en: "employment type" },
  chk_profiles_gender: { ar: "النوع", en: "gender" },
  chk_profiles_status: { ar: "حالة الساكن", en: "resident status" },
  chk_reservations_status: { ar: "حالة الحجز", en: "reservation status" },
  chk_assignments_status: { ar: "حالة التسكين", en: "stay status" },
  chk_rooms_status: { ar: "حالة الغرفة", en: "room status" },
  chk_rooms_capacity: { ar: "سعة الغرفة", en: "room capacity" },
  chk_rooms_occupancy: { ar: "إشغال الغرفة", en: "room occupancy" },
  chk_maintenance_status: { ar: "حالة البلاغ", en: "ticket status" },
  chk_maintenance_priority: { ar: "أولوية البلاغ", en: "ticket priority" },
};

/**
 * Drizzle puts every value of a failed statement in the error text, so a failed
 * import would write names, national IDs and phones into the server's log.
 */
export function withoutValues(text: string | undefined): string | undefined {
  return text?.replace(
    /\nparams: [\s\S]*?(?=\n\s+at |$(?![\s\S]))/g,
    "\nparams: [hidden]",
  );
}

export function notFoundHandler(_req: Request, res: Response): void {
  res.status(404).json({
    success: false,
    message: "المسار غير موجود",
    messageEn: "Route not found",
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
        error: "السيرفر ماقدرش يكمل العملية، ومفيش حاجة اتحفظت.",
        errorEn: messageEn,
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
  if (err instanceof ZodError) {
    logger.warn({ url: req.url, errors: err.issues }, "Zod validation error");
    res.status(400).json(badInput(err));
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
      message: messageAr,
      messageEn,
      messageAr,
    });
    return;
  }

  // A value the database's own rules refuse, like a status it does not know.
  // The whole statement is undone, so an import says which column to look at.
  const pg = ((err as { cause?: unknown })?.cause ?? err) as {
    code?: string;
    constraint?: string;
    table?: string;
    message?: string;
  };
  if (pgCode === "23514") {
    logger.warn(
      { url: req.url, method: req.method, constraint: pg?.constraint },
      "Check violation",
    );
    const field = CHECKED_FIELDS[pg?.constraint ?? ""];
    const messageAr = field
      ? `فيه قيمة غير مقبولة في «${field.ar}»، ومفيش حاجة اتحفظت.`
      : "فيه قيمة غير مقبولة في البيانات، ومفيش حاجة اتحفظت.";
    const messageEn = field
      ? `A value in "${field.en}" is not accepted. Nothing was saved.`
      : "A value in the data is not accepted. Nothing was saved.";
    res.status(400).json({
      success: false,
      message: messageAr,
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
      err: {
        message: withoutValues(error.message),
        stack: withoutValues(error.stack),
        status,
        ...(pgCode && {
          code: pgCode,
          constraint: pg?.constraint,
          table: pg?.table,
          reason: error === (pg as unknown) ? undefined : pg?.message,
        }),
      },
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
