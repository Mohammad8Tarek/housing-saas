import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { useAuth } from "@/context/AuthContext";
import { useLanguage } from "@/context/LanguageContext";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Database, Trash2 } from "lucide-react";

type OrphanSchema = { schemaName: string; tableCount: number };

/**
 * Tenant schemas left behind by deleted properties.
 *
 * Deleting a property removes its row and keeps its schema, so these pile up
 * invisibly. Purging one is destructive and deliberately manual: the admin has
 * to type the schema name back before the drop is sent, and the server checks
 * the same things again (system admin, no property owns it, name matches).
 */
export function OrphanSchemasSection() {
  const { isSystemAdmin } = useAuth();
  const { language } = useLanguage();
  const ar = language === "ar";

  const [schemas, setSchemas] = useState<OrphanSchema[]>([]);
  const [loading, setLoading] = useState(false);
  const [target, setTarget] = useState<OrphanSchema | null>(null);
  const [typed, setTyped] = useState("");
  const [purging, setPurging] = useState(false);

  const load = useCallback(async () => {
    if (!isSystemAdmin) return;
    setLoading(true);
    try {
      const res = await fetch("/api/properties/orphan-schemas", {
        credentials: "include",
      });
      if (!res.ok) return;
      const data = await res.json();
      setSchemas(Array.isArray(data?.schemas) ? data.schemas : []);
    } catch {
      /* the section is informational; it can stay empty */
    } finally {
      setLoading(false);
    }
  }, [isSystemAdmin]);

  useEffect(() => {
    void load();
  }, [load]);

  const purge = async () => {
    if (!target) return;
    setPurging(true);
    try {
      // A scripted-looking call needs the CSRF token in hand before a write.
      const csrf = await fetch("/api/csrf", { credentials: "include" });
      const token = (await csrf.json().catch(() => ({})))?.csrfToken as
        | string
        | undefined;
      const res = await fetch("/api/properties/purge-schema", {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { "x-csrf-token": token } : {}),
        },
        body: JSON.stringify({
          schemaName: target.schemaName,
          confirmSchema: typed,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        toast.error(ar ? "لم يتم الحذف" : "Not dropped", {
          description: data.errorEn || data.error || data.message,
        });
        return;
      }
      toast.success(
        ar
          ? `تم حذف السكيما ${target.schemaName}`
          : `Dropped schema ${target.schemaName}`,
      );
      setTarget(null);
      setTyped("");
      await load();
    } catch (err: any) {
      toast.error(ar ? "خطأ" : "Error", { description: err?.message });
    } finally {
      setPurging(false);
    }
  };

  if (!isSystemAdmin) return null;

  return (
    <Card>
      <CardContent className="pt-6 space-y-3">
        <div className="flex items-center gap-2">
          <Database className="w-4 h-4 text-muted-foreground" />
          <h2 className="text-sm font-bold">
            {ar
              ? "سكيمات عقارات محذوفة (تنظيف يدوي)"
              : "Schemas of deleted properties (manual cleanup)"}
          </h2>
        </div>
        <p className="text-xs text-muted-foreground">
          {ar
            ? "حذف العقار يزيل سجله ويُبقي سكيما بياناته. هذه قائمة بما بقي، وحذفها نهائي ولا يمكن التراجع عنه."
            : "Deleting a property removes its row and keeps its data schema. This lists what is left; dropping one is permanent and cannot be undone."}
        </p>

        {loading && (
          <p className="text-xs text-muted-foreground">
            {ar ? "جارٍ التحميل…" : "Loading…"}
          </p>
        )}
        {!loading && schemas.length === 0 && (
          <p className="text-xs text-status-approved-text">
            {ar ? "لا توجد سكيمات متروكة" : "No orphan schemas"}
          </p>
        )}
        {!loading &&
          schemas.map((s) => (
            <div
              key={s.schemaName}
              className="flex items-center justify-between gap-3 rounded-lg border border-border px-3 py-2"
            >
              <div className="text-xs">
                <span className="font-mono font-semibold">{s.schemaName}</span>
                <span className="text-muted-foreground">
                  {" — "}
                  {s.tableCount} {ar ? "جدول" : "tables"}
                </span>
              </div>
              <Button
                variant="destructive"
                size="sm"
                onClick={() => {
                  setTarget(s);
                  setTyped("");
                }}
              >
                <Trash2 className="w-4 h-4 mr-2 rtl:ml-2 rtl:mr-0" />
                {ar ? "حذف نهائي" : "Purge"}
              </Button>
            </div>
          ))}
      </CardContent>

      <Dialog
        open={!!target}
        onOpenChange={(open) => {
          if (!open) {
            setTarget(null);
            setTyped("");
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {ar ? "حذف سكيما نهائياً" : "Purge a schema permanently"}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <p className="text-sm">
              {ar ? "سيتم حذف السكيما " : "This drops the schema "}
              <span className="font-mono font-bold">{target?.schemaName}</span>
              {ar
                ? ` وكل جداولها (${target?.tableCount ?? 0}) نهائياً. لا يمكن التراجع.`
                : ` and all ${target?.tableCount ?? 0} of its tables. This cannot be undone.`}
            </p>
            <p className="text-xs text-muted-foreground">
              {ar
                ? "اكتب اسم السكيما للتأكيد:"
                : "Type the schema name to confirm:"}
            </p>
            <Input
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              placeholder={target?.schemaName}
              dir="ltr"
            />
            <div className="flex justify-end gap-2">
              <Button
                variant="outline"
                onClick={() => {
                  setTarget(null);
                  setTyped("");
                }}
              >
                {ar ? "إلغاء" : "Cancel"}
              </Button>
              <Button
                variant="destructive"
                disabled={purging || typed !== target?.schemaName}
                onClick={purge}
              >
                {ar ? "حذف نهائي" : "Purge"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
