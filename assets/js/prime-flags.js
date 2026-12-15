/* Feature flags for the Prime / ad-image / analytics UI (FINAL-SETUP sections 3, 4, 7).
   Everything here ships OFF. Turn ON only after db/drafts/2026-12-14-prime-ads-analytics.sql is applied (Muse PASS + KODE apply):
   change primeUi to true in this one file. While false, the pages below render nothing and make no requests. */
window.KIL_FLAGS = Object.assign({ primeUi: false }, window.KIL_FLAGS || {});
