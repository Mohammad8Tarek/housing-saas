import { Link } from "wouter";
import { Compass, LayoutDashboard } from "lucide-react";
import { useLanguage } from "@/context/LanguageContext";
import { useProperty } from "@/context/PropertyContext";

export default function NotFound() {
  const { language } = useLanguage();
  const ar = language === "ar";
  const { buildNavHref } = useProperty();
  const dashboardHref = buildNavHref("/dashboard");

  return (
    <div className="flex min-h-[70vh] w-full items-center justify-center px-4 py-10">
      <div className="w-full max-w-lg rounded-3xl border border-border/60 bg-card/80 p-8 text-center shadow-xl backdrop-blur-xl">
        <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10">
          <Compass className="h-7 w-7 text-primary" />
        </div>

        <p className="text-5xl font-extrabold tracking-tight text-foreground">
          404
        </p>

        <h1 className="mt-3 text-lg font-semibold text-foreground">
          {ar ? "الصفحة غير موجودة" : "Page not found"}
        </h1>

        <p className="mt-2 text-sm text-muted-foreground">
          {ar
            ? "الرابط الذي فتحته غير صحيح أو تم نقل الصفحة. يمكنك الرجوع إلى لوحة القيادة والمتابعة من هناك."
            : "This link is wrong or the page has moved. Head back to the dashboard and carry on from there."}
        </p>

        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <Link
            href={dashboardHref}
            className="inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground shadow-sm transition hover:opacity-90"
          >
            <LayoutDashboard className="h-4 w-4" />
            {ar ? "العودة إلى لوحة القيادة" : "Back to dashboard"}
          </Link>

          <button
            type="button"
            onClick={() => window.history.back()}
            className="inline-flex items-center gap-2 rounded-xl border border-border px-5 py-2.5 text-sm font-medium text-foreground transition hover:bg-muted"
          >
            {ar ? "رجوع" : "Go back"}
          </button>
        </div>

        <p className="mt-6 text-xs font-semibold tracking-wide text-muted-foreground">
          BedOps
        </p>
      </div>
    </div>
  );
}
