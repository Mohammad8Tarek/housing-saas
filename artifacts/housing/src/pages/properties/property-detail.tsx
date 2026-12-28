/**
 * Properties · one property.
 *
 * A property was a row with an edit dialog. Its page is the property as a whole:
 * what it is, who to call about it, and what lives inside it — buildings,
 * floors, rooms, beds, residents, who is in house tonight, and how many staff
 * can open it. Each count opens the module that owns those records, so a
 * property is a door into its own data rather than a form.
 */
import { Link, useParams } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Building2, Mail, Phone, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { StatusChip } from "@/components/ui/status-chip";
import { useLanguage } from "@/context/LanguageContext";
import { customFetch } from "@workspace/api-client-react";
import { getPropertySlug } from "@/lib/property-slug";

type Property = {
  id: number;
  name: string;
  code: string;
  displayName: string | null;
  logo: string | null;
  primaryColor: string;
  defaultLanguage: string;
  status: string;
  schemaName: string | null;
  createdAt: string | null;
  hrContact1Name: string | null;
  hrContact1Title: string | null;
  hrContact1Phone: string | null;
  hrContact1Email: string | null;
  hrContact2Name: string | null;
  hrContact2Title: string | null;
  hrContact2Phone: string | null;
  hrContact2Email: string | null;
  housingManager1Name: string | null;
  housingManager1Title: string | null;
  housingManager1Phone: string | null;
  housingManager1Email: string | null;
  housingManager2Name: string | null;
  housingManager2Title: string | null;
  housingManager2Phone: string | null;
  housingManager2Email: string | null;
};

type Counts = {
  buildings: number;
  floors: number;
  rooms: number;
  beds: number;
  occupiedBeds: number;
  residents: number;
  inHouse: number;
  staff: number;
};

type Contact = {
  name: string | null;
  title: string | null;
  phone: string | null;
  email: string | null;
};

