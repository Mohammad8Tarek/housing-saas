import { useState, useEffect, useRef, useCallback } from "react";
import { useLocation } from "wouter";
import {
  Loader2,
  Languages,
  Fingerprint,
  AlertCircle,
  Check,
  Eye,
  EyeOff,
  User,
  Lock,
  ShieldCheck,
  HelpCircle,
  X,
  Wrench,
  Home,
} from "lucide-react";
import { useTheme } from "../lib/theme";
import {
  apiFetch,
  saveSessionId,
  setCachedSessionId,
  clearSessionCache,
} from "../lib/api";
import { clearPortalQueryCache } from "../lib/query-client";
import { useBiometric } from "../hooks/useBiometric";
import { Preferences } from "@capacitor/preferences";
import { Capacitor } from "@capacitor/core";
import { MotionButton } from "../components/motion-primitives";
import { LoginSignatureTransition } from "../components/PageTransition";
import { hapticFeedback } from "../lib/haptics";
import { toast } from "sonner";

const isNative = Capacitor.isNativePlatform();

export default function Login() {
  const [, setLocation] = useLocation();
  const { t, lang, toggleLang } = useTheme();
  const isRtl = lang === "ar";
  const [employeeId, setEmployeeId] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [showSignature, setShowSignature] = useState(false);
  const [error, setError] = useState("");
  // Licensing: a suspended property must show a clear notice, not a raw 403.
  const [suspended, setSuspended] = useState<string>("");
  const [checkingSession, setCheckingSession] = useState(true);
  const [rememberMe, setRememberMe] = useState(true);
  const [useFingerprint, setUseFingerprint] = useState(true);
  const [showBiometricBtn, setShowBiometricBtn] = useState(false);
  const [showDefaultPwHint, setShowDefaultPwHint] = useState(false);
  const biometric = useBiometric();
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const loadCheckboxDefaults = useCallback(async () => {
    try {
      if (isNative) {
        const { value: rm } = await Preferences.get({
          key: "login_remember_me",
        });
        const { value: uf } = await Preferences.get({
          key: "login_use_fingerprint",
        });
        if (rm !== null) setRememberMe(rm === "true");
        if (uf !== null) setUseFingerprint(uf === "true");
        else setUseFingerprint(true);
      } else {
        const rm = localStorage.getItem("login_remember_me");
        if (rm !== null) setRememberMe(rm === "true");
        const savedEmpId = localStorage.getItem("saved_portal_employee_id");
        if (savedEmpId) setEmployeeId(savedEmpId);
      }
    } catch {}
  }, []);

  const checkSavedSession = useCallback(async () => {
    try {
      if (isNative) {
        const { value: sessionOnly } = await Preferences.get({
          key: "login_session_only",
        });
        if (sessionOnly === "true") {
          await Preferences.remove({ key: "portal_employee" });
          await Preferences.remove({ key: "session_id" });
          await Preferences.remove({ key: "login_session_only" });
          clearSessionCache();
          setCheckingSession(false);
          return;
        }
        const { value: empJson } = await Preferences.get({
          key: "portal_employee",
        });
        if (!empJson) {
          setCheckingSession(false);
          return;
        }
        sessionStorage.setItem("portal_employee", empJson);
        const { value: sid } = await Preferences.get({ key: "session_id" });
        if (sid) {
          sessionStorage.setItem("session_id", sid);
          setCachedSessionId(sid);
        }
        setLocation("/dashboard");
        return;
      } else {
        const empJson =
          sessionStorage.getItem("portal_employee") ||
          localStorage.getItem("portal_employee");
        if (!empJson) {
          setCheckingSession(false);
          return;
        }
        sessionStorage.setItem("portal_employee", empJson);
        const sid =
          sessionStorage.getItem("session_id") ||
          localStorage.getItem("session_id");
        if (sid) {
          sessionStorage.setItem("session_id", sid);
          setCachedSessionId(sid);
        }
        setLocation("/dashboard");
        return;
      }
    } catch {}
    setCheckingSession(false);
  }, [setLocation]);

  useEffect(() => {
    checkSavedSession();
    loadCheckboxDefaults();
  }, [checkSavedSession, loadCheckboxDefaults]);

  const doLogin = useCallback(
    async (empId: string, pass: string) => {
      const res = await apiFetch("/api/portal-auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          profileId: empId.trim(),
          employeeId: empId.trim(),
          password: pass,
        }),
      });
      await saveSessionId(res);
      const data = await res.json();
      if (!res.ok) {
        const failure: any = new Error(data.message || t("login.failed"));
        failure.code = data.code;
        failure.messageEn = data.messageEn;
        throw failure;
      }
      const empObj = data.employee ||
        data.profile || { profileId: empId.trim() };
      // A different resident may use this device: never show the previous user's cached data.
      clearPortalQueryCache();
      const empJson = JSON.stringify(empObj);
      sessionStorage.setItem("portal_employee", empJson);
      if (rememberMe) {
        localStorage.setItem("portal_employee", empJson);
      } else {
        localStorage.removeItem("portal_employee");
      }
      if (isNative) {
        await Preferences.set({ key: "portal_employee", value: empJson });
      }
      if (data.sessionId) {
        sessionStorage.setItem("session_id", data.sessionId);
        if (rememberMe) {
          localStorage.setItem("session_id", data.sessionId);
        } else {
          localStorage.removeItem("session_id");
        }
        setCachedSessionId(data.sessionId);
        if (isNative) {
          await Preferences.set({ key: "session_id", value: data.sessionId });
        }
      }
      return data;
    },
    [t, rememberMe],
  );

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!employeeId.trim() || !password.trim()) {
      setError(
        isRtl
          ? "يرجى إدخال كود الموظف أو رقم الإقامة وكلمة المرور"
          : "Please enter your employee ID and password",
      );
      return;
    }
    setIsLoading(true);
    setError("");
    try {
      const data = await doLogin(employeeId, password);

      // Save credentials for Web Credential Management API if available
      if (
        typeof window !== "undefined" &&
        "credentials" in navigator &&
        (window as any).PasswordCredential
      ) {
        try {
          const cred = new (window as any).PasswordCredential({
            id: employeeId.trim(),
            password: password,
            name: employeeId.trim(),
          });
          navigator.credentials.store(cred).catch(() => {});
        } catch {}
      }

      // Save remember-me state
      localStorage.setItem("login_remember_me", String(rememberMe));
      if (rememberMe) {
        localStorage.setItem("saved_portal_employee_id", employeeId.trim());
      } else {
        localStorage.removeItem("saved_portal_employee_id");
      }
      if (isNative) {
        await Preferences.set({
          key: "login_remember_me",
          value: String(rememberMe),
        });
        await Preferences.set({
          key: "login_use_fingerprint",
          value: String(useFingerprint),
        });
        if (useFingerprint && biometric.isAvailable) {
          await biometric.saveCredentials(employeeId.trim(), password);
        } else if (!useFingerprint) {
          await biometric.deleteCredentials();
        }
        await Preferences.set({
          key: "login_session_only",
          value: String(!rememberMe),
        });
      }

      await hapticFeedback("medium");
      toast.success(
        isRtl
          ? "أهلاً بك! تم تسجيل الدخول بنجاح"
          : "Welcome back! Signed in successfully",
      );

      if (data.mustChangePassword) {
        setLocation("/change-password");
      } else {
        setShowSignature(true);
      }
    } catch (err: unknown) {
      await hapticFeedback("heavy");
      const code = (err as any)?.code;
      if (code === "PROPERTY_SUSPENDED") {
        setSuspended(
          isRtl
            ? (err as any)?.message ||
                "تم إيقاف تشغيل هذا العقار. تواصل مع مسؤول BedOps."
            : (err as any)?.messageEn ||
                "This property's operation has been suspended. Contact your BedOps administrator.",
        );
        return;
      }
      const msg = err instanceof Error ? err.message : String(err);
      setError(msg);
    } finally {
      setIsLoading(false);
    }
  };

  const handleSupportAction = (type: "password" | "access") => {
    if (type === "password") {
      setLocation("/forgot-password");
      return;
    }
    const email = "bedopss.app@gmail.com";
    const subject = isRtl
      ? "طلب تفعيل دخول لبوابة إدارة الإقامة"
      : "Housing Portal Access Request";
    const body = isRtl
      ? `أرغب في الحصول على صلاحيات الدخول للبوابة.\nمعرف الموظف: ${employeeId || "—"}`
      : `I would like to request access to the resident portal.\nEmployee ID: ${employeeId || "—"}`;
    window.location.href = `mailto:${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  };

  const handleBiometricLogin = async () => {
    setIsLoading(true);
    setError("");
    try {
      const success = await biometric.authenticate(
        isRtl
          ? "تسجيل الدخول ببصمة الإصبع أو الوجه"
          : "Login with Fingerprint or Face ID",
      );
      if (!success) {
        setIsLoading(false);
        return;
      }
      const creds = await biometric.getCredentials();
      if (!creds) {
        setError(
          isRtl
            ? "لا توجد بيانات بيومترية مسجلة. يرجى تسجيل الدخول بكلمة المرور أولاً."
            : "No biometric credentials saved. Please sign in with password first.",
        );
        setIsLoading(false);
        return;
      }
      const data = await doLogin(creds.username, creds.password);
      if (data.mustChangePassword) setLocation("/change-password");
      else setLocation("/dashboard");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (biometric.isAvailable) {
      biometric.getCredentials().then((creds) => {
        setShowBiometricBtn(!!creds);
      });
    }
  }, [biometric.isAvailable, biometric.getCredentials]);

  if (checkingSession) {
    return (
      <div className="min-h-dvh bg-[#0A1520] flex items-center justify-center p-4">
        <div className="flex flex-col items-center gap-4 text-center">
          <img
            src="/brand/bedops-mark-ivory.svg"
            alt=""
            aria-hidden="true"
            className="h-16 w-16 animate-pulse"
          />
          <div className="space-y-1">
            <h3 className="font-bold text-white text-lg tracking-wider">
              BedOps
            </h3>
            <p className="text-xs text-white/50">
              {isRtl ? "جاري التحقق من الجلسة..." : "Checking session..."}
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (suspended) {
    return (
      <div className="min-h-dvh bg-[#0A0B10] text-white flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-3xl border border-rose-500/30 bg-rose-500/10 p-7 text-center space-y-4">
          <div className="mx-auto w-14 h-14 rounded-2xl bg-rose-500/20 flex items-center justify-center">
            <Lock className="w-7 h-7 text-rose-300" />
          </div>
          <h1 className="text-lg font-bold">
            {isRtl ? "تشغيل العقار موقوف" : "Property suspended"}
          </h1>
          <p className="text-sm text-rose-100/80 leading-relaxed">
            {suspended}
          </p>
          <p className="text-xs text-white/40">
            {isRtl
              ? "البوابة غير متاحة مؤقتاً. تواصل مع مسؤول BedOps."
              : "The resident portal is temporarily unavailable. Contact your BedOps administrator."}
          </p>
          <button
            type="button"
            onClick={() => setSuspended("")}
            className="mt-2 px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-sm font-semibold"
          >
            {isRtl ? "رجوع" : "Back"}
          </button>
        </div>
      </div>
    );
  }

  const serif =
    "'Iowan Old Style','Palatino Linotype',Palatino,Georgia,'Times New Roman',serif";
  const supportEmail = "bedopss.app@gmail.com";
  const fieldClass =
    "w-full rounded-[10px] border border-[#DDD6C8] bg-white py-3.5 text-[15.5px] text-[#0F2A44] outline-none transition-all placeholder:text-[#9AA5B1] hover:border-[#C9BFAA] focus:border-[#0F2A44] focus:ring-2 focus:ring-[#D4B060]/30 disabled:cursor-not-allowed disabled:bg-[#F4F1EA] disabled:text-[#7A8794]";

  const highlights = isRtl
    ? [
        { icon: Wrench, text: "اطلب الصيانة والنظافة وتابعها خطوة بخطوة" },
        { icon: Home, text: "غرفتك وتصاريح الاستضافة في مكان واحد" },
        { icon: ShieldCheck, text: "دخول آمن وبياناتك محفوظة بخصوصية" },
      ]
    : [
        {
          icon: Wrench,
          text: "Request maintenance and housekeeping, and track each step",
        },
        { icon: Home, text: "Your room and guest passes in one place" },
        {
          icon: ShieldCheck,
          text: "Secure sign-in, with your data kept private",
        },
      ];

  return (
    <div
      className="flex min-h-dvh flex-col bg-[#F6F3ED] text-[#0F2A44] [color-scheme:light] selection:bg-[#D4B060]/30 lg:flex-row"
      dir={isRtl ? "rtl" : "ltr"}
    >
      {/* ---------- brand panel (desktop) ---------- */}
      <aside
        className="relative hidden w-[46%] max-w-[760px] flex-col overflow-hidden text-white lg:flex"
        style={{
          backgroundImage:
            "radial-gradient(120% 78% at 6% 108%, rgba(224,192,112,0.20) 0%, rgba(224,192,112,0) 58%), radial-gradient(90% 70% at 94% -12%, rgba(255,255,255,0.09) 0%, rgba(255,255,255,0) 62%), linear-gradient(158deg, #14385A 0%, #0F2A44 44%, #071829 100%)",
        }}
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            backgroundImage:
              "linear-gradient(90deg, rgba(255,255,255,0.05) 1px, transparent 1px)",
            backgroundSize: "78px 100%",
          }}
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute bottom-0 top-0 w-px"
          style={{
            insetInlineEnd: 0,
            backgroundImage:
              "linear-gradient(180deg, rgba(224,192,112,0) 0%, rgba(224,192,112,0.5) 28%, rgba(224,192,112,0.12) 72%, rgba(224,192,112,0) 100%)",
          }}
        />
        <div className="relative z-10 flex h-full flex-col justify-between px-14 pb-10 pt-14 xl:px-16">
          <div className="flex items-center gap-4">
            <img
              src="/brand/bedops-mark-ivory.svg"
              alt=""
              aria-hidden="true"
              className="h-[52px] w-[52px] shrink-0"
            />
            <div>
              <span
                className="block font-bold leading-none"
                style={{
                  fontFamily: serif,
                  fontSize: 40,
                  letterSpacing: "-0.03em",
                }}
                dir="ltr"
              >
                Bed<span className="text-[#E0C070]">Ops</span>
              </span>
              <span
                className="mt-2 block font-semibold uppercase text-[#E0C070]/90"
                style={{
                  fontSize: isRtl ? 13 : 10.5,
                  letterSpacing: isRtl ? 0 : "0.24em",
                }}
              >
                {isRtl ? "بوابة المقيمين" : "Resident Portal"}
              </span>
            </div>
          </div>

          <div>
            <h1
              className="max-w-[16ch] text-white"
              style={{
                fontFamily: isRtl ? "inherit" : serif,
                fontSize: isRtl ? 42 : 46,
                fontWeight: isRtl ? 700 : 500,
                lineHeight: isRtl ? 1.35 : 1.12,
                letterSpacing: isRtl ? 0 : "-0.02em",
              }}
            >
              {isRtl ? "سكنك، بين يديك." : "Your stay, in your hands."}
            </h1>
            <p className="mt-5 max-w-[40ch] text-[16px] leading-[1.75] text-white/70">
              {isRtl
                ? "بوابة المقيمين لطلبات الصيانة والنظافة، وتصاريح الضيوف، ومتابعة كل ما يخص سكنك."
                : "The resident portal for maintenance and housekeeping requests, guest passes and everything about your accommodation."}
            </p>
            <ul className="mt-8 space-y-3.5">
              {highlights.map(({ icon: Icon, text }) => (
                <li
                  key={text}
                  className="flex items-center gap-3 text-[14.5px] text-white/85"
                >
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[#E0C070]/45 bg-[#E0C070]/10">
                    <Icon className="h-4 w-4 text-[#E0C070]" />
                  </span>
                  {text}
                </li>
              ))}
            </ul>
          </div>

          <p className="text-[12.5px] text-white/45">
            &copy; {new Date().getFullYear()} BedOps
          </p>
        </div>
      </aside>

      {/* ---------- mobile header ---------- */}
      <header
        className="flex items-center justify-between gap-3 px-5 pb-1 pt-5 sm:px-8 lg:hidden"
        style={{ paddingTop: "max(20px, env(safe-area-inset-top, 20px))" }}
      >
        <div className="flex items-center gap-3">
          <img
            src="/brand/bedops-mark-navy.svg"
            alt=""
            aria-hidden="true"
            className="h-10 w-10 shrink-0"
          />
          <div>
            <p
              className="font-bold leading-none text-[#0F2A44]"
              style={{
                fontFamily: serif,
                fontSize: 26,
                letterSpacing: "-0.03em",
              }}
              dir="ltr"
            >
              Bed<span className="text-[#A98E4F]">Ops</span>
            </p>
            <p
              className="mt-1 font-semibold uppercase text-[#6C7887]"
              style={{
                fontSize: isRtl ? 11.5 : 9.5,
                letterSpacing: isRtl ? 0 : "0.2em",
              }}
            >
              {isRtl ? "بوابة المقيمين" : "Resident Portal"}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={toggleLang}
            title={t("theme.language")}
            className="inline-flex h-10 items-center gap-2 rounded-full border border-[#DDD6C8] bg-white px-4 text-[13px] font-semibold text-[#3C4A5A]"
          >
            <Languages className="h-4 w-4 text-[#A98E4F]" />
            {lang === "ar" ? "English" : "العربية"}
          </button>
        </div>
      </header>

      {/* ---------- form side ---------- */}
      <main
        className="relative flex flex-1 flex-col"
        style={{
          background:
            "radial-gradient(85% 55% at 50% 0%, #FFFFFF 0%, #F6F3ED 72%)",
        }}
      >
        <div className="hidden justify-end px-10 pt-8 lg:flex">
          <button
            type="button"
            onClick={toggleLang}
            title={t("theme.language")}
            className="inline-flex h-[38px] cursor-pointer items-center gap-2 rounded-full border border-[#E5DFD3] bg-white/80 px-4 text-[13px] font-semibold text-[#3C4A5A] transition-colors hover:border-[#C9BFAA] hover:bg-white"
          >
            <Languages className="h-4 w-4 text-[#A98E4F]" />
            {lang === "ar" ? "English" : "العربية"}
          </button>
        </div>

        <div className="flex flex-1 items-center justify-center px-5 py-6 sm:px-8 lg:px-12">
          <div className="w-full max-w-[420px]">
            <p className="mb-5 px-1 text-[15px] leading-[1.7] text-[#55636F] lg:hidden">
              {isRtl
                ? "بوابتك لطلبات الصيانة والنظافة وتصاريح الضيوف."
                : "Your portal for maintenance, housekeeping and guest passes."}
            </p>

            <div
              className="rounded-[18px] border border-[#EAE4D8] bg-white px-6 pb-6 pt-7 sm:px-8 sm:pb-8 sm:pt-9"
              style={{
                boxShadow:
                  "0 28px 64px -34px rgba(15,42,68,0.40), 0 2px 6px -3px rgba(15,42,68,0.08)",
              }}
            >
              <h2
                className="text-[#0F2A44]"
                style={{
                  fontFamily: isRtl ? "inherit" : serif,
                  fontSize: isRtl ? 26 : 30,
                  fontWeight: isRtl ? 700 : 500,
                  letterSpacing: isRtl ? 0 : "-0.012em",
                  lineHeight: 1.25,
                }}
              >
                {isRtl ? "تسجيل الدخول" : "Sign in"}
              </h2>
              <p className="mb-6 mt-2 text-[14.5px] leading-[1.6] text-[#6C7887]">
                {isRtl
                  ? "أدخل كود الموظف أو رقم البروفايل وكلمة المرور."
                  : "Enter your employee ID and password to continue."}
              </p>

              <div aria-live="polite">
                {error && (
                  <div
                    role="alert"
                    className="mb-4 flex items-start gap-2.5 rounded-[10px] border border-red-200 bg-red-50 px-3.5 py-3 text-[13.5px] leading-[1.6] text-red-800"
                  >
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                    <span>{error}</span>
                  </div>
                )}
              </div>

              <form
                method="post"
                autoComplete="on"
                onSubmit={handleLogin}
                className="space-y-4"
              >
                <div>
                  <label
                    htmlFor="employeeId"
                    className="mb-2 block text-[13.5px] font-semibold text-[#2F3E4E]"
                  >
                    {isRtl
                      ? "كود الموظف / رقم البروفايل"
                      : "Employee ID / Profile ID"}
                  </label>
                  <div className="relative flex items-center">
                    <User className="pointer-events-none absolute start-3.5 h-4 w-4 text-[#97A3B0]" />
                    <input
                      ref={inputRef}
                      id="employeeId"
                      name="username"
                      type="text"
                      autoComplete="username"
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      value={employeeId}
                      onChange={(e) => setEmployeeId(e.target.value)}
                      placeholder={
                        isRtl ? "مثال: EMP-001 أو 1024" : "e.g. EMP-001 or 1024"
                      }
                      className={fieldClass}
                      style={{
                        paddingInlineStart: 40,
                        paddingInlineEnd: 40,
                        borderRadius: 10,
                      }}
                      required
                      disabled={isLoading}
                    />
                    {employeeId && !isLoading && (
                      <button
                        type="button"
                        onClick={() => setEmployeeId("")}
                        className="absolute end-2 flex h-8 w-8 items-center justify-center rounded-md text-[#7A8794] transition-colors hover:bg-[#F4F1EA] hover:text-[#0F2A44]"
                        title={isRtl ? "مسح" : "Clear"}
                        aria-label={isRtl ? "مسح" : "Clear"}
                      >
                        <X className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>

                <div>
                  <div className="mb-2 flex items-baseline justify-between gap-3">
                    <label
                      htmlFor="password"
                      className="text-[13.5px] font-semibold text-[#2F3E4E]"
                    >
                      {isRtl ? "كلمة المرور" : "Password"}
                    </label>
                    <button
                      type="button"
                      onClick={() => handleSupportAction("password")}
                      className="cursor-pointer text-[13px] font-semibold text-[#0F2A44] underline decoration-[#A98E4F]/50 underline-offset-4 transition-colors hover:text-[#8A7138]"
                    >
                      {isRtl ? "نسيت كلمة المرور؟" : "Forgot password?"}
                    </button>
                  </div>
                  <div className="relative flex items-center">
                    <Lock className="pointer-events-none absolute start-3.5 h-4 w-4 text-[#97A3B0]" />
                    <input
                      id="password"
                      name="password"
                      autoComplete="current-password"
                      type={showPassword ? "text" : "password"}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={
                        isRtl ? "أدخل كلمة المرور" : "Enter your password"
                      }
                      className={fieldClass}
                      style={{
                        paddingInlineStart: 40,
                        paddingInlineEnd: 44,
                        borderRadius: 10,
                      }}
                      required
                      disabled={isLoading}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute end-2 flex h-8 w-8 cursor-pointer items-center justify-center rounded-md text-[#7A8794] transition-colors hover:bg-[#F4F1EA] hover:text-[#0F2A44]"
                      title={
                        showPassword
                          ? isRtl
                            ? "إخفاء"
                            : "Hide"
                          : isRtl
                            ? "إظهار"
                            : "Show"
                      }
                      aria-label={
                        showPassword
                          ? isRtl
                            ? "إخفاء كلمة المرور"
                            : "Hide password"
                          : isRtl
                            ? "إظهار كلمة المرور"
                            : "Show password"
                      }
                    >
                      {showPassword ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                </div>

                <div className="space-y-3 pt-1">
                  <label className="group flex w-max cursor-pointer select-none items-center gap-2.5">
                    <input
                      type="checkbox"
                      checked={rememberMe}
                      onChange={(e) => setRememberMe(e.target.checked)}
                      className="peer sr-only"
                    />
                    <span
                      className={`flex h-[18px] w-[18px] items-center justify-center rounded-[5px] border transition-all peer-focus-visible:ring-2 peer-focus-visible:ring-[#D4B060]/50 ${
                        rememberMe
                          ? "border-[#0F2A44] bg-[#0F2A44]"
                          : "border-[#C9C1B1] bg-white group-hover:border-[#0F2A44]"
                      }`}
                    >
                      {rememberMe && (
                        <Check className="h-3 w-3 stroke-[3] text-white" />
                      )}
                    </span>
                    <span className="text-[14px] font-medium text-[#55636F] transition-colors group-hover:text-[#0F2A44]">
                      {isRtl
                        ? "تذكرني على هذا الجهاز"
                        : "Remember me on this device"}
                    </span>
                  </label>

                  {isNative && (
                    <label className="group flex w-max cursor-pointer select-none items-center gap-2.5">
                      <input
                        type="checkbox"
                        checked={useFingerprint}
                        onChange={(e) => setUseFingerprint(e.target.checked)}
                        className="peer sr-only"
                      />
                      <span
                        className={`flex h-[18px] w-[18px] items-center justify-center rounded-[5px] border transition-all peer-focus-visible:ring-2 peer-focus-visible:ring-[#D4B060]/50 ${
                          useFingerprint
                            ? "border-[#0F2A44] bg-[#0F2A44]"
                            : "border-[#C9C1B1] bg-white group-hover:border-[#0F2A44]"
                        }`}
                      >
                        {useFingerprint && (
                          <Check className="h-3 w-3 stroke-[3] text-white" />
                        )}
                      </span>
                      <span className="flex items-center gap-1.5 text-[14px] font-medium text-[#55636F] group-hover:text-[#0F2A44]">
                        <Fingerprint className="h-4 w-4 text-[#A98E4F]" />
                        {isRtl
                          ? "تفعيل الدخول بالبصمة / Face ID"
                          : "Enable Biometric / Face ID login"}
                      </span>
                    </label>
                  )}
                </div>

                <MotionButton
                  type="submit"
                  withTap
                  disabled={isLoading}
                  className="mt-1 flex h-[52px] w-full cursor-pointer items-center justify-center gap-2 rounded-[10px] bg-[#0F2A44] text-[16px] font-semibold text-white shadow-[0_12px_26px_-14px_rgba(15,42,68,0.65)] transition-colors hover:bg-[#0B2137] disabled:cursor-not-allowed disabled:opacity-80"
                >
                  {isLoading ? (
                    <>
                      <Loader2 className="h-5 w-5 animate-spin" />
                      <span>
                        {isRtl ? "جارٍ تسجيل الدخول..." : "Signing in..."}
                      </span>
                    </>
                  ) : (
                    <span>{isRtl ? "تسجيل الدخول" : "Sign in"}</span>
                  )}
                </MotionButton>
              </form>

              {isNative &&
                useFingerprint &&
                biometric.isAvailable &&
                showBiometricBtn && (
                  <div className="mt-5">
                    <div className="relative mb-4 flex items-center">
                      <div className="w-full border-t border-[#EFEAE0]" />
                      <span className="absolute inset-x-0 mx-auto w-max bg-white px-3 text-[12px] text-[#8B96A1]">
                        {isRtl ? "أو" : "or"}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={handleBiometricLogin}
                      disabled={isLoading}
                      className="flex h-[48px] w-full cursor-pointer items-center justify-center gap-2 rounded-[10px] border border-[#DDD6C8] bg-white text-[14.5px] font-semibold text-[#0F2A44] transition-colors hover:bg-[#F8F5EF] disabled:opacity-60"
                    >
                      {isLoading ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Fingerprint className="h-4 w-4 text-[#A98E4F]" />
                      )}
                      <span>
                        {isRtl
                          ? "الدخول بالبصمة / Face ID"
                          : "Sign in with biometrics"}
                      </span>
                    </button>
                  </div>
                )}

              <div className="mt-6 border-t border-[#EFEAE0] pt-4">
                <button
                  type="button"
                  onClick={() => setShowDefaultPwHint(!showDefaultPwHint)}
                  aria-expanded={showDefaultPwHint}
                  className="flex cursor-pointer items-center gap-1.5 text-[13px] font-medium text-[#55636F] transition-colors hover:text-[#0F2A44]"
                >
                  <HelpCircle className="h-4 w-4 text-[#A98E4F]" />
                  <span>
                    {isRtl
                      ? "أول مرة تسجل دخول للبوابة؟"
                      : "First time signing in?"}
                  </span>
                </button>
                {showDefaultPwHint && (
                  <div className="mt-3 space-y-1 rounded-[10px] border border-[#EADFC2] bg-[#FBF6E8] p-3.5 text-[13px] leading-[1.7] text-[#6B5A22]">
                    <p className="font-semibold">
                      {isRtl
                        ? "كلمة المرور الافتراضية لأول مرة هي: 1234"
                        : "Default initial password is: 1234"}
                    </p>
                    <p className="text-[12.5px] text-[#8A7638]">
                      {isRtl
                        ? "سيطلب منك النظام تلقائياً تعيين كلمة مرور شخصية جديدة فور تسجيل الدخول بنجاح."
                        : "You will be prompted to choose a new secure password immediately upon first sign-in."}
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        <footer className="px-5 pb-6 pt-2 text-center text-[12.5px] leading-[1.8] text-[#7B8793] sm:px-8">
          <p>
            {isRtl
              ? "تواجه مشكلة؟ راسل الدعم: "
              : "Having trouble? Email support: "}
            <button
              type="button"
              onClick={() => handleSupportAction("access")}
              dir="ltr"
              className="cursor-pointer font-semibold text-[#0F2A44] underline decoration-[#A98E4F]/50 underline-offset-4 hover:text-[#8A7138]"
            >
              {supportEmail}
            </button>
          </p>
          <p className="mt-1 flex items-center justify-center gap-1.5 text-[#97A3B0]">
            <Lock className="h-3 w-3" />
            {isRtl ? "اتصال مشفّر" : "Encrypted connection"}
            <span aria-hidden="true">·</span>
            &copy; {new Date().getFullYear()} BedOps
          </p>
        </footer>
      </main>

      {/* Signature Transition to Dashboard */}
      <LoginSignatureTransition
        show={showSignature}
        onComplete={() => {
          setShowSignature(false);
          setLocation("/dashboard");
        }}
      />
    </div>
  );
}
