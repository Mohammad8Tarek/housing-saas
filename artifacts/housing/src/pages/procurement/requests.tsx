/**
 * Procurement · Purchase requests.
 *
 * The screen a department actually uses: raise a request with its lines, send it
 * for approval, and — once approved — turn it into a purchase order for a
 * supplier. The approval buttons only appear for someone who holds
 * `procurement.approve`, and the server refuses self-approval as well.
 */
import { pageName } from "@/config/page-names";
import { useMemo, useState } from "react";
import { Link } from "wouter";
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  ClipboardList,
  CheckCircle2,
  Download,
  PackageCheck,
  Wallet,
  Plus,
  RefreshCw,
  Search,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { EmptyState, TableShell } from "@/components/ui/data-table";
import { DataPagination } from "@/components/DataPagination";
import { useDebounce } from "@/hooks/use-debounce";
import { usePager } from "@/hooks/use-pager";
import { KpiCard } from "@/components/ui/kpi-card";
import { PageHeader } from "@/components/ui/page-header";
import { StatusChip } from "@/components/ui/status-chip";
import {
  REQUEST_STATUS_LABELS,
  procurementStatusLabel,
  StoreItemSelect,
  useStoreItems,
} from "./shared";
import { useLanguage } from "@/context/LanguageContext";
import { useProperty } from "@/context/PropertyContext";
import { usePermission } from "@/hooks/use-permission";
import { getApiBaseUrl } from "@/lib/api-origin";
import { formatDate } from "@/lib/date-utils";
import {
  apiGet,
  apiSend,
  money,
  StatusBadge,
  useActivePropertyId,
  useCostCenters,
  useSuppliers,
} from "./shared";

type RequestRow = {
  id: number;
  requestNumber: string | null;
  title: string;
  department: string;
  costCenterId: number | null;
  costCenterName: string | null;
  status: string;
  priority: string;
  neededByDate: string;
  currency: string;
  totalAmount: string;
  requestedByName: string;
  approvedByName: string;
  approvedAt: string | null;
  createdAt: string;
};

type RequestLine = {
  id?: number;
  description: string;
  unit: string;
  quantity: string;
  unitPrice: string;
  storeItemId: string;
};

type RequestDetail = RequestRow & {
  notes: string;
  rejectionReason: string;
  items: Array<{
    id: number;
    description: string;
    unit: string;
    quantity: string;
    unitPrice: string;
    lineTotal: string;
    storeItemId: number | null;
  }>;
  order: {
    id: number;
    orderNumber: string | null;
    status: string;
    supplierName: string | null;
  } | null;
};

const emptyLine: RequestLine = {
  description: "",
  unit: "pcs",
  quantity: "1",
  unitPrice: "0",
  storeItemId: "",
};

