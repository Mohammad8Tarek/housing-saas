/**
 * Housing · one room.
 *
 * The housekeeping board is a wall of rooms with buttons; this is the record
 * behind one of them. It answers what the board cannot: who is in the room now,
 * who has been in it, what the room is (type, capacity, floor, features) and
 * what state housekeeping left it in. Every occupant opens their profile, so a
 * room found in a bad state is one click from the person responsible for it.
 */
import { Link, useParams } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { StatusChip } from "@/components/ui/status-chip";
import { useLanguage } from "@/context/LanguageContext";
import { useProperty } from "@/context/PropertyContext";
import { customFetch } from "@workspace/api-client-react";

type Room = {
  id: number;
  roomNumber: string;
  roomType: string;
  capacity: number;
  currentOccupancy: number;
  status: string;
  gender: string | null;
  view: string | null;
  bedType: string | null;
  size: string | null;
  sizeSqm: number | null;
  features: string | null;
  notes: string | null;
  isActive: boolean;
  buildingName: string | null;
  floorName: string | null;
  floorNumber: number | null;
  department: string;
  costCenter: string;
};

type Occupant = {
  id: number;
  profileId: number;
  profileName: string;
  profileCode: string | null;
  department: string | null;
  jobTitle: string | null;
  nationality: string | null;
  checkInDate: string;
  checkOutDate: string | null;
  status: string;
  notes: string | null;
};

const ROOM_STATUS: Record<string, { ar: string; en: string }> = {
  available: { ar: "متاحة", en: "Available" },
  vacant_clean: { ar: "شاغرة نظيفة", en: "Vacant clean" },
  vacant_dirty: { ar: "شاغرة متسخة", en: "Vacant dirty" },
  occupied: { ar: "مشغولة", en: "Occupied" },
  occupied_clean: { ar: "مشغولة نظيفة", en: "Occupied clean" },
  occupied_dirty: { ar: "مشغولة متسخة", en: "Occupied dirty" },
  maintenance: { ar: "صيانة", en: "Maintenance" },
  out_of_service: { ar: "خارج الخدمة", en: "Out of service" },
  out_of_order: { ar: "معطلة", en: "Out of order" },
  cleaning: { ar: "تحت التنظيف", en: "In cleaning" },
  inspected: { ar: "مفحوصة", en: "Inspected" },
};

const ROOM_TYPES: Record<string, { ar: string; en: string }> = {
  single: { ar: "فردية", en: "Single" },
  double: { ar: "مزدوجة", en: "Double" },
  twin: { ar: "توين", en: "Twin" },
  triple: { ar: "ثلاثية", en: "Triple" },
  quad: { ar: "رباعية", en: "Quad" },
  suite: { ar: "جناح", en: "Suite" },
};

