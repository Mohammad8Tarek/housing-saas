import { useState, useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  Plus,
  Building2,
  MapPin,
  Users,
  Pencil,
  Trash2,
  Wand2,
  ChevronUp,
  ChevronDown,
  Layers,
  Loader2,
} from "lucide-react";
import { useLanguage } from "@/context/LanguageContext";
import { toast } from "sonner";
import { PermissionGate } from "@/components/ui/permission-gate";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { DataPagination } from "@/components/DataPagination";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { DebouncedSearchInput } from "@/components/ui/debounced-search-input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Separator } from "@/components/ui/separator";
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
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { customFetch } from "@workspace/api-client-react";
import { showApiError } from "@/lib/api-error";
import { CsvTransfer } from "@/components/shared/csv-transfer";
import {
  useCreateBuilding,
  useUpdateBuilding,
  useDeleteBuilding,
  useListBuildings,
} from "@workspace/api-client-react";
import {
  buildingStatusBadge,
  makeDefaultFloor,
  FloorConfig,
} from "../../utils";
import { useLookupValues, LOOKUP_CATEGORIES } from "@/hooks/use-lookup-values";

const DEFAULT_ROOM_TYPES = [
  "Standard",
  "Deluxe",
  "Superior",
  "Suite",
  "Studio",
  "Shared",
  "Dormitory",
  "Executive",
];

const DEFAULT_ROOM_TYPE_VALUES = [
  { value: "Standard", parentValue: "2" },
  { value: "Deluxe", parentValue: "2" },
  { value: "Superior", parentValue: "2" },
  { value: "Shared", parentValue: "4" },
  { value: "Dormitory", parentValue: "6" },
  { value: "Suite", parentValue: "1" },
  { value: "Studio", parentValue: "1" },
  { value: "Executive", parentValue: "1" },
];

type Props = {
  propertyId: number;
  buildings: any[];
  floors: any[];
  rooms: any[];
  bLoading: boolean;
};

