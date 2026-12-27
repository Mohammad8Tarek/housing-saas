import { logger } from "./logger.js";
import { listTenantStorage, onePerStorage } from "./tenant-storage.js";
import {
  db,
  withTenant,
  profilesTable,
  profileDocumentsTable,
  assignmentsTable,
  roomsTable,
  propertiesTable,
  hostingsTable,
  reservationsTable,
} from "@workspace/db";
import { eq, and, or, sql, not, count } from "drizzle-orm";
import { broadcastToProperty } from "./websocket.js";
import { logActivity } from "./activity-logger.js";
import { su, type PropertyScope } from "./request-utils.js";
import { hasPermission } from "../middlewares/permissions.js";
import {
  roomStatusAfterDeparture,
  roomStatusAfterCheckIn,
} from "./room-status.js";
import {
  decidePolicy,
  evaluatePlacementPolicy,
  exceptionColumns,
} from "./placement-policy.js";

export interface SyncProfileOptions {
  sourcePropertyId: number;
  targetPropertyId: number;
  sourceProfileId: number;
  transferType?: "PERMANENT" | "TASK_FORCE";
}

const fullNameOf = (p: {
  firstName?: string | null;
  lastName?: string | null;
  thirdName?: string | null;
  fourthName?: string | null;
}): string =>
  [p.firstName, p.lastName, p.thirdName, p.fourthName]
    .filter(Boolean)
    .join(" ");

/**
 * The move was stopped before anything was written: somebody else in the
 * target hotel already has this staff code, and one hotel cannot hold two
 * people under one code.
 */
export class StaffCodeTakenError extends Error {
  readonly status = 409;
  readonly body: { error: string; errorEn: string; code: string };
  constructor(staffCode: string, holder: string, hotel: string) {
    const errorEn = `Staff code ${staffCode} already belongs to ${holder} in ${hotel}. Change the code of one of them, then move the resident. Nothing was changed.`;
    super(errorEn);
    this.name = "StaffCodeTakenError";
    this.body = {
      error: `الكود ${staffCode} مستخدم في ${hotel} للساكن ${holder}. غيّر كود واحد منهم وبعدين انقل. مفيش حاجة اتغيّرت.`,
      errorEn,
      code: "STAFF_CODE_TAKEN",
    };
  }
}

interface IdentityFields {
  profileId: string;
  nationalId?: string | null;
  firstName?: string | null;
  lastName?: string | null;
  thirdName?: string | null;
  fourthName?: string | null;
}

/**
 * Who the moved person is in the target hotel, out of the records there that
 * share their national ID or staff code. `codeHolder` is somebody else who
 * already has the code; the move cannot go on until one of the codes changes.
 */
export function matchInTarget<T extends IdentityFields>(
  source: IdentityFields,
  candidates: T[],
): { existing: T | null; codeHolder: T | null } {
  const asPerson = (p: IdentityFields) => ({
    nationalId: p.nationalId,
    fullName: fullNameOf(p),
  });
  const same = candidates.filter((c) =>
    isSamePerson(asPerson(source), asPerson(c)),
  );
  const id = squash(source.nationalId);
  const existing =
    same.find((c) => id !== "" && squash(c.nationalId) === id) ??
    same[0] ??
    null;
  if (existing) return { existing, codeHolder: null };
  const code = squash(source.profileId);
  const codeHolder =
    candidates.find((c) => code !== "" && squash(c.profileId) === code) ?? null;
  return { existing: null, codeHolder };
}

/**
 * Synchronize or find an employee profile across hotel property schemas.
 * Ensures the target tenant schema has a valid local profile record for the
 * same person (isSamePerson). Throws StaffCodeTakenError, having written
 * nothing, when the staff code belongs to somebody else there.
 */
