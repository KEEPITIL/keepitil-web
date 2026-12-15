// kil-plan-checkout: the SERVER-SIDE allowlist. The client sends only a key; price, name and mode come from here.
// One-time services mirror the merged /services menu (tests/kil-plan-checkout.test.cjs pins the two together). Event coordination is a custom quote and
// social media management is a recurring $199/mo offer sold separately, so neither is here. Prime is never sold here: staff assign slots first-come.
export const ITEMS = {
  general_monthly: { name: 'KEEPITIL General, monthly', cents: 1000, mode: 'subscription', interval: 'month' },
  general_yearly: { name: 'KEEPITIL General, yearly', cents: 10000, mode: 'subscription', interval: 'year' },
  'listing-setup': { name: 'Listing setup', cents: 1000, mode: 'payment' },
  'event-flyer': { name: 'Event flyer', cents: 1500, mode: 'payment' },
  'graphic-design': { name: 'Graphic design', cents: 1500, mode: 'payment' },
  'promotional-article': { name: 'Promotional article', cents: 2500, mode: 'payment' },
  'promotional-video': { name: 'Promotional video', cents: 3500, mode: 'payment' },
  'artist-press-kit': { name: 'Artist press kit', cents: 4900, mode: 'payment' },
  'logo-design': { name: 'Logo design', cents: 4900, mode: 'payment' },
  'event-marketing-package': { name: 'Event marketing package', cents: 9900, mode: 'payment' },
  'brand-marketing-package': { name: 'Brand marketing package', cents: 9900, mode: 'payment' },
  'merchandise-setup': { name: 'Merchandise setup', cents: 9900, mode: 'payment' },
  'website-development': { name: 'Website development', cents: 19900, mode: 'payment' },
};
export const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,79}$/;
// Returns the trusted item or null. Own-property check so keys like "constructor" or "__proto__" never match.
export function pick(body) {
  const b = body && typeof body === 'object' ? body : {};
  const slug = typeof b.profile_slug === 'string' ? b.profile_slug : '', key = typeof b.item === 'string' ? b.item : '';
  if (!SLUG_RE.test(slug) || !Object.prototype.hasOwnProperty.call(ITEMS, key)) return null;
  return { slug, key, ...ITEMS[key] };
}
