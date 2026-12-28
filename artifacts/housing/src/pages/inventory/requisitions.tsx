/**
 * Inventory · Store requisitions.
 *
 * A department asks the store for what it needs, someone else approves, and
 * only then does the store hand it over. Issuing takes every line out of stock
 * at once, or none of them.
 */
import { useState } from "react";
import { keepPreviousData, useMutation, useQuery } from "@tanstack/react-query";
import { Plus, RefreshCw, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { pageName } from "@/config/page-names";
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
import { PageHeader } from "@/components/ui/page-header";
import { StatusChip } from "@/components/ui/status-chip";
import { DataPagination } from "@/components/DataPagination";
import { useDebounce } from "@/hooks/use-debounce";
import { usePager } from "@/hooks/use-pager";
import { usePermission } from "@/hooks/use-permission";
import { useLanguage } from "@/context/LanguageContext";
import { formatDate } from "@/lib/date-utils";
import {
  apiGet,
  apiSend,
  errorText,
  refusedByBooks,
  shortUnit,
  useActivePropertyId,
  useCostCenters,
  type LedgerAnswer,
  type StoreItem,
  type StoreLocation,
} from "./shared";

type Requisition = {
  id: number;
  requisitionNumber: string | null;
  department: string;
  costCenterId: number | null;
  costCenterName: string | null;
  status: string;
  notes: string;
  requestedByName: string;
  approvedByName: string;
  createdAt: string;
};

type RequisitionDetail = Requisition & {
  rejectionReason: string;
  items: Array<{
    id: number;
    itemId: number;
    itemCode: string;
    itemName: string;
    itemNameAr: string;
    unit: string;
    locationId: number;
    locationName: string;
    locationNameAr: string | null;
    quantity: string;
    issuedQuantity: string;
  }>;
  approvals: Array<{
    id: number;
    action: string;
    actorName: string;
    note: string;
    createdAt: string;
  }>;
};

type Line = { itemId: string; locationId: string; quantity: string };

const STATUS: Record<string, { ar: string; en: string }> = {
  draft: { ar: "مسودة", en: "Draft" },
  submitted: { ar: "بانتظار الاعتماد", en: "Awaiting approval" },
  approved: { ar: "معتمد، بانتظار الصرف", en: "Approved, to issue" },
  rejected: { ar: "مرفوض", en: "Rejected" },
  issued: { ar: "تم الصرف", en: "Issued" },
};
const STEP: Record<string, { ar: string; en: string }> = {
  submitted: { ar: "أرسل الطلب", en: "Sent for approval" },
  approved: { ar: "اعتمد الطلب", en: "Approved" },
  rejected: { ar: "رفض الطلب", en: "Rejected" },
  issued: { ar: "صرف الأصناف", en: "Issued the items" },
};
const word = (
  words: Record<string, { ar: string; en: string }>,
  key: string,
  ar: boolean,
) => words[key]?.[ar ? "ar" : "en"] ?? key;

const emptyLine: Line = { itemId: "", locationId: "", quantity: "1" };

const selectClass =
  "h-9 w-full rounded-md border border-input bg-background px-2 text-sm";

export default function StoreRequisitionsPage() {
  const { language } = useLanguage();
  const ar = language === "ar";
  const propertyId = useActivePropertyId();
  const { can } = usePermission();

  const canCreate = can("inventory", "create");
  // Editing and approving share a permission; the server still refuses anyone
  // approving a requisition they raised themselves.
  const canEdit = can("inventory", "edit");
  const canIssue = can("inventory", "issue");

  const [status, setStatus] = useState("all");
  const [search, setSearch] = useState("");
  const term = useDebounce(search.trim(), 300);
  const { page, setPage, pageSize, setPageSize } = usePager([term, status]);

  const [detailFor, setDetailFor] = useState<number | null>(null);
  const [rejecting, setRejecting] = useState<Requisition | null>(null);
  const [reason, setReason] = useState("");

  // null = closed, 0 = a new requisition, an id = correcting that one.
  const [editing, setEditing] = useState<number | null>(null);
  const [department, setDepartment] = useState("");
  const [costCenterId, setCostCenterId] = useState("");
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<Line[]>([{ ...emptyLine }]);

  const requisitions = useQuery({
    queryKey: [
      "/api/inventory/requisitions",
      propertyId,
      status,
      term,
      page,
      pageSize,
    ],
    queryFn: () =>
      apiGet<{ data: Requisition[]; pagination: { total: number } }>(
        `/api/inventory/requisitions?page=${page}&limit=${pageSize}&status=${status}&search=${encodeURIComponent(term)}`,
        propertyId,
      ),
    enabled: !!propertyId,
    placeholderData: keepPreviousData,
    staleTime: 15_000,
    retry: false,
  });
  const readOne = (id: number) =>
    apiGet<{ data: RequisitionDetail }>(
      `/api/inventory/requisitions/${id}`,
      propertyId,
    );
  const detail = useQuery({
    queryKey: ["/api/inventory/requisitions", "one", propertyId, detailFor],
    queryFn: () => readOne(detailFor!),
    enabled: !!propertyId && !!detailFor,
    retry: false,
  });
  const items = useQuery({
    queryKey: ["/api/inventory/items", "options", propertyId],
    queryFn: () =>
      apiGet<{ data: StoreItem[] }>(
        "/api/inventory/items?status=active",
        propertyId,
      ),
    enabled: !!propertyId && editing !== null,
    staleTime: 60_000,
    retry: false,
  });
  const locations = useQuery({
    queryKey: ["/api/inventory/locations", propertyId],
    queryFn: () =>
      apiGet<{ data: StoreLocation[] }>("/api/inventory/locations", propertyId),
    enabled: !!propertyId && editing !== null,
    staleTime: 60_000,
    retry: false,
  });
  const costCenters = useCostCenters(propertyId);

  const itemList = items.data?.data ?? [];
  const locationList = locations.data?.data ?? [];
  const rows = requisitions.data?.data ?? [];
  const total = requisitions.data?.pagination?.total ?? rows.length;
  const one = detail.data?.data;

  const patchLine = (index: number, patch: Partial<Line>) =>
    setLines((prev) =>
      prev.map((line, i) => (i === index ? { ...line, ...patch } : line)),
    );

  const openNew = () => {
    setDepartment("");
    setCostCenterId("");
    setNotes("");
    setLines([{ ...emptyLine }]);
    setEditing(0);
  };

  const openEdit = async (id: number) => {
    try {
      // The list row has no lines, and saving without them would lose them.
      const { data } = await readOne(id);
      setDepartment(data.department);
      setCostCenterId(String(data.costCenterId ?? ""));
      setNotes(data.notes ?? "");
      setLines(
        data.items.map((item) => ({
          itemId: String(item.itemId),
          locationId: String(item.locationId),
          quantity: String(Number(item.quantity)),
        })),
      );
      setEditing(id);
    } catch (err) {
      toast.error(
        errorText(err, ar, ar ? "تعذر فتح الطلب" : "Could not open it"),
      );
    }
  };

  const ready =
    department.trim() !== "" &&
    lines.length > 0 &&
    lines.every(
      (line) => line.itemId && line.locationId && Number(line.quantity) > 0,
    );

  const save = useMutation({
    mutationFn: () =>
      apiSend(
        editing
          ? `/api/inventory/requisitions/${editing}`
          : "/api/inventory/requisitions",
        editing ? "PATCH" : "POST",
        {
          department: department.trim(),
          costCenterId: Number(costCenterId) || null,
          notes: notes.trim(),
          lines: lines.map((line) => ({
            itemId: Number(line.itemId),
            locationId: Number(line.locationId),
            quantity: Number(line.quantity),
          })),
        },
        propertyId,
      ),
    onSuccess: () => {
      toast.success(ar ? "تم حفظ الطلب" : "Requisition saved");
      setEditing(null);
    },
    onError: (err) =>
      toast.error(
        errorText(err, ar, ar ? "تعذر حفظ الطلب" : "Could not save it"),
      ),
  });

  const DONE: Record<string, [string, string]> = {
    submit: ["تم إرسال الطلب للاعتماد", "Sent for approval"],
    approve: ["تم اعتماد الطلب", "Requisition approved"],
    reject: ["تم رفض الطلب", "Requisition rejected"],
    issue: ["تم صرف الأصناف من المخزن", "Items issued from the store"],
  };
  const act = useMutation({
    mutationFn: (input: { id: number; step: string; body?: object }) =>
      apiSend<LedgerAnswer>(
        `/api/inventory/requisitions/${input.id}/${input.step}`,
        "POST",
        input.body ?? {},
        propertyId,
      ),
    onSuccess: (res, input) => {
      toast.success(DONE[input.step][ar ? 0 : 1]);
      const refused = refusedByBooks(res, ar);
      if (refused) toast.warning(refused);
      setRejecting(null);
      setReason("");
    },
    onError: (err) =>
      toast.error(
        errorText(err, ar, ar ? "تعذر تنفيذ الخطوة" : "That did not work"),
      ),
  });

  return (
    <div className="space-y-5">
      <PageHeader
        breadcrumb={ar ? "سلسلة التوريد / المخزن" : "Supply Chain / Inventory"}
        title={pageName("storeRequisitions", ar)}
        subtitle={
          ar
            ? "الإدارة تطلب، وشخص آخر يعتمد، والمخزن يصرف."
            : "A department asks, someone else approves, and the store issues."
        }
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => requisitions.refetch()}
              disabled={requisitions.isFetching}
            >
              <RefreshCw className="me-2 h-4 w-4" />
              {ar ? "تحديث" : "Refresh"}
            </Button>
            {canCreate && (
              <Button size="sm" onClick={openNew}>
                <Plus className="me-2 h-4 w-4" />
                {ar ? "طلب صرف جديد" : "New requisition"}
              </Button>
            )}
          </>
        }
      />

      <TableShell
        toolbar={
          <>
            <div className="relative">
              <Search className="absolute start-3 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={
                  ar
                    ? "ابحث بالرقم أو الإدارة"
                    : "Search by number or department"
                }
                className="w-64 ps-9"
              />
            </div>
            <select
              aria-label={ar ? "الحالة" : "Status"}
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              className="h-9 rounded-md border border-border bg-card px-3 text-[12.5px] text-muted-foreground"
            >
              <option value="all">{ar ? "كل الحالات" : "All statuses"}</option>
              {Object.keys(STATUS).map((key) => (
                <option key={key} value={key}>
                  {word(STATUS, key, ar)}
                </option>
              ))}
            </select>
          </>
        }
        loading={requisitions.isLoading}
        isEmpty={rows.length === 0}
        skeletonRows={6}
        footer={
          <DataPagination
            total={total}
            pageSize={pageSize}
            currentPage={page}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
          />
        }
        empty={
          <EmptyState
            title={ar ? "لا توجد طلبات صرف" : "No requisitions"}
            description={
              ar
                ? "ابدأ بطلب من الإدارة التي تحتاج الأصناف، ثم أرسله للاعتماد."
                : "Start one for the department that needs the items, then send it for approval."
            }
          />
        }
      >
        <table className="w-full text-[13px]">
          <thead className="bg-muted/60 text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="px-4 py-2 text-start">{ar ? "الرقم" : "No."}</th>
              <th className="px-4 py-2 text-start">
                {ar ? "الإدارة" : "Department"}
              </th>
              <th className="px-4 py-2 text-start">
                {ar ? "مركز التكلفة" : "Cost centre"}
              </th>
              <th className="px-4 py-2 text-start">
                {ar ? "الطالب" : "Raised by"}
              </th>
              <th className="px-4 py-2 text-start">
                {ar ? "الحالة" : "Status"}
              </th>
              <th className="px-4 py-2 text-start">
                {ar ? "إجراءات" : "Actions"}
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const open = row.status === "draft" || row.status === "rejected";
              return (
                <tr key={row.id} className="border-t">
                  <td className="px-4 py-2 font-mono text-xs">
                    <button
                      type="button"
                      className="text-primary hover:underline"
                      onClick={() => setDetailFor(row.id)}
                    >
                      {row.requisitionNumber ?? `#${row.id}`}
                    </button>
                  </td>
                  <td className="px-4 py-2">{row.department}</td>
                  <td className="px-4 py-2">{row.costCenterName || "-"}</td>
                  <td className="px-4 py-2 text-xs">
                    {row.requestedByName}
                    <div className="text-muted-foreground">
                      {formatDate(row.createdAt)}
                    </div>
                  </td>
                  <td className="px-4 py-2">
                    <StatusChip
                      status={row.status === "issued" ? "paid" : row.status}
                      label={word(STATUS, row.status, ar)}
                    />
                  </td>
                  <td className="px-4 py-2">
                    <div className="flex flex-wrap gap-1">
                      {open && canEdit && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => void openEdit(row.id)}
                        >
                          {ar ? "تعديل" : "Edit"}
                        </Button>
                      )}
                      {open && canCreate && (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={act.isPending}
                          onClick={() =>
                            act.mutate({ id: row.id, step: "submit" })
                          }
                        >
                          {ar ? "إرسال للاعتماد" : "Send for approval"}
                        </Button>
                      )}
                      {row.status === "submitted" && canEdit && (
                        <>
                          <Button
                            size="sm"
                            disabled={act.isPending}
                            onClick={() =>
                              act.mutate({ id: row.id, step: "approve" })
                            }
                          >
                            {ar ? "اعتماد" : "Approve"}
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => setRejecting(row)}
                          >
                            {ar ? "رفض" : "Reject"}
                          </Button>
                        </>
                      )}
                      {row.status === "approved" && canIssue && (
                        <Button
                          size="sm"
                          disabled={act.isPending}
                          onClick={() =>
                            act.mutate({ id: row.id, step: "issue" })
                          }
                        >
                          {ar ? "صرف" : "Issue"}
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </TableShell>

      <Dialog
        open={editing !== null}
        onOpenChange={(open) => !open && setEditing(null)}
      >
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>
              {editing
                ? ar
                  ? "تعديل طلب الصرف"
                  : "Edit requisition"
                : ar
                  ? "طلب صرف جديد"
                  : "New requisition"}
            </DialogTitle>
            <DialogDescription>
              {ar
                ? "الحفظ لا يخصم من المخزن. الخصم يتم عند الصرف بعد الاعتماد."
                : "Saving takes nothing out of the store. Issuing does, once approved."}
            </DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <Label>{ar ? "الإدارة" : "Department"}</Label>
              <Input
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
              />
            </div>
            <div>
              <Label>{ar ? "مركز التكلفة" : "Cost centre"}</Label>
              <select
                value={costCenterId}
                onChange={(e) => setCostCenterId(e.target.value)}
                className={selectClass}
              >
                <option value="">-</option>
                {(costCenters.data?.data ?? []).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code} · {ar && c.nameAr ? c.nameAr : c.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label>{ar ? "الأصناف" : "Items"}</Label>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setLines((prev) => [...prev, { ...emptyLine }])}
              >
                <Plus className="me-1 h-4 w-4" />
                {ar ? "صنف" : "Item"}
              </Button>
            </div>
            {lines.map((line, index) => {
              const chosen = itemList.find((i) => String(i.id) === line.itemId);
              return (
                <div
                  key={index}
                  className="grid grid-cols-12 items-center gap-2"
                >
                  <select
                    aria-label={ar ? "الصنف" : "Item"}
                    className={`${selectClass} col-span-5`}
                    value={line.itemId}
                    onChange={(e) => {
                      const item = itemList.find(
                        (i) => String(i.id) === e.target.value,
                      );
                      patchLine(index, {
                        itemId: e.target.value,
                        ...(item?.defaultLocationId && {
                          locationId: String(item.defaultLocationId),
                        }),
                      });
                    }}
                  >
                    <option value="">
                      {ar ? "اختر صنفاً" : "Choose an item"}
                    </option>
                    {itemList.map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.code} · {ar && i.nameAr ? i.nameAr : i.name}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label={ar ? "المخزن" : "Store"}
                    className={`${selectClass} col-span-3`}
                    value={line.locationId}
                    onChange={(e) =>
                      patchLine(index, { locationId: e.target.value })
                    }
                  >
                    <option value="">{ar ? "المخزن" : "Store"}</option>
                    {locationList.map((l) => (
                      <option key={l.id} value={l.id}>
                        {ar && l.nameAr ? l.nameAr : l.name}
                      </option>
                    ))}
                  </select>
                  <Input
                    aria-label={ar ? "الكمية" : "Quantity"}
                    className="col-span-2"
                    inputMode="decimal"
                    value={line.quantity}
                    onChange={(e) =>
                      patchLine(index, { quantity: e.target.value })
                    }
                  />
                  <span className="col-span-1 text-xs text-muted-foreground">
                    {chosen?.unit}
                  </span>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="col-span-1"
                    aria-label={ar ? "حذف الصنف" : "Remove item"}
                    disabled={lines.length === 1}
                    onClick={() =>
                      setLines((prev) => prev.filter((_, i) => i !== index))
                    }
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              );
            })}
          </div>
          <div>
            <Label>{ar ? "ملاحظات" : "Notes"}</Label>
            <Input value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setEditing(null)}>
              {ar ? "إلغاء" : "Cancel"}
            </Button>
            <Button
              onClick={() => save.mutate()}
              disabled={!ready || save.isPending}
            >
              {ar ? "حفظ" : "Save"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog
        open={rejecting !== null}
        onOpenChange={(open) => !open && setRejecting(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {ar ? "رفض طلب الصرف" : "Reject the requisition"}{" "}
              {rejecting?.requisitionNumber}
            </DialogTitle>
            <DialogDescription>
              {ar
                ? "السبب يظهر لصاحب الطلب ليعدله ويرسله من جديد."
                : "The reason is shown to whoever raised it, so they can correct it and send it again."}
            </DialogDescription>
          </DialogHeader>
          <div>
            <Label>{ar ? "السبب" : "Reason"}</Label>
            <Input value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setRejecting(null)}>
              {ar ? "إلغاء" : "Cancel"}
            </Button>
            <Button
              variant="destructive"
              disabled={!reason.trim() || act.isPending}
              onClick={() =>
                rejecting &&
                act.mutate({
                  id: rejecting.id,
                  step: "reject",
                  body: { reason: reason.trim() },
                })
              }
            >
              {ar ? "رفض" : "Reject"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog
        open={detailFor !== null}
        onOpenChange={(open) => !open && setDetailFor(null)}
      >
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              {ar ? "طلب صرف" : "Requisition"} {one?.requisitionNumber}
            </DialogTitle>
            <DialogDescription>
              {one
                ? `${one.department} · ${word(STATUS, one.status, ar)}`
                : detail.isError
                  ? ar
                    ? "تعذر تحميل الطلب"
                    : "Could not load it"
                  : ar
                    ? "جارٍ التحميل"
                    : "Loading"}
            </DialogDescription>
          </DialogHeader>
          {one && (
            <div className="space-y-4 text-sm">
              <table className="w-full">
                <thead className="text-xs text-muted-foreground">
                  <tr>
                    <th className="p-2 text-start">{ar ? "الصنف" : "Item"}</th>
                    <th className="p-2 text-start">
                      {ar ? "المخزن" : "Store"}
                    </th>
                    <th className="p-2 text-end">
                      {ar ? "المطلوب" : "Asked for"}
                    </th>
                    <th className="p-2 text-end">
                      {ar ? "المنصرف" : "Issued"}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {one.items.map((item) => (
                    <tr key={item.id} className="border-t">
                      <td className="p-2">
                        {ar && item.itemNameAr
                          ? item.itemNameAr
                          : item.itemName}
                        <div className="text-xs text-muted-foreground">
                          {item.itemCode}
                        </div>
                      </td>
                      <td className="p-2">
                        {ar && item.locationNameAr
                          ? item.locationNameAr
                          : item.locationName}
                      </td>
                      <td className="p-2 text-end tabular-nums">
                        {Number(item.quantity)} {shortUnit(item.unit, ar)}
                      </td>
                      <td className="p-2 text-end tabular-nums">
                        {Number(item.issuedQuantity)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {one.rejectionReason && (
                <p className="text-status-rejected-text">
                  {ar ? "سبب الرفض" : "Rejected because"}: {one.rejectionReason}
                </p>
              )}
              {one.notes && (
                <p className="text-muted-foreground">{one.notes}</p>
              )}
              <ul className="space-y-1 border-t pt-3 text-xs">
                {one.approvals.map((step) => (
                  <li key={step.id}>
                    {formatDate(step.createdAt)} · {step.actorName} ·{" "}
                    {word(STEP, step.action, ar)}
                    {step.note ? `: ${step.note}` : ""}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
