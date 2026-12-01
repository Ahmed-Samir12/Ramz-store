// Icon, tone and short tagline of each category card. This is presentation, so it lives in the client, keyed by
// the category slug from the database (the API has no description field for categories). A category the admin
// adds later gets the fallback (no tagline) until it is added here. Tones are defined in styles/tokens.css.
const STYLES = {
  student: { icon: 'cap', tone: 'blue', tagline: 'خدمات الطلاب والدارسين' },
  individual: { icon: 'user', tone: 'purple', tagline: 'خدماتك الشخصية اليومية' },
  business: { icon: 'building', tone: 'mint', tagline: 'خدمات المؤسسات والشركات والجهات' },
  institution: { icon: 'building', tone: 'mint', tagline: 'خدمات المؤسسات والجهات' },
  company: { icon: 'briefcase', tone: 'peach', tagline: 'خدمات الشركات والأعمال' },
};

const FALLBACK = { icon: 'briefcase', tone: 'purple', tagline: '' };

export function categoryStyle(slug) {
  return STYLES[slug] ?? FALLBACK;
}