export function BuildingsTab({ propertyId, buildings, floors, rooms }: Props) {
  const { language } = useLanguage();
  const ar = language === "ar";
  const queryClient = useQueryClient();

  const [search, setSearch] = useState("");

  const { data: lookupRoomTypes = [] } = useLookupValues(
    propertyId,
    LOOKUP_CATEGORIES.ROOM_TYPE,
  );

  const activeLookupTypes = lookupRoomTypes.filter((t: any) => !t.disabled);
  const activeRoomTypeValues =
    activeLookupTypes.length > 0
      ? activeLookupTypes.map((t: any) => ({
          value: t.value,
          parentValue: t.parentValue || "2",
        }))
      : DEFAULT_ROOM_TYPE_VALUES;

  const activeRoomTypeNames =
    activeLookupTypes.length > 0
      ? activeLookupTypes.map((t: any) => t.value)
      : DEFAULT_ROOM_TYPES;

  const createBuildingMut = useCreateBuilding();
  const updateBuildingMut = useUpdateBuilding();
  const deleteBuildingMut = useDeleteBuilding();

  const invalidateAllHousingQueries = () => {
    queryClient.invalidateQueries({ queryKey: ["buildings"] });
    queryClient.invalidateQueries({ queryKey: ["floors"] });
    queryClient.invalidateQueries({ queryKey: ["rooms"] });
    queryClient.invalidateQueries({ queryKey: ["/api/buildings"] });
    queryClient.invalidateQueries({ queryKey: ["/api/floors"] });
    queryClient.invalidateQueries({ queryKey: ["/api/rooms"] });
    queryClient.invalidateQueries();
  };

  const [buildingModal, setBuildingModal] = useState(false);
  const [editBuilding, setEditBuilding] = useState<any>(null);
  const [deleteBuilding, setDeleteBuilding] = useState<any>(null);
  const [bForm, setBForm] = useState({
    name: "",
    location: "",
    status: "active",
    capacity: 0,
  });

  const [smartMode, setSmartMode] = useState(false);
  const [floorConfigs, setFloorConfigs] = useState<FloorConfig[]>([
    makeDefaultFloor(0),
  ]);
  const [expandedFloorConfigs, setExpandedFloorConfigs] = useState<Set<number>>(
    new Set([0]),
  );
  const [isBuildingGenerating, setIsBuildingGenerating] = useState(false);

  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  // Reset page to 1 on search change
  useEffect(() => {
    setCurrentPage(1);
  }, [search]);

  const {
    data: _bDataWrapper,
    isLoading: bLoadingQuery,
    isFetching: bFetching,
  } = useListBuildings(
    {
      propertyId,
      limit: pageSize,
      page: currentPage,
      search,
    } as any,
    { query: { placeholderData: (prev: any) => prev } as any },
  );

  const paginatedBuildings = (_bDataWrapper as any)?.data || [];
  const paginationMeta = (_bDataWrapper as any)?.pagination || { total: 0 };
  const bLoading = bLoadingQuery && paginatedBuildings.length === 0;

  const smartTotalRooms = smartMode
    ? floorConfigs.reduce((sum, f) => sum + f.roomsCount, 0)
    : 0;
  const smartTotalBeds = smartMode
    ? floorConfigs.reduce((sum, f) => sum + f.roomsCount * f.roomCapacity, 0)
    : 0;

  const openCreateBuilding = () => {
    setEditBuilding(null);
    setBForm({ name: "", location: "", status: "active", capacity: 0 });
    setSmartMode(false);
    setFloorConfigs([makeDefaultFloor(0)]);
    setExpandedFloorConfigs(new Set([0]));
    setBuildingModal(true);
  };

  const openEditBuilding = (b: any) => {
    setEditBuilding(b);
    setBForm({
      name: b.name,
      location: b.location || "",
      status: b.status || "active",
      capacity: b.capacity || 0,
    });
    setSmartMode(false);
    setBuildingModal(true);
  };

  const addFloor = () => {
    setFloorConfigs((prev) => {
      const last = prev[prev.length - 1];
      const newConfig = makeDefaultFloor(prev.length, last);
      setExpandedFloorConfigs((s) => {
        const next = new Set(s);
        next.add(prev.length);
        return next;
      });
      return [...prev, newConfig];
    });
  };

  const removeFloor = (index: number) => {
    setFloorConfigs((prev) => prev.filter((_, i) => i !== index));
    setExpandedFloorConfigs((s) => {
      const next = new Set(s);
      next.delete(index);
      return next;
    });
  };

  const updateFloorConfig = (index: number, updates: Partial<FloorConfig>) => {
    setFloorConfigs((prev) =>
      prev.map((fc, i) => (i === index ? { ...fc, ...updates } : fc)),
    );
  };

  const toggleFloorConfig = (index: number) => {
    setExpandedFloorConfigs((prev) => {
      const next = new Set(prev);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });
  };

  const saveBuildingHandler = async () => {
    if (!bForm.name.trim()) {
      toast.error(ar ? "اسم المبنى مطلوب" : "Building name is required");
      return;
    }

    try {
      if (editBuilding) {
        await updateBuildingMut.mutateAsync({
          id: editBuilding.id,
          data: {
            ...bForm,
            propertyId,
          } as any,
        });
        toast.success(ar ? "تم تحديث المبنى بنجاح" : "Building updated");
        invalidateAllHousingQueries();
        setBuildingModal(false);
      } else {
        if (smartMode) {
          if (smartTotalRooms > 200) {
            toast.error(
              ar
                ? "الحد الأقصى 200 غرفة في العملية الواحدة"
                : "Max 200 rooms per operation",
            );
            return;
          }

          setIsBuildingGenerating(true);
          // One request: the server creates the building, its floors and every
          // room in a single transaction, and refuses the whole batch if the
          // bed cap does not allow it. Posting them one by one left a building
          // standing with a handful of rooms whenever a room was refused.
          const created = await customFetch<{ roomsCreated?: number }>(
            `/api/buildings/bulk?propertyId=${propertyId}`,
            {
              method: "POST",
              body: JSON.stringify({
                name: bForm.name,
                location: bForm.location,
                status: bForm.status,
                capacity: smartTotalBeds,
                floors: floorConfigs.map((fc) => ({
                  floorNumber: fc.floorNumber,
                  roomsCount: fc.roomsCount,
                  roomStartNumber: fc.roomStartNumber,
                  roomType: fc.roomType,
                  roomCapacity: fc.roomCapacity,
                  genderPolicy: fc.genderPolicy || null,
                })),
              }),
            },
          );

          toast.success(
            ar
              ? `تم إنشاء المبنى و ${created.roomsCreated ?? smartTotalRooms} غرفة`
              : `Building and ${created.roomsCreated ?? smartTotalRooms} rooms created`,
          );
          invalidateAllHousingQueries();
          setIsBuildingGenerating(false);
          setBuildingModal(false);
        } else {
          // Normal mode
          await createBuildingMut.mutateAsync({
            data: {
              ...bForm,
              propertyId,
            },
          });
          toast.success(
            ar ? "تمت إضافة المبنى بنجاح" : "Building created successfully",
          );
          invalidateAllHousingQueries();
          setBuildingModal(false);
        }
      }
    } catch (err: any) {
      console.error(err);
      setIsBuildingGenerating(false);
      showApiError(
        err,
        ar
          ? "تعذّر إنشاء المبنى، ولم يُحفظ أي جزء منه"
          : "The building could not be created; nothing was saved",
      );
    }
  };

  const confirmDeleteBuilding = async () => {
    if (!deleteBuilding) return;
    if (deleteBuilding.id === undefined) {
      toast.error(
        ar
          ? "خطأ: معرف المبنى غير محدد"
          : "Error: Building ID is undefined! Cannot delete.",
      );
      return;
    }
    try {
      await deleteBuildingMut.mutateAsync({ id: deleteBuilding.id });
      toast.success(ar ? "تم حذف المبنى بنجاح" : "Building deleted");
      setDeleteBuilding(null);
      invalidateAllHousingQueries();
    } catch (err: any) {
      showApiError(err, ar ? "حدث خطأ" : "Failed to delete");
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <DebouncedSearchInput
            className="w-[200px]"
            placeholder={ar ? "ابحث عن مبنى..." : "Search buildings..."}
            value={search}
            onDebouncedChange={setSearch}
            delay={500}
          />
          <p className="text-sm text-muted-foreground">
            {paginationMeta.total} {ar ? "مبنى" : "buildings"}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <CsvTransfer
            ar={ar}
            propertyId={propertyId}
            module="housing"
            importAction="create"
            exportPath="/api/buildings/export.csv"
            exportFileName="buildings"
            templatePath="/api/buildings/import-template.csv"
            templateFileName="buildings-template.csv"
            importPath="/api/buildings/import"
            entityAr="المباني والغرف"
            entityEn="buildings"
            onImported={invalidateAllHousingQueries}
          />
          <PermissionGate module="housing" action="create">
            <Button onClick={openCreateBuilding} size="sm">
              <Plus className="w-4 h-4 me-1" />{" "}
              {ar ? "إضافة مبنى" : "Add Building"}
            </Button>
          </PermissionGate>
        </div>
      </div>
      {bLoading ? (
        <div className="space-y-3">
          {[...Array(4)].map((_, i) => (
            <Skeleton key={i} className="h-16 rounded-xl" />
          ))}
        </div>
      ) : (
        <div className="rounded-xl border overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-muted/50">
              <tr>
                <th
                  className={`p-3 font-semibold text-muted-foreground ${ar ? "text-right" : "text-left"}`}
                >
                  {ar ? "الاسم" : "Name"}
                </th>
                <th
                  className={`p-3 font-semibold text-muted-foreground ${ar ? "text-right" : "text-left"}`}
                >
                  {ar ? "الموقع" : "Location"}
                </th>
                <th
                  className={`p-3 font-semibold text-muted-foreground ${ar ? "text-right" : "text-left"}`}
                >
                  {ar ? "الطوابق" : "Floors"}
                </th>
                <th
                  className={`p-3 font-semibold text-muted-foreground ${ar ? "text-right" : "text-left"}`}
                >
                  {ar ? "الغرف" : "Rooms"}
                </th>
                <th
                  className={`p-3 font-semibold text-muted-foreground ${ar ? "text-right" : "text-left"}`}
                >
                  {ar ? "السعة" : "Capacity"}
                </th>
                <th
                  className={`p-3 font-semibold text-muted-foreground ${ar ? "text-right" : "text-left"}`}
                >
                  {ar ? "الحالة" : "Status"}
                </th>
                <th className="p-3" />
              </tr>
            </thead>
            <tbody className="divide-y">
              {paginatedBuildings.map((b: any) => {
                const bFloorsCount =
                  b.floorsCount !== undefined
                    ? b.floorsCount
                    : floors.filter((f) => f.buildingId === b.id).length;
                const bRoomsCount =
                  b.roomsCount !== undefined
                    ? b.roomsCount
                    : rooms.filter((r) => r.buildingId === b.id).length;
                const realCapacity =
                  b.totalCapacity !== undefined
                    ? b.totalCapacity
                    : rooms
                        .filter((r) => r.buildingId === b.id)
                        .reduce(
                          (s: number, r: any) => s + (r.capacity || 0),
                          0,
                        );
                const realOccupancy =
                  b.currentOccupancy !== undefined
                    ? b.currentOccupancy
                    : rooms
                        .filter((r) => r.buildingId === b.id)
                        .reduce(
                          (s: number, r: any) => s + (r.currentOccupancy || 0),
                          0,
                        );
                return (
                  <tr
                    key={b.id}
                    className="hover:bg-muted/30 transition-colors"
                  >
                    <td className="p-3">
                      <div className="flex items-center gap-2">
                        <div className="w-8 h-8 rounded-lg bg-primary/10 flex items-center justify-center">
                          <Building2 className="w-4 h-4 text-primary" />
                        </div>
                        <span className="font-semibold">{b.name}</span>
                      </div>
                    </td>
                    <td className="p-3">
                      <span className="flex items-center gap-1 text-muted-foreground">
                        <MapPin className="w-3 h-3" />
                        {b.location || "—"}
                      </span>
                    </td>
                    <td className="p-3">
                      <Badge variant="secondary" className="font-medium">
                        {bFloorsCount}
                      </Badge>
                    </td>
                    <td className="p-3">
                      <Badge variant="secondary" className="font-medium">
                        {bRoomsCount}
                      </Badge>
                    </td>
                    <td className="p-3">
                      <div className="flex flex-col gap-0.5">
                        <span className="flex items-center gap-1 font-medium text-foreground">
                          <Users className="w-3.5 h-3.5 text-primary" />
                          <span>
                            {realCapacity} {ar ? "سرير" : "beds"}
                          </span>
                        </span>
                        {realCapacity > 0 && (
                          <span className="text-xs text-muted-foreground">
                            {ar
                              ? `مشغول: ${realOccupancy} (${Math.round((realOccupancy / realCapacity) * 100)}%)`
                              : `Occupied: ${realOccupancy} (${Math.round((realOccupancy / realCapacity) * 100)}%)`}
                          </span>
                        )}
                        {b.capacity > 0 && b.capacity !== realCapacity && (
                          <span
                            className="text-xs text-muted-foreground/60"
                            title={
                              ar ? "السعة الاسمية المسجلة" : "Nominal capacity"
                            }
                          >
                            {ar
                              ? `الاسمية: ${b.capacity}`
                              : `Nominal: ${b.capacity}`}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="p-3">
                      <span
                        className={`px-2 py-0.5 rounded-full text-xs font-semibold capitalize ${buildingStatusBadge(b.status)}`}
                      >
                        {b.status}
                      </span>
                    </td>
                    <td className="p-3">
                      <div className="flex items-center gap-1 justify-end">
                        <PermissionGate module="housing" action="edit">
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={ar ? "تعديل" : "Edit"}
                            className="h-8 w-8"
                            onClick={() => openEditBuilding(b)}
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </Button>
                        </PermissionGate>
                        <PermissionGate module="housing" action="delete">
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={ar ? "حذف" : "Delete"}
                            className="h-8 w-8 text-destructive hover:text-destructive"
                            onClick={() => setDeleteBuilding(b)}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </Button>
                        </PermissionGate>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {paginatedBuildings.length === 0 && (
                <tr>
                  <td
                    colSpan={7}
                    className="py-12 text-center text-muted-foreground"
                  >
                    <Building2 className="w-8 h-8 opacity-30 mx-auto mb-2" />
                    <p>{ar ? "لا توجد مبانٍ" : "No buildings yet"}</p>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {paginationMeta.total > 0 && (
        <DataPagination
          total={paginationMeta.total}
          pageSize={pageSize}
          onPageSizeChange={(size) => {
            setPageSize(size);
            setCurrentPage(1);
          }}
          currentPage={currentPage}
          onPageChange={setCurrentPage}
        />
      )}

      {/* Building Modal */}
      <Dialog
        open={buildingModal}
        onOpenChange={(v) => {
          setBuildingModal(v);
        }}
      >
        <DialogContent
          className="max-w-2xl max-h-[90vh] overflow-y-auto"
          srTitle={
            editBuilding
              ? ar
                ? "تعديل المبنى"
                : "Edit Building"
              : ar
                ? "إضافة مبنى جديد"
                : "Add New Building"
          }
        >
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Building2 className="w-5 h-5 text-primary" />
              {editBuilding
                ? ar
                  ? "تعديل المبنى"
                  : "Edit Building"
                : ar
                  ? "إضافة مبنى جديد"
                  : "Add New Building"}
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-4 py-1">
            {/* Basic info */}
            <div className="grid grid-cols-2 gap-3">
              <div className="col-span-2 space-y-1.5">
                <Label>{ar ? "الاسم *" : "Name *"}</Label>
                <Input
                  value={bForm.name}
                  onChange={(e) =>
                    setBForm((p) => ({ ...p, name: e.target.value }))
                  }
                  placeholder={ar ? "اسم المبنى" : "Building name"}
                />
              </div>
              <div className="space-y-1.5">
                <Label>{ar ? "الموقع" : "Location"}</Label>
                <Input
                  value={bForm.location}
                  onChange={(e) =>
                    setBForm((p) => ({ ...p, location: e.target.value }))
                  }
                  placeholder={ar ? "الموقع / العنوان" : "Location / address"}
                />
              </div>
              <div className="space-y-1.5">
                <Label>
                  {ar ? "السعة الاستيعابية (الاسمية)" : "Nominal Capacity"}
                </Label>
                <Input
                  type="number"
                  min={0}
                  value={bForm.capacity || ""}
                  onChange={(e) =>
                    setBForm((p) => ({
                      ...p,
                      capacity: Number(e.target.value) || 0,
                    }))
                  }
                  placeholder={ar ? "مثال: 50" : "e.g. 50"}
                />
              </div>
              <div className="col-span-2 space-y-1.5">
                <Label>{ar ? "الحالة" : "Status"}</Label>
                <Select
                  value={bForm.status}
                  onValueChange={(v) => setBForm((p) => ({ ...p, status: v }))}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="active">
                      {ar ? "نشط" : "Active"}
                    </SelectItem>
                    <SelectItem value="inactive">
                      {ar ? "غير نشط" : "Inactive"}
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            {/* Smart mode toggle */}
            {!editBuilding && (
              <>
                <Separator />
                <div className="flex items-center justify-between p-3 rounded-xl bg-primary/5 border border-primary/15">
                  <div className="flex items-center gap-2">
                    <Wand2 className="w-4 h-4 text-primary" />
                    <div>
                      <p className="text-sm font-semibold text-primary">
                        {ar ? "الإنشاء الجماعي" : "Bulk Generation"}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {ar
                          ? "إنشاء طوابق وغرف تلقائياً"
                          : "Auto-generate floors & rooms"}
                      </p>
                    </div>
                  </div>
                  <Switch
                    checked={smartMode}
                    onCheckedChange={(v) => {
                      setSmartMode(v);
                      if (v) {
                        setFloorConfigs([makeDefaultFloor(0)]);
                        setExpandedFloorConfigs(new Set([0]));
                      }
                    }}
                  />
                </div>

                {smartMode && (
                  <div className="space-y-3">
                    {/* Per-floor config cards */}
                    {floorConfigs.map((fc, idx) => {
                      const isOpen = expandedFloorConfigs.has(idx);
                      return (
                        <div
                          key={idx}
                          className="border rounded-xl overflow-hidden"
                        >
                          <div className="flex items-center justify-between px-4 py-2.5 bg-muted/40">
                            <button
                              className="flex items-center gap-2 flex-1 text-start"
                              onClick={() => toggleFloorConfig(idx)}
                            >
                              {isOpen ? (
                                <ChevronUp className="w-4 h-4 text-primary" />
                              ) : (
                                <ChevronDown className="w-4 h-4 text-muted-foreground" />
                              )}
                              <Layers className="w-4 h-4 text-primary/70" />
                              <span className="font-semibold text-sm">
                                {ar ? "الطابق" : "Floor"} {fc.floorNumber}
                              </span>
                              <span className="text-xs text-muted-foreground ms-1">
                                — {fc.roomsCount} {ar ? "غرفة" : "rooms"} ·{" "}
                                {fc.roomType} · {fc.roomCapacity}{" "}
                                {ar ? "سرير" : "beds/room"}
                              </span>
                              <span className="text-xs text-muted-foreground">
                                · {ar ? "من" : "from"} {fc.roomStartNumber}
                              </span>
                            </button>
                            {floorConfigs.length > 1 && (
                              <button
                                aria-label={ar ? "حذف الطابق" : "Delete floor"}
                                onClick={() => removeFloor(idx)}
                                className="text-destructive hover:text-destructive/80 p-1 rounded"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>

                          {isOpen && (
                            <div className="p-4 grid grid-cols-2 gap-3 bg-muted/10">
                              <div className="space-y-1.5">
                                <Label className="text-xs">
                                  {ar ? "رقم الطابق" : "Floor Number"}
                                </Label>
                                <Input
                                  value={fc.floorNumber}
                                  onChange={(e) =>
                                    updateFloorConfig(idx, {
                                      floorNumber: e.target.value,
                                    })
                                  }
                                  placeholder="1"
                                />
                              </div>
                              <div className="space-y-1.5">
                                <Label className="text-xs">
                                  {ar ? "عدد الغرف" : "Rooms Count"}
                                </Label>
                                <Input
                                  type="number"
                                  min={1}
                                  max={200}
                                  value={fc.roomsCount}
                                  onChange={(e) =>
                                    updateFloorConfig(idx, {
                                      roomsCount: Math.max(
                                        1,
                                        Number(e.target.value),
                                      ),
                                    })
                                  }
                                />
                              </div>
                              <div className="space-y-1.5">
                                <Label className="text-xs">
                                  {ar ? "نوع الغرفة" : "Room Type"}
                                </Label>
                                <Select
                                  value={fc.roomType}
                                  onValueChange={(v) => {
                                    const match = activeRoomTypeValues.find(
                                      (rt) => rt.value === v,
                                    );
                                    const autoCap = match?.parentValue
                                      ? Number(match.parentValue)
                                      : undefined;
                                    updateFloorConfig(idx, {
                                      roomType: v,
                                      ...(autoCap && autoCap > 0
                                        ? { roomCapacity: autoCap }
                                        : {}),
                                    });
                                  }}
                                >
                                  <SelectTrigger>
                                    <SelectValue />
                                  </SelectTrigger>
                                  <SelectContent>
                                    {activeRoomTypeNames.map((t) => (
                                      <SelectItem key={t} value={t}>
                                        {t}
                                      </SelectItem>
                                    ))}
                                    {fc.roomType &&
                                      !activeRoomTypeNames.includes(
                                        fc.roomType,
                                      ) && (
                                        <SelectItem value={fc.roomType}>
                                          {fc.roomType}
                                        </SelectItem>
                                      )}
                                  </SelectContent>
                                </Select>
                              </div>
                              <div className="space-y-1.5">
                                <Label className="text-xs">
                                  {ar
                                    ? "سعة الغرفة (أسرة)"
                                    : "Room Capacity (beds)"}
                                </Label>
                                <Input
                                  type="number"
                                  min={1}
                                  max={20}
                                  value={fc.roomCapacity}
                                  onChange={(e) =>
                                    updateFloorConfig(idx, {
                                      roomCapacity: Math.max(
                                        1,
                                        Number(e.target.value),
                                      ),
                                    })
                                  }
                                />
                              </div>
                              <div className="space-y-1.5">
                                <Label className="text-xs">
                                  {ar ? "رقم بداية الغرف" : "Room Start Number"}
                                </Label>
                                <Input
                                  type="number"
                                  min={1}
                                  value={fc.roomStartNumber}
                                  onChange={(e) =>
                                    updateFloorConfig(idx, {
                                      roomStartNumber: Math.max(
                                        1,
                                        Number(e.target.value),
                                      ),
                                    })
                                  }
                                />
                              </div>
                              <div className="space-y-1.5">
                                <Label className="text-xs">
                                  {ar ? "سياسة الجنس" : "Gender Policy"}
                                </Label>
                                <Select
                                  value={fc.genderPolicy || "__none__"}
                                  onValueChange={(v) =>
                                    updateFloorConfig(idx, {
                                      genderPolicy: v === "__none__" ? "" : v,
                                    })
                                  }
                                >
                                  <SelectTrigger>
                                    <SelectValue />
                                  </SelectTrigger>
                                  <SelectContent>
                                    <SelectItem value="__none__">
                                      {ar ? "مختلط" : "Mixed"}
                                    </SelectItem>
                                    <SelectItem value="M">
                                      {ar ? "ذكور" : "Male Only"}
                                    </SelectItem>
                                    <SelectItem value="F">
                                      {ar ? "إناث" : "Female Only"}
                                    </SelectItem>
                                  </SelectContent>
                                </Select>
                              </div>
                              <div className="col-span-2 p-2 rounded-lg bg-primary/5 text-xs text-muted-foreground">
                                {ar ? "أرقام الغرف" : "Room numbers"}:{" "}
                                <span className="font-mono font-bold text-foreground">
                                  {fc.roomStartNumber} —{" "}
                                  {fc.roomStartNumber + fc.roomsCount - 1}
                                </span>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}

                    <button
                      onClick={addFloor}
                      className="w-full py-2.5 border-2 border-dashed border-primary/30 rounded-xl text-sm text-primary/70 hover:border-primary hover:text-primary transition-colors flex items-center justify-center gap-2"
                    >
                      <Plus className="w-4 h-4" />
                      {ar ? "إضافة طابق" : "Add Floor"}
                    </button>

                    <div className="p-3 rounded-lg bg-primary/10 border border-primary/20 grid grid-cols-3 gap-3 text-center">
                      <div>
                        <p className="text-xl font-bold text-primary">
                          {floorConfigs.length}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {ar ? "طابق" : "Floors"}
                        </p>
                      </div>
                      <div>
                        <p className="text-xl font-bold text-primary">
                          {smartTotalRooms}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {ar ? "غرفة" : "Rooms"}
                        </p>
                      </div>
                      <div>
                        <p className="text-xl font-bold text-primary">
                          {smartTotalBeds}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {ar ? "سرير" : "Beds"}
                        </p>
                      </div>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setBuildingModal(false)}
              disabled={isBuildingGenerating}
            >
              {ar ? "إلغاء" : "Cancel"}
            </Button>
            <Button
              onClick={saveBuildingHandler}
              disabled={
                createBuildingMut.isPending ||
                updateBuildingMut.isPending ||
                isBuildingGenerating
              }
            >
              {isBuildingGenerating ? (
                <>
                  <Loader2 className="w-4 h-4 me-2 animate-spin" />
                  {ar ? "جاري الإنشاء..." : "Generating..."}
                </>
              ) : editBuilding ? (
                ar ? (
                  "حفظ"
                ) : (
                  "Save"
                )
              ) : smartMode ? (
                ar ? (
                  `إنشاء جماعي (${smartTotalRooms} غرفة)`
                ) : (
                  `Bulk Create (${smartTotalRooms} rooms)`
                )
              ) : ar ? (
                "إنشاء"
              ) : (
                "Create"
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={!!deleteBuilding}
        onOpenChange={(v) => !v && setDeleteBuilding(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {ar ? "حذف المبنى" : "Delete Building"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {(() => {
                const bFloorsCount = deleteBuilding
                  ? floors.filter((f) => f.buildingId === deleteBuilding.id)
                      .length
                  : 0;
                const bRoomsCount = deleteBuilding
                  ? rooms.filter((r) => r.buildingId === deleteBuilding.id)
                      .length
                  : 0;

                if (bRoomsCount > 0) {
                  return ar
                    ? `هذا المبنى يحتوي على ${bFloorsCount} طوابق و ${bRoomsCount} غرف. هل أنت متأكد من رغبتك في حذف المبنى مع جميع غرفه نهائياً؟ لا يمكن التراجع عن هذا الإجراء.`
                    : `This building contains ${bFloorsCount} floors and ${bRoomsCount} rooms. Are you sure you want to delete the building AND all its rooms permanently? This action cannot be undone.`;
                }

                return ar
                  ? "هل أنت متأكد؟ سيتم حذف المبنى نهائياً. لا يمكن التراجع عن هذا الإجراء."
                  : "Are you sure? This will delete the building permanently. This action cannot be undone.";
              })()}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{ar ? "إلغاء" : "Cancel"}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive hover:bg-destructive/90"
              onClick={confirmDeleteBuilding}
              disabled={deleteBuildingMut.isPending}
            >
              {ar ? "حذف المبنى والغرف" : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
