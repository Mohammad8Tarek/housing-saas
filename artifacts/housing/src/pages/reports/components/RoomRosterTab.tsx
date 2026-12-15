import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DebouncedSearchInput } from "@/components/ui/debounced-search-input";
import { Printer, BedDouble, Building2, Users, Loader2 } from "lucide-react";
import { buildRoomRosterHtml } from "../utils/room-roster-report";
import { showPrintPreview } from "@/lib/print-preview";
import {
  getProfileDisplayName,
  getProfileDisplayJobTitle,
  getProfileDisplayDepartment,
} from "@workspace/report-rows/profile-display-utils";

interface RoomRosterTabProps {
  ar: boolean;
  activePropertyId?: number | null | string;
  properties: any[];
  settings?: any;
  onRegisterExport?: (handlers: {
    exportExcel?: () => void;
    exportPDF?: () => void;
  }) => void;
}

export function RoomRosterTab({
  ar,
  activePropertyId,
  properties,
  settings,
  onRegisterExport,
}: RoomRosterTabProps) {
  const [includeEmpty, setIncludeEmpty] = useState(true);
  const [building, setBuilding] = useState<string>("all");
  const [floor, setFloor] = useState<string>("all");
  const [search, setSearch] = useState("");

  const propertyId =
    typeof activePropertyId === "number"
      ? activePropertyId
      : properties?.[0]?.id;
  const propObj = properties?.find((p: any) => p.id === propertyId);

  const { data, isLoading } = useQuery({
    queryKey: ["/api/dashboard/housing-breakdown", propertyId, "roster"],
    queryFn: async () => {
      const res = await fetch(
        `/api/dashboard/housing-breakdown?propertyId=${propertyId}`,
        { credentials: "include" },
      );
      if (!res.ok) throw new Error("Failed to fetch housing breakdown");
      return res.json();
    },
    enabled: !!propertyId,
    staleTime: 15000,
  });

  const allBuildings = (data?.buildings || []) as any[];

  // Floor options for the currently-selected building
  const floorOptions = useMemo(() => {
    const src =
      building === "all"
        ? allBuildings
        : allBuildings.filter((b) => String(b.id) === building);
    const set = new Map<string, string>();
    for (const b of src)
      for (const f of b.floors || [])
        set.set(String(f.floorNumber), String(f.floorNumber));
    return Array.from(set.values()).sort((a, z) =>
      String(a).localeCompare(String(z), undefined, { numeric: true }),
    );
  }, [allBuildings, building]);

  // Apply building / floor / search filters to the nested structure, so the
  // on-screen table AND the printout show exactly the same data.
  const filteredBuildings = useMemo(() => {
    const q = search.trim().toLowerCase();
    const matchRes = (res: any) =>
      !q ||
      [
        res?.name,
        res?.fullName,
        res?.nationalId,
        res?.companyName,
        res?.jobTitle,
        res?.jobTitleAr,
        res?.department,
        res?.departmentAr,
        res?.address,
      ]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q));

    return allBuildings
      .filter((b) => building === "all" || String(b.id) === building)
      .map((b) => ({
        ...b,
        floors: (b.floors || [])
          .filter(
            (f: any) => floor === "all" || String(f.floorNumber) === floor,
          )
          .map((f: any) => ({
            ...f,
            rooms: (f.rooms || [])
              .map((r: any) => ({
                ...r,
                residents: (r.residents || []).filter(matchRes),
              }))
              // when searching, hide rooms with no matching residents
              .filter((r: any) => !q || (r.residents || []).length > 0),
          }))
          .filter((f: any) => (f.rooms || []).length > 0),
      }))
      .filter((b) => (b.floors || []).length > 0);
  }, [allBuildings, building, floor, search]);

  const flatRooms = useMemo(() => {
    const out: any[] = [];
    for (const b of filteredBuildings)
      for (const f of b.floors || [])
        for (const r of f.rooms || [])
          out.push({
            buildingName: b.name,
            floorNumber: f.floorNumber,
            room: r,
          });
    return out;
  }, [filteredBuildings]);

  const stats = useMemo(() => {
    let rooms = 0,
      beds = 0,
      residents = 0;
    for (const { room: r } of flatRooms) {
      rooms++;
      const res = r.residents?.length || 0;
      residents += res;
      beds += Math.max(Number(r.capacity) || 0, res, 1);
    }
    return { rooms, beds, residents };
  }, [flatRooms]);

  const handlePrint = async () => {
    if (!filteredBuildings.length) {
      toast.warning(
        ar
          ? "لا توجد غرف مطابقة لعرضها في الكشف"
          : "No matching rooms to include in the roster",
      );
      return;
    }
    try {
      const html = await buildRoomRosterHtml({
        buildings: filteredBuildings,
        propertyName: propObj?.name || "",
        propAddress: propObj?.address || "",
        propertyLogoUrl: (propObj as any)?.logo || "",
        settings,
        language: ar ? "ar" : "en",
        includeEmpty,
        embed: true,
      });
      showPrintPreview(html);
    } catch {
      toast.error(
        ar ? "تعذّر تجهيز الكشف للطباعة" : "Failed to prepare roster",
      );
    }
  };

  useEffect(() => {
    onRegisterExport?.({ exportPDF: handlePrint });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onRegisterExport, filteredBuildings, includeEmpty, ar]);

  // reset floor when building changes and the floor no longer exists
  useEffect(() => {
    if (floor !== "all" && !floorOptions.includes(floor)) setFloor("all");
  }, [floorOptions, floor]);

  return (
    <div className="space-y-4">
      <div className="bg-card border border-border/70 rounded-xl p-4 shadow-xs">
        <div className="flex items-center gap-2.5 mb-1">
          <div className="p-2 rounded-lg bg-teal-500/10 text-teal-600 shrink-0">
            <BedDouble className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-foreground">
              {ar ? "كشف المقيمين في الغرف" : "Room Occupancy Roster"}
            </h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              {ar
                ? "كشف مجمّع بالغرف يعرض المقيمين (الاسم، الوظيفة، القسم، العنوان، رقم البطاقة، الشركة) مع أسِرّة خالية للتوقيع"
                : "Per-room roster of residents (name, job, department, address, national ID, company) with blank beds for sign-in"}
            </p>
          </div>
        </div>
      </div>

      {/* Toolbar: filters + print */}
      <div className="bg-card border border-border/70 rounded-xl p-3 shadow-xs flex flex-col lg:flex-row lg:items-center gap-3 justify-between">
        <div className="flex items-center gap-2.5 flex-wrap">
          <select
            value={building}
            onChange={(e) => setBuilding(e.target.value)}
            className="h-9 rounded-md border border-border bg-background px-3 text-sm"
            aria-label={ar ? "المبنى" : "Building"}
          >
            <option value="all">{ar ? "كل المباني" : "All buildings"}</option>
            {allBuildings.map((b) => (
              <option key={b.id} value={String(b.id)}>
                {b.name}
              </option>
            ))}
          </select>
          <select
            value={floor}
            onChange={(e) => setFloor(e.target.value)}
            className="h-9 rounded-md border border-border bg-background px-3 text-sm"
            aria-label={ar ? "الدور" : "Floor"}
          >
            <option value="all">{ar ? "كل الأدوار" : "All floors"}</option>
            {floorOptions.map((f) => (
              <option key={f} value={f}>
                {ar ? `دور ${f}` : `Floor ${f}`}
              </option>
            ))}
          </select>
          <DebouncedSearchInput
            className="w-full sm:w-64"
            value={search}
            onDebouncedChange={setSearch}
            delay={300}
            placeholder={
              ar
                ? "بحث بالاسم / البطاقة / الشركة..."
                : "Search name / ID / company..."
            }
          />
          <label className="flex items-center gap-2 text-sm cursor-pointer select-none">
            <Checkbox
              checked={includeEmpty}
              onCheckedChange={(v) => setIncludeEmpty(Boolean(v))}
            />
            {ar ? "إظهار الأسِرّة الفاضية" : "Show vacant beds"}
          </label>
        </div>
        <Button onClick={handlePrint} disabled={isLoading} className="gap-1.5">
          {isLoading ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <Printer className="w-4 h-4" />
          )}
          {ar ? "معاينة وطباعة" : "Preview & Print"}
        </Button>
      </div>

      {/* Summary */}
      <div className="grid grid-cols-3 gap-3">
        {[
          {
            icon: Building2,
            color: "text-gold-muted",
            v: stats.rooms,
            l: ar ? "غرفة" : "Rooms",
          },
          {
            icon: BedDouble,
            color: "text-teal-600",
            v: stats.beds,
            l: ar ? "سرير" : "Beds",
          },
          {
            icon: Users,
            color: "text-primary",
            v: stats.residents,
            l: ar ? "مقيم" : "Residents",
          },
        ].map((s, i) => {
          const Icon = s.icon;
          return (
            <div
              key={i}
              className="bg-card border border-border/70 rounded-xl p-3 text-center shadow-2xs"
            >
              <Icon className={`w-4 h-4 mx-auto ${s.color} mb-1`} />
              <p className="text-xl font-extrabold tabular-nums text-foreground">
                {s.v}
              </p>
              <p className="text-[11px] text-muted-foreground">{s.l}</p>
            </div>
          );
        })}
      </div>

      {/* On-screen roster table */}
      <div className="bg-card border border-border/70 rounded-xl overflow-hidden shadow-xs">
        {isLoading ? (
          <div className="flex items-center justify-center gap-2 py-12 text-muted-foreground text-sm">
            <Loader2 className="w-4 h-4 animate-spin" />
            {ar ? "جارٍ التحميل..." : "Loading..."}
          </div>
        ) : flatRooms.length === 0 ? (
          <div className="text-center py-12 text-muted-foreground text-sm">
            {ar ? "لا توجد غرف مطابقة للفلاتر" : "No rooms match the filters"}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-muted/50 text-muted-foreground">
                <tr>
                  <th className="px-2 py-2 text-center w-8">
                    {ar ? "م" : "#"}
                  </th>
                  <th className="px-2 py-2 text-start">
                    {ar ? "الاسم" : "Name"}
                  </th>
                  <th className="px-2 py-2 text-start">
                    {ar ? "الوظيفة" : "Job"}
                  </th>
                  <th className="px-2 py-2 text-start">
                    {ar ? "القسم" : "Dept"}
                  </th>
                  <th className="px-2 py-2 text-start">
                    {ar ? "العنوان" : "Address"}
                  </th>
                  <th className="px-2 py-2 text-start">
                    {ar ? "رقم البطاقة" : "National ID"}
                  </th>
                  <th className="px-2 py-2 text-start">
                    {ar ? "الشركة" : "Company"}
                  </th>
                </tr>
              </thead>
              <tbody>
                {flatRooms.map(({ buildingName, floorNumber, room }) => {
                  const residents = (room.residents || []) as any[];
                  const capacity = Math.max(
                    Number(room.capacity) || 0,
                    residents.length,
                    1,
                  );
                  const emptyCount = includeEmpty
                    ? Math.max(0, capacity - residents.length)
                    : 0;
                  return (
                    <RoomGroup
                      key={room.id}
                      ar={ar}
                      buildingName={buildingName}
                      floorNumber={floorNumber}
                      room={room}
                      capacity={capacity}
                      residents={residents}
                      emptyCount={emptyCount}
                    />
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

function RoomGroup({
  ar,
  buildingName,
  floorNumber,
  room,
  capacity,
  residents,
  emptyCount,
}: {
  ar: boolean;
  buildingName: string;
  floorNumber: any;
  room: any;
  capacity: number;
  residents: any[];
  emptyCount: number;
}) {
  return (
    <>
      <tr className="bg-slate-700 text-white">
        <td colSpan={7} className="px-2 py-1.5 font-bold">
          <span>
            {ar ? "غرفة" : "Room"} {room.roomNumber} — {buildingName} ·{" "}
            {ar ? `دور ${floorNumber}` : `Floor ${floorNumber}`}
          </span>
          <span className="float-start ms-3 font-semibold opacity-90 text-[11px]">
            {ar ? "السعة" : "Cap"}: {capacity} · {ar ? "مشغول" : "Occ"}:{" "}
            {residents.length}
          </span>
        </td>
      </tr>
      {residents.map((res, i) => (
        <tr key={res.assignmentId ?? i} className="border-b even:bg-muted/20">
          <td className="px-2 py-1.5 text-center text-muted-foreground font-semibold">
            {res.bedNumber ?? i + 1}
          </td>
          <td className="px-2 py-1.5 font-semibold text-foreground">
            {(() => {
              const dn = getProfileDisplayName(res, ar);
              return dn && dn !== "—" ? dn : ar ? "مقيم" : "Resident";
            })()}
          </td>
          <td className="px-2 py-1.5">
            {getProfileDisplayJobTitle(res, ar) || "—"}
          </td>
          <td className="px-2 py-1.5">
            {getProfileDisplayDepartment(res, ar) || "—"}
          </td>
          <td
            className="px-2 py-1.5 max-w-[180px] truncate"
            title={res.address}
          >
            {res.address || "—"}
          </td>
          <td className="px-2 py-1.5 font-mono text-[11px] whitespace-nowrap">
            {res.nationalId || "—"}
          </td>
          <td className="px-2 py-1.5">{res.companyName || "—"}</td>
        </tr>
      ))}
      {Array.from({ length: emptyCount }).map((_, i) => (
        <tr key={`e-${i}`} className="border-b text-muted-foreground/50">
          <td className="px-2 py-1.5 text-center">
            {residents.length + i + 1}
          </td>
          <td className="px-2 py-1.5" colSpan={6}>
            <span className="italic text-[11px]">
              {ar ? "سرير شاغر" : "Vacant bed"}
            </span>
          </td>
        </tr>
      ))}
    </>
  );
}
