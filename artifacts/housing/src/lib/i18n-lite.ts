/**
 * Language helpers for text rendered outside a component that already knows
 * the interface language (shared UI primitives, hooks, and toasts).
 *
 * The document language is set by the language provider and read back here, so
 * these strings follow the same switch as everything else.
 */
export function uiIsArabic(): boolean {
  return (
    typeof document !== "undefined" && document.documentElement.lang === "ar"
  );
}

/** The Arabic string when the interface is Arabic, otherwise the English one. */
export function t(en: string, ar: string): string {
  return uiIsArabic() ? ar : en;
}
