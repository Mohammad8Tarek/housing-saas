import { and, eq, gte, inArray, lte, sql } from "drizzle-orm";
import { hrLeaveRequestsTable } from "@workspace/db";

/**
 * The kinds that come out of the yearly entitlement. A casual day is one of
 * them; sick, unpaid, maternity and pilgrimage leave are not.
 */
const FROM_ENTITLEMENT = ["annual", "emergency"];

export const usesEntitlement = (leaveType: string) =>
  FROM_ENTITLEMENT.includes(leaveType);

/** Days of the entitlement used and asked for in a year. A leave belongs to
 * the year it starts in. */
export async function entitlementUsed(
  tenantDb: any,
  employeeId: number,
  year: string,
): Promise<{ approved: number; pending: number }> {
  const daysOf = (status: string) =>
    sql<number>`coalesce(sum(${hrLeaveRequestsTable.days}) filter (where ${hrLeaveRequestsTable.status} = ${status}), 0)`.mapWith(
      Number,
    );
  const [row] = await tenantDb
    .select({ approved: daysOf("approved"), pending: daysOf("pending") })
    .from(hrLeaveRequestsTable)
    .where(
      and(
        eq(hrLeaveRequestsTable.employeeId, employeeId),
        inArray(hrLeaveRequestsTable.leaveType, FROM_ENTITLEMENT),
        gte(hrLeaveRequestsTable.startDate, `${year}-01-01`),
        lte(hrLeaveRequestsTable.startDate, `${year}-12-31`),
      ),
    );
  return row;
}
