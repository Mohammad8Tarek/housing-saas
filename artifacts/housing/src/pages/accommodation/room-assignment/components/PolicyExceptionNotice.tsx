import { Button } from "@/components/ui/button";
import { CheckCircle2, ShieldAlert } from "lucide-react";
import type { PolicyCheckResult } from "../types";

/** Policy Compliance & Exception Notice (above the submit button) */
export function PolicyExceptionNotice({
  ar,
  policyCheck,
  policyOverride,
  policyOverrideReason,
  policyApprovedBy,
  onOpenExceptionModal,
}: {
  ar: boolean;
  policyCheck: PolicyCheckResult;
  policyOverride: boolean;
  policyOverrideReason: string;
  policyApprovedBy: string;
  onOpenExceptionModal: () => void;
}) {
  return (
    <div
      className={`p-4 rounded-xl border-2 space-y-3 transition-all ${
        policyOverride
          ? "bg-status-approved-text/10 border-status-approved-text/30 text-emerald-950"
          : "bg-status-low-text/10 border-status-low-text/30 text-amber-950"
      }`}
    >
      <div className="flex items-start justify-between gap-3 flex-wrap sm:flex-nowrap">
        <div className="flex items-start gap-2.5">
          {policyOverride ? (
            <CheckCircle2 className="w-5 h-5 text-status-approved-text shrink-0 mt-0.5" />
          ) : (
            <ShieldAlert className="w-5 h-5 text-status-low-text shrink-0 mt-0.5" />
          )}
          <div>
            <span className="font-bold text-sm block">
              {policyOverride
                ? ar
                  ? "تم اعتماد الاستثناء الإداري للسياسة"
                  : "Policy Exception Approved"
                : ar
                  ? "تنبيه: التسكين يتعارض مع سياسات السكن المعتمدة"
                  : "Notice: Allocation Conflicts with Housing Policy"}
            </span>
            <ul className="text-xs list-disc list-inside mt-1 space-y-1">
              {policyCheck.violations.map((v, idx) => (
                <li
                  key={idx}
                  className="font-medium text-amber-900 dark:text-amber-300"
                >
                  {ar ? v.messageAr : v.messageEn}
                </li>
              ))}
            </ul>
            {policyOverride && policyOverrideReason && (
              <p className="text-xs mt-2 text-status-approved-text bg-emerald-100/60 p-2 rounded-md font-medium">
                <strong>{ar ? "سبب الاستثناء:" : "Reason:"}</strong>{" "}
                {policyOverrideReason}
                {policyApprovedBy &&
                  ` — ${ar ? "المعتمد:" : "Approved by:"} ${policyApprovedBy}`}
              </p>
            )}
          </div>
        </div>

        <Button
          type="button"
          variant={policyOverride ? "outline" : "default"}
          size="sm"
          onClick={onOpenExceptionModal}
          className={`text-xs shrink-0 ${
            policyOverride
              ? "border-status-approved-text/40 text-status-approved-text hover:bg-status-approved-bg"
              : "bg-status-low-text hover:bg-status-low-text/90 text-background"
          }`}
        >
          <ShieldAlert className="w-3.5 h-3.5 mr-1 rtl:ml-1 rtl:mr-0" />
          {policyOverride
            ? ar
              ? "تعديل الاستثناء"
              : "Edit Exception"
            : ar
              ? "طلب اعتماد استثناء"
              : "Approve Exception"}
        </Button>
      </div>
    </div>
  );
}
