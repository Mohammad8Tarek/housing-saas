/**
 * The Arabic of refusals written in English only. New ones carry both
 * languages where they are written; this covers the older ones in one place.
 */
export const MESSAGES_AR: Record<string, string> = {
  // signing in and access
  "Not authenticated": "سجّل الدخول أولاً",
  "User not found": "المستخدم غير موجود",
  "Account disabled or locked": "الحساب موقوف أو مقفول",
  "Access denied to this property": "ليس لك صلاحية على هذا الفندق",
  "Access denied to this hotel's data": "ليس لك صلاحية على بيانات هذا الفندق",
  "Access denied to the hotel where this resident is housed":
    "ليس لك صلاحية على الفندق الذي يسكن فيه هذا الساكن",
  "This operation is strictly restricted to System Super Admin only":
    "العملية دي لمدير السيستم الرئيسي فقط",
  "Database temporarily unreachable":
    "قاعدة البيانات غير متاحة حالياً، حاول بعد قليل",
  // records that are not there
  "Not found": "غير موجود",
  "Property not found": "الفندق غير موجود",
  "Activity not found": "النشاط غير موجود",
  "Registration not found": "التسجيل غير موجود",
  "Assignment not found": "التسكين غير موجود",
  "Building not found": "المبنى غير موجود",
  "Floor not found": "الدور غير موجود",
  "Survey template not found": "نموذج الاستبيان غير موجود",
  "Template not found": "النموذج غير موجود",
  "Evaluation not found": "التقييم غير موجود",
  "Store item not found": "الصنف غير موجود",
  "payroll run not found": "كشف الرواتب غير موجود",
  "Subscription not found": "الاشتراك غير موجود",
  "Enrolment not found": "الاشتراك في النشاط غير موجود",
  "Profile not found": "الملف غير موجود",
  "Cost centre not found": "مركز التكلفة غير موجود",
  "Settings not found": "الإعدادات غير موجودة",
  "Job not found": "عملية التصدير غير موجودة",
  "Invoice not found": "الفاتورة غير موجودة",
  "Purchase order not found": "أمر الشراء غير موجود",
  "Purchase request not found": "طلب الشراء غير موجود",
  // what was sent
  "Invalid input": "البيانات المدخلة غير صحيحة",
  "Invalid request": "الطلب غير صحيح",
  "Invalid id": "الرقم غير صحيح",
  "Invalid assignment id": "رقم التسكين غير صحيح",
  "Invalid assignment ID": "رقم التسكين غير صحيح",
  "No valid assignment IDs provided": "اختر تسكيناً واحداً على الأقل",
  "Missing fields": "فيه خانات مطلوبة ناقصة",
  "Missing required fields": "فيه خانات مطلوبة ناقصة",
  "No fields to update": "مفيش تعديل يتحفظ",
  "No valid fields provided": "مفيش تعديل يتحفظ",
  "Title is required": "العنوان مطلوب",
  "The name cannot be empty": "الاسم مطلوب",
  "Name and dataSource are required": "اسم التقرير ومصدر البيانات مطلوبان",
  "No rooms data provided in request": "الملف لا يحتوي على غرف",
  // purchasing
  "Only a draft or rejected request can be submitted":
    "يُرسل للاعتماد طلب مسودة أو مرفوض فقط",
  "Only a draft or rejected request can be edited":
    "يُعدّل طلب مسودة أو مرفوض فقط",
  "Add at least one line before submitting":
    "أضف صنفاً واحداً على الأقل قبل الإرسال",
  "Only a submitted request can be approved": "يُعتمد طلب مُرسل للاعتماد فقط",
  "Only a submitted request can be rejected": "يُرفض طلب مُرسل للاعتماد فقط",
  "You cannot approve a request you raised. Ask another approver.":
    "لا يمكنك اعتماد طلب أنت صاحبه؛ اطلب من معتمد آخر",
  "Only an approved request can become an order":
    "يتحول لأمر شراء الطلب المعتمد فقط",
  "Choose a supplier for the order": "اختر المورد",
  "Choose a supplier": "اختر المورد",
  "That supplier is inactive": "المورد موقوف",
  "That supplier is retired": "المورد موقوف",
  "The request has no lines": "الطلب لا يحتوي على أصناف",
  "Only a draft order can be issued": "يُصدر أمر شراء مسودة فقط",
  "Only a draft or issued order can be cancelled":
    "يُلغى أمر شراء مسودة أو صادر فقط",
  "Only an issued or partly received order can be received":
    "يُستلم أمر شراء صادر أو مستلم جزئياً فقط",
  "One of the lines does not belong to this order":
    "أحد الأصناف ليس من أمر الشراء هذا",
  "Every received quantity must be greater than zero":
    "كل كمية مستلمة يجب أن تكون أكبر من صفر",
  "Received quantity is more than what was ordered":
    "الكمية المستلمة أكبر من المطلوبة",
  "Record the goods receipt before the supplier invoice":
    "سجّل استلام البضاعة قبل فاتورة المورد",
  "This invoice is already recorded": "الفاتورة مسجلة من قبل",
  "Choose another expense account": "اختر حساب مصروف آخر",
  "The invoice total must be greater than zero":
    "إجمالي الفاتورة يجب أن يكون أكبر من صفر",
  "The invoice is more than the value received on this order":
    "الفاتورة أكبر من قيمة المستلم على أمر الشراء",
  "A void invoice cannot be paid": "لا يمكن دفع فاتورة ملغاة",
  "The payment amount must be greater than zero":
    "مبلغ الدفعة يجب أن يكون أكبر من صفر",
  "The payment is more than the invoice balance":
    "الدفعة أكبر من المتبقي على الفاتورة",
  // postings the books refused
  "No refusal with that id in this property":
    "القيد المرفوض غير موجود في هذا الفندق",
  "That row is not a refused posting; nothing to repost":
    "السطر ده مش قيد مرفوض",
  "The record behind this refusal no longer exists":
    "المستند الأصلي لم يعد موجوداً",
  "That record collected nothing or was voided, so there is no entry to post":
    "المستند ملغى أو لم يُحصّل عليه مبلغ، فلا يوجد قيد يُرحّل",
  "Reposting is not available for this module yet":
    "إعادة الترحيل غير متاحة لهذا القسم",
  "This invoice never recorded the account it posted to, so it cannot be reposted":
    "الفاتورة غير مسجل عليها حساب المصروف، فلا يمكن إعادة ترحيلها",
  // hosting guests
  "Failed to fetch hostings": "تعذر تحميل طلبات الاستضافة",
  "Failed to fetch hosting": "تعذر تحميل طلب الاستضافة",
  "Failed to update hosting": "تعذر حفظ طلب الاستضافة",
  "Failed to approve hosting": "تعذر اعتماد طلب الاستضافة",
  "Failed to checkin hosting": "تعذر تسجيل دخول الضيف",
  "Failed to checkout hosting": "تعذر تسجيل خروج الضيف",
  // exports that run in the background
  "Queue service not available — Redis is not configured":
    "خدمة التصدير غير متاحة حالياً",
  "Queue service not available": "خدمة التصدير غير متاحة حالياً",
  "Access denied. You can only access your own export jobs":
    "لا يمكنك فتح ملف طلبه شخص آخر",
  "Access denied. You can only download your own export jobs":
    "لا يمكنك تنزيل ملف طلبه شخص آخر",
  "Job is not completed or has no downloadable file": "الملف لم يجهز بعد",
  "Export file has expired and been cleaned up":
    "انتهت مدة الملف؛ اطلب التصدير من جديد",
  // something went wrong on this side
  "Internal error": "حدث خطأ في السيرفر",
  "Failed to fetch activity logs": "تعذر تحميل سجل النشاط",
  "Failed to load facets": "تعذر تحميل خيارات البحث",
  "Failed to load room details": "تعذر تحميل بيانات الغرفة",
  "Failed to submit service request": "تعذر إرسال الطلب",
  "Failed to generate QR code": "تعذر إنشاء رمز QR",
  "Failed to fetch settings": "تعذر تحميل الإعدادات",
  "Failed to save settings": "تعذر حفظ الإعدادات",
  "Failed to update settings": "تعذر حفظ الإعدادات",
  "Failed to fetch portal contacts": "تعذر تحميل جهات الاتصال",
  "Failed to perform bulk operation": "تعذر تنفيذ العملية على المحددين",
  // signatures
  "Failed to load signature": "تعذر تحميل التوقيع",
  "Failed to save signature": "تعذر حفظ التوقيع",
  "Failed to delete signature": "تعذر حذف التوقيع",
  "Only system admins or authorized managers can view user signatures":
    "عرض توقيعات المستخدمين لمدير النظام ومن له الصلاحية فقط",
  "Only system admins or authorized managers can upload signatures for users":
    "رفع توقيع لمستخدم آخر لمدير النظام ومن له الصلاحية فقط",
  "Only system admins or authorized managers can delete signatures for other users":
    "حذف توقيع مستخدم آخر لمدير النظام ومن له الصلاحية فقط",
  // devices
  "Failed to list bridge credentials": "تعذر تحميل مفاتيح الربط",
  "Failed to issue bridge credential": "تعذر إصدار مفتاح الربط",
  "Invalid credential id": "رقم مفتاح الربط غير صحيح",
  "Credential not found or already revoked": "مفتاح الربط غير موجود أو ملغى",
  "Failed to revoke bridge credential": "تعذر إلغاء مفتاح الربط",
};