export async function syncProfileAcrossProperties(options: SyncProfileOptions) {
  const {
    sourcePropertyId,
    targetPropertyId,
    sourceProfileId,
    transferType = "PERMANENT",
  } = options;

  // 1. Fetch source profile details
  const [sourceProfile] = await withTenant(sourcePropertyId, async (srcDb) => {
    return srcDb
      .select()
      .from(profilesTable)
      .where(eq(profilesTable.id, sourceProfileId))
      .limit(1);
  });

  if (!sourceProfile) {
    throw new Error(
      `Profile with ID ${sourceProfileId} not found in source property ${sourcePropertyId}`,
    );
  }

  // 2. Fetch property names for metadata notes
  const [srcProp] = await db
    .select({ id: propertiesTable.id, name: propertiesTable.name })
    .from(propertiesTable)
    .where(eq(propertiesTable.id, sourcePropertyId));

  const [targetProp] = await db
    .select({ id: propertiesTable.id, name: propertiesTable.name })
    .from(propertiesTable)
    .where(eq(propertiesTable.id, targetPropertyId));

  const srcName = srcProp?.name || `Hotel #${sourcePropertyId}`;
  const targetName = targetProp?.name || `Hotel #${targetPropertyId}`;

  // 3. Locate or insert profile in target tenant schema
  const targetProfile = await withTenant(targetPropertyId, async (targetDb) => {
    const conditions = [];
    if (
      sourceProfile.nationalId &&
      sourceProfile.nationalId.trim().length > 0
    ) {
      conditions.push(
        eq(profilesTable.nationalId, sourceProfile.nationalId.trim()),
      );
    }
    if (sourceProfile.profileId && sourceProfile.profileId.trim().length > 0) {
      conditions.push(
        eq(profilesTable.profileId, sourceProfile.profileId.trim()),
      );
    }

    const candidates =
      conditions.length > 0
        ? await targetDb
            .select()
            .from(profilesTable)
            .where(or(...conditions))
        : [];
    const { existing, codeHolder } = matchInTarget(sourceProfile, candidates);
    if (codeHolder) {
      throw new StaffCodeTakenError(
        sourceProfile.profileId,
        fullNameOf(codeHolder),
        targetName,
      );
    }

    if (existing) {
      // Update with latest personal & job info from source
      const [updated] = await targetDb
        .update(profilesTable)
        .set({
          firstName: sourceProfile.firstName,
          lastName: sourceProfile.lastName,
          thirdName: sourceProfile.thirdName || existing.thirdName,
          fourthName: sourceProfile.fourthName || existing.fourthName,
          firstNameAr: sourceProfile.firstNameAr || existing.firstNameAr,
          lastNameAr: sourceProfile.lastNameAr || existing.lastNameAr,
          thirdNameAr: sourceProfile.thirdNameAr || existing.thirdNameAr,
          fourthNameAr: sourceProfile.fourthNameAr || existing.fourthNameAr,
          jobTitle: sourceProfile.jobTitle || existing.jobTitle,
          jobTitleAr: sourceProfile.jobTitleAr || existing.jobTitleAr,
          department: sourceProfile.department || existing.department,
          departmentAr: sourceProfile.departmentAr || existing.departmentAr,
          level: sourceProfile.level || existing.level,
          phone: sourceProfile.phone || existing.phone,
          email: sourceProfile.email || existing.email,
          nationality: sourceProfile.nationality || existing.nationality,
          address: sourceProfile.address || existing.address,
          photoUrl: sourceProfile.photoUrl || existing.photoUrl,
          idImage: sourceProfile.idImage || existing.idImage,
          emergencyContact:
            sourceProfile.emergencyContact || existing.emergencyContact,
          contractEndDate:
            sourceProfile.contractEndDate || existing.contractEndDate,
        })
        .where(eq(profilesTable.id, existing.id))
        .returning();
      return updated;
    }

    // Insert new cloned profile in target tenant schema
    const prefixNote =
      transferType === "TASK_FORCE"
        ? `[انتداب مؤقت من فندق: ${srcName}]`
        : `[منقول من فندق: ${srcName}]`;

    const [inserted] = await targetDb
      .insert(profilesTable)
      .values({
        profileId: sourceProfile.profileId,
        firstName: sourceProfile.firstName,
        lastName: sourceProfile.lastName,
        thirdName: sourceProfile.thirdName || "",
        fourthName: sourceProfile.fourthName || "",
        firstNameAr: sourceProfile.firstNameAr || "",
        lastNameAr: sourceProfile.lastNameAr || "",
        thirdNameAr: sourceProfile.thirdNameAr || "",
        fourthNameAr: sourceProfile.fourthNameAr || "",
        nationalId: sourceProfile.nationalId,
        nationality: sourceProfile.nationality || "",
        address: sourceProfile.address || "",
        jobTitle: sourceProfile.jobTitle || "",
        jobTitleAr: sourceProfile.jobTitleAr || "",
        level: sourceProfile.level || "",
        phone: sourceProfile.phone || "",
        department: sourceProfile.department || "",
        departmentAr: sourceProfile.departmentAr || "",
        status: "UNASSIGNED",
        hireDate:
          sourceProfile.hireDate || new Date().toISOString().split("T")[0],
        gender: sourceProfile.gender || "M",
        employmentType: sourceProfile.employmentType || "INTERNAL",
        companyName: sourceProfile.companyName || "",
        idImage: sourceProfile.idImage,
        photoUrl: sourceProfile.photoUrl,
        email: sourceProfile.email || "",
        emergencyContact: sourceProfile.emergencyContact || "",
        dateOfBirth: sourceProfile.dateOfBirth || "",
        contractEndDate: sourceProfile.contractEndDate,
      })
      .returning();

    return inserted;
  });

  // 4. Copy uploaded identification documents to target property
  try {
    const docs = await withTenant(sourcePropertyId, async (srcDb) => {
      return srcDb
        .select()
        .from(profileDocumentsTable)
        .where(eq(profileDocumentsTable.profileId, sourceProfileId));
    });

    if (docs && docs.length > 0) {
      await withTenant(targetPropertyId, async (targetDb) => {
        for (const doc of docs) {
          const existingDoc = await targetDb
            .select({ id: profileDocumentsTable.id })
            .from(profileDocumentsTable)
            .where(
              and(
                eq(profileDocumentsTable.profileId, targetProfile.id),
                eq(profileDocumentsTable.fileName, doc.fileName),
              ),
            )
            .limit(1);

          if (existingDoc.length === 0) {
            await targetDb.insert(profileDocumentsTable).values({
              profileId: targetProfile.id,
              fileName: doc.fileName,
              fileType: doc.fileType,
              fileData: doc.fileData,
              uploadedAt: doc.uploadedAt,
            });
          }
        }
      });
    }
  } catch (docErr) {
    logger.warn({ err: docErr }, "[cross-property] Document sync warning");
  }

  return {
    targetProfile,
    sourceProfile,
    srcProp,
    targetProp,
    srcName,
    targetName,
  };
}

/**
 * Preserves all room logs, history records, and accommodation history in the source property
 * while updating the profile status to 'TRANSFERRED'.
 * This ensures room occupancy audit logs are NEVER lost, while excluding the employee from
 * the source property's active staff list and count.
 */
