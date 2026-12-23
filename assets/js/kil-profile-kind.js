/* One canonical "kind" of a Connect profile (artist | brand | organizer | venue | services | ''), shared by the public roster and the admin Connect panel.
   entity_category wins when it is set (the admin's choice), account_type (minus 'editorial_') is only the fallback. The same rule runs in the database as public.kil_profile_kind (docs/proposed/ADMIN_CAS_CANONICAL.DRAFT.sql),
   which the admin filters and counts use; tests/profile-kind.test.cjs pins the two to the same table of cases. */
(function (root) {
  'use strict';
  function kind(accountType, entityCategory) {
    var e = String(entityCategory == null ? '' : entityCategory).trim();
    if (e) return e;
    return String(accountType == null ? '' : accountType).trim().replace(/^editorial_/, '');
  }
  var api = { kind: kind };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.KilProfileKind = api;
})(typeof window !== 'undefined' ? window : globalThis);
