// Icon and colour of each category card. This is presentation, so it lives in the client, keyed by the
// category slug from the database. A category the admin adds later gets the fallback until it is added here.
const STYLES = {
  student: { icon: 'cap', color: '#4b3fa8' },
  individual: { icon: 'user', color: '#1f6b4a' },
  business: { icon: 'building', color: '#1d2a6b' },
  institution: { icon: 'building', color: '#1d2a6b' },
  company: { icon: 'briefcase', color: '#a8741a' },
};

const FALLBACK = { icon: 'briefcase', color: '#1d2a6b' };

export function categoryStyle(slug) {
  return STYLES[slug] ?? FALLBACK;
}