export async function archiveSourceProfileOnTransfer(
  sourcePropertyId: number,
  sourceProfileId: number,
  targetPropertyName: string = "فندق آخر",
  archiveProfile: boolean = true,
): Promise<boolean> {
  return await withTenant(sourcePropertyId, async (srcDb) => {
    const [srcProfile] = await srcDb
      .select({
        id: profilesTable.id,
        profileId: profilesTable.profileId,
        firstName: profilesTable.firstName,
        lastName: profilesTable.lastName,
      })
      .from(profilesTable)
      .where(eq(profilesTable.id, sourceProfileId));

    if (!srcProfile) return false;

    logger.info(
      `[cross-property] 🔄 Preserving room logs & ${archiveProfile ? "archiving profile as TRANSFERRED" : "checking out room stay"} for #${sourceProfileId} (${srcProfile.firstName} ${srcProfile.lastName}) -> ${targetPropertyName} in property #${sourcePropertyId}...`,
    );

    // 1. Mark active assignments in source property as TRANSFERRED and record checkout (KEEP assignments for room logs!)
    const activeAssignments = await srcDb
      .select()
      .from(assignmentsTable)
      .where(
        and(
          eq(assignmentsTable.profileId, sourceProfileId),
          sql`upper(${assignmentsTable.status}) IN ('ACTIVE', 'VACATION', 'OCCUPIED_VACATION')`,
        ),
      );

    const nowStr = new Date().toISOString();

    for (const oldAssignment of activeAssignments) {
      await srcDb
        .update(assignmentsTable)
        .set({
          status: "TRANSFERRED",
          checkOutDate: nowStr,
          notes: oldAssignment.notes
            ? `${oldAssignment.notes} | تم النقل إلى فندق: ${targetPropertyName}`
            : `تم النقل إلى فندق: ${targetPropertyName}`,
        })
        .where(eq(assignmentsTable.id, oldAssignment.id));

      const [room] = await srcDb
        .select()
        .from(roomsTable)
        .where(eq(roomsTable.id, oldAssignment.roomId));

      if (room) {
        const [remainingCount] = await srcDb
          .select({ count: count() })
          .from(assignmentsTable)
          .where(
            and(
              eq(assignmentsTable.roomId, room.id),
              sql`upper(${assignmentsTable.status}) IN ('ACTIVE', 'VACATION', 'OCCUPIED_VACATION')`,
              not(eq(assignmentsTable.id, oldAssignment.id)),
            ),
          );

        const newOcc = oldAssignment.isEntireRoom
          ? 0
          : Number(remainingCount?.count ?? 0);
        const nextRoomStatus = roomStatusAfterDeparture(newOcc);

        await srcDb
          .update(roomsTable)
          .set({
            currentOccupancy: newOcc,
            status: nextRoomStatus,
          })
          .where(eq(roomsTable.id, room.id));

        broadcastToProperty(sourcePropertyId, {
          module: "housing",
          action: "updated",
          entityId: room.id,
        });
      }

      broadcastToProperty(sourcePropertyId, {
        module: "accommodation",
        action: "transfer",
        entityId: oldAssignment.id,
      });
    }

    // 2. Set profile status in source property to TRANSFERRED only if archiveProfile is true
    if (archiveProfile) {
      await srcDb
        .update(profilesTable)
        .set({
          status: "TRANSFERRED",
          vacationNotes: `[تم النقل إلى فندق: ${targetPropertyName}]`,
        })
        .where(eq(profilesTable.id, sourceProfileId));
    }

    // 3. Broadcast real-time updates
    broadcastToProperty(sourcePropertyId, {
      module: "profiles",
      action: "updated",
      entityId: sourceProfileId,
    });
    broadcastToProperty(sourcePropertyId, {
      module: "dashboard",
      action: "sync",
    });

    logger.info(
      `[cross-property] ✅ Successfully processed profile #${sourceProfileId} in property #${sourcePropertyId} (Archived: ${archiveProfile}).`,
    );
    return true;
  });
}

// Backward-compatible export alias so any existing references continue to work seamlessly
export const deleteSourceProfileOnTransfer = archiveSourceProfileOnTransfer;

/**
 * Cleanly close active stay in source property and optionally archive profile when transfer occurs.
 */
export async function closeSourceAssignmentOnTransfer(
  sourcePropertyId: number,
  sourceProfileId: number,
  targetPropertyName: string = "فندق آخر",
  archiveProfile: boolean = true,
) {
  return await archiveSourceProfileOnTransfer(
    sourcePropertyId,
    sourceProfileId,
    targetPropertyName,
    archiveProfile,
  );
}

export interface CrossPropertyTransferParams {
  sourcePropertyId: number;
  targetPropertyId: number;
  assignmentId: number;
  newRoomId: number;
  newBedNumber?: number;
  transferReason?: string;
  isEntireRoom?: boolean;
  isTemporaryVacationOverride?: boolean;
  hasPolicyException?: boolean;
  policyExceptionReason?: string;
  policyApprovedBy?: string;
  archiveSourceProfile?: boolean;
  req: any;
}

/**
 * Full cross-tenant transfer execution when moving a resident from Property A to Property B.
 */