export default function PurchaseRequestsPage() {
  const { language } = useLanguage();
  const ar = language === "ar";
  const { propertySlug } = useProperty() as { propertySlug?: string };
  const propertyId = useActivePropertyId();
  const { can } = usePermission();
  const queryClient = useQueryClient();

  const [status, setStatus] = useState("all");
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebounce(search.trim(), 300);
  const { page, setPage, pageSize, setPageSize } = usePager([
    debouncedSearch,
    status,
  ]);
  const [creating, setCreating] = useState(false);
  // null = a new request, an id = correcting a draft or rejected one.
  const [editingId, setEditingId] = useState<number | null>(null);
  const [detailFor, setDetailFor] = useState<number | null>(null);
  const [convertFor, setConvertFor] = useState<RequestRow | null>(null);
  const [convertSupplierId, setConvertSupplierId] = useState<string>("");
  // الضريبة on the order is a rate, not a flat amount: typing 14 on a 900 line
  // used to add 14.00 and produce 914.00 instead of 1,026.00. The field now
  // says percentage, and the amount it works out is shown beside it.
  const [convertTax, setConvertTax] = useState<string>("14");

  const [title, setTitle] = useState("");
  const [department, setDepartment] = useState("");
  const [costCenterId, setCostCenterId] = useState<string>("");
  const [priority, setPriority] = useState("normal");
  const [neededByDate, setNeededByDate] = useState("");
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<RequestLine[]>([{ ...emptyLine }]);
  const storeItems =
    useStoreItems(creating && can("inventory", "view")).data?.data ?? [];
  const patchLine = (index: number, patch: Partial<RequestLine>) =>
    setLines((prev) =>
      prev.map((line, i) => (i === index ? { ...line, ...patch } : line)),
    );

  const listKey = [
    "/api/procurement/requests",
    propertyId,
    status,
    debouncedSearch,
    page,
    pageSize,
  ];
  const requests = useQuery({
    queryKey: listKey,
    queryFn: () =>
      apiGet<{
        success: boolean;
        data: RequestRow[];
        pagination: { total: number };
      }>(
        `/api/procurement/requests?page=${page}&limit=${pageSize}&status=${status}&search=${encodeURIComponent(
          debouncedSearch,
        )}`,
        propertyId,
      ),
    enabled: !!propertyId,
    placeholderData: keepPreviousData,
    staleTime: 20_000,
    retry: false,
  });

  const summary = useQuery({
    queryKey: ["/api/procurement/summary", propertyId],
    queryFn: () =>
      apiGet<{
        success: boolean;
        data: {
          requests: { pendingApprovals: number; approvedNotOrdered: number };
          orders: { openOrders: number; committedValue: number };
          invoices: { unpaidValue: number };
        };
      }>("/api/procurement/summary", propertyId),
    enabled: !!propertyId,
    staleTime: 20_000,
    retry: false,
  });

  // الإدارة is stored on the request and the spend report groups by it, so free
  // text splits one department into three in the report ("Maintenance",
  // "الصيانة", "maint"). Pick from the hotel's own department list instead, and
  // keep free text only for a property that has no departments yet. A user
  // without hr.view gets a 403 here, which leaves the list empty and falls back
  // to the text box rather than blocking the form.
  const departments = useQuery({
    queryKey: ["/api/hr/departments", propertyId],
    queryFn: () =>
      apiGet<{
        success: boolean;
        data: Array<{
          id: number;
          code: string;
          nameAr: string;
          nameEn: string;
        }>;
      }>("/api/hr/departments", propertyId),
    enabled: !!propertyId,
    staleTime: 60_000,
    retry: false,
  });
  const departmentOptions = departments.data?.data ?? [];
  const costCenters = useCostCenters(propertyId);
  const suppliers = useSuppliers(propertyId);

  const detail = useQuery({
    queryKey: ["/api/procurement/requests/detail", detailFor],
    queryFn: () =>
      apiGet<{ success: boolean; data: RequestDetail }>(
        `/api/procurement/requests/${detailFor}`,
        propertyId,
      ),
    enabled: !!detailFor && !!propertyId,
    retry: false,
  });

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ["/api/procurement"] });
    queryClient.invalidateQueries({ queryKey: ["/api/suppliers"] });
    // Refetch what this page is showing, the way the refresh button does:
    // approving a request left its row on "بانتظار الاعتماد" with the approve
    // buttons still there until a reload.
    void requests.refetch();
    if (detailFor) void detail.refetch();
  };

  const createMutation = useMutation({
    mutationFn: () =>
      apiSend(
        editingId
          ? `/api/procurement/requests/${editingId}`
          : "/api/procurement/requests",
        editingId ? "PATCH" : "POST",
        {
          title,
          department: department || null,
          costCenterId: costCenterId ? Number(costCenterId) : null,
          priority,
          neededByDate: neededByDate || null,
          notes: notes || null,
          items: lines
            .filter((l) => l.description.trim())
            .map((l) => ({
              description: l.description,
              unit: l.unit || "pcs",
              quantity: Number(l.quantity || 0),
              unitPrice: Number(l.unitPrice || 0),
              storeItemId: Number(l.storeItemId) || null,
            })),
        },
        propertyId,
      ),
    onSuccess: () => {
      toast.success(
        editingId
          ? ar
            ? "تم تحديث الطلب"
            : "Request updated"
          : ar
            ? "تم حفظ الطلب"
            : "Request saved",
      );
      setCreating(false);
      setEditingId(null);
      setTitle("");
      setLines([{ ...emptyLine }]);
      setNotes("");
      setNeededByDate("");
      setCostCenterId("");
      setDepartment("");
      refresh();
    },
    onError: (err: any) =>
      toast.error(err?.message || (ar ? "فشل حفظ الطلب" : "Failed to save")),
  });

  const action = (id: number, path: string, body?: unknown) =>
    apiSend(
      `/api/procurement/requests/${id}/${path}`,
      "POST",
      body ?? {},
      propertyId,
    );

  const submitMutation = useMutation({
    mutationFn: (id: number) => action(id, "submit"),
    onSuccess: () => {
      toast.success(ar ? "تم إرسال الطلب للاعتماد" : "Sent for approval");
      refresh();
    },
    onError: (err: any) =>
      toast.error(err?.message || (ar ? "تعذر الإرسال" : "Failed to submit")),
  });

  const approveMutation = useMutation({
    mutationFn: (id: number) => action(id, "approve"),
    onSuccess: () => {
      toast.success(ar ? "تم اعتماد الطلب" : "Request approved");
      refresh();
    },
    onError: (err: any) =>
      toast.error(err?.message || (ar ? "تعذر الاعتماد" : "Failed to approve")),
  });

  const rejectMutation = useMutation({
    mutationFn: (id: number) => action(id, "reject", { reason: "" }),
    onSuccess: () => {
      toast.success(ar ? "تم رفض الطلب" : "Request rejected");
      refresh();
    },
    onError: (err: any) =>
      toast.error(err?.message || (ar ? "تعذر الرفض" : "Failed to reject")),
  });

  const convertSubtotal = Number((convertFor as any)?.totalAmount ?? 0);
  const convertTaxAmount =
    Math.round(convertSubtotal * (Number(convertTax || 0) / 100) * 100) / 100;

  const convertMutation = useMutation({
    mutationFn: () =>
      apiSend(
        `/api/procurement/requests/${convertFor?.id}/convert`,
        "POST",
        {
          supplierId: Number(convertSupplierId),
          taxAmount: convertTaxAmount,
        },
        propertyId,
      ),
    onSuccess: () => {
      toast.success(ar ? "تم إنشاء أمر الشراء" : "Purchase order created");
      setConvertFor(null);
      setConvertSupplierId("");
      setConvertTax("0");
      refresh();
    },
    onError: (err: any) =>
      toast.error(
        err?.message || (ar ? "تعذر إنشاء الأمر" : "Failed to create order"),
      ),
  });

  const rows = requests.data?.data ?? [];
  const total = requests.data?.pagination?.total ?? rows.length;
  const canApprove = can("procurement", "approve");

  const downloadCsv = async (path: string, filename: string) => {
    const url = propertyId
      ? `${getApiBaseUrl()}${path}${path.includes("?") ? "&" : "?"}propertyId=${propertyId}`
      : `${getApiBaseUrl()}${path}`;
    const response = await fetch(url, { credentials: "include" });
    if (!response.ok) {
      toast.error(ar ? "فشل التنزيل" : "Download failed");
      return;
    }
    const blob = await response.blob();
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = objectUrl;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(objectUrl);
  };
  const canCreate = can("procurement", "create");
  const canEdit = can("procurement", "edit");

  const lineTotal = useMemo(
    () =>
      lines.reduce(
        (acc, l) => acc + Number(l.quantity || 0) * Number(l.unitPrice || 0),
        0,
      ),
    [lines],
  );

  return (
    <div className="p-4 md:p-6 space-y-5">
      <PageHeader
        breadcrumb={ar ? "سلسلة التوريد" : "Supply chain"}
        title={pageName("purchaseRequests", ar)}
        subtitle={
          ar
            ? "من الطلب إلى الاعتماد إلى أمر الشراء، وكلها مرتبطة بالمورد والفندق."
            : "From request to approval to purchase order, linked to the property."
        }
        actions={
          <>
            <Button variant="outline" size="sm" onClick={() => refresh()}>
              <RefreshCw className="h-4 w-4 me-2" />
              {ar ? "تحديث" : "Refresh"}
            </Button>
            {can("procurement", "export") && (
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  downloadCsv(
                    "/api/procurement/requests/export.csv",
                    `purchase-requests-${new Date().toISOString().slice(0, 10)}.csv`,
                  )
                }
              >
                <Download className="h-4 w-4 me-2" />
                {ar ? "تصدير" : "Export"}
              </Button>
            )}
            {canCreate && (
              <Button size="sm" onClick={() => setCreating(true)}>
                <Plus className="h-4 w-4 me-2" />
                {ar ? "طلب جديد" : "New request"}
              </Button>
            )}
          </>
        }
      />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          label={ar ? "بانتظار الاعتماد" : "Awaiting approval"}
          value={String(summary.data?.data?.requests?.pendingApprovals ?? 0)}
          icon={ClipboardList}
          tone="gold"
        />
        <KpiCard
          label={ar ? "معتمد بدون أمر" : "Approved, no order"}
          value={String(summary.data?.data?.requests?.approvedNotOrdered ?? 0)}
          icon={CheckCircle2}
        />
        <KpiCard
          label={ar ? "أوامر مفتوحة" : "Open orders"}
          value={String(summary.data?.data?.orders?.openOrders ?? 0)}
          icon={PackageCheck}
        />
        <KpiCard
          label={ar ? "التزامات" : "Committed"}
          value={money(summary.data?.data?.orders?.committedValue ?? 0)}
          icon={Wallet}
        />
      </div>

      <TableShell
        toolbar={
          <>
            <div className="relative">
              <Search className="absolute start-3 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={
                  ar ? "ابحث برقم الطلب أو العنوان" : "Search number or title"
                }
                className="ps-9 w-64"
              />
            </div>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              className="h-9 rounded-md border border-border bg-card px-3 text-[12.5px] text-muted-foreground"
            >
              <option value="all">{ar ? "كل الحالات" : "All statuses"}</option>
              <option value="draft">{ar ? "مسودة" : "Draft"}</option>
              <option value="submitted">
                {ar ? "بانتظار الاعتماد" : "Submitted"}
              </option>
              <option value="approved">{ar ? "معتمد" : "Approved"}</option>
              <option value="converted">
                {ar ? "تحول لأمر" : "Converted"}
              </option>
              <option value="rejected">{ar ? "مرفوض" : "Rejected"}</option>
            </select>
            <span className="ms-auto text-xs text-muted-foreground">
              {total} {ar ? "سطر" : "rows"}
            </span>
          </>
        }
        loading={requests.isLoading}
        isEmpty={rows.length === 0}
        footer={
          <DataPagination
            total={total}
            pageSize={pageSize}
            currentPage={page}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
          />
        }
        skeletonRows={6}
        empty={
          <EmptyState
            title={ar ? "لا توجد طلبات بعد" : "No requests yet"}
            description={
              ar
                ? "أنشئ طلباً من الإدارة المعنية، ثم أرسله للاعتماد ليصبح أمر شراء."
                : "Raise one from the department that needs it, send it for approval, and it becomes a purchase order."
            }
          />
        }
      >
        <table className="w-full table-fixed text-[13px]">
          <thead className="bg-muted/60 text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="p-3 text-start w-32">{ar ? "الرقم" : "Number"}</th>
              <th className="p-3 text-start">{ar ? "العنوان" : "Title"}</th>
              <th className="p-3 text-start w-32">{ar ? "الإدارة" : "Dept"}</th>
              <th className="p-3 text-start w-32">
                {ar ? "مركز التكلفة" : "Cost centre"}
              </th>
              <th className="p-3 text-end w-28">{ar ? "الإجمالي" : "Total"}</th>
              <th className="p-3 text-start w-36">
                {ar ? "الحالة" : "Status"}
              </th>
              <th className="p-3 text-start w-56">
                {ar ? "إجراءات" : "Actions"}
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr
                key={row.id}
                className="border-t border-border/70 hover:bg-muted/40"
              >
                <td className="p-3 font-mono text-xs">
                  <Link
                    href={`/${propertySlug || "all"}/procurement/requests/${row.id}`}
                    className="text-primary hover:underline"
                  >
                    {row.requestNumber ?? `#${row.id}`}
                  </Link>
                </td>
                <td className="p-3">
                  <button
                    className="text-start hover:underline"
                    onClick={() => setDetailFor(row.id)}
                  >
                    {row.title}
                  </button>
                  <div className="text-xs text-muted-foreground">
                    {row.requestedByName} ·{" "}
                    {row.createdAt ? formatDate(row.createdAt) : ""}
                  </div>
                </td>
                <td className="p-3 truncate">{row.department || "—"}</td>
                <td className="p-3 truncate">{row.costCenterName || "—"}</td>
                <td className="p-3 text-end tabular-nums">
                  {money(row.totalAmount, row.currency)}
                </td>
                <td className="p-3">
                  <StatusChip
                    status={row.status}
                    label={procurementStatusLabel(
                      REQUEST_STATUS_LABELS,
                      row.status,
                      ar,
                    )}
                  />
                </td>
                <td className="p-3">
                  <div className="flex flex-wrap gap-1">
                    {canEdit &&
                      (row.status === "draft" || row.status === "rejected") && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={async () => {
                            // The list row has no lines, so the record is read
                            // once before the dialog opens: an edit that lost
                            // the lines would be worse than no edit.
                            const res = await apiGet<{
                              data: RequestDetail;
                            }>(
                              `/api/procurement/requests/${row.id}`,
                              propertyId,
                            );
                            const detail = res.data;
                            setEditingId(row.id);
                            setTitle(detail.title);
                            setDepartment(detail.department ?? "");
                            setCostCenterId(
                              detail.costCenterId
                                ? String(detail.costCenterId)
                                : "",
                            );
                            setPriority(detail.priority ?? "normal");
                            setNeededByDate(detail.neededByDate ?? "");
                            setNotes(detail.notes ?? "");
                            setLines(
                              (detail.items ?? []).map((item) => ({
                                id: item.id,
                                description: item.description,
                                unit: item.unit,
                                quantity: String(item.quantity),
                                unitPrice: String(item.unitPrice),
                                storeItemId: String(item.storeItemId ?? ""),
                              })),
                            );
                            setCreating(true);
                          }}
                        >
                          {ar ? "تعديل" : "Edit"}
                        </Button>
                      )}
                    {canEdit && row.status === "draft" && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => submitMutation.mutate(row.id)}
                      >
                        {ar ? "إرسال" : "Submit"}
                      </Button>
                    )}
                    {canApprove && row.status === "submitted" && (
                      <>
                        <Button
                          size="sm"
                          onClick={() => approveMutation.mutate(row.id)}
                        >
                          {ar ? "اعتماد" : "Approve"}
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => rejectMutation.mutate(row.id)}
                        >
                          {ar ? "رفض" : "Reject"}
                        </Button>
                      </>
                    )}
                    {canEdit && row.status === "approved" && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setConvertFor(row)}
                      >
                        {ar ? "أمر شراء" : "Make order"}
                      </Button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableShell>

      {/* Create */}
      <Dialog
        open={creating}
        onOpenChange={(v) => {
          setCreating(v);
          if (!v) setEditingId(null);
        }}
      >
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>
              {editingId
                ? ar
                  ? "تعديل طلب الشراء"
                  : "Edit purchase request"
                : ar
                  ? "طلب شراء جديد"
                  : "New purchase request"}
            </DialogTitle>
            <DialogDescription>
              {ar
                ? "أضف الأصناف، ثم أرسل الطلب للاعتماد."
                : "Add the lines, then send it for approval."}
            </DialogDescription>
          </DialogHeader>

          <div className="grid grid-cols-2 gap-3">
            <div className="col-span-2">
              <Label>{ar ? "العنوان" : "Title"}</Label>
              <Input value={title} onChange={(e) => setTitle(e.target.value)} />
            </div>
            <div>
              <Label>{ar ? "الإدارة" : "Department"}</Label>
              {departmentOptions.length > 0 ? (
                <select
                  value={department}
                  onChange={(e) => setDepartment(e.target.value)}
                  className="w-full h-9 rounded-md border bg-background px-3 text-sm"
                >
                  <option value="">{ar ? "اختر الإدارة" : "Select"}</option>
                  {departmentOptions.map((d) => (
                    <option
                      key={d.id}
                      value={ar && d.nameAr ? d.nameAr : d.nameEn || d.nameAr}
                    >
                      {ar && d.nameAr ? d.nameAr : d.nameEn || d.nameAr}
                    </option>
                  ))}
                </select>
              ) : (
                <>
                  <Input
                    value={department}
                    onChange={(e) => setDepartment(e.target.value)}
                    placeholder={ar ? "مثال: الصيانة" : "e.g. Maintenance"}
                  />
                  <p className="text-xs text-muted-foreground mt-1">
                    {ar
                      ? "لا توجد إدارات معرّفة بعد. أضفها من الموارد البشرية ← الإدارات ليظهر هنا اختيار بدل الكتابة."
                      : "No departments are defined yet. Add them in HR → Departments to pick from here instead of typing."}
                  </p>
                </>
              )}
            </div>
            <div>
              <Label>{ar ? "مركز التكلفة" : "Cost centre"}</Label>
              <select
                value={costCenterId}
                onChange={(e) => setCostCenterId(e.target.value)}
                className="w-full h-9 rounded-md border bg-background px-3 text-sm"
              >
                <option value="">{ar ? "بدون" : "None"}</option>
                {(costCenters.data?.data ?? []).map((cc) => (
                  <option key={cc.id} value={cc.id}>
                    {cc.code} — {ar && cc.nameAr ? cc.nameAr : cc.name}
                  </option>
                ))}
              </select>
              {(costCenters.data?.data ?? []).length === 0 && (
                <p className="text-xs text-muted-foreground mt-1">
                  {ar
                    ? "لا توجد مراكز تكلفة بعد. أضفها من سلسلة التوريد ← مراكز التكلفة ليظهر هنا اختيار."
                    : "No cost centres yet. Add them in Supply chain → Cost centres to pick one here."}
                </p>
              )}
            </div>
            <div>
              <Label>{ar ? "الأولوية" : "Priority"}</Label>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value)}
                className="w-full h-9 rounded-md border bg-background px-3 text-sm"
              >
                <option value="low">{ar ? "منخفضة" : "Low"}</option>
                <option value="normal">{ar ? "عادية" : "Normal"}</option>
                <option value="high">{ar ? "عالية" : "High"}</option>
                <option value="urgent">{ar ? "عاجلة" : "Urgent"}</option>
              </select>
            </div>
            <div>
              <Label>{ar ? "مطلوب قبل" : "Needed by"}</Label>
              <Input
                type="date"
                value={neededByDate}
                onChange={(e) => setNeededByDate(e.target.value)}
              />
            </div>
          </div>

          <div className="space-y-2 mt-3">
            <div className="flex items-center justify-between">
              <Label>{ar ? "الأصناف" : "Lines"}</Label>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setLines((prev) => [...prev, { ...emptyLine }])}
              >
                <Plus className="h-4 w-4 me-1" />
                {ar ? "صنف" : "Line"}
              </Button>
            </div>
            {lines.map((line, index) => (
              <div key={index} className="grid grid-cols-12 gap-2 items-center">
                {storeItems.length > 0 ? (
                  <StoreItemSelect
                    className="col-span-3"
                    ar={ar}
                    options={storeItems}
                    value={line.storeItemId}
                    onChange={(id) => {
                      const item = storeItems.find((i) => String(i.id) === id);
                      patchLine(index, {
                        storeItemId: id,
                        ...(item && {
                          description:
                            ar && item.nameAr ? item.nameAr : item.name,
                          unit: item.unit,
                          unitPrice: String(Number(item.unitCost)),
                        }),
                      });
                    }}
                  />
                ) : (
                  // The picker used to vanish when the property had no store
                  // items, leaving no column and no reason. Show the column and
                  // say where items come from.
                  <select
                    className="col-span-3 h-9 w-full rounded-md border border-input bg-muted px-2 text-xs"
                    disabled
                    aria-label={ar ? "صنف المخزن" : "Store item"}
                  >
                    <option>
                      {ar
                        ? "لا توجد أصناف — أضفها من المخزون ← الأصناف"
                        : "No items yet - add them in Inventory -> Items"}
                    </option>
                  </select>
                )}
                <Input
                  className="col-span-3"
                  placeholder={ar ? "الوصف" : "Description"}
                  value={line.description}
                  onChange={(e) =>
                    setLines((prev) =>
                      prev.map((l, i) =>
                        i === index ? { ...l, description: e.target.value } : l,
                      ),
                    )
                  }
                />
                <Input
                  className="col-span-1 px-1"
                  placeholder={ar ? "الوحدة" : "Unit"}
                  value={line.unit}
                  onChange={(e) =>
                    setLines((prev) =>
                      prev.map((l, i) =>
                        i === index ? { ...l, unit: e.target.value } : l,
                      ),
                    )
                  }
                />
                <Input
                  className="col-span-2"
                  type="number"
                  min="0"
                  step="0.01"
                  value={line.quantity}
                  onChange={(e) =>
                    setLines((prev) =>
                      prev.map((l, i) =>
                        i === index ? { ...l, quantity: e.target.value } : l,
                      ),
                    )
                  }
                />
                <Input
                  className="col-span-2"
                  type="number"
                  min="0"
                  step="0.01"
                  value={line.unitPrice}
                  onChange={(e) =>
                    setLines((prev) =>
                      prev.map((l, i) =>
                        i === index ? { ...l, unitPrice: e.target.value } : l,
                      ),
                    )
                  }
                />
                <div className="col-span-1 text-xs text-muted-foreground text-end">
                  {(
                    Number(line.quantity || 0) * Number(line.unitPrice || 0)
                  ).toFixed(2)}
                </div>
              </div>
            ))}
            <p className="text-sm font-semibold text-end">
              {ar ? "الإجمالي" : "Total"}: {money(lineTotal)}
            </p>
          </div>

          <div>
            <Label>{ar ? "ملاحظات" : "Notes"}</Label>
            <Input value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>

          <div className="flex justify-end gap-2 mt-2">
            <Button variant="outline" onClick={() => setCreating(false)}>
              {ar ? "إلغاء" : "Cancel"}
            </Button>
            <Button
              onClick={() => createMutation.mutate()}
              disabled={!title.trim() || createMutation.isPending}
            >
              {ar ? "حفظ" : "Save"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Convert to purchase order */}
      <Dialog
        open={!!convertFor}
        onOpenChange={(open) => !open && setConvertFor(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {ar ? "تحويل إلى أمر شراء" : "Turn into a purchase order"}
            </DialogTitle>
            <DialogDescription>
              {convertFor?.requestNumber} — {convertFor?.title}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <Label>{ar ? "المورد" : "Supplier"}</Label>
              <select
                value={convertSupplierId}
                onChange={(e) => setConvertSupplierId(e.target.value)}
                className="w-full h-9 rounded-md border bg-background px-3 text-sm"
              >
                <option value="">
                  {ar ? "اختر مورداً" : "Choose a supplier"}
                </option>
                {(suppliers.data?.data ?? []).map((supplier) => (
                  <option key={supplier.id} value={supplier.id}>
                    {supplier.code} — {supplier.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label>{ar ? "الضريبة (%)" : "Tax (%)"}</Label>
              <Input
                type="number"
                min="0"
                step="0.01"
                value={convertTax}
                onChange={(e) => setConvertTax(e.target.value)}
              />
              <p className="text-xs text-muted-foreground mt-1">
                {ar
                  ? `قبل الضريبة ${money(convertSubtotal)} — الضريبة ${money(convertTaxAmount)}`
                  : `Subtotal ${money(convertSubtotal)} - tax ${money(convertTaxAmount)}`}
              </p>
            </div>
          </div>
          <div className="flex justify-end gap-2 mt-2">
            <Button variant="outline" onClick={() => setConvertFor(null)}>
              {ar ? "إلغاء" : "Cancel"}
            </Button>
            <Button
              onClick={() => convertMutation.mutate()}
              disabled={!convertSupplierId || convertMutation.isPending}
            >
              {ar ? "إنشاء الأمر" : "Create order"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Detail */}
      <Dialog
        open={!!detailFor}
        onOpenChange={(open) => !open && setDetailFor(null)}
      >
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              {detail.data?.data?.requestNumber ?? ""} —{" "}
              {detail.data?.data?.title ?? ""}
            </DialogTitle>
            <DialogDescription>
              {detail.data?.data?.requestedByName}{" "}
              {detail.data?.data?.approvedByName
                ? `· ${ar ? "اعتمدها" : "approved by"} ${detail.data.data.approvedByName}`
                : ""}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              {detail.data?.data?.status && (
                <StatusBadge status={detail.data.data.status} ar={ar} />
              )}
              {detail.data?.data?.order && (
                <span className="text-xs text-muted-foreground">
                  {ar ? "أمر الشراء" : "Order"}:{" "}
                  {detail.data.data.order.orderNumber} (
                  {detail.data.data.order.supplierName})
                </span>
              )}
            </div>
            <table className="w-full text-sm">
              <thead className="text-xs text-muted-foreground">
                <tr>
                  <th className="text-start p-2">
                    {ar ? "الوصف" : "Description"}
                  </th>
                  <th className="text-end p-2">{ar ? "الكمية" : "Qty"}</th>
                  <th className="text-end p-2">{ar ? "السعر" : "Unit"}</th>
                  <th className="text-end p-2">{ar ? "الإجمالي" : "Line"}</th>
                </tr>
              </thead>
              <tbody>
                {(detail.data?.data?.items ?? []).map((item) => (
                  <tr key={item.id} className="border-t">
                    <td className="p-2">{item.description}</td>
                    <td className="p-2 text-end tabular-nums">
                      {Number(item.quantity)} {item.unit}
                    </td>
                    <td className="p-2 text-end tabular-nums">
                      {money(item.unitPrice)}
                    </td>
                    <td className="p-2 text-end tabular-nums">
                      {money(item.lineTotal)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {detail.data?.data?.rejectionReason ? (
              <p className="text-sm text-status-rejected-text">
                {ar ? "سبب الرفض" : "Rejection"}:{" "}
                {detail.data.data.rejectionReason}
              </p>
            ) : null}
            {detail.data?.data?.notes ? (
              <p className="text-sm text-muted-foreground">
                {detail.data.data.notes}
              </p>
            ) : null}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
