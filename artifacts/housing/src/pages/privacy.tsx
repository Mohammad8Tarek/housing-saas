import { useEffect } from "react";
import { Link } from "wouter";
import { useLanguage } from "@/context/LanguageContext";

/**
 * Privacy policy. Public: it is linked from the login screen, so it must render
 * without a session. Text approved by the owner on 27 December 2026.
 */
export default function PrivacyPage() {
  const { language } = useLanguage();
  const ar = language === "ar";

  useEffect(() => {
    document.title = `${ar ? "سياسة الخصوصية" : "Privacy Policy"} · BedOps`;
  }, [ar]);

  const blocks = ar
    ? [
        {
          h: "من نحن",
          p: "BedOps منصة لإدارة السكن والإقامة. النسخة التي تستخدمها تُشغَّل لصالح الجهة التي تدير سكنك (جهة العمل أو مالك السكن)، وهي المسؤولة عن البيانات المسجَّلة فيها. للتواصل بشأن أي طلب يخص بياناتك: bedopss.app@gmail.com.",
        },
        {
          h: "ما الذي نجمعه",
          p: "بيانات الساكنين والموظفين: الاسم، الرقم القومي أو رقم الهوية، الجنسية، تاريخ الميلاد، أرقام الهاتف، البريد الإلكتروني، العنوان، جهة العمل، الوظيفة، وتواريخ التسكين والانتقال بين العقارات. بيانات الحساب: اسم المستخدم، وكلمة المرور محفوظة بصيغة مشفّرة لا يمكن قراءتها، وسجلّ الدخول والأجهزة التي دخلت. سجلات التشغيل: ما يفعله المستخدم داخل النظام مع الوقت والمستخدم. والمستندات التي تُرفَع على ملف الساكن.",
        },
        {
          h: "لماذا نجمعه",
          p: "لتشغيل السكن: التسكين والإشغال، الحجوزات، الصيانة والنظافة، الوجبات والنقل، الحسابات والتقارير، وإصدار حسابات بوابة للساكنين. ولا نستخدم البيانات لأي غرض آخر، ولا نبيعها ولا نستخدمها في التسويق.",
        },
        {
          h: "مع من نشاركها",
          p: "الجهة التي تدير سكنك، ومستخدمون آخرون لديها صلاحية الوصول بحسب دورهم. مقدّمو الخدمة الذين يستضيفون النظام وقاعدة البيانات فقط، لتشغيله. والجهات الرسمية إذا طلبت ذلك قانونًا. لا نبيع البيانات ولا نشاركها لأغراض تسويقية.",
        },
        {
          h: "مدة الاحتفاظ",
          p: "تبقى البيانات ما دام الحساب قائمًا، وللمدة التي تطلبها الجهة المشغّلة أو يفرضها القانون. ويُحتفظ بالنسخ الاحتياطية مدة محدودة ثم تُحذف.",
        },
        {
          h: "حقوقك",
          p: "يمكنك طلب الاطلاع على بياناتك أو تصحيحها أو حذفها، أو الاعتراض على معالجتها، بمراسلة الجهة التي تدير سكنك أو على bedopss.app@gmail.com. وسنرد خلال مدة معقولة.",
        },
        {
          h: "الأمان",
          p: "كلمات المرور محفوظة مشفّرة، ولا يمكن لأي مسؤول استخراجها. الوصول إلى كل شاشة محكوم بصلاحية، وكل عملية تُسجَّل. الاتصال مشفّر، والنسخ الاحتياطية تُؤخذ بصفة دورية.",
        },
        {
          h: "ملفات تعريف الارتباط (Cookies)",
          p: "نستخدم ملف ارتباط واحدًا ضروريًا لتسجيل الدخول وحماية الجلسة، ولا نستخدم ملفات إعلانات أو تتبّع.",
        },
        {
          h: "التغييرات",
          p: "قد نحدّث هذه السياسة، وسيظهر تاريخ آخر تحديث أعلاها، ويُنبَّه المستخدمون عند التغيير الجوهري.",
        },
      ]
    : [
        {
          h: "Who we are",
          p: "BedOps is a housing and accommodation management platform. The copy you are using is operated for the organisation that runs your accommodation (your employer or the housing owner), and that organisation is the controller of the data recorded in it. For any request about your data: bedopss.app@gmail.com.",
        },
        {
          h: "What we collect",
          p: "Resident and staff records: name, national ID or identity number, nationality, date of birth, phone numbers, email, address, employer, job title, and accommodation and transfer dates. Account data: username, password stored only as an irreversible hash, and a log of sign-ins and devices. Activity logs: what a user did inside the system, with the time and the user. Uploaded documents attached to a resident's file.",
        },
        {
          h: "Why we collect it",
          p: "To run the accommodation: occupancy and allocation, reservations, maintenance and housekeeping, meals and transport, accounting and reports, and issuing resident portal accounts. We do not use it for anything else, we do not sell it, and we do not use it for marketing.",
        },
        {
          h: "Who we share it with",
          p: "The organisation that runs your accommodation, and other users there whose role allows access. The service providers that host the application and its database, only to operate it. And authorities, where the law requires it. We do not sell data or share it for marketing.",
        },
        {
          h: "How long we keep it",
          p: "For as long as the account exists and for the period the operating organisation or the law requires. Backups are kept for a limited period and then deleted.",
        },
        {
          h: "Your rights",
          p: "You can ask to see your data, correct it, delete it, or object to its processing, by contacting the organisation that runs your accommodation or bedopss.app@gmail.com. We answer within a reasonable period.",
        },
        {
          h: "Security",
          p: "Passwords are hashed and cannot be recovered by any administrator. Every screen is gated by a permission and every action is logged. Traffic is encrypted and backups are taken regularly.",
        },
        {
          h: "Cookies",
          p: "We use one essential session cookie to sign you in and protect your session. No advertising or tracking cookies.",
        },
        {
          h: "Changes",
          p: "We may update this policy; the date at the top shows the last change, and users are told when a change is material.",
        },
      ];

  return (
    <div className="min-h-screen bg-background">
      <div className="mx-auto max-w-3xl px-5 py-10 sm:px-8">
        <div className="mb-8 flex items-center justify-between gap-4">
          <h1 className="text-2xl font-bold text-foreground">
            {ar ? "سياسة الخصوصية" : "Privacy Policy"}
          </h1>
          <Link
            href="/login"
            className="text-sm font-semibold text-primary underline underline-offset-4"
          >
            {ar ? "رجوع لتسجيل الدخول" : "Back to sign in"}
          </Link>
        </div>
        <p className="mb-8 text-sm text-muted-foreground">
          {ar ? "آخر تحديث: 27 ديسمبر 2026" : "Last updated: 27 December 2026"}
        </p>
        <div className="space-y-6">
          {blocks.map((b) => (
            <section key={b.h}>
              <h2 className="mb-1.5 text-base font-semibold text-foreground">
                {b.h}
              </h2>
              <p className="text-sm leading-7 text-muted-foreground">{b.p}</p>
            </section>
          ))}
        </div>
        <p className="mt-10 text-sm text-muted-foreground" dir="ltr">
          <a
            href="mailto:bedopss.app@gmail.com"
            className="font-semibold text-primary underline underline-offset-4"
          >
            bedopss.app@gmail.com
          </a>
        </p>
      </div>
    </div>
  );
}