export async function executeCrossPropertyTransfer(
  params: CrossPropertyTransferParams,
) {
  const {
    sourcePropertyId,
    targetPropertyId,
    assignmentId,
    newRoomId,
    newBedNumber,
    transferReason,
    isEntireRoom: reqEntireRoom,
    isTemporaryVacationOverride,
    hasPolicyException,
    policyExceptionReason,
    policyApprovedBy,
    archiveSourceProfile = true,
    req,
  } = params;

  // 1. Fetch source assignment & old room
  let actualSourcePropertyId = sourcePropertyId;
  let sourceData = await withTenant(actualSourcePropertyId, async (srcDb) => {
    const [assignment] = await srcDb
      .select()
      .from(assignmentsTable)
      .where(eq(assignmentsTable.id, assignmentId));
    if (!assignment) return null;

    const [oldRoom] = await srcDb
      .select()
      .from(roomsTable)
      .where(eq(roomsTable.id, assignment.roomId));

    return { assignment, oldRoom };
  });

  if (!sourceData || !sourceData.assignment) {
    const crossFound = await findAssignmentAcrossAllProperties(assignmentId);
    if (crossFound) {
      actualSourcePropertyId = crossFound.propertyId;
      sourceData = await withTenant(actualSourcePropertyId, async (srcDb) => {
        const assignment = crossFound.assignment;
        const [oldRoom] = await srcDb
          .select()
          .from(roomsTable)
          .where(eq(roomsTable.id, assignment.roomId));
        return { assignment, oldRoom };
      });
    }
  }

  if (!sourceData || !sourceData.assignment) {
    return {
      error: "Assignment not found in source property",
      status: 404,
      code: "ASSIGNMENT_NOT_FOUND",
    };
  }

  const { assignment: oldAssignment, oldRoom } = sourceData;

  // 2. Validate target room in target property
  const targetRoomCheck = await withTenant(targetPropertyId, async (tgtDb) => {
    const [newRoom] = await tgtDb
      .select()
      .from(roomsTable)
      .where(eq(roomsTable.id, newRoomId));
    if (!newRoom) {
      return {
        error: "New room not found in target property",
        status: 404,
        code: "ROOM_NOT_FOUND",
      };
    }

    if (
      newBedNumber != null &&
      (newBedNumber < 1 || newBedNumber > (newRoom.capacity || 1))
    ) {
      return {
        error: `رقم السرير ${newBedNumber} غير موجود في الغرفة الجديدة (عدد الأسرة ${newRoom.capacity}).`,
        code: "INVALID_BED",
        status: 400,
      };
    }
    const actor = (req as any)?.authUser;
    if (
      reqEntireRoom &&
      !oldAssignment.isEntireRoom &&
      newRoom.capacity > 1 &&
      !(
        actor &&
        (hasPermission(actor, "accommodation", "override_single_occupancy") ||
          hasPermission(actor, "reservations", "override_single_occupancy"))
      )
    ) {
      return {
        error:
          "تخصيص غرفة متعددة الأسرّة بالكامل لشخص واحد يتطلب صلاحية (override_single_occupancy).",
        code: "PERMISSION_DENIED_ENTIRE_ROOM",
        status: 403,
      };
    }

    const roomStatus = newRoom.status?.toLowerCase() || "";
    if (
      ["maintenance", "out_of_service", "out_of_order", "oos", "ooo"].includes(
        roomStatus,
      )
    ) {
      return {
        error: `لا يمكن النقل إلى هذه الغرفة لأنها غير صالحة للسكن حالياً (الحالة: ${newRoom.status}).`,
        code: "ROOM_NOT_ELIGIBLE",
        status: 400,
      };
    }

    const [existingEntireRoom] = await tgtDb
      .select({
        id: assignmentsTable.id,
        profileId: assignmentsTable.profileId,
        firstName: profilesTable.firstName,
        lastName: profilesTable.lastName,
      })
      .from(assignmentsTable)
      .leftJoin(profilesTable, eq(assignmentsTable.profileId, profilesTable.id))
      .where(
        and(
          eq(assignmentsTable.roomId, newRoomId),
          eq(assignmentsTable.status, "ACTIVE"),
          eq(assignmentsTable.isEntireRoom, true),
        ),
      );

    if (existingEntireRoom) {
      return {
        error: `الغرفة الجديدة مخصصة بالكامل لساكن آخر (${existingEntireRoom.firstName} ${existingEntireRoom.lastName}) كغرفة خاصة بالكامل.`,
        code: "ROOM_ENTIRE_OCCUPIED",
        status: 409,
      };
    }

    const isEntireRoomRequested = Boolean(
      reqEntireRoom ||
      (oldAssignment.isEntireRoom && newRoom.currentOccupancy === 0),
    );

    if (isEntireRoomRequested && newRoom.currentOccupancy > 0) {
      return {
        error: `لا يمكن تخصيص الغرفة الجديدة بالكامل لوجود مقيمين حاليين بها (${newRoom.currentOccupancy} مقيم).`,
        code: "ROOM_NOT_EMPTY_FOR_ENTIRE",
        status: 409,
      };
    }

    let vacationOccupantFound = false;
    if (newBedNumber && !isEntireRoomRequested) {
      const takenBeds = await tgtDb
        .select({
          id: assignmentsTable.id,
          profileId: assignmentsTable.profileId,
          firstName: profilesTable.firstName,
          lastName: profilesTable.lastName,
          profileStatus: profilesTable.status,
          vacationEndDate: profilesTable.vacationEndDate,
        })
        .from(assignmentsTable)
        .leftJoin(
          profilesTable,
          eq(assignmentsTable.profileId, profilesTable.id),
        )
        .where(
          and(
            eq(assignmentsTable.roomId, newRoomId),
            eq(assignmentsTable.bedNumber, newBedNumber),
            eq(assignmentsTable.status, "ACTIVE"),
          ),
        );

      if (takenBeds.length > 0) {
        const occupant = takenBeds[0];
        const isVac = occupant.profileStatus?.toUpperCase() === "VACATION";
        if (!isVac) {
          return {
            error: `السرير رقم ${newBedNumber} في الغرفة الجديدة مشغول حالياً بالساكن (${occupant.firstName} ${occupant.lastName}).`,
            code: "BED_TAKEN",
            status: 409,
          };
        }
        if (!isTemporaryVacationOverride) {
          return {
            error: `السرير رقم ${newBedNumber} محجوز للساكن (${occupant.firstName} ${occupant.lastName}) وهو في إجازة حالياً${occupant.vacationEndDate ? ` حتى ${occupant.vacationEndDate}` : ""}. هل ترغب في تأكيد النقل المؤقت كبديل؟`,
            code: "BED_OCCUPANT_ON_VACATION",
            occupantName: `${occupant.firstName} ${occupant.lastName}`,
            vacationEndDate: occupant.vacationEndDate,
            canOverride: true,
            status: 409,
          };
        }
        if (
          !(actor && hasPermission(actor, "accommodation", "override_vacation"))
        ) {
          return {
            error:
              "النقل كبديل مؤقت على سرير ساكن في إجازة يتطلب صلاحية (accommodation.override_vacation).",
            code: "PERMISSION_DENIED_VACATION_OVERRIDE",
            status: 403,
          };
        }
        vacationOccupantFound = true;
      }
    }
    if (isTemporaryVacationOverride && !vacationOccupantFound) {
      return {
        error:
          "النقل كبديل إجازة متاح فقط على سرير ساكن في إجازة. اختار السرير ده بالتحديد.",
        code: "VACATION_OVERRIDE_INVALID",
        status: 400,
      };
    }

    if (
      newRoom.currentOccupancy >= newRoom.capacity &&
      !isTemporaryVacationOverride
    ) {
      return {
        error: `الغرفة الجديدة ممتلئة تماماً (${newRoom.capacity}/${newRoom.capacity} سرير).`,
        code: "ROOM_FULL",
        status: 409,
      };
    }

    return { newRoom, isEntireRoomRequested };
  });

  if ("error" in targetRoomCheck) {
    return targetRoomCheck;
  }

  const { newRoom, isEntireRoomRequested } = targetRoomCheck;

  // 3. Sync profile from source property to target property
  let synced: Awaited<ReturnType<typeof syncProfileAcrossProperties>>;
  try {
    synced = await syncProfileAcrossProperties({
      sourcePropertyId,
      targetPropertyId,
      sourceProfileId: oldAssignment.profileId,
      transferType: "PERMANENT",
    });
  } catch (err) {
    if (err instanceof StaffCodeTakenError) {
      return { ...err.body, status: err.status };
    }
    throw err;
  }
  const { targetProfile, srcName, targetName } = synced;

  // 4. Create the new stay in the target property (room locked, policy checked)
  const nowStr = new Date().toISOString();
  const createdInTarget = await withTenant(targetPropertyId, async (tgtDb) => {
    const [lockedRoom] = await tgtDb
      .select()
      .from(roomsTable)
      .where(eq(roomsTable.id, newRoom.id))
      .for("update");
    if (
      !lockedRoom ||
      (lockedRoom.currentOccupancy >= lockedRoom.capacity &&
        !isTemporaryVacationOverride)
    ) {
      return {
        error: `الغرفة الجديدة امتلأت قبل إتمام النقل.`,
        code: "ROOM_FULL",
        status: 409,
      } as const;
    }
    const policy = decidePolicy(
      req,
      await evaluatePlacementPolicy(tgtDb, {
        profileId: targetProfile.id,
        roomId: newRoom.id,
        isEntireRoom: isEntireRoomRequested,
      }),
      { hasPolicyException, policyExceptionReason },
    );
    if (!policy.ok) {
      return { ...policy.body, status: policy.status } as const;
    }
    const policyCols = exceptionColumns(policy.exception);

    const [newRemaining] = await tgtDb
      .select({ count: count() })
      .from(assignmentsTable)
      .where(
        and(
          eq(assignmentsTable.roomId, newRoom.id),
          sql`lower(${assignmentsTable.status}) = 'active'`,
        ),
      );

    const newOcc = isEntireRoomRequested
      ? newRoom.capacity
      : isTemporaryVacationOverride
        ? Number(newRemaining?.count ?? 0)
        : Number(newRemaining?.count ?? 0) + 1;

    await tgtDb
      .update(roomsTable)
      .set({
        currentOccupancy: newOcc,
        status: roomStatusAfterCheckIn(lockedRoom.status),
      })
      .where(eq(roomsTable.id, newRoom.id));

    const finalNotes = [
      policyCols.notePrefix || null,
      `تم النقل بين الفنادق من ${srcName} (الغرفة ${oldRoom?.roomNumber || oldAssignment.roomId})`,
      transferReason ? `السبب: ${transferReason}` : null,
    ]
      .filter(Boolean)
      .join(" | ");

    const [newAssignment] = await tgtDb
      .insert(assignmentsTable)
      .values({
        profileId: targetProfile.id,
        roomId: newRoom.id,
        bedNumber: isEntireRoomRequested
          ? newBedNumber || 1
          : (newBedNumber ?? null),
        isEntireRoom: isEntireRoomRequested,
        checkInDate: nowStr,
        expectedCheckOutDate: oldAssignment.expectedCheckOutDate,
        hasPolicyException: policyCols.hasPolicyException,
        policyExceptionReason: policyCols.policyExceptionReason,
        policyApprovedBy: policyCols.policyApprovedBy,
        notes: finalNotes,
        status: "ACTIVE",
      })
      .returning();

    await tgtDb
      .update(profilesTable)
      .set({ status: "ACTIVE" })
      .where(eq(profilesTable.id, targetProfile.id));

    return { newAssignment, policyException: policy.exception };
  });
  if ("error" in createdInTarget) {
    return createdInTarget;
  }

  // 5. Close the previous stay in the source property — only now that the
  //    new one exists, so a refused move never leaves the person without a bed.
  await withTenant(sourcePropertyId, async (srcDb) => {
    await srcDb
      .update(assignmentsTable)
      .set({
        status: "TRANSFERRED",
        checkOutDate: nowStr,
        notes: [
          oldAssignment.notes,
          `تم النقل إلى فندق ${targetName} - الغرفة ${newRoom.roomNumber}`,
          transferReason ? `السبب: ${transferReason}` : null,
        ]
          .filter(Boolean)
          .join(" | "),
      })
      .where(eq(assignmentsTable.id, oldAssignment.id));

    if (oldRoom) {
      const [oldRemaining] = await srcDb
        .select({ count: count() })
        .from(assignmentsTable)
        .where(
          and(
            eq(assignmentsTable.roomId, oldRoom.id),
            sql`lower(${assignmentsTable.status}) = 'active'`,
            not(eq(assignmentsTable.id, oldAssignment.id)),
          ),
        );
      const oldOcc = oldAssignment.isEntireRoom
        ? 0
        : Number(oldRemaining?.count ?? 0);
      await srcDb
        .update(roomsTable)
        .set({
          currentOccupancy: oldOcc,
          status: roomStatusAfterDeparture(oldOcc),
        })
        .where(eq(roomsTable.id, oldRoom.id));
    }

    if (archiveSourceProfile) {
      await srcDb
        .update(profilesTable)
        .set({
          status: "TRANSFERRED",
          vacationNotes: `[تم النقل إلى فندق: ${targetName}]`,
        })
        .where(eq(profilesTable.id, oldAssignment.profileId));
    }
  });

  // 6. Log activities and emit WebSockets to both source and target properties
  const s = su(req);
  const oldRoomNum = oldRoom?.roomNumber ?? "?";
  const newRoomNum = newRoom.roomNumber;

  // Log in source property
  await logActivity({
    req,
    propertyId: sourcePropertyId,
    username: s.username,
    userId: s.userId,
    userRole: s.userRole,
    action: `نقل ساكن #${oldAssignment.profileId} من الغرفة ${oldRoomNum} إلى فندق ${targetName} الغرفة ${newRoomNum}`,
    actionType: "TRANSFER",
    module: "accommodation",
    entityType: "assignment",
    entityId: oldAssignment.id,
    details: {
      fromPropertyId: sourcePropertyId,
      toPropertyId: targetPropertyId,
      fromRoomNumber: oldRoomNum,
      toRoomNumber: newRoomNum,
      transferredBy: s.username,
      reason: transferReason,
    },
  });

  // Log in target property
  await logActivity({
    req,
    propertyId: targetPropertyId,
    username: s.username,
    userId: s.userId,
    userRole: s.userRole,
    action: `استقبال ساكن محوّل من فندق ${srcName} في الغرفة ${newRoomNum}`,
    actionType: "ASSIGN",
    module: "accommodation",
    entityType: "assignment",
    entityId: createdInTarget.newAssignment.id,
    details: {
      fromPropertyId: sourcePropertyId,
      toPropertyId: targetPropertyId,
      fromRoomNumber: oldRoomNum,
      toRoomNumber: newRoomNum,
      profileId: targetProfile.id,
      receivedBy: s.username,
    },
  });

  // WebSocket broadcasts
  broadcastToProperty(sourcePropertyId, {
    module: "accommodation",
    action: "transfer",
    entityId: oldAssignment.id,
  });
  if (oldRoom) {
    broadcastToProperty(sourcePropertyId, {
      module: "housing",
      action: "updated",
      entityId: oldRoom.id,
    });
  }
  broadcastToProperty(sourcePropertyId, {
    module: "dashboard",
    action: "sync",
  });

  // Target WebSocket broadcasts
  broadcastToProperty(targetPropertyId, {
    module: "accommodation",
    action: "created",
    entityId: createdInTarget.newAssignment.id,
  });
  broadcastToProperty(targetPropertyId, {
    module: "housing",
    action: "updated",
    entityId: newRoom.id,
  });
  broadcastToProperty(targetPropertyId, {
    module: "dashboard",
    action: "sync",
  });

  // 7. Archive transferred profile in source property if requested (preserving room logs & history intact!)
  await archiveSourceProfileOnTransfer(
    sourcePropertyId,
    oldAssignment.profileId,
    targetName,
    archiveSourceProfile,
  ).catch((delErr) => {
    logger.warn(
      { err: delErr },
      "[cross-property] archiveSourceProfileOnTransfer in executeCrossPropertyTransfer warning",
    );
  });

  return {
    success: true,
    updated: createdInTarget.newAssignment,
    oldRoom,
    newRoom,
    targetProfile,
    sourcePropertyId,
    targetPropertyId,
  };
}

