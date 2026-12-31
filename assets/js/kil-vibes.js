/* Discover vibe tags and the chosen city (KEEPITIL 2.0 T4). Tags come from events.vibe_tags (DRAFT SQL 20261231130000): until it is applied the read is
   never made and no vibe filter shows: the tag read is OFF until window.KIL_FLAGS.discoverVibes===true (switch it on after the SQL is applied). The area is only what the visitor picked in the list, kept on this device; location is never read from GPS.
   discoverVibes=false also stops the remembered area. */
(function (root, factory) {
  var api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api; else root.KilVibes = api;
})(typeof window !== 'undefined' ? window : globalThis, function (root) {
  'use strict';
  var TAGS = [['chill', 'Chill'], ['high-energy', 'High energy'], ['underground', 'Underground'], ['outdoor', 'Outdoor'], ['late-night', 'Late night'], ['all-ages', 'All ages'], ['18-plus', '18+'], ['21-plus', '21+']];
  var KEY = 'kil_area_v1';
  function on() { return !(root.KIL_FLAGS && root.KIL_FLAGS.discoverVibes === false); }
  function tagsOn() { return !!(root.KIL_FLAGS && root.KIL_FLAGS.discoverVibes === true); }
  function label(t) { for (var i = 0; i < TAGS.length; i++) if (TAGS[i][0] === t) return TAGS[i][1]; return ''; }
  function ok(e, want) { return !want || ((e && e.vibes) || []).indexOf(want) >= 0; }
  /* [[tag, label]] for the tags some loaded event carries */
  function present(events) { return TAGS.filter(function (t) { return (events || []).some(function (e) { return ok(e, t[0]); }); }); }
  function apply(events, rows) {
    var by = {}; (rows || []).forEach(function (r) { if (r && r.slug && Array.isArray(r.vibe_tags)) by[r.slug] = r.vibe_tags.filter(label); });
    var n = 0; (events || []).forEach(function (e) { if (e && e.slug && by[e.slug] && by[e.slug].length) { e.vibes = by[e.slug]; n++; } });
    return n;
  }
  var loaded = null;
  function load(sb, events, done) {
    if (!tagsOn() || !sb || !sb.from || !events || !events.length || loaded === events) return Promise.resolve(0);
    loaded = events;
    try {
      return Promise.resolve(sb.from('events').select('slug,vibe_tags').eq('status', 'published').or('show_on_explore.is.null,show_on_explore.eq.true').not('vibe_tags', 'is', null).limit(1000)).then(function (r) {
        var n = r && !r.error ? apply(events, r.data) : 0; if (n && done) done(); return n;
      }, function () { return 0; });
    } catch (e) { return Promise.resolve(0); }
  }
  function store() { try { return root.localStorage; } catch (e) { return null; } }
  function keys(o) { return Object.keys(o || {}).filter(function (k) { return o[k]; }); }
  function saveArea(state, county, city, s) {
    s = s || store(); if (!on() || !s) return;
    try { s.setItem(KEY, JSON.stringify({ state: state || '', county: keys(county), city: keys(city) })); } catch (e) {}
  }
  /* the remembered pick, limited to places that still have events. null = nothing remembered (or none of it exists any more): use the page default.
     A remembered "All areas" answers {state:null}. */
  function savedArea(events, s) {
    s = s || store(); if (!on() || !s) return null;
    var a; try { a = JSON.parse(s.getItem(KEY)); } catch (e) { return null; }
    if (!a || typeof a !== 'object') return null;
    var has = function (f, v) { return (events || []).some(function (e) { return e && e[f] === v; }); };
    var st = typeof a.state === 'string' ? a.state : '';
    if (st && !has('state', st)) return null;
    var pick = function (list, f) { var o = {}; (Array.isArray(list) ? list : []).forEach(function (v) { if (has(f, v)) o[v] = true; }); return o; };
    return { state: st || null, county: pick(a.county, 'county'), city: pick(a.city, 'city') };
  }
  return { TAGS: TAGS, label: label, ok: ok, present: present, apply: apply, load: load, saveArea: saveArea, savedArea: savedArea };
});