export default function RoomDetailPage() {
  const { id } = useParams<{ id: string }>();
  const roomId = Number(id);
  const { language } = useLanguage();
  const ar = language === "ar";
  const { propertySlug } = useProperty() as { propertySlug?: string };
  const { activePropertyId } = useProperty() as { activePropertyId?: unknown };
  const propertyId = Number(activePropertyId);
  const backHref = `/${propertySlug || "all"}/housekeeping`;
  const enabled = Number.isFinite(roomId) && roomId > 0;

  const query = useQuery({
    queryKey: ["/api/rooms/history", roomId, propertyId],
    queryFn: () =>
      customFetch<{ room: Room; history: Occupant[] }>(
        `/api/rooms/${roomId}/history${
          Number.isFinite(propertyId) && propertyId > 0
            ? `?propertyId=${propertyId}`
            : ""
        }`,
      ),
    enabled,
    retry: false,
  });

  if (query.isLoading) {
    return (
      <div className="p-6 text-[13px] text-muted-foreground">
        {ar ? "جارٍ التحميل…" : "Loading…"}
      </div>
    );
  }

  const room = query.data?.room;
  if (!room) {
    return (
      <div className="p-6 space-y-3">
        <p className="text-[13px] text-muted-foreground">
          {ar ? "لم يتم العثور على هذه الغرفة." : "This room was not found."}
        </p>
        <Link href={backHref}>
          <Button variant="outline" size="sm">
            <ArrowLeft className="h-4 w-4 me-2" />
            {ar ? "التدبير المنزلي" : "Housekeeping"}
          </Button>
        </Link>
      </div>
    );
  }

  const history = query.data?.history ?? [];
  // The assignment status is stored upper case ("ACTIVE") and older rows may
  // not be, so the split is case-insensitive: a room showing two people in its
  // history and nobody in its "in the room now" panel is the page calling
  // itself a liar.
  const isActive = (status: string) =>
    String(status ?? "").toLowerCase() === "active";
  const inRoom = history.filter((row) => isActive(row.status));
  const past = history.filter((row) => !isActive(row.status));
  const refreshing = query.isFetching;
  const statusLabel = ROOM_STATUS[room.status]
    ? ROOM_STATUS[room.status][ar ? "ar" : "en"]
    : room.status;

  return (
    <div className="p-4 md:p-6 space-y-5">
      <PageHeader
        breadcrumb={ar ? "الإقامة / الغرف / غرفة" : "Housing / Rooms / Room"}
        title={`${ar ? "غرفة" : "Room"} ${room.roomNumber}`}
        subtitle={[
          room.buildingName,
          room.floorName ??
            (room.floorNumber !== null ? String(room.floorNumber) : null),
          ROOM_TYPES[room.roomType]
            ? ROOM_TYPES[room.roomType][ar ? "ar" : "en"]
            : room.roomType,
        ]
          .filter(Boolean)
          .join(" · ")}
        actions={
          <div className="flex items-center gap-2">
            <Link href={backHref}>
              <Button variant="outline" size="sm">
                <ArrowLeft className="h-4 w-4 me-2" />
                {ar ? "التدبير المنزلي" : "Housekeeping"}
              </Button>
            </Link>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void query.refetch()}
              disabled={refreshing}
            >
              <RefreshCw
                className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`}
              />
            </Button>
          </div>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-border/70 bg-card p-4">
          <p className="mb-1 text-xs font-medium text-muted-foreground">
            {ar ? "حالة الغرفة" : "Room state"}
          </p>
          <StatusChip status={room.status} label={statusLabel} />
        </div>
        <div className="rounded-xl border border-border/70 bg-card p-4">
          <p className="mb-1 text-xs font-medium text-muted-foreground">
            {ar ? "الإشغال" : "Occupancy"}
          </p>
          <p className="text-lg font-semibold">
            {room.currentOccupancy.toLocaleString(ar ? "ar-EG" : "en-GB")}
            <span className="ms-1 text-sm font-normal text-muted-foreground">
              / {room.capacity}
            </span>
          </p>
        </div>
        <div className="rounded-xl border border-border/70 bg-card p-4">
          <p className="mb-1 text-xs font-medium text-muted-foreground">
            {ar ? "السعة" : "Capacity"}
          </p>
          <p className="text-lg font-semibold">{room.capacity}</p>
        </div>
        <div className="rounded-xl border border-border/70 bg-card p-4">
          <p className="mb-1 text-xs font-medium text-muted-foreground">
            {ar ? "مركز التكلفة" : "Cost centre"}
          </p>
          <p className="text-lg font-semibold">
            {room.costCenter || room.department || "—"}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-4 text-sm text-muted-foreground">
        {room.bedType && (
          <span>
            {ar ? "نوع السرير" : "Bed"}: {room.bedType}
          </span>
        )}
        {room.view && (
          <span>
            {ar ? "الإطلالة" : "View"}: {room.view}
          </span>
        )}
        {room.gender && (
          <span>
            {ar ? "النوع" : "Gender"}: {room.gender}
          </span>
        )}
        {room.size && (
          <span>
            {ar ? "المساحة" : "Size"}: {room.size}
            {room.sizeSqm ? ` (${room.sizeSqm} m²)` : ""}
          </span>
        )}
        {room.features && (
          <span>
            {ar ? "المزايا" : "Features"}: {room.features}
          </span>
        )}
      </div>

      {room.notes ? (
        <div className="rounded-xl border border-border/70 bg-card p-4">
          <p className="mb-1 text-xs font-medium text-muted-foreground">
            {ar ? "ملاحظات" : "Notes"}
          </p>
          <p className="text-sm whitespace-pre-wrap">{room.notes}</p>
        </div>
      ) : null}

      <section className="space-y-2">
        <h2 className="text-sm font-semibold">
          {ar ? "الساكنون الآن" : "In the room now"}
        </h2>
        {inRoom.length === 0 ? (
          <p className="text-[13px] text-muted-foreground">
            {ar ? "الغرفة خالية الآن." : "The room is empty."}
          </p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-border/70">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-muted/40 text-xs text-muted-foreground">
                  <th className="p-3 text-start">{ar ? "الاسم" : "Name"}</th>
                  <th className="p-3 text-start">{ar ? "الكود" : "Code"}</th>
                  <th className="p-3 text-start">
                    {ar ? "الإدارة" : "Department"}
                  </th>
                  <th className="p-3 text-start">{ar ? "من" : "From"}</th>
                  <th className="p-3 text-start">{ar ? "إلى" : "To"}</th>
                </tr>
              </thead>
              <tbody>
                {inRoom.map((row) => (
                  <tr key={row.id} className="border-t border-border/70">
                    <td className="p-3">
                      <Link
                        href={`/${propertySlug || "all"}/profiles/${row.profileId}`}
                        className="font-medium hover:underline"
                      >
                        {row.profileName || `#${row.profileId}`}
                      </Link>
                    </td>
                    <td className="p-3 font-mono text-xs text-muted-foreground">
                      {row.profileCode || "—"}
                    </td>
                    <td className="p-3 text-muted-foreground">
                      {row.department || "—"}
                    </td>
                    <td className="p-3 tabular-nums">
                      {String(row.checkInDate).slice(0, 10)}
                    </td>
                    <td className="p-3 tabular-nums">
                      {row.checkOutDate
                        ? String(row.checkOutDate).slice(0, 10)
                        : ar
                          ? "مفتوح"
                          : "Open"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="space-y-2">
        <h2 className="text-sm font-semibold">
          {ar ? "سجل الغرفة" : "Room history"}
        </h2>
        {past.length === 0 ? (
          <p className="text-[13px] text-muted-foreground">
            {ar ? "لا يوجد سجل سابق." : "No earlier occupants."}
          </p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-border/70">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-muted/40 text-xs text-muted-foreground">
                  <th className="p-3 text-start">{ar ? "الاسم" : "Name"}</th>
                  <th className="p-3 text-start">{ar ? "من" : "From"}</th>
                  <th className="p-3 text-start">{ar ? "إلى" : "To"}</th>
                  <th className="p-3 text-start">{ar ? "الحالة" : "Status"}</th>
                  <th className="p-3 text-start">{ar ? "ملاحظات" : "Notes"}</th>
                </tr>
              </thead>
              <tbody>
                {past.map((row) => (
                  <tr
                    key={row.id}
                    className="border-t border-border/70 hover:bg-muted/40"
                  >
                    <td className="p-3">
                      <Link
                        href={`/${propertySlug || "all"}/profiles/${row.profileId}`}
                        className="hover:underline"
                      >
                        {row.profileName || `#${row.profileId}`}
                      </Link>
                    </td>
                    <td className="p-3 tabular-nums text-muted-foreground">
                      {String(row.checkInDate).slice(0, 10)}
                    </td>
                    <td className="p-3 tabular-nums text-muted-foreground">
                      {row.checkOutDate
                        ? String(row.checkOutDate).slice(0, 10)
                        : "—"}
                    </td>
                    <td className="p-3 text-muted-foreground">{row.status}</td>
                    <td className="p-3 text-muted-foreground">
                      {row.notes || "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
