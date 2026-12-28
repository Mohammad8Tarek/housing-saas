import { useState } from "react";
import { formatDate } from "@/lib/date-utils";
import { useProperty } from "@/context/PropertyContext";
import { useLanguage } from "@/context/LanguageContext";
import { toast } from "sonner";
import { ensureOk } from "@/lib/api-response";
import { useQuery, useQueryClient, useMutation } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DateInput } from "@/components/ui/date-input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { CardSkeleton, ListSkeleton } from "@/components/ui/page-states";
import { Badge } from "@/components/ui/badge";
import { PermissionGate } from "@/components/ui/permission-gate";
import { usePermission } from "@/hooks/use-permission";

import {
  Plus,
  Trash2,
  Calendar,
  MapPin,
  Globe,
  BarChart3,
  Users,
  RefreshCw,
  CheckCircle,
} from "lucide-react";

import { showApiError } from "@/lib/api-error";
export function ActivitiesSection({
  onViewReport,
}: { onViewReport?: () => void } = {}) {
  const { activePropertyId } = useProperty();
  const { language } = useLanguage();
  const ar = language === "ar";
  const queryClient = useQueryClient();
  const [isOpen, setIsOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [registrationsOpen, setRegistrationsOpen] = useState(false);
  const [selectedActivityId, setSelectedActivityId] = useState<number | null>(
    null,
  );
  const [editForm, setEditForm] = useState<any>(null);
  const [form, setForm] = useState({
    titleAr: "",
    titleEn: "",
    descriptionAr: "",
    descriptionEn: "",
    category: "social",
    status: "planned",
    startDate: "",
    expiresAt: "",
    locationAr: "",
    locationEn: "",
    coverImage: "",
    isPublished: true,
  });

  const { data: activityCategories = [] } = useQuery({
    queryKey: ["portal-categories", activePropertyId, "activities"],
    queryFn: async () => {
      const r = await fetch(
        `/api/portal-categories?propertyId=${activePropertyId}&type=activities`,
      );
      if (!r.ok) return [];
      return r.json();
    },
    enabled: !!activePropertyId,
  });

  const { data: activityStatuses = [] } = useQuery({
    queryKey: ["portal-activity-statuses", activePropertyId],
    queryFn: async () => {
      const r = await fetch(
        `/api/portal-categories/statuses?propertyId=${activePropertyId}`,
      );
      if (!r.ok) return [];
      return r.json();
    },
    enabled: !!activePropertyId,
  });

  const categoryLabel = (key: string) => {
    const c = activityCategories.find((x: any) => x.key === key);
    return c ? (ar ? c.nameAr : c.name) : key;
  };

  const statusLabel = (key: string) => {
    const s = activityStatuses.find((x: any) => x.key === key);
    return s ? (ar ? s.nameAr : s.name) : key;
  };
  const [coverPreview, setCoverPreview] = useState("");

  // The API refuses each of these writes without the matching activities.*
  // permission; checking here means the screen does not offer a button whose
  // call is going to be refused.
  const { can } = usePermission();
  const canCreateActivity = can("activities", "create");
  const canEditActivity = can("activities", "edit");
  const canDeleteActivity = can("activities", "delete");

  const handleCoverUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = reader.result as string;
      setCoverPreview(dataUrl);
      setForm((f) => ({ ...f, coverImage: dataUrl }));
    };
    reader.readAsDataURL(file);
  };

  const { data: activities, isLoading } = useQuery({
    queryKey: ["activities", activePropertyId],
    queryFn: async () => {
      const r = await fetch(`/api/activities?propertyId=${activePropertyId}`);
      if (!r.ok) return [];
      const d = await r.json();
      return Array.isArray(d) ? d : [];
    },
    enabled: !!activePropertyId,
  });

  // Fetch registrations for selected activity
  const { data: registrations, isLoading: regLoading } = useQuery({
    queryKey: ["activity-registrations", selectedActivityId],
    queryFn: async () => {
      const r = await fetch(
        `/api/activities/${selectedActivityId}/registrations?propertyId=${activePropertyId}`,
      );
      if (!r.ok) return [];
      return r.json();
    },
    enabled: !!selectedActivityId && registrationsOpen,
  });

  const createMutation = useMutation({
    mutationFn: async (data: Record<string, any>) => {
      if (!canCreateActivity)
        throw new Error(
          ar
            ? "لا تملك صلاحية إضافة فعالية"
            : "You do not have permission to add an activity",
        );
      const r = await fetch("/api/activities", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...data, propertyId: activePropertyId }),
      });
      await ensureOk(
        r,
        ar ? "تعذّر إضافة الفعالية" : "Could not add the activity",
      );
      return r.json();
    },
    onSuccess: () => {
      toast.success(ar ? "تم إضافة الفعالية" : "Activity added");
      queryClient.invalidateQueries({
        queryKey: ["activities", activePropertyId],
      });
      setIsOpen(false);
      setForm({
        titleAr: "",
        titleEn: "",
        descriptionAr: "",
        descriptionEn: "",
        category: "social",
        status: "planned",
        startDate: "",
        expiresAt: "",
        locationAr: "",
        locationEn: "",
        coverImage: "",
        isPublished: true,
      });
      setCoverPreview("");
    },
    onError: (e: any) =>
      showApiError(
        e,
        ar ? "تعذّر إضافة الفعالية" : "Could not add the activity",
      ),
  });

  const updateMutation = useMutation({
    mutationFn: async (data: any) => {
      if (!canEditActivity)
        throw new Error(
          ar
            ? "لا تملك صلاحية تعديل فعالية"
            : "You do not have permission to edit an activity",
        );
      const r = await fetch(
        `/api/activities/${data.id}?propertyId=${activePropertyId}`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(data),
        },
      );
      await ensureOk(
        r,
        ar ? "تعذّر تحديث الفعالية" : "Could not update the activity",
      );
      return r.json();
    },
    onSuccess: () => {
      toast.success(ar ? "تم تحديث الفعالية" : "Activity updated");
      queryClient.invalidateQueries({
        queryKey: ["activities", activePropertyId],
      });
      setEditOpen(false);
      setEditForm(null);
    },
    onError: (e: any) =>
      showApiError(e, ar ? "خطأ في التحديث" : "Update failed"),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id) => {
      if (!canDeleteActivity)
        throw new Error(
          ar
            ? "لا تملك صلاحية حذف فعالية"
            : "You do not have permission to delete an activity",
        );
      const r = await fetch(
        `/api/activities/${id}?propertyId=${activePropertyId}`,
        { method: "DELETE" },
      );
      await ensureOk(
        r,
        ar ? "تعذّر حذف الفعالية" : "Could not delete the activity",
      );
    },
    onSuccess: () => {
      toast.success(ar ? "تم حذف الفعالية" : "Activity deleted");
      queryClient.invalidateQueries({
        queryKey: ["activities", activePropertyId],
      });
    },
    onError: (e: any) =>
      showApiError(
        e,
        ar ? "تعذّر حذف الفعالية" : "Could not delete the activity",
      ),
  });

  const openEdit = (act: any) => {
    setEditForm({
      id: act.id,
      titleAr: act.titleAr || "",
      titleEn: act.titleEn || "",
      descriptionAr: act.descriptionAr || "",
      descriptionEn: act.descriptionEn || "",
      category: act.category || "social",
      status: act.status || "planned",
      startDate: act.startDate || "",
      expiresAt: act.expiresAt || "",
      locationAr: act.locationAr || "",
      locationEn: act.locationEn || "",
      coverImage: act.coverImage || "",
      isPublished: act.isPublished ?? true,
    });
    setCoverPreview(act.coverImage || "");
    setEditOpen(true);
  };

  const handleEditCoverUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = reader.result as string;
      setCoverPreview(dataUrl);
      setEditForm((f: any) => ({ ...f, coverImage: dataUrl }));
    };
    reader.readAsDataURL(file);
  };

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
        <div>
          <h3 className="text-lg font-bold">
            {ar ? "فعاليات السكان" : "Staff Activities"}
          </h3>
          <p className="text-xs text-muted-foreground">
            {ar
              ? "تنظيم الفعاليات والأنشطة الترفيهية"
              : "Organize social and recreational events"}
          </p>
        </div>
        <div className="flex gap-2">
          {onViewReport && (
            <Button size="sm" variant="outline" onClick={onViewReport}>
              <BarChart3 className="w-4 h-4 me-2" />
              {ar ? "تقرير الفعاليات" : "Activities Report"}
            </Button>
          )}
          <PermissionGate module="activities" action="create">
            <Button size="sm" onClick={() => setIsOpen(true)}>
              <Plus className="w-4 h-4 me-2" />{" "}
              {ar ? "إضافة فعالية" : "Add Activity"}
            </Button>
          </PermissionGate>
        </div>
      </div>

      {isLoading ? (
        <CardSkeleton count={6} />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {activities?.map((act) => (
            <Card
              key={act.id}
              className="overflow-hidden group hover:border-primary/50 transition-colors"
            >
              {act.coverImage && (
                <div className="relative h-36 overflow-hidden">
                  <img
                    decoding="async"
                    loading="lazy"
                    src={act.coverImage}
                    alt=""
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-card/60 to-transparent" />
                </div>
              )}
              <CardHeader className="pb-2">
                <div className="flex justify-between items-start">
                  <div className="flex gap-1 mb-2 flex-wrap items-center">
                    <Badge variant="secondary">
                      {categoryLabel(act.category)}
                    </Badge>
                    <Badge variant="outline" className="text-xs">
                      {statusLabel(act.status || "planned")}
                    </Badge>
                    <Badge
                      variant={act.isPublished ? "default" : "outline"}
                      className={`text-xs font-medium transition-colors ${
                        act.isPublished
                          ? "bg-status-approved-text hover:bg-status-approved-text/90 text-background"
                          : "bg-muted text-muted-foreground border-dashed"
                      }`}
                    >
                      {act.isPublished
                        ? ar
                          ? "منشور في البوابة"
                          : "Published"
                        : ar
                          ? "مسودة / غير منشور"
                          : "Draft / Hidden"}
                    </Badge>
                  </div>
                  <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                    <PermissionGate module="activities" action="edit">
                      <Button
                        variant="ghost"
                        size="icon"
                        className={`h-7 w-7 ${
                          act.isPublished
                            ? "text-status-approved-text hover:text-status-approved-text"
                            : "text-muted-foreground hover:text-foreground"
                        }`}
                        title={
                          act.isPublished
                            ? ar
                              ? "إلغاء النشر من بوابة المقيمين"
                              : "Unpublish from Portal"
                            : ar
                              ? "نشر في بوابة المقيمين"
                              : "Publish to Portal"
                        }
                        onClick={() =>
                          updateMutation.mutate({
                            id: act.id,
                            isPublished: !act.isPublished,
                          })
                        }
                      >
                        {act.isPublished ? (
                          <CheckCircle className="w-3.5 h-3.5" />
                        ) : (
                          <Globe className="w-3.5 h-3.5" />
                        )}
                      </Button>
                    </PermissionGate>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 text-primary"
                      title={ar ? "الحجوزات" : "Registrations"}
                      onClick={() => {
                        setSelectedActivityId(act.id);
                        setRegistrationsOpen(true);
                      }}
                    >
                      <Users className="w-3.5 h-3.5" />
                    </Button>
                    <PermissionGate module="activities" action="edit">
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7"
                        title={ar ? "تعديل" : "Edit"}
                        onClick={() => openEdit(act)}
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                      </Button>
                    </PermissionGate>
                    <PermissionGate module="activities" action="delete">
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={ar ? "حذف" : "Delete"}
                        className="h-7 w-7 text-destructive"
                        onClick={() => deleteMutation.mutate(act.id)}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </Button>
                    </PermissionGate>
                  </div>
                </div>
                <CardTitle className="text-base">
                  {ar ? act.titleAr : act.titleEn}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <p className="text-xs text-muted-foreground line-clamp-2">
                  {ar ? act.descriptionAr : act.descriptionEn}
                </p>
                <div className="flex flex-col gap-1.5 pt-2 border-t text-xs">
                  <div className="flex items-center gap-2 text-muted-foreground">
                    <Calendar className="w-3 h-3" /> {formatDate(act.startDate)}
                  </div>
                  <div className="flex items-center gap-2 text-muted-foreground">
                    <MapPin className="w-3 h-3" />{" "}
                    {ar ? act.locationAr : act.locationEn}
                  </div>
                  {/* Registration stats */}
                  {act.maxParticipants && (
                    <div className="flex items-center gap-2 pt-1">
                      <Users className="w-3 h-3 text-primary" />
                      <span className="text-muted-foreground">
                        {ar ? "السعة القصوى:" : "Capacity:"}
                      </span>
                      <span className="font-semibold text-foreground">
                        {act.maxParticipants}
                      </span>
                    </div>
                  )}
                  {act.registrationCount !== undefined && (
                    <div className="flex items-center gap-2">
                      <CheckCircle className="w-3 h-3 text-status-approved-text" />
                      <span className="text-muted-foreground">
                        {ar ? "المسجلون:" : "Registered:"}
                      </span>
                      <span className="font-semibold text-status-approved-text">
                        {act.registrationCount}
                      </span>
                      {act.maxParticipants > 0 && (
                        <span className="text-muted-foreground">
                          (
                          {Math.round(
                            (act.registrationCount / act.maxParticipants) * 100,
                          )}
                          %)
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
          {activities?.length === 0 && (
            <div className="col-span-full py-12 text-center border-2 border-dashed rounded-xl text-muted-foreground">
              {ar ? "لا توجد فعاليات حالية" : "No activities planned yet"}
            </div>
          )}
        </div>
      )}

      {/* Create Activity Dialog */}
      <Dialog open={isOpen} onOpenChange={setIsOpen}>
        <DialogContent
          className="max-w-2xl"
          srTitle={ar ? "إضافة فعالية جديدة" : "Add New Activity"}
        >
          <DialogHeader>
            <DialogTitle>
              {ar ? "إضافة فعالية جديدة" : "Add New Activity"}
            </DialogTitle>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-4 py-4">
            <div className="space-y-2">
              <Label>{ar ? "العنوان (عربي)" : "Title (Arabic)"}</Label>
              <Input
                value={form.titleAr}
                onChange={(e) =>
                  setForm((f) => ({ ...f, titleAr: e.target.value }))
                }
              />
            </div>
            <div className="space-y-2">
              <Label>{ar ? "العنوان (إنجليزي)" : "Title (English)"}</Label>
              <Input
                value={form.titleEn}
                onChange={(e) =>
                  setForm((f) => ({ ...f, titleEn: e.target.value }))
                }
              />
            </div>
            <div className="space-y-2">
              <Label>{ar ? "تاريخ البدء" : "Start Date"}</Label>
              <DateInput
                value={form.startDate}
                onChange={(iso) => setForm((f) => ({ ...f, startDate: iso }))}
              />
            </div>
            <div className="space-y-2">
              <Label>
                {ar
                  ? "تاريخ الاختفاء من البوابة (اختياري)"
                  : "Expires At (Optional)"}
              </Label>
              <DateInput
                value={form.expiresAt}
                onChange={(iso) => setForm((f) => ({ ...f, expiresAt: iso }))}
              />
            </div>
            <div className="space-y-2">
              <Label>{ar ? "التصنيف" : "Category"}</Label>
              <Select
                value={form.category}
                onValueChange={(v) => setForm((f) => ({ ...f, category: v }))}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {activityCategories.map((c: any) => (
                    <SelectItem key={c.key || c.id} value={c.key}>
                      {ar ? c.nameAr : c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>{ar ? "الحالة" : "Status"}</Label>
              <Select
                value={form.status}
                onValueChange={(v) => setForm((f) => ({ ...f, status: v }))}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {activityStatuses.map((s: any) => (
                    <SelectItem key={s.key} value={s.key}>
                      {ar ? s.nameAr : s.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>{ar ? "المكان (عربي)" : "Location (Arabic)"}</Label>
              <Input
                value={form.locationAr}
                onChange={(e) =>
                  setForm((f) => ({ ...f, locationAr: e.target.value }))
                }
              />
            </div>
            <div className="space-y-2">
              <Label>{ar ? "المكان (إنجليزي)" : "Location (English)"}</Label>
              <Input
                value={form.locationEn}
                onChange={(e) =>
                  setForm((f) => ({ ...f, locationEn: e.target.value }))
                }
              />
            </div>
            <div className="col-span-2 space-y-2">
              <Label>{ar ? "الوصف (عربي)" : "Description (Arabic)"}</Label>
              <Input
                value={form.descriptionAr}
                onChange={(e) =>
                  setForm((f) => ({ ...f, descriptionAr: e.target.value }))
                }
              />
            </div>
            <div className="col-span-2 space-y-2">
              <Label>{ar ? "الوصف (إنجليزي)" : "Description (English)"}</Label>
              <Input
                value={form.descriptionEn}
                onChange={(e) =>
                  setForm((f) => ({ ...f, descriptionEn: e.target.value }))
                }
              />
            </div>
            <div className="col-span-2 space-y-2">
              <Label>{ar ? "صورة الغلاف" : "Cover Image"}</Label>
              <div className="flex items-center gap-4">
                {coverPreview && (
                  <div className="w-20 h-20 rounded-xl overflow-hidden border border-border flex-shrink-0">
                    <img
                      decoding="async"
                      loading="lazy"
                      src={coverPreview}
                      alt="Preview"
                      className="w-full h-full object-cover"
                    />
                  </div>
                )}
                <div className="flex-1">
                  <Input
                    type="file"
                    accept="image/*"
                    onChange={handleCoverUpload}
                    className="cursor-pointer"
                  />
                  {coverPreview && (
                    <button
                      type="button"
                      onClick={() => {
                        setCoverPreview("");
                        setForm((f) => ({ ...f, coverImage: "" }));
                      }}
                      className="text-xs text-destructive mt-1 hover:underline"
                    >
                      {ar ? "إزالة الصورة" : "Remove image"}
                    </button>
                  )}
                </div>
              </div>
            </div>
            <div className="col-span-2 flex items-center gap-2.5 p-3 rounded-lg bg-muted/40 border">
              <input
                type="checkbox"
                id="form-isPublished"
                checked={form.isPublished ?? true}
                onChange={(e) =>
                  setForm((f) => ({ ...f, isPublished: e.target.checked }))
                }
                className="h-4 w-4 rounded border-border text-primary focus:ring-primary cursor-pointer"
              />
              <Label
                htmlFor="form-isPublished"
                className="cursor-pointer text-xs font-semibold text-foreground"
              >
                {ar
                  ? "نشر الفعالية فوراً في بوابة المقيمين (لتظهر للمقيمين)"
                  : "Publish immediately to Resident Portal (visible to residents)"}
              </Label>
            </div>
          </div>
          <Button
            className="w-full"
            onClick={() => createMutation.mutate(form)}
            disabled={
              !form.titleAr ||
              !form.titleEn ||
              !form.startDate ||
              createMutation.isPending
            }
          >
            {ar ? "إنشاء الفعالية" : "Create Activity"}
          </Button>
        </DialogContent>
      </Dialog>

      {/* Edit Activity Dialog */}
      <Dialog
        open={editOpen}
        onOpenChange={(o) => {
          setEditOpen(o);
          if (!o) setEditForm(null);
        }}
      >
        <DialogContent
          className="max-w-2xl max-h-[85vh] overflow-y-auto"
          srTitle={ar ? "تعديل الفعالية" : "Edit Activity"}
        >
          <DialogHeader>
            <DialogTitle>{ar ? "تعديل الفعالية" : "Edit Activity"}</DialogTitle>
          </DialogHeader>
          {editForm && (
            <div className="grid grid-cols-2 gap-4 py-4">
              <div className="space-y-2">
                <Label>{ar ? "العنوان (عربي)" : "Title (Arabic)"}</Label>
                <Input
                  value={editForm.titleAr}
                  onChange={(e) =>
                    setEditForm((f: any) => ({ ...f, titleAr: e.target.value }))
                  }
                />
              </div>
              <div className="space-y-2">
                <Label>{ar ? "العنوان (إنجليزي)" : "Title (English)"}</Label>
                <Input
                  value={editForm.titleEn}
                  onChange={(e) =>
                    setEditForm((f: any) => ({ ...f, titleEn: e.target.value }))
                  }
                />
              </div>
              <div className="space-y-2">
                <Label>{ar ? "تاريخ البدء" : "Start Date"}</Label>
                <DateInput
                  value={editForm.startDate}
                  onChange={(iso) =>
                    setEditForm((f: any) => ({
                      ...f,
                      startDate: iso,
                    }))
                  }
                />
              </div>
              <div className="space-y-2">
                <Label>{ar ? "تاريخ الانتهاء" : "Expires At"}</Label>
                <DateInput
                  value={editForm.expiresAt}
                  onChange={(iso) =>
                    setEditForm((f: any) => ({
                      ...f,
                      expiresAt: iso,
                    }))
                  }
                />
              </div>
              <div className="space-y-2">
                <Label>{ar ? "التصنيف" : "Category"}</Label>
                <Select
                  value={editForm.category}
                  onValueChange={(v) =>
                    setEditForm((f: any) => ({ ...f, category: v }))
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {activityCategories.map((c: any) => (
                      <SelectItem key={c.key || c.id} value={c.key}>
                        {ar ? c.nameAr : c.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>{ar ? "الحالة" : "Status"}</Label>
                <Select
                  value={editForm.status}
                  onValueChange={(v) =>
                    setEditForm((f: any) => ({ ...f, status: v }))
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {activityStatuses.map((s: any) => (
                      <SelectItem key={s.key} value={s.key}>
                        {ar ? s.nameAr : s.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>{ar ? "المكان (عربي)" : "Location (Arabic)"}</Label>
                <Input
                  value={editForm.locationAr}
                  onChange={(e) =>
                    setEditForm((f: any) => ({
                      ...f,
                      locationAr: e.target.value,
                    }))
                  }
                />
              </div>
              <div className="space-y-2">
                <Label>{ar ? "المكان (إنجليزي)" : "Location (English)"}</Label>
                <Input
                  value={editForm.locationEn}
                  onChange={(e) =>
                    setEditForm((f: any) => ({
                      ...f,
                      locationEn: e.target.value,
                    }))
                  }
                />
              </div>
              <div className="col-span-2 space-y-2">
                <Label>{ar ? "الوصف (عربي)" : "Description (Arabic)"}</Label>
                <Input
                  value={editForm.descriptionAr}
                  onChange={(e) =>
                    setEditForm((f: any) => ({
                      ...f,
                      descriptionAr: e.target.value,
                    }))
                  }
                />
              </div>
              <div className="col-span-2 space-y-2">
                <Label>
                  {ar ? "الوصف (إنجليزي)" : "Description (English)"}
                </Label>
                <Input
                  value={editForm.descriptionEn}
                  onChange={(e) =>
                    setEditForm((f: any) => ({
                      ...f,
                      descriptionEn: e.target.value,
                    }))
                  }
                />
              </div>
              <div className="col-span-2 space-y-2">
                <Label>{ar ? "صورة الغلاف" : "Cover Image"}</Label>
                <div className="flex items-center gap-4">
                  {coverPreview && (
                    <div className="w-20 h-20 rounded-xl overflow-hidden border border-border flex-shrink-0">
                      <img
                        decoding="async"
                        loading="lazy"
                        src={coverPreview}
                        alt="Preview"
                        className="w-full h-full object-cover"
                      />
                    </div>
                  )}
                  <div className="flex-1">
                    <Input
                      type="file"
                      accept="image/*"
                      onChange={handleEditCoverUpload}
                      className="cursor-pointer"
                    />
                  </div>
                </div>
              </div>
              <div className="col-span-2 flex items-center gap-2.5 p-3 rounded-lg bg-muted/40 border">
                <input
                  type="checkbox"
                  id="edit-isPublished"
                  checked={editForm.isPublished ?? true}
                  onChange={(e) =>
                    setEditForm((f: any) => ({
                      ...f,
                      isPublished: e.target.checked,
                    }))
                  }
                  className="h-4 w-4 rounded border-border text-primary focus:ring-primary cursor-pointer"
                />
                <Label
                  htmlFor="edit-isPublished"
                  className="cursor-pointer text-xs font-semibold text-foreground"
                >
                  {ar
                    ? "نشر الفعالية في بوابة المقيمين (لتكون مرئية للمقيمين)"
                    : "Published in Resident Portal (visible to residents)"}
                </Label>
              </div>
              <div className="col-span-2">
                <Button
                  className="w-full"
                  onClick={() => updateMutation.mutate(editForm)}
                  disabled={
                    !editForm.titleAr ||
                    !editForm.titleEn ||
                    updateMutation.isPending
                  }
                >
                  {ar ? "حفظ التغييرات" : "Save Changes"}
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Registrations Dialog */}
      <Dialog open={registrationsOpen} onOpenChange={setRegistrationsOpen}>
        <DialogContent
          className="max-w-2xl max-h-[85vh] overflow-y-auto"
          srTitle={ar ? "الحجوزات" : "Registrations"}
        >
          <DialogHeader>
            <DialogTitle>
              {ar ? "حجوزات الفعالية" : "Activity Registrations"}
            </DialogTitle>
          </DialogHeader>
          {regLoading ? (
            <ListSkeleton rows={3} />
          ) : (
            <div>
              {registrations && registrations.length > 0 ? (
                <>
                  <div className="flex gap-3 mb-4">
                    <Badge variant="secondary">
                      {registrations.length} {ar ? "محجوز" : "registered"}
                    </Badge>
                    <Badge variant="secondary">
                      {registrations.filter((r: any) => r.attended).length}{" "}
                      {ar ? "حاضر" : "attended"}
                    </Badge>
                  </div>
                  <div className="border rounded-lg overflow-hidden">
                    <Table>
                      <TableHeader>
                        <TableRow className="bg-muted/30">
                          <TableHead>{ar ? "الاسم" : "Name"}</TableHead>
                          <TableHead>
                            {ar ? "الرقم الوظيفي" : "Profile Code"}
                          </TableHead>
                          <TableHead>
                            {ar ? "رقم البطاقة" : "National ID"}
                          </TableHead>
                          <TableHead>{ar ? "الحالة" : "Status"}</TableHead>
                          <TableHead>{ar ? "الحضور" : "Attendance"}</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {registrations.map((reg: any) => (
                          <TableRow key={reg.id}>
                            <TableCell className="font-medium text-sm">
                              {reg.profileName}
                            </TableCell>
                            <TableCell className="text-xs font-mono text-muted-foreground">
                              {reg.profileCode || "—"}
                            </TableCell>
                            <TableCell className="text-xs font-mono text-muted-foreground">
                              {reg.nationalId || "—"}
                            </TableCell>
                            <TableCell>
                              <Badge
                                variant={
                                  reg.status === "joined"
                                    ? "default"
                                    : "outline"
                                }
                                className="text-xs"
                              >
                                {reg.status === "joined"
                                  ? ar
                                    ? "منضم"
                                    : "Joined"
                                  : reg.status === "interested"
                                    ? ar
                                      ? "مهتم"
                                      : "Interested"
                                    : reg.status}
                              </Badge>
                            </TableCell>
                            <TableCell>
                              {reg.attended ? (
                                <Badge className="bg-status-approved-text/10 text-status-approved-text text-xs">
                                  <CheckCircle className="w-3 h-3 me-1" />
                                  {ar ? "حاضر" : "Present"}
                                </Badge>
                              ) : (
                                <span className="text-xs text-muted-foreground">
                                  —
                                </span>
                              )}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                </>
              ) : (
                <p className="text-sm text-muted-foreground text-center py-6">
                  {ar ? "لا توجد حجوزات بعد" : "No registrations yet"}
                </p>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
