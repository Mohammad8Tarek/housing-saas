import { useEffect, useMemo, useState } from "react";
import { useLocation } from "wouter";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { useAuth, storeToken } from "@/context/AuthContext";
import { useLanguage } from "@/context/LanguageContext";
import { useQueryClient } from "@tanstack/react-query";
import {
  useLogin,
  getGetMeQueryKey,
  customFetch,
} from "@workspace/api-client-react";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  Home,
  Clock,
  Globe,
  KeyRound,
  Eye,
  EyeOff,
  ShieldCheck,
} from "lucide-react";
import { toast } from "sonner";
import { Loader } from "@/components/ui/loader";
import { Checkbox } from "@/components/ui/checkbox";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { ForgotPasswordModal } from "@/components/ForgotPasswordModal";

export default function Login() {
  const queryClient = useQueryClient();
  const { isAuthenticated } = useAuth();
  const [, setLocation] = useLocation();
  const { language, dir, setLanguage } = useLanguage();

  const [showPassword, setShowPassword] = useState(false);
  const [keepLoggedIn, setKeepLoggedIn] = useState(false);
  const [logoutMsg, setLogoutMsg] = useState<string | null>(null);
  const [lockoutMsg, setLockoutMsg] = useState<{
    message: string;
    retryAfter?: number;
  } | null>(null);
  const [remainingAttempts, setRemainingAttempts] = useState<{
    count: number;
    max: number;
  } | null>(null);
  const [forgotPasswordOpen, setForgotPasswordOpen] = useState(false);
  // Second login step (two-step verification): the password was right and
  // the server is waiting for the authenticator code.
  const [mfaStep, setMfaStep] = useState<{ variables: any } | null>(null);
  const [mfaCode, setMfaCode] = useState("");
  const [mfaBusy, setMfaBusy] = useState(false);

  const isAr = language === "ar";

  const loginSchema = useMemo(
    () =>
      z.object({
        username: z
          .string()
          .min(1, isAr ? "اسم المستخدم مطلوب" : "Username is required"),
        password: z
          .string()
          .min(1, isAr ? "كلمة المرور مطلوبة" : "Password is required"),
      }),
    [isAr],
  );

  useEffect(() => {
    const reason = sessionStorage.getItem("auth_logout_reason");
    if (!reason) return;

    sessionStorage.removeItem("auth_logout_reason");
    setLogoutMsg(
      reason === "timeout"
        ? isAr
          ? "انتهت جلستك بسبب عدم النشاط لمدة 30 دقيقة."
          : "Your session expired after 30 minutes of inactivity."
        : isAr
          ? "يرجى تسجيل الدخول مجدداً."
          : "Please sign in again.",
    );
  }, [isAr]);

  useEffect(() => {
    if (isAuthenticated) {
      setLocation("/dashboard");
    }
  }, [isAuthenticated, setLocation]);

  const form = useForm<z.infer<typeof loginSchema>>({
    resolver: zodResolver(loginSchema),
    defaultValues: { username: "", password: "" },
  });

  // Prefill saved username if Remember Me was previously checked
  useEffect(() => {
    try {
      const savedUser = localStorage.getItem("saved_login_username");
      if (savedUser) {
        form.setValue("username", savedUser);
        setKeepLoggedIn(true);
      }
    } catch {}
  }, [form]);

  const loginMutation = useLogin({
    mutation: {
      onSuccess: (data: any, variables: any) => {
        if (data?.twoFactorRequired) {
          setLockoutMsg(null);
          setRemainingAttempts(null);
          setMfaCode("");
          setMfaStep({ variables });
          return;
        }
        completeLogin(data, variables);
      },
      onError: (error: any) => onLoginError(error),
    },
  });

  function completeLogin(data: any, variables: any) {
    setLockoutMsg(null);
    setRemainingAttempts(null);
    // Cookie-only sign-in: clear anything older versions kept in storage.
    storeToken(null, keepLoggedIn);

    const submittedUser =
      variables?.data?.username || form.getValues("username");
    const submittedPass =
      variables?.data?.password || form.getValues("password");

    // Save or clear remembered username
    try {
      if (keepLoggedIn && submittedUser) {
        localStorage.setItem("saved_login_username", submittedUser);
      } else {
        localStorage.removeItem("saved_login_username");
      }
    } catch {}

    // Prompt browser password manager / Credential Management API to store credentials upon SUCCESS
    if (
      typeof window !== "undefined" &&
      "credentials" in navigator &&
      (window as any).PasswordCredential &&
      submittedUser &&
      submittedPass
    ) {
      try {
        const cred = new (window as any).PasswordCredential({
          id: submittedUser,
          password: submittedPass,
          name: submittedUser,
        });
        navigator.credentials.store(cred).catch(() => {});
      } catch {}
    }

    if (data?.user) {
      queryClient.setQueryData(getGetMeQueryKey(), data.user);
    }
    toast.success(isAr ? "تم تسجيل الدخول بنجاح" : "Logged in successfully");
    setLocation("/dashboard");
  }

  function onLoginError(error: any) {
    // ApiError stores parsed body in error.data, not error.response.data
    const errBody = error?.data ?? error?.response?.data;
    const code = errBody?.code;
    const errMsg = errBody?.error || errBody?.message || "";

    if (code === "ACCOUNT_LOCKED") {
      const mins = errBody?.retryAfterMinutes ?? 15;
      setLockoutMsg({
        message: isAr
          ? `الحساب مقفل. حاول مرة أخرى بعد ${mins} دقيقة`
          : `Account locked. Try again in ${mins} minute${mins > 1 ? "s" : ""}`,
        retryAfter: mins,
      });
      setRemainingAttempts(null);
    } else if (code === "INVALID_CREDENTIALS") {
      // The server no longer says how many attempts are left: that told
      // anyone whether a username exists.
      setLockoutMsg(null);
      setRemainingAttempts(null);
      toast.error(isAr ? "فشل تسجيل الدخول" : "Login Failed", {
        description: isAr
          ? "اسم المستخدم أو كلمة المرور غير صحيحة. الحساب يُقفل مؤقتاً بعد عدة محاولات خاطئة."
          : "Wrong username or password. The account is locked for a while after several failed attempts.",
      });
    } else {
      setLockoutMsg(null);
      setRemainingAttempts(null);
      toast.error(isAr ? "فشل تسجيل الدخول" : "Login Failed", {
        description:
          errMsg ||
          (isAr
            ? "بيانات الاعتماد غير صحيحة، يرجى المحاولة مرة أخرى."
            : "Invalid credentials, please try again."),
      });
    }
  }

  const verifyMfa = async () => {
    if (!mfaStep || mfaCode.trim().length < 6) return;
    setMfaBusy(true);
    try {
      const data = await customFetch<any>("/api/auth/2fa/verify", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code: mfaCode.trim() }),
      });
      setMfaStep(null);
      completeLogin(data, mfaStep.variables);
    } catch (error: any) {
      const body = error?.data ?? {};
      if (body.code === "TWO_FACTOR_INVALID") {
        setMfaCode("");
        toast.error(isAr ? "الكود غير صحيح" : "Wrong code", {
          description:
            body.attemptsLeft != null
              ? isAr
                ? `باقي ${body.attemptsLeft} محاولات`
                : `${body.attemptsLeft} attempts left`
              : undefined,
        });
      } else {
        // Expired, too many tries or account locked: start again.
        setMfaStep(null);
        onLoginError(error);
      }
    } finally {
      setMfaBusy(false);
    }
  };

  const onSubmit = (values: z.infer<typeof loginSchema>) => {
    loginMutation.mutate({ data: values });
  };

  return (
    <div
      className="min-h-[100dvh] flex bg-[#F6F3ED] selection:bg-primary/20"
      dir={dir}
    >
      {/* ---------- brand panel ---------- */}
      <div
        className="relative hidden w-[46%] flex-col overflow-hidden text-white lg:flex"
        style={{
          backgroundImage:
            "radial-gradient(120% 78% at 6% 108%, rgba(224,192,112,0.22) 0%, rgba(224,192,112,0) 58%), radial-gradient(90% 70% at 94% -12%, rgba(255,255,255,0.10) 0%, rgba(255,255,255,0) 62%), linear-gradient(158deg, #14385A 0%, #0F2A44 44%, #071829 100%)",
        }}
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            backgroundImage:
              "linear-gradient(90deg, rgba(255,255,255,0.055) 1px, transparent 1px)",
            backgroundSize: "78px 100%",
            opacity: 0.75,
          }}
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute bottom-0 top-0 w-px"
          style={{
            insetInlineEnd: 0,
            backgroundImage:
              "linear-gradient(180deg, rgba(224,192,112,0) 0%, rgba(224,192,112,0.55) 28%, rgba(224,192,112,0.14) 72%, rgba(224,192,112,0) 100%)",
          }}
        />

        <div className="relative z-10 flex h-full flex-col justify-between px-[54px] pb-10 pt-[52px]">
          <div>
            <div className="flex items-center gap-[18px]">
              <span
                className="grid h-[54px] w-[54px] place-items-center rounded-[15px] border border-[#E0C070]/45 bg-white/[0.045]"
                style={{ boxShadow: "inset 0 1px 0 rgba(255,255,255,0.08)" }}
              >
                <Home
                  className="h-[26px] w-[26px] text-[#E0C070]"
                  strokeWidth={1.3}
                />
              </span>
              <span
                className="font-bold leading-none"
                style={{
                  fontFamily:
                    "'Iowan Old Style','Palatino Linotype',Palatino,Georgia,'Times New Roman',serif",
                  fontSize: "clamp(38px, 4vw, 58px)",
                  letterSpacing: "-0.035em",
                }}
              >
                Bed<span className="text-[#E0C070]">Ops</span>
              </span>
            </div>

            <span
              className="mb-[15px] mt-6 block h-px w-16"
              style={{
                background:
                  "linear-gradient(90deg, #d4b060 0%, rgba(212,176,96,0) 100%)",
              }}
            />

            <p
              className="font-semibold uppercase text-[#E0C070]/90"
              style={{
                fontSize: isAr ? 13 : 11,
                letterSpacing: isAr ? 0 : "0.26em",
              }}
            >
              {isAr ? "إدارة الإقامة" : "Accommodation Management"}
            </p>
          </div>

          <p className="max-w-[34ch] text-[15.5px] leading-[1.75] text-white/[0.66]">
            {isAr
              ? "مكان واحد لإدارة الإقامة: التسكين، الإشغال، الصيانة، والتقارير في كل العقارات."
              : "One place for accommodation: assignments, occupancy, maintenance, and reporting across every property."}
          </p>

          <p className="text-[12.5px] text-white/[0.42]">
            &copy; {new Date().getFullYear()} BedOps
          </p>
        </div>
      </div>

      {/* ---------- form side ---------- */}
      <div
        className="relative flex flex-1 items-center justify-center p-5 sm:p-8 lg:p-12"
        style={{
          background:
            "radial-gradient(85% 55% at 50% 0%, #FFFFFF 0%, #F6F3ED 72%)",
        }}
      >
        <div className="w-full max-w-[404px]">
          <div className="mb-3 flex justify-end">
            <button
              type="button"
              onClick={() => setLanguage(isAr ? "en" : "ar")}
              aria-label={isAr ? "Switch to English" : "التبديل إلى العربية"}
              className="inline-flex h-[34px] items-center gap-2 rounded-full border border-[#E5DFD3] bg-white/75 px-3.5 text-[12.5px] font-semibold text-[#3C4A5A] transition-colors hover:border-[#C9BFAA] hover:bg-white"
            >
              <Globe className="h-4 w-4 text-[#A98E4F]" />
              {isAr ? "English" : "العربية"}
            </button>
          </div>

          <div className="mb-5 flex items-center gap-3 lg:hidden">
            <span className="grid h-[42px] w-[42px] place-items-center rounded-xl border border-[#0F2A44]/15 bg-white">
              <Home
                className="h-[22px] w-[22px] text-[#0F2A44]"
                strokeWidth={1.3}
              />
            </span>
            <div>
              <p
                className="font-bold leading-none text-[#0F2A44]"
                style={{
                  fontFamily:
                    "'Iowan Old Style','Palatino Linotype',Palatino,Georgia,'Times New Roman',serif",
                  fontSize: 27,
                  letterSpacing: "-0.03em",
                }}
              >
                Bed<span className="text-[#A98E4F]">Ops</span>
              </p>
              <p
                className="mt-1 font-semibold uppercase text-[#6C7887]"
                style={{
                  fontSize: isAr ? 11 : 9.5,
                  letterSpacing: isAr ? 0 : "0.2em",
                }}
              >
                {isAr ? "إدارة الإقامة" : "Accommodation Management"}
              </p>
            </div>
          </div>

          <div
            className="animate-in fade-in rounded-[18px] border border-[#EDE8DE] bg-white px-6 pb-6 pt-7 duration-500 sm:px-8 sm:pb-7 sm:pt-[34px]"
            style={{
              boxShadow:
                "0 28px 64px -34px rgba(15,42,68,0.42), 0 2px 6px -3px rgba(15,42,68,0.08)",
            }}
          >
            {logoutMsg && (
              <Alert
                variant="destructive"
                className="mb-4 flex items-start gap-2 rounded-[10px]"
              >
                <Clock className="mt-0.5 h-4 w-4 shrink-0" />
                <AlertDescription>{logoutMsg}</AlertDescription>
              </Alert>
            )}

            {lockoutMsg && (
              <Alert
                variant="destructive"
                className="mb-4 rounded-[10px] border-red-300 bg-red-50"
              >
                <AlertDescription className="text-sm font-medium">
                  {lockoutMsg.message}
                </AlertDescription>
              </Alert>
            )}

            {remainingAttempts && (
              <Alert className="mb-4 rounded-[10px] border-amber-300 bg-amber-50 text-amber-800">
                <AlertDescription className="text-sm font-medium">
                  {isAr
                    ? `متبقي ${remainingAttempts.count} من أصل ${remainingAttempts.max} محاولات قبل قفل الحساب`
                    : `${remainingAttempts.count} of ${remainingAttempts.max} attempts remaining before account lockout`}
                </AlertDescription>
              </Alert>
            )}

            <h3
              className="text-[#0F2A44]"
              style={{
                fontFamily: isAr
                  ? "inherit"
                  : "'Iowan Old Style','Palatino Linotype',Palatino,Georgia,'Times New Roman',serif",
                fontSize: isAr ? 25 : 29,
                fontWeight: isAr ? 700 : 500,
                letterSpacing: isAr ? 0 : "-0.012em",
                lineHeight: 1.2,
              }}
            >
              {isAr ? "مرحباً بعودتك" : "Welcome back"}
            </h3>
            <p className="mb-[26px] mt-[7px] text-[14.5px] leading-[1.55] text-[#6C7887]">
              {isAr
                ? "يرجى إدخال بيانات الدخول للمتابعة"
                : "Please enter your details to sign in"}
            </p>

            {mfaStep ? (
              <div className="space-y-5">
                <div className="flex items-start gap-3 rounded-[10px] border border-[#E5DFD3] bg-[#F8F5EF] p-4">
                  <ShieldCheck className="h-6 w-6 shrink-0 text-[#0F2A44]" />
                  <div className="text-sm">
                    <div className="font-bold text-[#0F2A44]">
                      {isAr ? "التحقق بخطوتين" : "Two-step verification"}
                    </div>
                    <div className="mt-1 leading-[1.7] text-[#6C7887]">
                      {isAr
                        ? "اكتب الكود المكوّن من 6 أرقام من تطبيق المصادقة على موبايلك. لو الموبايل مش معاك اكتب كود من أكواد الاسترجاع."
                        : "Enter the 6-digit code from the authenticator app on your phone. Without your phone, enter one of your recovery codes."}
                    </div>
                  </div>
                </div>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    verifyMfa();
                  }}
                  className="space-y-4"
                >
                  <Input
                    autoFocus
                    dir="ltr"
                    inputMode="text"
                    autoComplete="one-time-code"
                    maxLength={20}
                    placeholder="123456"
                    value={mfaCode}
                    onChange={(e) => setMfaCode(e.target.value)}
                    className="h-12 rounded-[10px] border-[#E5DFD3] bg-white text-center font-mono text-xl tracking-[0.4em] focus-visible:border-[#0F2A44] focus-visible:ring-[#d4b060]/30"
                    aria-label={isAr ? "كود التحقق" : "Verification code"}
                  />
                  <Button
                    type="submit"
                    className="h-[50px] w-full rounded-[10px] bg-[#0F2A44] text-[15.5px] font-semibold text-white hover:bg-[#0B2137]"
                    disabled={mfaBusy || mfaCode.trim().length < 6}
                  >
                    {mfaBusy ? <Loader /> : isAr ? "تأكيد" : "Verify"}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    className="w-full text-[#3C4A5A] hover:bg-[#F4F1EA] hover:text-[#0F2A44]"
                    onClick={() => setMfaStep(null)}
                  >
                    {isAr ? "رجوع" : "Back"}
                  </Button>
                </form>
              </div>
            ) : (
              <Form {...form}>
                <form
                  method="post"
                  autoComplete="on"
                  onSubmit={form.handleSubmit(onSubmit)}
                  className="space-y-4"
                >
                  <FormField
                    control={form.control}
                    name="username"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="mb-2 text-[13px] font-semibold text-[#3C4A5A]">
                          {isAr ? "اسم المستخدم" : "Username"}
                        </FormLabel>
                        <FormControl>
                          <Input
                            {...field}
                            id="username"
                            name="username"
                            type="text"
                            placeholder={
                              isAr ? "أدخل اسم المستخدم" : "Enter your username"
                            }
                            autoComplete="username"
                            autoFocus
                            spellCheck={false}
                            autoCapitalize="none"
                            autoCorrect="off"
                            className="h-[50px] rounded-[10px] border-[#E5DFD3] bg-white px-3.5 text-[15.5px] placeholder:text-[#A7B1BC] focus-visible:border-[#0F2A44] focus-visible:ring-[#d4b060]/25"
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="password"
                    render={({ field }) => (
                      <FormItem>
                        <div className="mb-2 flex items-baseline justify-between gap-3">
                          <FormLabel className="text-[13px] font-semibold text-[#3C4A5A]">
                            {isAr ? "كلمة المرور" : "Password"}
                          </FormLabel>
                          <button
                            type="button"
                            onClick={() => setForgotPasswordOpen(true)}
                            className="border-b border-[#A98E4F]/45 pb-px text-[12.5px] font-semibold text-[#0F2A44] transition-colors hover:border-[#A98E4F] hover:text-[#A98E4F]"
                          >
                            {isAr ? "نسيت كلمة المرور؟" : "Forgot password?"}
                          </button>
                        </div>
                        <FormControl>
                          <div className="relative">
                            <KeyRound
                              className={`absolute ${isAr ? "right-3" : "left-3"} top-1/2 h-4 w-4 -translate-y-1/2 text-[#97A3B0]`}
                            />
                            <Input
                              {...field}
                              id="password"
                              name="password"
                              type={showPassword ? "text" : "password"}
                              placeholder="••••••••"
                              autoComplete="current-password"
                              className="h-[50px] rounded-[10px] border-[#E5DFD3] bg-white px-10 text-[15.5px] placeholder:text-[#A7B1BC] focus-visible:border-[#0F2A44] focus-visible:ring-[#d4b060]/25"
                            />
                            <button
                              type="button"
                              onClick={() => setShowPassword((v) => !v)}
                              className={`absolute ${isAr ? "left-3" : "right-3"} top-1/2 -translate-y-1/2 rounded-md p-1 text-[#7A8794] transition-colors hover:bg-[#F4F1EA] hover:text-[#0F2A44]`}
                              tabIndex={-1}
                              aria-label={
                                showPassword
                                  ? isAr
                                    ? "إخفاء كلمة المرور"
                                    : "Hide password"
                                  : isAr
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
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <label
                    htmlFor="keep-logged"
                    className="group flex cursor-pointer items-center gap-2.5 pb-1"
                  >
                    <Checkbox
                      checked={keepLoggedIn}
                      onCheckedChange={(v) => setKeepLoggedIn(!!v)}
                      id="keep-logged"
                      className="h-[17px] w-[17px] rounded-[5px] border-[#C9C1B1] data-[state=checked]:border-[#0F2A44] data-[state=checked]:bg-[#0F2A44]"
                    />
                    <span className="select-none text-[13.5px] font-medium text-[#55636F] transition-colors group-hover:text-[#0F2A44]">
                      {isAr ? "تذكرني" : "Remember me"}
                    </span>
                  </label>

                  <Button
                    type="submit"
                    className="h-[50px] w-full rounded-[10px] bg-[#0F2A44] text-[15.5px] font-semibold text-white shadow-[0_12px_26px_-14px_rgba(15,42,68,0.65)] transition-colors hover:bg-[#0B2137]"
                    disabled={loginMutation.isPending}
                  >
                    {loginMutation.isPending ? (
                      <span className="flex items-center">
                        <Loader
                          className={isAr ? "ml-2 h-4 w-4" : "mr-2 h-4 w-4"}
                        />
                        {isAr ? "جاري الدخول..." : "Signing in..."}
                      </span>
                    ) : isAr ? (
                      "تسجيل الدخول"
                    ) : (
                      "Sign In"
                    )}
                  </Button>
                </form>
              </Form>
            )}

            <p className="mt-[26px] border-t border-[#EFEAE0] pt-5 text-center text-[12.5px] leading-[1.6] text-[#8B96A1]">
              {isAr
                ? "محتاج حساب؟ كلّم مسؤول السكن."
                : "Need an account? Contact your housing administrator."}
            </p>
          </div>

          <p className="mt-[22px] text-center text-[11.5px] text-[#A6AFB8] lg:hidden">
            &copy; {new Date().getFullYear()} BedOps
          </p>
        </div>
      </div>

      <ForgotPasswordModal
        open={forgotPasswordOpen}
        onOpenChange={setForgotPasswordOpen}
        onSuccess={(username) => {
          if (username) {
            form.setValue("username", username);
            setTimeout(() => {
              form.setFocus("password");
            }, 100);
          }
        }}
      />
    </div>
  );
}
