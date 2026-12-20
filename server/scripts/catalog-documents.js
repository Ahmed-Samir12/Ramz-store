// What the customer should prepare for each service in catalog-data.js (ADR-067). Information only: the site never
// asks for an upload. Researched on 2026-12-20; the authorities change their rules, so review the lists regularly.
//
// `basis` says how far a list can be trusted, so a reviewer knows where to look first:
// - OFFICIAL  the authority's own service page was read and the list follows it (worded as papers to prepare)
// - PARTIAL   official text covers part of it, or only an excerpt could be read; the rest comes from news, guides or
//             normal practice: confirm it with the authority
// - OFFICE    no authority publishes a list (CVs, letters, monthly follow-up): our suggestion of what the office needs
// `source` is where to check (null for OFFICE). Neither field is stored in the database or shown to customers.
//
// Rules for editing: short items, at most 120 characters and 15 items (catalog-admin.schemas.js). Never ask for a
// password, a verification code or an Absher/Nafath login (ADR-013); a test refuses those words.
const OFFICIAL = 'OFFICIAL';
const PARTIAL = 'PARTIAL';
const OFFICE = 'OFFICE';

const MC = (id) => `https://mc.gov.sa/ar/eservices/Pages/ServiceDetails.aspx?sID=${id}`;
const HRSD = (path) => `https://www.hrsd.gov.sa/ministry-services/services/${path}`;
const ZATCA = (id) => `https://zatca.gov.sa/ar/eServices/Pages/eservices-${id}.aspx`;
const SRC = {
  traffic: 'https://www.moi.gov.sa',
  balady: 'https://balady.gov.sa/ar/services/إصدار-رخصة-تجارية',
  baladyRenewal: 'https://balady.gov.sa/en/services/renewing-commercial-license',
  gosi: 'https://www.gosi.gov.sa/GOSIOnline/Complete_Establishment_Activation',
  gosiVoluntary: 'https://www.gosi.gov.sa/GOSIOnline/FAQ_VIC',
  visa: 'https://my.gov.sa/ar/services/19391',
  workPermit: 'https://my.gov.sa/ar/services/19034',
  procurement: 'https://www.uqn.gov.sa/decisions-and-regulations/4002573',
  prequalification:
    'https://www.mof.gov.sa/Knowledgecenter/newGovTendandProcLow/Documents/GuidelineControls_forQualifyingCompetitors.pdf',
  eInvoicing:
    'https://zatca.gov.sa/ar/E-Invoicing/Introduction/Guidelines/Documents/E-Invoicing-Detailed-Guidelines.pdf',
  absher: 'https://www.absher.sa',
  passport: 'https://www.albayan.ae/varieties/2022-06-12-1.4454598',
  trafficObjection: 'https://sabq.org/article/IVDFefH',
  address: 'https://www.sayidaty.net/node/1293391',
  sakani: 'https://momah.gov.sa/ar/e-services/residential-support-request',
  sakaniObjection: 'https://elsout.com/how-to-submit-sakani-objection/',
  admission: 'https://moe.gov.sa/ar/services/unified-services-guide/unified-admission',
  chamber: 'https://mc.gov.sa/ar/Pages/CCS.aspx',
};
const WPS = HRSD('wage-protection-file-upload-service');

const list = (basis, source, ...docs) => ({ basis, source, docs });

