import { useCallback } from "react";
import { toast } from "sonner";
import { useLanguage } from "@/context/LanguageContext";
import { useReadCompany } from "./company";
import { printDocumentHtml, type PrintDocument } from "./print-document";
import { showPrintPreview } from "./print-preview";

/** What one kind of paper holds; the heading is added when it is printed. */
export type PrintContent = Omit<PrintDocument, "ar" | "company">;

/** Open a document in the print preview, in the language of the screen. */
export function usePrintDocument() {
  const { language } = useLanguage();
  const ar = language === "ar";
  const readCompany = useReadCompany();
  return useCallback(
    async (build: (ar: boolean) => PrintContent | Promise<PrintContent>) => {
      try {
        const [company, content] = await Promise.all([
          readCompany(),
          build(ar),
        ]);
        showPrintPreview(printDocumentHtml({ ...content, ar, company }));
      } catch (err: any) {
        toast.error(
          err?.message ||
            (ar ? "تعذر تجهيز المستند" : "Could not prepare the document"),
        );
      }
    },
    [ar, readCompany],
  );
}
