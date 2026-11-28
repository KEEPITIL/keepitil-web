/* Settings > Account > Handle. settings-main.js reads the handle from user_metadata, which a password sign-up never sets, so the row showed a dash for nearly everyone (Grok's signed-in run).
   This runs after it and only fills a row that still shows the dash: the profile the person claimed (my_profile_slug), else their account handle, and never the auto "user_<id>" name as if it were chosen.
   It is a separate file so settings-main.js stays byte-identical to the inline block the CSP migration moved (tests/inline-scripts-medium.test.cjs). */
(function () {
  'use strict';
  var SB = window.SB;
  var row = document.getElementById('acc-handle');
  if (!SB || !SB.auth || !row) return;
  function show(h) { if (h && row.textContent.trim() === '—') { row.textContent = '@' + h; window.__myHandle = h; } }
  Promise.resolve(SB.auth.getSession()).then(function (res) {
    var s = res && res.data && res.data.session; if (!s) return;
    return Promise.resolve(SB.rpc('my_profile_slug')).then(function (pr) {
      if (pr && !pr.error && pr.data) { show(String(pr.data)); return; }
      return Promise.resolve(SB.from('app_users').select('handle').eq('id', s.user.id).maybeSingle()).then(function (ar) {
        var h = ar && ar.data && ar.data.handle;
        if (h && !/^user_[0-9a-f]{12}$/.test(h)) show(String(h));
      });
    });
  }).catch(function () { /* the dash stays: nothing is guessed */ });
})();
