/* Feature flags for the Prime / ad-image / analytics / General-layer UI (FINAL-SETUP sections 3, 4, 7).
   primeUi gates ALL of: /prime-ranks, SPONSORED chips + ad slots + Prime-first ordering (prime-display.js), the owner stats + ad-image editor (prime-owner.js),
   and the portfolio / collaboration sections (profile-general.js). ON since 2026-12-14 (db/drafts prime-ads-analytics, profile-ads-own-storage and prime-slots-state-category are applied).
   Kill switch: set primeUi to false in this one file; every page then renders nothing and makes no request. */
window.KIL_FLAGS = Object.assign({ primeUi: true }, window.KIL_FLAGS || {});