/**
 * Locate a profile by primary key ID across property tenant schemas.
 *
 * `scope` is required so a caller cannot search every property by accident:
 * pass `propertyScopeOf(req)` for a request, or "all" only for background
 * jobs that run as the system. Properties outside the scope are never opened.
 */
export async function findProfileAcrossAllProperties(
  sourceProfileId: number,
  scope: PropertyScope,
): Promise<{ propertyId: number; profile: any } | null> {
  const allProperties = (
    await db
      .select({ id: propertiesTable.id, name: propertiesTable.name })
      .from(propertiesTable)
  ).filter((p) => scope === "all" || scope.includes(Number(p.id)));

  for (const prop of allProperties) {
    try {
      const [found] = await withTenant(prop.id, async (tenantDb) => {
        return tenantDb
          .select()
          .from(profilesTable)
          .where(eq(profilesTable.id, sourceProfileId))
          .limit(1);
      });
      if (found) {
        return { propertyId: prop.id, profile: found };
      }
    } catch (err) {
      // Continue searching next property
    }
  }

  return null;
}

/**
 * Locate an assignment by primary key ID across any property tenant schema.
 */
export async function findAssignmentAcrossAllProperties(
  assignmentId: number,
): Promise<{ propertyId: number; assignment: any } | null> {
  try {
    const allProperties = await db
      .select({ id: propertiesTable.id, name: propertiesTable.name })
      .from(propertiesTable);

    for (const prop of allProperties) {
      try {
        const [found] = await withTenant(prop.id, async (tenantDb) => {
          return tenantDb
            .select()
            .from(assignmentsTable)
            .where(eq(assignmentsTable.id, assignmentId))
            .limit(1);
        });
        if (found) {
          return { propertyId: prop.id, assignment: found };
        }
      } catch {
        // Continue searching next property
      }
    }
  } catch (err: any) {
    logger.error(
      { err },
      "[cross-property] Error in findAssignmentAcrossAllProperties",
    );
  }

  return null;
}

