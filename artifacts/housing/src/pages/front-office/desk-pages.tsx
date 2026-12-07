import DeskListScreen, {
  COMMON_COLUMNS as C,
  TEXT,
  STATE_LABELS,
  type DeskScreenConfig,
  type FilterField,
} from "./desk-list";

/**
 * The five front desk lists. Each is a config for the shared Opera shell:
 * which filters, which columns, which sort, and what the empty state teaches.
 * Filter panels are deliberately smaller than Opera's: a hotel of this size
 * needs five or six fields, not fifteen.
 */

const NAME: FilterField[] = [
  TEXT("name", "Name", "الاسم", 1),
  TEXT("firstName", "First Name", "الاسم الأول", 1),
  TEXT("company", "Company", "الشركة", 1),
];

const CHECK = (key: string, en: string, ar: string): FilterField => ({
  key,
  en,
  ar,
  kind: "check",
  col: 3,
});

const DATE = (
  key: string,
  en: string,
  ar: string,
  col: 1 | 2 | 3,
  advanced = false,
): FilterField => ({ key, en, ar, kind: "date", col, advanced });

const SORTS = [
  { value: "name", en: "Name", ar: "الاسم" },
  { value: "arrival", en: "Arrival", ar: "الوصول" },
  { value: "departure", en: "Departure", ar: "المغادرة" },
  { value: "room", en: "Room", ar: "الغرفة" },
  { value: "confirmation", en: "Confirmation Number", ar: "رقم التأكيد" },
];

const ARRIVALS: DeskScreenConfig = {
  list: "arrivals",
  crumb: { en: "Front Desk", ar: "الاستقبال" },
  title: { en: "Arrivals", ar: "الوصول" },
  help: {
    en: "Guests due to arrive on the business date. Tick Checked In to include guests who have already arrived today.",
    ar: "المقيمون المتوقع وصولهم في يوم العمل. فعّل «تم التسكين» لإظهار من وصل اليوم.",
  },
  empty: {
    en: "Search by name, company, confirmation number or room. Leave everything blank and press Search to list every arrival for the business date.",
    ar: "ابحث بالاسم أو الشركة أو رقم التأكيد أو الغرفة. اترك الحقول فارغة واضغط بحث لعرض كل وصول اليوم.",
  },
  fields: [
    ...NAME,
    TEXT("confirmation", "Confirmation Number", "رقم التأكيد", 2),
    TEXT("room", "Room", "الغرفة", 2),
    DATE("arrivalFrom", "Arrival From", "الوصول من", 3),
    DATE("arrivalTo", "Arrival To", "الوصول إلى", 3),
    CHECK("checkedIn", "Checked In", "تم التسكين"),
  ],
  columns: [
    C.confirmation,
    C.name,
    C.company,
    C.stay,
    C.roomType,
    C.room,
    C.status,
    C.phone,
  ],
  sorts: SORTS,
  defaultSort: "name",
  assignRoom: true,
  dateChip: { en: "Arrival", ar: "الوصول" },
};

const DEPARTURES: DeskScreenConfig = {
  list: "departures",
  crumb: { en: "Front Desk", ar: "الاستقبال" },
  title: { en: "Departures", ar: "المغادرة" },
  help: {
    en: "Guests due to leave on the business date, plus any whose departure is overdue. Tick Checked Out to include guests who have already left today.",
    ar: "المقيمون المتوقع مغادرتهم في يوم العمل مع المتأخرين. فعّل «تم المغادرة» لإظهار من غادر اليوم.",
  },
  empty: {
    en: "Search by name, company, confirmation number or room. Press Search with no filters to list today's departures.",
    ar: "ابحث بالاسم أو الشركة أو رقم التأكيد أو الغرفة. اضغط بحث بدون فلاتر لعرض مغادرات اليوم.",
  },
  fields: [
    ...NAME,
    TEXT("confirmation", "Confirmation Number", "رقم التأكيد", 2),
    TEXT("room", "Room", "الغرفة", 2),
    DATE("departureFrom", "Departure From", "المغادرة من", 3),
    DATE("departureTo", "Departure To", "المغادرة إلى", 3),
    CHECK("checkedOut", "Checked Out", "تم المغادرة"),
  ],
  columns: [
    C.confirmation,
    C.name,
    C.company,
    C.stay,
    C.room,
    C.status,
    C.phone,
  ],
  sorts: SORTS,
  defaultSort: "room",
  dateChip: { en: "Departure", ar: "المغادرة" },
};

const IN_HOUSE: DeskScreenConfig = {
  list: "in-house",
  crumb: { en: "Front Desk", ar: "الاستقبال" },
  title: { en: "In House", ar: "المقيمون حالياً" },
  help: {
    en: "Every guest currently checked in, including those arriving and leaving today.",
    ar: "كل المقيمين المسكّنين حالياً بمن فيهم الواصلون والمغادرون اليوم.",
  },
  empty: {
    en: "Search by name, company, confirmation number or room, or press Search with no filters to list everyone in house.",
    ar: "ابحث بالاسم أو الشركة أو رقم التأكيد أو الغرفة، أو اضغط بحث بدون فلاتر لعرض كل المقيمين.",
  },
  fields: [
    ...NAME,
    TEXT("confirmation", "Confirmation Number", "رقم التأكيد", 2),
    TEXT("room", "Room", "الغرفة", 2),
  ],
  columns: [
    C.confirmation,
    C.name,
    C.company,
    C.stay,
    C.room,
    C.status,
    C.phone,
  ],
  sorts: SORTS,
  defaultSort: "room",
};

