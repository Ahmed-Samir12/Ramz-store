// The REAL service catalog supplied by the client on 2026-12-13 (ADR-065). Pure data: no database import, so a unit
// test checks every entry against the SAME rules the admin screen uses (catalog-admin.schemas.js).
// Loaded into a database by `node --env-file=.env scripts/import-catalog.js --actor <admin email> [--apply]`.
//
// - Names and prices are the client's, word for word. Descriptions were written for them (the client sent names and
//   prices only) and should be reviewed by the client; edit them here or later in the admin screen.
// - Prices are riyal TEXT ("120", "1500"), converted to integer halalas by the admin schema, never with floats.
// - Slugs (public URLs /s/:slug) never change once created. Three reuse rows from the development samples
//   (same service), so their links and old tickets stay valid.
// - Order in each list = display order (sortOrder 1, 2, 3...).
// - Never describe a service as needing a password, OTP or Absher/Nafath login: the platform never asks (ADR-013).

// - What the customer should prepare for each service is in catalog-documents.js (ADR-067), joined by slug below.
import { catalogDocuments } from './catalog-documents.js';

export const catalogCategories = [
  { slug: 'individual', nameAr: 'خدمات الأفراد' },
  { slug: 'business', nameAr: 'خدمات المؤسسات' },
  { slug: 'companies', nameAr: 'خدمات الشركات' },
  { slug: 'packages', nameAr: 'الباقات الشهرية' },
];

// Display order of the categories on the home page. "student" (development sample) is not in the client's list; the
// script leaves it as it is and reports it.
export const CATEGORY_ORDER = ['individual', 'business', 'companies', 'packages'];

export const catalogGroups = [
  // ---- individuals
  {
    slug: 'individual-social-support',
    categorySlug: 'individual',
    nameAr: 'الضمان والدعم والإسكان',
  },
  { slug: 'individual-national-address', categorySlug: 'individual', nameAr: 'العنوان الوطني' },
  {
    slug: 'individual-appointments',
    categorySlug: 'individual',
    nameAr: 'المواعيد وأبشر والجوازات',
  },
  { slug: 'individual-residency', categorySlug: 'individual', nameAr: 'الإقامة والعمالة' },
  { slug: 'individual-traffic', categorySlug: 'individual', nameAr: 'المرور والمركبات' },
  {
    slug: 'individual-education-insurance',
    categorySlug: 'individual',
    nameAr: 'التعليم والتأمينات والشهادات',
  },
  { slug: 'individual-writing-design', categorySlug: 'individual', nameAr: 'الكتابة والتصميم' },
  // ---- establishments
  {
    slug: 'business-licenses',
    categorySlug: 'business',
    nameAr: 'السجلات والتراخيص والغرفة التجارية',
  },
  { slug: 'business-hr', categorySlug: 'business', nameAr: 'الموارد البشرية والعمالة' },
  {
    slug: 'business-insurance-tax',
    categorySlug: 'business',
    nameAr: 'التأمينات والزكاة والضريبة',
  },
  { slug: 'business-follow-up', categorySlug: 'business', nameAr: 'المتابعة والخدمات العامة' },
  // ---- companies
  { slug: 'companies-formation', categorySlug: 'companies', nameAr: 'التأسيس والتعديل' },
  {
    slug: 'companies-government-files',
    categorySlug: 'companies',
    nameAr: 'الملفات الحكومية والمنصات',
  },
  {
    slug: 'companies-tax-compliance',
    categorySlug: 'companies',
    nameAr: 'الزكاة والضريبة والامتثال',
  },
  { slug: 'companies-tenders', categorySlug: 'companies', nameAr: 'المنافسات والمشاريع' },
  { slug: 'companies-management', categorySlug: 'companies', nameAr: 'المتابعة والإدارة' },
  // ---- monthly packages
  { slug: 'monthly-packages', categorySlug: 'packages', nameAr: 'باقات المؤسسات والشركات' },
];

