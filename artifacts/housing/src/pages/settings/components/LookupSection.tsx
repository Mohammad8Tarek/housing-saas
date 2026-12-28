import { useState } from "react";
import { AnimatedConfirmModal } from "@/components/shared/AnimatedConfirmModal";
import { Button } from "@/components/ui/button";
import { PermissionGate } from "@/components/ui/permission-gate";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Plus,
  Trash2,
  Pencil,
  Check,
  X,
  ToggleLeft,
  ToggleRight,
  BedDouble,
  Layers,
  Search,
  FileSpreadsheet,
  Download,
  FileDown,
} from "lucide-react";
import { loadXlsx } from "@/lib/lazy-xlsx";
import { getExportFileName } from "@/lib/date-utils";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";
import { useLanguage } from "@/context/LanguageContext";
import { DataPagination } from "@/components/DataPagination";
import { downloadLookupTemplate } from "@/lib/job-title-importer-engine";
import { JobTitlesImportDialog } from "./JobTitlesImportDialog";
import {
  useLookupValues,
  useCreateLookupValue,
  useDeleteLookupValue,
  type LookupValue,
} from "@/hooks/use-lookup-values";
import type { JobLevelPolicy } from "../hooks/useSettingsForm";
import { DEFAULT_JOB_LEVEL_POLICIES } from "../hooks/useSettingsForm";
import { SettingsLoadError } from "./SettingsLoadError";

import { showApiError } from "@/lib/api-error";
interface LookupSectionProps {
  propertyId: number;
  category: string;
  label: string;
  description: string;
  parentCategory?: string;
  parentLabel?: string;
  showCapacity?: boolean;
  extraLabel?: string;
  enablePagination?: boolean;
  customLevelRules?: any[];
  jobLevelPolicies?: JobLevelPolicy[];
}

