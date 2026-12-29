import { useState, useMemo } from "react";
import {
  useCreateUser,
  getListUsersQueryKey,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { useLanguage } from "@/context/LanguageContext";
import { useProperty } from "@/context/PropertyContext";
import { useAuth } from "@/context/AuthContext";
import { usePermission } from "@/hooks/use-permission";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  UserCog,
  User,
  Plus,
  Mail,
  Phone,
  Lock,
  Eye,
  EyeOff,
  Shield,
  ShieldCheck,
  ShieldAlert,
  Crown,
  Building2,
  Building,
  Headphones,
  Wrench,
  Star,
  Check,
  Loader2,
  Sparkles,
  CheckCircle2,
  Copy,
} from "lucide-react";
import { PermissionGate } from "@/components/ui/permission-gate";
import { getPermissionsForRoles } from "@/lib/permissions";
import { SYSTEM_ROLES, WORKFLOW_ROLES, roleColor } from "../utils";
import { useRoleTemplates } from "./RoleTemplatesDialog";
import { customFetch } from "@workspace/api-client-react";
import {
  PasswordStrengthMeter,
  evaluatePassword,
} from "./PasswordStrengthMeter";
import { cn } from "@/lib/utils";

import { showApiError } from "@/lib/api-error";
interface CreateUserDialogProps {
  properties: any[];
}