export default function PropertyDetailPage() {
  const { id } = useParams<{ id: string }>();
  const propertyId = Number(id);
  const { language } = useLanguage();
  const ar = language === "ar";
  const enabled = Number.isFinite(propertyId) && propertyId > 0;

  const query = useQuery({
    queryKey: ["/api/properties/overview", propertyId],
    queryFn: () =>
      customFetch<{ data: { property: Property; counts: Counts } }>(
        `/api/properties/${propertyId}/overview`,
      ),
    enabled,
    retry: false,
  });

  if (query.isLoading) {
    return (
      <div className="p-6 text-[13px] text-muted-foreground">
        {ar ? "جارٍ التحميل…" : "Loading…"}
      </div>
    );
  }

  const detail = query.data?.data;
  if (!detail) {
    return (
      <div className="p-6 space-y-3">
        <p className="text-[13px] text-muted-foreground">
          {ar
            ? "لم يتم العثور على هذا الفندق."
            : "This property was not found."}
        </p>
        <Link href="/properties">
          <Button variant="outline" size="sm">
            <ArrowLeft className="h-4 w-4 me-2" />
            {ar ? "الفنادق" : "Properties"}
          </Button>
        </Link>
      </div>
    );
  }

  const property = detail.property;
  const counts = detail.counts;
  // Links into this property's own modules carry its slug, not the active one:
  // the page can be opened for a property the user is not currently in.
  const slug = getPropertySlug(property) || property.code;
  const refreshing = query.isFetching;

  const contacts: { label: string; contact: Contact }[] = [
    {
      label: ar ? "مسؤول الموارد البشرية ١" : "HR contact 1",
      contact: {
        name: property.hrContact1Name,
        title: property.hrContact1Title,
        phone: property.hrContact1Phone,
        email: property.hrContact1Email,
      },
    },
    {
      label: ar ? "مسؤول الموارد البشرية ٢" : "HR contact 2",
      contact: {
        name: property.hrContact2Name,
        title: property.hrContact2Title,
        phone: property.hrContact2Phone,
        email: property.hrContact2Email,
      },
    },
    {
      label: ar ? "مسؤول الإسكان ١" : "Housing manager 1",
      contact: {
        name: property.housingManager1Name,
        title: property.housingManager1Title,
        phone: property.housingManager1Phone,
        email: property.housingManager1Email,
      },
    },
    {
      label: ar ? "مسؤول الإسكان ٢" : "Housing manager 2",
      contact: {
        name: property.housingManager2Name,
        title: property.housingManager2Title,
        phone: property.housingManager2Phone,
        email: property.housingManager2Email,
      },
    },
  ].filter((row) => row.contact.name || row.contact.phone || row.contact.email);

  const tiles: {
    label: string;
    value: number;
    href: string;
    hint?: string;
  }[] = [
    {
      label: ar ? "المباني" : "Buildings",
      value: counts.buildings,
      href: `/${slug}/housing`,
    },
    {
      label: ar ? "الأدوار" : "Floors",
      value: counts.floors,
      href: `/${slug}/housing`,
    },
    {
      label: ar ? "الغرف" : "Rooms",
      value: counts.rooms,
      href: `/${slug}/housing`,
    },
    {
      label: ar ? "الأسرّة" : "Beds",
      value: counts.beds,
      href: `/${slug}/room-space-view`,
    },
    {
      label: ar ? "الأسرّة المشغولة" : "Beds occupied",
      value: counts.occupiedBeds,
      href: `/${slug}/room-space-view`,
      hint:
        counts.beds > 0
          ? `${Math.round((counts.occupiedBeds / counts.beds) * 100)}%`
          : undefined,
    },
    {
      label: ar ? "الساكنون" : "Residents",
      value: counts.residents,
      href: `/${slug}/profiles`,
    },
    {
      label: ar ? "في السكن الآن" : "In house",
      value: counts.inHouse,
      href: `/${slug}/front-desk/in-house`,
    },
    {
      label: ar ? "المستخدمون" : "Staff with access",
      value: counts.staff,
      href: `/${slug}/users`,
    },
  ];

  return (
    <div className="p-4 md:p-6 space-y-5">
      <PageHeader
        breadcrumb={ar ? "الفنادق / فندق" : "Properties / Property"}
        title={property.displayName || property.name}
        subtitle={[property.code, property.schemaName]
          .filter(Boolean)
          .join(" · ")}
        actions={
          <div className="flex items-center gap-2">
            <Link href="/properties">
              <Button variant="outline" size="sm">
                <ArrowLeft className="h-4 w-4 me-2" />
                {ar ? "الفنادق" : "Properties"}
              </Button>
            </Link>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void query.refetch()}
              disabled={refreshing}
            >
              <RefreshCw
                className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`}
              />
            </Button>
          </div>
        }
      />

      <div className="flex flex-wrap items-center gap-4 text-sm text-muted-foreground">
        <StatusChip
          status={property.status}
          label={
            property.status === "active"
              ? ar
                ? "نشط"
                : "Active"
              : ar
                ? "موقوف"
                : "Inactive"
          }
        />
        <span>
          {ar ? "اللغة الافتراضية" : "Default language"}:{" "}
          {property.defaultLanguage === "ar" ? "العربية" : "English"}
        </span>
        {property.createdAt && (
          <span>
            {ar ? "تاريخ الإنشاء" : "Created"}:{" "}
            {String(property.createdAt).slice(0, 10)}
          </span>
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {tiles.map((tile) => (
          <Link
            key={tile.label}
            href={tile.href}
            className="rounded-xl border border-border/70 bg-card p-4 hover:border-primary/40 hover:bg-muted/30"
          >
            <p className="mb-1 text-xs font-medium text-muted-foreground">
              {tile.label}
            </p>
            <p className="text-lg font-semibold tabular-nums">
              {tile.value.toLocaleString(ar ? "ar-EG" : "en-GB")}
            </p>
            {tile.hint && (
              <p className="text-xs text-muted-foreground">{tile.hint}</p>
            )}
          </Link>
        ))}
      </div>

      <section className="space-y-2">
        <h2 className="text-sm font-semibold">
          {ar ? "جهات الاتصال" : "Contacts"}
        </h2>
        {contacts.length === 0 ? (
          <p className="text-[13px] text-muted-foreground">
            {ar
              ? "لا توجد جهات اتصال مسجَّلة لهذا الفندق."
              : "No contacts recorded for this property."}
          </p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {contacts.map((row) => (
              <div
                key={row.label}
                className="rounded-xl border border-border/70 bg-card p-4"
              >
                <p className="text-xs font-medium text-muted-foreground">
                  {row.label}
                </p>
                <p className="text-sm font-semibold">
                  {row.contact.name || "—"}
                </p>
                {row.contact.title && (
                  <p className="text-xs text-muted-foreground">
                    {row.contact.title}
                  </p>
                )}
                <div className="mt-2 space-y-1 text-sm">
                  {row.contact.phone && (
                    <a
                      href={`tel:${row.contact.phone}`}
                      className="flex items-center gap-2 text-primary hover:underline dir-ltr"
                    >
                      <Phone className="h-3.5 w-3.5" />
                      {row.contact.phone}
                    </a>
                  )}
                  {row.contact.email && (
                    <a
                      href={`mailto:${row.contact.email}`}
                      className="flex items-center gap-2 text-primary hover:underline"
                    >
                      <Mail className="h-3.5 w-3.5" />
                      {row.contact.email}
                    </a>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {property.logo ? (
        <div className="flex items-center gap-3 rounded-xl border border-border/70 bg-card p-4">
          <img
            src={property.logo}
            alt={property.name}
            width={48}
            height={48}
            className="h-12 w-12 rounded-lg border object-contain"
          />
          <span className="text-sm text-muted-foreground">
            <Building2 className="me-1 inline h-4 w-4" />
            {ar ? "شعار الفندق" : "Property logo"}
          </span>
        </div>
      ) : null}
    </div>
  );
}
