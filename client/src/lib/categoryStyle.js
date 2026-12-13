// Icon, tone and short tagline of each category card. This is presentation, so it lives in the client, keyed by
// the category slug from the database (the API has no description field for categories). A category the admin
// adds later gets the fallback (no tagline) until it is added here. Tones are defined in styles/tokens.css.
const STYLES = {
  student: { icon: 'cap', tone: 'blue', tagline: 'خدمات الطلاب والدارسين' },
  individual: { icon: 'user', tone: 'purple', tagline: 'خدماتك الشخصية اليومية' },
  business: { icon: 'building', tone: 'mint', tagline: 'خدمات المؤسسات والمنشآت الفردية' },
  // The client's catalog (ADR-065): companies and monthly packages are categories of their own.
  companies: { icon: 'briefcase', tone: 'peach', tagline: 'تأسيس الشركات وإدارة شؤونها' },
  packages: { icon: 'calendar', tone: 'blue', tagline: 'متابعة شهرية لمنشأتك أو شركتك' },
  institution: { icon: 'building', tone: 'mint', tagline: 'خدمات المؤسسات والجهات' },
  company: { icon: 'briefcase', tone: 'peach', tagline: 'خدمات الشركات والأعمال' },
};

const FALLBACK = { icon: 'briefcase', tone: 'purple', tagline: '' };

export function categoryStyle(slug) {
  return STYLES[slug] ?? FALLBACK;
}
