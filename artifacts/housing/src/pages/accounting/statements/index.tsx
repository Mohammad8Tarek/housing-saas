/**
 * Accounting · Statements and year end.
 *
 * One account's movements, the balance sheet, who owes and who is owed, where
 * the books started, and closing the year. Each tab reads its own figures.
 */
import { useState } from "react";
import { pageName } from "@/config/page-names";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { useLanguage } from "@/context/LanguageContext";
import { useActivePropertyId } from "../shared";
import { AccountStatement } from "./account-statement";
import { AgedDebts } from "./aged-debts";
import { BalanceSheet } from "./balance-sheet";
import { OpeningBalances } from "./opening-balances";
import { YearEnd } from "./year-end";

const TABS = [
  { key: "statement", ar: "كشف حساب", en: "Account statement" },
  { key: "sheet", ar: "الميزانية العمومية", en: "Balance sheet" },
  { key: "aging", ar: "أعمار الديون", en: "Aged debts" },
  { key: "opening", ar: "الأرصدة الافتتاحية", en: "Opening balances" },
  { key: "year", ar: "إقفال السنة", en: "Year end" },
] as const;

export default function FinancialStatementsPage() {
  const { language } = useLanguage();
  const ar = language === "ar";
  const propertyId = useActivePropertyId();
  const [tab, setTab] = useState<(typeof TABS)[number]["key"]>("statement");
  const props = { ar, propertyId };

  return (
    <div className="space-y-5 p-4 md:p-6">
      <PageHeader
        breadcrumb={ar ? "المالية" : "Finance"}
        title={pageName("financialStatements", ar)}
        subtitle={
          ar
            ? "كل الأرقام هنا من القيود المرحّلة فقط، والمسودات لا تدخل."
            : "Every figure here comes from posted entries; drafts are left out."
        }
      />
      <div className="flex flex-wrap gap-2">
        {TABS.map((item) => (
          <Button
            key={item.key}
            size="sm"
            aria-pressed={tab === item.key}
            variant={tab === item.key ? "default" : "outline"}
            onClick={() => setTab(item.key)}
          >
            {ar ? item.ar : item.en}
          </Button>
        ))}
      </div>
      {!propertyId ? (
        <p className="rounded-xl border border-border bg-card p-6 text-sm text-muted-foreground">
          {ar ? "اختر فندقاً أولاً." : "Select a property first."}
        </p>
      ) : (
        <>
          {tab === "statement" && <AccountStatement {...props} />}
          {tab === "sheet" && <BalanceSheet {...props} />}
          {tab === "aging" && <AgedDebts {...props} />}
          {tab === "opening" && <OpeningBalances {...props} />}
          {tab === "year" && <YearEnd {...props} />}
        </>
      )}
    </div>
  );
}
