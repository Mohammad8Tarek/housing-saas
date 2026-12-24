import {
  pgTable,
  text,
  serial,
  integer,
  numeric,
  boolean,
  jsonb,
  date,
  timestamp,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { profilesTable } from "./profiles";

/**
 * Human resources — the staff the property actually employs.
 *
 * The existing `workers` table is the maintenance roster: a name, a trade and a
 * day rate, used to dispatch a repair. HR is the employment record behind a
 * person: which department they sit in, what they are contracted to be paid,
 * when they took leave, whether they turned up, and what the month's payroll
 * came to. An employee can link to a `profiles` row when they also sign in to
 * the system, but the link is optional — a cleaner with no login is still an
 * employee with a contract and a salary.
 *
 * Money is numeric(12,2), never a float. A payroll run stores its own totals as
 * well as its lines, and the API refuses to approve a run whose lines do not add
 * up to the totals it is about to post — that is the "ledger side balances"
 * rule applied to salaries.
 *
 * Tables live in the property's tenant schema like everything else.
 */

export const hrDepartmentsTable = pgTable(
  "hr_departments",
  {
    id: serial("id").primaryKey(),
    code: text("code").notNull(),
    nameAr: text("name_ar").notNull(),
    nameEn: text("name_en").notNull(),
    // free text so a hotel can use its own cost-centre numbering
    costCenter: text("cost_center").notNull().default(""),
    // the employee who runs the department; set after the employee exists
    managerEmployeeId: integer("manager_employee_id"),
    descriptionAr: text("description_ar").notNull().default(""),
    descriptionEn: text("description_en").notNull().default(""),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("uq_hr_departments_code").on(table.code),
    index("idx_hr_departments_active").on(table.isActive),
  ],
);

export const hrEmployeesTable = pgTable(
  "hr_employees",
  {
    id: serial("id").primaryKey(),
    code: text("code").notNull(),
    fullNameAr: text("full_name_ar").notNull(),
    fullNameEn: text("full_name_en").notNull().default(""),
    nationalId: text("national_id").notNull().default(""),
    phone: text("phone").notNull().default(""),
    email: text("email").notNull().default(""),
    address: text("address").notNull().default(""),
    departmentId: integer("department_id").references(
      () => hrDepartmentsTable.id,
      { onDelete: "set null" },
    ),
    jobTitleAr: text("job_title_ar").notNull().default(""),
    jobTitleEn: text("job_title_en").notNull().default(""),
    // full_time | part_time | contract | seasonal
    employmentType: text("employment_type").notNull().default("full_time"),
    hireDate: date("hire_date").notNull(),
    endDate: date("end_date"),
    // what the contract says; the payroll run reads these and can be overridden
    baseSalary: numeric("base_salary", { precision: 12, scale: 2 })
      .notNull()
      .default("0"),
    housingAllowance: numeric("housing_allowance", { precision: 12, scale: 2 })
      .notNull()
      .default("0"),
    transportAllowance: numeric("transport_allowance", {
      precision: 12,
      scale: 2,
    })
      .notNull()
      .default("0"),
    // social insurance: whether this person is in it, and the wage it is paid
    // on. No wage means the pay itself, within the year's limits.
    insured: boolean("insured").notNull().default(true),
    insurableWage: numeric("insurable_wage", { precision: 12, scale: 2 }),
    // annual leave days the employee is entitled to per year
    annualLeaveDays: integer("annual_leave_days").notNull().default(21),
    // active | on_leave | suspended | terminated
    status: text("status").notNull().default("active"),
    // set when the employee also has a login on this system
    profileId: integer("profile_id").references(() => profilesTable.id, {
      onDelete: "set null",
    }),
    // ── the personnel file ────────────────────────────────────────────────
    nationalIdExpiry: date("national_id_expiry"),
    birthDate: date("birth_date"),
    // male | female | ''
    gender: text("gender").notNull().default(""),
    nationality: text("nationality").notNull().default(""),
    // single | married | divorced | widowed | ''
    maritalStatus: text("marital_status").notNull().default(""),
    phoneSecondary: text("phone_secondary").notNull().default(""),
    personalEmail: text("personal_email").notNull().default(""),
    emergencyContactName: text("emergency_contact_name").notNull().default(""),
    emergencyContactPhone: text("emergency_contact_phone")
      .notNull()
      .default(""),
    // the person this one reports to, in the same property
    managerId: integer("manager_id"),
    contractStartDate: date("contract_start_date"),
    contractEndDate: date("contract_end_date"),
    workPermitNumber: text("work_permit_number").notNull().default(""),
    workPermitExpiry: date("work_permit_expiry"),
    residencyNumber: text("residency_number").notNull().default(""),
    residencyExpiry: date("residency_expiry"),
    bankName: text("bank_name").notNull().default(""),
    bankAccountNumber: text("bank_account_number").notNull().default(""),
    bankIban: text("bank_iban").notNull().default(""),
    notes: text("notes").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("uq_hr_employees_code").on(table.code),
    index("idx_hr_employees_department").on(table.departmentId),
    index("idx_hr_employees_status").on(table.status),
    index("idx_hr_employees_name").on(table.fullNameAr),
  ],
);

export const hrContractsTable = pgTable(
  "hr_contracts",
  {
    id: serial("id").primaryKey(),
    employeeId: integer("employee_id")
      .notNull()
      .references(() => hrEmployeesTable.id, { onDelete: "restrict" }),
    contractNo: text("contract_no").notNull(),
    // limited | unlimited | temporary | consultancy
    contractType: text("contract_type").notNull().default("limited"),
    startDate: date("start_date").notNull(),
    endDate: date("end_date"),
    basicSalary: numeric("basic_salary", { precision: 12, scale: 2 })
      .notNull()
      .default("0"),
    allowances: numeric("allowances", { precision: 12, scale: 2 })
      .notNull()
      .default("0"),
    // active | expired | terminated | draft
    status: text("status").notNull().default("active"),
    notes: text("notes").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("uq_hr_contracts_no").on(table.contractNo),
    index("idx_hr_contracts_employee").on(table.employeeId),
    index("idx_hr_contracts_status").on(table.status),
  ],
);

export const hrLeaveRequestsTable = pgTable(
  "hr_leave_requests",
  {
    id: serial("id").primaryKey(),
    employeeId: integer("employee_id")
      .notNull()
      .references(() => hrEmployeesTable.id, { onDelete: "restrict" }),
    // annual | sick | unpaid | emergency | maternity | hajj
    leaveType: text("leave_type").notNull().default("annual"),
    startDate: date("start_date").notNull(),
    endDate: date("end_date").notNull(),
    // counted in calendar days by the API, stored so a report need not recount
    days: integer("days").notNull().default(0),
    reason: text("reason").notNull().default(""),
    // pending | approved | rejected | cancelled
    status: text("status").notNull().default("pending"),
    decidedBy: text("decided_by").notNull().default(""),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    decisionNote: text("decision_note").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    index("idx_hr_leave_employee").on(table.employeeId),
    index("idx_hr_leave_status").on(table.status),
    index("idx_hr_leave_start").on(table.startDate),
  ],
);

export const hrAttendanceTable = pgTable(
  "hr_attendance",
  {
    id: serial("id").primaryKey(),
    employeeId: integer("employee_id")
      .notNull()
      .references(() => hrEmployeesTable.id, { onDelete: "restrict" }),
    workDate: date("work_date").notNull(),
    // present | absent | late | leave | holiday | remote
    status: text("status").notNull().default("present"),
    // "08:05" — local wall clock, not a timestamp, because the shift is a time of day
    checkIn: text("check_in").notNull().default(""),
    checkOut: text("check_out").notNull().default(""),
    lateMinutes: integer("late_minutes").notNull().default(0),
    overtimeMinutes: integer("overtime_minutes").notNull().default(0),
    notes: text("notes").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("uq_hr_attendance_employee_day").on(
      table.employeeId,
      table.workDate,
    ),
    index("idx_hr_attendance_day").on(table.workDate),
  ],
);

export const hrPayrollRunsTable = pgTable(
  "hr_payroll_runs",
  {
    id: serial("id").primaryKey(),
    // "2026-12" — one run per month per property
    period: text("period").notNull(),
    // draft | approved | paid
    status: text("status").notNull().default("draft"),
    employeeCount: integer("employee_count").notNull().default(0),
    totalGross: numeric("total_gross", { precision: 14, scale: 2 })
      .notNull()
      .default("0"),
    totalDeductions: numeric("total_deductions", { precision: 14, scale: 2 })
      .notNull()
      .default("0"),
    totalNet: numeric("total_net", { precision: 14, scale: 2 })
      .notNull()
      .default("0"),
    // what the deductions are made of; the rest was typed in by hand
    totalAbsence: numeric("total_absence", { precision: 14, scale: 2 })
      .notNull()
      .default("0"),
    totalInsurance: numeric("total_insurance", { precision: 14, scale: 2 })
      .notNull()
      .default("0"),
    totalTax: numeric("total_tax", { precision: 14, scale: 2 })
      .notNull()
      .default("0"),
    // the hotel's own share, on top of the gross
    totalEmployerInsurance: numeric("total_employer_insurance", {
      precision: 14,
      scale: 2,
    })
      .notNull()
      .default("0"),
    // the rules the run was built with, so a later change leaves it alone
    rules: jsonb("rules")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    approvedBy: text("approved_by").notNull().default(""),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    notes: text("notes").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [uniqueIndex("uq_hr_payroll_period").on(table.period)],
);

export const hrPayrollLinesTable = pgTable(
  "hr_payroll_lines",
  {
    id: serial("id").primaryKey(),
    runId: integer("run_id")
      .notNull()
      .references(() => hrPayrollRunsTable.id, { onDelete: "cascade" }),
    employeeId: integer("employee_id")
      .notNull()
      .references(() => hrEmployeesTable.id, { onDelete: "restrict" }),
    // the employee's name at the time of the run, so a later rename does not
    // rewrite a payroll that has already been paid
    employeeName: text("employee_name").notNull().default(""),
    basicSalary: numeric("basic_salary", { precision: 12, scale: 2 })
      .notNull()
      .default("0"),
    allowances: numeric("allowances", { precision: 12, scale: 2 })
      .notNull()
      .default("0"),
    overtime: numeric("overtime", { precision: 12, scale: 2 })
      .notNull()
      .default("0"),
    deductions: numeric("deductions", { precision: 12, scale: 2 })
      .notNull()
      .default("0"),
    // inside deductions: unpaid time, the person's insurance share, and tax
    // with the martyrs' fund
    absence: numeric("absence", { precision: 12, scale: 2 })
      .notNull()
      .default("0"),
    insurance: numeric("insurance", { precision: 12, scale: 2 })
      .notNull()
      .default("0"),
    tax: numeric("tax", { precision: 12, scale: 2 }).notNull().default("0"),
    employerInsurance: numeric("employer_insurance", {
      precision: 12,
      scale: 2,
    })
      .notNull()
      .default("0"),
    // what the insurance was worked out on; 0 when not insured
    insurableWage: numeric("insurable_wage", { precision: 12, scale: 2 })
      .notNull()
      .default("0"),
    unpaidDays: numeric("unpaid_days", { precision: 5, scale: 2 })
      .notNull()
      .default("0"),
    net: numeric("net", { precision: 12, scale: 2 }).notNull().default("0"),
    notes: text("notes").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("uq_hr_payroll_line").on(table.runId, table.employeeId),
    index("idx_hr_payroll_lines_run").on(table.runId),
  ],
);

export type HrDepartment = typeof hrDepartmentsTable.$inferSelect;
export type HrEmployee = typeof hrEmployeesTable.$inferSelect;
export type HrContract = typeof hrContractsTable.$inferSelect;
export type HrLeaveRequest = typeof hrLeaveRequestsTable.$inferSelect;
export type HrAttendance = typeof hrAttendanceTable.$inferSelect;
export type HrPayrollRun = typeof hrPayrollRunsTable.$inferSelect;
export type HrPayrollLine = typeof hrPayrollLinesTable.$inferSelect;

/**
 * The papers that belong to one person: photo, ID card front and back, the
 * signed contract, certificates, and anything else filed against them. Stored
 * the way the portal already stores a document - a data URL with its type and
 * size - so a file is viewable on the person's page and survives a redeploy.
 */
export const hrMemberDocumentsTable = pgTable(
  "hr_member_documents",
  {
    id: serial("id").primaryKey(),
    employeeId: integer("employee_id")
      .notNull()
      .references(() => hrEmployeesTable.id, { onDelete: "restrict" }),
    // photo | id_front | id_back | contract | certificate | other
    kind: text("kind").notNull().default("other"),
    fileName: text("file_name").notNull().default(""),
    mimeType: text("mime_type").notNull().default(""),
    byteSize: integer("byte_size").notNull().default(0),
    dataUrl: text("data_url").notNull(),
    notes: text("notes").notNull().default(""),
    uploadedByName: text("uploaded_by_name").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [index("idx_hr_member_documents_employee").on(t.employeeId)],
);
