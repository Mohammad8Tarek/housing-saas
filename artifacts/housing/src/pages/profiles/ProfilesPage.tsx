import { pageName } from "@/config/page-names";
import { useState, useEffect, useMemo } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  useListProfiles,
  useCreateProfile,
  useDeleteProfile,
  getListProfilesQueryKey,
} from "@workspace/api-client-react";
import { useProperty } from "@/context/PropertyContext";
import { toast } from "sonner";
import { useLanguage } from "@/context/LanguageContext";
import { formatDate } from "@/lib/date-utils";
import { formatNationality } from "@/lib/countries";
import { useLookupValues, LOOKUP_CATEGORIES } from "@/hooks/use-lookup-values";
import type { ProfileForm } from "./types";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { DebouncedSearchInput } from "@/components/ui/debounced-search-input";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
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
import { Link } from "wouter";
import {
  Eye,
  Trash2,
  Archive,
  Plus,
  Users,
  AlertCircle,
  FileSpreadsheet,
  FileDown,
  Pencil,
  Key,
  LayoutGrid,
  List,
  ChevronDown,
  Phone,
  CreditCard,
  QrCode,
  ShieldCheck,
} from "lucide-react";
import { GatePassModal } from "@/pages/accommodation/GatePassModal";
import { PermissionGate } from "@/components/ui/permission-gate";
import { SortableHead } from "@/components/ui/sortable-head";
import { useReportSort } from "@/pages/reports/hooks/useReportSort";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  ColumnChooser,
  useColumnVisibility,
} from "@/components/ui/column-chooser";
import { BulkActionBar } from "@/components/ui/bulk-action-bar";
import { Checkbox } from "@/components/ui/checkbox";
import { Card, CardContent } from "@/components/ui/card";
import { exportExcel } from "@/pages/reports/utils/export";
import { DataPagination } from "@/components/DataPagination";
import { fetchAllPages } from "@/lib/fetch-all-pages";

const MAX_PROFILE_IMPORT_FILE_SIZE = 1024 * 1024;
const PROFILE_IMPORT_EXTENSIONS = [".xlsx", ".xls"];

