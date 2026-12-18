// Turns the server's validation answer into Arabic sentences for the admin forms.
// The server sends `details: [{ path, code, message }]` with field names and rule codes, never your values.
// A built-in Zod problem has a `code` (too_small ...); our own rules use a stable `message` key.

const ISSUE_MESSAGES = {
  too_small: 'القيمة أقل من المسموح أو فارغة',
  too_big: 'القيمة أكبر من المسموح',
  invalid_format: 'الصيغة غير صحيحة',
  invalid_type: 'القيمة غير صحيحة',
  invalid_value: 'القيمة غير مسموحة',
  unrecognized_keys: 'حقل غير مسموح',
  links_not_allowed: 'لا يمكن إضافة روابط في الرأي.',
  control_characters: 'النص يحتوي على رموز غير مسموحة',
  invalid_price: 'السعر غير صحيح. اكتبه بالريال، مثل 25 أو 25.50',
  unit_label_required: 'اكتب وحدة السعر (مثل: للنسخة أو شهرياً)',
  unit_label_not_allowed: 'السعر الثابت لا يحتاج وحدة',
  pricing_fields_together: 'نموذج السعر والسعر يُرسلان معاً',
  invalid_category: 'التصنيف غير موجود',
  invalid_group: 'المجموعة غير موجودة',
  // Branch hours (ADR-061).
  invalid_time: 'الوقت غير صحيح.',
  close_before_open:
    'وقت الإغلاق يجب أن يكون بعد وقت الفتح في اليوم نفسه. للساعات بعد منتصف الليل أضفها لليوم التالي.',
  periods_overlap: 'الفترة الثانية يجب أن تبدأ بعد انتهاء الفترة الأولى.',
  duplicate_name: 'اسم الحقل مكرر',
  duplicate_option: 'خيار مكرر',
  min_above_max: 'الحد الأدنى أكبر من الأقصى',
  form_too_large: 'النموذج كبير جداً، قلّل عدد الحقول أو الخيارات',
  quantity_field_required: 'السعر حسب الوحدة يحتاج حقل العدد (quantity).',
  quantity_field_invalid: 'حقل العدد يجب أن يكون رقماً إلزامياً وأقل قيمة له 1.',
  quantity_field_not_allowed: 'الاسم quantity محجوز للسعر حسب الوحدة. احذف هذا الحقل.',
  total_exceeds_limit:
    'السعر × أكبر عدد مسموح يتجاوز الحد المسموح للمبلغ. قلّل الحد الأقصى للعدد أو السعر.',
  field_type_changed: 'لا يمكن تغيير نوع حقل محفوظ. احذفه وأضف حقلاً جديداً.',
  credential_field_not_allowed:
    'لا يُسمح بحقول تطلب كلمات مرور أو رموز تحقق أو بيانات دخول (أبشر، نفاذ، قوى). المنصة لا تجمع هذه البيانات أبداً.',
  invalid_saudi_mobile: 'أدخل رقم جوال سعودي صحيحاً.',
  invalid_branch: 'الفرع المختار غير متاح. اختر فرعاً آخر.',
  required: 'هذا الحقل مطلوب.',
  must_be_checked: 'يجب الموافقة للمتابعة.',
  too_many_answers: 'عدد الإجابات أكبر من المسموح.',
  request_rejected: 'تعذّر قبول الطلب. حدّث الصفحة وحاول مرة أخرى.',
  details_too_large: 'حجم بيانات النموذج كبير جداً.',
  invalid_ticket_code: 'رقم الطلب غير صحيح. مثال: RZ-ABCD2345',
  // Personal account and password (T7.5).
  incorrect: 'كلمة المرور الحالية غير صحيحة.',
  same_as_current: 'اختر كلمة مرور مختلفة عن الحالية.',
  nothing_to_update: 'لا يوجد تغيير لحفظه.',
};

