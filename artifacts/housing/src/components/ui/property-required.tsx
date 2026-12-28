/**
 * A record page opened while the switcher is on "all properties".
 *
 * The API is property-scoped, so a request without a property answers 400 and
 * the page would otherwise say "not found" - which reads as though the record
 * had been deleted. Say what is actually true: pick a hotel.
 */
import { Building2 } from "lucide-react";
import { useLanguage } from "@/context/LanguageContext";

export function PropertyRequired() {
  const { language } = useLanguage();
  const ar = language === "ar";
  return (
    <div className="flex flex-col items-center justify-center gap-3 p-10 text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-muted">
        <Building2 className="h-6 w-6 text-muted-foreground" />
      </div>
      <p className="text-sm font-medium">
        {ar ? "اختر فندقاً أولاً" : "Choose a property first"}
      </p>
      <p className="max-w-md text-xs text-muted-foreground">
        {ar
          ? "هذه الشاشة تخص سجلات فندق واحد. اختر الفندق من الأعلى لعرض السجل."
          : "This screen shows one property's records. Pick the property at the top to open the record."}
      </p>
    </div>
  );
}
