// Development catalog. Pure data: no database import, so unit tests can check it without Postgres.
//
// IMPORTANT: services, prices and required documents here are SAMPLES. The client's real list (OD-13) is in
// scripts/catalog-data.js and is loaded with scripts/import-catalog.js (ADR-065).
// Prices are integer halalas (1 SAR = 100 halalas), never floats.
// Real names, addresses, hours and prices must be replaced here before any demo to the client.

// Riyadh time, every day: 8:00 ص – 12:00 م and 4:00 م – 11:30 م (ADR-061 shape; checked by test/seed-data.test.js).
// Same periods as the old text "08:00–12:00, 16:00–23:30", which the ADR-061 migration converts to exactly this.
const SHIFTS = [
  { open: '08:00', close: '12:00' },
  { open: '16:00', close: '23:30' },
];
const WEEKLY_HOURS = Object.fromEntries(
  ['sat', 'sun', 'mon', 'tue', 'wed', 'thu', 'fri'].map((day) => [day, SHIFTS]),
);

export const categories = [
  { slug: 'student', nameAr: 'الخدمات الطلابية', sortOrder: 1 },
  { slug: 'individual', nameAr: 'خدمات الأفراد', sortOrder: 2 },
  { slug: 'business', nameAr: 'خدمات المؤسسات والشركات', sortOrder: 3 },
];

export const branches = [
  {
    slug: 'al-ghuroob',
    nameAr: 'حي الغروب',
    addressAr: 'شارع الأمير سعود بن محمد بن مقرن',
    weeklyHours: WEEKLY_HOURS,
    active: true,
  },
  {
    slug: 'al-musa',
    nameAr: 'حي الموسى',
    addressAr: 'شارع سليمان بن عبدالملك بن مروان',
    weeklyHours: WEEKLY_HOURS,
    active: true,
  },
  {
    slug: 'taiweq',
    nameAr: 'حي طويق',
    addressAr: 'شارع الإخلاص',
    weeklyHours: WEEKLY_HOURS,
    active: true,
  },
];

// Level between a category and its services (schema: ServiceGroup).
export const serviceGroups = [
  { slug: 'student-exams', categorySlug: 'student', nameAr: 'الاختبارات', sortOrder: 1 },
  { slug: 'student-documents', categorySlug: 'student', nameAr: 'الشهادات والوثائق', sortOrder: 2 },
  {
    slug: 'individual-appointments',
    categorySlug: 'individual',
    nameAr: 'المواعيد الحكومية',
    sortOrder: 1,
  },
  {
    slug: 'individual-residency',
    categorySlug: 'individual',
    nameAr: 'الإقامة والتأشيرات',
    sortOrder: 2,
  },
  {
    slug: 'business-licenses',
    categorySlug: 'business',
    nameAr: 'السجلات والتراخيص',
    sortOrder: 1,
  },
  {
    slug: 'business-packages',
    categorySlug: 'business',
    nameAr: 'الباقات الشهرية',
    sortOrder: 2,
  },
];

// Form field types allowed by the build guide: text, number, select, date, checkbox.
// Customer name, phone and email are collected by the booking step itself, so they are NOT fields here.
// Never add a credential-like field (password, OTP, Absher/Nafath login): ADR-013.
const notesField = {
  name: 'notes',
  label: 'تفاصيل إضافية',
  type: 'text',
  required: false,
  maxLength: 300,
};

const activityField = {
  name: 'activity',
  label: 'النشاط التجاري',
  type: 'text',
  required: true,
  maxLength: 100,
};

