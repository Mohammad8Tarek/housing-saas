import { Router, type IRouter } from "express";
import { sessionGate } from "../middlewares/session-gate.js";
import { csrfTokenFor } from "../lib/csrf.js";
import {
  loginRateLimit,
  passwordResetRateLimit,
  portalRateLimit,
} from "../middlewares/rate-limit.js";

import healthRouter from "./health";
import authRouter from "./auth";
import propertiesRouter from "./properties";
import buildingsRouter from "./buildings";
import floorsRouter from "./floors";
import roomsRouter from "./rooms";
import profilesRouter from "./profiles";
import profilesDataRouter from "./profiles-data.js";
import assignmentsRouter from "./assignments";
import reservationsRouter from "./reservations";
import reservationsDataRouter from "./reservations-data.js";
import hostingsRouter from "./hostings";
import hostingsDataRouter from "./hostings-data.js";
import maintenanceRouter from "./maintenance";
import maintenanceDataRouter from "./maintenance-data.js";
import usersRouter from "./users";
import roleTemplatesRouter from "./role-templates";
import accessReviewRouter from "./access-review";
import globalSearchRouter from "./global-search";
import userSessionsRouter from "./user-sessions";
import reportSchedulesRouter from "./report-schedules";
import housingReportRouter from "./housing-report";
import mfaRouter from "./mfa";
import activityLogsRouter from "./activity_logs";
import settingsRouter from "./settings";
import dashboardRouter from "./dashboard";
import lookupValuesRouter from "./lookup_values";
import notificationsRouter from "./notifications";
import hrSyncRouter from "./hr-sync";
import evaluationsRouter from "./evaluations";
import evaluationsDataRouter from "./evaluations-data.js";
import documentsRouter from "./documents.js";
import documentsDataRouter from "./documents-data.js";
import activitiesRouter from "./activities.js";
import activitiesDataRouter from "./activities/data.js";
import portalContactsAdminRouter from "./portal-contacts.js";
import smartLockRouter from "./smart-lock.js";
import userSignatureRouter from "./user-signature.js";
import hostingRequestsRouter from "./hosting-requests/index.js";
import hotekConfigRouter from "./hotek-config.js";
import jobsRouter from "./jobs.js";

import reportsRouter from "./reports/index.js";
import roomImportRouter from "./room-import.js";
import roomInventoryRouter from "./room-inventory.js";
import whatsappRouter from "./whatsapp.js";
import workersRouter from "./workers.js";
import gateRouter from "./gate.js";
import gateDataRouter from "./gate-data.js";
import licensingRouter from "./licensing.js";
import suppliersRouter from "./suppliers/index.js";
import procurementRouter from "./procurement/index.js";
import membershipsRouter from "./memberships/index.js";
import sportsRouter from "./sports/index.js";
import housekeepingBoardRouter from "./housekeeping/board.js";
import restaurantRouter from "./restaurant/index.js";
import hrRouter from "./hr/index.js";
import accountingRouter from "./accounting/index.js";
import cashShiftsRouter from "./cash-shifts.js";
import clientAccountsRouter from "./client-accounts.js";
import inventoryRouter from "./inventory/index.js";
import bridgeCredentialsRouter from "./bridge-credentials.js";
import frontOfficeRouter from "./front-office.js";
import frontOfficeDataRouter from "./front-office-data.js";
import frontDeskRouter from "./front-desk.js";
import { licenseGuard, portalLicenseGuard } from "../lib/licensing.js";

// ✅ Portal Imports
import portalAuthRouter from "./portal-auth/index.js";
import portalDataRouter from "./portal-data/index.js";
import portalAnalyticsRouter from "./portal-analytics.js";
import portalNotificationsRouter from "./portal-notifications.js";
import portalCategoriesRouter from "./portal-categories.js";
import portalFeedbackRouter from "./portal-feedback.js";
import portalReportsRouter from "./portal-reports.js";
import portalScheduleRouter from "./portal-schedule.js";
import pushNotificationsRouter from "./push-notifications.js";
import portalFoodTransportRouter from "./portal-food-transport.js";
import portalChatRouter from "./portal-chat.js";
import roomServicePublicRouter from "./room-service-public.js";
import publicSurveysRouter from "./public-surveys.js";

const router: IRouter = Router();

// ─── 2. Core Admin API Routes ────────────────────────────────
router.use(healthRouter);

// CSRF token for the browser apps. Available before the auth gate so the token
// can be fetched as soon as a session exists; it is an HMAC of the session id,
// so it is useless without the matching session cookie.
router.get("/csrf", (req, res) => {
  res.json({ csrfToken: csrfTokenFor((req as any).sessionID) });
});
// ✅ loginRateLimit properly applied BEFORE the auth handler
router.post("/auth/login", loginRateLimit);
router.post("/auth/2fa/verify", loginRateLimit);
// Unauthenticated password recovery: same per-IP+identifier budget as login.
router.post("/auth/forgot-password/request-otp", passwordResetRateLimit);
router.post("/auth/forgot-password/verify-otp", passwordResetRateLimit);
router.post("/auth/forgot-password/reset-password", passwordResetRateLimit);
router.use(authRouter);

// Public QR Room Service routes (no login required for residents scanning door QR)
router.use(roomServicePublicRouter);

