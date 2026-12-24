import type { Response } from "express";

/**
 * Why something was not done, in both languages, with its status. Thrown
 * inside a transaction it undoes everything there first, and the error handler
 * answers it plainly.
 */
export class Refusal extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly messageAr: string,
  ) {
    super(message);
  }
}

export function sendRefusal(res: Response, refusal: Refusal): void {
  res.status(refusal.status).json({
    success: false,
    message: refusal.message,
    messageAr: refusal.messageAr,
  });
}
