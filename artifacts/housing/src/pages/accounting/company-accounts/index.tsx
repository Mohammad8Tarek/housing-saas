/**
 * Accounting · Company accounts.
 *
 * Who pays for their guests later, how much each one owes, and its statement.
 * A bill gets here from the front desk; the money is received here.
 */
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { pageName } from "@/config/page-names";
import { Button } from "@/components/ui/button";
import { EmptyState, TableShell } from "@/components/ui/data-table";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { StatusChip } from "@/components/ui/status-chip";
import { useLanguage } from "@/context/LanguageContext";
import { usePermission } from "@/hooks/use-permission";
import { apiGet, money, useActivePropertyId } from "../shared";
import { LoadError, headClass, totalClass } from "../statements/parts";
import { AccountDetail } from "./account-detail";
import { AccountForm } from "./account-form";
import { KINDS, clientName, type Client } from "./shared";

export default function CompanyAccountsPage() {
  const { language } = useLanguage();
  const ar = language === "ar";
  const { can } = usePermission();
  const propertyId = useActivePropertyId();
  // The aged debts list links here with the account it showed.
  const [openId, setOpenId] = useState<number | null>(
    () => Number(new URLSearchParams(window.location.search).get("id")) || null,
  );
  const [adding, setAdding] = useState(false);
  const [search, setSearch] = useState("");
  const list = useQuery({
    queryKey: ["client-accounts", propertyId],
    queryFn: () =>
      apiGet<{ data: Client[] }>("/api/client-accounts", propertyId),
    enabled: Boolean(propertyId),
    retry: false,
  });
  const clients = list.data?.data;
  const rows = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return (clients ?? []).filter((client) =>
      `${client.code} ${client.nameAr} ${client.nameEn} ${client.phone}`
        .toLowerCase()
        .includes(needle),
    );
  }, [clients, search]);
  const sum = (key: "balance" | "overdue") =>
    rows.reduce((total, row) => total + row[key], 0);
  const canAdd = can("accounting", "manage_accounts");

  return (
    <div className="space-y-5 p-4 md:p-6">
      <PageHeader
        breadcrumb={ar ? "المالية" : "Finance"}
        title={pageName("companyAccounts", ar)}
        subtitle={
          ar
            ? "اللي بيدفعوا حساب نزلائهم بعد المغادرة: الرصيد وحد الائتمان والدفعات."
            : "Who pays for their guests after they leave: balance, credit limit and payments."
        }
        actions={
          canAdd &&
          !openId &&
          propertyId && (
            <Button
              size="sm"
              className="gap-1.5"
              onClick={() => setAdding(true)}
            >
              <Plus className="h-4 w-4" />
              {ar ? "حساب جديد" : "New account"}
            </Button>
          )
        }
      />
      {!propertyId ? (
        <p className="rounded-xl border border-border bg-card p-6 text-sm text-muted-foreground">
          {ar ? "اختر فندقاً أولاً." : "Select a property first."}
        </p>
      ) : openId ? (
        <AccountDetail
          key={openId}
          ar={ar}
          propertyId={propertyId}
          id={openId}
          onBack={() => setOpenId(null)}
        />
      ) : list.isError ? (
        <LoadError error={list.error} />
      ) : (
        <TableShell
          loading={list.isLoading}
          isEmpty={rows.length === 0}
          toolbar={
            <Input
              aria-label={ar ? "بحث" : "Search"}
              placeholder={
                ar ? "الاسم أو الكود أو الهاتف" : "Name, code or phone"
              }
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-9 max-w-xs"
            />
          }
          empty={
            <EmptyState
              title={ar ? "لا توجد حسابات شركات" : "No company accounts"}
              description={
                ar
                  ? "افتح حساب لكل شركة أو وكيل بيدفع عن نزلائه بعدين."
                  : "Open one for each company or agent that pays for its guests later."
              }
            />
          }
        >
          <table className="w-full text-[13px]">
            <thead className={headClass}>
              <tr>
                <th className="p-3 text-start">{ar ? "الكود" : "Code"}</th>
                <th className="p-3 text-start">{ar ? "الاسم" : "Name"}</th>
                <th className="p-3 text-start">{ar ? "النوع" : "Type"}</th>
                <th className="p-3 text-end">{ar ? "الرصيد" : "Balance"}</th>
                <th className="p-3 text-end">{ar ? "متأخر" : "Overdue"}</th>
                <th className="p-3 text-end">
                  {ar ? "حد الائتمان" : "Credit limit"}
                </th>
                <th className="p-3 text-start">{ar ? "الحالة" : "Status"}</th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {rows.map((row) => (
                <tr key={row.id} className="border-t border-border">
                  <td className="p-3 font-mono">{row.code}</td>
                  <td className="p-3">
                    <button
                      type="button"
                      className="text-start text-primary hover:underline"
                      onClick={() => setOpenId(row.id)}
                    >
                      {clientName(row, ar)}
                    </button>
                  </td>
                  <td className="p-3">{KINDS[row.kind]?.[ar ? "ar" : "en"]}</td>
                  <td className="p-3 text-end">{money(row.balance)}</td>
                  <td
                    className={`p-3 text-end ${row.overdue ? "text-status-rejected-text" : ""}`}
                  >
                    {money(row.overdue)}
                  </td>
                  <td className="p-3 text-end">
                    {row.creditLimit === null
                      ? ar
                        ? "بدون حد"
                        : "No limit"
                      : money(row.creditLimit)}
                  </td>
                  <td className="p-3">
                    <StatusChip
                      status={row.status}
                      label={
                        row.status === "active"
                          ? ar
                            ? "نشط"
                            : "Active"
                          : ar
                            ? "موقوف"
                            : "Inactive"
                      }
                    />
                  </td>
                </tr>
              ))}
              <tr className={totalClass}>
                <td className="p-3" colSpan={3}>
                  {ar ? "الإجمالي" : "Total"}
                </td>
                <td className="p-3 text-end">{money(sum("balance"))}</td>
                <td className="p-3 text-end">{money(sum("overdue"))}</td>
                <td colSpan={2} />
              </tr>
            </tbody>
          </table>
        </TableShell>
      )}
      {adding && (
        <AccountForm
          ar={ar}
          propertyId={propertyId}
          client={null}
          onClose={() => setAdding(false)}
        />
      )}
    </div>
  );
}
