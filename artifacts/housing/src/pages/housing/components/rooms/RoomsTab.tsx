import { t } from "@/lib/i18n-lite";
import { RoomImportWizard } from "../import/RoomImportWizard";
import { Plus, FileDown, Trash2, QrCode } from "lucide-react";
import { loadXlsx } from "@/lib/lazy-xlsx";
import { getExportFileName } from "@/lib/date-utils";
import { useState, useEffect } from "react";
import { RoomQrModal } from "./RoomQrModal";
import { RoomQrBatchPrintDialog } from "./RoomQrBatchPrintDialog";
import { useQueryClient } from "@tanstack/react-query";
import { useLanguage } from "@/context/LanguageContext";
import { useProperty } from "@/context/PropertyContext";
import { toast } from "sonner";
import { PermissionGate } from "@/components/ui/permission-gate";
import { Button } from "@/components/ui/button";
import { DebouncedSearchInput } from "@/components/ui/debounced-search-input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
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
import {
  useCreateRoom,
  useUpdateRoom,
  useDeleteRoom,
  useListRooms,
} from "@workspace/api-client-react";
import { statusNorm } from "../../utils";
import { DataPagination } from "@/components/DataPagination";
import { RoomsTable } from "./RoomsTable";
import { RoomModals } from "./RoomModals";
import { useAllRows } from "@/lib/use-all-rows";

type Props = {
  propertyId: number;
  buildings: any[];
  floors: any[];
  rooms: any[];
  rLoading: boolean;
  externalEditRoom?: any;
  onClearExternalEditRoom?: () => void;
};

const EMPTY_FORM = {
  buildingId: 0,
  floorId: 0,
  roomNumber: "",
  roomType: "",
  capacity: 2,
  gender: "",
  status: "available",
  view: "",
  bedType: "",
  classification: "",
  separatorDoor: false as boolean,
  size: "",
  features: "",
  featuresList: [] as string[],
  notes: "",
};

