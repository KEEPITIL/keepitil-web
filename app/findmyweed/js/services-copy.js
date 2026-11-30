// Words for the Services category (site.json "services", default false). ONE place for every string the Services pieces draw. No prices, no payment, no license badge anywhere in here:
// a Services listing is free and info-only (Grok decisions 2026-11-28). The types list below is the OFFLINE FALLBACK only: the live list is data (public.fmw_service_types), so Muse can edit it
// in the database without a deploy; this copy of it is used when that call fails, so the sign-up form is never empty.
(function (root) {
  var COPY = {
    types: [
      { slug: 'brand-social-content', label: 'Brand & social content' }, { slug: 'photography-video', label: 'Photography & video' }, { slug: 'packaging-label-design', label: 'Packaging & label design' },
      { slug: 'website-seo', label: 'Website & SEO' }, { slug: 'merch-design', label: 'Merch design' }, { slug: 'education-training', label: 'Education & training' },
      { slug: 'compliance-legal', label: 'Compliance & legal consulting' }, { slug: 'accounting-bookkeeping', label: 'Accounting & bookkeeping' }, { slug: 'security-consulting', label: 'Security consulting' },
      { slug: 'staffing', label: 'Staffing' }, { slug: 'delivery-tech-software', label: 'Delivery tech & software' }, { slug: 'packaging-supply', label: 'Packaging supply' }, { slug: 'marketing-agency', label: 'Marketing agency' }
    ],
    counties: ['Alameda', 'Alpine', 'Amador', 'Butte', 'Calaveras', 'Colusa', 'Contra Costa', 'Del Norte', 'El Dorado', 'Fresno', 'Glenn', 'Humboldt', 'Imperial', 'Inyo', 'Kern', 'Kings', 'Lake', 'Lassen', 'Los Angeles', 'Madera', 'Marin', 'Mariposa', 'Mendocino', 'Merced', 'Modoc', 'Mono', 'Monterey', 'Napa', 'Nevada', 'Orange', 'Placer', 'Plumas', 'Riverside', 'Sacramento', 'San Benito', 'San Bernardino', 'San Diego', 'San Francisco', 'San Joaquin', 'San Luis Obispo', 'San Mateo', 'Santa Barbara', 'Santa Clara', 'Santa Cruz', 'Shasta', 'Sierra', 'Siskiyou', 'Solano', 'Sonoma', 'Stanislaus', 'Sutter', 'Tehama', 'Trinity', 'Tulare', 'Tuolumne', 'Ventura', 'Yolo', 'Yuba'],
    networks: [['instagram', 'Instagram'], ['facebook', 'Facebook'], ['x', 'X'], ['tiktok', 'TikTok'], ['linkedin', 'LinkedIn'], ['youtube', 'YouTube']],
    // the sign-up path (merged into FMW_SIGNUP_COPY.services / .shared by js/services-signup.js; the first choice reads chooseServices*)
    signup: {
      chooseServices: 'Services',
      chooseServicesHint: 'I offer a service to cannabis businesses and need no cannabis license.',
      startTitle: 'List your service',
      startIntro: 'An information-only listing for photographers, designers, consultants, agencies and other services that support the industry. No cannabis license is needed. It is reviewed once before it goes public; after that your edits are live right away.',
      eligRule: 'You must be 21 or older to list a service.',
      under21Title: 'You must be 21 or older',
      under21Body: 'A Services listing is for adults 21 and older. No account was created.',
      secContact: 'Contact', secService: 'Your service', secArea: 'Where you work',
      name: 'Business name', nameHint: 'The name customers know you by.',
      type: 'What you offer', typeHint: 'Pick one to five.',
      about: 'Short description', aboutHint: 'What you do and who you help, in a few sentences. Plain text. No prices.',
      website: 'Website', websiteHint: 'Starts with https://',
      socialHint: 'Or add a social link: a website or at least one link is needed.',
      contactName: 'Contact name', contactNameHint: 'Only the Find My Weed team sees this.',
      publicEmail: 'Contact email for your listing', publicEmailHint: 'Shown on your listing\'s Contact button. Leave it empty to use your sign-up email.',
      statewide: 'Statewide (all of California)', countiesLegend: 'Or pick the counties you serve', countiesHint: 'Pick at least one, or choose statewide.',
      notAllowed: 'Doctors, clinics and medical evaluations are not listed here.',
      submit: 'Create account and send for review',
      businessPointer: 'Do you hold a cannabis license? Use the Business sign-up instead.',
      businessLink: 'Go to Business sign-up',
      sentBody: 'Check your email and open the link to confirm your address. Your listing is then reviewed; you will see its status on your account page.'
    },
    errors: {
      name: 'Enter your business name.', types: 'Pick between one and five services.', about: 'Add a short description (at least 10 characters).', contactName: 'Enter a contact name.',
      email: 'Enter a valid contact email.', link: 'Add a website or at least one social link (https://).', url: 'Links must start with https://', area: 'Pick statewide or at least one county.',
      license_shaped: 'That looks like a cannabis license number. A licensed business uses the Business sign-up so its license can be checked.',
      not_allowed_clinic: 'Doctors, clinics and medical evaluations are not listed here.',
      use_business_path: 'This account already belongs to a licensed business. Use the Business account instead.',
      already_applied: 'This account already has a Services listing.',
      suspended: 'This listing is suspended, so it cannot be edited. Contact the team.',
      generic: 'That did not go through. Check the form and try again.'
    },
    // the owner's card on the account page
    account: {
      title: 'Your Services listing',
      intro: 'Information only: no prices, menu or ordering.',
      status: { pending: 'In review. It goes public after the team approves its first version.', approved: 'Live. Your edits are public right away.', rejected: 'Not approved yet. Update it and save to send it for review again.', suspended: 'Suspended. It is not public.' },
      noteLabel: 'Note from the team', viewLive: 'View your public listing', save: 'Save changes', saved: 'Saved.', savedPending: 'Saved. It stays in review.', saving: 'Saving...',
      remove: 'Remove my listing', removeConfirm: 'Remove your Services listing for good? This cannot be undone.', removeSure: 'Yes, remove it', removed: 'Your listing was removed.',
      none: 'You have no Services listing yet.', loadFailed: 'Your listing could not be loaded. Try again in a moment.',
      creating: 'Sending your application...', created: 'Your application was sent. It is in review.', retry: 'Send my application', retryNote: 'Your application did not finish sending.'
    },
    // the public pages (listing.html?svc=<slug> and the Services section of /services/)
    page: {
      heading: 'Services for cannabis businesses', intro: 'Photographers, designers, consultants, agencies and other services that support the industry. Listings are information only; Find My Weed does not sell or recommend them.',
      statewide: 'Statewide, California', counties: function (n) { return n === 1 ? '1 county' : n + ' counties'; },
      contact: 'Contact', contactNote: 'Opens your email app. Nothing is sent from this site.', website: 'Website', social: 'Find them online', about: 'About', offers: 'Services', area: 'Service area',
      viewOne: function (name) { return 'View ' + name; }, notFound: 'This Services listing is not available.', back: 'All services', loading: 'Loading...',
      info: 'Information only. Find My Weed does not endorse, sell or take payment for any service listed here.'
    }
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = COPY; else root.FMW_SERVICES_COPY = COPY;
})(typeof window !== 'undefined' ? window : globalThis);