/**
 * Locate a room by primary key ID across any property tenant schema.
 */
export async function findRoomAcrossAllProperties(
  roomId: number,
): Promise<{ propertyId: number; room: any } | null> {
  try {
    const allProperties = await db
      .select({ id: propertiesTable.id, name: propertiesTable.name })
      .from(propertiesTable);

    for (const prop of allProperties) {
      try {
        const [found] = await withTenant(prop.id, async (tenantDb) => {
          return tenantDb
            .select()
            .from(roomsTable)
            .where(eq(roomsTable.id, roomId))
            .limit(1);
        });
        if (found) {
          return { propertyId: prop.id, room: found };
        }
      } catch {
        // Continue searching next property
      }
    }
  } catch (err: any) {
    logger.error(
      { err },
      "[cross-property] Error in findRoomAcrossAllProperties",
    );
  }

  return null;
}

/**
 * Locate a reservation by primary key ID across any property tenant schema.
 */
export async function findReservationAcrossAllProperties(
  reservationId: number,
): Promise<{ propertyId: number; reservation: any } | null> {
  try {
    const allProperties = await db
      .select({ id: propertiesTable.id, name: propertiesTable.name })
      .from(propertiesTable);

    for (const prop of allProperties) {
      try {
        const [found] = await withTenant(prop.id, async (tenantDb) => {
          return tenantDb
            .select()
            .from(reservationsTable)
            .where(eq(reservationsTable.id, reservationId))
            .limit(1);
        });
        if (found) {
          return { propertyId: prop.id, reservation: found };
        }
      } catch {
        // Continue searching next property
      }
    }
  } catch (err: any) {
    logger.error(
      { err },
      "[cross-property] Error in findReservationAcrossAllProperties",
    );
  }

  return null;
}

