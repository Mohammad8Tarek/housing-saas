import { useState, useMemo, useEffect } from "react";
import { useLanguage } from "@/context/LanguageContext";
import { PermissionGate } from "@/components/ui/permission-gate";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { X, Plus, AlertCircle } from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useLookupValues, LOOKUP_CATEGORIES } from "@/hooks/use-lookup-values";
import { roomStatusBadge, getRoomStatusLabel } from "../../utils";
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

const SUGGESTED_FEATURES = [
  "Bedroom",
  "Bathroom",
  "Seating area",
  "Kitchenette",
  "Balcony",
  "Air conditioning",
  "WiFi",
  "TV",
  "Mini fridge",
  "Safe",
  "Wardrobe",
  "Study desk",
  "Washing machine",
  "Iron",
];

type Props = {
  propertyId?: number;
  buildings: any[];
  floors: any[];
  rooms?: any[];
  roomModal: boolean;
  setRoomModal: (v: boolean) => void;
  editRoom: any;
  rForm: any;
  setRForm: (v: any) => void;
  saveRoomHandler: () => void;
  isSaving: boolean;

  deleteRoom: any;
  setDeleteRoom: (v: any) => void;
  confirmDeleteRoom: () => void;
  isDeleting: boolean;
};

export function RoomModals({
  propertyId,
  buildings,
  floors,
  rooms = [],
  roomModal,
  setRoomModal,
  editRoom,
  rForm,
  setRForm,
  saveRoomHandler,
  isSaving,
  deleteRoom,
  setDeleteRoom,
  confirmDeleteRoom,
  isDeleting,
}: Props) {
  const { language } = useLanguage();
  const ar = language === "ar";
  const [featureInput, setFeatureInput] = useState("");

  const isDuplicateRoomNumber = useMemo(() => {
    if (!rForm.roomNumber?.trim() || !rForm.buildingId) return false;
    const trimmed = rForm.roomNumber.trim().toLowerCase();
    const editRoomId = editRoom?.id != null ? Number(editRoom.id) : null;

    // If editing and the user didn't change the room number or building, don't flag as duplicate
    if (
      editRoom &&
      String(editRoom.roomNumber || "")
        .trim()
        .toLowerCase() === trimmed &&
      Number(editRoom.buildingId) === Number(rForm.buildingId)
    ) {
      return false;
    }

    return (rooms || []).some(
      (r: any) =>
        (editRoomId === null || Number(r.id ?? r.roomId) !== editRoomId) &&
        Number(r.buildingId) === Number(rForm.buildingId) &&
        String(r.roomNumber || "")
          .trim()
          .toLowerCase() === trimmed,
    );
  }, [rForm.roomNumber, rForm.buildingId, rooms, editRoom]);

  const { data: lookupRoomTypes = [] } = useLookupValues(
    propertyId || 0,
    LOOKUP_CATEGORIES.ROOM_TYPE,
  );

  const { data: lookupClassifications = [] } = useLookupValues(
    propertyId || 0,
    LOOKUP_CATEGORIES.ROOM_CLASSIFICATION,
  );

  const activeLookupTypes = lookupRoomTypes.filter((t: any) => !t.disabled);
  const availableRoomTypes = Array.from(
    new Set([
      ...activeLookupTypes.map((t: any) => t.value),
      ...(rForm.roomType ? [rForm.roomType] : []),
    ]),
  ).filter(Boolean);

  const activeClassifications = lookupClassifications.filter(
    (t: any) => !t.disabled,
  );
  const availableClassifications = Array.from(
    new Set([
      ...activeClassifications.map((t: any) => t.value),
      ...(rForm.classification ? [rForm.classification] : []),
    ]),
  ).filter(Boolean);

  const { data: lookupBedTypes = [] } = useLookupValues(
    propertyId || 0,
    LOOKUP_CATEGORIES.BED_TYPE,
  );
  const activeBedTypes = lookupBedTypes.filter((t: any) => !t.disabled);
  const availableBedTypes = Array.from(
    new Set([
      ...activeBedTypes.map((t: any) => t.value),
      ...(rForm.bedType ? [rForm.bedType] : []),
    ]),
  ).filter(Boolean);

  const { data: lookupViews = [] } = useLookupValues(
    propertyId || 0,
    LOOKUP_CATEGORIES.ROOM_VIEW,
  );
  const activeViews = lookupViews.filter((v: any) => !v.disabled);
  const availableViews = Array.from(
    new Set([
      ...activeViews.map((v: any) => v.value),
      ...(rForm.view ? [rForm.view] : []),
    ]),
  ).filter(Boolean);

  const matchedType = activeLookupTypes.find(
    (t: any) => t.value === rForm.roomType,
  );
  const isCapacityLocked = !!(
    matchedType?.parentValue && Number(matchedType.parentValue) > 0
  );
  const configuredCapacity = isCapacityLocked
    ? Number(matchedType.parentValue)
    : null;

  useEffect(() => {
    if (
      isCapacityLocked &&
      configuredCapacity &&
      rForm.capacity !== configuredCapacity
    ) {
      setRForm((p: any) => ({ ...p, capacity: configuredCapacity }));
    }
  }, [isCapacityLocked, configuredCapacity, rForm.capacity, setRForm]);

  const featuresList: string[] = Array.isArray(rForm.featuresList)
    ? rForm.featuresList
    : typeof rForm.features === "string" && rForm.features
      ? rForm.features
          .split(/[,;\n]+/)
          .map((s: string) => s.trim())
          .filter(Boolean)
      : [];

  const addFeature = (feat: string) => {
    const trimmed = feat.trim();
    if (!trimmed) return;
    if (featuresList.some((f) => f.toLowerCase() === trimmed.toLowerCase()))
      return;
    const next = [...featuresList, trimmed];
    setRForm((p: any) => ({
      ...p,
      featuresList: next,
      features: next.join(", "),
    }));
    setFeatureInput("");
  };

  const removeFeature = (feat: string) => {
    const next = featuresList.filter((f) => f !== feat);
    setRForm((p: any) => ({
      ...p,
      featuresList: next,
      features: next.join(", "),
    }));
  };

  return (
    <>
      <Dialog open={roomModal} onOpenChange={setRoomModal}>
        <DialogContent
          className="max-w-2xl max-h-[90vh] overflow-y-auto"
          srTitle={
            editRoom
              ? ar
                ? "تعديل الغرفة"
                : "Edit Room"
              : ar
                ? "إضافة غرفة"
                : "Add Room"
          }
        >
          <DialogHeader>
            <DialogTitle>
              {editRoom
                ? ar
                  ? "تعديل الغرفة"
                  : "Edit Room"
                : ar
                  ? "إضافة غرفة"
                  : "Add Room"}
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-5 py-2">
            {/* -- Section 1: Location -- */}
            <div>
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-3">
                {ar ? "الموقع والبيانات" : "Location & Identity"}
              </p>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label>{ar ? "المبنى" : "Building"} *</Label>
                  <Select
                    value={String(rForm.buildingId)}
                    onValueChange={(v) =>
                      setRForm((p: any) => ({
                        ...p,
                        buildingId: Number(v),
                        floorId: 0,
                      }))
                    }
                  >
                    <SelectTrigger>
                      <SelectValue
                        placeholder={ar ? "اختر المبنى" : "Building"}
                      />
                    </SelectTrigger>
                    <SelectContent>
                      {buildings.map((b) => (
                        <SelectItem key={b.id} value={String(b.id)}>
                          {b.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label>{ar ? "الطابق" : "Floor"} *</Label>
                  <Select
                    value={String(rForm.floorId)}
                    onValueChange={(v) =>
                      setRForm((p: any) => ({ ...p, floorId: Number(v) }))
                    }
                    disabled={!rForm.buildingId}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder={ar ? "اختر الطابق" : "Floor"} />
                    </SelectTrigger>
                    <SelectContent>
                      {floors
                        .filter((f) => f.buildingId === rForm.buildingId)
                        .map((f) => (
                          <SelectItem key={f.id} value={String(f.id)}>
                            {ar ? "الطابق" : "Floor"} {f.floorNumber}
                          </SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label>{ar ? "رقم الغرفة" : "Room Number"} *</Label>
                  <Input
                    value={rForm.roomNumber}
                    onChange={(e) =>
                      setRForm((p: any) => ({
                        ...p,
                        roomNumber: e.target.value,
                      }))
                    }
                    placeholder="e.g. 101, A-205"
                    className={
                      isDuplicateRoomNumber
                        ? "border-destructive focus-visible:ring-destructive bg-destructive/5"
                        : ""
                    }
                  />
                  {isDuplicateRoomNumber && (
                    <div className="flex items-center gap-1.5 text-xs text-destructive font-medium mt-1 animate-in fade-in slide-in-from-top-1">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        {ar
                          ? "رقم الغرفة هذا مسجل مسبقاً في هذا المبنى"
                          : "This room number already exists in this building"}
                      </span>
                    </div>
                  )}
                </div>
                <div className="space-y-1.5">
                  <Label>{ar ? "التصنيف" : "Classification"}</Label>
                  <Select
                    value={rForm.classification || "__none__"}
                    onValueChange={(v) => {
                      const val = v === "__none__" ? "" : v;
                      setRForm((p: any) => {
                        const updated: any = { ...p, classification: val };
                        if (
                          val.toLowerCase().includes("family") &&
                          (!p.capacity || p.capacity < 3)
                        ) {
                          updated.capacity = 4;
                        }
                        return updated;
                      });
                    }}
                  >
                    <SelectTrigger>
                      <SelectValue
                        placeholder={
                          ar ? "اختر التصنيف..." : "Select classification..."
                        }
                      />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none__">
                        {ar ? "بدون تصنيف (قياسي)" : "None (Standard)"}
                      </SelectItem>
                      {availableClassifications.map((cls) => (
                        <SelectItem key={cls} value={cls}>
                          {cls}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </div>

            {/* -- Section 2: Room Specs -- */}
            <div>
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-3">
                {ar ? "مواصفات الغرفة" : "Room Specifications"}
              </p>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label>{ar ? "النوع" : "Type"}</Label>
                  <Select
                    value={rForm.roomType}
                    onValueChange={(v) => {
                      const matched = activeLookupTypes.find(
                        (t: any) => t.value === v,
                      );
                      const configuredCap = matched?.parentValue
                        ? Number(matched.parentValue)
                        : null;
                      setRForm((p: any) => ({
                        ...p,
                        roomType: v,
                        ...(configuredCap && configuredCap > 0
                          ? { capacity: configuredCap }
                          : {}),
                      }));
                    }}
                  >
                    <SelectTrigger>
                      <SelectValue
                        placeholder={
                          ar ? "اختر نوع الغرفة" : "Select Room Type"
                        }
                      />
                    </SelectTrigger>
                    <SelectContent>
                      {availableRoomTypes.map((t) => (
                        <SelectItem key={t} value={t}>
                          {t}
                        </SelectItem>
                      ))}
                      {rForm.roomType &&
                        !availableRoomTypes.includes(rForm.roomType) && (
                          <SelectItem value={rForm.roomType}>
                            {rForm.roomType}
                          </SelectItem>
                        )}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label>{ar ? "نوع السرير" : "Bed Type"}</Label>
                  <Select
                    value={rForm.bedType || "__none__"}
                    onValueChange={(v) =>
                      setRForm((p: any) => ({
                        ...p,
                        bedType: v === "__none__" ? "" : v,
                      }))
                    }
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none__">
                        — {ar ? "غير محدد" : "Not specified"}
                      </SelectItem>
                      {availableBedTypes.map((t) => (
                        <SelectItem key={t} value={t}>
                          {t}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Label>{ar ? "السعة القصوى" : "Max Capacity"}</Label>
                    {isCapacityLocked && (
                      <span className="text-xs text-emerald-600 dark:text-emerald-400 font-semibold bg-emerald-50 dark:bg-emerald-950/60 px-1.5 py-0.5 rounded border border-emerald-200 dark:border-emerald-800">
                        {ar
                          ? `محددة بنوع الغرفة (${configuredCapacity} أسرة)`
                          : `Locked by Type (${configuredCapacity} beds)`}
                      </span>
                    )}
                  </div>
                  <Input
                    type="number"
                    min={1}
                    value={
                      isCapacityLocked && configuredCapacity
                        ? configuredCapacity
                        : rForm.capacity
                    }
                    readOnly={isCapacityLocked}
                    disabled={isCapacityLocked}
                    className={
                      isCapacityLocked
                        ? "bg-muted/70 cursor-not-allowed font-bold"
                        : ""
                    }
                    onChange={(e) => {
                      if (!isCapacityLocked) {
                        setRForm((p: any) => ({
                          ...p,
                          capacity: Math.max(1, Number(e.target.value)),
                        }));
                      }
                    }}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>{ar ? "المساحة" : "Size"}</Label>
                  <Input
                    value={rForm.size}
                    onChange={(e) =>
                      setRForm((p: any) => ({ ...p, size: e.target.value }))
                    }
                    placeholder="e.g. 40m2, 50 sqm"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>{ar ? "الإطلالة" : "View"}</Label>
                  <Select
                    value={rForm.view || "__none__"}
                    onValueChange={(v) =>
                      setRForm((p: any) => ({
                        ...p,
                        view: v === "__none__" ? "" : v,
                      }))
                    }
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none__">
                        — {ar ? "غير محدد" : "Not specified"}
                      </SelectItem>
                      {availableViews.map((v) => (
                        <SelectItem key={v} value={v}>
                          {v}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label>
                    {ar ? "باب متصل (Connecting)" : "Separator Door"}
                  </Label>
                  <Select
                    value={rForm.separatorDoor ? "yes" : "no"}
                    onValueChange={(v) =>
                      setRForm((p: any) => ({
                        ...p,
                        separatorDoor: v === "yes",
                      }))
                    }
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="no">
                        {ar ? "لا يوجد" : "No"}
                      </SelectItem>
                      <SelectItem value="yes">
                        {ar ? "يوجد باب" : "Yes"}
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </div>

            {/* -- Section 3: Policy -- */}
            <div>
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-3">
                {ar ? "السياسات والحالة" : "Policy & Status"}
              </p>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label>{ar ? "سياسة الجنس" : "Gender Policy"}</Label>
                  <Select
                    value={rForm.gender || "__none__"}
                    onValueChange={(v) =>
                      setRForm((p: any) => ({
                        ...p,
                        gender: v === "__none__" ? "" : v,
                      }))
                    }
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none__">
                        {ar ? "مشترك / غير محدد" : "Mixed / None"}
                      </SelectItem>
                      <SelectItem value="M">{ar ? "ذكور" : "Male"}</SelectItem>
                      <SelectItem value="F">
                        {ar ? "إناث" : "Female"}
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label>{ar ? "حالة الغرفة" : "Room Status"}</Label>
                  <div className="flex items-center gap-2 h-10 px-3 rounded-md border bg-muted/40 text-xs">
                    <span
                      className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold ${roomStatusBadge(rForm.status || "available")}`}
                    >
                      {getRoomStatusLabel(rForm.status || "available", ar)}
                    </span>
                    <span className="text-xs text-muted-foreground truncate">
                      (
                      {ar
                        ? "تدار عبر الهاوس كيبنج"
                        : "Managed via Housekeeping"}
                      )
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* -- Section 4: Room Features -- */}
            <div>
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-3">
                {" "}
                {ar
                  ? "مزايا ومرافق الغرفة (Room Features)"
                  : "Room Features & Amenities"}
              </p>

              {/* Tags display */}
              <div className="flex flex-wrap gap-1.5 mb-3 min-h-[32px]">
                {featuresList.length === 0 && (
                  <span className="text-xs text-muted-foreground italic">
                    {ar
                      ? "لم تتم إضافة أي ميزات بعد..."
                      : "No features added yet..."}
                  </span>
                )}
                {featuresList.map((feat) => (
                  <Badge
                    key={feat}
                    variant="secondary"
                    className="gap-1 text-xs cursor-pointer pr-1.5"
                  >
                    {feat}
                    <button
                      type="button"
                      onClick={() => removeFeature(feat)}
                      className="ml-0.5 hover:text-destructive rounded-full"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </Badge>
                ))}
              </div>

              {/* Quick add suggestions */}
              <div className="flex flex-wrap gap-1.5 mb-3">
                {SUGGESTED_FEATURES.filter(
                  (f) =>
                    !featuresList.some(
                      (e) => e.toLowerCase() === f.toLowerCase(),
                    ),
                ).map((feat) => (
                  <button
                    key={feat}
                    type="button"
                    onClick={() => addFeature(feat)}
                    className="px-2 py-0.5 rounded-full border border-dashed text-xs text-muted-foreground hover:border-primary hover:text-primary transition-colors"
                  >
                    + {feat}
                  </button>
                ))}
              </div>

              {/* Custom feature input */}
              <div className="flex gap-2">
                <Input
                  placeholder={
                    ar ? "أضف ميزة مخصصة..." : "Add custom feature..."
                  }
                  value={featureInput}
                  onChange={(e) => setFeatureInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      addFeature(featureInput);
                    }
                  }}
                  className="text-sm"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => addFeature(featureInput)}
                  className="shrink-0"
                >
                  <Plus className="w-4 h-4" />
                </Button>
              </div>
            </div>

            {/* -- Section 5: Notes -- */}
            <div className="space-y-1.5">
              <Label>{ar ? "ملاحظات" : "Notes"}</Label>
              <Textarea
                value={rForm.notes}
                onChange={(e) =>
                  setRForm((p: any) => ({ ...p, notes: e.target.value }))
                }
                placeholder={
                  ar ? "أي ملاحظات إضافية..." : "Any additional notes..."
                }
                rows={2}
                className="resize-none text-sm"
              />
            </div>
          </div>

          <DialogFooter>
            <Button variant="ghost" onClick={() => setRoomModal(false)}>
              {ar ? "إلغاء" : "Cancel"}
            </Button>
            <PermissionGate
              module="housing"
              action={editRoom ? "edit" : "create"}
            >
              <Button
                onClick={saveRoomHandler}
                disabled={isSaving || isDuplicateRoomNumber}
              >
                {isSaving
                  ? ar
                    ? "جاري الحفظ..."
                    : "Saving..."
                  : editRoom
                    ? ar
                      ? "حفظ التعديلات"
                      : "Save Changes"
                    : ar
                      ? "إضافة الغرفة"
                      : "Add Room"}
              </Button>
            </PermissionGate>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={!!deleteRoom}
        onOpenChange={(v) => !v && setDeleteRoom(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {ar ? "تأكيد حذف الغرفة" : "Delete Room?"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {ar
                ? `هل أنت متأكد من حذف الغرفة ${deleteRoom?.roomNumber}؟ لا يمكن التراجع عن هذا الإجراء وسيتم حذف بيانات الغرفة وإلغاء ارتباط الأسرة بها نهائياً.`
                : `Are you sure you want to delete room ${deleteRoom?.roomNumber}? This cannot be undone.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{ar ? "إلغاء" : "Cancel"}</AlertDialogCancel>
            <PermissionGate module="housing" action="delete">
              <AlertDialogAction
                onClick={confirmDeleteRoom}
                disabled={isDeleting}
                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              >
                {isDeleting
                  ? ar
                    ? "جاري الحذف..."
                    : "Deleting..."
                  : ar
                    ? "حذف"
                    : "Delete"}
              </AlertDialogAction>
            </PermissionGate>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
