"""Arabic user-facing messages shared across the backend.

Keep every new or touched message here so wording stays consistent and no
endpoint leaks which field mismatched (SRS FR-2, FR-6, NFR privacy).
"""

GENERIC_VERIFY_FAIL = (
    "تعذّر التحقق من بياناتك، يرجى التأكد من الرقم الجامعي والاسم والكلية والمعدل "
    "كما هي مسجلة في سجلات الجامعة، أو تواصل معنا على الواتساب"
)

# D11: the only *specific* verification failure (a top-student mismatch). The
# real rank is never revealed and the same status as the generic failure is used
# so the rest of the identity fields cannot be probed.
TOP_RANK_NOT_HONOR = (
    "يظهر لنا حسب البيانات من شؤون الطلبة أنك لست من الأوائل، يرجى التأكد، "
    "وفي حال التأكد يرجى مراجعة اتحاد الطلبة."
)
TOP_RANK_SHOULD_BE_HONOR = (
    "يظهر لنا حسب البيانات من شؤون الطلبة أنك من الأوائل، يرجى التأكد من اختيارك، "
    "وفي حال التأكد يرجى مراجعة اتحاد الطلبة."
)
TOP_RANK_MISMATCH = (
    "المرتبة التي اخترتها لا تطابق بيانات شؤون الطلبة، يرجى التأكد، "
    "وفي حال التأكد يرجى مراجعة اتحاد الطلبة."
)
UNIVERSITY_ID_ALREADY_REGISTERED = "رقمك الجامعي مسجل مسبقاً"
# Account exists but email not confirmed yet — guide the graduate to login + OTP.
ACCOUNT_UNVERIFIED = (
    "لديك حساب غير مفعّل. اضغط على «لدي حساب» لإكمال التفعيل."
)
REGISTER_FAIL = "تعذّر إكمال التسجيل، يرجى مراجعة بياناتك أو تواصل معنا على الواتساب"
EMAIL_ALREADY_USED = (
    "هذا البريد الإلكتروني مستخدم بحساب آخر. إذا كان حسابك، سجّل الدخول أو استخدم "
    "«نسيت كلمة السر»."
)
NO_EVENT_FOR_COLLEGE = "لا يوجد حفل مفتوح لكليتك حالياً"
OTP_INVALID_GENERIC = "رمز التحقق غير صحيح أو منتهي الصلاحية"
EMAIL_SEND_FAIL = "تعذّر إرسال رمز التحقق حالياً، يرجى المحاولة بعد قليل"
# Exceptional admin action: confirm the graduate e-mail without the OTP code.
EMAIL_VERIFIED_BY_ADMIN = "تم تأكيد البريد الإلكتروني للخريج، ويمكنه تسجيل الدخول الآن."
EMAIL_ALREADY_VERIFIED_BY_ADMIN = "البريد الإلكتروني مؤكَّد مسبقاً."
REGISTER_PARTIAL = "تم إنشاء الحساب لكن تعذّر إرسال رمز التحقق، يرجى طلب إعادة الإرسال"
SERVICE_UNAVAILABLE = "الخدمة غير متاحة مؤقتاً، يرجى المحاولة لاحقاً"
PASSWORD_POLICY = "كلمة السر يجب ألا تقل عن 8 أحرف وأن تحتوي على حرف ورقم على الأقل"
VERIFY_RATE_LIMITED = "محاولات تحقق كثيرة، يرجى المحاولة بعد قليل"
RESET_ATTEMPTS_EXCEEDED = "محاولات كثيرة خاطئة، يرجى طلب رمز جديد"
PASSWORD_RESET_SUCCESS = "تم تعيين كلمة السر الجديدة بنجاح"
ALREADY_CHECKED_IN = "تم تسجيل دخول الخريج مسبقاً"
NOTHING_TO_REVERT = "لا يوجد مسح لإلغائه"
PAYMENT_NOT_REVERTIBLE = "يمكن إلغاء الدفع فقط لتذكرة مؤكدة"
MANUAL_CHECKIN_TICKET_NOT_CONFIRMED = "التذكرة غير مؤكدة، لا يمكن تسجيل الدخول اليدوي"

