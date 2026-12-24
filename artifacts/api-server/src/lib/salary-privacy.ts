/**
 * What a person earns is not part of "see employees". Without hr.view_salary
 * the HR module answers as usual with every pay figure blank, and refuses to
 * have one written.
 */
import type { NextFunction, Request, Response } from "express";
import {
  denyPermission,
  loadAuthUser,
  mayHere,
} from "../middlewares/permissions.js";

const PAY_FIELDS = new Set([
  "baseSalary",
  "housingAllowance",
  "transportAllowance",
  "basicSalary",
  "allowances",
  "overtime",
  "deductions",
  "net",
  "monthlyPayroll",
  "totalGross",
  "totalDeductions",
  "totalNet",
  "insurableWage",
  "absence",
  "insurance",
  "tax",
  "employerInsurance",
  "totalAbsence",
  "totalInsurance",
  "totalTax",
  "totalEmployerInsurance",
]);

export function blankPay(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(blankPay);
  if (!value || typeof value !== "object" || value instanceof Date)
    return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, inner]) => [
      key,
      PAY_FIELDS.has(key) ? null : blankPay(inner),
    ]),
  );
}

export const maySeePay = (req: Request) => mayHere(req, "hr", "view_salary");

export async function salaryPrivacy(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    if (!(await loadAuthUser(req, res))) return;
    if (maySeePay(req)) return next();

    // A form filled by someone who cannot see pay sends it back blank. Blank
    // must mean "not touched" here, or saving a phone number zeroes a salary.
    const body = req.body;
    if (body && typeof body === "object") {
      for (const key of Object.keys(body)) {
        if (!PAY_FIELDS.has(key)) continue;
        if (body[key] !== undefined && body[key] !== null && body[key] !== "")
          return denyPermission(res, "hr", "view_salary");
        delete body[key];
      }
    }
    const send = res.json.bind(res);
    res.json = (payload: unknown) => send(blankPay(payload));
    next();
  } catch (err) {
    next(err);
  }
}
