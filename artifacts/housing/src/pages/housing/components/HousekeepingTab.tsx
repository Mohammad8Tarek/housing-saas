import { useState, useMemo, useEffect } from "react";
import { Link } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import { useLanguage } from "@/context/LanguageContext";
import { useProperty } from "@/context/PropertyContext";
import { toast } from "sonner";
import { loadXlsx } from "@/lib/lazy-xlsx";
import { getExportFileName } from "@/lib/date-utils";
import { ensureOk, errorMessage } from "@/lib/api-response";
import { Checkbox } from "@/components/ui/checkbox";
import { BulkActionBar } from "@/components/ui/bulk-action-bar";
import { HousekeepingBoardFile } from "./HousekeepingBoardFile";
import {
  Brush,
  CheckCircle2,
  RotateCcw,
  Building2,
  Layers,
  BedDouble,
  Users,
  Wrench,
  Loader2,
  Ban,
  Sparkles,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { DebouncedSearchInput } from "@/components/ui/debounced-search-input";
import { DateInput } from "@/components/ui/date-input";
import { usePermission } from "@/hooks/use-permission";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { DataPagination } from "@/components/DataPagination";
import { useLookupValues, LOOKUP_CATEGORIES } from "@/hooks/use-lookup-values";

import { showApiError } from "@/lib/api-error";
interface HousekeepingTabProps {
  propertyId: number;
  buildings: any[];
  floors: any[];
  rooms: any[];
}

/**
 * The room types a room is normally recorded with, in Arabic, for a property
 * that has not named them itself in the room classification settings.
 */
const ROOM_TYPE_AR: Record<string, string> = {
  single: "فردية",
  double: "مزدوجة",
  twin: "مزدوجة بسريرين",
  triple: "ثلاثية",
  quad: "رباعية",
  suite: "جناح",
  studio: "استوديو",
  shared: "مشتركة",
  dormitory: "سكن جماعي",
  standard: "قياسية",
  deluxe: "ديلوكس",
  superior: "سوبيريور",
  executive: "تنفيذية",
};

export function HousekeepingTab({
  propertyId,
  buildings = [],
  floors = [],
  rooms = [],
}: HousekeepingTabProps) {
  const { language } = useLanguage();
  const ar = language === "ar";
  const { propertySlug } = useProperty() as { propertySlug?: string };
  const queryClient = useQueryClient();
  const { can, isSuperAdmin } = usePermission();

  const canEditHsk =
    isSuperAdmin ||
    can("housekeeping", "edit") ||
    can("housekeeping", "view") ||
    can("maintenance", "view_housekeeping");
  // Taking a room out of service opens a maintenance ticket, and POST
  // /maintenance accepts create or edit, not view. Offering it to a viewer would
  // half-finish the action: the room status would change and the ticket would be
  // refused.
  const canCreateHsk =
    isSuperAdmin ||
    can("housekeeping", "create") ||
    can("housekeeping", "edit");
  const canExportHsk = isSuperAdmin || can("housekeeping", "export");
  // The board file answers to its own routes, not to the room cards: the export
  // route checks housekeeping.export and the import route housekeeping.edit, so
  // a view-only user is not offered a button the API would refuse.
  const canExportBoard = isSuperAdmin || can("housekeeping", "export");
  const canImportBoard = isSuperAdmin || can("housekeeping", "edit");

  // Room types are stored as their lookup value; the board shows the Arabic
  // name the property gave that value, and falls back to the stored one.
  const { data: roomTypeValues = [] } = useLookupValues(
    propertyId,
    LOOKUP_CATEGORIES.ROOM_TYPE,
  );
  const roomTypeLabel = (value?: string | null) => {
    const raw = String(value ?? "").trim();
    if (!raw) return ar ? "قياسي" : "Standard";
    if (!ar) return raw;
    const match = roomTypeValues.find(
      (t) => t.value.trim().toLowerCase() === raw.toLowerCase(),
    );
    return match?.valueAr?.trim() || ROOM_TYPE_AR[raw.toLowerCase()] || raw;
  };

  // Filters state
  const [buildingFilter, setBuildingFilter] = useState<string>("all");
  const [floorFilter, setFloorFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [search, setSearch] = useState<string>("");

  // Loading state for updating rooms
  const [updatingId, setUpdatingId] = useState<number | null>(null);

  // OOS/OOO Modal State
  const [oosRoom, setOosRoom] = useState<any | null>(null);
  const [oosType, setOosType] = useState<"out_of_service" | "out_of_order">(
    "out_of_service",
  );
  const [oosReason, setOosReason] = useState("");
  const [oosStartDate, setOosStartDate] = useState("");
  const [oosEndDate, setOosEndDate] = useState("");
  const [isSubmittingOos, setIsSubmittingOos] = useState(false);
  // Set once the ticket exists, so a retry after a failed room update does not
  // create a second ticket for the same room.
  const [oosTicketId, setOosTicketId] = useState<number | null>(null);

  // Lookup maps for buildings and floors
  const buildingMap = useMemo(() => {
    const map = new Map<number, string>();
    for (const b of buildings) {
      map.set(Number(b.id), b.name);
    }
    return map;
  }, [buildings]);

  const floorMap = useMemo(() => {
    const map = new Map<number, string>();
    for (const f of floors) {
      const label = f.floorNumber
        ? `${ar ? "الطابق" : "Floor"} ${f.floorNumber}`
        : f.name || `#${f.id}`;
      map.set(Number(f.id), label);
    }
    return map;
  }, [floors, ar]);

  // Floors filtered by selected building (if any)
  const filteredFloorOptions = useMemo(() => {
    if (buildingFilter === "all") return floors;
    return floors.filter((f) => String(f.buildingId) === buildingFilter);
  }, [floors, buildingFilter]);

  // Stats calculations
  const totalRoomsCount = rooms.length;

  const cleanAvailableCount = useMemo(() => {
    return rooms.filter((r) => {
      const s = (r.status || "").toLowerCase().trim();
      return s === "available" || s === "clean" || s === "vacant";
    }).length;
  }, [rooms]);

  const occupiedCleanCount = useMemo(() => {
    return rooms.filter((r) => {
      const s = (r.status || "").toLowerCase().trim();
      return s === "occupied" || s === "occupied_clean";
    }).length;
  }, [rooms]);

  const dirtyCount = useMemo(() => {
    return rooms.filter((r) => {
      const s = (r.status || "").toLowerCase().trim();
      return s === "dirty" || s === "vacant_dirty";
    }).length;
  }, [rooms]);

  const occupiedDirtyCount = useMemo(() => {
    return rooms.filter((r) => {
      const s = (r.status || "").toLowerCase().trim();
      return s === "occupied_dirty";
    }).length;
  }, [rooms]);

  const needsCleaningTotalCount = dirtyCount + occupiedDirtyCount;

  const oosCount = useMemo(() => {
    return rooms.filter((r) => {
      const s = (r.status || "").toLowerCase().trim();
      return (
        s === "out_of_service" ||
        s === "oos" ||
        s === "maintenance" ||
        s === "out_of_order"
      );
    }).length;
  }, [rooms]);

  // Filtered rooms based on user selection
  const filteredRooms = useMemo(() => {
    return rooms.filter((r) => {
      const s = (r.status || "").toLowerCase().trim();

      // Status filter
      if (statusFilter === "clean") {
        if (
          s !== "available" &&
          s !== "clean" &&
          s !== "vacant" &&
          s !== "inspected"
        )
          return false;
      } else if (statusFilter === "occupied") {
        if (s !== "occupied" && s !== "occupied_clean") return false;
      } else if (statusFilter === "needs_cleaning") {
        if (
          s !== "dirty" &&
          s !== "vacant_dirty" &&
          s !== "occupied_dirty" &&
          s !== "in_cleaning" &&
          s !== "cleaning"
        )
          return false;
      } else if (statusFilter === "dirty") {
        if (s !== "dirty" && s !== "vacant_dirty") return false;
      } else if (statusFilter === "occupied_dirty") {
        if (s !== "occupied_dirty") return false;
      } else if (statusFilter === "inspected") {
        if (s !== "inspected") return false;
      } else if (statusFilter === "in_cleaning") {
        if (s !== "in_cleaning" && s !== "cleaning") return false;
      } else if (statusFilter === "out_of_service") {
        if (
          s !== "out_of_service" &&
          s !== "oos" &&
          s !== "maintenance" &&
          s !== "out_of_order"
        )
          return false;
      }

      // Building filter
      if (buildingFilter !== "all" && String(r.buildingId) !== buildingFilter) {
        return false;
      }

      // Floor filter
      if (floorFilter !== "all" && String(r.floorId) !== floorFilter) {
        return false;
      }

      // Search filter
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        const matchNumber = (r.roomNumber || "").toLowerCase().includes(q);
        const matchType = (r.roomType || "").toLowerCase().includes(q);
        if (!matchNumber && !matchType) return false;
      }

      return true;
    });
  }, [rooms, statusFilter, buildingFilter, floorFilter, search]);

  // Pagination state
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(12);

  // Bulk actions state
  const [selectedRoomIds, setSelectedRoomIds] = useState<Set<number>>(
    new Set(),
  );
  const [isBulkLoading, setIsBulkLoading] = useState(false);

  // Reset page & selection when filters change
  useEffect(() => {
    setCurrentPage(1);
    setSelectedRoomIds(new Set());
  }, [filteredRooms]);

  const paginatedRooms = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredRooms.slice(start, start + pageSize);
  }, [filteredRooms, currentPage, pageSize]);

  const toggleSelectRoom = (id: number) => {
    setSelectedRoomIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const allPageSelected =
    paginatedRooms.length > 0 &&
    paginatedRooms.every((r) => selectedRoomIds.has(r.id));

  const toggleSelectPage = () => {
    if (allPageSelected) {
      setSelectedRoomIds((prev) => {
        const next = new Set(prev);
        paginatedRooms.forEach((r) => next.delete(r.id));
        return next;
      });
    } else {
      setSelectedRoomIds((prev) => {
        const next = new Set(prev);
        paginatedRooms.forEach((r) => next.add(r.id));
        return next;
      });
    }
  };

  const refreshHousekeepingData = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["rooms"] }),
      queryClient.invalidateQueries({ queryKey: ["/api/rooms"] }),
      queryClient.invalidateQueries({ queryKey: ["/api/maintenance"] }),
      queryClient.invalidateQueries(),
    ]);
  };

  const handleBulkClean = async () => {
    if (selectedRoomIds.size === 0) return;
    setIsBulkLoading(true);
    const targetRooms = rooms.filter((r) => selectedRoomIds.has(r.id));
    try {
      // Every room is checked on its own: a refusal on one must not be
      // reported as "all N cleaned", and the ones that did change are named.
      const settled = await Promise.allSettled(
        targetRooms.map(async (r) => {
          const norm = (r.status || "").toLowerCase().trim();
          const nextStatus =
            norm === "occupied_dirty" ? "occupied" : "available";
          const res = await fetch(`/api/rooms/${r.id}/status`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ propertyId, status: nextStatus }),
          });
          await ensureOk(
            res,
            ar ? "تعذّر تحديث حالة الغرفة" : "Could not update the room",
          );
        }),
      );
      const refused = settled.filter((x) => x.status === "rejected");
      const done = settled.length - refused.length;
      if (done > 0) {
        toast.success(
          ar ? `تم تنظيف وتحديث ${done} غرف` : `Marked ${done} rooms as clean`,
        );
      }
      if (refused.length > 0) {
        const first = refused[0] as PromiseRejectedResult;
        const reason = errorMessage(
          first.reason,
          ar ? "تعذّر تحديث حالة الغرفة" : "Could not update the room",
        );
        toast.error(
          ar
            ? `تعذّر تحديث ${refused.length} ${refused.length === 1 ? "غرفة" : "غرف"}: ${reason}`
            : refused.length === 1
              ? `1 room was not updated: ${reason}`
              : `${refused.length} rooms were not updated: ${reason}`,
        );
      }
      setSelectedRoomIds(new Set());
      await refreshHousekeepingData();
    } finally {
      setIsBulkLoading(false);
    }
  };

  const handleBulkDirty = async () => {
    if (selectedRoomIds.size === 0) return;
    setIsBulkLoading(true);
    const targetRooms = rooms.filter((r) => selectedRoomIds.has(r.id));
    try {
      // Same as bulk clean: one refusal must not read as "all N marked".
      const settled = await Promise.allSettled(
        targetRooms.map(async (r) => {
          const res = await fetch(`/api/rooms/${r.id}/status`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ propertyId, status: "dirty" }),
          });
          await ensureOk(
            res,
            ar ? "تعذّر تحديث حالة الغرفة" : "Could not update the room",
          );
        }),
      );
      const refused = settled.filter((x) => x.status === "rejected");
      const done = settled.length - refused.length;
      if (done > 0) {
        toast.success(
          ar
            ? `تم تحديد ${done} ${done === 1 ? "غرفة" : "غرف"} كغير نظيفة`
            : done === 1
              ? "Marked 1 room as dirty"
              : `Marked ${done} rooms as dirty`,
        );
      }
      if (refused.length > 0) {
        const first = refused[0] as PromiseRejectedResult;
        const reason = errorMessage(
          first.reason,
          ar ? "تعذّر تحديث حالة الغرفة" : "Could not update the room",
        );
        toast.error(
          ar
            ? `تعذّر تحديث ${refused.length} ${refused.length === 1 ? "غرفة" : "غرف"}: ${reason}`
            : refused.length === 1
              ? `1 room was not updated: ${reason}`
              : `${refused.length} rooms were not updated: ${reason}`,
        );
      }
      setSelectedRoomIds(new Set());
      await refreshHousekeepingData();
    } finally {
      setIsBulkLoading(false);
    }
  };

  const handleBulkExportExcel = async () => {
    const target =
      selectedRoomIds.size > 0
        ? rooms.filter((r) => selectedRoomIds.has(r.id))
        : filteredRooms;
    const rows = target.map((r) => ({
      [ar ? "رقم الغرفة" : "Room Number"]: r.roomNumber,
      [ar ? "المبنى" : "Building"]:
        buildingMap.get(Number(r.buildingId)) || r.buildingId || "",
      [ar ? "الطابق" : "Floor"]:
        floorMap.get(Number(r.floorId)) || r.floorId || "",
      [ar ? "نوع الغرفة" : "Room Type"]: roomTypeLabel(r.roomType),
      [ar ? "السعة" : "Capacity"]: r.capacity || 1,
      [ar ? "الحالة" : "Status"]: getStatusBadge(
        (r.status || "").toLowerCase().trim(),
      ).label,
    }));
    const XLSX = await loadXlsx();
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Housekeeping");
    XLSX.writeFile(wb, getExportFileName("Housekeeping_Rooms", "xlsx"));
  };

  // Quick Action Handler
  const handleUpdateStatus = async (room: any, newStatus: string) => {
    setUpdatingId(room.id);
    try {
      const res = await fetch(`/api/rooms/${room.id}/status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ propertyId, status: newStatus }),
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(
          errData.error ||
            (ar ? "فشل تحديث حالة الغرفة" : "Failed to update room status"),
        );
      }

      await refreshHousekeepingData();

      if (newStatus === "available") {
        toast.success(
          ar
            ? `تم تحديث الغرفة ${room.roomNumber} وجعلها جاهزة/نظيفة`
            : `Room ${room.roomNumber} marked clean & available`,
        );
      } else if (newStatus === "inspected") {
        toast.success(
          ar
            ? `تم فحص واعتماد الغرفة ${room.roomNumber} بنجاح`
            : `Room ${room.roomNumber} marked as inspected & verified`,
        );
      } else if (newStatus === "in_cleaning") {
        toast.success(
          ar
            ? `تم بدء أعمال تنظيف الغرفة ${room.roomNumber}`
            : `Room ${room.roomNumber} marked in cleaning`,
        );
      } else if (newStatus === "occupied") {
        toast.success(
          ar
            ? `تم تنظيف الغرفة المشغولة ${room.roomNumber} بنجاح`
            : `Room ${room.roomNumber} cleaned (Occupied Clean)`,
        );
      } else {
        toast.success(
          ar
            ? `تم تحديث حالة الغرفة ${room.roomNumber} بنجاح`
            : `Room ${room.roomNumber} status updated successfully`,
        );
      }
    } catch (err: any) {
      showApiError(
        err,
        ar ? "حدث خطأ أثناء تحديث حالة الغرفة" : "Failed to update room status",
      );
    } finally {
      setUpdatingId(null);
    }
  };

  const handleSubmitOos = async () => {
    if (!oosRoom) return;
    if (!oosStartDate || !oosEndDate) {
      toast.error(
        ar
          ? "يرجى تحديد تاريخ البداية والنهاية"
          : "Please select start and end dates",
      );
      return;
    }

    setIsSubmittingOos(true);
    const targetStatus =
      oosType === "out_of_order" ? "out_of_order" : "out_of_service";
    let ticketId = oosTicketId;
    try {
      const descriptionWithDates = `[${oosStartDate} to ${oosEndDate}] ${oosReason || (oosType === "out_of_order" ? "Out of Order" : "Out of Service")}`;

      // 1. The tracking ticket. Skipped on a retry: a ticket that already saved
      //    must not be created a second time for the same room.
      if (ticketId == null) {
        const ticketRes = await fetch("/api/maintenance", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            propertyId,
            roomId: oosRoom.id,
            category: "housekeeping",
            problemType: oosType, // out_of_service or out_of_order
            description: descriptionWithDates,
            priority: "high",
            dueDate: new Date(oosEndDate).toISOString(),
          }),
        });
        await ensureOk(
          ticketRes,
          ar ? "تعذّر إنشاء التذكرة" : "Could not create the ticket",
        );
        const created = await ticketRes.json().catch(() => null);
        const createdId = created?.id ?? created?.data?.id ?? null;
        if (createdId != null) {
          ticketId = Number(createdId);
          setOosTicketId(ticketId);
        }
      }

      // 2. The room itself. A housekeeping ticket only moves the room to
      //    dirty/occupied_dirty, so the out-of-service or out-of-order state is
      //    set here. A refused room update must not be reported as success.
      const roomRes = await fetch(`/api/rooms/${oosRoom.id}/status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ propertyId, status: targetStatus }),
      });
      await ensureOk(
        roomRes,
        ar ? "تعذّر تغيير حالة الغرفة" : "Could not change the room status",
      );

      setOosRoom(null);
      setOosTicketId(null);
      setOosReason("");
      setOosStartDate("");
      setOosEndDate("");

      await refreshHousekeepingData();
      toast.success(
        ar
          ? "تم إغلاق الغرفة وإنشاء التذكرة"
          : "Room closed and ticket created",
      );
    } catch (err: any) {
      if (ticketId != null) {
        // Half done: name the half that saved, the half that did not, and that
        // pressing again retries only the room.
        const serverMessage = err?.message ? ` (${err.message})` : "";
        toast.error(
          ar
            ? `تم حفظ التذكرة رقم ${ticketId}، لكن حالة الغرفة لم تتغيّر${serverMessage}. اضغط مرة أخرى لإعادة محاولة تغيير حالة الغرفة فقط؛ لن تُنشأ تذكرة ثانية.`
            : `Ticket #${ticketId} was saved, but the room status did not change${serverMessage}. Press again to retry only the room status; no second ticket will be created.`,
        );
      } else {
        toast.error(
          errorMessage(
            err,
            ar ? "تعذّر إغلاق الغرفة" : "Could not close the room",
          ),
        );
      }
    } finally {
      setIsSubmittingOos(false);
    }
  };

  // Helper for status badge styling
  const getStatusBadge = (status: string) => {
    const s = (status || "").toLowerCase().trim();
    if (s === "available" || s === "clean" || s === "vacant") {
      return {
        className:
          "bg-status-approved-bg text-status-approved-text border-status-approved-text/40",
        label: ar ? "نظيفة وجاهزة" : "Clean & Ready",
      };
    }
    if (s === "occupied" || s === "occupied_clean") {
      return {
        className:
          "bg-blue-100 text-blue-800 dark:bg-blue-950/80 dark:text-blue-300 border-blue-300 dark:border-blue-800",
        label: ar ? "مشغولة نظيفة" : "Occupied Clean",
      };
    }
    if (s === "inspected") {
      return {
        className:
          "bg-teal-100 text-teal-800 dark:bg-teal-950/80 dark:text-teal-300 border-teal-300 dark:border-teal-800",
        label: ar ? "تم الفحص / معتمدة" : "Inspected",
      };
    }
    if (s === "in_cleaning" || s === "cleaning") {
      return {
        className:
          "bg-sky-100 text-sky-800 dark:bg-sky-950/80 dark:text-sky-300 border-sky-300 dark:border-sky-800",
        label: ar ? "جاري التنظيف" : "In Cleaning",
      };
    }
    if (s === "dirty" || s === "vacant_dirty") {
      return {
        className:
          "bg-orange-100 text-orange-800 dark:bg-orange-950/80 dark:text-orange-300 border-orange-300 dark:border-orange-800",
        label: ar ? "تحتاج تنظيف" : "Dirty (Vacant)",
      };
    }
    if (s === "occupied_dirty") {
      return {
        className:
          "bg-purple-100 text-purple-800 dark:bg-purple-950/80 dark:text-purple-300 border-purple-300 dark:border-purple-800",
        label: ar ? "مشغولة تحتاج تنظيف" : "Occupied Dirty",
      };
    }
    if (s === "out_of_service" || s === "oos" || s === "maintenance") {
      return {
        className:
          "bg-status-low-bg text-status-low-text border-status-low-text/40",
        label: ar ? "صيانة مؤقتة" : "Out of Service",
      };
    }
    if (s === "out_of_order") {
      return {
        className:
          "bg-status-rejected-bg text-status-rejected-text border-status-rejected-text/40",
        label: ar ? "خارج الخدمة" : "Out of Order",
      };
    }
    return {
      className: "bg-muted text-muted-foreground border-border",
      label: status || (ar ? "أخرى" : "Other"),
    };
  };

  return (
    <div className="space-y-6">
      {/* ── 1. STATS ROW (5 INTERACTIVE CARDS) ── */}
      <div className="grid gap-3 grid-cols-2 sm:grid-cols-3 lg:grid-cols-5">
        {/* Total Rooms */}
        <div
          onClick={() => setStatusFilter("all")}
          className={`cursor-pointer p-4 rounded-xl border bg-card text-card-foreground shadow-xs transition-all hover:shadow-md ${
            statusFilter === "all"
              ? "ring-2 ring-primary border-primary bg-primary/5"
              : "border-border hover:border-primary/40"
          }`}
        >
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold text-foreground/80">
              {ar ? "إجمالي الغرف" : "Total Rooms"}
            </span>
            <div className="p-1.5 rounded-lg bg-muted text-muted-foreground">
              <Building2 className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-black text-foreground">
            {totalRoomsCount}
          </div>
          <p className="text-xs text-muted-foreground mt-1">
            {ar ? "جميع غرف السكن المسجلة" : "All registered rooms"}
          </p>
        </div>

        {/* Clean & Ready */}
        <div
          onClick={() => setStatusFilter("clean")}
          className={`cursor-pointer p-4 rounded-xl border bg-card text-card-foreground shadow-xs transition-all hover:shadow-md border-emerald-200/80  bg-gradient-to-br from-emerald-50/40 to-background dark:from-emerald-950/10 ${
            statusFilter === "clean"
              ? "ring-2 ring-status-approved-text border-status-approved-text"
              : "hover:border-status-approved-text/60"
          }`}
        >
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold text-status-approved-text">
              {ar ? "جاهزة ونظيفة" : "Clean & Ready"}
            </span>
            <div className="p-1.5 rounded-lg bg-status-approved-bg text-status-approved-text">
              <CheckCircle2 className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-black text-status-approved-text">
            {cleanAvailableCount}
          </div>
          <p className="text-xs text-muted-foreground mt-1">
            {ar ? "شاغرة وجاهزة للتسكين فوراً" : "Vacant & ready for check-in"}
          </p>
        </div>

        {/* Occupied Clean */}
        <div
          onClick={() => setStatusFilter("occupied")}
          className={`cursor-pointer p-4 rounded-xl border bg-card text-card-foreground shadow-xs transition-all hover:shadow-md border-blue-200/80 dark:border-blue-900/40 bg-gradient-to-br from-blue-50/40 to-background dark:from-blue-950/10 ${
            statusFilter === "occupied"
              ? "ring-2 ring-blue-500 border-blue-500"
              : "hover:border-blue-400/60"
          }`}
        >
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold text-blue-700 dark:text-blue-400">
              {ar ? "مشغولة نظيفة" : "Occupied Clean"}
            </span>
            <div className="p-1.5 rounded-lg bg-blue-100 dark:bg-blue-900/40 text-blue-600 dark:text-blue-400">
              <Users className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-black text-blue-600 dark:text-blue-400">
            {occupiedCleanCount}
          </div>
          <p className="text-xs text-muted-foreground mt-1">
            {ar ? "غرف مسكونة بحالة نظيفة" : "Occupied in clean condition"}
          </p>
        </div>

        {/* Needs Cleaning (Dirty Vacant + Occupied Dirty) */}
        <div
          onClick={() => setStatusFilter("needs_cleaning")}
          className={`cursor-pointer p-4 rounded-xl border bg-card text-card-foreground shadow-xs transition-all hover:shadow-md border-orange-200/80 dark:border-orange-900/40 bg-gradient-to-br from-orange-50/40 to-background dark:from-orange-950/10 ${
            statusFilter === "needs_cleaning" ||
            statusFilter === "dirty" ||
            statusFilter === "occupied_dirty"
              ? "ring-2 ring-orange-500 border-orange-500"
              : "hover:border-orange-400/60"
          }`}
        >
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold text-orange-700 dark:text-orange-400">
              {ar ? "تحتاج تنظيف" : "Needs Cleaning"}
            </span>
            <div className="p-1.5 rounded-lg bg-orange-100 dark:bg-orange-900/40 text-orange-600 dark:text-orange-400">
              <Brush className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-black text-orange-600 dark:text-orange-400">
            {needsCleaningTotalCount}
          </div>
          <p className="text-xs text-muted-foreground mt-1">
            {dirtyCount} {ar ? "شاغرة" : "vacant"} • {occupiedDirtyCount}{" "}
            {ar ? "مشغولة" : "occupied"}
          </p>
        </div>

        {/* Out of Service / Order */}
        <div
          onClick={() => setStatusFilter("out_of_service")}
          className={`cursor-pointer p-4 rounded-xl border bg-card text-card-foreground shadow-xs transition-all hover:shadow-md border-slate-200 dark:border-slate-800 bg-gradient-to-br from-slate-50/50 to-background dark:from-slate-900/20 ${
            statusFilter === "out_of_service"
              ? "ring-2 ring-slate-500 border-slate-500"
              : "hover:border-slate-400/60"
          }`}
        >
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              {ar ? "خارج الخدمة / صيانة" : "Out of Service"}
            </span>
            <div className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400">
              <Wrench className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-black text-slate-700 dark:text-slate-300">
            {oosCount}
          </div>
          <p className="text-xs text-muted-foreground mt-1">
            {ar ? "غرف بصيانة مؤقتة أو مغلقة" : "Rooms out of service or order"}
          </p>
        </div>
      </div>

      {/* ── 2. FILTERS ── */}
      <div className="flex flex-wrap items-center gap-3 p-4 bg-card border rounded-xl shadow-xs">
        {/* Building Select */}
        <div className="flex-1 min-w-[150px]">
          <label className="text-xs font-medium text-muted-foreground block mb-1.5">
            {ar ? "المبنى" : "Building"}
          </label>
          <Select
            value={buildingFilter}
            onValueChange={(val) => {
              setBuildingFilter(val);
              setFloorFilter("all");
            }}
          >
            <SelectTrigger className="h-9 text-xs">
              <SelectValue
                placeholder={ar ? "جميع المباني" : "All Buildings"}
              />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">
                {ar ? "جميع المباني" : "All Buildings"}
              </SelectItem>
              {buildings.map((b) => (
                <SelectItem key={b.id} value={String(b.id)}>
                  {b.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {/* Floor Select */}
        <div className="flex-1 min-w-[150px]">
          <label className="text-xs font-medium text-muted-foreground block mb-1.5">
            {ar ? "الطابق" : "Floor"}
          </label>
          <Select value={floorFilter} onValueChange={setFloorFilter}>
            <SelectTrigger className="h-9 text-xs">
              <SelectValue placeholder={ar ? "جميع الطوابق" : "All Floors"} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">
                {ar ? "جميع الطوابق" : "All Floors"}
              </SelectItem>
              {filteredFloorOptions.map((f) => (
                <SelectItem key={f.id} value={String(f.id)}>
                  {f.floorNumber
                    ? ar
                      ? `الطابق ${f.floorNumber}`
                      : `Floor ${f.floorNumber}`
                    : f.name || `#${f.id}`}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {/* Status Filter */}
        <div className="flex-1 min-w-[180px]">
          <label className="text-xs font-medium text-muted-foreground block mb-1.5">
            {ar ? "الحالة" : "Status"}
          </label>
          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger className="h-9 text-xs">
              <SelectValue placeholder={ar ? "الكل" : "All"} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">
                {ar ? "الكل (جميع الغرف)" : "All Rooms"}
              </SelectItem>
              <SelectItem value="clean">
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-status-approved-text shrink-0" />
                  <span>
                    {ar ? "شاغرة نظيفة / جاهزة" : "Clean & Ready (Vacant)"}
                  </span>
                </div>
              </SelectItem>
              <SelectItem value="occupied">
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-blue-500 shrink-0" />
                  <span>{ar ? "مشغولة نظيفة" : "Occupied Clean"}</span>
                </div>
              </SelectItem>
              <SelectItem value="needs_cleaning">
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-orange-500 shrink-0" />
                  <span>
                    {ar ? "تحتاج تنظيف (شامل)" : "Needs Cleaning (All)"}
                  </span>
                </div>
              </SelectItem>
              <SelectItem value="dirty">
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-status-low-text shrink-0" />
                  <span>{ar ? "شاغرة غير نظيفة" : "Dirty (Vacant)"}</span>
                </div>
              </SelectItem>
              <SelectItem value="occupied_dirty">
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-purple-500 shrink-0" />
                  <span>{ar ? "مشغولة تحتاج تنظيف" : "Occupied Dirty"}</span>
                </div>
              </SelectItem>
              <SelectItem value="inspected">
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-teal-500 shrink-0" />
                  <span>{ar ? "تم الفحص / معتمدة" : "Inspected"}</span>
                </div>
              </SelectItem>
              <SelectItem value="in_cleaning">
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-sky-500 shrink-0" />
                  <span>{ar ? "جاري التنظيف" : "In Cleaning"}</span>
                </div>
              </SelectItem>
              <SelectItem value="out_of_service">
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-slate-400 shrink-0" />
                  <span>
                    {ar ? "خارج الخدمة / صيانة" : "Out of Service / Order"}
                  </span>
                </div>
              </SelectItem>
            </SelectContent>
          </Select>
        </div>

        {/* Room Search */}
        <div className="flex-1 min-w-[150px]">
          <label className="text-xs font-medium text-muted-foreground block mb-1.5">
            {ar ? "بحث برقم الغرفة" : "Search Room"}
          </label>
          <DebouncedSearchInput
            value={search}
            onDebouncedChange={setSearch}
            delay={300}
            placeholder={ar ? "رقم الغرفة أو النوع..." : "Room # or type..."}
            inputClassName="h-9 text-xs"
          />
        </div>

        {/* The board as a file: export it, mark it up, bring it back */}
        <div className="w-full pt-1">
          <HousekeepingBoardFile
            propertyId={propertyId}
            canExport={canExportBoard}
            canImport={canImportBoard}
            ar={ar}
            onImported={() => {
              queryClient.invalidateQueries({ queryKey: ["/api/rooms"] });
            }}
          />
        </div>
      </div>

      {/* ── 3. ROOM CARDS GRID / EMPTY STATE ── */}
      {rooms.length === 0 ? (
        /* Empty State: No rooms at all */
        <div className="flex flex-col items-center justify-center py-16 px-4 text-center border rounded-2xl bg-card shadow-xs">
          <div className="w-16 h-16 rounded-full bg-status-approved-bg flex items-center justify-center text-status-approved-text mb-4 shadow-xs">
            <CheckCircle2 className="w-10 h-10" />
          </div>
          <h3 className="text-xl font-bold text-status-approved-text">
            {ar ? "لا توجد غرف مضافة!" : "No rooms added!"}
          </h3>
          <p className="text-sm text-muted-foreground mt-1 max-w-md">
            {ar
              ? "يرجى إضافة الغرف إلى الفندق للبدء."
              : "Please add rooms to the property to begin."}
          </p>
        </div>
      ) : filteredRooms.length === 0 ? (
        /* Empty State: Filter matched nothing */
        <div className="flex flex-col items-center justify-center py-14 px-4 text-center border rounded-2xl bg-card shadow-xs">
          <p className="text-base font-semibold text-muted-foreground">
            {ar
              ? "لا توجد غرف تطابق معايير الفلترة المحددة"
              : "No rooms match the selected filters"}
          </p>
          <Button
            variant="ghost"
            size="sm"
            className="mt-3 text-xs text-primary"
            onClick={() => {
              setBuildingFilter("all");
              setFloorFilter("all");
              setStatusFilter("all");
              setSearch("");
            }}
          >
            {ar ? "إعادة تعيين الفلاتر" : "Reset filters"}
          </Button>
        </div>
      ) : (
        /* Room cards grid */
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-4 py-1">
            <div className="flex items-center gap-2">
              <Checkbox
                id="select-all-hk-rooms"
                checked={allPageSelected}
                onCheckedChange={toggleSelectPage}
              />
              <label
                htmlFor="select-all-hk-rooms"
                className="text-xs font-semibold cursor-pointer text-muted-foreground select-none"
              >
                {ar ? "تحديد كل غرف الصفحة" : "Select all on page"}
              </label>
            </div>
            {selectedRoomIds.size > 0 && (
              <span className="text-xs text-primary font-bold">
                {selectedRoomIds.size} {ar ? "غرفة محددة" : "rooms selected"}
              </span>
            )}
          </div>

          {canEditHsk && (
            <BulkActionBar
              count={selectedRoomIds.size}
              onClear={() => setSelectedRoomIds(new Set())}
              onExportExcel={canExportHsk ? handleBulkExportExcel : undefined}
              ar={ar}
              actions={[
                {
                  label: ar ? "تنظيف المحدد" : "Mark Cleaned",
                  variant: "default",
                  onClick: handleBulkClean,
                  disabled: isBulkLoading,
                  icon: isBulkLoading ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <CheckCircle2 className="w-3.5 h-3.5" />
                  ),
                },
                {
                  label: ar ? "تحديد كغير نظيفة" : "Mark Dirty",
                  variant: "outline",
                  onClick: handleBulkDirty,
                  disabled: isBulkLoading,
                  icon: <Brush className="w-3.5 h-3.5 text-orange-500" />,
                },
              ]}
            />
          )}

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {paginatedRooms.map((room) => {
              const normStatus = (room.status || "").toLowerCase().trim();
              const badge = getStatusBadge(normStatus);
              const isSelected = selectedRoomIds.has(room.id);

              const buildingName = room.buildingId
                ? buildingMap.get(Number(room.buildingId)) ||
                  `Building ${room.buildingId}`
                : ar
                  ? "غير محدد"
                  : "Unassigned";

              const floorName = room.floorId
                ? floorMap.get(Number(room.floorId)) || `Floor ${room.floorId}`
                : ar
                  ? "طابق غير محدد"
                  : "No Floor";

              const isUpdating = updatingId === room.id;

              return (
                <div
                  key={room.id}
                  className={`p-4 rounded-xl border bg-card shadow-sm hover:shadow-md transition-all flex flex-col justify-between ${
                    isSelected
                      ? "border-primary ring-2 ring-primary/20 bg-primary/5"
                      : ""
                  }`}
                >
                  <div>
                    {/* Header: Checkbox + Room number + Badge */}
                    <div className="flex items-start justify-between gap-2 mb-2">
                      <div className="flex items-start gap-2.5 min-w-0">
                        <Checkbox
                          checked={isSelected}
                          onCheckedChange={() => toggleSelectRoom(room.id)}
                          className="mt-1"
                        />
                        <div className="min-w-0">
                          {/* The room number opens the room's own record: who
                              is in it, who has been, and what state it is in.
                              The board stays the place work is pressed. */}
                          <Link
                            href={`/${propertySlug || "all"}/housing/rooms/${room.id}`}
                            className="text-2xl font-black tracking-tight text-primary hover:underline"
                          >
                            {room.roomNumber}
                          </Link>
                          <div className="text-xs sm:text-xs text-muted-foreground flex items-center gap-1.5 mt-0.5 whitespace-nowrap">
                            <Building2 className="w-3.5 h-3.5 text-muted-foreground/70 shrink-0" />
                            <span className="truncate max-w-[80px] sm:max-w-[100px]">
                              {buildingName}
                            </span>
                            <span>•</span>
                            <Layers className="w-3.5 h-3.5 text-muted-foreground/70 shrink-0" />
                            <span className="truncate max-w-[60px] sm:max-w-[100px]">
                              {floorName}
                            </span>
                          </div>
                        </div>
                      </div>
                      <Badge
                        className={`text-xs sm:text-xs font-bold px-1.5 py-0.5 border text-center ${badge.className}`}
                      >
                        {badge.label}
                      </Badge>
                    </div>

                    {/* Room type + Capacity */}
                    <div className="my-3 py-2 px-3 rounded-lg bg-muted/40 text-xs flex items-center justify-between text-muted-foreground">
                      <div className="flex items-center gap-1.5">
                        <BedDouble className="w-3.5 h-3.5 text-foreground/70" />
                        <span className="font-medium text-foreground">
                          {roomTypeLabel(room.roomType)}
                        </span>
                      </div>
                      <div className="flex items-center gap-1">
                        <Users className="w-3.5 h-3.5 text-foreground/70" />
                        <span>
                          {ar
                            ? `السعة: ${room.capacity || 1}`
                            : `Capacity: ${room.capacity || 1}`}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Quick Action Button */}
                  {(canEditHsk || canCreateHsk) && (
                    <div className="mt-2 pt-2 border-t border-border/50 flex gap-2">
                      {/* For 'dirty' */}
                      {canEditHsk &&
                        (normStatus === "dirty" ||
                          normStatus === "vacant_dirty") && (
                          <div className="flex-1 flex gap-1.5">
                            <Button
                              size="sm"
                              disabled={isUpdating}
                              onClick={() =>
                                handleUpdateStatus(room, "available")
                              }
                              className="flex-1 bg-status-approved-text hover:bg-status-approved-text/90 text-background font-semibold text-xs shadow-xs gap-1 px-2"
                            >
                              {isUpdating ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <span className="flex items-center gap-1">
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  {ar ? "تنظيف وإتاحة" : "Clean & Ready"}
                                </span>
                              )}
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={isUpdating}
                              onClick={() =>
                                handleUpdateStatus(room, "inspected")
                              }
                              className="border-teal-300 dark:border-teal-700 hover:bg-teal-50 dark:hover:bg-teal-950/40 text-teal-700 dark:text-teal-300 font-semibold text-xs shadow-xs gap-1 px-2"
                              title={
                                ar
                                  ? "تسجيل فحص الغرفة قبل الاعتماد النهائي"
                                  : "Mark as inspected"
                              }
                            >
                              <span className="flex items-center gap-1">
                                {ar ? "فحص" : "Inspect"}
                              </span>
                            </Button>
                          </div>
                        )}

                      {/* For 'inspected' */}
                      {canEditHsk && normStatus === "inspected" && (
                        <Button
                          size="sm"
                          disabled={isUpdating}
                          onClick={() => handleUpdateStatus(room, "available")}
                          className="flex-1 bg-status-approved-text hover:bg-status-approved-text/90 text-background font-semibold text-xs shadow-xs gap-1.5 px-2"
                        >
                          {isUpdating ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <span className="flex items-center gap-1.5">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              {ar
                                ? "اعتماد الغرفة وإتاحتها"
                                : "Approve & Release"}
                            </span>
                          )}
                        </Button>
                      )}

                      {/* For 'in_cleaning' */}
                      {canEditHsk &&
                        (normStatus === "in_cleaning" ||
                          normStatus === "cleaning") && (
                          <div className="flex-1 flex gap-1.5">
                            <Button
                              size="sm"
                              disabled={isUpdating}
                              onClick={() =>
                                handleUpdateStatus(room, "inspected")
                              }
                              className="flex-1 bg-teal-600 hover:bg-teal-700 text-white font-semibold text-xs shadow-xs gap-1 px-2"
                            >
                              {isUpdating ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <span className="flex items-center gap-1">
                                  {ar ? "إتمام وفحص" : "Done & Inspect"}
                                </span>
                              )}
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={isUpdating}
                              onClick={() =>
                                handleUpdateStatus(room, "available")
                              }
                              className="border-status-approved-text/40 hover:bg-status-approved-bg text-status-approved-text font-semibold text-xs shadow-xs gap-1 px-2"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              {ar ? "إتاحة" : "Ready"}
                            </Button>
                          </div>
                        )}

                      {/* For 'occupied_dirty' */}
                      {canEditHsk && normStatus === "occupied_dirty" && (
                        <Button
                          size="sm"
                          disabled={isUpdating}
                          onClick={() => handleUpdateStatus(room, "occupied")}
                          className="flex-1 bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs shadow-xs gap-1.5 px-2"
                        >
                          {isUpdating ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <span className="flex items-center gap-1.5">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              {ar ? "تنظيف" : "Mark Clean"}
                            </span>
                          )}
                        </Button>
                      )}

                      {/* For 'out_of_service' */}
                      {canEditHsk &&
                        (normStatus === "out_of_service" ||
                          normStatus === "oos" ||
                          normStatus === "maintenance") && (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={isUpdating}
                            onClick={() =>
                              handleUpdateStatus(room, "available")
                            }
                            className="flex-1 border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-foreground font-semibold text-xs shadow-xs gap-1.5 px-2"
                          >
                            {isUpdating ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <span className="flex items-center gap-1.5">
                                <RotateCcw className="w-3.5 h-3.5 text-slate-500" />
                                <span>{ar ? "إعادة للخدمة" : "Restore"}</span>
                              </span>
                            )}
                          </Button>
                        )}

                      {/* For 'available/clean' */}
                      {canEditHsk &&
                        (normStatus === "available" ||
                          normStatus === "clean") && (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={isUpdating}
                            onClick={() => handleUpdateStatus(room, "dirty")}
                            className="flex-1 border-orange-200 dark:border-orange-800 hover:bg-orange-50 dark:hover:bg-orange-950/30 text-orange-700 dark:text-orange-400 font-semibold text-xs shadow-xs gap-1.5 px-2"
                          >
                            {isUpdating ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <span className="flex items-center gap-1.5">
                                <Brush className="w-3.5 h-3.5" />
                                {ar ? "تحديد كمتسخة" : "Mark Dirty"}
                              </span>
                            )}
                          </Button>
                        )}

                      {/* For 'occupied' */}
                      {canEditHsk &&
                        (normStatus === "occupied" ||
                          normStatus === "occupied_clean") && (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={isUpdating}
                            onClick={() =>
                              handleUpdateStatus(room, "occupied_dirty")
                            }
                            className="flex-1 border-purple-200 dark:border-purple-800 hover:bg-purple-50 dark:hover:bg-purple-950/30 text-purple-700 dark:text-purple-400 font-semibold text-xs shadow-xs gap-1.5 px-2"
                          >
                            {isUpdating ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <span className="flex items-center gap-1.5">
                                <Brush className="w-3.5 h-3.5" />
                                {ar ? "تحديد كمتسخة" : "Mark Dirty"}
                              </span>
                            )}
                          </Button>
                        )}

                      {/* OOS Button for all except OOS itself */}
                      {canCreateHsk &&
                        normStatus !== "out_of_service" &&
                        normStatus !== "oos" &&
                        normStatus !== "maintenance" &&
                        normStatus !== "out_of_order" && (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={isUpdating}
                            onClick={() => {
                              setOosRoom(room);
                              setOosType("out_of_service");
                              setOosReason("");
                              setOosStartDate("");
                              setOosEndDate("");
                            }}
                            className="flex-1 border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-400 font-semibold text-xs shadow-xs gap-1 px-1"
                            title={
                              ar
                                ? "إغلاق الغرفة للصيانة"
                                : "Close room for service"
                            }
                          >
                            {isUpdating ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <span className="flex items-center gap-1">
                                <Ban className="w-3 h-3 text-status-rejected-text" />
                                {ar ? "إغلاق" : "Close"}
                              </span>
                            )}
                          </Button>
                        )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          {filteredRooms.length > 0 && (
            <DataPagination
              total={filteredRooms.length}
              pageSize={pageSize}
              onPageSizeChange={setPageSize}
              currentPage={currentPage}
              onPageChange={setCurrentPage}
            />
          )}
        </div>
      )}

      {/* OOS / OOO Dialog */}
      <Dialog
        open={!!oosRoom}
        onOpenChange={(open) => {
          if (!open) {
            setOosRoom(null);
            setOosTicketId(null);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {ar ? "إغلاق الغرفة للخدمة" : "Close Room for Service"} -{" "}
              {oosRoom?.roomNumber}
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label>{ar ? "نوع الإغلاق" : "Closure Type"}</Label>
              <Select value={oosType} onValueChange={(v: any) => setOosType(v)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="out_of_service">
                    {ar ? "صيانة مؤقتة أو نظافة" : "Out of Service (Minor)"}
                  </SelectItem>
                  <SelectItem value="out_of_order">
                    {ar ? "خارج الخدمة لخلل جسيم" : "Out of Order (Major)"}
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label>{ar ? "السبب / الملاحظات" : "Reason / Notes"}</Label>
              <Textarea
                value={oosReason}
                onChange={(e) => setOosReason(e.target.value)}
                placeholder={
                  ar ? "اذكر سبب إغلاق الغرفة..." : "Reason for closing..."
                }
              />
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>{ar ? "من تاريخ *" : "From Date *"}</Label>
                <DateInput
                  value={oosStartDate}
                  onChange={(iso) => setOosStartDate(iso)}
                  required
                />
              </div>
              <div className="space-y-2">
                <Label>{ar ? "إلى تاريخ *" : "To Date *"}</Label>
                <DateInput
                  value={oosEndDate}
                  onChange={(iso) => setOosEndDate(iso)}
                  min={oosStartDate || undefined}
                  required
                />
              </div>
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setOosRoom(null)}>
              {ar ? "إلغاء" : "Cancel"}
            </Button>
            <Button onClick={handleSubmitOos} disabled={isSubmittingOos}>
              {isSubmittingOos && (
                <Loader2 className="w-4 h-4 me-2 animate-spin" />
              )}
              {ar ? "تأكيد الإغلاق" : "Confirm Closure"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