// Errors that are not about one field (409 and similar). The `code` comes from the server.
const CODE_MESSAGES = {
  SLUG_TAKEN: 'هذا المعرّف مستخدم من قبل. اختر معرّفاً آخر.',
  BRANCH_HAS_ACTIVE_EMPLOYEES: 'لا يمكن إيقاف الفرع وفيه موظفون نشطون. انقلهم أو أوقفهم أولاً.',
  BRANCH_HAS_OPEN_TICKETS: 'لا يمكن إيقاف الفرع وفيه طلبات مدفوعة لم تكتمل بعد.',
  VALIDATION_ERROR: 'تحقق من الحقول المُشار إليها ثم حاول مرة أخرى.',
  IDEMPOTENCY_CONFLICT:
    'تغيّرت بيانات الطلب بعد محاولة سابقة. راجع البيانات ثم أرسل الطلب مرة أخرى.',
  TOO_MANY_UNPAID_TICKETS:
    'لديك عدة طلبات غير مدفوعة بهذا الرقم. أكمل دفعها أو انتظر 30 دقيقة ثم حاول مرة أخرى.',
  TOO_MANY_REQUESTS: 'محاولات كثيرة. انتظر قليلاً ثم حاول مرة أخرى.',
  TICKET_CODE_UNAVAILABLE: 'تعذّر إنشاء رقم الطلب الآن. حاول مرة أخرى بعد قليل.',
  TICKET_NOT_FOUND: 'لم نجد طلباً بهذه البيانات. تأكد من رقم الطلب ورقم الجوال ثم حاول مرة أخرى.',
  TICKET_EXPIRED: 'انتهت مهلة الدفع لهذا الطلب. أنشئ طلباً جديداً من صفحة الخدمة.',
  TICKET_ALREADY_PAID: 'تم دفع هذا الطلب من قبل. تابع حالته من صفحة التتبع.',
  TICKET_NOT_PAYABLE: 'لا يمكن دفع هذا الطلب حالياً. تواصل مع الفرع.',
  PAYMENTS_UNAVAILABLE: 'الدفع الإلكتروني غير متاح حالياً. حاول مرة أخرى لاحقاً.',
  PAYMENT_GATEWAY_UNAVAILABLE: 'تعذّر الاتصال ببوابة الدفع الآن. حاول مرة أخرى بعد قليل.',
  TARGET_NOT_ELIGIBLE: 'لا يمكن نقل الطلب إلى هذا الموظف. يجب أن يكون نشطاً وفي فرع الطلب نفسه.',
  TARGET_IS_CURRENT_OWNER: 'الطلب مسند إلى هذا الموظف أصلاً.',
  TICKET_NOT_REASSIGNABLE: 'لا يمكن نقل هذا الطلب في حالته الحالية.',
  BRANCH_INACTIVE: 'فرع هذا الطلب موقوف.',
  TICKET_STATE_CHANGED: 'تغيّرت حالة هذا الطلب، والمعروض الآن هو آخر وضع له.',
  TICKET_DEADLINE_PASSED:
    'انتهت مهلة هذا الطلب، ولم يعد من الممكن تنفيذ إجراء عليه. سيُعالَج تلقائياً.',
  REFUND_NOT_FAILED: 'هذا الاسترداد لم يعد متعثراً. حدّث الصفحة.',
  TICKET_CHANGED: 'تغيّرت حالة الطلب أثناء التنفيذ. حدّث الصفحة وحاول مرة أخرى.',
  TICKET_NOT_TIMED_OUT: 'هذا الطلب لم يعد في حالة انتهاء المهلة. حدّث الصفحة.',
  NO_PAID_PAYMENT:
    'لا توجد دفعة مدفوعة لهذا الطلب، فلا يمكن للنظام استرداد مبلغ له. راجع لوحة موسيار.',
  EMAIL_TAKEN: 'هذا البريد مستخدم لحساب آخر.',
  EMPLOYEE_HAS_OPEN_TICKETS:
    'لدى الموظف طلبات مفتوحة. أعد إسنادها من صفحة الطلبات أولاً، ثم حاول مرة أخرى.',
  ADMIN_ACCOUNT_PROTECTED: 'حسابات المديرين تُدار من سطر الأوامر فقط، وليس من هذه الصفحة.',
  EMAIL_CONFIRMATION_INVALID: 'رابط التأكيد غير صالح أو انتهت صلاحيته. اطلب تغيير البريد من جديد.',
  REVIEW_NOT_ALLOWED: 'يمكنك تقييم الطلب بعد اكتماله فقط.',
  REVIEW_EXISTS: 'تم إرسال رأي لهذا الطلب من قبل. شكراً لك.',
  // Customer service requests (ADR-066).
  DUPLICATE_SERVICE_REQUEST: 'لديك طلب مماثل قيد المراجعة لهذه الخدمة. سيتواصل معك المكتب قريباً.',
  TOO_MANY_SERVICE_REQUESTS:
    'لديك عدة طلبات قيد المراجعة بهذا الرقم. انتظر رد المكتب قبل إرسال طلب جديد.',
  REFERENCE_UNAVAILABLE: 'تعذّر إنشاء رقم الطلب الآن. حاول مرة أخرى بعد قليل.',
  SERVICE_REQUEST_CLOSED: 'هذا الطلب مغلق: أُنشئت منه خدمة أو رُفض. حدّث الصفحة.',
  SERVICE_NOT_CREATED: 'لم تُنشأ خدمة لهذا الطلب بعد، فلا يمكن تسجيل إبلاغ العميل.',
  CUSTOMER_DATA_REMOVED: 'حُذفت بيانات التواصل لهذا الطلب.',
  TOO_MANY_PAYMENT_ATTEMPTS: 'تجاوزت عدد محاولات الدفع المسموحة لهذا الطلب. تواصل مع الفرع.',
};

export function describeIssue(issue) {
  return ISSUE_MESSAGES[issue.message] ?? ISSUE_MESSAGES[issue.code] ?? 'قيمة غير صحيحة';
}

// All problems the server reported, with a readable message each.
export function issuesOf(error) {
  return Array.isArray(error?.details)
    ? error.details.map((issue) => ({ path: String(issue.path ?? ''), text: describeIssue(issue) }))
    : [];
}

// { price: '...', nameAr: '...' }: the first problem of each field, keyed by the first part of its path.
export function fieldErrors(error) {
  const result = {};
  for (const { path, text } of issuesOf(error)) {
    const field = path.split('.')[0];
    result[field] ??= text;
  }
  return result;
}

export function formMessage(error) {
  if (!error) return '';
  return CODE_MESSAGES[error.code] ?? error.message;
}