export function CreateUserDialog({ properties }: CreateUserDialogProps) {
  const { language } = useLanguage();
  const ar = language === "ar";
  const queryClient = useQueryClient();
  const { activePropertyId, isSuperAdmin } = useProperty();
  const { user: currentUser, isSystemAdmin } = useAuth();
  const { perms: actorPerms } = usePermission();
  const canGrantAnything = isSuperAdmin || isSystemAdmin || actorPerms.has("*");

  const [isOpen, setIsOpen] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  const [form, setForm] = useState({
    username: "",
    email: "",
    nationalId: "",
    phone: "",
    password: "",
    role: "manager",
    jobTitle: "none",
    status: "ACTIVE" as "ACTIVE" | "INACTIVE",
    // Nothing preselected: the admin picks the hotel. A default taken from the
    // session silently scoped a new account to whatever hotel the admin
    // happened to be looking at.
    propertyId: 0,
    propertyIds: [] as number[],
  });

  // Client-side validation errors
  const [errors, setErrors] = useState<{
    username?: string;
    email?: string;
    password?: string;
    properties?: string;
  }>({});

  // The role list below is the app's built-in set; the templates table is the
  // real list a hotel works from (purchasing officer, accountant, storekeeper
  // and the rest). A template picked here is linked after the account exists,
  // so the user follows the template from day one instead of holding a frozen
  // copy of it.
  const templatesQuery = useRoleTemplates(true);
  const templates = templatesQuery.data?.data ?? [];
  const [templateId, setTemplateId] = useState<string>("");

  const availableProperties = useMemo(() => {
    if (canGrantAnything) {
      return properties || [];
    }
    const actorPropIds = new Set<number>();
    if (currentUser?.propertyId)
      actorPropIds.add(Number(currentUser.propertyId));
    if (Array.isArray((currentUser as any)?.propertyIds)) {
      (currentUser as any).propertyIds.forEach((id: any) =>
        actorPropIds.add(Number(id)),
      );
    }
    return (properties || []).filter((p) => actorPropIds.has(Number(p.id)));
  }, [properties, canGrantAnything, currentUser]);

  const resetForm = () => {
    const defaultPid =
      activePropertyId && typeof activePropertyId === "number"
        ? activePropertyId
        : availableProperties[0]?.id || 0;
    setForm({
      username: "",
      email: "",
      nationalId: "",
      phone: "",
      password: "",
      role: "manager",
      jobTitle: "none",
      status: "ACTIVE",
      propertyId: defaultPid,
      propertyIds: defaultPid ? [defaultPid] : [],
    });
    setErrors({});
    setShowPassword(false);
    setTemplateId("");
  };

  const chosenTemplate = templates.find((t) => String(t.id) === templateId);
  const createMutation = useCreateUser({
    mutation: {
      onSuccess: async (created: any) => {
        const newId = Number(created?.data?.id ?? created?.id ?? 0);
        if (chosenTemplate && newId > 0) {
          try {
            await customFetch(`/api/users/${newId}/role-template`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                templateId: chosenTemplate.id,
                preview: false,
              }),
            });
          } catch (err: any) {
            // The account exists; say plainly that the link did not take so
            // nobody assumes the template is in force.
            toast.error(
              ar
                ? "تم إنشاء المستخدم، لكن ربطه بالقالب لم ينجح. اربطه من صفحة صلاحياته."
                : "The user was created, but linking the template failed. Link it from their permissions tab.",
            );
          }
        }
        queryClient.invalidateQueries({ queryKey: getListUsersQueryKey() });
        toast.success(
          ar ? "تم إنشاء المستخدم بنجاح" : "User created successfully",
        );
        setIsOpen(false);
        resetForm();
      },
      onError: (e: any) => {
        // A taken username belongs under the username field, not only in a
        // toast: the person is looking at that field, and the answer says which
        // account holds it.
        const body = (e && (e.body ?? e.data ?? e.response)) || {};
        if (body.field === "username" || e?.field === "username") {
          const message =
            body.messageAr ??
            body.message ??
            e?.message ??
            (ar ? "اسم المستخدم مستخدم بالفعل" : "That username is taken");
          setErrors((prev) => ({ ...prev, username: message }));
          toast.error(message);
          return;
        }
        showApiError(e, ar ? "خطأ في إنشاء المستخدم" : "Error creating user");
      },
    },
  });

  // Calculate permissions preview clamped to what creator possesses
  const resolvedPermissions = useMemo(() => {
    const rolePerms = chosenTemplate
      ? chosenTemplate.permissions
      : getPermissionsForRoles([form.role]);
    if (canGrantAnything) return rolePerms;
    return rolePerms.filter((p) => {
      let s = String(p).trim().toLowerCase();
      if (s.startsWith("employees.")) s = s.replace("employees.", "profiles.");
      if (s.startsWith("residents:")) s = s.replace("residents:", "profiles:");
      return actorPerms.has(s) || actorPerms.has(s.replace(".", ":"));
    });
  }, [form.role, canGrantAnything, actorPerms, chosenTemplate]);

  // Password evaluation
  const pwdEvaluation = useMemo(() => {
    return evaluatePassword(form.password);
  }, [form.password]);

  // Generate strong random password
  const handleGeneratePassword = () => {
    const chars = "abcdefghjkmnpqrstuvwxyz";
    const uppers = "ABCDEFGHJKLMNPQRSTUVWXYZ";
    const numbers = "23456789";
    const symbols = "!@#$%^&*";
    let pwd = "";
    pwd += uppers.charAt(Math.floor(Math.random() * uppers.length));
    pwd += chars.charAt(Math.floor(Math.random() * chars.length));
    pwd += numbers.charAt(Math.floor(Math.random() * numbers.length));
    pwd += symbols.charAt(Math.floor(Math.random() * symbols.length));
    const all = chars + uppers + numbers + symbols;
    for (let i = 0; i < 8; i++) {
      pwd += all.charAt(Math.floor(Math.random() * all.length));
    }
    setForm((f) => ({ ...f, password: pwd }));
    setShowPassword(true);
    if (errors.password) setErrors((err) => ({ ...err, password: undefined }));
    toast.success(
      ar
        ? "تم توليد كلمة سر معقدة مطابقة لسياسة الأمان"
        : "Strong password generated",
    );
  };

  const handleCopyCredentials = () => {
    const text = `BedOps Account:\nUsername: ${form.username || "-"}\nPassword: ${form.password}\nRole: ${form.role}`;
    navigator.clipboard.writeText(text);
    toast.success(
      ar
        ? "تم نسخ بيانات الاعتماد إلى الحافظة"
        : "Credentials copied to clipboard",
    );
  };

  // Handle property toggle
  const toggleProperty = (pid: number) => {
    setForm((prev) => {
      const exists = prev.propertyIds.includes(pid);
      let newPids = exists
        ? prev.propertyIds.filter((id) => id !== pid)
        : [...prev.propertyIds, pid];

      let newPrimary = prev.propertyId;
      if (exists && prev.propertyId === pid) {
        newPrimary = newPids[0] || 0;
      } else if (!exists && newPids.length === 1) {
        newPrimary = pid;
      }

      return {
        ...prev,
        propertyIds: newPids,
        propertyId: newPrimary,
      };
    });
    if (errors.properties) {
      setErrors((e) => ({ ...e, properties: undefined }));
    }
  };

  // Set specific property as primary
  const setPrimaryProperty = (pid: number) => {
    setForm((prev) => {
      const newPids = prev.propertyIds.includes(pid)
        ? prev.propertyIds
        : [...prev.propertyIds, pid];
      return {
        ...prev,
        propertyIds: newPids,
        propertyId: pid,
      };
    });
  };

  const selectAllProperties = () => {
    const allIds = availableProperties.map((p) => p.id);
    setForm((prev) => ({
      ...prev,
      propertyIds: allIds,
      propertyId: prev.propertyId || allIds[0] || 0,
    }));
    if (errors.properties) {
      setErrors((e) => ({ ...e, properties: undefined }));
    }
  };

  const clearPropertySelection = () => {
    setForm((prev) => ({
      ...prev,
      propertyIds: [],
      propertyId: 0,
    }));
  };

  // Form submission with validation
  const onSubmit = () => {
    const newErrors: typeof errors = {};

    // Validate username
    if (!form.username.trim()) {
      newErrors.username = ar ? "اسم المستخدم مطلوب" : "Username is required";
    } else if (form.username.trim().length < 3) {
      newErrors.username = ar
        ? "يجب أن يتكون اسم المستخدم من 3 أحرف على الأقل"
        : "Username must be at least 3 characters";
    }

    // Validate email format if provided
    if (
      form.email.trim() &&
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())
    ) {
      newErrors.email = ar
        ? "البريد الإلكتروني غير صالح"
        : "Invalid email address format";
    }

    // Validate password against backend policy
    if (!form.password) {
      newErrors.password = ar ? "كلمة المرور مطلوبة" : "Password is required";
    } else if (form.password.length < 8) {
      newErrors.password = ar
        ? "كلمة المرور يجب أن تكون 8 أحرف على الأقل"
        : "Password must be at least 8 characters";
    } else if (!pwdEvaluation.isValid) {
      newErrors.password = ar
        ? "كلمة المرور لا تستوفي شروط الأمان (أحرف كبيرة وصغيرة وأرقام)"
        : "Password must meet security policy (uppercase, lowercase, and numbers)";
    }

    // Validate property assignment
    const needsProperty = form.role !== "super_admin";
    const pids =
      form.propertyIds.length > 0
        ? form.propertyIds
        : form.propertyId
          ? [form.propertyId]
          : [];
    // The property is a choice the admin makes, never the one their own session
    // happens to sit on: a user created while the session was on another hotel
    // used to be scoped to it silently.
    const primaryPid = form.propertyId || pids[0] || 0;

    if (needsProperty && pids.length === 0) {
      newErrors.properties = ar
        ? "الرجاء اختيار فندق واحد على الأقل"
        : "Please select at least one property";
    }

    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      toast.error(
        ar
          ? "الرجاء تصحيح الأخطاء في النموذج قبل الإرسال"
          : "Please fix the validation errors before submitting",
      );
      return;
    }

    setErrors({});

    const resolvedRoles = [form.role].filter(Boolean);

    createMutation.mutate({
      data: {
        username: form.username.trim(),
        email: form.email.trim() || undefined,
        nationalId: form.nationalId.trim() || undefined,
        phone: form.phone.trim() || undefined,
        password: form.password,
        propertyId: primaryPid,
        propertyIds: pids,
        roles: resolvedRoles,
        jobTitle: form.jobTitle === "none" ? null : form.jobTitle,
        permissions: resolvedPermissions,
        status: form.status,
      } as any,
    });
  };

  const getRoleIcon = (roleVal: string) => {
    switch (roleVal) {
      case "super_admin":
        return (
          <Crown className="w-4 h-4 text-purple-600 dark:text-purple-400" />
        );
      case "admin":
        return <ShieldAlert className="w-4 h-4 text-status-rejected-text" />;
      case "manager":
        return (
          <Building2 className="w-4 h-4 text-blue-600 dark:text-blue-400" />
        );
      case "receptionist":
        return <Headphones className="w-4 h-4 text-status-approved-text" />;
      case "maintenance_staff":
        return (
          <Wrench className="w-4 h-4 text-orange-600 dark:text-orange-400" />
        );
      case "housekeeping_staff":
        return <Sparkles className="w-4 h-4 text-sky-600 dark:text-sky-400" />;
      default:
        return <ShieldCheck className="w-4 h-4 text-muted-foreground" />;
    }
  };

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(v) => {
        setIsOpen(v);
        if (!v) resetForm();
      }}
    >
      <PermissionGate module="users" action="create">
        <DialogTrigger asChild>
          <Button className="bg-sidebar hover:bg-sidebar/90 text-white gap-2 shadow-xs transition-all hover:shadow-md">
            <Plus className="w-4 h-4" />
            {ar ? "إضافة مستخدم جديد" : "Add New User"}
          </Button>
        </DialogTrigger>
      </PermissionGate>

      <DialogContent
        className="max-w-3xl p-0 overflow-hidden bg-card border-border/80 shadow-2xl rounded-2xl"
        srTitle={ar ? "إضافة مستخدم جديد" : "Add New User"}
      >
        {/* Luxury Navy & Gold Header */}
        <div className="bg-gradient-to-r from-sidebar via-[#143555] to-sidebar p-6 text-white border-b border-gold/30 relative overflow-hidden">
          <div className="absolute top-0 right-0 w-64 h-64 bg-gold/10 rounded-full blur-3xl pointer-events-none -mr-20 -mt-20" />
          <DialogHeader>
            <DialogTitle className="flex items-center gap-3.5 text-xl font-bold tracking-tight text-white">
              <div className="w-11 h-11 rounded-xl bg-white/10 backdrop-blur-md border border-white/20 flex items-center justify-center text-gold shadow-inner">
                <UserCog className="w-6 h-6" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <span>{ar ? "إضافة مستخدم جديد" : "Add New User"}</span>
                  <span className="text-xs px-2.5 py-0.5 rounded-full bg-gold/20 text-gold border border-gold/40 font-medium">
                    {ar ? "إدارة الإقامة" : "Accommodation Management"}
                  </span>
                </div>
                <span className="block text-xs font-normal text-slate-300 mt-1">
                  {ar
                    ? "أدخل بيانات الاعتماد، الصلاحيات، وربط الفنادق بدقة"
                    : "Configure user credentials, role permissions, and hotel property assignments"}
                </span>
              </div>
            </DialogTitle>
          </DialogHeader>
        </div>

        {/* Scrollable Form Body */}
        <div className="p-6 space-y-6 max-h-[75vh] overflow-y-auto">
          {/* SECTION 1: Account Credentials */}
          <div className="bg-slate-50/60 dark:bg-slate-900/40 border border-border/70 rounded-xl p-4.5 space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-border/50">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-lg bg-blue-500/10 text-blue-600 dark:text-blue-400 flex items-center justify-center font-bold text-xs">
                  1
                </div>
                <h3 className="text-sm font-semibold text-foreground flex items-center gap-1.5">
                  <User className="w-4 h-4 text-blue-500" />
                  {ar ? "بيانات الحساب والاعتماد" : "Account Credentials"}
                </h3>
              </div>
              <span className="text-xs text-muted-foreground">
                {ar ? "معلومات تسجيل الدخول" : "Sign-in identity"}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              {/* Username */}
              <div className="space-y-1.5">
                <Label className="text-xs font-medium text-foreground flex items-center gap-1">
                  {ar ? "اسم المستخدم" : "Username"}
                  <span className="text-destructive">*</span>
                </Label>
                <div className="relative">
                  <User className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground/70 pointer-events-none" />
                  <Input
                    dir="ltr"
                    className={cn(
                      "pl-9 font-mono text-sm bg-background border-border/80 focus-visible:ring-sidebar/30",
                      errors.username &&
                        "border-destructive focus-visible:ring-destructive/20",
                    )}
                    placeholder="e.g. m.tarek"
                    value={form.username}
                    onChange={(e) => {
                      setForm((f) => ({
                        ...f,
                        username: e.target.value
                          .toLowerCase()
                          .replace(/\s+/g, ""),
                      }));
                      if (errors.username)
                        setErrors((err) => ({ ...err, username: undefined }));
                    }}
                    autoComplete="off"
                  />
                </div>
                {errors.username && (
                  <p className="text-xs text-destructive">{errors.username}</p>
                )}
              </div>

              {/* Email */}
              <div className="space-y-1.5">
                <Label className="text-xs font-medium text-foreground flex items-center gap-1">
                  {ar ? "البريد الإلكتروني" : "Email Address"}
                </Label>
                <div className="relative">
                  <Mail className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground/70 pointer-events-none" />
                  <Input
                    dir="ltr"
                    type="email"
                    className={cn(
                      "pl-9 font-mono text-sm bg-background border-border/80 focus-visible:ring-sidebar/30",
                      errors.email &&
                        "border-destructive focus-visible:ring-destructive/20",
                    )}
                    placeholder="name@example.com"
                    value={form.email}
                    onChange={(e) => {
                      setForm((f) => ({ ...f, email: e.target.value }));
                      if (errors.email)
                        setErrors((err) => ({ ...err, email: undefined }));
                    }}
                    autoComplete="email"
                  />
                </div>
                {errors.email && (
                  <p className="text-xs text-destructive">{errors.email}</p>
                )}
              </div>

              {/* Phone */}
              <div className="space-y-1.5">
                <Label className="text-xs font-medium text-foreground flex items-center gap-1">
                  {ar ? "رقم الهاتف" : "Phone Number"}
                </Label>
                <div className="relative">
                  <Phone className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground/70 pointer-events-none" />
                  <Input
                    dir="ltr"
                    type="tel"
                    className="pl-9 font-mono text-sm bg-background border-border/80 focus-visible:ring-sidebar/30"
                    placeholder="+20 100 000 0000"
                    value={form.phone}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, phone: e.target.value }))
                    }
                    autoComplete="tel"
                  />
                </div>
              </div>

              {/* National ID */}
              <div className="space-y-1.5">
                <Label className="text-xs font-medium text-foreground flex items-center gap-1">
                  <ShieldCheck className="w-3.5 h-3.5 text-primary" />
                  {ar ? "الرقم القومي (14 رقماً)" : "National ID (14 digits)"}
                </Label>
                <div className="relative">
                  <Input
                    dir="ltr"
                    type="text"
                    maxLength={14}
                    className="font-mono text-sm bg-background border-border/80 focus-visible:ring-sidebar/30"
                    placeholder="29010101234567"
                    value={form.nationalId}
                    onChange={(e) =>
                      setForm((f) => ({
                        ...f,
                        nationalId: e.target.value.replace(/\D/g, ""),
                      }))
                    }
                  />
                </div>
              </div>
            </div>
          </div>

          {/* SECTION 2: Security & Password */}
          <div className="bg-slate-50/60 dark:bg-slate-900/40 border border-border/70 rounded-xl p-4.5 space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-border/50">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-lg bg-status-low-text/10 text-status-low-text flex items-center justify-center font-bold text-xs">
                  2
                </div>
                <h3 className="text-sm font-semibold text-foreground flex items-center gap-1.5">
                  <Lock className="w-4 h-4 text-status-low-text" />
                  {ar ? "الأمان وكلمة المرور" : "Security & Password"}
                </h3>
              </div>
              <span className="text-xs text-muted-foreground">
                {ar
                  ? "سياسة كلمة مرور النظام (8+ أحرف)"
                  : "System policy (8+ chars)"}
              </span>
            </div>

            <div className="space-y-3">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <Label className="text-xs font-medium text-foreground flex items-center gap-1">
                    {ar ? "كلمة المرور الجديدة" : "New Password"}
                    <span className="text-destructive">*</span>
                  </Label>
                  <div className="flex items-center gap-1.5">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleGeneratePassword}
                      className="h-6 px-2 text-xs gap-1 border-gold/40 text-gold hover:bg-gold/10 font-semibold"
                    >
                      {ar ? "توليد كلمة معقدة" : "Generate"}
                    </Button>
                    {form.password && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={handleCopyCredentials}
                        className="h-6 px-1.5 text-xs gap-1 text-muted-foreground hover:text-foreground"
                        title={ar ? "نسخ بيانات الحساب" : "Copy credentials"}
                      >
                        <Copy className="w-3 h-3" />
                        {ar ? "نسخ" : "Copy"}
                      </Button>
                    )}
                  </div>
                </div>
                <div className="relative">
                  <Lock className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground/70 pointer-events-none" />
                  <Input
                    dir="ltr"
                    type={showPassword ? "text" : "password"}
                    className={cn(
                      "pl-9 pr-10 font-mono text-sm bg-background border-border/80 focus-visible:ring-sidebar/30",
                      errors.password &&
                        "border-destructive focus-visible:ring-destructive/20",
                    )}
                    placeholder={
                      ar
                        ? "أدخل كلمة مرور قوية (8 أحرف على الأقل)"
                        : "Enter strong password (8+ chars)"
                    }
                    value={form.password}
                    onChange={(e) => {
                      setForm((f) => ({ ...f, password: e.target.value }));
                      if (errors.password)
                        setErrors((err) => ({ ...err, password: undefined }));
                    }}
                    autoComplete="new-password"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground/70 hover:text-foreground p-1 transition-colors"
                  >
                    {showPassword ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
                {errors.password && (
                  <p className="text-xs text-destructive">{errors.password}</p>
                )}
              </div>

              {/* Real-time Password Strength Meter & Live Rule Chips */}
              <PasswordStrengthMeter
                password={form.password}
                isArabic={ar}
                showRules={true}
              />
            </div>
          </div>

          {/* SECTION 3: Roles & Access Level */}
          <div className="bg-slate-50/60 dark:bg-slate-900/40 border border-border/70 rounded-xl p-4.5 space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-border/50">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-lg bg-purple-500/10 text-purple-600 dark:text-purple-400 flex items-center justify-center font-bold text-xs">
                  3
                </div>
                <h3 className="text-sm font-semibold text-foreground flex items-center gap-1.5">
                  <Shield className="w-4 h-4 text-purple-500" />
                  {ar ? "الدور ومستوى الوصول" : "Role & access level"}
                </h3>
              </div>
              <Badge
                variant="outline"
                className="text-xs font-normal border-purple-500/30 text-purple-700 dark:text-purple-300 bg-purple-500/5"
              >
                {ar
                  ? `تمنح ${resolvedPermissions.length} صلاحية افتراضية`
                  : `Grants ${resolvedPermissions.length} default permissions`}
              </Badge>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {/* Role template */}
              <div className="space-y-1.5 sm:col-span-2">
                <Label className="text-xs font-medium text-foreground">
                  {ar ? "قالب الدور" : "Role template"}
                </Label>
                <Select
                  value={templateId}
                  onValueChange={(v) => setTemplateId(v)}
                >
                  <SelectTrigger className="bg-background border-border/80">
                    <SelectValue
                      placeholder={
                        ar
                          ? "بدون قالب (صلاحيات الدور)"
                          : "No template (role defaults)"
                      }
                    />
                  </SelectTrigger>
                  <SelectContent>
                    {templates.map((t) => (
                      <SelectItem key={t.id} value={String(t.id)}>
                        {ar ? t.nameAr : t.nameEn} ({t.permissions.length})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">
                  {chosenTemplate
                    ? ar
                      ? "المستخدم سيُربط بهذا القالب، وأي تعديل في القالب سيسري عليه."
                      : "The user will be linked to this template, and later template changes will apply to them."
                    : ar
                      ? "بدون قالب: الصلاحيات تأتي من الدور المحدد أدناه وتُنسخ مرة واحدة."
                      : "No template: permissions come from the role below and are copied once."}
                </p>
              </div>
              {/* System Role */}
              <div className="space-y-1.5">
                <Label className="text-xs font-medium text-foreground">
                  {ar ? "دور النظام الأساسي" : "System Role"}{" "}
                  <span className="text-destructive">*</span>
                </Label>
                <Select
                  value={form.role}
                  onValueChange={(v) => {
                    setForm((f) => ({ ...f, role: v }));
                    if (errors.properties && v === "super_admin") {
                      setErrors((e) => ({ ...e, properties: undefined }));
                    }
                  }}
                >
                  <SelectTrigger className="bg-background border-border/80 focus:ring-sidebar/20">
                    <SelectValue>
                      <div className="flex items-center gap-2">
                        {getRoleIcon(form.role)}
                        <span className="font-medium">
                          {
                            SYSTEM_ROLES.find((r) => r.value === form.role)?.[
                              ar ? "labelAr" : "label"
                            ]
                          }
                        </span>
                      </div>
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {SYSTEM_ROLES.map((r) => {
                      const isSuper = r.value === "super_admin";
                      const isAdmin = r.value === "admin";
                      // Guard: non-system/super admins cannot create admins or super_admins
                      const disabled =
                        (isSuper || isAdmin) && !canGrantAnything;

                      return (
                        <SelectItem
                          key={r.value}
                          value={r.value}
                          disabled={disabled}
                        >
                          <div className="flex items-center gap-2.5 py-0.5">
                            {getRoleIcon(r.value)}
                            <span className="font-medium">
                              {ar ? r.labelAr : r.label}
                            </span>
                            <span
                              className={cn(
                                "text-xs px-2 py-0.5 rounded-full ml-auto rtl:ml-0 rtl:mr-auto",
                                roleColor(r.value),
                              )}
                            >
                              {r.value}
                            </span>
                          </div>
                        </SelectItem>
                      );
                    })}
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">
                  {form.role === "super_admin"
                    ? ar
                      ? "صلاحيات كاملة وغير مقيدة على جميع الفنادق."
                      : "Unrestricted full administrative access across all properties."
                    : form.role === "admin"
                      ? ar
                        ? "صلاحيات إدارية عليا للنظام والمستخدمين."
                        : "High-level management of users and housing modules."
                      : form.role === "manager"
                        ? ar
                          ? "إدارة التسكين والغرف وتوزيع الأسرة في الفنادق المحددة."
                          : "Manages accommodation, rooms, and assignments in assigned branches."
                        : form.role === "receptionist"
                          ? ar
                            ? "مسؤول الاستقبال: تسجيل الوصول والمغادرة والنزلاء."
                            : "Front desk: Check-in, check-out, and guest hosting."
                          : form.role === "housekeeping_staff"
                            ? ar
                              ? "عامل التدبير المنزلي: مهام النظافة والغرف."
                              : "Housekeeping: cleaning tasks and rooms."
                            : form.role === "user"
                              ? ar
                                ? "مستخدم عادي: وصول أساسي بلا صلاحيات إدارية."
                                : "Standard user: basic access without administrative rights."
                              : ar
                                ? "فني الصيانة: إدارة واستلام بلاغات وتذاكر الصيانة."
                                : "Maintenance staff: Tickets and work orders."}
                </p>
              </div>

              {/* Workflow Role */}
              <div className="space-y-1.5">
                <Label className="text-xs font-medium text-foreground">
                  {ar
                    ? "منصب الاعتماد في مسارات العمل"
                    : "Workflow Role (Approvals)"}
                </Label>
                <Select
                  value={form.jobTitle}
                  onValueChange={(v) => setForm((f) => ({ ...f, jobTitle: v }))}
                >
                  <SelectTrigger className="bg-background border-border/80 focus:ring-sidebar/20">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {WORKFLOW_ROLES.map((r) => (
                      <SelectItem key={r.value} value={r.value}>
                        {ar ? r.labelAr : r.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">
                  {ar
                    ? "يحدد دور المستخدم في مصفوفة اعتمادات الاستضافة وطلبات التسكين."
                    : "Determines user position in hosting approval workflow chains."}
                </p>
              </div>
            </div>
          </div>

          {/* SECTION 4: Property Assignment */}
          <div className="bg-slate-50/60 dark:bg-slate-900/40 border border-border/70 rounded-xl p-4.5 space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-border/50">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-lg bg-status-approved-text/10 text-status-approved-text flex items-center justify-center font-bold text-xs">
                  4
                </div>
                <h3 className="text-sm font-semibold text-foreground flex items-center gap-1.5">
                  <Building className="w-4 h-4 text-status-approved-text" />
                  {ar ? "تعيين الفنادق" : "Property Assignment"}
                </h3>
              </div>
              {form.role !== "super_admin" && (
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-7 text-xs px-2 text-primary hover:text-primary/90"
                    onClick={selectAllProperties}
                  >
                    {ar ? "تحديد الكل" : "Select All"}
                  </Button>
                  <span className="text-muted-foreground/40">|</span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-7 text-xs px-2 text-muted-foreground hover:text-foreground"
                    onClick={clearPropertySelection}
                  >
                    {ar ? "إلغاء التحديد" : "Clear Selection"}
                  </Button>
                </div>
              )}
            </div>

            {form.role === "super_admin" ? (
              <div className="rounded-xl bg-purple-500/10 border border-purple-500/20 p-4 flex items-center gap-3 text-purple-900 dark:text-purple-200">
                <Crown className="w-5 h-5 text-purple-600 shrink-0" />
                <div className="text-xs leading-relaxed">
                  <span className="font-semibold block mb-0.5">
                    {ar
                      ? "وصول عام وشامل لجميع الفنادق"
                      : "Global Hotel Access"}
                  </span>
                  {ar
                    ? "حساب مدير النظام العام (Super Admin) يمتلك صلاحية الوصول التلقائي لجميع الفنادق ومجمعات سكن العاملين الحالية والمستقبلية."
                    : "Super Admin accounts inherently possess unrestricted access to all current and future hotel properties and housing compounds."}
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>
                    {ar
                      ? "اختر الفنادق المسموح للمستخدم إدارتها (انقر النجمة لتحديد الفندق الأساسي):"
                      : "Select properties this user can manage (click star for primary branch):"}
                  </span>
                  <span className="font-mono text-xs font-semibold text-foreground">
                    {form.propertyIds.length} / {availableProperties.length}
                  </span>
                </div>

                {/* Properties Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-52 overflow-y-auto p-1">
                  {availableProperties.map((p) => {
                    const isSelected = form.propertyIds.includes(p.id);
                    const isPrimary = form.propertyId === p.id;

                    return (
                      <div
                        key={p.id}
                        onClick={() => toggleProperty(p.id)}
                        className={cn(
                          "relative group flex items-center justify-between p-3 rounded-xl border transition-all cursor-pointer select-none",
                          isSelected
                            ? "bg-card border-primary/40 shadow-xs ring-1 ring-primary/20"
                            : "bg-muted/20 border-border/50 hover:bg-muted/40 opacity-85 hover:opacity-100",
                        )}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div
                            className={cn(
                              "w-4 h-4 rounded-md border flex items-center justify-center transition-all shrink-0",
                              isSelected
                                ? "bg-primary border-primary text-primary-foreground"
                                : "border-muted-foreground/40 bg-background",
                            )}
                          >
                            {isSelected && (
                              <Check className="w-3 h-3 stroke-[3]" />
                            )}
                          </div>
                          <div className="truncate">
                            <span className="text-xs font-medium text-foreground block truncate">
                              {p.name}
                            </span>
                            <span className="text-xs font-mono text-muted-foreground bg-muted/60 px-1.5 py-0.2 rounded">
                              {p.code}
                            </span>
                          </div>
                        </div>

                        {/* Primary Property Marker */}
                        {isSelected && (
                          <button
                            type="button"
                            title={
                              ar
                                ? "تعيين كفرع أساسي"
                                : "Set as primary property"
                            }
                            onClick={(e) => {
                              e.stopPropagation();
                              setPrimaryProperty(p.id);
                            }}
                            className={cn(
                              "p-1.5 rounded-lg transition-colors ml-1 rtl:ml-0 rtl:mr-1 shrink-0",
                              isPrimary
                                ? "text-status-low-text bg-status-low-text/10"
                                : "text-muted-foreground/40 hover:text-status-low-text hover:bg-status-low-text/10",
                            )}
                          >
                            <Star
                              className={cn(
                                "w-4 h-4",
                                isPrimary && "fill-status-low-text",
                              )}
                            />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>

                {errors.properties && (
                  <p className="text-xs text-destructive">
                    {errors.properties}
                  </p>
                )}
              </div>
            )}
          </div>

          {/* SECTION 5: Account Status */}
          <div className="bg-slate-50/60 dark:bg-slate-900/40 border border-border/70 rounded-xl p-4.5 space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-border/50">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-lg bg-slate-500/10 text-slate-600 dark:text-slate-400 flex items-center justify-center font-bold text-xs">
                  5
                </div>
                <h3 className="text-sm font-semibold text-foreground flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-slate-500" />
                  {ar ? "حالة تفعيل الحساب" : "Account Status"}
                </h3>
              </div>
              <span className="text-xs text-muted-foreground">
                {ar ? "التحكم بإمكانية تسجيل الدخول" : "Sign-in authorization"}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div
                onClick={() => setForm((f) => ({ ...f, status: "ACTIVE" }))}
                className={cn(
                  "p-3 rounded-xl border flex items-center gap-3 cursor-pointer transition-all select-none",
                  form.status === "ACTIVE"
                    ? "bg-status-approved-text/10 border-status-approved-text/40 ring-1 ring-status-approved-text/30 text-emerald-950"
                    : "bg-muted/20 border-border/50 hover:bg-muted/40 text-muted-foreground",
                )}
              >
                <div className="w-3 h-3 rounded-full bg-status-approved-text shrink-0 shadow-xs" />
                <div>
                  <span className="text-xs font-semibold block">
                    {ar ? "حساب نشط (Active)" : "Active Account"}
                  </span>
                  <span className="text-xs text-muted-foreground block">
                    {ar
                      ? "يسمح بتسجيل الدخول مباشرة"
                      : "Allowed to log in immediately"}
                  </span>
                </div>
              </div>

              <div
                onClick={() => setForm((f) => ({ ...f, status: "INACTIVE" }))}
                className={cn(
                  "p-3 rounded-xl border flex items-center gap-3 cursor-pointer transition-all select-none",
                  form.status === "INACTIVE"
                    ? "bg-slate-500/10 border-slate-500/40 ring-1 ring-slate-500/30 text-slate-900 dark:text-slate-200"
                    : "bg-muted/20 border-border/50 hover:bg-muted/40 text-muted-foreground",
                )}
              >
                <div className="w-3 h-3 rounded-full bg-slate-400 shrink-0 shadow-xs" />
                <div>
                  <span className="text-xs font-semibold block">
                    {ar ? "حساب معطل (Inactive)" : "Inactive Account"}
                  </span>
                  <span className="text-xs text-muted-foreground block">
                    {ar
                      ? "حظر تسجيل الدخول مؤقتاً"
                      : "Sign-in blocked temporarily"}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="bg-slate-100/70 dark:bg-slate-900/70 border-t border-border/70 p-4 px-6 flex items-center justify-between">
          <div className="text-xs text-muted-foreground flex items-center gap-1.5">
            <span>
              {ar
                ? "سيتم تطبيق الصلاحيات الافتراضية للدور فور الإنشاء."
                : "Role baseline permissions are automatically applied."}
            </span>
          </div>
          <div className="flex items-center gap-2.5">
            <Button
              type="button"
              variant="outline"
              onClick={() => setIsOpen(false)}
              className="border-border/80"
            >
              {ar ? "إلغاء" : "Cancel"}
            </Button>
            <Button
              type="button"
              onClick={onSubmit}
              disabled={createMutation.isPending}
              className="bg-sidebar hover:bg-sidebar/90 text-white font-medium shadow-sm transition-all hover:shadow-md min-w-32"
            >
              {createMutation.isPending ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  {ar ? "جاري الإنشاء..." : "Creating..."}
                </>
              ) : (
                <>
                  <Plus className="w-4 h-4 mr-1.5" />
                  {ar ? "إنشاء المستخدم" : "Create User"}
                </>
              )}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