// Wording used by more than one service, so it stays the same everywhere.
const ID = 'صورة الهوية الوطنية سارية المفعول';
const ID_OR_IQAMA = 'صورة الهوية الوطنية أو الإقامة سارية المفعول';
const ID_NUMBER = 'رقم الهوية الوطنية أو الإقامة';
const NATIONAL_ADDRESS = 'العنوان الوطني';
const CR = 'صورة السجل التجاري ساري المفعول';
const CR_ACTIVE = 'صورة السجل التجاري (يجب أن يكون نشطًا)';
const UNIFIED = 'الرقم الوطني الموحد للمنشأة';
const OWNER_ID = 'صورة هوية المالك أو المفوّض';
const MANAGER_ID = 'صورة هوية المدير أو الممثل النظامي للشركة';
const DELEGATION = 'وكالة شرعية أو تفويض إذا كان مقدم الطلب غير المالك';
const COMPANY_DELEGATION = 'وكالة شرعية أو تفويض إذا كان مقدم الطلب غير المدير';
const ARTICLES = 'عقد التأسيس أو النظام الأساس';
const CONTACT = 'رقم الجوال والبريد الإلكتروني للمنشأة';
const IBAN = 'شهادة الآيبان لحساب المنشأة البنكي';
const PERSONAL_IBAN = 'رقم الآيبان لحساب بنكي باسم المتقدم';
const GOSI_CERT = 'شهادة التأمينات الاجتماعية سارية المفعول';
const ZAKAT_CERT = 'شهادة الزكاة أو الضريبة سارية المفعول';
const CHAMBER_CERT = 'شهادة اشتراك الغرفة التجارية سارية المفعول';
const SAUDIZATION_CERT = 'شهادة تحقيق نسبة التوطين';
const ACTIVITY_LICENSE = 'ترخيص الجهة المختصة إذا كان النشاط يتطلب ترخيصًا';
const ADDED_LICENSE = 'ترخيص ساري إذا كان النشاط المضاف يتطلب ترخيصًا';
const CANCELLED_LICENSE = 'إفادة بإلغاء الترخيص عند حذف نشاط مرخّص';
const FOREIGN_INVESTMENT = 'شهادة تسجيل استثمار سارية إذا كان أحد الشركاء أجنبيًا';
const JSC_MINUTES = 'محضر الجمعية وخطاب مصادق من الغرفة للشركات المساهمة';
const PROFESSIONAL_LICENSE = 'رخص مهنية سارية للشركاء في الشركة المهنية';
const CENTRAL_BANK = 'موافقة البنك المركزي السعودي إذا كان النشاط يتطلبها';
const TRADE_NAME = 'الاسم التجاري المقترح أو المحجوز';
const COMPANY_OBJECTS = 'نشاط الشركة وأغراضها ومدتها ومقرها';
const EMPLOYEES_LIST = 'قائمة الموظفين مع أرقام الهوية أو الإقامة';
const WORKER_IQAMA = 'صورة إقامة العامل سارية المفعول';
const EMPLOYER_ID = 'صورة هوية صاحب العمل';
const COMPLIANT_PERMITS = 'رخص عمل سارية لجميع عمالة المنشأة والتزام بحماية الأجور';
const SITE_CONTRACT = 'عقد الإيجار أو صك الملكية أو عقد الاستثمار للموقع';
const PAYROLL = 'كشف الرواتب الشهري وأرقام الآيبان';
const UPDATED_DATA = 'البيانات المراد تحديثها (الدخل، السكن، التابعون، الحساب البنكي)';
const CHANGE_PROOF = 'المستند الذي يثبت التغيير';

// Lists shared by the establishment and the company version of the same service.
const municipalLicense = (who) => [
  CR,
  who,
  SITE_CONTRACT,
  'صورة خارجية للمحل تظهر فيها اللوحة',
  'صورة من رخصة البناء',
  'فاتورة أدوات السلامة أو تقرير سلامة من الدفاع المدني للأنشطة الفورية',
  'عقد نظافة (حسب نوع النشاط)',
];
const vatRegistration = (who) => [
  CR,
  who,
  'الرقم المميز لدى هيئة الزكاة والضريبة والجمارك',
  'بيان الإيرادات السنوية (الإلزامي فوق 375,000 ريال والاختياري فوق 187,500 ريال)',
  IBAN,
  CONTACT,
];
const taxReturn = (...extra) => [
  'الرقم الضريبي أو الرقم المميز',
  'الفترة المالية ونوع الإقرار المطلوب',
  'القوائم المالية أو بيانات الإيرادات والمصروفات للفترة',
  'فواتير المبيعات والمشتريات للفترة',
  ...extra,
];
const gosiFile = (who, delegation) => [CR, who, delegation, EMPLOYEES_LIST, IBAN, CONTACT];
const qiwa = (who, delegation) => [CR, UNIFIED, who, delegation, NATIONAL_ADDRESS, CONTACT];
const mudad = (who) => [
  CR,
  who,
  'رقم المنشأة في وزارة الموارد البشرية وفي التأمينات الاجتماعية',
  IBAN,
  'كشف بأسماء الموظفين ورواتبهم وأرقام الآيبان',
];
const etimad = (who, delegation) => [
  CR,
  who,
  delegation,
  CHAMBER_CERT,
  ZAKAT_CERT,
  GOSI_CERT,
  SAUDIZATION_CERT,
  IBAN,
];
const hrFile = (who, ...extra) => [
  CR,
  ...extra,
  'التراخيص المطلوبة للنشاط (ترخيص واحد ساري على الأقل)',
  who,
  'وكالة شرعية إذا كان مقدم الطلب وكيلًا',
  'النشاط الاقتصادي ومكتب العمل التابعة له المنشأة',
  NATIONAL_ADDRESS,
  CONTACT,
];
const followUp = (who) => [
  CR,
  who,
  'رقم المعاملة واسم الجهة الحكومية',
  'أي خطابات أو إشعارات سابقة تخص المعاملة',
];
const monthlyFollowUp = (who, ...extra) => [
  CR,
  who,
  EMPLOYEES_LIST,
  'قائمة بالتراخيص والشهادات وتواريخ انتهائها',
  ...extra,
];

