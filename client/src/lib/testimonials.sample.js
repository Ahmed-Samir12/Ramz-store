// SAMPLE reviews for the local design preview ONLY (T8.8). Invented: never shown to customers. Home.jsx uses them only
// when Vite runs in development mode (`npm run dev`); the production build drops this module (the data is behind import.meta.env.DEV, checked with a grep
// of client/dist on 2026-12-10), and tests run in "test" mode, so they see the real (empty) list.
// The DEV guard is here, on the data itself: the build replaces it with false and keeps only the empty list.
export const SAMPLE_TESTIMONIALS = Object.freeze(
  !import.meta.env.DEV
    ? []
    : [
        {
          id: 'sample-1',
          name: 'نورة ع.',
          service: 'الخدمات الطلابية',
          rating: 5,
          text: 'حجزت الخدمة من الجوال في دقائق، وكنت أعرف حالة طلبي في كل خطوة. تجربة مريحة وواضحة.',
        },
        {
          id: 'sample-2',
          name: 'فيصل م.',
          service: 'خدمات الأفراد',
          rating: 5,
          text: 'الموظف تواصل معي بسرعة وأنجز المعاملة قبل الموعد المتوقع. شكراً على الاحترافية.',
        },
        {
          id: 'sample-3',
          name: 'مؤسسة البيان',
          service: 'خدمات المؤسسات والشركات',
          rating: 4,
          text: 'نظام الطلب والدفع الإلكتروني وفّر علينا الكثير من المراجعات. نتمنى إضافة خدمات أكثر.',
        },
      ],
);