SCAN_VALID = "رمز صالح"
SCAN_UNKNOWN = "رمز غير معروف"
SCAN_WRONG_EVENT = "الرمز يتبع حفلاً آخر"
SCAN_TICKET_NOT_CONFIRMED = "التذكرة غير مؤكدة"
SCAN_ALREADY_USED = "رمز مستخدم سابقاً"
SCAN_NOT_ACTIVATED = "رمز غير مفعَّل (رمز مرافق قبل الخريج)"
SCAN_TOO_MANY_ATTEMPTS = "محاولات خاطئة كثيرة. انتظر دقائق ثم أعد المحاولة."
REGISTRATION_NOT_OPEN = "لم يُفتح التسجيل لحفلك بعد"
REGISTRATION_CLOSED = "انتهت فترة التسجيل لحفلك"
COLLEGE_LINKED_TO_OTHER_EVENT = "الكلية مرتبطة بحفل آخر"
COLLEGE_WINDOW_OVERLAP = "الكلية مرتبطة بحفل آخر بنافذة تسجيل متداخلة"
COLLEGE_NOT_FOUND = "لم يتم العثور على الكلية"
COLLEGE_NAME_TAKEN = "اسم الكلية مستخدم مسبقاً"
COLLEGE_HAS_GRADUATES = "لا يمكن حذف الكلية لوجود خريجين مسجلين فيها"
COLLEGE_HAS_RECORDS = "لا يمكن حذف الكلية لوجود سجلات جامعية فيها"
COLLEGE_LINKED_TO_EVENT = "لا يمكن حذف الكلية لارتباطها بأحد الحفلات"
COLLEGE_DELETED = "تم حذف الكلية بنجاح."
TICKET_ALREADY_EXISTS = "لديك تذكرة مسجلة مسبقاً"
THREE_COMPANIONS_DISABLED = "هذا النوع من التذاكر غير متاح لحفلك"
TICKET_PACKAGE_UNAVAILABLE = "الباقة المختارة غير متاحة لهذا الحفل"
TICKET_CHOICE_NOT_CONFIRMED = "يجب تأكيد اختيار التذكرة قبل المتابعة"
NO_TICKET = "لا توجد تذكرة لهذا الحساب"
PAYMENT_NOT_ALLOWED = "لا يمكن إرسال بيانات الدفع في حالة التذكرة الحالية"
TRANSACTION_ALREADY_USED = "رقم العملية مسجل مسبقاً"
PAYMENT_SUBMITTED = "تم استلام بيانات الدفع، والاتحاد يراجعها حالياً"
REQUEST_NOT_PROCESSING = "هذا الطلب ليس قيد المعالجة"
REJECT_REASON_REQUIRED = "يجب كتابة سبب الرفض"
SCANNER_USERNAME_TAKEN = "اسم المستخدم مستخدم مسبقاً في هذا الحفل"
SCANNER_EVENT_REQUIRED = "اختر الحفل"
SCANNER_LOGIN_FAILED = "اسم المستخدم أو كلمة السر غير صحيحة"
SCANNER_NOT_FOUND = "لم يتم العثور على الماسح الضوئي"
SCANNER_DELETED = "تم حذف حساب الماسح الضوئي"
EVENT_NOT_FOUND = "لم يتم العثور على الحفل"
INVALID_IMAGE = "الصورة غير صالحة، المسموح PNG أو JPEG أو WEBP بحد أقصى 1 ميغابايت"
TICKET_PACKAGE_AMBIGUOUS = "تغيّرت باقات الحفل. حدّث الصفحة ثم اختر باقتك."
PACKAGES_ADD_ONLY = "بعد بدء التسجيل يمكن إضافة باقات جديدة فقط، ولا يمكن تعديل الباقات الحالية أو حذفها."


def shield_label(has_shield: bool) -> str:
    return "مع درع" if has_shield else "بدون درع"


TICKET_INFO_TEXT = (
    "التذكرة تمنحك أنت ومرافقيك دخول حفل التخرج. "
    "بعد تأكيد الدفع لا يمكن تعديل التذكرة أو إلغاؤها، ولا يُسترجع المبلغ."
)
SETTINGS_UPDATED = "تم تحديث الإعدادات بنجاح"
SETTINGS_ACCOUNT_INVALID = (
    "رقم الحساب يقبل أحرفاً وأرقاماً إنجليزية وشرطة (-) فقط (من 4 إلى 100 خانة) بدون مسافات"
)
SETTINGS_RECEIVER_INVALID = (
    "اسم المستفيد يقبل حروفاً عربية أو إنجليزية ومسافات فقط (من حرفين إلى 200)"
)
SETTINGS_PHONE_INVALID = (
    "رقم واتساب يجب أن يتكون من أرقام فقط (من 7 إلى 15 رقماً) ويمكن أن يبدأ بعلامة +"
)
SHAMCASH_QR_UPDATED = "تم تحديث رمز دفع الشام كاش بنجاح"
SHAMCASH_QR_DELETED = "تم حذف رمز دفع الشام كاش"
SEAT_PREFIX_LOCKED = "لا يمكن تعديل بادئة المقاعد بعد تخصيص مقاعد لتذاكر هذا الحفل"
COLLEGE_HAS_REGISTERED_GRADUATES = (
    "لا يمكن إزالة الكلية «{name}» من الحفل لوجود {count} من الخريجين المسجلين فيها."
)


def college_removal_blocked(college_name: str, registered_count: int) -> str:
    """409 message for removing a college that still has registered graduates."""
    return COLLEGE_HAS_REGISTERED_GRADUATES.format(
        name=college_name, count=registered_count
    )

TICKET_STATUS_AWAITING_PAYMENT = "تذكرتك بانتظار إتمام الدفع"
TICKET_STATUS_PROCESSING = "تم استلام بيانات دفعك والاتحاد يراجعها حالياً"
TICKET_STATUS_CONFIRMED = "تم تأكيد تذكرتك بنجاح"
TICKET_STATUS_REJECTED = "تم رفض بيانات الدفع، يمكنك إعادة إرسالها"