/* ── Profile Photo Avatar ──────────────────────────────────────────────── */
import { ProfileAvatar } from "./components/ProfileAvatar";
import { StatusBadge } from "./components/StatusBadge";
import { ProfileDialog } from "./components/ProfileDialog";
import { EditProfileDialog } from "./components/EditProfileDialog";
import { ExcelImportDialog } from "./components/ExcelImportDialog";
import {
  PortalHandoutDialog,
  type HandoutRow,
} from "./components/PortalHandoutDialog";
import { ProfileGrid } from "./components/ProfileGrid";
import {
  getProfileDisplayName,
  getProfileDisplayJobTitle,
  getProfileDisplayDepartment,
} from "@/lib/profile-display-utils";
import { showApiError } from "@/lib/api-error";
import { useScopedPath } from "@/lib/scoped-path";
export function ProfilesPage() {
  const { activePropertyId, activeProperty } = useProperty();
  const { language } = useLanguage();
  const queryClient = useQueryClient();
  const ar = language === "ar";
  const scoped = useScopedPath();

  const [isOpen, setIsOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [editingProfile, setEditingProfile] = useState<any | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<number | null>(null);
  // Archived residents are out of the working list by default: they are kept
  // whole for their records, not shown as people to house or assign.
  const [showArchived, setShowArchived] = useState(false);
  const [search, setSearch] = useState("");
  const [filterDept, setFilterDept] = useState("ALL");
  const [filterStatus, setFilterStatus] = useState("ALL");
  const [importProgress, setImportProgress] = useState(0);
  const [isImporting, setIsImporting] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [selectedRows, setSelectedRows] = useState<Set<number>>(new Set());
  const LIMIT = 25;
  const [pageSize, setPageSize] = useState(10);
  const [currentPage, setCurrentPage] = useState(1);
  const [view, setView] = useState<"table" | "grid">("table");
  const [gatePassOpen, setGatePassOpen] = useState(false);
  const [selectedGatePassProfileId, setSelectedGatePassProfileId] = useState<
    number | null
  >(null);

  // Reset to page 1 when search or status changes
  useEffect(() => {
    setCurrentPage(1);
  }, [search, filterStatus, filterDept]);
  // Portal access per resident, so the row menu can offer the right action
  // and the screen shows the current state without opening each profile.
  const [portalAccounts, setPortalAccounts] = useState<
    Record<string, { hasAccount: boolean; isActive: boolean }>
  >({});
  const [handoutRows, setHandoutRows] = useState<HandoutRow[]>([]);
  const [handoutBusy, setHandoutBusy] = useState(false);
  const [resettingPasswordId, setResettingPasswordId] = useState<number | null>(
    null,
  );

  const { sort, toggle } = useReportSort("profiles");
  const handleSortToggle = (key: string) => {
    toggle(key);
    setCurrentPage(1);
  };

  const queryParams = {
    propertyId: activePropertyId ?? undefined,
    page: currentPage,
    limit: pageSize,
    ...(search ? { search } : {}),
    ...(filterStatus !== "ALL" ? { status: filterStatus } : {}),
    ...(filterDept !== "ALL" ? { department: filterDept } : {}),
    ...(sort ? { sortBy: sort.key, sortDir: sort.dir } : {}),
    ...(showArchived ? { includeArchived: "true" } : {}),
  };

  const { data: _eData, isLoading } = useListProfiles(queryParams as any, {
    query: {
      queryKey: getListProfilesQueryKey(queryParams as any),
      enabled: !!activePropertyId,
    },
  });
  const numericPropertyId =
    typeof activePropertyId === "number" ? activePropertyId : undefined;
  const profiles: any[] = Array.isArray(_eData)
    ? _eData
    : ((_eData as any)?.data as any[]) || [];
  const totalRecords: number = Array.isArray(_eData)
    ? _eData.length
    : (((_eData as any)?.pagination?.total as number) ?? profiles.length);

  const { data: departments = [] } = useLookupValues(
    numericPropertyId,
    LOOKUP_CATEGORIES.DEPARTMENT,
  );

  const invalidate = () => {
    queryClient.invalidateQueries({
      queryKey: getListProfilesQueryKey({ propertyId: numericPropertyId }),
    });
    queryClient.invalidateQueries({ queryKey: ["/api/profiles"] });
    queryClient.invalidateQueries({ queryKey: ["/api/dashboard"] });
  };

  const archiveProfile = useMutation({
    mutationFn: async ({ id, archived }: { id: number; archived: boolean }) => {
      const path = archived ? "restore" : "archive";
      const res = await fetch(
        `/api/profiles/${id}/${path}?propertyId=${numericPropertyId ?? ""}`,
        { method: "POST", credentials: "include" },
      );
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || `HTTP ${res.status}`);
      }
      return res.json();
    },
    onSuccess: (_data, vars) => {
      toast.success(
        vars.archived
          ? ar
            ? "تمت استعادة الساكن"
            : "Resident restored"
          : ar
            ? "تمت أرشفة الساكن"
            : "Resident archived",
      );
      invalidate();
    },
    onError: (err: any) =>
      toast.error(
        err?.message ||
          (ar ? "تعذر تنفيذ العملية" : "Could not complete the change"),
      ),
  });

  const targetProfile = useMemo(() => {
    if (!deleteTarget) return null;
    return profiles.find((p: any) => p.id === deleteTarget);
  }, [deleteTarget, profiles]);

  const H = (sortKey: string, label: React.ReactNode, className?: string) => (
    <SortableHead
      label={label}
      sortKey={sortKey}
      activeKey={sort?.key ?? null}
      dir={sort?.dir ?? "asc"}
      onToggle={handleSortToggle}
      className={className}
    />
  );

  const isTargetHoused = Boolean(
    targetProfile?.status === "ASSIGNED" || targetProfile?.currentRoom,
  );

  // handleSave reports the failure itself; the app-level handler steps aside
  // for a mutation that carries its own, so one failed save is one toast.
  const createMutation = useCreateProfile({
    mutation: {
      // Creating a profile used to close the dialog silently, so the only sign
      // it worked was a new row somewhere in the list. Say it.
      onSuccess: () => {
        toast.success(
          ar ? "تم إنشاء الملف بنجاح" : "Profile created successfully",
        );
      },
      onError: (err: unknown) =>
        showApiError(err, ar ? "تعذر إنشاء الملف" : "Failed to create profile"),
    },
  });

  const deleteMutation = useDeleteProfile({
    mutation: {
      onSuccess: () => {
        invalidate();
        toast.success(
          ar ? "تم حذف الملف الشخصي بنجاح" : "Profile deleted successfully",
        );
        setDeleteTarget(null);
      },
      onError: (err: any) => {
        const msg =
          err?.response?.data?.error ||
          err?.message ||
          (ar ? "لا يمكن حذف هذا الملف الشخصي" : "Cannot delete profile");
        toast.error(msg, { duration: 6000 });
        setDeleteTarget(null);
      },
    },
  });

  const handleSave = async (
    formData: ProfileForm,
    photo?: string,
    targetPropertyId?: number,
  ) => {
    try {
      const resolvedPropertyId =
        targetPropertyId ||
        (typeof (formData as any).propertyId === "number" &&
        (formData as any).propertyId > 0
          ? (formData as any).propertyId
          : typeof activePropertyId === "number" && activePropertyId > 0
            ? activePropertyId
            : 1);

      const created = await createMutation.mutateAsync({
        data: { ...formData, propertyId: resolvedPropertyId } as any,
      });
      if (photo && created?.id) {
        await fetch(
          `/api/profiles/${created.id}/photo?propertyId=${resolvedPropertyId}`,
          {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ photoUrl: photo }),
          },
        );
      }
      invalidate();
      toast.success(
        ar ? "تمت إضافة الملف الشخصي بنجاح" : "Profile added successfully",
      );
      setIsOpen(false);
    } catch (err: any) {
      // The server's own reason, in its own language: a 400 here names the
      // field that is missing, and swallowing it is what made the save look
      // dead.
      showApiError(
        err,
        ar ? "حدث خطأ أثناء حفظ الملف الشخصي" : "Failed to save profile",
      );
    }
  };

  const handleBulkImport = async (rows: ProfileForm[]) => {
    setIsImporting(true);
    setImportProgress(10);
    try {
      // 1. Fast server-side bulk import
      const res = await fetch(
        `/api/profiles/bulk?propertyId=${activePropertyId}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            profiles: rows,
            propertyId: activePropertyId,
          }),
        },
      );

      if (res.ok) {
        const data = await res.json();
        setImportProgress(100);
        invalidate();
        setIsImporting(false);
        setImportOpen(false);
        const toastFn = data.success > 0 ? toast.success : toast.error;
        toastFn(
          ar
            ? `تم استيراد ${data.success} ملف شخصي بنجاح${data.skipped > 0 ? ` (تم تخطي ${data.skipped} مكرر)` : ""}`
            : `Imported ${data.success} profiles${data.skipped > 0 ? ` (${data.skipped} duplicates skipped)` : ""}`,
        );
        return;
      }
    } catch (err) {
      console.warn("Fast bulk import failed, trying chunked fallback:", err);
    }

    // 2. Fallback: chunked concurrent requests
    let success = 0;
    let failed = 0;
    const CONCURRENCY = 8;
    for (let i = 0; i < rows.length; i += CONCURRENCY) {
      const chunk = rows.slice(i, i + CONCURRENCY);
      await Promise.all(
        chunk.map(async (row) => {
          try {
            await createMutation.mutateAsync({
              data: { ...row, propertyId: activePropertyId! } as any,
            });
            success++;
          } catch {
            failed++;
          }
        }),
      );
      setImportProgress(
        Math.round(
          (Math.min(i + CONCURRENCY, rows.length) / rows.length) * 100,
        ),
      );
    }
    invalidate();
    setIsImporting(false);
    setImportOpen(false);
    const toastFn = failed > 0 ? toast.error : toast.success;
    toastFn(
      ar
        ? `تم استيراد ${success} ملف شخصي بنجاح${failed > 0 ? ` (فشل ${failed})` : ""}`
        : `Imported ${success} profiles${failed > 0 ? ` (${failed} failed)` : ""}`,
    );
  };

  const handleResetPassword = async (profile: any) => {
    setResettingPasswordId(profile.id);
    try {
      const res = await fetch("/api/portal-auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          profileId: profile.profileId,
          propertyId: activePropertyId,
        }),
      });
      const data = await res.json();
      if (data.success && data.temporaryPassword) {
        toast.success(
          ar
            ? "تمت إعادة تعيين كلمة المرور بنجاح"
            : "Password Reset Successfully",
          {
            description: `${ar ? "كلمة المرور الجديدة" : "New password"}: ${data.temporaryPassword}`,
            duration: 20000,
          },
        );
      } else if (data.success) {
        // No password came back: say so instead of inventing one.
        toast.error(
          ar ? "لم تُصدر كلمة مرور جديدة" : "No new password was issued",
          {
            description: ar
              ? "لم يُرجع الخادم كلمة مرور. أعد المحاولة."
              : "The server returned no password. Try again.",
          },
        );
      } else {
        toast.error(ar ? "خطأ" : "Error", {
          description: data.message,
        });
      }
    } catch (err: any) {
      toast.error(ar ? "خطأ" : "Error", {
        description: err.message,
      });
    } finally {
      setResettingPasswordId(null);
    }
  };

  // Portal access state for the whole page: one request per property, not one
  // per row. A failure here only hides the toggle's current state; the toggle
  // itself still asks the server.
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      if (!activePropertyId) return;
      try {
        const res = await fetch(
          `/api/portal-auth/accounts?propertyId=${activePropertyId}&limit=100`,
        );
        if (!res.ok) return;
        const data = await res.json();
        if (cancelled) return;
        const next: Record<string, { hasAccount: boolean; isActive: boolean }> =
          {};
        for (const acc of data.accounts ?? []) {
          next[acc.profileId] = {
            hasAccount: Boolean(acc.hasAccount),
            isActive: Boolean(acc.isActive),
          };
        }
        setPortalAccounts(next);
      } catch {
        /* the screen still works without the badge */
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [activePropertyId]);

  const handleTogglePortalAccess = async (profile: any) => {
    const current = portalAccounts[profile.profileId];
    const nextActive = !(current?.hasAccount && current?.isActive);
    try {
      const res = await fetch("/api/portal-auth/toggle-access", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          profileId: profile.profileId,
          isActive: nextActive,
          propertyId: activePropertyId,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast.error(ar ? "خطأ" : "Error", {
          description: data.message || data.messageEn,
        });
        return;
      }
      setPortalAccounts((prev) => ({
        ...prev,
        [profile.profileId]: { hasAccount: true, isActive: nextActive },
      }));
      if (!nextActive) {
        toast.success(ar ? "تم تعطيل بوابة الساكن" : "Portal access disabled");
        return;
      }
      if (data.temporaryPassword) {
        toast.success(ar ? "تم تفعيل بوابة الساكن" : "Portal access enabled", {
          description: `${ar ? "كلمة المرور المؤقتة" : "Temporary password"}: ${data.temporaryPassword}`,
          duration: 20000,
        });
      } else {
        toast.success(ar ? "تم تفعيل بوابة الساكن" : "Portal access enabled");
      }
    } catch (err: any) {
      toast.error(ar ? "خطأ" : "Error", { description: err.message });
    }
  };

  // One temporary password per selected resident, shown once. This is the
  // handout path after an import: the passwords are generated server-side,
  // hashed at once and never retrievable again.
  const handleIssueTemporaryPasswords = async () => {
    const selected = profiles.filter((p: any) => selectedRows.has(p.id));
    if (selected.length === 0) return;
    setHandoutBusy(true);
    try {
      const csrf = await fetch("/api/csrf", { credentials: "include" });
      const token = (await csrf.json().catch(() => ({})))?.csrfToken as
        | string
        | undefined;
      const res = await fetch("/api/portal-auth/bulk-reset-passwords", {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { "x-csrf-token": token } : {}),
        },
        body: JSON.stringify({
          profileIds: selected.map((p: any) => p.profileId),
          propertyId: activePropertyId,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        toast.error(ar ? "لم تُصدر كلمات المرور" : "Passwords not issued", {
          description: data.errorEn || data.error || data.message,
        });
        return;
      }
      setHandoutRows(data.results ?? []);
    } catch (err: any) {
      toast.error(ar ? "خطأ" : "Error", { description: err?.message });
    } finally {
      setHandoutBusy(false);
    }
  };

  const EMP_COLS = [
    {
      key: "profile",
      label: "Profile & Name",
      labelAr: "الملف والشخص",
      defaultVisible: true,
      fixed: true,
    },
    {
      key: "employmentType",
      label: "Employment & Company",
      labelAr: "نوع التوظيف والشركة / مكان العمل",
      defaultVisible: true,
    },
    {
      key: "job",
      label: "Job, Dept & Level",
      labelAr: "الوظيفة والقسم والدرجة",
      defaultVisible: true,
    },
    {
      key: "contact",
      label: "Contact & ID",
      labelAr: "الهوية والتواصل",
      defaultVisible: true,
    },
    {
      key: "dates",
      label: "Dates",
      labelAr: "التعيين / انتهاء العقد",
      defaultVisible: true,
    },
    { key: "status", label: "Status", labelAr: "الحالة", defaultVisible: true },
    {
      key: "actions",
      label: "Actions",
      labelAr: "إجراءات",
      defaultVisible: true,
      fixed: true,
    },
    // Granular columns for power users via ColumnChooser:
    {
      key: "photo",
      label: "Photo only",
      labelAr: "صورة فقط",
      defaultVisible: false,
    },
    {
      key: "code",
      label: "Code only",
      labelAr: "الكود فقط",
      defaultVisible: false,
    },
    {
      key: "firstName",
      label: "First Name only",
      labelAr: "الاسم الأول فقط",
      defaultVisible: false,
    },
    {
      key: "secondName",
      label: "Second Name only",
      labelAr: "الاسم الثاني فقط",
      defaultVisible: false,
    },
    {
      key: "thirdName",
      label: "Third Name only",
      labelAr: "الاسم الثالث فقط",
      defaultVisible: false,
    },
    {
      key: "fourthName",
      label: "Fourth Name only",
      labelAr: "الاسم الرابع فقط",
      defaultVisible: false,
    },
    {
      key: "nid",
      label: "National ID only",
      labelAr: "رقم الهوية فقط",
      defaultVisible: false,
    },
    {
      key: "phone",
      label: "Phone only",
      labelAr: "الهاتف فقط",
      defaultVisible: false,
    },
    {
      key: "nationality",
      label: "Nationality only",
      labelAr: "الجنسية فقط",
      defaultVisible: false,
    },
    {
      key: "gender",
      label: "Gender only",
      labelAr: "الجنس فقط",
      defaultVisible: false,
    },
    {
      key: "dept",
      label: "Department only",
      labelAr: "القسم فقط",
      defaultVisible: false,
    },
    {
      key: "title",
      label: "Job Title only",
      labelAr: "المسمى الوظيفي فقط",
      defaultVisible: false,
    },
    {
      key: "level",
      label: "Level only",
      labelAr: "الدرجة فقط",
      defaultVisible: false,
    },
    {
      key: "companyName",
      label: "Company only",
      labelAr: "الشركة فقط",
      defaultVisible: false,
    },
    {
      key: "dateOfBirth",
      label: "Date of Birth",
      labelAr: "تاريخ الميلاد",
      defaultVisible: true,
    },
    {
      key: "address",
      label: "Address",
      labelAr: "العنوان",
      defaultVisible: false,
    },
    {
      key: "hiredate",
      label: "Hire Date only",
      labelAr: "تاريخ التعيين فقط",
      defaultVisible: false,
    },
    {
      key: "contractEndDate",
      label: "Contract End only",
      labelAr: "انتهاء العقد فقط",
      defaultVisible: false,
    },
  ];
  const {
    visible: colVisible,
    toggle: colToggle,
    showAll: colShowAll,
    hideAll: colHideAll,
    isVisible: isColVisible,
  } = useColumnVisibility(EMP_COLS);

  const currentPageEmps = profiles;
  const pagedEmpIds = currentPageEmps.map((e: any) => e.id);
  const allEmpPageSelected =
    pagedEmpIds.length > 0 &&
    pagedEmpIds.every((id: any) => selectedRows.has(id));
  const toggleSelectAll = () => {
    if (allEmpPageSelected) {
      setSelectedRows((prev) => {
        const next = new Set(prev);
        pagedEmpIds.forEach((id: any) => next.delete(id));
        return next;
      });
    } else {
      setSelectedRows((prev) => {
        const next = new Set(prev);
        pagedEmpIds.forEach((id: any) => next.add(id));
        return next;
      });
    }
  };
  const toggleEmpRow = (id: number) => {
    setSelectedRows((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  };

  const handleExportProfilesExcel = async (onlySelected = false) => {
    try {
      setIsExporting(true);
      toast.loading(
        ar
          ? "جاري تجهيز وتصدير ملف السكان الشامل..."
          : "Preparing full resident profiles export...",
        { id: "export-profiles" },
      );

      let targetList: any[] = [];
      if (onlySelected && selectedRows.size > 0) {
        targetList = profiles.filter((e: any) => selectedRows.has(e.id));
      } else {
        // Fetch all profiles from server without pagination limitation
        targetList = await fetchAllPages(
          "/api/profiles",
          { propertyId: activePropertyId },
          5000,
        );
      }

      if (targetList.length === 0) {
        toast.error(
          ar ? "لا توجد ملفات ساكنين لتصديرها" : "No profiles found to export",
          { id: "export-profiles" },
        );
        return;
      }

      // Fetch active assignments to include housing info (building, room, bed)
      let asgnMap: Record<number, any> = {};
      try {
        const asgnList = await fetchAllPages(
          "/api/assignments/in-house",
          { propertyId: activePropertyId },
          5000,
        );
        for (const a of asgnList) {
          const pid = a.assignment?.profileId || a.profileId;
          if (pid) asgnMap[pid] = a;
        }
      } catch {}

      const rows = targetList.map((e: any) => {
        const asgn = asgnMap[e.id];
        const dispName = getProfileDisplayName(e, ar);
        const dispJob = getProfileDisplayJobTitle(e, ar);
        const dispDept = getProfileDisplayDepartment(e, ar);
        const nat = formatNationality(e.nationality, ar);

        const housingStatusAr = asgn
          ? asgn.profileStatus === "VACATION"
            ? "مقيم (في إجازة)"
            : "مقيم بالسكن"
          : e.status === "VACATION"
            ? "في إجازة"
            : e.status === "LEFT"
              ? "تمت المغادرة"
              : e.status === "TRANSFERRED"
                ? "منقول لفندق آخر"
                : "غير مسكّن";

        const housingStatusEn = asgn
          ? asgn.profileStatus === "VACATION"
            ? "In-House (Vacation)"
            : "In-House"
          : e.status === "VACATION"
            ? "On Vacation"
            : e.status === "LEFT"
              ? "Checked Out / Left"
              : e.status === "TRANSFERRED"
                ? "Transferred"
                : "Unassigned";

        const roomNum = asgn?.roomNumber || "";
        const bldName = asgn?.buildingName || "";
        const flrNum = asgn?.floorNumber != null ? asgn.floorNumber : "";
        const bedStr = asgn
          ? asgn.assignment?.bedNumber || asgn.bedNumber
            ? `Bed ${asgn.assignment?.bedNumber || asgn.bedNumber}`
            : ""
          : "";

        if (ar) {
          return {
            "كود الساكن": e.profileId ?? "",
            "الاسم بالكامل (عربي)":
              [e.firstNameAr, e.lastNameAr, e.thirdNameAr, e.fourthNameAr]
                .filter(Boolean)
                .join(" ") || dispName,
            "الاسم بالكامل (إنجليزي)":
              [e.firstName, e.lastName, e.thirdName, e.fourthName]
                .filter(Boolean)
                .join(" ") || "",
            "الاسم الأول": e.firstNameAr || e.firstName || "",
            "اسم الأب": e.lastNameAr || e.lastName || "",
            "اسم الجد": e.thirdNameAr || e.thirdName || "",
            "العائلة / اللقب": e.fourthNameAr || e.fourthName || "",
            "الرقم القومي / الهوية": e.nationalId ?? "",
            الجنسية: nat,
            النوع: e.gender === "M" ? "ذكر" : e.gender === "F" ? "أنثى" : "",
            "تاريخ الميلاد": formatDate(e.dateOfBirth, ""),
            الهاتف: e.phone ?? "",
            "البريد الإلكتروني": e.email ?? "",
            "جهة اتصال الطوارئ": e.emergencyContact ?? "",
            العنوان: e.address ?? "",
            القسم: dispDept,
            "القسم (إنجليزي)": e.department || "",
            "المسمى الوظيفي": dispJob,
            "المسمى الوظيفي (إنجليزي)": e.jobTitle || "",
            "الدرجة الوظيفية": e.level ?? "",
            "نوع التوظيف":
              e.employmentType === "THIRD_PARTY"
                ? "طرف ثالث (عمالة خارجية)"
                : "ساكن داخلي",
            "الشركة / مقاول الباطن": e.companyName || "",
            "تاريخ التعيين": formatDate(e.hireDate, ""),
            "انتهاء العقد": formatDate(e.contractEndDate, ""),
            "حالة السكن والتسكين": housingStatusAr,
            "المبنى الحالي": bldName,
            "الدور الحالي": flrNum,
            "الغرفة الحالية": roomNum,
            السرير: bedStr,
            "تاريخ بداية الإجازة": formatDate(e.vacationStartDate, ""),
            "تاريخ انتهاء الإجازة": formatDate(e.vacationEndDate, ""),
            "ملاحظات الإجازة": e.vacationNotes ?? "",
            "تاريخ الإضافة للنظام": formatDate(e.createdAt, ""),
          };
        }

        return {
          "Profile / Resident Code": e.profileId ?? "",
          "Full Name":
            [e.firstName, e.lastName, e.thirdName, e.fourthName]
              .filter(Boolean)
              .join(" ") || dispName,
          "Full Name (Arabic)":
            [e.firstNameAr, e.lastNameAr, e.thirdNameAr, e.fourthNameAr]
              .filter(Boolean)
              .join(" ") || "",
          "First Name": e.firstName || "",
          "Second Name": e.lastName || "",
          "Third Name": e.thirdName || "",
          "Last / Family Name": e.fourthName || "",
          "National ID": e.nationalId ?? "",
          Nationality: nat,
          Gender: e.gender === "M" ? "Male" : e.gender === "F" ? "Female" : "",
          "Date of Birth": formatDate(e.dateOfBirth, ""),
          Phone: e.phone ?? "",
          Email: e.email ?? "",
          "Emergency Contact": e.emergencyContact ?? "",
          Address: e.address ?? "",
          Department: dispDept,
          "Job Title": dispJob,
          "Job Level": e.level ?? "",
          "Employment Type": e.employmentType || "INTERNAL",
          "Company / Workplace": e.companyName || "",
          "Hire Date": formatDate(e.hireDate, ""),
          "Contract End Date": formatDate(e.contractEndDate, ""),
          "Housing Status": housingStatusEn,
          "Current Building": bldName,
          "Current Floor": flrNum,
          "Current Room": roomNum,
          "Current Bed": bedStr,
          "Vacation Start Date": formatDate(e.vacationStartDate, ""),
          "Vacation End Date": formatDate(e.vacationEndDate, ""),
          "Vacation Notes": e.vacationNotes ?? "",
          "Created Date": formatDate(e.createdAt, ""),
        };
      });

      exportExcel(ar ? "سجل_السكان_الشامل" : "Profiles_Complete", rows, {
        sheetName: ar ? "دليل السكان الشامل" : "Profiles",
        orientation: "landscape",
      });

      toast.success(
        ar
          ? `تم تصدير بيانات ${rows.length} ساكن بنجاح!`
          : `Successfully exported ${rows.length} resident profiles!`,
        { id: "export-profiles" },
      );
    } catch (err: any) {
      toast.error(
        ar
          ? `فشل تصدير السكان: ${err.message}`
          : `Export failed: ${err.message}`,
        { id: "export-profiles" },
      );
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{pageName("residents", ar)}</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ColumnChooser
            cols={EMP_COLS}
            visible={colVisible}
            onToggle={colToggle}
            onShowAll={colShowAll}
            onHideAll={colHideAll}
            ar={ar}
          />
          <div className="flex bg-muted p-1 rounded-md">
            <Button
              variant={view === "table" ? "secondary" : "ghost"}
              size="sm"
              className="h-8 px-2"
              onClick={() => setView("table")}
            >
              <List className="w-4 h-4" />
            </Button>
            <Button
              variant={view === "grid" ? "secondary" : "ghost"}
              size="sm"
              className="h-8 px-2"
              onClick={() => setView("grid")}
            >
              <LayoutGrid className="w-4 h-4" />
            </Button>
          </div>
          <PermissionGate module="profiles" action="export">
            <Button
              variant="outline"
              onClick={() => handleExportProfilesExcel(false)}
              disabled={isExporting}
              className="gap-1.5 text-xs font-semibold h-9 shadow-xs"
              title={
                ar
                  ? "تصدير كافة السكان بكل البيانات إلى ملف Excel"
                  : "Export all resident profiles to Excel"
              }
            >
              <FileDown className="w-4 h-4 text-status-approved-text" />
              {ar ? "تصدير Excel" : "Export Excel"}
            </Button>
          </PermissionGate>
          <PermissionGate module="profiles" action="create">
            <Button variant="outline" onClick={() => setImportOpen(true)}>
              <FileSpreadsheet className="w-4 h-4 mr-2 text-status-approved-text" />
              {ar ? "استيراد Excel" : "Import Excel"}
            </Button>
          </PermissionGate>
          <PermissionGate module="profiles" action="create">
            <Button onClick={() => setIsOpen(true)}>
              <Plus className="w-4 h-4 mr-2" />
              {ar ? "إضافة ملف شخصي" : "New Profile"}
            </Button>
          </PermissionGate>
        </div>
      </div>

      {/* Import progress */}
      {isImporting && (
        <div className="p-3 rounded-xl bg-primary/5 border border-primary/20">
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-sm font-medium text-primary">
              {ar ? "جاري الاستيراد..." : "Importing..."}
            </span>
            <span className="text-sm font-bold text-primary">
              {importProgress}%
            </span>
          </div>
          <div className="w-full bg-muted rounded-full h-2">
            <div
              className="bg-primary h-2 rounded-full transition-all duration-300"
              style={{ width: `${importProgress}%` }}
            />
          </div>
        </div>
      )}

      {/* Filters */}
      <Card>
        <CardContent className="pt-4 pb-3">
          <div className="flex flex-col sm:flex-row gap-3">
            <DebouncedSearchInput
              className="flex-1"
              value={search}
              onDebouncedChange={setSearch}
              delay={300}
              placeholder={
                ar
                  ? "بحث بالاسم أو الكود أو القسم..."
                  : "Search name, code, department..."
              }
            />
            <Select value={filterDept} onValueChange={setFilterDept}>
              <SelectTrigger className="w-full sm:w-44">
                <SelectValue
                  placeholder={ar ? "كل الأقسام" : "All Departments"}
                />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">
                  {ar ? "كل الأقسام" : "All Departments"}
                </SelectItem>
                {departments.map((d) => (
                  <SelectItem key={d.id} value={d.value}>
                    {d.value}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={filterStatus} onValueChange={setFilterStatus}>
              <SelectTrigger className="w-full sm:w-36">
                <SelectValue placeholder={ar ? "كل الحالات" : "All Status"} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">
                  {ar ? "كل الحالات" : "All Status"}
                </SelectItem>
                <SelectItem value="ACTIVE">
                  {ar ? "مقيم بالسكن" : "In-House"}
                </SelectItem>
                <SelectItem value="UNASSIGNED">
                  {ar ? "غير مسكّن" : "Unassigned"}
                </SelectItem>
                <SelectItem value="LEFT">
                  {ar ? "تمت المغادرة" : "Checked Out"}
                </SelectItem>
                <SelectItem value="VACATION">
                  {ar ? "في إجازة" : "On Vacation"}
                </SelectItem>
                <SelectItem value="TRANSFERRED">
                  {ar ? "منقول لفندق آخر" : "Transferred"}
                </SelectItem>
              </SelectContent>
            </Select>
            <Button
              variant={showArchived ? "default" : "outline"}
              size="sm"
              onClick={() => {
                setShowArchived((v) => !v);
                setCurrentPage(1);
              }}
            >
              <Archive className="w-4 h-4 mr-1.5 rtl:ml-1.5 rtl:mr-0" />
              {ar ? "المؤرشفون" : "Archived"}
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Bulk action bar */}
      <BulkActionBar
        count={selectedRows.size}
        onClear={() => setSelectedRows(new Set())}
        onExportExcel={() => handleExportProfilesExcel(true)}
        ar={ar}
        extraActions={
          <>
            <PermissionGate module="profiles" action="reset_password">
              <Button
                variant="outline"
                size="sm"
                disabled={handoutBusy}
                onClick={handleIssueTemporaryPasswords}
              >
                <Key className="w-4 h-4 mr-2 rtl:ml-2 rtl:mr-0" />
                {ar ? "إصدار كلمات مرور مؤقتة" : "Issue temporary passwords"}
              </Button>
            </PermissionGate>
            <PermissionGate module="profiles" action="delete">
              <Button
                variant="destructive"
                size="sm"
                onClick={() => {
                  const selectedList = profiles.filter((p: any) =>
                    selectedRows.has(p.id),
                  );
                  const housedList = selectedList.filter(
                    (p: any) => p.status === "ASSIGNED" || p.currentRoom,
                  );
                  if (housedList.length > 0) {
                    toast.error(
                      ar
                        ? `لا يمكن حذف السجلات المحددة: يوجد ${housedList.length} ساكن مقيم حالياً في غرف سكنية (${housedList
                            .map((p: any) => p.firstName)
                            .slice(0, 3)
                            .join(
                              "، ",
                            )}${housedList.length > 3 ? "..." : ""}). يجب إجراء تسجيل مغادرة (Check-out) لهم أولاً.`
                        : `Cannot delete selected profiles: ${housedList.length} are currently residing in rooms. Please check them out first.`,
                      { duration: 7000 },
                    );
                    return;
                  }
                  if (
                    window.confirm(
                      ar
                        ? `هل أنت متأكد من حذف ${selectedRows.size} ملف شخصي محدد؟`
                        : `Are you sure you want to delete ${selectedRows.size} selected profiles?`,
                    )
                  ) {
                    selectedRows.forEach((id) => deleteMutation.mutate({ id }));
                    setSelectedRows(new Set());
                  }
                }}
                className="gap-1.5 h-8 text-xs font-semibold"
              >
                <Trash2 className="w-3.5 h-3.5" />
                {ar ? "حذف المحدد" : "Delete Selected"}
              </Button>
            </PermissionGate>
          </>
        }
      />

      <PortalHandoutDialog
        open={handoutRows.length > 0}
        rows={handoutRows}
        ar={ar}
        onClose={() => setHandoutRows([])}
      />

      {/* Table */}
      {isLoading ? (
        <div className="space-y-2">
          {[...Array(6)].map((_, i) => (
            <Skeleton key={i} className="h-12 w-full rounded-md" />
          ))}
        </div>
      ) : profiles.length === 0 ? (
        <div className="text-center py-16 text-muted-foreground border rounded-md bg-card">
          <Users className="w-10 h-10 mx-auto mb-3 opacity-30" />
          <p className="font-medium">
            {ar ? "لا توجد ملفات شخصية" : "No profiles found"}
          </p>
          <p className="text-sm mt-1">
            {search || filterDept !== "ALL" || filterStatus !== "ALL"
              ? ar
                ? "جرب تغيير معايير البحث"
                : "Try changing your search"
              : ar
                ? "إضافة ملف شخصي أو استيراد من إكسل"
                : "Add a profile or import from Excel"}
          </p>
        </div>
      ) : view === "grid" ? (
        <>
          <ProfileGrid
            profiles={currentPageEmps}
            ar={ar}
            onEdit={setEditingProfile}
            onResetPassword={handleResetPassword}
            onDelete={setDeleteTarget}
          />
          {totalRecords > 0 && (
            <DataPagination
              total={totalRecords}
              pageSize={pageSize}
              onPageSizeChange={(size) => {
                setPageSize(size);
                setCurrentPage(1);
              }}
              currentPage={currentPage}
              onPageChange={setCurrentPage}
            />
          )}
        </>
      ) : (
        <div className="border rounded-xl overflow-hidden overflow-x-auto bg-card shadow-xs">
          <Table className="w-full">
            <TableHeader>
              <TableRow className="bg-muted/80 hover:bg-muted/80">
                <TableHead className="w-10 px-3 sticky rtl:right-0 ltr:left-0 z-20 bg-muted/90">
                  <Checkbox
                    checked={allEmpPageSelected}
                    onCheckedChange={toggleSelectAll}
                  />
                </TableHead>
                {isColVisible("profile") &&
                  H(
                    "fullName",
                    ar ? "الملف والشخص" : "Profile & Person",
                    "font-semibold text-xs text-foreground min-w-[210px]",
                  )}
                {isColVisible("employmentType") &&
                  H(
                    "employmentType",
                    ar
                      ? "نوع التوظيف والشركة / مكان العمل"
                      : "Employment & Company",
                    "font-semibold text-xs text-foreground min-w-[160px]",
                  )}
                {isColVisible("job") &&
                  H(
                    "jobTitle",
                    ar ? "الوظيفة والقسم والدرجة" : "Job, Dept & Level",
                    "font-semibold text-xs text-foreground min-w-[160px]",
                  )}
                {isColVisible("contact") &&
                  H(
                    "nationalId",
                    ar ? "الهوية والتواصل" : "Contact & ID",
                    "font-semibold text-xs text-foreground min-w-[130px]",
                  )}
                {isColVisible("dates") &&
                  H(
                    "hireDate",
                    ar ? "التعيين / العقد" : "Hire / Contract",
                    "font-semibold text-xs text-foreground min-w-[130px]",
                  )}
                {/* Granular Headers if user specifically enables them in ColumnChooser */}
                {isColVisible("photo") && (
                  <TableHead className="font-semibold text-xs">
                    {ar ? "صورة" : "Photo"}
                  </TableHead>
                )}
                {isColVisible("code") &&
                  H(
                    "profileId",
                    ar ? "الكود" : "Code",
                    "font-semibold text-xs",
                  )}
                {isColVisible("firstName") &&
                  H(
                    "firstName",
                    ar ? "الاسم الأول" : "First Name",
                    "font-semibold text-xs",
                  )}
                {isColVisible("secondName") && (
                  <TableHead className="font-semibold text-xs">
                    {ar ? "الاسم الثاني" : "Second Name"}
                  </TableHead>
                )}
                {isColVisible("thirdName") &&
                  H(
                    "thirdName",
                    ar ? "الاسم الثالث" : "Third Name",
                    "font-semibold text-xs",
                  )}
                {isColVisible("fourthName") &&
                  H(
                    "fourthName",
                    ar ? "الاسم الرابع" : "Fourth Name",
                    "font-semibold text-xs",
                  )}
                {isColVisible("nid") &&
                  H(
                    "nationalId",
                    ar ? "رقم الهوية" : "National ID",
                    "font-semibold text-xs",
                  )}
                {isColVisible("phone") &&
                  H("phone", ar ? "الهاتف" : "Phone", "font-semibold text-xs")}
                {isColVisible("nationality") &&
                  H(
                    "nationality",
                    ar ? "الجنسية" : "Nationality",
                    "font-semibold text-xs",
                  )}
                {isColVisible("gender") &&
                  H("gender", ar ? "الجنس" : "Gender", "font-semibold text-xs")}
                {isColVisible("dept") &&
                  H(
                    "department",
                    ar ? "القسم" : "Department",
                    "font-semibold text-xs",
                  )}
                {isColVisible("title") &&
                  H(
                    "jobTitle",
                    ar ? "المسمى الوظيفي" : "Job Title",
                    "font-semibold text-xs",
                  )}
                {isColVisible("level") &&
                  H("level", ar ? "الدرجة" : "Level", "font-semibold text-xs")}
                {isColVisible("companyName") &&
                  H(
                    "companyName",
                    ar ? "الشركة" : "Company",
                    "font-semibold text-xs",
                  )}
                {isColVisible("dateOfBirth") &&
                  H(
                    "dateOfBirth",
                    ar ? "تاريخ الميلاد" : "Date of Birth",
                    "font-semibold text-xs",
                  )}
                {isColVisible("address") &&
                  H(
                    "address",
                    ar ? "العنوان" : "Address",
                    "font-semibold text-xs",
                  )}
                {isColVisible("hiredate") &&
                  H(
                    "hireDate",
                    ar ? "تاريخ التعيين" : "Hire Date",
                    "font-semibold text-xs",
                  )}
                {isColVisible("contractEndDate") &&
                  H(
                    "contractEndDate",
                    ar ? "انتهاء العقد" : "Contract End",
                    "font-semibold text-xs",
                  )}
                {isColVisible("status") &&
                  H(
                    "status",
                    ar ? "الحالة" : "Status",
                    "font-semibold text-xs text-foreground min-w-[95px]",
                  )}
                {isColVisible("actions") && (
                  <TableHead className="w-24 text-center sticky rtl:left-0 ltr:right-0 z-20 bg-muted/90 border-s border-border font-semibold text-xs">
                    {ar ? "إجراءات" : "Actions"}
                  </TableHead>
                )}
              </TableRow>
            </TableHeader>
            <TableBody>
              {currentPageEmps.map((emp: any) => {
                const isSelected = selectedRows.has(emp.id);
                const fullName = getProfileDisplayName(emp, ar);
                const jobTitle = getProfileDisplayJobTitle(emp, ar);
                const deptName = getProfileDisplayDepartment(emp, ar);
                const isThirdParty = emp.employmentType === "THIRD_PARTY";
                return (
                  <TableRow
                    key={emp.id}
                    className={`group ${
                      emp.archivedAt
                        ? "border-s-2 border-amber-400 bg-amber-50/40 dark:bg-amber-950/20"
                        : isSelected
                          ? "bg-primary/5"
                          : "hover:bg-muted/20"
                    }`}
                  >
                    <TableCell className="px-3 sticky rtl:right-0 ltr:left-0 z-10 bg-card group-hover:bg-accent/40">
                      <Checkbox
                        checked={isSelected}
                        onCheckedChange={() => toggleEmpRow(emp.id)}
                      />
                    </TableCell>

                    {/* 1. Profile & Full Name */}
                    {isColVisible("profile") && (
                      <TableCell className="py-2.5">
                        <div className="flex items-center gap-2.5">
                          <ProfileAvatar
                            firstName={emp.firstName}
                            lastName={emp.lastName}
                            photoUrl={(emp as any).photoUrl}
                          />
                          <div className="flex flex-col min-w-0">
                            <span className="font-semibold text-sm text-foreground leading-tight truncate">
                              {fullName || "—"}
                            </span>
                            <span className="font-mono text-xs text-primary font-medium tracking-wide">
                              {emp.profileId}
                            </span>
                            {emp.archivedAt && (
                              <span className="mt-0.5 w-fit rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                                {ar ? "مؤرشف" : "Archived"}
                              </span>
                            )}
                          </div>
                        </div>
                      </TableCell>
                    )}

                    {/* 2. Employment Type & Works For / Company */}
                    {isColVisible("employmentType") && (
                      <TableCell className="py-2.5 whitespace-nowrap">
                        {isThirdParty ? (
                          <div className="flex flex-col gap-1">
                            <Badge
                              variant="secondary"
                              className="bg-purple-100 text-purple-800 border-purple-200 dark:bg-purple-950/60 dark:text-purple-300 font-bold px-2 py-0 text-xs w-fit shadow-2xs"
                            >
                              <span className="w-1.5 h-1.5 rounded-full bg-purple-600 inline-block mr-1 rtl:ml-1 rtl:mr-0" />
                              {ar ? "طرف ثالث" : "Third Party"}
                            </Badge>
                            <span
                              className="text-xs font-semibold text-foreground truncate max-w-[160px]"
                              title={emp.companyName || ""}
                            >
                              {emp.companyName || "—"}
                            </span>
                          </div>
                        ) : (
                          <div className="flex flex-col gap-1">
                            <Badge
                              variant="outline"
                              className="bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 font-bold px-2 py-0 text-xs w-fit shadow-2xs"
                            >
                              <span className="w-1.5 h-1.5 rounded-full bg-blue-600 inline-block mr-1 rtl:ml-1 rtl:mr-0" />
                              {ar ? "ساكن داخلي" : "Internal"}
                            </Badge>
                            <span
                              className="text-xs font-medium text-foreground truncate max-w-[160px]"
                              title={emp.companyName || ""}
                            >
                              {emp.companyName || (ar ? "الفندق" : "Hotel")}
                            </span>
                          </div>
                        )}
                      </TableCell>
                    )}

                    {/* 3. Job Title, Department & Level */}
                    {isColVisible("job") && (
                      <TableCell className="py-2.5">
                        <div className="flex flex-col gap-0.5 text-xs">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-semibold text-foreground text-sm leading-tight">
                              {jobTitle || "—"}
                            </span>
                            {emp.level && (
                              <Badge
                                variant="outline"
                                className="bg-status-low-bg text-status-low-text border-status-low-text/40 font-bold px-1.5 py-0 text-xs rounded-md"
                              >
                                {emp.level}
                              </Badge>
                            )}
                          </div>
                          {deptName && deptName !== "طرف ثالث" && (
                            <span
                              className="text-xs font-medium text-primary/90 truncate max-w-[160px]"
                              title={deptName}
                            >
                              {deptName}
                            </span>
                          )}
                          {emp.nationality && (
                            <span className="text-muted-foreground/70 text-xs">
                              {formatNationality(emp.nationality, ar)}{" "}
                              {emp.gender === "M"
                                ? ar
                                  ? "• ذكر"
                                  : "• Male"
                                : emp.gender === "F"
                                  ? ar
                                    ? "• أنثى"
                                    : "• Female"
                                  : ""}
                            </span>
                          )}
                        </div>
                      </TableCell>
                    )}

                    {/* 4. Contact & ID */}
                    {isColVisible("contact") && (
                      <TableCell className="py-2.5">
                        <div className="flex flex-col text-xs gap-0.5">
                          {emp.phone ? (
                            <span
                              className="font-mono text-foreground font-medium flex items-center gap-1"
                              dir="ltr"
                            >
                              <Phone className="w-3 h-3 text-muted-foreground" />
                              {emp.phone}
                            </span>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                          {emp.nationalId && (
                            <span className="font-mono text-xs text-muted-foreground flex items-center gap-1">
                              <CreditCard className="w-3 h-3 text-muted-foreground/70" />
                              {emp.nationalId}
                            </span>
                          )}
                        </div>
                      </TableCell>
                    )}

                    {/* 5. Dates: Hire Date & Contract End */}
                    {isColVisible("dates") && (
                      <TableCell className="py-2.5 text-xs whitespace-nowrap">
                        {isThirdParty ? (
                          <span className="text-muted-foreground/60 text-xs">
                            —
                          </span>
                        ) : (
                          <div className="flex flex-col gap-0.5">
                            {emp.dateOfBirth && (
                              <span className="text-muted-foreground text-xs">
                                <span>{ar ? "الميلاد: " : "DOB: "}</span>
                                <span className="text-foreground">
                                  {formatDate(emp.dateOfBirth)}
                                </span>
                              </span>
                            )}
                            {emp.hireDate && (
                              <span className="text-foreground">
                                <span className="text-muted-foreground text-xs">
                                  {ar ? "التعيين: " : "Hire: "}
                                </span>
                                {formatDate(emp.hireDate)}
                              </span>
                            )}
                            {emp.contractEndDate && (
                              <span className="text-status-low-text font-medium">
                                <span className="text-muted-foreground text-xs">
                                  {ar ? "انتهاء: " : "End: "}
                                </span>
                                {formatDate(emp.contractEndDate)}
                              </span>
                            )}
                            {!emp.hireDate && !emp.contractEndDate && (
                              <span className="text-muted-foreground">—</span>
                            )}
                          </div>
                        )}
                      </TableCell>
                    )}

                    {/* Granular Fallback Cells if user checked them specifically in ColumnChooser */}
                    {isColVisible("photo") && (
                      <TableCell className="pr-0">
                        <ProfileAvatar
                          firstName={emp.firstName}
                          lastName={emp.lastName}
                          photoUrl={(emp as any).photoUrl}
                        />
                      </TableCell>
                    )}
                    {isColVisible("code") && (
                      <TableCell className="font-mono text-sm font-medium text-primary">
                        {emp.profileId}
                      </TableCell>
                    )}
                    {isColVisible("firstName") && (
                      <TableCell className="font-medium whitespace-nowrap">
                        {ar
                          ? emp.firstNameAr || emp.firstName
                          : emp.firstName || "—"}
                      </TableCell>
                    )}
                    {isColVisible("secondName") && (
                      <TableCell className="font-medium whitespace-nowrap">
                        {ar
                          ? emp.lastNameAr || emp.lastName
                          : emp.lastName || "—"}
                      </TableCell>
                    )}
                    {isColVisible("thirdName") && (
                      <TableCell className="font-medium whitespace-nowrap">
                        {ar
                          ? emp.thirdNameAr || emp.thirdName
                          : emp.thirdName || "—"}
                      </TableCell>
                    )}
                    {isColVisible("fourthName") && (
                      <TableCell className="font-medium whitespace-nowrap">
                        {ar
                          ? emp.fourthNameAr || emp.fourthName
                          : emp.fourthName || "—"}
                      </TableCell>
                    )}
                    {isColVisible("nid") && (
                      <TableCell className="font-mono text-sm whitespace-nowrap">
                        {emp.nationalId}
                      </TableCell>
                    )}
                    {isColVisible("phone") && (
                      <TableCell
                        className="text-sm whitespace-nowrap"
                        dir="ltr"
                      >
                        {emp.phone || "—"}
                      </TableCell>
                    )}
                    {isColVisible("nationality") && (
                      <TableCell className="text-sm whitespace-nowrap">
                        {formatNationality(emp.nationality, ar) || "—"}
                      </TableCell>
                    )}
                    {isColVisible("gender") && (
                      <TableCell className="text-sm whitespace-nowrap">
                        {emp.gender === "M"
                          ? ar
                            ? "ذكر"
                            : "Male"
                          : emp.gender === "F"
                            ? ar
                              ? "أنثى"
                              : "Female"
                            : "—"}
                      </TableCell>
                    )}
                    {isColVisible("dept") && (
                      <TableCell className="whitespace-nowrap">
                        {isThirdParty ? (
                          <span className="text-muted-foreground/60 italic text-xs">
                            —
                          </span>
                        ) : deptName ? (
                          <Badge variant="outline" className="font-normal">
                            {deptName}
                          </Badge>
                        ) : (
                          "—"
                        )}
                      </TableCell>
                    )}
                    {isColVisible("title") && (
                      <TableCell className="text-sm whitespace-nowrap">
                        {jobTitle || "—"}
                      </TableCell>
                    )}
                    {isColVisible("level") && (
                      <TableCell className="text-xs whitespace-nowrap">
                        {isThirdParty ? (
                          <span className="text-muted-foreground/60 italic text-xs">
                            —
                          </span>
                        ) : emp.level ? (
                          <Badge
                            variant="outline"
                            className="bg-primary/10 text-primary border-primary/25 font-bold px-2 py-0.5"
                          >
                            {emp.level}
                          </Badge>
                        ) : (
                          <span className="text-muted-foreground/60 italic text-xs">
                            —
                          </span>
                        )}
                      </TableCell>
                    )}
                    {isColVisible("companyName") && (
                      <TableCell
                        className="text-xs whitespace-nowrap max-w-[160px] truncate"
                        title={emp.companyName || ""}
                      >
                        {emp.companyName ? (
                          <span className="font-medium text-foreground">
                            {emp.companyName}
                          </span>
                        ) : (
                          <span className="text-muted-foreground/60 italic text-xs">
                            {emp.employmentType === "INTERNAL"
                              ? ar
                                ? "الفندق"
                                : "Hotel"
                              : "—"}
                          </span>
                        )}
                      </TableCell>
                    )}
                    {isColVisible("dateOfBirth") && (
                      <TableCell className="text-sm whitespace-nowrap">
                        {formatDate(emp.dateOfBirth)}
                      </TableCell>
                    )}
                    {isColVisible("address") && (
                      <TableCell
                        className="text-sm whitespace-nowrap max-w-[200px] truncate"
                        title={emp.address}
                      >
                        {emp.address || "—"}
                      </TableCell>
                    )}
                    {isColVisible("hiredate") && (
                      <TableCell className="text-sm whitespace-nowrap">
                        {isThirdParty ? (
                          <span className="text-muted-foreground/60 italic text-xs">
                            —
                          </span>
                        ) : (
                          formatDate(emp.hireDate)
                        )}
                      </TableCell>
                    )}
                    {isColVisible("contractEndDate") && (
                      <TableCell className="text-sm whitespace-nowrap">
                        {!isThirdParty && emp.contractEndDate ? (
                          <span className="font-medium text-status-low-text bg-status-low-bg px-2 py-0.5 rounded border border-status-low-text/40 text-xs">
                            {formatDate(emp.contractEndDate)}
                          </span>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </TableCell>
                    )}

                    {/* Status */}
                    {isColVisible("status") && (
                      <TableCell className="py-2.5 whitespace-nowrap">
                        <StatusBadge status={emp.status} />
                        {emp.room?.roomId ? (
                          // Where the resident lives, and the room opens.
                          <Link
                            href={scoped(`/housing/rooms/${emp.room.roomId}`)}
                            className="mt-1 block text-[11px] font-medium text-primary hover:underline"
                          >
                            {ar
                              ? `غرفة ${emp.room.roomNumber}`
                              : `Room ${emp.room.roomNumber}`}
                          </Link>
                        ) : null}
                      </TableCell>
                    )}

                    {/* Actions */}
                    {isColVisible("actions") && (
                      <TableCell className="w-24 text-center sticky rtl:left-0 ltr:right-0 z-10 bg-card group-hover:bg-accent/40 border-s border-border">
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button
                              variant="outline"
                              size="sm"
                              className="h-7 px-2 text-xs gap-1 font-medium bg-background hover:bg-muted shadow-xs transition-colors"
                            >
                              {ar ? "إجراءات" : "Actions"}
                              <ChevronDown className="w-3 h-3 opacity-60" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent
                            align="end"
                            className="w-48 shadow-lg"
                          >
                            <DropdownMenuItem asChild>
                              <Link
                                href={scoped(`/profiles/${emp.id}`)}
                                className="cursor-pointer"
                              >
                                <Eye className="w-4 h-4 mr-2 rtl:ml-2 rtl:mr-0 text-blue-500" />
                                {ar ? "عرض التفاصيل" : "View Details"}
                              </Link>
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              onClick={() => {
                                setSelectedGatePassProfileId(emp.id);
                                setGatePassOpen(true);
                              }}
                              className="cursor-pointer font-medium text-status-approved-text"
                            >
                              <QrCode className="w-4 h-4 mr-2 rtl:ml-2 rtl:mr-0 text-status-approved-text" />
                              {ar ? "تصريح السكن (Gate Pass)" : "Gate QR Pass"}
                            </DropdownMenuItem>
                            <PermissionGate module="profiles" action="edit">
                              <DropdownMenuItem
                                onClick={() => setEditingProfile(emp)}
                                className="cursor-pointer"
                              >
                                <Pencil className="w-4 h-4 mr-2 rtl:ml-2 rtl:mr-0 text-status-low-text" />
                                {ar ? "تعديل" : "Edit"}
                              </DropdownMenuItem>
                            </PermissionGate>
                            <PermissionGate module="profiles" action="edit">
                              <DropdownMenuItem
                                onClick={() => handleTogglePortalAccess(emp)}
                                className="cursor-pointer"
                              >
                                <ShieldCheck className="w-4 h-4 mr-2 rtl:ml-2 rtl:mr-0 text-emerald-600" />
                                {portalAccounts[emp.profileId]?.hasAccount &&
                                portalAccounts[emp.profileId]?.isActive
                                  ? ar
                                    ? "تعطيل بوابة الساكن"
                                    : "Disable portal access"
                                  : ar
                                    ? "تفعيل بوابة الساكن"
                                    : "Enable portal access"}
                              </DropdownMenuItem>
                            </PermissionGate>
                            <PermissionGate module="profiles" action="edit">
                              <DropdownMenuItem
                                onClick={() => handleResetPassword(emp)}
                                className="cursor-pointer"
                              >
                                <Key className="w-4 h-4 mr-2 rtl:ml-2 rtl:mr-0 text-indigo-500" />
                                {ar
                                  ? "إعادة تعيين كلمة المرور"
                                  : "Reset Password"}
                              </DropdownMenuItem>
                            </PermissionGate>
                            <PermissionGate module="profiles" action="edit">
                              <DropdownMenuItem
                                onClick={() =>
                                  archiveProfile.mutate({
                                    id: emp.id,
                                    archived: Boolean(emp.archivedAt),
                                  })
                                }
                                className="cursor-pointer"
                              >
                                <Archive className="w-4 h-4 mr-2 rtl:ml-2 rtl:mr-0 text-amber-600" />
                                {emp.archivedAt
                                  ? ar
                                    ? "استعادة من الأرشيف"
                                    : "Restore from archive"
                                  : ar
                                    ? "أرشفة"
                                    : "Archive"}
                              </DropdownMenuItem>
                            </PermissionGate>
                            <PermissionGate module="profiles" action="delete">
                              <DropdownMenuItem
                                onClick={() => setDeleteTarget(emp.id)}
                                className="text-destructive font-medium cursor-pointer focus:text-destructive focus:bg-destructive/10"
                              >
                                <Trash2 className="w-4 h-4 mr-2 rtl:ml-2 rtl:mr-0 text-destructive" />
                                {ar ? "حذف" : "Delete"}
                              </DropdownMenuItem>
                            </PermissionGate>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </TableCell>
                    )}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
          {totalRecords > 0 && (
            <DataPagination
              total={totalRecords}
              pageSize={pageSize}
              onPageSizeChange={(size) => {
                setPageSize(size);
                setCurrentPage(1);
              }}
              currentPage={currentPage}
              onPageChange={setCurrentPage}
            />
          )}
        </div>
      )}

      {/* Add Dialog */}
      <ProfileDialog
        propertyId={activePropertyId}
        isOpen={isOpen}
        onOpenChange={setIsOpen}
        onSave={handleSave}
        isSaving={createMutation.isPending}
      />

      {/* Excel Import Dialog */}
      <ExcelImportDialog
        propertyId={
          typeof activePropertyId === "number" && activePropertyId > 0
            ? activePropertyId
            : 1
        }
        propertyName={activeProperty?.name}
        isOpen={importOpen}
        onClose={() => setImportOpen(false)}
        onImportSuccess={() => {
          invalidate();
        }}
      />

      {/* Edit Dialog */}
      {editingProfile && (
        <EditProfileDialog
          profile={editingProfile}
          propertyId={
            typeof activePropertyId === "number" && activePropertyId > 0
              ? activePropertyId
              : editingProfile.propertyId || 0
          }
          onClose={() => setEditingProfile(null)}
        />
      )}

      {/* Delete Confirm */}
      <AlertDialog
        open={!!deleteTarget}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              {isTargetHoused && (
                <AlertCircle className="w-5 h-5 text-destructive shrink-0" />
              )}
              {ar ? "حذف الملف الشخصي" : "Delete Profile"}
            </AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-3 pt-1 text-sm text-muted-foreground">
                {isTargetHoused ? (
                  <div className="p-3.5 rounded-xl bg-destructive/10 border border-destructive/20 text-destructive text-xs space-y-2">
                    <p className="font-bold text-sm flex items-center gap-1.5">
                      <AlertCircle className="w-4 h-4 shrink-0" />
                      {ar
                        ? "لا يمكن حذف هذا الملف الشخصي لأنه مقيم حالياً في السكن!"
                        : "Cannot delete this profile because they are currently residing in housing!"}
                    </p>
                    <p className="leading-relaxed">
                      {ar
                        ? `الساكن (${targetProfile?.firstName || ""} ${targetProfile?.lastName || ""}) مسكن حالياً في ${targetProfile?.currentRoom ? `الغرفة ${targetProfile.currentRoom}` : "غرفة سكنية"}. يجب إجراء تسجيل مغادرة (Check-out) أولاً قبل التمكن من حذف الملف الشخصي.`
                        : `Resident (${targetProfile?.firstName || ""} ${targetProfile?.lastName || ""}) is currently housed in ${targetProfile?.currentRoom ? `room ${targetProfile.currentRoom}` : "a room"}. You must check them out first before deleting.`}
                    </p>
                  </div>
                ) : (
                  <p>
                    {ar
                      ? `هل أنت متأكد من حذف الملف الشخصي للساكن (${targetProfile?.firstName || ""} ${targetProfile?.lastName || ""})؟ لا يمكن التراجع عن هذا الإجراء.`
                      : `Are you sure you want to delete profile (${targetProfile?.firstName || ""} ${targetProfile?.lastName || ""})? This action cannot be undone.`}
                  </p>
                )}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{ar ? "إغلاق" : "Close"}</AlertDialogCancel>
            {!isTargetHoused && (
              <AlertDialogAction
                onClick={() =>
                  deleteTarget && deleteMutation.mutate({ id: deleteTarget })
                }
                disabled={deleteMutation.isPending}
                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              >
                {deleteMutation.isPending
                  ? ar
                    ? "جاري الحذف..."
                    : "Deleting..."
                  : ar
                    ? "حذف"
                    : "Delete"}
              </AlertDialogAction>
            )}
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <GatePassModal
        profileId={selectedGatePassProfileId}
        isOpen={gatePassOpen}
        onClose={() => setGatePassOpen(false)}
        language={language}
      />
    </div>
  );
}