/**
 * Locate a guest hosting by primary key ID across any property tenant schema.
 */
export async function findHostingAcrossAllProperties(
  hostingId: number,
): Promise<{ propertyId: number; hosting: any } | null> {
  try {
    const allProperties = await db
      .select({ id: propertiesTable.id, name: propertiesTable.name })
      .from(propertiesTable);

    for (const prop of allProperties) {
      try {
        const [found] = await withTenant(prop.id, async (tenantDb) => {
          return tenantDb
            .select()
            .from(hostingsTable)
            .where(eq(hostingsTable.id, hostingId))
            .limit(1);
        });
        if (found) {
          return { propertyId: prop.id, hosting: found };
        }
      } catch {
        // Continue searching next property
      }
    }
  } catch (err: any) {
    logger.error(
      { err },
      "[cross-property] Error in findHostingAcrossAllProperties",
    );
  }

  return null;
}

/**
 * Self-healing routine to detect and resolve orphan assignments across all hotel schemas.
 * Clones the profile into the local tenant schema and updates the assignment profile_id.
 */
export async function healOrphanAssignments(): Promise<number> {
  let healedCount = 0;
  try {
    // Properties on the same tables would show one resident as several.
    const separate = onePerStorage(await listTenantStorage());
    const allProperties = (
      await db
        .select({ id: propertiesTable.id, name: propertiesTable.name })
        .from(propertiesTable)
    ).filter((p) => separate.has(p.id));

    for (const prop of allProperties) {
      const orphanAssignments = await withTenant(prop.id, async (tenantDb) => {
        const rows = await tenantDb
          .select({
            id: assignmentsTable.id,
            profileId: assignmentsTable.profileId,
            roomId: assignmentsTable.roomId,
            status: assignmentsTable.status,
          })
          .from(assignmentsTable)
          .leftJoin(
            profilesTable,
            eq(assignmentsTable.profileId, profilesTable.id),
          )
          .where(
            and(
              sql`${profilesTable.id} IS NULL`,
              sql`lower(${assignmentsTable.status}) = 'active'`,
            ),
          );
        return rows;
      }).catch(() => []);

      for (const orphan of orphanAssignments) {
        if (!orphan.profileId) continue;
        logger.info(
          `[auto-heal] Found orphan assignment #${orphan.id} in property ${prop.id} referencing missing profile ID ${orphan.profileId}`,
        );

        // Background auto-heal runs as the system, not for a request.
        const foundSource = await findProfileAcrossAllProperties(
          orphan.profileId,
          "all",
        );
        if (foundSource && foundSource.propertyId !== prop.id) {
          logger.info(
            `[auto-heal] Located missing profile in source property ${foundSource.propertyId} (${foundSource.profile.firstName} ${foundSource.profile.lastName})`,
          );

          const { targetProfile, targetName, srcName } =
            await syncProfileAcrossProperties({
              sourcePropertyId: foundSource.propertyId,
              targetPropertyId: prop.id,
              sourceProfileId: foundSource.profile.id,
              transferType: "PERMANENT",
            });

          await withTenant(prop.id, async (tenantDb) => {
            await tenantDb
              .update(assignmentsTable)
              .set({
                profileId: targetProfile.id,
                notes: sql`COALESCE(${assignmentsTable.notes}, '') || ' ' || ${`[تم تصحيح ومزامنة الملف من ${srcName}]`}`,
              })
              .where(eq(assignmentsTable.id, orphan.id));

            await tenantDb
              .update(profilesTable)
              .set({ status: "ACTIVE" })
              .where(eq(profilesTable.id, targetProfile.id));
          });

          // Close source assignment if still active in source property
          await closeSourceAssignmentOnTransfer(
            foundSource.propertyId,
            foundSource.profile.id,
            targetName,
          ).catch((e) =>
            logger.warn(
              { err: e },
              `[auto-heal] closeSourceAssignment warning`,
            ),
          );

          healedCount++;
          logger.info(
            `[auto-heal] ✅ Healed assignment #${orphan.id} in property ${prop.id} -> Linked to local profile #${targetProfile.id} (${targetProfile.firstName} ${targetProfile.lastName})`,
          );
        }
      }
    }

    // Run duplicate cleanup across properties
    const dedupedCount = await cleanupDuplicateTransferredProfiles();
    if (dedupedCount > 0) {
      logger.info(
        `[auto-heal] 🧹 Cleaned up ${dedupedCount} duplicate transferred profiles across properties.`,
      );
    }
  } catch (err: any) {
    logger.error({ err }, "[auto-heal] Error during healOrphanAssignments");
  }

  return healedCount;
}