PAYMENT_CONFIRMED = "تم تأكيد الدفع بنجاح"
PAYMENT_REJECTED = "تم رفض الدفع"


def append_contact_phone(message: str, contact_phone: str | None) -> str:
    """Append the union contact number when the setting is configured (SRS FR-2)."""
    if contact_phone:
        return f"{message} رقم واتساب التواصل: {contact_phone}"
    return message


def payment_note_instruction(university_id: str) -> str:
    """Instruction shown to the graduate before transferring (SRS FR-9)."""
    return (
        "بعد كتابة المبلغ في شام كاش ستظهر خانة «ملاحظات» أو «Note»: "
        "اكتب فيها الاسم والكنية والرقم الجامعي "
        f"(مثال: محمد المحمد {university_id}). "
        "بدون هذه الملاحظة لن يتم تأكيد الدفع."
    )


def payment_note_text(graduate) -> str:
    """The note the graduate pastes into Sham Cash: name, last name and university id."""
    name = " ".join(part for part in (graduate.first_name, graduate.last_name) if part) or graduate.full_name
    return f"{name} {graduate.university_id}".strip()


# --- Audit log viewer (item 3.5.2, D22) --------------------------------------

AUDIT_ROLE_LABELS = {
    "ADMIN": "مسؤول الاتحاد",
    "SCANNER": "ماسح",
    "GRADUATE": "خريج",
}

AUDIT_ACTION_LABELS = {
    "CREATE_EVENT": "إنشاء حفل",
    "UPDATE_EVENT": "تعديل حفل",
    "EVENT_COLLEGES_UPDATED": "تعديل كليات الحفل",
    "DELETE_EVENT": "حذف حفل",
    "UPLOAD_UNIVERSITY_RECORDS": "رفع سجلات جامعية",
    "UPLOAD_UNIVERSITY_FILE": "رفع ملف جامعي",
    "DELETE_UNIVERSITY_FILE": "حذف ملف جامعي",
    "DELETE_UNIVERSITY_RECORD": "حذف سجل جامعي",
    "ADD_UNIVERSITY_STUDENT": "إضافة طالب يدوياً",
    "UPDATE_EMAIL": "تعديل بريد إلكتروني",
    "UPDATE_NAME": "تعديل اسم خريج",
    "MANUAL_CHECK_IN": "تسجيل دخول يدوي",
    "REVERT_SCAN": "إلغاء مسح خاطئ",
    "REVERT_PAYMENT": "إرجاع الدفع لقيد المعالجة",
    "VERIFY_EMAIL": "تأكيد البريد من الأدمن",
    "PAYMENT_CONFIRMED": "تأكيد دفع",
    "PAYMENT_REJECTED": "رفض دفع",
    "SETTINGS_UPDATED": "تحديث الإعدادات",
    "SHAMCASH_QR_UPDATED": "تحديث رمز دفع الشام كاش",
    "SHAMCASH_QR_DELETED": "حذف رمز دفع الشام كاش",
    "SCANNER_CREATED": "إنشاء حساب ماسح",
    "SCANNER_DELETED": "حذف حساب ماسح",
    "SCANNER_PASSWORD_RESET": "إعادة تعيين كلمة سر ماسح",
    "CREATE_MAJOR": "إنشاء تخصص",
    "UPDATE_MAJOR": "تعديل تخصص",
    "DELETE_MAJOR": "حذف تخصص",
    "DATA_EXPORTED": "تصدير بيانات",
    "ROSTER_EXPORTED": "تصدير قائمة الخريجين",
    "qr_scanned": "محاولة مسح",
    "ACCOUNT_CREATED": "إنشاء حساب خريج",
    "EMAIL_VERIFIED": "تأكيد البريد برمز التحقق",
    "PACKAGE_SELECTED": "اختيار باقة",
    "PACKAGE_CHANGED": "تغيير الباقة",
    "PAYMENT_SUBMITTED": "إرسال بيانات الدفع",
    "PASSWORD_RESET": "استعادة كلمة السر",
}


def audit_action_label(action: str) -> str:
    """Arabic label for an audit action; the raw code when it is unknown (D22)."""
    return AUDIT_ACTION_LABELS.get(action, action)


def audit_role_label(actor_type: str) -> str:
    """Arabic label for an audit actor type; the raw value when it is unknown."""
    return AUDIT_ROLE_LABELS.get(actor_type, actor_type)


# --- Volunteer answers (SRS extension FR-26, item 3.5.3) ---------------------

VOLUNTEER_ANSWER_SAVED = "تم حفظ إجاباتك بنجاح."
VOLUNTEER_YES = "نعم"
VOLUNTEER_NO = "لا"

ROSTER_EXPORT_TOO_LARGE = "عدد النتائج كبير جداً للتصدير، يرجى تضييق الفلاتر ثم المحاولة مجدداً."