export function RoomsTab({
  propertyId,
  buildings,
  floors,
  externalEditRoom,
  onClearExternalEditRoom,
}: Props) {
  const { language } = useLanguage();
  const ar = language === "ar";
  const queryClient = useQueryClient();
  const { properties } = useProperty();

  const [search, setSearch] = useState("");

  const createRoomMut = useCreateRoom();
  const updateRoomMut = useUpdateRoom();
  const deleteRoomMut = useDeleteRoom();

  const [roomModal, setRoomModal] = useState(false);
  const [importWizardOpen, setImportWizardOpen] = useState(false);
  const [editRoom, setEditRoom] = useState<any>(null);
  const [deleteRoom, setDeleteRoom] = useState<any>(null);
  const [rForm, setRForm] = useState<typeof EMPTY_FORM>(EMPTY_FORM);

  const [roomBuildingFilter, setRoomBuildingFilter] = useState("all");
  const [roomFloorFilter, setRoomFloorFilter] = useState("all");
  const [roomStatusFilter, setRoomStatusFilter] = useState("all");
  const [currentPage, setCurrentPage] = useState(1);

  useEffect(() => {
    setCurrentPage(1);
  }, [search, roomBuildingFilter, roomFloorFilter, roomStatusFilter]);

  const [pageSize, setPageSize] = useState(10);
  const [selectedRoomIds, setSelectedRoomIds] = useState<Set<number>>(
    new Set(),
  );
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [isBulkDeleting, setIsBulkDeleting] = useState(false);
  const [qrModalRoom, setQrModalRoom] = useState<any | null>(null);
  const [batchQrModalOpen, setBatchQrModalOpen] = useState(false);

  const invalidateAllHousingQueries = () => {
    queryClient.invalidateQueries({ queryKey: ["buildings"] });
    queryClient.invalidateQueries({ queryKey: ["floors"] });
    queryClient.invalidateQueries({ queryKey: ["rooms"] });
    queryClient.invalidateQueries({ queryKey: ["/api/buildings"] });
    queryClient.invalidateQueries({ queryKey: ["/api/floors"] });
    queryClient.invalidateQueries({ queryKey: ["/api/rooms"] });
    queryClient.invalidateQueries({ queryKey: ["room-inventory"] });
    queryClient.invalidateQueries();
  };

  const {
    data: _rDataWrapper,
    isLoading: rLoadingQuery,
    isFetching: rFetching,
  } = useListRooms(
    {
      propertyId,
      limit: pageSize,
      page: currentPage,
      search,
      buildingId:
        roomBuildingFilter === "all" ? undefined : Number(roomBuildingFilter),
      floorId: roomFloorFilter === "all" ? undefined : Number(roomFloorFilter),
      status: roomStatusFilter === "all" ? undefined : roomStatusFilter,
    } as any,
    { query: { keepPreviousData: true } as any },
  );

  const rData = (_rDataWrapper as any)?.data || [];
  const paginationMeta = (_rDataWrapper as any)?.pagination || { total: 0 };
  const rLoading = rLoadingQuery && rData.length === 0;

  // Fetch all rooms for reliable client-side duplicate room number check
  const { data: _allRoomsRaw } = useAllRows("/api/rooms", {
    propertyId,
  });
  const allPropertyRooms = (_allRoomsRaw as any)?.data || rData;

  const openAddRoom = () => {
    setEditRoom(null);
    setRForm({
      ...EMPTY_FORM,
      buildingId: buildings[0]?.id || 0,
      floorId: floors[0]?.id || 0,
    });
    setRoomModal(true);
  };

  const openEditRoom = (r: any) => {
    setEditRoom(r);
    const rawFeatures = r.featuresList ?? r.features ?? "";
    const featuresList: string[] = Array.isArray(rawFeatures)
      ? rawFeatures
      : String(rawFeatures)
          .split(/[,;\n]+/)
          .map((s: string) => s.trim())
          .filter(Boolean);
    setRForm({
      buildingId: r.buildingId || 0,
      floorId: r.floorId || 0,
      roomNumber: r.roomNumber || "",
      roomType: r.roomType || r.type || "",
      capacity: r.capacity || 2,
      gender: r.gender || "",
      status: statusNorm(r.status) || "available",
      view: r.view || "",
      bedType: r.bedType || "",
      classification: r.classification || "",
      separatorDoor: !!r.separatorDoor,
      size: r.size || (r.sizeSqm ? `${r.sizeSqm}m2` : ""),
      features:
        typeof r.features === "string" ? r.features : featuresList.join(", "),
      featuresList,
      notes: r.notes || "",
    });
    setRoomModal(true);
  };

  useEffect(() => {
    if (externalEditRoom) {
      openEditRoom(externalEditRoom);
      onClearExternalEditRoom?.();
    }
  }, [externalEditRoom]);

  const saveRoomHandler = async () => {
    const buildingFloors = (floors || []).filter(
      (f: any) => Number(f.buildingId) === Number(rForm.buildingId),
    );
    // Name only what is missing: telling someone the room number is required
    // when they filled it reads as a broken form.
    const missing = [
      !rForm.buildingId ? (ar ? "المبنى" : "Building") : null,
      !String(rForm.roomNumber ?? "").trim()
        ? ar
          ? "رقم الغرفة"
          : "Room number"
        : null,
    ].filter(Boolean) as string[];
    if (missing.length > 0) {
      toast.error(
        ar
          ? `${missing.join(" و ")} مطلوب`
          : `${missing.join(" and ")} required`,
      );
      return;
    }
    // النوع is required by the API, but nothing said so here: pressing save
    // with it empty did nothing the person could see. Say it, and say where a
    // type comes from when the list is empty, because then it cannot be picked
    // at all.
    if (!String(rForm.roomType ?? "").trim()) {
      toast.error(ar ? "نوع الغرفة مطلوب" : "Room type is required", {
        description: ar
          ? "اختر نوع الغرفة قبل الحفظ. إن لم يظهر أي نوع، أضف نوعاً من الإعدادات ثم أعد المحاولة."
          : "Choose a room type before saving. If none is listed, add one in Settings, then try again.",
      });
      return;
    }
    if (buildingFloors.length > 0 && !rForm.floorId) {
      toast.error(ar ? "يرجى تحديد الطابق" : "Please select a floor");
      return;
    }

    try {
      const computedFeaturesList = rForm.featuresList.length
        ? rForm.featuresList
        : rForm.features
            .split(/[,;\n]+/)
            .map((s: string) => s.trim())
            .filter(Boolean);

      const effectiveFloorId = rForm.floorId
        ? Number(rForm.floorId)
        : buildingFloors[0]?.id
          ? Number(buildingFloors[0].id)
          : undefined;
      if (effectiveFloorId === undefined) {
        toast.error(ar ? "يرجى تحديد الطابق" : "Please select a floor");
        return;
      }

      const dataToSave = {
        ...rForm,
        propertyId: Number(propertyId),
        buildingId: Number(rForm.buildingId),
        floorId: effectiveFloorId,
        capacity: Number(rForm.capacity) || 1,
        gender:
          rForm.gender === "" || rForm.gender === "__none__"
            ? null
            : rForm.gender,
        status:
          statusNorm(rForm.status) === "room_vacant" ||
          statusNorm(rForm.status) === "room_and_bed_vacant"
            ? "available"
            : statusNorm(rForm.status) === "bed_vacant"
              ? "available"
              : rForm.status || "available",
        featuresList: computedFeaturesList,
        features: rForm.features || computedFeaturesList.join(", "),
      };

      if (editRoom) {
        const headers: Record<string, string> = {
          "Content-Type": "application/json",
        };

        const res = await fetch(
          `/api/rooms/${editRoom.id}?propertyId=${propertyId}`,
          {
            method: "PATCH",
            headers,
            credentials: "include",
            body: JSON.stringify(dataToSave),
          },
        );
        if (!res.ok) {
          const errData = await res
            .json()
            .catch(() => ({ error: "Failed to update room" }));
          throw new Error(
            errData.error || errData.message || "Failed to update room",
          );
        }
        toast.success(ar ? "تم تحديث الغرفة بنجاح" : "Room Updated", {
          description: ar
            ? "تم حفظ تعديلات الغرفة بنجاح."
            : "Room details updated successfully.",
        });
      } else {
        await createRoomMut.mutateAsync({ data: dataToSave });
        toast.success(ar ? "تم إضافة الغرفة بنجاح" : "Room Added", {
          description: ar
            ? "تم إضافة الغرفة الجديدة بنجاح."
            : "New room added successfully.",
        });
      }
      invalidateAllHousingQueries();
      setRoomModal(false);
    } catch (err: any) {
      toast.error(ar ? "فشل الحفظ" : "Save Failed", {
        description:
          err.message ||
          (ar
            ? "حدث خطأ أثناء حفظ بيانات الغرفة"
            : "An error occurred while saving room details."),
      });
    }
  };

  const confirmDeleteRoom = async () => {
    if (!deleteRoom) return;
    if (deleteRoom.id === undefined) {
      toast.error(
        t(
          "Error: Room ID is undefined! Cannot delete.",
          "خطأ: معرّف الغرفة غير محدد، لا يمكن الحذف.",
        ),
      );
      return;
    }
    try {
      const res = await fetch(
        `/api/rooms/${deleteRoom.id}?propertyId=${propertyId}`,
        {
          method: "DELETE",
        },
      );
      if (!res.ok) {
        const data = await res
          .json()
          .catch(() => ({ error: "Failed to delete room" }));
        throw new Error(data.error || "Failed to delete room");
      }
      setDeleteRoom(null);
      toast.success(ar ? "تم حذف الغرفة بنجاح" : "Room Deleted", {
        description: ar
          ? "تم حذف الغرفة من النظام بنجاح."
          : "Room has been deleted successfully.",
      });
      invalidateAllHousingQueries();
    } catch (err: any) {
      toast.error(ar ? "فشل الحذف" : "Delete Failed", {
        description:
          err.message || (ar ? "تعذر حذف الغرفة" : "Could not delete room."),
      });
    }
  };

  const handleBulkDeleteRooms = async () => {
    const ids = Array.from(selectedRoomIds);
    if (ids.length === 0) return;
    setIsBulkDeleting(true);
    try {
      const res = await fetch("/api/rooms/bulk-delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids, propertyId }),
      });
      if (!res.ok) {
        const err = await res
          .json()
          .catch(() => ({ error: "Failed to delete" }));
        throw new Error(err.error || "Failed to delete");
      }
      const data = await res.json();
      setConfirmBulkDelete(false);
      if (data.skippedCount > 0) {
        toast.warning(ar ? "تنبيه الحذف" : "Bulk Delete Notice", {
          description: ar
            ? `تم حذف ${data.deletedCount} غرفة، وتخطي ${data.skippedCount} غرفة لوجود ساكنين مسكنين بها.`
            : `Deleted ${data.deletedCount} rooms, skipped ${data.skippedCount} with active residents.`,
        });
      } else {
        toast.success(ar ? "تم الحذف بنجاح" : "Deleted Successfully", {
          description: ar
            ? `تم حذف ${data.deletedCount} غرفة بنجاح.`
            : `Successfully deleted ${data.deletedCount} rooms.`,
        });
      }
      setSelectedRoomIds(new Set());
      invalidateAllHousingQueries();
    } catch (e: any) {
      toast.error(ar ? "فشل الحذف الجماعي" : "Bulk Delete Failed", {
        description:
          e.message ||
          (ar
            ? "حدث خطأ أثناء محاولة الحذف"
            : "An error occurred during bulk deletion."),
      });
    } finally {
      setIsBulkDeleting(false);
    }
  };

  const exportRooms = async () => {
    const rows = rData.map((r: any) => {
      const bld = buildings.find((b: any) => b.id === r.buildingId);
      const flr = floors.find((f: any) => f.id === r.floorId);
      return ar
        ? {
            "رقم الغرفة": r.roomNumber ?? "",
            "تصنيف الغرفة": r.classification ?? "",
            "نوع الغرفة": r.roomType || r.type || "",
            "نوع السرير": r.bedType ?? "",
            السعة: r.capacity ?? 1,
            "الإشغال الحالي": r.currentOccupancy ?? 0,
            الطابق: flr ? `${flr.floorNumber}` : (r.floor ?? ""),
            المبنى: bld ? bld.name : (r.building ?? ""),
            الحالة: r.status ?? "",
            "إطلالة الغرفة": r.view ?? "",
            "باب فاصل": r.separatorDoor ? "نعم" : "لا",
            المساحة: r.size || (r.sizeSqm ? `${r.sizeSqm}m2` : ""),
            المميزات: Array.isArray(r.featuresList)
              ? r.featuresList.join(", ")
              : typeof r.features === "string"
                ? r.features
                : "",
            ملاحظات: r.notes ?? "",
          }
        : {
            "Room Number": r.roomNumber ?? "",
            "Room Classification": r.classification ?? "",
            "Room Type": r.roomType || r.type || "",
            "Bed Type": r.bedType ?? "",
            Capacity: r.capacity ?? 1,
            "Current Occupancy": r.currentOccupancy ?? 0,
            Floor: flr ? `${flr.floorNumber}` : (r.floor ?? ""),
            Building: bld ? bld.name : (r.building ?? ""),
            Status: r.status ?? "",
            View: r.view ?? "",
            "Separator Door": r.separatorDoor ? "Yes" : "No",
            Size: r.size || (r.sizeSqm ? `${r.sizeSqm}m2` : ""),
            Features: Array.isArray(r.featuresList)
              ? r.featuresList.join(", ")
              : typeof r.features === "string"
                ? r.features
                : "",
            Notes: r.notes ?? "",
          };
    });

    const XLSX = await loadXlsx();
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(rows);
    XLSX.utils.book_append_sheet(wb, ws, ar ? "الغرف" : "Rooms");
    XLSX.writeFile(wb, getExportFileName(ar ? "الغرف" : "Rooms", "xlsx"));
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col md:flex-row gap-4 justify-between items-start md:items-center">
        <div className="flex flex-wrap gap-2 items-center">
          <Select
            value={roomBuildingFilter}
            onValueChange={(val) => {
              setRoomBuildingFilter(val);
              setCurrentPage(1);
            }}
          >
            <SelectTrigger className="w-[140px] bg-background">
              <SelectValue placeholder={ar ? "المبنى..." : "Building..."} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">
                {ar ? "كل المباني" : "All Buildings"}
              </SelectItem>
              {buildings.map((b) => (
                <SelectItem key={b.id} value={String(b.id)}>
                  {b.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select
            value={roomFloorFilter}
            onValueChange={(val) => {
              setRoomFloorFilter(val);
              setCurrentPage(1);
            }}
          >
            <SelectTrigger className="w-[140px] bg-background">
              <SelectValue placeholder={ar ? "الطابق..." : "Floor..."} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">
                {ar ? "كل الطوابق" : "All Floors"}
              </SelectItem>
              {floors
                .filter(
                  (f) =>
                    roomBuildingFilter === "all" ||
                    f.buildingId === Number(roomBuildingFilter),
                )
                .map((f) => (
                  <SelectItem key={f.id} value={String(f.id)}>
                    {ar ? "طابق" : "Floor"} {f.floorNumber}
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>

          <Select
            value={roomStatusFilter}
            onValueChange={(val) => {
              setRoomStatusFilter(val);
              setCurrentPage(1);
            }}
          >
            <SelectTrigger className="w-[150px] bg-background">
              <SelectValue placeholder={ar ? "الحالة..." : "Status..."} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">
                {ar ? "كل الحالات" : "All Statuses"}
              </SelectItem>
              <SelectItem value="room_and_bed_vacant">
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-sky-500 shrink-0" />
                  <span>
                    {ar ? "روم آند بد فيكنت (الكل)" : "Room & Bed Vacant"}
                  </span>
                </div>
              </SelectItem>
              <SelectItem value="room_vacant">
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-status-approved-text shrink-0" />
                  <span>
                    {ar
                      ? "روم فيكنت (غرف فارغة بالكامل)"
                      : "Room Vacant (Only Full Rooms)"}
                  </span>
                </div>
              </SelectItem>
              <SelectItem value="bed_vacant">
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-teal-500 shrink-0" />
                  <span>
                    {ar
                      ? "بد فيكنت (أسِرّة شاغرة)"
                      : "Bed Vacant (Only Vacant Beds)"}
                  </span>
                </div>
              </SelectItem>
              <SelectItem value="dirty">
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-status-low-text shrink-0" />
                  <span>{ar ? "تحتاج تنظيف" : "Vacant Dirty"}</span>
                </div>
              </SelectItem>
              <SelectItem value="occupied">
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-blue-500 shrink-0" />
                  <span>{ar ? "مشغولة" : "Occupied Clean"}</span>
                </div>
              </SelectItem>
              <SelectItem value="occupied_dirty">
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-status-low-text shrink-0" />
                  <span>{ar ? "مشغولة (تحتاج تنظيف)" : "Occupied Dirty"}</span>
                </div>
              </SelectItem>
              <SelectItem value="occupied_vacation">
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-purple-500 shrink-0" />
                  <span>{ar ? "في إجازة" : "On Vacation"}</span>
                </div>
              </SelectItem>
              <SelectItem value="out_of_service">
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-slate-400 shrink-0" />
                  <span>{ar ? "صيانة مؤقتة" : "Out of Service"}</span>
                </div>
              </SelectItem>
              <SelectItem value="out_of_order">
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-status-rejected-text shrink-0" />
                  <span>{ar ? "خارج الخدمة" : "Out of Order"}</span>
                </div>
              </SelectItem>
            </SelectContent>
          </Select>

          <DebouncedSearchInput
            className="w-[160px]"
            placeholder={ar ? "بحث..." : "Search..."}
            value={search}
            onDebouncedChange={setSearch}
            delay={500}
          />

          <p className="text-sm text-muted-foreground">
            {paginationMeta.total} {ar ? "غرفة" : "rooms"}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            onClick={() => setBatchQrModalOpen(true)}
            className="gap-1.5 text-xs font-semibold h-9"
            title={ar ? "طباعة ملصقات QR للغرف" : "Print Room QR Stickers"}
          >
            <QrCode className="w-3.5 h-3.5 text-indigo-600" />
            {ar ? "طباعة ملصقات QR" : "Print QR Stickers"}
          </Button>

          <PermissionGate module="housing" action="export">
            <Button
              variant="outline"
              onClick={exportRooms}
              className="gap-1.5 text-xs font-semibold h-9"
            >
              <FileDown className="w-3.5 h-3.5" />
              {ar ? "تصدير Excel" : "Export Excel"}
            </Button>
          </PermissionGate>

          <PermissionGate module="housing" action="create">
            <Button onClick={openAddRoom} className="gap-2">
              <Plus className="w-4 h-4" />
              {ar ? "إضافة غرفة" : "Add Room"}
            </Button>
          </PermissionGate>
        </div>
      </div>

      {selectedRoomIds.size > 0 && (
        <div className="flex flex-wrap items-center gap-3 p-3 rounded-xl bg-primary/5 border border-primary/20">
          <span className="text-sm font-semibold text-primary">
            {selectedRoomIds.size} {ar ? "غرفة محددة" : "rooms selected"}
          </span>

          <Button
            variant="outline"
            size="sm"
            className="gap-1.5 text-xs font-semibold h-8 bg-background border-primary/30 text-primary hover:bg-primary/10"
            onClick={() => setBatchQrModalOpen(true)}
          >
            <QrCode className="w-3.5 h-3.5" />
            {ar
              ? `طباعة QR للمحدد (${selectedRoomIds.size})`
              : `Print QR for Selected (${selectedRoomIds.size})`}
          </Button>

          <PermissionGate module="housing" action="delete">
            <Button
              variant="destructive"
              size="sm"
              className="gap-1.5 text-xs font-semibold h-8"
              onClick={() => setConfirmBulkDelete(true)}
            >
              <Trash2 className="w-3.5 h-3.5" />
              {ar ? "حذف الغرف المحددة" : "Delete Selected"}
            </Button>
          </PermissionGate>

          <Button
            variant="ghost"
            size="sm"
            className="text-xs"
            onClick={() => setSelectedRoomIds(new Set())}
          >
            {ar ? "إلغاء التحديد" : "Clear"}
          </Button>
        </div>
      )}

      <AlertDialog open={confirmBulkDelete} onOpenChange={setConfirmBulkDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {ar ? "تأكيد حذف الغرف المحددة" : "Confirm Bulk Delete"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {ar
                ? `هل أنت متأكد من حذف ${selectedRoomIds.size} غرفة محددة؟ سيتم حذف الغرف الشاغرة فقط ولن يتم حذف أي غرفة مسكن بها سكان حالياً.`
                : `Are you sure you want to delete ${selectedRoomIds.size} selected rooms? Only vacant rooms will be deleted; occupied rooms will be skipped.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isBulkDeleting}>
              {ar ? "إلغاء" : "Cancel"}
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={handleBulkDeleteRooms}
              disabled={isBulkDeleting}
              className="bg-destructive hover:bg-destructive/90 text-destructive-foreground"
            >
              {isBulkDeleting ? (
                <span className="flex items-center gap-2">
                  <span className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin" />
                  {ar ? "جاري الحذف..." : "Deleting..."}
                </span>
              ) : ar ? (
                "تأكيد الحذف"
              ) : (
                "Confirm Delete"
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <RoomsTable
        buildings={buildings}
        floors={floors}
        rLoading={rLoading}
        filteredRoomsTab={rData}
        onEditRoom={openEditRoom}
        onDeleteRoom={setDeleteRoom}
        onViewQr={(r) => setQrModalRoom(r)}
        selectedRoomIds={selectedRoomIds}
        onToggleRoom={(id) =>
          setSelectedRoomIds((prev) => {
            const next = new Set(prev);
            next.has(id) ? next.delete(id) : next.add(id);
            return next;
          })
        }
        onToggleAll={() => {
          if (selectedRoomIds.size === rData.length) {
            setSelectedRoomIds(new Set());
          } else {
            setSelectedRoomIds(new Set(rData.map((r: any) => r.id)));
          }
        }}
      />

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

      <RoomImportWizard
        open={importWizardOpen}
        onOpenChange={setImportWizardOpen}
        properties={properties}
        currentPropertyId={propertyId}
        buildings={buildings}
        existingRooms={rData}
        onImportSuccess={() => {
          queryClient.invalidateQueries();
        }}
      />
      <RoomModals
        propertyId={propertyId}
        buildings={buildings}
        floors={floors}
        rooms={allPropertyRooms}
        roomModal={roomModal}
        setRoomModal={setRoomModal}
        editRoom={editRoom}
        rForm={rForm}
        setRForm={setRForm}
        saveRoomHandler={saveRoomHandler}
        isSaving={createRoomMut.isPending || updateRoomMut.isPending}
        deleteRoom={deleteRoom}
        setDeleteRoom={setDeleteRoom}
        confirmDeleteRoom={confirmDeleteRoom}
        isDeleting={deleteRoomMut.isPending}
      />

      <RoomQrModal
        open={!!qrModalRoom}
        onOpenChange={(open) => !open && setQrModalRoom(null)}
        room={qrModalRoom}
        propertyId={propertyId}
        propertyName={
          properties.find((p: any) => p.id === propertyId)?.displayName ||
          properties.find((p: any) => p.id === propertyId)?.name ||
          ""
        }
      />

      <RoomQrBatchPrintDialog
        open={batchQrModalOpen}
        onOpenChange={setBatchQrModalOpen}
        rooms={allPropertyRooms}
        buildings={buildings}
        floors={floors}
        propertyId={propertyId}
        propertyName={
          properties.find((p: any) => p.id === propertyId)?.displayName ||
          properties.find((p: any) => p.id === propertyId)?.name ||
          ""
        }
        selectedRoomIds={selectedRoomIds.size > 0 ? selectedRoomIds : undefined}
      />
    </div>
  );
}
