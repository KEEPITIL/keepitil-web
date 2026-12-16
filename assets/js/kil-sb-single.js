/* ONE Supabase client per page (punch list 2026-12-11, "Multiple GoTrueClient instances detected").
   The home page, the shell, notifications and the events strip each call supabase.createClient(url, key) for the same project, and every extra client
   starts its own auth session handler on the same storage key (the console warning, and a possible race on the saved session). This file runs right after
   the self-hosted library and makes createClient hand back the SAME client for the same url + key, so every existing caller keeps its code and shares one session.
   A call that passes its own options (a different storage, no session) still gets its own client: only the plain url + key calls are shared. */
(function (root) {
  'use strict';
  var lib = root.supabase;
  if (!lib || typeof lib.createClient !== 'function' || lib.__kilOneClient) return;
  var make = lib.createClient, pool = {};
  function createClient(url, key, options) {
    if (options !== undefined && options !== null) return make.apply(lib, arguments);
    var id = String(url) + '|' + String(key);
    if (!pool[id]) pool[id] = make.call(lib, url, key);
    return pool[id];
  }
  try { lib.createClient = createClient; lib.__kilOneClient = true; } catch (e) { /* a frozen library keeps its own createClient */ }
  if (typeof module !== 'undefined' && module.exports) module.exports = { createClient: createClient, pool: pool };
})(typeof window !== 'undefined' ? window : globalThis);
