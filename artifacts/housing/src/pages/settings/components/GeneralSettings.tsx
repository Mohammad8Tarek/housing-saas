import { t } from "@/lib/i18n-lite";
import { showApiError } from "@/lib/api-error";
import { useState, useRef } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
} from "@/components/ui/form";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Image, Upload, X } from "lucide-react";
import { useFormContext } from "react-hook-form";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";
import { useUpdateSettings } from "@workspace/api-client-react";
import { resizeImage } from "../utils/resizeImage";
import type { SettingsFormData } from "../hooks/useSettingsForm";
import { PermissionGate } from "@/components/ui/permission-gate";

interface GeneralSettingsProps {
  activePropertyId: number | null;
  language: string;
  settings: any;
  isLoading: boolean;
}

export function GeneralSettings({
  activePropertyId,
  language,
  settings,
  isLoading,
}: GeneralSettingsProps) {
  const form = useFormContext<SettingsFormData>();
  const queryClient = useQueryClient();
  const logoInputRef = useRef<HTMLInputElement>(null);
  const ar = language === "ar";
  const [logoPreview, setLogoPreview] = useState<string | null>(null);
  const [logoUploading, setLogoUploading] = useState(false);

  const updateMutation = useUpdateSettings({
    mutation: {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: ["/api/settings"] });
      },
      onError: () => toast.error(t("Error uploading logo", "تعذّر رفع الشعار")),
    },
  });

  const handleLogoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setLogoUploading(true);
    try {
      const resized = await resizeImage(file, 300);
      setLogoPreview(resized);
      await updateMutation.mutateAsync({
        data: { systemLogo: resized, propertyId: activePropertyId! } as any,
      });
      queryClient.invalidateQueries({ queryKey: ["/api/settings"] });
    } catch (err) {
      showApiError(err, ar ? "تعذّر رفع الشعار" : "Failed to upload logo");
    } finally {
      setLogoUploading(false);
    }
  };

  const handleRemoveLogo = async () => {
    setLogoPreview(null);
    await updateMutation.mutateAsync({
      data: { systemLogo: null, propertyId: activePropertyId! } as any,
    });
    queryClient.invalidateQueries({ queryKey: ["/api/settings"] });
  };

  const currentLogo = logoPreview ?? settings?.systemLogo ?? null;

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Image className="w-4 h-4 text-primary" />
            {language === "ar" ? "شعار النظام" : "System Logo"}
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex items-center gap-4">
            {currentLogo ? (
              <div className="relative group">
                <img
                  decoding="async"
                  loading="lazy"
                  src={currentLogo}
                  width={64}
                  height={64}
                  className="w-16 h-16 rounded-xl object-contain border bg-muted/30"
                  alt="Logo"
                />
                <button
                  type="button"
                  onClick={handleRemoveLogo}
                  className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-destructive text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity"
                >
                  <X className="w-3.5" />
                </button>
              </div>
            ) : (
              <div className="w-16 h-16 rounded-xl border-2 border-dashed flex items-center justify-center bg-muted/20">
                <Image className="w-6 h-6 text-muted-foreground/40" />
              </div>
            )}
            <div className="space-y-2">
              <input
                ref={logoInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={handleLogoChange}
              />
              <PermissionGate module="settings" action="edit">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => logoInputRef.current?.click()}
                  disabled={logoUploading}
                >
                  <Upload className="w-3.5 h-3.5 mr-2" />
                  {logoUploading
                    ? ar
                      ? "جارٍ الرفع..."
                      : "Uploading..."
                    : ar
                      ? "رفع الشعار"
                      : "Upload Logo"}
                </Button>
              </PermissionGate>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>
            {language === "ar" ? "الإعدادات العامة" : "General Configuration"}
          </CardTitle>
        </CardHeader>
        <CardContent>
          <Form {...form}>
            <div className="space-y-5">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <FormField
                  control={form.control}
                  name="systemName"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{ar ? "اسم النظام" : "System Name"}</FormLabel>
                      <FormControl>
                        <Input {...field} />
                      </FormControl>
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="defaultLanguage"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>
                        {ar ? "اللغة الافتراضية" : "Default Language"}
                      </FormLabel>
                      <Select
                        value={field.value}
                        onValueChange={field.onChange}
                      >
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          <SelectItem value="en">English</SelectItem>
                          <SelectItem value="ar">العربية</SelectItem>
                        </SelectContent>
                      </Select>
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="primaryColor"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>
                        {ar ? "اللون الأساسي" : "Primary Color"}
                      </FormLabel>
                      <FormControl>
                        <div className="flex items-center gap-2">
                          <input
                            type="color"
                            {...field}
                            className="h-10 w-12 rounded cursor-pointer"
                          />
                          <Input {...field} />
                        </div>
                      </FormControl>
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="buttonColor"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>
                        {ar ? "لون الأزرار" : "Button Color"}
                      </FormLabel>
                      <FormControl>
                        <div className="flex items-center gap-2">
                          <input
                            type="color"
                            {...field}
                            className="h-10 w-12 rounded cursor-pointer"
                          />
                          <Input {...field} />
                        </div>
                      </FormControl>
                    </FormItem>
                  )}
                />
              </div>
            </div>
          </Form>
        </CardContent>
      </Card>
    </div>
  );
}
