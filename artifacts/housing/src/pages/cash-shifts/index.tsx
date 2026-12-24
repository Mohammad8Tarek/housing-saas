/**
 * Cash shifts: the drawer of whoever takes money, from the float to the count,
 * and every drawer for whoever reads the accounts.
 */
import { useState } from "react";
import { pageName } from "@/config/page-names";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { useLanguage } from "@/context/LanguageContext";
import { usePermission } from "@/hooks/use-permission";
import { useActivePropertyId } from "../accounting/shared";
import { AllShifts } from "./all-shifts";
import { MyShift } from "./my-shift";

export default function CashShiftsPage() {
  const { language } = useLanguage();
  const ar = language === "ar";
  const { can } = usePermission();
  const propertyId = useActivePropertyId();
  const seesAll = can("accounting", "view");
  const [tab, setTab] = useState<"mine" | "all">("mine");
  const props = { ar, propertyId };

  return (
    <div className="space-y-5 p-4 md:p-6">
      <PageHeader
        breadcrumb={ar ? "المالية" : "Finance"}
        title={pageName("cashShifts", ar)}
        subtitle={
          ar
            ? "العهدة أول الوردية، والعد في آخرها، والفرق بينهم بيتسجل في الحسابات."
            : "The float at the start, the count at the end, and any difference goes to the books."
        }
      />
      {seesAll && (
        <div className="flex flex-wrap gap-2">
          {(["mine", "all"] as const).map((key) => (
            <Button
              key={key}
              size="sm"
              aria-pressed={tab === key}
              variant={tab === key ? "default" : "outline"}
              onClick={() => setTab(key)}
            >
              {key === "mine"
                ? ar
                  ? "ورديتي"
                  : "My shift"
                : ar
                  ? "كل الورديات"
                  : "All shifts"}
            </Button>
          ))}
        </div>
      )}
      {!propertyId ? (
        <p className="rounded-xl border border-border bg-card p-6 text-sm text-muted-foreground">
          {ar ? "اختر فندقاً أولاً." : "Select a property first."}
        </p>
      ) : tab === "all" && seesAll ? (
        <AllShifts {...props} />
      ) : (
        <MyShift {...props} />
      )}
    </div>
  );
}