export const services = [
  {
    slug: 'student-qiyas-registration',
    groupSlug: 'student-exams',
    nameAr: 'التسجيل في اختبار القدرات العامة',
    descriptionAr: 'التسجيل في اختبار القدرات العامة ومتابعة مواعيده.',
    pricingModel: 'FIXED',
    priceHalalas: 5000, // 50.00 SAR (placeholder)
    priceUnitLabel: null,
    requiredDocsAr: ['صورة الهوية الوطنية'],
    sortOrder: 1,
    formSchema: {
      fields: [
        {
          name: 'exam_type',
          label: 'نوع الاختبار',
          type: 'select',
          required: true,
          options: ['القدرات العامة', 'التحصيلي'],
        },
        { name: 'preferred_date', label: 'التاريخ المفضل', type: 'date', required: false },
        notesField,
      ],
    },
  },
  {
    slug: 'student-academic-certificates',
    groupSlug: 'student-documents',
    nameAr: 'طباعة الشهادات والإشعارات الدراسية',
    descriptionAr: 'طباعة الشهادات والإشعارات الدراسية المتاحة إلكترونيًا.',
    pricingModel: 'PER_UNIT',
    priceHalalas: 300, // 3.00 SAR per copy
    priceUnitLabel: 'للنسخة',
    requiredDocsAr: [],
    sortOrder: 1,
    formSchema: {
      fields: [
        {
          // System field (ADR-024): every PER_UNIT service has exactly this field (a required number, min 1).
          // The customer's answer becomes ticket.quantity; the total is unit price x quantity, computed on the server.
          name: 'quantity',
          label: 'عدد النسخ',
          type: 'number',
          required: true,
          min: 1,
          max: 500,
        },
        notesField,
      ],
    },
  },
  {
    slug: 'individual-government-appointments',
    groupSlug: 'individual-appointments',
    nameAr: 'حجز المواعيد الحكومية',
    descriptionAr: 'حجز المواعيد الحكومية المتاحة.',
    pricingModel: 'FIXED',
    priceHalalas: 3000,
    priceUnitLabel: null,
    requiredDocsAr: [],
    sortOrder: 1,
    formSchema: {
      fields: [
        {
          name: 'appointment_type',
          label: 'نوع الموعد',
          type: 'select',
          required: true,
          options: ['الجوازات', 'المرور', 'الأحوال المدنية', 'أخرى'],
        },
        { name: 'preferred_date', label: 'التاريخ المفضل', type: 'date', required: false },
        notesField,
      ],
    },
  },
  {
    slug: 'individual-residency-renewal',
    groupSlug: 'individual-residency',
    nameAr: 'إجراءات تجديد الإقامة',
    descriptionAr: 'متابعة متطلبات تجديد الإقامة عبر صاحب العمل أو المفوض.',
    pricingModel: 'FIXED',
    priceHalalas: 8000,
    priceUnitLabel: null,
    requiredDocsAr: ['صورة الإقامة', 'صورة جواز السفر'],
    sortOrder: 1,
    formSchema: {
      fields: [
        {
          name: 'request_type',
          label: 'نوع الطلب',
          type: 'select',
          required: true,
          options: ['تجديد إقامة', 'خروج وعودة'],
        },
        {
          name: 'has_sponsor_approval',
          label: 'لديّ موافقة الكفيل',
          type: 'checkbox',
          required: false,
        },
        notesField,
      ],
    },
  },
  {
    slug: 'business-commercial-registration',
    groupSlug: 'business-licenses',
    nameAr: 'إصدار السجل التجاري',
    descriptionAr: 'إجراءات إصدار السجل التجاري وتجهيز المتطلبات.',
    pricingModel: 'FIXED',
    priceHalalas: 15000,
    priceUnitLabel: null,
    requiredDocsAr: ['صورة الهوية الوطنية', 'عقد التأسيس (للشركات)'],
    sortOrder: 1,
    formSchema: {
      fields: [
        {
          name: 'entity_type',
          label: 'نوع المنشأة',
          type: 'select',
          required: true,
          options: ['مؤسسة فردية', 'شركة ذات مسؤولية محدودة'],
        },
        activityField,
        notesField,
      ],
    },
  },
  {
    slug: 'business-municipal-license',
    groupSlug: 'business-licenses',
    nameAr: 'إصدار وتجديد الرخصة البلدية',
    descriptionAr: 'إصدار أو تجديد الرخصة البلدية وتجهيز المستندات المطلوبة.',
    pricingModel: 'FIXED',
    priceHalalas: 12000,
    priceUnitLabel: null,
    requiredDocsAr: ['السجل التجاري', 'عقد إيجار المحل'],
    sortOrder: 2,
    formSchema: {
      fields: [
        {
          name: 'request_type',
          label: 'نوع الطلب',
          type: 'select',
          required: true,
          options: ['إصدار', 'تجديد'],
        },
        activityField,
        notesField,
      ],
    },
  },
  {
    slug: 'business-monthly-follow-up',
    groupSlug: 'business-packages',
    nameAr: 'باقة متابعة المعاملات الشهرية',
    descriptionAr: 'متابعة معاملات المنشأة الحكومية الدورية خلال الشهر.',
    pricingModel: 'MONTHLY',
    priceHalalas: 50000, // 500.00 SAR per month
    priceUnitLabel: 'شهريًا',
    requiredDocsAr: ['السجل التجاري'],
    sortOrder: 1,
    formSchema: {
      fields: [
        {
          name: 'employees_count',
          label: 'عدد موظفي المنشأة',
          type: 'number',
          required: true,
          min: 1,
          max: 1000,
        },
        notesField,
      ],
    },
  },
];