export const catalogDocuments = {
  // ---- individuals: support, housing, address
  'social-security-registration': list(
    PARTIAL,
    HRSD('69888'),
    ID,
    'سجل الأسرة وهويات التابعين',
    'إثبات السكن: عقد إيجار إلكتروني أو صك ملكية أو شهادة سكن',
    'ما يثبت الدخل إن وجد',
    PERSONAL_IBAN,
    'صك الطلاق أو شهادة الوفاة أو صك الإعالة (حسب الحالة)',
    'تقرير طبي لغير القادرين على العمل (حسب الحالة)',
  ),
  'social-security-update': list(PARTIAL, HRSD('69888'), ID, UPDATED_DATA, CHANGE_PROOF),
  'citizen-account-registration': list(
    PARTIAL,
    HRSD('1154073'),
    'صورة الهوية الوطنية أو بطاقة التنقل',
    'سجل الأسرة وبيانات التابعين',
    'تعريف بالراتب وما يثبت أي دخل إضافي (للمتقدم وللزوجة إن وجد)',
    'إثبات السكن للمستقلين: عقد إيجار موثق أو صك ملكية أو تعريف سكن',
    PERSONAL_IBAN,
    'صك الإعالة أو الولاية أو الطلاق أو حصر الورثة (حسب الحالة)',
  ),
  'citizen-account-update': list(PARTIAL, HRSD('1154073'), ID, UPDATED_DATA, CHANGE_PROOF),
  'sakani-registration': list(
    PARTIAL,
    SRC.sakani,
    ID,
    'سجل الأسرة',
    'تعريف بالراتب أو ما يثبت الدخل',
    'بيانات السكن الحالي (إيجار أو ملك)',
    'صك الإعالة للمرأة المعيلة لأسرتها (حسب الحالة)',
  ),
  'eligibility-objection': list(
    PARTIAL,
    SRC.sakaniObjection,
    ID,
    'نتيجة الأهلية وسبب عدم الاستحقاق كما يظهر في المنصة',
    'تعريف بالراتب أو ما يثبت الدخل الحالي',
    'سجل الأسرة',
    'المستند الذي يثبت صحة الاعتراض (صك إعالة أو طلاق أو إثبات سكن أو عدم تملك)',
  ),
  'national-address-certificate': list(
    PARTIAL,
    SRC.address,
    'رقم الهوية الوطنية أو الإقامة أو السجل التجاري',
    'العنوان الوطني المسجّل',
  ),
  'national-address-registration': list(
    PARTIAL,
    SRC.address,
    ID_OR_IQAMA,
    'موقع السكن على الخريطة مع رقم المبنى والحي والرمز البريدي',
    'رقم الجوال المسجّل باسمك',
    'عقد الإيجار أو صك الملكية (عند الحاجة)',
  ),

  // ---- individuals: appointments, residency
  'individual-government-appointments': list(
    OFFICE,
    null,
    ID_NUMBER,
    'اسم الجهة ونوع الخدمة والفرع أو المدينة',
    'التاريخ والوقت المناسبان لك',
    'رقم الجوال المسجّل باسمك',
  ),
  'absher-services': list(
    OFFICE,
    null,
    ID_OR_IQAMA,
    'تفاصيل الخدمة المطلوبة',
    'المستندات الخاصة بالخدمة المطلوبة (نوضحها لك بعد الحجز)',
  ),
  'passports-services': list(
    PARTIAL,
    SRC.passport,
    ID,
    'جواز السفر الحالي عند التجديد',
    'صور شخصية حديثة (حسب الخدمة)',
    'سجل الأسرة لخدمات أفراد الأسرة',
    'ما يثبت سداد الرسوم والمخالفات المرورية',
    NATIONAL_ADDRESS,
  ),
  'iqama-issue-renewal': list(
    PARTIAL,
    SRC.absher,
    'جواز سفر المقيم ساري المفعول',
    'رقم الإقامة للتجديد أو رقم الحدود للإصدار',
    EMPLOYER_ID,
    'تأمين طبي ساري المفعول',
    'نتيجة الفحص الطبي من مركز معتمد (للإصدار لأول مرة)',
    'رخصة عمل سارية للعاملين في المنشآت',
    'ما يثبت سداد الرسوم',
  ),
  'exit-reentry-visa': list(
    PARTIAL,
    SRC.absher,
    'إقامة سارية المفعول',
    'جواز سفر صلاحيته أكثر من 90 يومًا',
    EMPLOYER_ID,
    'مدة السفر المطلوبة ونوع التأشيرة (مفردة أو متعددة)',
    'ما يثبت سداد رسوم التأشيرة والمخالفات المرورية',
  ),
  'final-exit-visa': list(
    PARTIAL,
    SRC.absher,
    'إقامة سارية المفعول',
    'جواز سفر صلاحيته 60 يومًا أو أكثر',
    EMPLOYER_ID,
    'ما يثبت سداد المخالفات المرورية',
    'ما يثبت نقل ملكية أي مركبة مسجّلة باسم المقيم',
  ),
  'individual-worker-transfer': list(
    OFFICIAL,
    HRSD('نقل-خدمات-العمالة-المنزلية-من-فرد-إلى-فرد'),
    WORKER_IQAMA,
    'صورة هوية صاحب العمل الحالي',
    'صورة هوية صاحب العمل الجديد',
    'تعريف بالراتب أو كشف حساب بنكي',
    'أرقام الجوال للعامل وصاحبي العمل لإتمام الموافقات',
  ),
  'individual-worker-profession-change': list(
    PARTIAL,
    HRSD('70102'),
    WORKER_IQAMA,
    'صورة جواز سفر العامل',
    EMPLOYER_ID,
    'المهنة الحالية والمهنة المطلوبة',
    'المؤهل أو شهادة الاعتماد المهني إذا كانت المهنة تتطلب ذلك',
  ),

  // ---- individuals: traffic
  'driving-license-issue': list(
    PARTIAL,
    SRC.traffic,
    'صورة الهوية الوطنية أو الإقامة (العمر 18 سنة فأكثر للرخصة الخاصة)',
    'نتيجة الفحص الطبي من مركز معتمد',
    'صور شخصية مقاس 4×6',
    'ما يثبت اجتياز التدريب والاختبار في مدرسة القيادة',
    'ما يثبت سداد الرسوم',
  ),
  'driving-license-renewal': list(
    PARTIAL,
    SRC.absher,
    ID_OR_IQAMA,
    'رخصة القيادة الحالية',
    'نتيجة فحص طبي سارية من مركز معتمد',
    'ما يثبت سداد رسوم التجديد والمخالفات المرورية',
  ),
  'vehicle-registration-renewal': list(
    PARTIAL,
    SRC.absher,
    'صورة هوية مالك المركبة',
    'رخصة السير الحالية أو رقم اللوحة والرقم التسلسلي',
    'تأمين ساري المفعول على المركبة',
    'فحص فني دوري ساري (المركبات الخاصة الجديدة بعد 3 سنوات)',
    'ما يثبت سداد رسوم التجديد والمخالفات المرورية',
  ),
  'traffic-violation-objection': list(
    PARTIAL,
    SRC.trafficObjection,
    'صورة هوية الشخص المسجّلة عليه المخالفة',
    'رقم المخالفة وتاريخها (يقدّم الاعتراض خلال 30 يومًا)',
    'رقم لوحة المركبة',
    'سبب الاعتراض',
    'ما يدعم الاعتراض من صور أو مستندات إن وجدت',
  ),

  // ---- individuals: education, insurance, certificates
  'university-admission': list(
    OFFICIAL,
    SRC.admission,
    ID_OR_IQAMA,
    'شهادة الثانوية العامة أو ما يعادلها (لم يمضِ عليها أكثر من 5 سنوات غالبًا)',
    'نتيجة اختبار القدرات والاختبار التحصيلي (حسب الجامعة)',
    'ترتيب الرغبات (الجامعات والتخصصات)',
    'البريد الإلكتروني ورقم الجوال',
    'موافقة جهة العمل إذا كان المتقدم موظفًا',
  ),
  'individual-gosi-registration': list(
    PARTIAL,
    SRC.gosiVoluntary,
    'صورة الهوية الوطنية (العمر من 18 إلى أقل من 60 سنة)',
    'وثيقة العمل الحر أو السجل التجاري أو رخصة المهنة',
    'شريحة الدخل الشهري المطلوبة للاشتراك',
    'نموذج الإفصاح الطبي (عند الطلب)',
    'رقم الآيبان ورقم الجوال',
  ),
  'gosi-certificates': list(
    OFFICE,
    null,
    ID_NUMBER,
    'نوع الشهادة المطلوبة (مدة الاشتراك أو الأجر أو غيرها)',
    'اسم الجهة الموجهة إليها الشهادة إن وجدت',
  ),
  'electronic-certificates': list(
    OFFICE,
    null,
    ID_NUMBER,
    'اسم الشهادة المطلوبة والجهة المصدرة لها',
    'رقم الشهادة أو المرجع إن وجد',
  ),

  // ---- individuals: writing and design
  'professional-cv': list(
    OFFICE,
    null,
    'البيانات الشخصية ووسائل التواصل',
    'المؤهلات الدراسية وتواريخها',
    'الخبرات العملية والمسميات الوظيفية',
    'الدورات والمهارات واللغات',
    'السيرة الذاتية السابقة إن وجدت',
    'صورة شخصية (اختيارية)',
  ),
  'official-letter': list(
    OFFICE,
    null,
    'الاسم الكامل كما في الهوية',
    'اسم الجهة الموجه إليها الخطاب',
    'موضوع الخطاب والطلب المحدد',
    'المستندات الداعمة إن وجدت',
  ),
  'complaint-objection-drafting': list(
    OFFICE,
    null,
    ID_OR_IQAMA,
    'ملخص الوقائع مع التواريخ',
    'القرار أو المعاملة محل الشكوى ورقمها',
    'المستندات والمراسلات المؤيدة',
    'الطلب النهائي المراد من الجهة',
  ),
  'advertisement-design': list(
    OFFICE,
    null,
    'الشعار بجودة عالية إن وجد',
    'نص الإعلان ووسائل التواصل',
    'المقاس المطلوب ومكان النشر',
    'الألوان أو نماذج تعجبك (اختياري)',
    'الصور المراد استخدامها إن وجدت',
  ),

  // ---- establishments: registers and licenses
  'business-commercial-registration': list(
    OFFICIAL,
    MC(38),
    'صورة هوية المالك (18 سنة فأكثر وغير موظف حكومي)',
    TRADE_NAME,
    'الأنشطة التجارية ورأس المال',
    'العنوان الوطني للمؤسسة',
    CONTACT,
    'بيانات مدير المؤسسة وصورة هويته',
    'رابط المتجر الإلكتروني إن وجد',
    ACTIVITY_LICENSE,
  ),
  'business-cr-amendment': list(
    OFFICIAL,
    MC(70),
    CR_ACTIVE,
    OWNER_ID,
    'التعديل المطلوب (النشاط أو الاسم أو العنوان أو رأس المال أو المدير)',
    ADDED_LICENSE,
    CANCELLED_LICENSE,
    'صورة هوية المدير الجديد عند تغيير المدير',
  ),
  'business-cr-data-update': list(
    OFFICIAL,
    MC(15),
    CR_ACTIVE,
    'صورة هوية المالك (18 سنة فأكثر وغير موظف حكومي)',
    CONTACT,
    'العنوان الوطني للمؤسسة',
    'بيانات التراخيص السارية إن وجدت',
    'أي تعديل مطلوب على النشاط أو الاسم أو رأس المال أو المدير',
  ),
  'business-trade-name': list(
    OFFICIAL,
    MC(1),
    'صورة هوية مقدم الطلب (18 سنة فأكثر)',
    'حتى 5 أسماء تجارية مقترحة بالعربية أو الإنجليزية',
    'تفويض إذا كان مقدم الطلب غير المستفيد من الاسم',
    'شهادة ملكية العلامة التجارية إذا كان الاسم مبنيًا على علامة',
  ),
  'business-municipal-license': list(OFFICIAL, SRC.balady, ...municipalLicense(OWNER_ID)),
  'business-municipal-license-renewal': list(
    PARTIAL,
    SRC.baladyRenewal,
    'رقم الرخصة التجارية الحالية',
    'صورة السجل التجاري ساري المفعول ويشمل نشاط الرخصة',
    OWNER_ID,
    SITE_CONTRACT,
    'شهادة أدوات السلامة أو تقرير فني أو تصريح سلامة (حسب النشاط)',
    'عقد نظافة (حسب نوع النشاط)',
  ),
  'business-balady-registration': list(
    PARTIAL,
    SRC.balady,
    CR,
    OWNER_ID,
    DELEGATION,
    NATIONAL_ADDRESS,
    CONTACT,
  ),
  'freelance-certificate': list(
    PARTIAL,
    HRSD('1065686'),
    'صورة الهوية الوطنية (سعودي، 18 سنة فأكثر)',
    'فئة العمل الحر والمهنة المطلوبة',
    'ما يثبت الخبرة أو المؤهل أو الرخصة المهنية (حسب المهنة)',
    'رقم الجوال والبريد الإلكتروني',
  ),
  'business-chamber-registration': list(
    PARTIAL,
    SRC.chamber,
    CR,
    OWNER_ID,
    DELEGATION,
    NATIONAL_ADDRESS,
    CONTACT,
  ),
  'business-chamber-renewal': list(
    PARTIAL,
    SRC.chamber,
    CR,
    OWNER_ID,
    'رقم اشتراك الغرفة التجارية أو الشهادة السابقة',
    'ما يثبت سداد رسوم الاشتراك (إن وجدت)',
  ),

  // ---- establishments: human resources
  'business-hr-file': list(OFFICIAL, HRSD('251214'), ...hrFile(OWNER_ID)),
  'business-qiwa-registration': list(PARTIAL, HRSD('251214'), ...qiwa(OWNER_ID, DELEGATION)),
  'business-qiwa-services': list(
    OFFICE,
    null,
    UNIFIED,
    OWNER_ID,
    DELEGATION,
    'الخدمة المطلوبة وأسماء الموظفين المعنيين وأرقام هوياتهم',
  ),
  'business-mudad-registration': list(OFFICIAL, WPS, ...mudad(OWNER_ID)),
  'business-wps-file': list(
    PARTIAL,
    WPS,
    'كشف رواتب الشهر (الأساسي والبدلات والحسومات) لكل موظف',
    'أرقام الهوية أو الإقامة والآيبان لكل موظف',
    'ما يثبت تحويل الرواتب من البنك',
    'شهر الأجور المطلوب (يُرفع الملف خلال 30 يومًا من الاستحقاق)',
    'مبررات أي تأخير أو فرق في الأجور إن وجد',
  ),
  'business-employment-contracts': list(
    OFFICIAL,
    HRSD('إدارة-العقود'),
    UNIFIED,
    'رقم هوية أو إقامة كل موظف ورقم جواله وبريده الإلكتروني',
    'المسمى الوظيفي والمهنة',
    'مدة العقد وتاريخ المباشرة وساعات العمل',
    'الراتب الأساسي والبدلات',
    'أي بنود إضافية متفق عليها',
  ),
  'business-worker-transfer': list(
    OFFICIAL,
    HRSD('طلب-نقل-العمالة-الوافدة'),
    'رقم إقامة العامل سارية المفعول ورقم جواله',
    'صورة السجل التجاري ساري المفعول للمؤسسة الجديدة',
    'بيانات عقد العمل المعروض على العامل',
    COMPLIANT_PERMITS,
    OWNER_ID,
  ),
  'business-worker-profession-change': list(
    OFFICIAL,
    HRSD('70102'),
    WORKER_IQAMA,
    'المهنة المطلوبة (غير مقصورة على السعوديين)',
    'شهادة مزاولة المهنة للمهن الهندسية أو المحاسبية أو البيطرية',
    'تراخيص المنشأة سارية المفعول',
    OWNER_ID,
  ),
  'business-work-permits': list(
    PARTIAL,
    SRC.workPermit,
    EMPLOYEES_LIST,
    UNIFIED,
    OWNER_ID,
    'رقم الحدود وتاريخ الدخول للعامل الجديد (خلال 90 يومًا من دخوله)',
    'ما يثبت سداد رسوم رخصة العمل (خلال 14 يومًا من الطلب)',
  ),
  'business-work-visa': list(
    PARTIAL,
    SRC.visa,
    CR,
    OWNER_ID,
    'المهنة والجنسية والجنس وعدد التأشيرات',
    'جهة القدوم (السفارة أو القنصلية)',
    COMPLIANT_PERMITS,
    'رصيد كافٍ لسداد رسوم التأشيرات',
  ),

  // ---- establishments: insurance and tax
  'business-gosi-file': list(PARTIAL, SRC.gosi, ...gosiFile(OWNER_ID, DELEGATION)),
  'business-gosi-certificate': list(
    OFFICE,
    null,
    CR,
    'رقم اشتراك المنشأة في التأمينات الاجتماعية',
    OWNER_ID,
    'ما يثبت سداد الاشتراكات المستحقة',
  ),
  'business-zakat-registration': list(
    PARTIAL,
    ZATCA('004'),
    CR,
    OWNER_ID,
    'رأس المال وتاريخ بداية النشاط والسنة المالية',
    IBAN,
    NATIONAL_ADDRESS,
    CONTACT,
  ),
  'business-vat-registration': list(PARTIAL, ZATCA('001'), ...vatRegistration(OWNER_ID)),
  'business-tax-return': list(PARTIAL, ZATCA('051'), ...taxReturn()),

  // ---- establishments: follow-up
  'business-data-update': list(
    OFFICE,
    null,
    CR,
    OWNER_ID,
    'البيانات المراد تحديثها والمنصات المطلوبة',
    'المستند الذي يثبت البيانات الجديدة',
  ),
  'business-etimad-registration': list(PARTIAL, SRC.procurement, ...etimad(OWNER_ID, DELEGATION)),
  'business-government-follow-up': list(OFFICE, null, ...followUp(OWNER_ID)),
  'business-files-monthly': list(OFFICE, null, ...monthlyFollowUp(OWNER_ID)),

  // ---- companies: formation and changes
  'llc-formation': list(
    OFFICIAL,
    MC(99),
    'صور هويات الشركاء والمديرين (18 سنة فأكثر وغير موظفين حكوميين)',
    TRADE_NAME,
    COMPANY_OBJECTS,
    'رأس المال ونسب الشركاء',
    'بيانات إدارة الشركة وصلاحيات المديرين',
    'سجل تجاري نشط للشريك إذا كان شركة',
    FOREIGN_INVESTMENT,
    PROFESSIONAL_LICENSE,
    'صك الولاية إذا كان أحد الشركاء قاصرًا',
    CENTRAL_BANK,
  ),
  'sjsc-formation': list(
    OFFICIAL,
    MC(94),
    'صور هويات المساهمين والمديرين (18 سنة فأكثر وغير موظفين حكوميين)',
    'مسودة النظام الأساس',
    TRADE_NAME,
    COMPANY_OBJECTS,
    'رأس المال وتوزيع الأسهم',
    'عقد التأسيس أو النظام الأساس للمؤسس إذا كان شركة',
    'تقرير مقيّم معتمد إذا زادت الحصص العينية عن نصف رأس المال',
    FOREIGN_INVESTMENT,
    'ترخيص البنك المركزي أو هيئة التأمين إذا كان النشاط يتطلبه',
  ),
  'articles-amendment': list(
    OFFICIAL,
    MC(82),
    UNIFIED,
    'سجل تجاري نشط وغير معلّق',
    'عقد التأسيس أو النظام الأساس الحالي',
    'المواد المطلوب تعديلها وصيغتها الجديدة',
    'قرار المساهمين أو الجمعية غير العادية للشركات المساهمة',
    'شهادة استثمار إذا كانت الشركة أجنبية أو مختلطة',
    'صور هويات الشركاء أو المديرين الجدد عند الإضافة',
  ),
  'company-data-amendment': list(
    OFFICIAL,
    MC(37),
    CR_ACTIVE,
    MANAGER_ID,
    'البيانات المطلوب تعديلها وقيمها الجديدة',
    JSC_MINUTES,
    FOREIGN_INVESTMENT,
  ),
  'company-activities-amendment': list(
    OFFICIAL,
    MC(37),
    CR_ACTIVE,
    'عقد التأسيس أو النظام الأساس (يجب أن يكون النشاط ضمن أغراض الشركة)',
    'الأنشطة المراد إضافتها أو حذفها',
    ADDED_LICENSE,
    CANCELLED_LICENSE,
    JSC_MINUTES,
  ),
  'company-partner-change': list(
    PARTIAL,
    MC(82),
    UNIFIED,
    'عقد التأسيس الحالي',
    'صور هويات الشركاء الداخلين والخارجين',
    'قرار الشركاء ونسب الحصص الجديدة',
    'ما يثبت التنازل عن الحصص أو بيعها',
    FOREIGN_INVESTMENT,
    'رخصة مهنية للشريك الجديد في الشركة المهنية',
  ),
  'company-manager-change': list(
    PARTIAL,
    MC(82),
    UNIFIED,
    ARTICLES,
    'قرار الشركاء أو المساهمين بتغيير المدير',
    'صورة هوية المدير الجديد (غير موظف حكومي)',
    'صلاحيات المدير الجديد ورقم جواله وبريده الإلكتروني',
  ),
  'company-commercial-registration': list(
    PARTIAL,
    MC(99),
    ARTICLES,
    MANAGER_ID,
    'الأنشطة التجارية ورأس المال',
    'العنوان الوطني للشركة',
    CONTACT,
    ACTIVITY_LICENSE,
    FOREIGN_INVESTMENT,
  ),
  'company-cr-data-update': list(
    OFFICIAL,
    MC(2),
    'رقم السجل التجاري (يجب أن يكون نشطًا)',
    MANAGER_ID,
    CONTACT,
    'العنوان الوطني للشركة',
    'بيانات التراخيص السارية إن وجدت',
    FOREIGN_INVESTMENT,
  ),
  'company-branches': list(
    PARTIAL,
    MC(40),
    'صورة السجل التجاري الرئيسي (يجب أن يكون نشطًا)',
    'قرار فتح الفرع أو ما ينص عليه عقد التأسيس',
    'صورة هوية مدير الفرع (18 سنة فأكثر وغير موظف حكومي)',
    'نشاط الفرع (ضمن أغراض الشركة) واسمه التجاري',
    'العنوان الوطني للفرع',
    ACTIVITY_LICENSE,
  ),
  'company-headquarters-move': list(
    PARTIAL,
    MC(37),
    CR_ACTIVE,
    MANAGER_ID,
    'العنوان الوطني للمقر الجديد',
    'عقد الإيجار أو صك ملكية المقر الجديد',
    'قرار الشركاء إذا كان المقر منصوصًا عليه في عقد التأسيس',
  ),
  'establishment-to-company': list(
    OFFICIAL,
    MC(52),
    'السجل التجاري للمؤسسة (يجب أن يكون نشطًا)',
    'صورة هوية مالك المؤسسة أو تفويض إلكتروني عنه',
    'صور هويات الشركاء (18 سنة فأكثر وغير موظفين حكوميين)',
    'قرار تنازل من المالك إذا لم يكن شريكًا في الشركة',
    COMPANY_OBJECTS,
    'رأس المال ونسب الشركاء وبيانات إدارة الشركة',
    PROFESSIONAL_LICENSE,
    FOREIGN_INVESTMENT,
    CENTRAL_BANK,
  ),

  // ---- companies: government files
  'company-government-files': list(
    PARTIAL,
    HRSD('251214'),
    CR,
    ARTICLES,
    MANAGER_ID,
    COMPANY_DELEGATION,
    NATIONAL_ADDRESS,
    CONTACT,
    IBAN,
    'الجهات المطلوب فتح ملفات لديها',
  ),
  'company-etimad-registration': list(
    PARTIAL,
    SRC.procurement,
    ...etimad(MANAGER_ID, COMPANY_DELEGATION),
  ),
  'company-qiwa-registration': list(
    PARTIAL,
    HRSD('251214'),
    ...qiwa(MANAGER_ID, COMPANY_DELEGATION),
  ),
  'company-mudad-registration': list(OFFICIAL, WPS, ...mudad(MANAGER_ID)),
  'company-gosi-file': list(PARTIAL, SRC.gosi, ...gosiFile(MANAGER_ID, COMPANY_DELEGATION)),
  'company-hr-file': list(OFFICIAL, HRSD('251214'), ...hrFile(MANAGER_ID, ARTICLES)),

  // ---- companies: tax and compliance
  'company-zakat-registration': list(
    PARTIAL,
    ZATCA('004'),
    CR,
    ARTICLES,
    MANAGER_ID,
    'رأس المال ونسب الشركاء والسنة المالية',
    IBAN,
    NATIONAL_ADDRESS,
    CONTACT,
  ),
  'company-vat-registration': list(PARTIAL, ZATCA('001'), ...vatRegistration(MANAGER_ID)),
  'company-tax-return': list(
    PARTIAL,
    ZATCA('051'),
    ...taxReturn(
      'قوائم مالية مدققة من محاسب قانوني للشركات الملزمة بذلك',
      'نموذج تسعير المعاملات للأطراف المرتبطة (إن انطبق)',
    ),
  ),
  'company-e-invoicing': list(
    PARTIAL,
    SRC.eInvoicing,
    'الرقم الضريبي وشهادة التسجيل في ضريبة القيمة المضافة',
    CR,
    'اسم نظام الفوترة المستخدم ومزوّده وعدد الأجهزة',
    'إشعار الهيئة بموعد الربط والتكامل إن وجد',
    'نموذج من الفواتير الحالية',
    'بيانات المسؤول التقني أو المحاسب للتنسيق',
  ),
  'company-compliance-certificate': list(
    OFFICE,
    null,
    CR,
    MANAGER_ID,
    'نوع الشهادة المطلوبة والجهة الطالبة لها',
    'رقم المنشأة لدى الجهة المصدرة للشهادة',
    'ما يثبت سداد المستحقات ورفع الإقرارات',
  ),
  'company-licenses': list(PARTIAL, SRC.balady, ...municipalLicense(MANAGER_ID)),

  // ---- companies: tenders and projects
  'company-tender-files': list(
    PARTIAL,
    SRC.procurement,
    'كراسة الشروط والمواصفات للمنافسة',
    CR,
    ZAKAT_CERT,
    GOSI_CERT,
    CHAMBER_CERT,
    SAUDIZATION_CERT,
    'الضمان الابتدائي إذا كانت المنافسة تتطلبه',
    'العرض الفني والعرض المالي أو بياناتهما',
    'سابقة أعمال الشركة',
  ),
  'company-prequalification': list(
    PARTIAL,
    SRC.prequalification,
    'وثيقة التأهيل الصادرة من الجهة',
    CR,
    'القوائم المالية المدققة لآخر 3 سنوات',
    'سابقة الأعمال والمشاريع المماثلة مع ما يثبتها',
    'السير الذاتية للكوادر الرئيسية وشهاداتهم',
    ZAKAT_CERT,
    GOSI_CERT,
    CHAMBER_CERT,
    SAUDIZATION_CERT,
    'شهادات التصنيف والجودة إن وجدت',
  ),
  'company-project-invoices': list(
    OFFICE,
    null,
    'صورة العقد أو أمر الشراء',
    'جدول الكميات والأعمال المنجزة للفترة',
    'محاضر الإنجاز أو الاستلام المعتمدة',
    'المستخلصات السابقة إن وجدت',
    'الفاتورة الضريبية',
    ZAKAT_CERT,
    GOSI_CERT,
    IBAN,
  ),

  // ---- companies: management
  'company-government-follow-up': list(OFFICE, null, ...followUp(MANAGER_ID)),
  'company-government-services-monthly': list(
    OFFICE,
    null,
    ...monthlyFollowUp(MANAGER_ID, COMPANY_DELEGATION),
  ),
  'company-affairs-monthly': list(
    OFFICE,
    null,
    ...monthlyFollowUp(MANAGER_ID, ARTICLES, COMPANY_DELEGATION),
  ),

  // ---- monthly packages
  'establishments-basic-package': list(OFFICE, null, ...monthlyFollowUp(OWNER_ID)),
  'establishments-advanced-package': list(
    OFFICE,
    null,
    ...monthlyFollowUp(OWNER_ID, DELEGATION, PAYROLL),
  ),
  'companies-gold-package': list(
    OFFICE,
    null,
    ...monthlyFollowUp(MANAGER_ID, ARTICLES, COMPANY_DELEGATION, PAYROLL),
  ),
  'companies-vip-package': list(
    OFFICE,
    null,
    ...monthlyFollowUp(
      MANAGER_ID,
      ARTICLES,
      COMPANY_DELEGATION,
      PAYROLL,
      'بيانات الإقرارات الضريبية والزكوية السابقة',
      'اسم مسؤول التواصل في الشركة ورقم جواله',
    ),
  ),
};