// Short helpers: most services are a fixed price with an optional notes field.
const fixed = (slug, groupSlug, nameAr, price, descriptionAr) => ({
  slug,
  groupSlug,
  nameAr,
  descriptionAr,
  pricingModel: 'FIXED',
  price,
  priceUnitLabel: null,
});
const monthly = (slug, groupSlug, nameAr, price, descriptionAr) => ({
  slug,
  groupSlug,
  nameAr,
  descriptionAr,
  pricingModel: 'MONTHLY',
  price,
  priceUnitLabel: 'شهريًا',
});

const G = {
  social: 'individual-social-support',
  address: 'individual-national-address',
  appointments: 'individual-appointments',
  residency: 'individual-residency',
  traffic: 'individual-traffic',
  education: 'individual-education-insurance',
  writing: 'individual-writing-design',
  licenses: 'business-licenses',
  hr: 'business-hr',
  tax: 'business-insurance-tax',
  followUp: 'business-follow-up',
  formation: 'companies-formation',
  govFiles: 'companies-government-files',
  compliance: 'companies-tax-compliance',
  tenders: 'companies-tenders',
  management: 'companies-management',
  packages: 'monthly-packages',
};

const services = [
  // ======== أولاً: خدمات الأفراد ========
  fixed(
    'social-security-registration',
    G.social,
    'التسجيل في الضمان الاجتماعي',
    '120',
    'مساعدتك في تقديم طلب التسجيل في الضمان الاجتماعي المطوّر، وتجهيز البيانات والمستندات المطلوبة ومتابعة الطلب.',
  ),
  fixed(
    'social-security-update',
    G.social,
    'تحديث بيانات الضمان الاجتماعي',
    '80',
    'تحديث بياناتك في الضمان الاجتماعي (الدخل، أفراد الأسرة، السكن) لتبقى أهليتك ومستحقاتك صحيحة.',
  ),
  fixed(
    'citizen-account-registration',
    G.social,
    'التسجيل في حساب المواطن',
    '100',
    'مساعدتك في التسجيل في برنامج حساب المواطن وإضافة التابعين وإدخال بيانات الدخل.',
  ),
  fixed(
    'citizen-account-update',
    G.social,
    'تحديث بيانات حساب المواطن',
    '80',
    'تحديث بيانات الدخل أو السكن أو التابعين في حساب المواطن قبل موعد الدورة.',
  ),
  fixed(
    'sakani-registration',
    G.social,
    'التسجيل في منصة سكني',
    '150',
    'مساعدتك في التسجيل في منصة سكني والتحقق من الأهلية واستعراض خيارات الدعم السكني.',
  ),
  fixed(
    'eligibility-objection',
    G.social,
    'تقديم اعتراض على الأهلية',
    '120',
    'صياغة وتقديم اعتراض على نتيجة الأهلية في الضمان الاجتماعي أو حساب المواطن أو سكني، ومتابعته.',
  ),
  fixed(
    'national-address-certificate',
    G.address,
    'استخراج العنوان الوطني',
    '50',
    'استخراج وثيقة إثبات العنوان الوطني المعتمدة من سبل.',
  ),
  fixed(
    'national-address-registration',
    G.address,
    'تسجيل وتحديث العنوان الوطني',
    '75',
    'تسجيل عنوانك الوطني لأول مرة أو تحديثه بعد الانتقال إلى سكن جديد.',
  ),
  fixed(
    'individual-government-appointments',
    G.appointments,
    'حجز المواعيد الحكومية',
    '75',
    'حجز موعدك لدى الجهات الحكومية (الجوازات، الأحوال المدنية، المرور وغيرها) في الوقت المناسب لك.',
  ),
  fixed(
    'absher-services',
    G.appointments,
    'خدمات أبشر ومتابعة الطلبات',
    '80',
    'المساعدة في خدمات أبشر الإلكترونية ومتابعة حالة طلباتك القائمة. لا نطلب كلمة المرور أو رمز التحقق الخاص بحسابك.',
  ),
  fixed(
    'passports-services',
    G.appointments,
    'خدمات الجوازات',
    '150',
    'المساعدة في خدمات الجوازات للمواطنين والمقيمين وتجهيز المتطلبات ومتابعة الطلب.',
  ),
  fixed(
    'iqama-issue-renewal',
    G.residency,
    'إصدار وتجديد هوية مقيم – تنفيذ الطلب',
    '150',
    'تنفيذ طلب إصدار أو تجديد هوية مقيم بعد سداد الرسوم الحكومية، ومتابعته حتى الاكتمال.',
  ),
  fixed(
    'exit-reentry-visa',
    G.residency,
    'إصدار خروج وعودة – تنفيذ الطلب',
    '100',
    'تنفيذ طلب تأشيرة خروج وعودة (مفردة أو متعددة) بعد سداد الرسوم الحكومية.',
  ),
  fixed(
    'final-exit-visa',
    G.residency,
    'إصدار خروج نهائي – تنفيذ الطلب',
    '100',
    'تنفيذ طلب تأشيرة الخروج النهائي للعامل والتأكد من استيفاء المتطلبات قبل الإصدار.',
  ),
  fixed(
    'individual-worker-transfer',
    G.residency,
    'نقل خدمات عامل – تنفيذ الطلب',
    '250',
    'تنفيذ طلب نقل خدمات عامل منزلي ومتابعة موافقة الطرفين حتى اكتمال النقل.',
  ),
  fixed(
    'individual-worker-profession-change',
    G.residency,
    'تغيير مهنة عامل – تنفيذ الطلب',
    '150',
    'تنفيذ طلب تغيير مهنة عامل منزلي ومتابعته حتى الاعتماد.',
  ),
  fixed(
    'driving-license-issue',
    G.traffic,
    'إصدار رخصة قيادة – مساعدة بالتقديم',
    '120',
    'المساعدة في التقديم على إصدار رخصة القيادة وحجز موعد مدرسة القيادة والفحص الطبي.',
  ),
  fixed(
    'driving-license-renewal',
    G.traffic,
    'تجديد رخصة قيادة – مساعدة بالتقديم',
    '80',
    'المساعدة في تقديم طلب تجديد رخصة القيادة بعد سداد الرسوم الحكومية.',
  ),
  fixed(
    'vehicle-registration-renewal',
    G.traffic,
    'تجديد استمارة مركبة – مساعدة بالتقديم',
    '80',
    'المساعدة في تجديد رخصة سير المركبة (الاستمارة) والتأكد من سريان الفحص الدوري والتأمين.',
  ),
  fixed(
    'traffic-violation-objection',
    G.traffic,
    'الاعتراض على المخالفات المرورية',
    '80',
    'صياغة وتقديم اعتراض على المخالفات المرورية خلال المدة النظامية ومتابعة نتيجته.',
  ),
  fixed(
    'university-admission',
    G.education,
    'التسجيل في الجامعات',
    '120',
    'مساعدتك في التسجيل في بوابات القبول الجامعي وترتيب الرغبات ومتابعة نتائج القبول.',
  ),
  fixed(
    'individual-gosi-registration',
    G.education,
    'التسجيل في التأمينات الاجتماعية',
    '100',
    'التسجيل في التأمينات الاجتماعية للعمل الحر أو الاشتراك الاختياري.',
  ),
  fixed(
    'gosi-certificates',
    G.education,
    'استخراج شهادات التأمينات',
    '75',
    'استخراج شهادة الاشتراك أو مدة الخدمة أو الراتب من التأمينات الاجتماعية.',
  ),
  fixed(
    'electronic-certificates',
    G.education,
    'استخراج شهادات إلكترونية',
    '75',
    'استخراج الشهادات والوثائق المتاحة إلكترونيًا من المنصات الحكومية وطباعتها.',
  ),
  fixed(
    'professional-cv',
    G.writing,
    'إعداد سيرة ذاتية احترافية',
    '120',
    'إعداد سيرة ذاتية احترافية بالعربية أو الإنجليزية، منسقة وجاهزة للتقديم على الوظائف.',
  ),
  fixed(
    'official-letter',
    G.writing,
    'كتابة خطاب رسمي',
    '70',
    'كتابة خطاب رسمي موجّه لجهة حكومية أو خاصة بصياغة واضحة وسليمة.',
  ),
  fixed(
    'complaint-objection-drafting',
    G.writing,
    'صياغة شكوى أو اعتراض',
    '150',
    'صياغة شكوى أو اعتراض نظامي مدعّم بالوقائع، جاهز للتقديم للجهة المختصة.',
  ),
  fixed(
    'advertisement-design',
    G.writing,
    'تصميم إعلان شخصي أو تجاري',
    '70',
    'تصميم إعلان شخصي أو تجاري جاهز للنشر في وسائل التواصل أو الطباعة.',
  ),

  // ======== ثانياً: خدمات المؤسسات ========
  fixed(
    'business-commercial-registration',
    G.licenses,
    'إصدار سجل تجاري',
    '500',
    'إصدار السجل التجاري للمؤسسة وتجهيز المتطلبات واختيار الأنشطة المناسبة.',
  ),
  fixed(
    'business-cr-amendment',
    G.licenses,
    'تعديل سجل تجاري',
    '300',
    'تعديل بيانات السجل التجاري للمؤسسة مثل الأنشطة أو الاسم أو العنوان أو رأس المال.',
  ),
  fixed(
    'business-cr-data-update',
    G.licenses,
    'تجديد بيانات السجل التجاري',
    '300',
    'تأكيد وتجديد بيانات السجل التجاري سنويًا لتجنب إيقاف الخدمات.',
  ),
  fixed(
    'business-trade-name',
    G.licenses,
    'حجز اسم تجاري',
    '250',
    'البحث عن اسم تجاري متاح وحجزه وفق ضوابط وزارة التجارة.',
  ),
  fixed(
    'business-municipal-license',
    G.licenses,
    'إصدار رخصة بلدية',
    '400',
    'إصدار رخصة النشاط البلدية للمحل وتجهيز المستندات المطلوبة.',
  ),
  fixed(
    'business-municipal-license-renewal',
    G.licenses,
    'تجديد رخصة بلدية',
    '250',
    'تجديد رخصة النشاط البلدية قبل انتهائها ومتابعة الاشتراطات.',
  ),
  fixed(
    'business-balady-registration',
    G.licenses,
    'التسجيل في منصة بلدي',
    '100',
    'إنشاء حساب المنشأة في منصة بلدي وربطه بالسجل التجاري.',
  ),
  fixed(
    'freelance-certificate',
    G.licenses,
    'إصدار شهادة عمل حر',
    '200',
    'إصدار وثيقة العمل الحر لممارسة نشاطك المستقل بشكل نظامي.',
  ),
  fixed(
    'business-chamber-registration',
    G.licenses,
    'التسجيل في الغرفة التجارية',
    '200',
    'تسجيل المؤسسة في الغرفة التجارية وإصدار شهادة الاشتراك.',
  ),
  fixed(
    'business-chamber-renewal',
    G.licenses,
    'تجديد اشتراك الغرفة التجارية',
    '70',
    'تجديد اشتراك المؤسسة في الغرفة التجارية وإصدار الشهادة المحدّثة.',
  ),
  fixed(
    'business-hr-file',
    G.hr,
    'فتح ملف منشأة لدى الموارد البشرية',
    '500',
    'فتح ملف المنشأة لدى وزارة الموارد البشرية والتنمية الاجتماعية وربطه بالسجل التجاري.',
  ),
  fixed(
    'business-qiwa-registration',
    G.hr,
    'التسجيل في منصة قوى',
    '70',
    'إنشاء حساب المنشأة في منصة قوى وربطه بالسجل التجاري.',
  ),
  fixed(
    'business-qiwa-services',
    G.hr,
    'تفعيل خدمات منصة قوى',
    '70',
    'تفعيل خدمات المنشأة في منصة قوى وإضافة المفوّضين.',
  ),
  fixed(
    'business-mudad-registration',
    G.hr,
    'التسجيل في منصة مدد',
    '70',
    'تسجيل المنشأة في منصة مدد لإدارة الرواتب وحماية الأجور.',
  ),
  fixed(
    'business-wps-file',
    G.hr,
    'إعداد ملف حماية الأجور',
    '350',
    'إعداد ملف حماية الأجور الشهري ورفعه في مدد ومعالجة الملاحظات.',
  ),
  {
    slug: 'business-employment-contracts',
    groupSlug: G.hr,
    nameAr: 'توثيق عقود الموظفين',
    descriptionAr: 'توثيق عقود عمل الموظفين إلكترونيًا في منصة قوى. السعر لكل عقد.',
    pricingModel: 'PER_UNIT',
    price: '150',
    priceUnitLabel: 'للعقد',
    // PER_UNIT needs exactly this field (ADR-024); the total is price x number of contracts.
    formSchema: {
      fields: [
        { name: 'quantity', label: 'عدد العقود', type: 'number', required: true, min: 1, max: 200 },
      ],
    },
  },
  fixed(
    'business-worker-transfer',
    G.hr,
    'نقل خدمات عامل',
    '350',
    'نقل خدمات عامل إلى المؤسسة ومتابعة الموافقات حتى اكتمال النقل.',
  ),
  fixed(
    'business-worker-profession-change',
    G.hr,
    'تغيير مهنة عامل',
    '200',
    'تغيير مهنة عامل في المؤسسة بما يتوافق مع نشاطها ومتابعة الاعتماد.',
  ),
  fixed(
    'business-work-permits',
    G.hr,
    'إصدار وتجديد رخص العمل',
    '150',
    'إصدار أو تجديد رخص العمل لعمالة المؤسسة بعد سداد الرسوم الحكومية.',
  ),
  fixed(
    'business-work-visa',
    G.hr,
    'إصدار تأشيرة مهنية',
    '350',
    'التقديم على التأشيرات المهنية للمؤسسة ومتابعة الطلب حتى الإصدار.',
  ),
  fixed(
    'business-gosi-file',
    G.tax,
    'فتح ملف لدى التأمينات الاجتماعية',
    '300',
    'فتح ملف المؤسسة لدى التأمينات الاجتماعية وتسجيل الموظفين.',
  ),
  fixed(
    'business-gosi-certificate',
    G.tax,
    'إصدار شهادة التأمينات',
    '50',
    'إصدار شهادة التأمينات الاجتماعية للمؤسسة للمنافسات والجهات الحكومية.',
  ),
  fixed(
    'business-zakat-registration',
    G.tax,
    'التسجيل في الزكاة والضريبة',
    '400',
    'تسجيل المؤسسة لدى هيئة الزكاة والضريبة والجمارك.',
  ),
  fixed(
    'business-vat-registration',
    G.tax,
    'التسجيل في ضريبة القيمة المضافة',
    '400',
    'تسجيل المؤسسة في ضريبة القيمة المضافة وإصدار شهادة التسجيل الضريبي.',
  ),
  fixed(
    'business-tax-return',
    G.tax,
    'تقديم إقرار ضريبي',
    '500',
    'إعداد وتقديم الإقرار الضريبي أو الزكوي للمؤسسة في موعده.',
  ),
  fixed(
    'business-data-update',
    G.followUp,
    'تحديث بيانات المنشأة',
    '120',
    'تحديث بيانات المنشأة في الأنظمة الحكومية (العنوان، المفوّضون، بيانات التواصل).',
  ),
  fixed(
    'business-etimad-registration',
    G.followUp,
    'التسجيل في منصة اعتماد',
    '300',
    'تسجيل المؤسسة في منصة اعتماد للمشاركة في المنافسات الحكومية.',
  ),
  fixed(
    'business-government-follow-up',
    G.followUp,
    'متابعة المعاملات الحكومية',
    '500',
    'متابعة معاملات المؤسسة لدى الجهات الحكومية حتى إنجازها.',
  ),
  monthly(
    'business-files-monthly',
    G.followUp,
    'إدارة ومتابعة ملفات المنشأة شهرياً',
    '1500',
    'إدارة ومتابعة ملفات المؤسسة لدى الجهات الحكومية على مدار الشهر.',
  ),

  // ======== ثالثاً: خدمات الشركات ========
  fixed(
    'llc-formation',
    G.formation,
    'تأسيس شركة ذات مسؤولية محدودة',
    '1500',
    'تأسيس شركة ذات مسؤولية محدودة: عقد التأسيس، السجل التجاري، والتسجيل في الجهات الأساسية.',
  ),
  fixed(
    'sjsc-formation',
    G.formation,
    'تأسيس شركة مساهمة مبسطة',
    '2500',
    'تأسيس شركة مساهمة مبسطة وفق نظام الشركات، من النظام الأساس حتى السجل التجاري.',
  ),
  fixed(
    'articles-amendment',
    G.formation,
    'تعديل عقد تأسيس شركة',
    '1000',
    'تعديل عقد التأسيس أو النظام الأساس للشركة وتوثيقه.',
  ),
  fixed(
    'company-data-amendment',
    G.formation,
    'تعديل بيانات الشركة',
    '500',
    'تعديل بيانات الشركة مثل الاسم أو رأس المال أو بيانات التواصل.',
  ),
  fixed(
    'company-activities-amendment',
    G.formation,
    'تعديل أنشطة الشركة',
    '500',
    'إضافة أو حذف أنشطة في سجل الشركة بما يتوافق مع التصنيف المعتمد.',
  ),
  fixed(
    'company-partner-change',
    G.formation,
    'إضافة أو حذف شريك',
    '1000',
    'إضافة شريك أو خروجه من الشركة وتعديل عقد التأسيس والسجل.',
  ),
  fixed(
    'company-manager-change',
    G.formation,
    'تعديل المدير أو صلاحياته',
    '750',
    'تعيين مدير جديد للشركة أو تعديل صلاحياته في العقد والسجل.',
  ),
  fixed(
    'company-commercial-registration',
    G.formation,
    'إصدار سجل تجاري للشركة',
    '500',
    'إصدار السجل التجاري للشركة أو لفرع من فروعها.',
  ),
  fixed(
    'company-cr-data-update',
    G.formation,
    'تحديث بيانات السجل التجاري',
    '350',
    'تأكيد وتحديث بيانات السجل التجاري للشركة سنويًا.',
  ),
  fixed(
    'company-branches',
    G.formation,
    'فتح فروع للشركة',
    '750',
    'فتح فرع جديد للشركة وإصدار سجله وتراخيصه.',
  ),
  fixed(
    'company-headquarters-move',
    G.formation,
    'نقل مقر الشركة',
    '500',
    'نقل المقر الرئيسي للشركة إلى مدينة أو عنوان جديد وتحديث السجل.',
  ),
  fixed(
    'establishment-to-company',
    G.formation,
    'تحويل مؤسسة إلى شركة',
    '2000',
    'تحويل المؤسسة الفردية إلى شركة مع نقل السجل والعمالة والتراخيص.',
  ),
  fixed(
    'company-government-files',
    G.govFiles,
    'إعداد ملف الشركة لدى الجهات الحكومية',
    '1000',
    'إعداد ملفات الشركة لدى الجهات الحكومية الأساسية بعد التأسيس.',
  ),
  fixed(
    'company-etimad-registration',
    G.govFiles,
    'التسجيل في منصة اعتماد',
    '500',
    'تسجيل الشركة في منصة اعتماد للمشاركة في المنافسات الحكومية.',
  ),
  fixed(
    'company-qiwa-registration',
    G.govFiles,
    'التسجيل في منصة قوى',
    '500',
    'تسجيل الشركة في منصة قوى وتفعيل خدماتها وإضافة المفوّضين.',
  ),
  fixed(
    'company-mudad-registration',
    G.govFiles,
    'التسجيل في منصة مدد',
    '500',
    'تسجيل الشركة في منصة مدد لإدارة الرواتب وحماية الأجور.',
  ),
  fixed(
    'company-gosi-file',
    G.govFiles,
    'فتح ملف التأمينات الاجتماعية',
    '500',
    'فتح ملف الشركة لدى التأمينات الاجتماعية وتسجيل الموظفين.',
  ),
  fixed(
    'company-hr-file',
    G.govFiles,
    'فتح ملف الموارد البشرية',
    '600',
    'فتح ملف الشركة لدى وزارة الموارد البشرية والتنمية الاجتماعية.',
  ),
  fixed(
    'company-zakat-registration',
    G.compliance,
    'التسجيل في الزكاة والضريبة',
    '600',
    'تسجيل الشركة لدى هيئة الزكاة والضريبة والجمارك.',
  ),
  fixed(
    'company-vat-registration',
    G.compliance,
    'التسجيل في ضريبة القيمة المضافة',
    '600',
    'تسجيل الشركة في ضريبة القيمة المضافة وإصدار شهادة التسجيل الضريبي.',
  ),
  fixed(
    'company-tax-return',
    G.compliance,
    'إعداد وتقديم الإقرار الضريبي',
    '750',
    'إعداد الإقرار الضريبي أو الزكوي للشركة وتقديمه في موعده.',
  ),
  fixed(
    'company-e-invoicing',
    G.compliance,
    'إعداد ومتابعة الفوترة الإلكترونية',
    '750',
    'تجهيز الشركة لمتطلبات الفوترة الإلكترونية (فاتورة) ومتابعة الربط والامتثال.',
  ),
  fixed(
    'company-compliance-certificate',
    G.compliance,
    'إصدار شهادة التزام أو امتثال',
    '350',
    'إصدار شهادات الالتزام أو الامتثال المطلوبة من الجهات الحكومية والمنافسات.',
  ),
  fixed(
    'company-licenses',
    G.compliance,
    'إصدار وتجديد التراخيص',
    '750',
    'إصدار أو تجديد تراخيص الشركة لدى الجهات المختصة.',
  ),
  fixed(
    'company-tender-files',
    G.tenders,
    'إعداد ملفات المنافسات الحكومية',
    '1500',
    'إعداد ملف المشاركة في المنافسات الحكومية (الفني والمالي) وفق كراسة الشروط.',
  ),
  fixed(
    'company-prequalification',
    G.tenders,
    'تجهيز مستندات التأهيل للمنافسات',
    '2000',
    'تجهيز مستندات التأهيل المسبق للشركة للمنافسات الحكومية والخاصة.',
  ),
  fixed(
    'company-project-invoices',
    G.tenders,
    'متابعة مستخلصات المشاريع',
    '1000',
    'متابعة رفع واعتماد مستخلصات المشاريع لدى الجهات المالكة حتى الصرف.',
  ),
  fixed(
    'company-government-follow-up',
    G.management,
    'متابعة المعاملات الحكومية للشركة',
    '1000',
    'متابعة معاملات الشركة لدى الجهات الحكومية حتى إنجازها.',
  ),
  monthly(
    'company-government-services-monthly',
    G.management,
    'إدارة الخدمات الحكومية للشركة شهرياً',
    '3000',
    'إدارة جميع الخدمات الحكومية للشركة ومتابعتها على مدار الشهر.',
  ),
  monthly(
    'company-affairs-monthly',
    G.management,
    'باقة إدارة شؤون الشركة شهرياً',
    '5000',
    'إدارة الشؤون الحكومية والإدارية للشركة على مدار الشهر.',
  ),

  // ======== رابعاً: الباقات الشهرية ========
  monthly(
    'establishments-basic-package',
    G.packages,
    'باقة المؤسسات الأساسية',
    '1500',
    'متابعة الخدمات الحكومية وتحديث بيانات المنشأة.',
  ),
  monthly(
    'establishments-advanced-package',
    G.packages,
    'باقة المؤسسات المتقدمة',
    '3000',
    'متابعة قوى ومدد والتأمينات والموارد البشرية والخدمات الحكومية.',
  ),
  monthly(
    'companies-gold-package',
    G.packages,
    'باقة الشركات الذهبية',
    '5000',
    'إدارة ومتابعة شاملة للخدمات الحكومية والإدارية للشركة.',
  ),
  monthly(
    'companies-vip-package',
    G.packages,
    'باقة الشركات VIP',
    '10000',
    'إدارة متكاملة وشاملة لجميع الخدمات الحكومية والإدارية للشركة.',
  ),
];

export const catalogServices = services.map((service) => ({
  ...service,
  requiredDocsAr: catalogDocuments[service.slug]?.docs ?? [],
}));

// Every FIXED and MONTHLY service gets this optional field, so the customer can say what exactly they need.
export const NOTES_FORM = {
  fields: [
    { name: 'notes', label: 'تفاصيل إضافية', type: 'text', required: false, maxLength: 300 },
  ],
};
