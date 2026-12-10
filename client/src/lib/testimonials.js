// Customer reviews shown on the homepage (T8.8). EMPTY ON PURPOSE: the company has no published reviews yet, and the
// site never shows made-up reviews, names or ratings (fabricated reviews mislead customers and break consumer-protection
// rules). Add an entry only for a real review, with the customer's written consent to publish it, and keep the
// consent record outside this repository. There is no admin screen and no database table for this (no CMS, no schema
// change in M8); if reviews become frequent, that is a later feature with moderation.
//
// Entry shape: { id: string, name: string (as the customer agreed to be named, e.g. "أحمد م."), text: string,
//               service?: string, rating?: 1..5 (only if the customer gave one) }
export const TESTIMONIALS = Object.freeze([]);