export function LookupSection({
  propertyId,
  category,
  label,
  description,
  parentCategory,
  parentLabel,
  showCapacity,
  extraLabel,
  enablePagination,
  customLevelRules,
  jobLevelPolicies,
}: LookupSectionProps) {
  const { language } = useLanguage();
  const ar = language === "ar";

  const currentLevelPolicies: JobLevelPolicy[] =
    jobLevelPolicies && jobLevelPolicies.length > 0
      ? jobLevelPolicies
      : DEFAULT_JOB_LEVEL_POLICIES;

  const suggestedLevels = [
    ...currentLevelPolicies.map((lvl) => {
      const caps = (lvl.allowedCapacities || [1])
        .sort((a, b) => a - b)
        .join("، ");
      const name = ar ? lvl.nameAr || lvl.name : lvl.name || lvl.nameAr;
      const isL0 = lvl.levelKey === "0" || lvl.id === "level_0";
      return {
        value: isL0 ? "Level 0" : `Level ${lvl.levelKey}`,
        label: `${isL0 ? "Level 0" : `Level ${lvl.levelKey}`} - ${name} (${caps} ${ar ? "سرير" : "beds"})`,
      };
    }),
    ...(customLevelRules || []).map((r: any) => ({
      value: r.name,
      label: `${r.name} - ${r.nameAr || ""} (${r.capacity} ${ar ? "أفراد" : "beds"})`,
    })),
  ];

  const [newValue, setNewValue] = useState("");
  const [newValueAr, setNewValueAr] = useState("");
  const [newCapacity, setNewCapacity] = useState<number>(2);
  const [newExtraValue, setNewExtraValue] = useState("");
  const [selectedParent, setSelectedParent] = useState<string>("__all__");
  const [searchQuery, setSearchQuery] = useState("");
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editValue, setEditValue] = useState("");
  const [editValueAr, setEditValueAr] = useState("");
  const [editParentValue, setEditParentValue] = useState<string>("");
  const [editExtraValue, setEditExtraValue] = useState("");
  const [editCapacity, setEditCapacity] = useState<number>(2);
  const [deleteDialog, setDeleteDialog] = useState<{
    open: boolean;
    id: number;
    val: string;
  }>({ open: false, id: 0, val: "" });
  const [importDialogOpen, setImportDialogOpen] = useState(false);
  const queryClient = useQueryClient();

  // Arabic vs English translations for core entities
  const getEntityLabel = () => {
    if (!ar) return label;
    if (category === "job_title") return "المسمى الوظيفي";
    if (category === "department") return "القسم";
    if (category === "room_type") return "نوع الغرفة";
    if (category === "room_classification") return "تصنيف الغرفة";
    if (category === "bed_type") return "نوع السرير";
    if (category === "room_view") return "إطلالة الغرفة";
    if (category === "nationality") return "الجنسية";
    return label;
  };

  const getParentEntityLabel = () => {
    if (!ar) return parentLabel || "Department";
    if (parentCategory === "department") return "القسم";
    return parentLabel || "القسم";
  };

  const getExtraEntityLabel = () => {
    if (!ar) return extraLabel || "Level";
    if (extraLabel?.toLowerCase().includes("level")) return "الدرجة";
    return extraLabel || "الدرجة";
  };

  const currentLabel = getEntityLabel();
  const currentParentLabel = getParentEntityLabel();
  const currentExtraLabel = getExtraEntityLabel();

  const {
    data: values = [],
    isLoading,
    isError,
    refetch,
  } = useLookupValues(propertyId, category, true);
  const { data: parentValues = [] } = useLookupValues(
    parentCategory ? propertyId : undefined,
    parentCategory,
    true,
  );
  const createMutation = useCreateLookupValue(propertyId);
  const deleteMutation = useDeleteLookupValue(propertyId, category);

  const shouldPaginate =
    enablePagination ?? (category === "department" || category === "job_title");

  const filteredValues = values.filter((v) => {
    if (
      selectedParent &&
      selectedParent !== "__all__" &&
      v.parentValue !== selectedParent
    ) {
      return false;
    }
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      const matchVal = (v.value || "").toLowerCase().includes(q);
      const matchValAr = (v.valueAr || "").toLowerCase().includes(q);
      const matchParent = (v.parentValue || "").toLowerCase().includes(q);
      const matchExtra = (v.extraValue || "").toLowerCase().includes(q);
      return matchVal || matchValAr || matchParent || matchExtra;
    }
    return true;
  });

  const totalPages = Math.max(1, Math.ceil(filteredValues.length / pageSize));
  const effectiveCurrentPage = Math.min(currentPage, totalPages);

  const displayValues = shouldPaginate
    ? filteredValues.slice(
        (effectiveCurrentPage - 1) * pageSize,
        effectiveCurrentPage * pageSize,
      )
    : filteredValues;

  const handleSearchChange = (val: string) => {
    setSearchQuery(val);
    setCurrentPage(1);
  };

  const handleParentChange = (val: string) => {
    setSelectedParent(val);
    setCurrentPage(1);
  };

  const handleAdd = async () => {
    const trimmed = newValue.trim();
    const trimmedAr = newValueAr.trim();
    if (!trimmed && !trimmedAr) return;
    try {
      await createMutation.mutateAsync({
        category,
        value: trimmed || trimmedAr,
        valueAr: trimmedAr || undefined,
        extraValue: extraLabel ? newExtraValue.trim() || undefined : undefined,
        parentValue: showCapacity
          ? String(newCapacity)
          : parentCategory
            ? selectedParent !== "__all__"
              ? selectedParent
              : undefined
            : undefined,
      } as any);
      // Refetch this list outright. Invalidating the key marks it stale, but the
      // room-types table stayed on its old rows after a save until a reload, and
      // the list on screen is the thing the person is looking at.
      await refetch();
      setNewValue("");
      setNewValueAr("");
      if (showCapacity) setNewCapacity(2);
      if (extraLabel) setNewExtraValue("");
      toast.success(
        ar ? `تمت إضافة ${currentLabel} بنجاح` : `${label} added successfully`,
      );
    } catch (err: any) {
      showApiError(err, ar ? "فشلت الإضافة" : "Error adding item");
    }
  };

  const handleDeleteClick = (id: number, val: string) => {
    setDeleteDialog({ open: true, id, val });
  };

  const performDelete = async () => {
    await deleteMutation.mutateAsync(deleteDialog.id);
    toast.success(ar ? `تم حذف ${currentLabel}` : `${label} deleted`);
  };

  const startEdit = (v: LookupValue) => {
    setEditingId(v.id);
    setEditValue(v.value || "");
    setEditValueAr(v.valueAr || "");
    setEditParentValue(v.parentValue || "");
    setEditExtraValue(v.extraValue || "");
    setEditCapacity(showCapacity && v.parentValue ? Number(v.parentValue) : 2);
  };

  const cancelEdit = () => {
    setEditingId(null);
    setEditValue("");
    setEditValueAr("");
    setEditParentValue("");
    setEditExtraValue("");
  };

  const saveEdit = async (v: LookupValue) => {
    const trimmed = editValue.trim();
    const trimmedAr = editValueAr.trim();
    if (!trimmed && !trimmedAr) return;
    try {
      const payload: any = {
        value: trimmed || trimmedAr,
        valueAr: trimmedAr || "",
        parentValue: showCapacity
          ? String(editCapacity)
          : parentCategory
            ? editParentValue || null
            : (v.parentValue ?? null),
      };
      if (extraLabel) {
        payload.extraValue = editExtraValue.trim() || null;
      }
      const resp = await fetch(`/api/lookup-values/${v.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(payload),
      });
      if (!resp.ok) {
        const errJson = await resp.json().catch(() => ({}));
        throw new Error(
          errJson.error || (ar ? "فشل التحديث" : "Failed to update"),
        );
      }
      await queryClient.invalidateQueries({
        queryKey: ["lookup-values", propertyId],
      });
      await queryClient.invalidateQueries({
        queryKey: ["/api/lookup-values"],
      });
      setEditingId(null);
      toast.success(
        ar ? `تم تحديث ${currentLabel} بنجاح` : `${label} updated successfully`,
      );
    } catch (err: any) {
      showApiError(err, ar ? "فشل التحديث" : "Update failed");
    }
  };

  const toggleDisable = async (v: LookupValue) => {
    const currentDisabled = (v as any).disabled ?? false;
    try {
      const resp = await fetch(`/api/lookup-values/${v.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ disabled: !currentDisabled }),
      });
      if (!resp.ok) throw new Error("Failed");
      await queryClient.invalidateQueries({
        queryKey: ["lookup-values", propertyId],
      });
      toast.success(
        currentDisabled
          ? ar
            ? `تم تفعيل ${currentLabel}`
            : `${label} enabled`
          : ar
            ? `تم تعطيل ${currentLabel}`
            : `${label} disabled`,
      );
    } catch {
      toast.error(ar ? "فشل التحديث" : "Update failed");
    }
  };

  const exportLookupsExcel = async () => {
    if (!values || values.length === 0) {
      toast.error(
        ar ? "لا توجد بيانات لتصديرها" : "No lookup data available to export",
      );
      return;
    }

    try {
      const XLSX = await loadXlsx();
      const wb = XLSX.utils.book_new();

      if (category === "job_title") {
        const rows = values.map((v: any) => {
          return ar
            ? {
                القسم: v.parentValue || "",
                "المسمى الوظيفي (EN)": v.value || "",
                "المسمى الوظيفي (AR)": v.valueAr || "",
                "الدرجة / المستوى": v.extraValue || "",
                الحالة: v.disabled ? "معطل" : "نشط",
                "ترتيب العرض": v.sortOrder || 0,
              }
            : {
                Department: v.parentValue || "",
                "Job Title (EN)": v.value || "",
                "Job Title (AR)": v.valueAr || "",
                Level: v.extraValue || "",
                Status: v.disabled ? "Inactive" : "Active",
                "Sort Order": v.sortOrder || 0,
              };
        });

        const ws = XLSX.utils.json_to_sheet(rows);
        ws["!cols"] = [
          { wch: 25 },
          { wch: 30 },
          { wch: 30 },
          { wch: 15 },
          { wch: 12 },
          { wch: 10 },
        ];
        XLSX.utils.book_append_sheet(
          wb,
          ws,
          ar ? "المسميات الوظيفية" : "Job Titles",
        );
        const filename = getExportFileName(
          ar ? "المسميات_الوظيفية_والأقسام" : "Job_Titles_and_Departments",
          "xlsx",
        );
        XLSX.writeFile(wb, filename);
      } else if (category === "department") {
        const rows = values.map((v: any) => {
          return ar
            ? {
                "اسم القسم (EN)": v.value || "",
                "اسم القسم (AR)": v.valueAr || "",
                الحالة: v.disabled ? "معطل" : "نشط",
                "ترتيب العرض": v.sortOrder || 0,
              }
            : {
                "Department (EN)": v.value || "",
                "Department (AR)": v.valueAr || "",
                Status: v.disabled ? "Inactive" : "Active",
                "Sort Order": v.sortOrder || 0,
              };
        });

        const ws = XLSX.utils.json_to_sheet(rows);
        ws["!cols"] = [{ wch: 30 }, { wch: 30 }, { wch: 15 }, { wch: 12 }];
        XLSX.utils.book_append_sheet(wb, ws, ar ? "الأقسام" : "Departments");
        const filename = getExportFileName(
          ar ? "أقسام_العمل" : "Departments",
          "xlsx",
        );
        XLSX.writeFile(wb, filename);
      } else if (category === "room_type") {
        const rows = values.map((v: any) => {
          return ar
            ? {
                "نوع الغرفة (EN)": v.value || "",
                "نوع الغرفة (AR)": v.valueAr || "",
                "أقصى سعة أسرة": v.parentValue || v.extraValue || "",
                الحالة: v.disabled ? "معطل" : "نشط",
                "ترتيب العرض": v.sortOrder || 0,
              }
            : {
                "Room Type (EN)": v.value || "",
                "Room Type (AR)": v.valueAr || "",
                Capacity: v.parentValue || v.extraValue || "",
                Status: v.disabled ? "Inactive" : "Active",
                "Sort Order": v.sortOrder || 0,
              };
        });

        const ws = XLSX.utils.json_to_sheet(rows);
        ws["!cols"] = [
          { wch: 25 },
          { wch: 25 },
          { wch: 18 },
          { wch: 15 },
          { wch: 12 },
        ];
        XLSX.utils.book_append_sheet(wb, ws, ar ? "أنواع الغرف" : "Room Types");
        const filename = getExportFileName(
          ar ? "أنواع_الغرف_والسعة" : "Room_Types_and_Capacity",
          "xlsx",
        );
        XLSX.writeFile(wb, filename);
      } else if (category === "room_classification") {
        const rows = values.map((v: any) => {
          return ar
            ? {
                "تصنيف الغرفة (EN)": v.value || "",
                "تصنيف الغرفة (AR)": v.valueAr || "",
                "المستوى المستهدف": v.extraValue || "",
                الحالة: v.disabled ? "معطل" : "نشط",
                "ترتيب العرض": v.sortOrder || 0,
              }
            : {
                "Classification (EN)": v.value || "",
                "Classification (AR)": v.valueAr || "",
                "Target Tier": v.extraValue || "",
                Status: v.disabled ? "Inactive" : "Active",
                "Sort Order": v.sortOrder || 0,
              };
        });

        const ws = XLSX.utils.json_to_sheet(rows);
        ws["!cols"] = [
          { wch: 25 },
          { wch: 25 },
          { wch: 20 },
          { wch: 15 },
          { wch: 12 },
        ];
        XLSX.utils.book_append_sheet(
          wb,
          ws,
          ar ? "تصنيفات الغرف" : "Room Classifications",
        );
        const filename = getExportFileName(
          ar ? "تصنيفات_الغرف" : "Room_Classifications",
          "xlsx",
        );
        XLSX.writeFile(wb, filename);
      } else {
        const rows = values.map((v: any) => {
          const rowObj: Record<string, any> = {};
          if (ar) {
            rowObj[`${currentLabel} (EN)`] = v.value || "";
            rowObj[`${currentLabel} (AR)`] = v.valueAr || "";
            if (parentCategory)
              rowObj[currentParentLabel] = v.parentValue || "";
            if (showCapacity || extraLabel)
              rowObj[currentExtraLabel || "البيان الإضافي"] =
                v.extraValue || "";
            rowObj["الحالة"] = v.disabled ? "معطل" : "نشط";
            rowObj["ترتيب العرض"] = v.sortOrder || 0;
          } else {
            rowObj[`${label} (EN)`] = v.value || "";
            rowObj[`${label} (AR)`] = v.valueAr || "";
            if (parentCategory)
              rowObj[parentLabel || "Parent"] = v.parentValue || "";
            if (showCapacity || extraLabel)
              rowObj[extraLabel || "Extra"] = v.extraValue || "";
            rowObj["Status"] = v.disabled ? "Inactive" : "Active";
            rowObj["Sort Order"] = v.sortOrder || 0;
          }
          return rowObj;
        });

        const ws = XLSX.utils.json_to_sheet(rows);
        XLSX.utils.book_append_sheet(wb, ws, currentLabel.slice(0, 31));
        const filename = getExportFileName(`Lookup_${category}`, "xlsx");
        XLSX.writeFile(wb, filename);
      }

      toast.success(
        ar ? "تم تصدير البيانات بنجاح!" : "Lookup data exported successfully!",
      );
    } catch (err: any) {
      toast.error(
        ar ? `فشل التصدير: ${err.message}` : `Export failed: ${err.message}`,
      );
    }
  };

  const exportAllLookupsExcel = async () => {
    try {
      toast.loading(
        ar
          ? "جاري تحضير ملف التصدير الشامل لكافة القوائم..."
          : "Preparing complete lookups export...",
        { id: "export-all" },
      );
      const resp = await fetch("/api/lookup-values", {
        credentials: "include",
      });
      if (!resp.ok)
        throw new Error(
          ar ? "فشل جلب البيانات من الخادم" : "Failed to fetch lookup values",
        );
      const allLookups: any[] = await resp.json();

      if (!allLookups || allLookups.length === 0) {
        toast.dismiss("export-all");
        toast.error(
          ar
            ? "لا توجد بيانات مسجلة في النظام"
            : "No lookups found in the system",
        );
        return;
      }

      const XLSX = await loadXlsx();
      const wb = XLSX.utils.book_new();

      // 1. Departments Sheet
      const depts = allLookups.filter((l) => l.category === "department");
      if (depts.length > 0) {
        const rows = depts.map((d) =>
          ar
            ? {
                "اسم القسم (EN)": d.value || "",
                "اسم القسم (AR)": d.valueAr || "",
                الحالة: d.disabled ? "معطل" : "نشط",
                الترتيب: d.sortOrder || 0,
              }
            : {
                "Department (EN)": d.value || "",
                "Department (AR)": d.valueAr || "",
                Status: d.disabled ? "Inactive" : "Active",
                "Sort Order": d.sortOrder || 0,
              },
        );
        const ws = XLSX.utils.json_to_sheet(rows);
        ws["!cols"] = [{ wch: 30 }, { wch: 30 }, { wch: 15 }, { wch: 12 }];
        XLSX.utils.book_append_sheet(wb, ws, ar ? "الأقسام" : "Departments");
      }

      // 2. Job Titles Sheet
      const jobs = allLookups.filter((l) => l.category === "job_title");
      if (jobs.length > 0) {
        const rows = jobs.map((j) =>
          ar
            ? {
                القسم: j.parentValue || "",
                "المسمى الوظيفي (EN)": j.value || "",
                "المسمى الوظيفي (AR)": j.valueAr || "",
                "الدرجة / المستوى": j.extraValue || "",
                الحالة: j.disabled ? "معطل" : "نشط",
                الترتيب: j.sortOrder || 0,
              }
            : {
                Department: j.parentValue || "",
                "Job Title (EN)": j.value || "",
                "Job Title (AR)": j.valueAr || "",
                Level: j.extraValue || "",
                Status: j.disabled ? "Inactive" : "Active",
                "Sort Order": j.sortOrder || 0,
              },
        );
        const ws = XLSX.utils.json_to_sheet(rows);
        ws["!cols"] = [
          { wch: 25 },
          { wch: 30 },
          { wch: 30 },
          { wch: 15 },
          { wch: 12 },
          { wch: 10 },
        ];
        XLSX.utils.book_append_sheet(
          wb,
          ws,
          ar ? "المسميات الوظيفية" : "Job Titles",
        );
      }

      // 3. Room Classifications Sheet
      const classes = allLookups.filter(
        (l) => l.category === "room_classification",
      );
      if (classes.length > 0) {
        const rows = classes.map((c) =>
          ar
            ? {
                "تصنيف الغرفة (EN)": c.value || "",
                "تصنيف الغرفة (AR)": c.valueAr || "",
                "المستوى المستهدف": c.extraValue || "",
                الحالة: c.disabled ? "معطل" : "نشط",
                الترتيب: c.sortOrder || 0,
              }
            : {
                "Classification (EN)": c.value || "",
                "Classification (AR)": c.valueAr || "",
                "Target Tier": c.extraValue || "",
                Status: c.disabled ? "Inactive" : "Active",
                "Sort Order": c.sortOrder || 0,
              },
        );
        const ws = XLSX.utils.json_to_sheet(rows);
        ws["!cols"] = [
          { wch: 25 },
          { wch: 25 },
          { wch: 20 },
          { wch: 15 },
          { wch: 12 },
        ];
        XLSX.utils.book_append_sheet(
          wb,
          ws,
          ar ? "تصنيفات الغرف" : "Room Classifications",
        );
      }

      // 4. Room Types Sheet
      const rTypes = allLookups.filter((l) => l.category === "room_type");
      if (rTypes.length > 0) {
        const rows = rTypes.map((t) =>
          ar
            ? {
                "نوع الغرفة (EN)": t.value || "",
                "نوع الغرفة (AR)": t.valueAr || "",
                "السعة (أقصى أسرة)": t.parentValue || t.extraValue || "",
                الحالة: t.disabled ? "معطل" : "نشط",
                الترتيب: t.sortOrder || 0,
              }
            : {
                "Room Type (EN)": t.value || "",
                "Room Type (AR)": t.valueAr || "",
                Capacity: t.parentValue || t.extraValue || "",
                Status: t.disabled ? "Inactive" : "Active",
                "Sort Order": t.sortOrder || 0,
              },
        );
        const ws = XLSX.utils.json_to_sheet(rows);
        ws["!cols"] = [
          { wch: 25 },
          { wch: 25 },
          { wch: 18 },
          { wch: 15 },
          { wch: 12 },
        ];
        XLSX.utils.book_append_sheet(wb, ws, ar ? "أنواع الغرف" : "Room Types");
      }

      // 5. Bed Types Sheet
      const beds = allLookups.filter((l) => l.category === "bed_type");
      if (beds.length > 0) {
        const rows = beds.map((b) =>
          ar
            ? {
                "نوع السرير (EN)": b.value || "",
                "نوع السرير (AR)": b.valueAr || "",
                الحالة: b.disabled ? "معطل" : "نشط",
                الترتيب: b.sortOrder || 0,
              }
            : {
                "Bed Type (EN)": b.value || "",
                "Bed Type (AR)": b.valueAr || "",
                Status: b.disabled ? "Inactive" : "Active",
                "Sort Order": b.sortOrder || 0,
              },
        );
        const ws = XLSX.utils.json_to_sheet(rows);
        ws["!cols"] = [{ wch: 25 }, { wch: 25 }, { wch: 15 }, { wch: 12 }];
        XLSX.utils.book_append_sheet(wb, ws, ar ? "أنواع الأسرة" : "Bed Types");
      }

      // 6. Room Views Sheet
      const views = allLookups.filter((l) => l.category === "room_view");
      if (views.length > 0) {
        const rows = views.map((v) =>
          ar
            ? {
                "إطلالة الغرفة (EN)": v.value || "",
                "إطلالة الغرفة (AR)": v.valueAr || "",
                الحالة: v.disabled ? "معطل" : "نشط",
                الترتيب: v.sortOrder || 0,
              }
            : {
                "Room View (EN)": v.value || "",
                "Room View (AR)": v.valueAr || "",
                Status: v.disabled ? "Inactive" : "Active",
                "Sort Order": v.sortOrder || 0,
              },
        );
        const ws = XLSX.utils.json_to_sheet(rows);
        ws["!cols"] = [{ wch: 25 }, { wch: 25 }, { wch: 15 }, { wch: 12 }];
        XLSX.utils.book_append_sheet(
          wb,
          ws,
          ar ? "إطلالات الغرف" : "Room Views",
        );
      }

      // Master All Lookups Sheet
      const masterRows = allLookups.map((item) =>
        ar
          ? {
              "الفئة (Category)": item.category || "",
              "القيمة (EN)": item.value || "",
              "القيمة (AR)": item.valueAr || "",
              "التابع (Parent)": item.parentValue || "",
              "البيان الإضافي / السعة": item.extraValue || "",
              الحالة: item.disabled ? "معطل" : "نشط",
              الترتيب: item.sortOrder || 0,
            }
          : {
              Category: item.category || "",
              "Value (EN)": item.value || "",
              "Value (AR)": item.valueAr || "",
              Parent: item.parentValue || "",
              "Extra / Capacity": item.extraValue || "",
              Status: item.disabled ? "Inactive" : "Active",
              "Sort Order": item.sortOrder || 0,
            },
      );
      const wsMaster = XLSX.utils.json_to_sheet(masterRows);
      wsMaster["!cols"] = [
        { wch: 20 },
        { wch: 25 },
        { wch: 25 },
        { wch: 20 },
        { wch: 20 },
        { wch: 12 },
        { wch: 10 },
      ];
      XLSX.utils.book_append_sheet(
        wb,
        wsMaster,
        ar ? "كافة القوائم" : "All Lookups",
      );

      const filename = getExportFileName(
        ar ? "كافة_قوائم_وإعدادات_السكن" : "BedOps_Lookups_Complete",
        "xlsx",
      );
      XLSX.writeFile(wb, filename);
      toast.dismiss("export-all");
      toast.success(
        ar
          ? "تم تصدير كافة بيانات وقوائم النظام بنجاح!"
          : "All lookup data exported successfully!",
      );
    } catch (err: any) {
      toast.dismiss("export-all");
      toast.error(
        ar ? `فشل التصدير: ${err.message}` : `Export failed: ${err.message}`,
      );
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">{description}</p>
        <div className="flex items-center flex-wrap gap-2">
          <PermissionGate module="settings" action="export">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={exportAllLookupsExcel}
              className="gap-1.5 text-xs font-semibold h-8 shadow-xs border-primary/30 text-primary hover:bg-primary/5"
              title={
                ar
                  ? "تصدير كافة قوائم وبيانات النظام في ملف واحد شامل"
                  : "Export all lookups across all categories to a complete Excel file"
              }
            >
              <FileDown className="w-3.5 h-3.5 text-primary" />
              {ar ? "تصدير كل البيانات" : "Export All Lookups"}
            </Button>
          </PermissionGate>
          <PermissionGate module="settings" action="export">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={exportLookupsExcel}
              className="gap-1.5 text-xs font-semibold h-8 shadow-xs"
              title={
                ar
                  ? "تصدير القوائم والبيانات الحالية إلى Excel"
                  : "Export current lookups to Excel"
              }
            >
              <FileDown className="w-3.5 h-3.5 text-status-approved-text" />
              {ar ? "تصدير Excel" : "Export Excel"}
            </Button>
          </PermissionGate>
          <PermissionGate module="settings" action="export">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                downloadLookupTemplate(category, "xlsx", ar ? "ar" : "en")
              }
              className="gap-1.5 text-xs font-semibold h-8 shadow-xs"
              title={
                ar
                  ? "تحميل نموذج ملف Excel الجاهز للاستيراد"
                  : "Download Excel Import Template"
              }
            >
              <Download className="w-3.5 h-3.5 text-primary" />
              {ar ? "تحميل نموذج Excel" : "Excel Template"}
            </Button>
          </PermissionGate>
          <PermissionGate module="settings" action="create">
            <Button
              type="button"
              size="sm"
              onClick={() => setImportDialogOpen(true)}
              className="gap-2 bg-gradient-to-r from-primary to-indigo-600 font-bold text-white shadow-md text-xs h-8"
            >
              <FileSpreadsheet className="w-4 h-4" />
              {ar ? "استيراد من Excel / CSV" : "Import (Excel / CSV)"}
            </Button>
          </PermissionGate>
        </div>
      </div>

      {/* Filter by Department / Parent */}
      {parentCategory && parentValues.length > 0 && (
        <div className="flex items-center gap-2 p-2 bg-muted/40 rounded-lg border border-border/50">
          <span className="text-xs font-semibold text-muted-foreground flex items-center gap-1.5">
            <Layers className="w-3.5 h-3.5" />
            {ar
              ? `فلترة حسب ${currentParentLabel}:`
              : `Filter by ${currentParentLabel}:`}
          </span>
          <Select value={selectedParent} onValueChange={handleParentChange}>
            <SelectTrigger className="w-56 h-8 text-xs bg-background">
              <SelectValue
                placeholder={
                  ar
                    ? `كل ${currentParentLabel}s`
                    : `All ${currentParentLabel}s`
                }
              />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__all__">{ar ? "الكل" : "All"}</SelectItem>
              {parentValues.map((p) => (
                <SelectItem key={p.id} value={p.value}>
                  {p.value}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      {/* Add New Row */}
      <PermissionGate module="settings" action="create">
        <div className="flex flex-wrap gap-2 items-center p-3 rounded-xl bg-card border shadow-sm">
          {parentCategory && (
            <Select value={selectedParent} onValueChange={setSelectedParent}>
              <SelectTrigger className="w-44 h-9 text-xs">
                <SelectValue
                  placeholder={
                    ar
                      ? `اختر ${currentParentLabel}...`
                      : `Select ${currentParentLabel}...`
                  }
                />
              </SelectTrigger>
              <SelectContent>
                {parentValues.map((p) => (
                  <SelectItem key={p.id} value={p.value}>
                    {p.value}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          <div className="flex-1 min-w-[280px] flex gap-2">
            <Input
              placeholder={
                ar ? `الاسم بالإنجليزي (EN)...` : `English Name (EN)...`
              }
              value={newValue}
              onChange={(e) => setNewValue(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleAdd()}
              className="flex-1 h-9 text-xs"
            />
            <Input
              placeholder={ar ? `الاسم بالعربي (AR)...` : `Arabic Name (AR)...`}
              value={newValueAr}
              onChange={(e) => setNewValueAr(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleAdd()}
              className="flex-1 h-9 text-xs"
            />
          </div>
          {extraLabel && (
            <>
              <Input
                list={
                  category === "job_title" ? "suggested-job-levels" : undefined
                }
                placeholder={
                  ar
                    ? `${currentExtraLabel} (مثال: Level 1)...`
                    : `${currentExtraLabel} (e.g. Level 1)...`
                }
                value={newExtraValue}
                onChange={(e) => setNewExtraValue(e.target.value)}
                className="w-48 h-9 text-sm font-medium"
              />
              {category === "job_title" && (
                <datalist id="suggested-job-levels">
                  {suggestedLevels.map((lvl) => (
                    <option key={lvl.value} value={lvl.value}>
                      {lvl.label}
                    </option>
                  ))}
                </datalist>
              )}
            </>
          )}
          {showCapacity && (
            <div className="flex items-center gap-1.5 flex-shrink-0">
              <BedDouble className="w-4 h-4 text-muted-foreground" />
              <Input
                type="number"
                min={1}
                max={20}
                value={newCapacity}
                onChange={(e) =>
                  setNewCapacity(Math.max(1, Number(e.target.value)))
                }
                className="w-20 h-9 text-center text-sm"
                title={ar ? "عدد الأسرة" : "Number of beds"}
              />
            </div>
          )}
          <Button
            type="button"
            onClick={handleAdd}
            disabled={
              createMutation.isPending ||
              isError ||
              (!newValue.trim() && !newValueAr.trim())
            }
            className="h-9 gap-1.5 px-4 font-semibold text-xs"
          >
            <Plus className="w-4 h-4" /> {ar ? "إضافة" : "Add"}
          </Button>
        </div>
      </PermissionGate>

      {/* Search and Records Count */}
      {shouldPaginate && values.length > 0 && (
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-1">
          <div className="relative w-full sm:w-72">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground rtl:left-auto rtl:right-2.5 pointer-events-none" />
            <Input
              placeholder={
                ar ? `بحث في ${currentLabel}...` : `Search ${currentLabel}...`
              }
              value={searchQuery}
              onChange={(e) => handleSearchChange(e.target.value)}
              className="h-9 pl-9 rtl:pl-3 rtl:pr-9 text-xs"
            />
            {searchQuery && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={ar ? "مسح البحث" : "Clear search"}
                onClick={() => handleSearchChange("")}
                className="absolute right-1 top-1 h-7 w-7 text-muted-foreground hover:text-foreground rtl:right-auto rtl:left-1"
              >
                <X className="h-3.5 w-3.5" />
              </Button>
            )}
          </div>
          <div className="text-xs text-muted-foreground font-medium flex items-center gap-2">
            <span>
              {ar
                ? `إجمالي السجلات: ${filteredValues.length}`
                : `Total records: ${filteredValues.length}`}
            </span>
          </div>
        </div>
      )}

      {/* Data Table */}
      {isError ? (
        <SettingsLoadError
          ar={ar}
          onRetry={() => refetch()}
          whatAr="قوائم الإعدادات"
          whatEn="the lookup lists"
          compact
        />
      ) : isLoading ? (
        <div className="space-y-2">
          {[...Array(3)].map((_, i) => (
            <Skeleton key={i} className="h-10 w-full" />
          ))}
        </div>
      ) : filteredValues.length === 0 ? (
        <div className="text-center py-10 border rounded-xl bg-card text-muted-foreground">
          <p className="text-sm font-medium">
            {searchQuery || (selectedParent && selectedParent !== "__all__")
              ? ar
                ? "لا توجد نتائج مطابقة لبحثك"
                : "No matching results found"
              : ar
                ? `لم يتم إضافة أي ${currentLabel} بعد`
                : `No ${label.toLowerCase()}s added yet`}
          </p>
        </div>
      ) : (
        <div className="rounded-xl border bg-card overflow-hidden shadow-sm">
          <Table>
            <TableHeader className="bg-muted/60">
              <TableRow>
                <TableHead className="font-bold text-xs uppercase tracking-wider">
                  {ar ? `${currentLabel} (EN / AR)` : `${label} (EN / AR)`}
                </TableHead>
                {parentCategory && (
                  <TableHead className="font-bold text-xs uppercase tracking-wider">
                    {currentParentLabel}
                  </TableHead>
                )}
                {extraLabel && (
                  <TableHead className="font-bold text-xs uppercase tracking-wider text-primary font-bold">
                    {currentExtraLabel}
                  </TableHead>
                )}
                {showCapacity && (
                  <TableHead className="font-bold text-xs uppercase tracking-wider">
                    {ar ? "السعة (أسرة)" : "Capacity (Beds)"}
                  </TableHead>
                )}
                <TableHead className="font-bold text-xs uppercase tracking-wider w-28 text-center">
                  {ar ? "الحالة" : "Status"}
                </TableHead>
                <TableHead className="font-bold text-xs uppercase tracking-wider w-32 text-end">
                  {ar ? "الإجراءات" : "Actions"}
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {displayValues.map((v) => {
                const isDisabled = (v as any).disabled ?? false;
                const isEditing = editingId === v.id;
                return (
                  <TableRow
                    key={v.id}
                    className={`hover:bg-muted/40 transition-colors ${
                      isDisabled ? "bg-muted/20 opacity-70" : ""
                    }`}
                  >
                    {isEditing ? (
                      <>
                        <TableCell>
                          <div className="flex flex-col gap-1.5 min-w-[200px]">
                            <Input
                              value={editValue}
                              onChange={(e) => setEditValue(e.target.value)}
                              className="h-7 text-xs"
                              autoFocus
                              placeholder={
                                ar
                                  ? "الاسم بالإنجليزي (EN)..."
                                  : "English name..."
                              }
                            />
                            <Input
                              value={editValueAr}
                              onChange={(e) => setEditValueAr(e.target.value)}
                              className="h-7 text-xs"
                              placeholder={
                                ar ? "الاسم بالعربي (AR)..." : "Arabic name..."
                              }
                            />
                          </div>
                        </TableCell>
                        {parentCategory && (
                          <TableCell>
                            <Select
                              value={editParentValue}
                              onValueChange={setEditParentValue}
                            >
                              <SelectTrigger className="h-8 text-xs w-full min-w-[140px]">
                                <SelectValue
                                  placeholder={
                                    ar
                                      ? "اختر القسم..."
                                      : "Select Department..."
                                  }
                                />
                              </SelectTrigger>
                              <SelectContent>
                                {parentValues.map((p) => (
                                  <SelectItem key={p.id} value={p.value}>
                                    {p.value}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </TableCell>
                        )}
                        {extraLabel && (
                          <TableCell>
                            <Input
                              list={
                                category === "job_title"
                                  ? "suggested-job-levels"
                                  : undefined
                              }
                              value={editExtraValue}
                              onChange={(e) =>
                                setEditExtraValue(e.target.value)
                              }
                              onKeyDown={(e) => {
                                if (e.key === "Enter") saveEdit(v);
                                if (e.key === "Escape") cancelEdit();
                              }}
                              className="h-8 text-sm font-semibold text-primary w-40"
                              placeholder={
                                ar ? "مثال: Level 1" : "e.g. Level 1"
                              }
                            />
                          </TableCell>
                        )}
                        {showCapacity && (
                          <TableCell>
                            <Input
                              type="number"
                              min={1}
                              max={20}
                              value={editCapacity}
                              onChange={(e) =>
                                setEditCapacity(
                                  Math.max(1, Number(e.target.value)),
                                )
                              }
                              className="h-8 w-20 text-center text-sm"
                            />
                          </TableCell>
                        )}
                        <TableCell className="text-center">
                          <Badge variant="outline" className="text-xs">
                            {ar ? "تعديل..." : "Editing..."}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-end">
                          <div className="flex items-center justify-end gap-1">
                            <Button
                              type="button"
                              size="sm"
                              variant="default"
                              className="h-8 px-2.5 bg-status-approved-text hover:bg-status-approved-text/90 text-background gap-1 text-xs"
                              onClick={() => saveEdit(v)}
                            >
                              <Check className="w-3.5 h-3.5" />{" "}
                              {ar ? "حفظ" : "Save"}
                            </Button>
                            <Button
                              type="button"
                              size="icon"
                              aria-label={ar ? "إلغاء التعديل" : "Cancel edit"}
                              variant="ghost"
                              className="h-8 w-8 text-muted-foreground"
                              onClick={cancelEdit}
                            >
                              <X className="w-4 h-4" />
                            </Button>
                          </div>
                        </TableCell>
                      </>
                    ) : (
                      <>
                        <TableCell className="font-semibold text-sm">
                          <div className="flex flex-col gap-0.5">
                            <span
                              className={
                                isDisabled
                                  ? "line-through text-muted-foreground"
                                  : "text-foreground font-medium"
                              }
                            >
                              {v.value}
                            </span>
                            {v.valueAr && v.valueAr !== v.value && (
                              <span
                                className={`text-xs text-muted-foreground ${isDisabled ? "line-through" : ""}`}
                                dir="rtl"
                              >
                                {v.valueAr}
                              </span>
                            )}
                          </div>
                        </TableCell>

                        {parentCategory && (
                          <TableCell>
                            {v.parentValue ? (
                              <Badge
                                variant="secondary"
                                className="text-xs font-medium"
                              >
                                {v.parentValue}
                              </Badge>
                            ) : (
                              <span className="text-muted-foreground text-xs italic">
                                —
                              </span>
                            )}
                          </TableCell>
                        )}

                        {extraLabel && (
                          <TableCell>
                            {v.extraValue ? (
                              <Badge
                                variant="outline"
                                className="bg-primary/10 text-primary border-primary/25 font-bold px-2.5 py-0.5 text-xs shadow-xs"
                              >
                                {v.extraValue}
                              </Badge>
                            ) : (
                              <span className="text-muted-foreground/60 text-xs italic font-normal">
                                {ar ? "غير محدد" : "Not set"}
                              </span>
                            )}
                          </TableCell>
                        )}

                        {showCapacity && (
                          <TableCell>
                            {v.parentValue ? (
                              <Badge
                                variant="secondary"
                                className="text-xs gap-1"
                              >
                                <BedDouble className="w-3.5 h-3.5" />
                                {v.parentValue} {ar ? "أسرة" : "beds"}
                              </Badge>
                            ) : (
                              <span className="text-muted-foreground text-xs">
                                —
                              </span>
                            )}
                          </TableCell>
                        )}

                        <TableCell className="text-center">
                          {isDisabled ? (
                            <Badge
                              variant="secondary"
                              className="text-xs bg-status-low-bg text-status-low-text border-status-low-text/40"
                            >
                              {ar ? "معطل" : "Disabled"}
                            </Badge>
                          ) : (
                            <Badge
                              variant="outline"
                              className="text-xs bg-status-approved-bg text-status-approved-text border-status-approved-text/40"
                            >
                              {ar ? "مفعل" : "Active"}
                            </Badge>
                          )}
                        </TableCell>

                        <TableCell className="text-end">
                          <div className="flex items-center justify-end gap-1">
                            <PermissionGate module="settings" action="edit">
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8 text-muted-foreground hover:text-blue-600 hover:bg-blue-50"
                                onClick={() => startEdit(v)}
                                title={ar ? "تعديل" : "Edit"}
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className={`h-8 w-8 ${
                                  isDisabled
                                    ? "text-muted-foreground hover:bg-muted"
                                    : "text-status-approved-text hover:bg-status-approved-bg"
                                }`}
                                onClick={() => toggleDisable(v)}
                                title={
                                  isDisabled
                                    ? ar
                                      ? "تفعيل"
                                      : "Enable"
                                    : ar
                                      ? "تعطيل"
                                      : "Disable"
                                }
                              >
                                {isDisabled ? (
                                  <ToggleLeft className="w-4 h-4" />
                                ) : (
                                  <ToggleRight className="w-4 h-4" />
                                )}
                              </Button>
                            </PermissionGate>
                            <PermissionGate module="settings" action="delete">
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8 text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                                onClick={() => handleDeleteClick(v.id, v.value)}
                                title={ar ? "حذف" : "Delete"}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </Button>
                            </PermissionGate>
                          </div>
                        </TableCell>
                      </>
                    )}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
          {shouldPaginate && filteredValues.length > 0 && (
            <DataPagination
              total={filteredValues.length}
              pageSize={pageSize}
              currentPage={effectiveCurrentPage}
              onPageChange={setCurrentPage}
              onPageSizeChange={(size) => {
                setPageSize(size);
                setCurrentPage(1);
              }}
            />
          )}
        </div>
      )}

      {/* Delete Confirmation Modal */}
      <AnimatedConfirmModal
        open={deleteDialog.open}
        onOpenChange={(o) => setDeleteDialog((d) => ({ ...d, open: o }))}
        onConfirm={performDelete}
        title={ar ? `حذف ${currentLabel}` : `Delete ${label}`}
        description={
          ar
            ? `هل أنت متأكد من حذف "${deleteDialog.val}"؟ هذا الإجراء لا يمكن التراجع عنه.`
            : `Are you sure you want to delete "${deleteDialog.val}"? This action cannot be undone.`
        }
        variant="destructive"
        confirmLabel={ar ? "حذف" : "Delete"}
        cancelLabel={ar ? "إلغاء" : "Cancel"}
      />

      {/* Universal Lookup Import Dialog */}
      <JobTitlesImportDialog
        propertyId={propertyId}
        category={category}
        categoryLabel={currentLabel}
        open={importDialogOpen}
        onOpenChange={setImportDialogOpen}
        onSuccess={() => {
          queryClient.invalidateQueries({
            queryKey: ["lookup-values", propertyId],
          });
          queryClient.invalidateQueries({ queryKey: ["/api/lookup-values"] });
        }}
      />
    </div>
  );
}