const ROOM_ASSIGNMENT: DeskScreenConfig = {
  list: "unassigned",
  crumb: { en: "Front Desk", ar: "الاستقبال" },
  title: { en: "Room Assignment", ar: "تعيين الغرف" },
  help: {
    en: "Arrivals that have no room yet. Assign Room records the room on the reservation; it does not check the guest in.",
    ar: "الوصول الذي لم تُعيَّن له غرفة بعد. التعيين يسجل الغرفة على الحجز ولا يسكّن الضيف.",
  },
  empty: {
    en: "Press Search to list arrivals without a room. Widen Arrival From and To to plan ahead.",
    ar: "اضغط بحث لعرض الوصول بدون غرفة. وسّع «الوصول من/إلى» للتخطيط المسبق.",
  },
  fields: [
    TEXT("name", "Name", "الاسم", 1),
    TEXT("company", "Company", "الشركة", 1),
    DATE("arrivalFrom", "Arrival From", "الوصول من", 2),
    DATE("arrivalTo", "Arrival To", "الوصول إلى", 2),
  ],
  columns: [C.confirmation, C.name, C.company, C.stay, C.roomType, C.room],
  sorts: SORTS,
  defaultSort: "arrival",
  assignRoom: true,
  contextChips: [
    {
      en: "Room Assignment",
      ar: "تعيين الغرف",
      valueEn: "Unassigned",
      valueAr: "غير معيّنة",
    },
  ],
  dateChip: { en: "Arrival", ar: "الوصول" },
};

const STATUS_OPTIONS = Object.entries(STATE_LABELS).map(([value, l]) => ({
  value,
  en: l.en,
  ar: l.ar,
}));

const MANAGE_RESERVATION: DeskScreenConfig = {
  list: "all",
  crumb: { en: "Reservations", ar: "الحجوزات" },
  title: { en: "Manage Reservation", ar: "إدارة الحجوزات" },
  help: {
    en: "Find any reservation by name, number, dates or state. Advanced Search adds the audit fields: who created or cancelled a reservation, and when.",
    ar: "ابحث عن أي حجز بالاسم أو الرقم أو التواريخ أو الحالة. البحث المتقدم يضيف حقول التدقيق: من أنشأ الحجز أو ألغاه ومتى.",
  },
  empty: {
    en: "Search by name, confirmation number, room or state. Switch to Advanced Search for dates, company and audit fields.",
    ar: "ابحث بالاسم أو رقم التأكيد أو الغرفة أو الحالة. انتقل للبحث المتقدم للتواريخ والشركة وحقول التدقيق.",
  },
  advancedToggle: true,
  fields: [
    TEXT("name", "Name", "الاسم", 1),
    TEXT("firstName", "First Name", "الاسم الأول", 1),
    TEXT("confirmation", "Confirmation Number", "رقم التأكيد", 1),
    TEXT("company", "Company", "الشركة", 1, true),
    TEXT("room", "Room", "الغرفة", 2),
    {
      key: "status",
      en: "Reservation Status",
      ar: "حالة الحجز",
      kind: "select",
      col: 2,
      options: STATUS_OPTIONS,
    },
    DATE("arrivalFrom", "Arrival From", "الوصول من", 2, true),
    DATE("arrivalTo", "Arrival To", "الوصول إلى", 2, true),
    DATE("departureFrom", "Departure From", "المغادرة من", 3, true),
    DATE("departureTo", "Departure To", "المغادرة إلى", 3, true),
    DATE("createdOn", "Created On", "أُنشئ في", 3, true),
    DATE("cancelledOn", "Cancelled On", "أُلغي في", 3, true),
    TEXT("createdBy", "Created By", "أنشأه", 3, true),
    TEXT("cancelledBy", "Cancelled By", "ألغاه", 3, true),
  ],
  columns: [
    C.confirmation,
    C.name,
    C.company,
    C.stay,
    C.roomType,
    C.room,
    C.status,
    C.createdOn,
    C.createdBy,
    C.cancelledOn,
    C.cancelledBy,
    C.phone,
  ],
  sorts: [...SORTS, { value: "created", en: "Created", ar: "تاريخ الإنشاء" }],
  defaultSort: "confirmation",
};

export function Arrivals() {
  return <DeskListScreen config={ARRIVALS} />;
}
export function Departures() {
  return <DeskListScreen config={DEPARTURES} />;
}
export function InHouse() {
  return <DeskListScreen config={IN_HOUSE} />;
}
export function RoomAssignment() {
  return <DeskListScreen config={ROOM_ASSIGNMENT} />;
}
export function ManageReservation() {
  return <DeskListScreen config={MANAGE_RESERVATION} />;
}