// Public anonymous surveys via link / QR (no login). The auth gate below already
// lets any /public/ path through.
router.use("/public", publicSurveysRouter);

// Profile portal routes use their own portal session. Admin-only portal
// maintenance actions add permission checks inside portal-auth/.
router.use("/portal-auth", portalAuthRouter);
router.use(
  "/portal-data",
  portalRateLimit,
  portalLicenseGuard(),
  portalDataRouter,
);

// Portal management routes (use their own portal session)
router.use(
  "/portal-analytics",
  portalRateLimit,
  portalLicenseGuard(),
  portalAnalyticsRouter,
);
router.use(
  "/portal-notifications",
  portalRateLimit,
  portalLicenseGuard(),
  portalNotificationsRouter,
);
router.use(
  "/portal-categories",
  portalRateLimit,
  portalLicenseGuard(),
  portalCategoriesRouter,
);
router.use(
  "/portal-feedback",
  portalRateLimit,
  portalLicenseGuard(),
  portalFeedbackRouter,
);
router.use(
  "/portal-reports",
  portalRateLimit,
  portalLicenseGuard(),
  portalReportsRouter,
);
router.use(
  "/portal-schedule",
  portalRateLimit,
  portalLicenseGuard(),
  portalScheduleRouter,
);
router.use("/push", portalRateLimit, pushNotificationsRouter);
router.use(
  "/portal-food",
  portalRateLimit,
  portalLicenseGuard(),
  portalFoodTransportRouter,
);
router.use(
  "/portal-chat",
  portalRateLimit,
  portalLicenseGuard(),
  portalChatRouter,
);
// before the gate router: its /gate/:id would swallow these paths
router.use(gateDataRouter);
router.use(gateRouter);

router.use(sessionGate);

// Licensing gate: a suspended property is fully locked, and an expired (or
// missing) license makes the property read-only. Super admins bypass it, and
// it reads only the property's license row, so it costs one indexed lookup.
router.use(licenseGuard());

router.use(licensingRouter);
// ERP modules: the supplier master first, then procurement on top of it.
router.use("/suppliers", suppliersRouter);
router.use("/procurement", procurementRouter);
// The club: tiers, members, subscriptions and cards, on the same property scope.
router.use("/memberships", membershipsRouter);
// The club: classes, courts and coaching on the same property scope.
router.use("/sports", sportsRouter);
router.use("/housekeeping", housekeepingBoardRouter);
// The restaurant: outlets, menus, tables and the POS.
router.use("/restaurant", restaurantRouter);
// The staff: departments, employees, contracts, leave, attendance and payroll.
router.use("/hr", hrRouter);
// The ledger: chart of accounts, journal entries, trial balance and P&L.
router.use("/accounting", accountingRouter);
router.use(cashShiftsRouter);
router.use(clientAccountsRouter);
// The hotel store: item master, stores and the stock ledger a receipt posts into.
router.use("/inventory", inventoryRouter);
router.use(bridgeCredentialsRouter);
// before the front office router: its /:id routes would swallow these paths
router.use(frontOfficeDataRouter);
router.use(frontOfficeRouter);
router.use(frontDeskRouter);

// Property and settings GET routes are needed for app context/chrome. Writes
// are protected inside each router with exact create/edit/delete permissions.
router.use(propertiesRouter);
router.use(settingsRouter);
router.use(buildingsRouter);
router.use(floorsRouter);
router.use(roomsRouter);
// before the profiles router: its /profiles/:id would swallow these paths
router.use(profilesDataRouter);
router.use(profilesRouter);
router.use(assignmentsRouter);
// before the reservations router: its /reservations/:id would swallow these paths
router.use(reservationsDataRouter);
router.use(reservationsRouter);
// before the hostings router: its /hostings/:id would swallow these paths
router.use(hostingsDataRouter);
router.use(hostingsRouter);
// before the maintenance router: its /maintenance/:id would swallow these paths
router.use(maintenanceDataRouter);
router.use(maintenanceRouter);
router.use(accessReviewRouter);
router.use(globalSearchRouter);
router.use(userSessionsRouter);
router.use(reportSchedulesRouter);
router.use(housingReportRouter);
router.use(mfaRouter);
router.use(usersRouter);
router.use(roleTemplatesRouter);
router.use(activityLogsRouter);
router.use(dashboardRouter);
router.use(lookupValuesRouter);
router.use(notificationsRouter);
router.use("/hr-sync", hrSyncRouter);
// before the evaluations router: its /:id would swallow these paths
router.use(evaluationsDataRouter);
router.use(evaluationsRouter);
// before the documents router: its /:id would swallow these paths
router.use(documentsDataRouter);
router.use("/documents", documentsRouter);
// before the activities router: its /activities/:id would swallow these paths
router.use(activitiesDataRouter);
router.use(activitiesRouter);
router.use(portalContactsAdminRouter);
router.use("/hotek", hotekConfigRouter);
router.use(smartLockRouter);
router.use(userSignatureRouter);
router.use(hostingRequestsRouter);
router.use("/jobs", jobsRouter);
router.use("/reports", reportsRouter);
router.use(roomImportRouter);
router.use("/room-inventory", roomInventoryRouter);
router.use("/whatsapp", whatsappRouter);
router.use(workersRouter);

export default router;