const squash = (text: string | null | undefined): string =>
  String(text ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

/**
 * Whether two records with one staff code are one person. Each hotel numbers
 * its own people, so the code alone says nothing: two hotels both have an
 * "EMP-001". The national ID decides, and the full name where one is missing.
 */
export function isSamePerson(
  a: { nationalId?: string | null; fullName: string },
  b: { nationalId?: string | null; fullName: string },
): boolean {
  const [idA, idB] = [squash(a.nationalId), squash(b.nationalId)];
  if (idA && idB) return idA === idB;
  const [nameA, nameB] = [squash(a.fullName), squash(b.fullName)];
  return nameA !== "" && nameA === nameB;
}

/**
 * Deduplicate profiles across all hotel property schemas.
 * Ensures each employee (same staff code and isSamePerson) exists in ONLY ONE property.
 * If duplicates are found across properties:
 * - The profile with an ACTIVE assignment is prioritized as primary.
 * - If neither has an active assignment, the most recently assigned or created profile is prioritized.
 * - All other duplicate profiles are permanently deleted from their old properties.
 */
export async function cleanupDuplicateTransferredProfiles(): Promise<number> {
  let cleanedCount = 0;
  try {
    // Properties on the same tables would show one resident as several.
    const separate = onePerStorage(await listTenantStorage());
    const allProperties = (
      await db
        .select({ id: propertiesTable.id, name: propertiesTable.name })
        .from(propertiesTable)
    ).filter((p) => separate.has(p.id));

    interface ProfileEntry {
      propertyId: number;
      id: number;
      profileId: string;
      nationalId: string;
      firstName: string;
      lastName: string;
      fullName: string;
      status: string;
      createdAt: Date | string | null;
      hasActiveAssignment: boolean;
      latestAssignmentDate: string | null;
    }

    const allProfiles: ProfileEntry[] = [];

    for (const prop of allProperties) {
      const pRows = await withTenant(prop.id, async (tenantDb) => {
        return tenantDb
          .select({
            id: profilesTable.id,
            profileId: profilesTable.profileId,
            nationalId: profilesTable.nationalId,
            firstName: profilesTable.firstName,
            lastName: profilesTable.lastName,
            thirdName: profilesTable.thirdName,
            fourthName: profilesTable.fourthName,
            status: profilesTable.status,
            createdAt: profilesTable.createdAt,
          })
          .from(profilesTable);
      }).catch(() => []);

      for (const p of pRows) {
        const assignInfo = await withTenant(prop.id, async (tenantDb) => {
          const rows = await tenantDb
            .select({
              id: assignmentsTable.id,
              status: assignmentsTable.status,
              createdAt: assignmentsTable.createdAt,
            })
            .from(assignmentsTable)
            .where(eq(assignmentsTable.profileId, p.id));

          const hasActive = rows.some(
            (r) => r.status?.toLowerCase() === "active",
          );
          const latest =
            rows.length > 0
              ? rows.sort(
                  (a, b) =>
                    new Date(b.createdAt || 0).getTime() -
                    new Date(a.createdAt || 0).getTime(),
                )[0].createdAt
              : null;

          return {
            hasActive,
            latestDate: latest ? new Date(latest).toISOString() : null,
          };
        }).catch(() => ({ hasActive: false, latestDate: null }));

        allProfiles.push({
          propertyId: prop.id,
          id: p.id,
          profileId: p.profileId?.trim() || "",
          nationalId: p.nationalId?.trim() || "",
          firstName: p.firstName || "",
          lastName: p.lastName || "",
          fullName: fullNameOf(p),
          status: p.status || "",
          createdAt: p.createdAt,
          hasActiveAssignment: assignInfo.hasActive,
          latestAssignmentDate: assignInfo.latestDate,
        });
      }
    }

    const groups: Map<string, ProfileEntry[]> = new Map();

    for (const p of allProfiles) {
      const key = p.profileId || (p.nationalId ? `nat_${p.nationalId}` : null);
      if (!key) continue;

      if (!groups.has(key)) {
        groups.set(key, []);
      }
      groups.get(key)!.push(p);
    }

    const people = [...groups.values()].flatMap((sameCode) => {
      const found: ProfileEntry[][] = [];
      for (const p of sameCode) {
        const known = found.find((list) =>
          list.every((q) => isSamePerson(p, q)),
        );
        if (known) known.push(p);
        else found.push([p]);
      }
      return found;
    });

    for (const list of people) {
      const propertyIds = new Set(list.map((item) => item.propertyId));
      if (propertyIds.size <= 1) continue;

      list.sort((a, b) => {
        if (a.hasActiveAssignment && !b.hasActiveAssignment) return -1;
        if (!a.hasActiveAssignment && b.hasActiveAssignment) return 1;

        if (a.latestAssignmentDate && b.latestAssignmentDate) {
          return (
            new Date(b.latestAssignmentDate).getTime() -
            new Date(a.latestAssignmentDate).getTime()
          );
        }
        if (a.latestAssignmentDate && !b.latestAssignmentDate) return -1;
        if (!a.latestAssignmentDate && b.latestAssignmentDate) return 1;

        const dateA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
        const dateB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
        if (dateB !== dateA) return dateB - dateA;

        return b.id - a.id;
      });

      const primary = list[0];
      const duplicatesToDelete = list.slice(1);

      for (const dup of duplicatesToDelete) {
        if (dup.propertyId === primary.propertyId && dup.id === primary.id)
          continue;

        const targetPropName =
          allProperties.find((p) => p.id === primary.propertyId)?.name ||
          "فندق آخر";
        logger.info(
          `[dedup] Archiving duplicate profile #${dup.id} in property #${dup.propertyId} (${dup.firstName} ${dup.lastName}, code: ${dup.profileId}) -> Primary is #${primary.id} in property #${primary.propertyId} (${targetPropName})`,
        );

        await archiveSourceProfileOnTransfer(
          dup.propertyId,
          dup.id,
          targetPropName,
        );
        cleanedCount++;
      }
    }
  } catch (err: any) {
    logger.error(
      { err },
      "[dedup] Error during cleanupDuplicateTransferredProfiles",
    );
  }

  return cleanedCount;
}
