import { settingsTable } from "@workspace/db";
import { ControlsBody } from "../validation/schemas.js";
import type { z } from "zod/v4";

export type Controls = z.infer<typeof ControlsBody>;

/** The checks this hotel turned on. A hotel that saved none has none. */
export async function readControls(tenantDb: any): Promise<Controls> {
  const [row] = await tenantDb
    .select({ controls: settingsTable.controls })
    .from(settingsTable)
    .limit(1);
  return ControlsBody.parse(row?.controls ?? {});
}
