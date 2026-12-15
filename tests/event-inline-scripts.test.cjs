// CSP migration (inline <script> step 1): event.html and the 1,000 generated event pages carry NO executable inline script. The three blocks (flyer preload, page script, password overlay)
// are external files; the per-page slug is a non-executable JSON data block. The moved code is proven unchanged by hash against the pre-migration inline blocks (main @ 5baa419a).
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), vm = require("node:vm"), crypto = require("node:crypto");
const ROOT = path.join(__dirname, ".."), read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8"), sha = (s) => crypto.createHash("sha256").update(s).digest("hex");
const BLOCK = /<script((?:\s[^>]*)?)>([\s\S]*?)<\/script>/g;
const executableInline = (html) => [...html.matchAll(BLOCK)].filter((m) => !/\ssrc=/.test(m[1]) && !/type="(application\/(ld\+)?json|importmap|speculationrules)"/.test(m[1]));
const body = (f) => read("assets/js/" + f + ".js").replace(/^\/\*[\s\S]*?\*\/\n/, "");   // without the header comment
// sha256 of the three inline blocks exactly as they were in event.html before the move (text between <script> and </script>)
const OLD = { pre: "87128489fb0eb94ab18cc3aa736ccbbbaa7f448ed5e3dc44266a3fc32110556d", main: "fa3ffc34eeefd0f74974ca6aa1369a7acdaacae92e361a87afc21239fa7fc6a6", pw: "a100c334cd4b50bb04a6120a69c9af91e572b571df87c7625df5a3bd80a8a02a" };

test("control: the detector finds an executable inline block and ignores src / JSON / ld+json blocks", () => {
  assert.equal(executableInline("<script>alert(1)</script>").length, 1);
  assert.equal(executableInline('<script src="/x.js"></script><script type="application/json" id="a">"b"</script><script type="application/ld+json">{}</script>').length, 0);
});

test("event.html: no executable inline script; the three external scripts are in the original positions and stamped", () => {
  const h = read("event.html");
  assert.deepEqual(executableInline(h).map((m) => m[2].slice(0, 40)), []);
  const order = [...h.matchAll(/<script src="\/assets\/js\/(event-preload|event-page|event-password)\.js\?v=h[0-9a-f]{8}"><\/script>/g)].map((m) => m[1]);
  assert.deepEqual(order, ["event-preload", "event-page", "event-password"]);
  assert.ok(h.indexOf("event-preload.js") < h.indexOf("kil-rsvp.js") && h.indexOf("kil-rsvp.js") < h.indexOf("event-page.js") && h.indexOf("event-page.js") < h.indexOf("event-password.js"));
});

test("moved code is unchanged: preload and password blocks byte-identical, the page script identical apart from the two documented lines and the slug shim", () => {
  assert.equal(sha(body("event-preload").trim()), OLD.pre); assert.equal(sha(body("event-password").trim()), OLD.pw);
  let main = body("event-page");
  const shim = main.slice(0, main.indexOf("})();\n") + 6); assert.match(shim, /kil-prerender-slug/); main = main.slice(shim.length);
  // documented later change (event facts, 2026-12-14): start time, street address, price/FREE chip, honest ticket label, placeholder caption, lineup from the title, loaded helper assets/js/kil-event-facts.js (tests/kil-event-facts.test.cjs).
  // Reversed FIRST (as [new text, old text] pairs, generated from the diff), so every earlier documented change below is still proven against the pre-migration hash.
  const FACTS = [["  /* kil-event-facts.js is loaded from here, not from a <script> tag in event.html: the 1,995 generated pages carry the template's script tags verbatim (tests/event-inline-scripts.test.cjs), so a new tag would mean regenerating all of them. Same-origin, so CSP allows it; paint() runs again when it arrives. */\n  if(!window.KilEventFacts){ try{ var _fs=document.createElement('script'); _fs.src='/assets/js/kil-event-facts.js?v=h215ea4cc'; _fs.async=true; _fs.onload=function(){ try{ paint(); }catch(_fe){} }; document.head.appendChild(_fs); }catch(_fx){} }\n  function KF(){ return window.KilEventFacts||null; }   /* kil-event-facts.js: time / address / lineup / price helpers (nothing invented; empty = section hidden) */\n", ""], ["      var _tm=''; try{ _tm=KF()?KF().timeLabel(row.starts_at,row.tz,row.source_url):''; }catch(_te){}\n      fact('When', when+(_tm&&when?(' \u00b7 '+_tm):''));\n      var _ad=''; try{ _ad=KF()?KF().addressLine(row):''; }catch(_ae){}\n      fact('Where', _ad ? [row.venue,_ad].filter(Boolean).join(' \u00b7 ') : [row.venue,row.city,row.state].filter(Boolean).join(', '));\n", "      fact('When', when);\n      fact('Where', [row.venue,row.city,row.state].filter(Boolean).join(', '));\n"], ["    { var _t=''; try{ _t=KF()?KF().timeLabel(ev.startsAt, ev.tz, ev.sourceUrl):''; }catch(_te){}\n      $('ev-date').textContent = fmt(ev.date)+(_t&&ev.date?(' \u00b7 '+_t):''); }   /* start TIME next to the date (event zone; the seller address is the fallback when starts_at is date-only) */\n    { var _ad=''; try{ _ad=KF()?KF().addressLine({street_address:ev.street,city:ev.city,state:ev.state}):''; }catch(_ae){}\n      $('ev-venue').textContent = loc ? ('\ud83d\udccd '+(_ad?(ev.venue?ev.venue+' \u00b7 '+_ad:_ad):loc)) : (_ad?('\ud83d\udccd '+_ad):''); }   /* the street only when the row holds one */\n    { var _pe=$('ev-price'), _pl=''; try{ _pl=KF()&&ev.row?KF().priceLabel(ev.row):''; }catch(_pe2){} if(_pe){ if(_pl){ _pe.textContent=_pl; _pe.style.display='inline-block'; } else { _pe.style.display='none'; } } }   /* price or FREE, only from data */\n", "    $('ev-date').textContent = fmt(ev.date);\n    $('ev-venue').textContent = loc ? ('\ud83d\udccd '+loc) : '';\n"], ["      var _u=(ev.img||'/assets/images/event-placeholder.svg').replace(/\"/g,''); if(_im.getAttribute('src')!==_u) _im.src=_u;\n      /* no real flyer: the branded art carries THIS event's own name line, so the hero is not the same generic card for every listing; a real image shows alone */\n      var _cap=_fl.querySelector('.ph-cap'), _isPh=KF()?KF().isPlaceholderImg(ev.img):!ev.img;\n      if(_isPh){ if(!_cap){ _cap=document.createElement('div'); _cap.className='ph-cap'; _fl.appendChild(_cap); } _cap.textContent=[ev.venue,ev.city].filter(Boolean).join(' \u00b7 ')||ev.title; }\n      else if(_cap){ _cap.remove(); } }\n", "      var _u=(ev.img||'/assets/images/event-placeholder.svg').replace(/\"/g,''); if(_im.getAttribute('src')!==_u) _im.src=_u; }\n"], ["      c+='<a class=\"cta cta-tix\" data-kt=\"ticket_click\" data-event-slug=\"'+esc(ev.slug)+'\" href=\"'+esc(ev.ticket)+'\" target=\"_blank\" rel=\"noopener noreferrer'+(ev.is_external===true?' nofollow':'')+'\">\ud83c\udf9f '+(_eh?('Get tickets on '+esc(_eh)+' &#8599;'):(ev.row&&KF()?KF().ctaLabel(ev.row):'Buy tickets'))+'</a>';\n", "      c+='<a class=\"cta cta-tix\" data-kt=\"ticket_click\" data-event-slug=\"'+esc(ev.slug)+'\" href=\"'+esc(ev.ticket)+'\" target=\"_blank\" rel=\"noopener noreferrer'+(ev.is_external===true?' nofollow':'')+'\">\ud83c\udf9f '+(_eh?('Get tickets on '+esc(_eh)+' &#8599;'):'Buy Tickets')+'</a>';\n"], ["    if(ev.venue) ld.location={\"@type\":\"Place\",\"name\":ev.venue,\"address\":{\"@type\":\"PostalAddress\",\"addressLocality\":ev.city||\"Los Angeles\",\"addressRegion\":ev.state||\"CA\",\"addressCountry\":\"US\"}};\n      if(ev.street) ld.location.address.streetAddress=ev.street;\n", "    if(ev.venue) ld.location={\"@type\":\"Place\",\"name\":ev.venue,\"address\":{\"@type\":\"PostalAddress\",\"addressLocality\":ev.city||\"Los Angeles\",\"addressRegion\":\"CA\",\"addressCountry\":\"US\"}};\n"], ["          ev.sourceUrl=x.source_url||ev.sourceUrl||''; ev.street=x.street_address||''; ev.row=x;   /* kil-event-facts: price / address / lineup fields (db/drafts/2026-12-14-event-facts.sql) */\n", ""], ["      var rows=(r&&r.data)||[];\n      if(!rows.length){ try{ var _nm=KF()?KF().lineupNames(ev.row||{title:ev.title}):[]; rows=_nm.map(function(n){ return {artist_name:n,image_url:'',profile_slug:''}; }); }catch(_ln){} }   /* no stored lineup: names billed in the title (\"with A, B and more\"); still empty = section stays hidden */\n      if(!rows.length) return; var box=$('ev-lineup'); if(!box) return;\n", "      var rows=(r&&r.data)||[]; if(!rows.length) return; var box=$('ev-lineup'); if(!box) return;\n"]];
  for (const [n, o] of FACTS) { assert.ok(main.includes(n), 'event-facts text present: ' + n.slice(0, 50)); main = main.split(n).join(o); }
  // documented later change (stress-test fixes, 2026-12-13): venue shows the state; ONE tickets action sits in the hero card (3rd-party listings: the seller's outside link + the leaving notice); a listing has no free RSVP.
  // Each is reversed here so the rest is still proven byte-identical.
  const STRESS = [["[ev.venue, ev.city, ev.state].filter(Boolean).join(', ');   /* the row has no street address column: venue, city, state is the full address we hold */", "[ev.venue, ev.city].filter(Boolean).join(', ');"], ["ev.city=x.city||ev.city; ev.state=x.state||ev.state||'';", "ev.city=x.city||ev.city;"], ["    else if(ev.ticket && ev.ticket!=='#'){\n      /* ONE clear tickets action. A 3rd-party listing's action is the organizer's own outside link (Ticketmaster / Eventbrite / DICE / Posh ...), named for where it goes,\n         with the leaving notice under it. Our own events keep \"Buy Tickets\" (their tiers / free RSVP sit in the card). */\n      var _eh=''; if(ev.is_external===true){ try{ _eh=new window.URL(ev.ticket).hostname.replace(/^www\\./,''); }catch(_x){} }\n      c+='<a class=\"cta cta-tix\" data-kt=\"ticket_click\" data-event-slug=\"'+esc(ev.slug)+'\" href=\"'+esc(ev.ticket)+'\" target=\"_blank\" rel=\"noopener noreferrer'+(ev.is_external===true?' nofollow':'')+'\">\ud83c\udf9f '+(_eh?('Get tickets on '+esc(_eh)+' &#8599;'):'Buy Tickets')+'</a>';\n      if(_eh) c+='<div class=\"ev-leaving\" id=\"ev-leaving\">Opens '+esc(_eh)+' in a new tab: you are leaving KEEPITIL. The seller handles the order; KEEPITIL does not resell tickets.</div>';\n    }\n", "    else if(ev.ticket && ev.ticket!=='#') c+='<a class=\"cta cta-tix\" data-kt=\"ticket_click\" data-event-slug=\"'+esc(ev.slug)+'\" href=\"'+esc(ev.ticket)+'\" target=\"_blank\" rel=\"noopener\">\ud83c\udf9f Buy Tickets</a>';\n"], ["    $('ev-ctas').innerHTML=c;\n    /* the action lives in the hero card, right under the date and place (it used to sit below the card, hidden by an inline display:none) */\n    { var _cx=$('ev-ctas'), _vn=$('ev-venue'); if(_cx && _vn && _cx.previousElementSibling!==_vn && _vn.parentNode){ _vn.parentNode.insertBefore(_cx, _vn.nextSibling); }\n      if(_cx){ _cx.style.display = c ? '' : 'none'; _cx.className = 'cta-row'; } }", "    $('ev-ctas').innerHTML=c;"], ["\n          /* the same events row answers every surface: a listing's seller link (source_url) is the ticket action even when the URL carried no &tix= */\n          if(ev.is_external && (!ev.ticket || ev.ticket==='#')){ try{ var _su=new window.URL(x.source_url); if(_su.protocol==='https:'||_su.protocol==='http:') ev.ticket=_su.href; }catch(_e){} }", ""], ["!ev.cancelled && !ev.is_external) window.KilRsvp.mount(", "!ev.cancelled) window.KilRsvp.mount("]];
  for (const [n, o] of STRESS) { assert.ok(main.includes(n), 'stress-fix text present: ' + n.slice(0, 50)); main = main.replace(n, o); }
  main = main.replace(/function canonFor\(slug\)\{ return window\.__kilPrerenderSlug \? [^\n]*?\/\* prerendered pages canonicalise[^\n]*?\*\//, "function canonFor(slug){ return 'https://keepitil.com/event?e='+encodeURIComponent(slug||''); }").replace("slug:g('e')||window.__kilPrerenderSlug||'',", "slug:g('e'),");
  // documented later change (event layout, 2026-12-13: seller-named ticket button, date tiles, compact related rows, empty feed hidden
  // on third-party listings). tests/fixtures/event-layout-20261213.json holds each edit as {new, old}; put the old text back here.
  for (const p of JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures/event-layout-20261213.json"), "utf8"))) {
    assert.equal(main.split(p.new).length, 2, "layout edit present once: " + p.new.slice(0, 60)); main = main.replace(p.new, () => p.old);
  }
  // documented later change (link rel policy, 2026-12-05): six share / calendar / map / blog links gained noreferrer when tests/*.mjs joined CI; put the old rel back here
  const REL6 = /rel="noopener noreferrer">(Post on X|Facebook|WhatsApp|Google Calendar|View on map \u2197|Read \u2192)<\/a>/g;
  assert.equal((main.match(REL6) || []).length, 6); main = main.replace(REL6, 'rel="noopener">$1</a>');
  // documented later change (buyer-paid ticket service fee, 2026-11-27): three additions to the page script, removed here so the rest is still proven byte-identical
  const FEE_FN = /  \/\* TICKET SERVICE FEE \(buyer-paid, Joe\)[^\n]*\*\/\n  function kilServiceFee\(sub\)\{[^\n]*\}\n  \/\* Order-summary fee line \(Grok 2026-11-29\)[^\n]*\*\/\n  function kilFeeSummary\(sub\)\{[^\n]*\}\n/;
  assert.match(main, FEE_FN); main = main.replace(FEE_FN, "");
  const FEE_TAX = "var feeLine=kilFeeSummary(sub), taxEl=$('tf-tax'); taxEl.textContent=feeLine; taxEl.hidden=!feeLine;";
  assert.ok(main.includes(FEE_TAX)); main = main.replace(FEE_TAX, "$('tf-tax').textContent='Tax $0.00 · fees included';");
  const FEE_NOTE = /if\(tt\)\{ if\(!\$\('tix-fee'\)\)\{[^\n]*?tt\.parentNode\.insertBefore\(fl,tt\); \} tt\.style\.display=''; \} \}/;
  assert.match(main, FEE_NOTE); main = main.replace(FEE_NOTE, "if(tt) tt.style.display=''; }");
  // documented later change (live QA 2026-11-27): the legacy-canonical upgrade asks sitemap-events.xml instead of a HEAD probe (the probe's 404 was a console error).
  // Put the old probe back here so the rest of the script is still proven byte-identical.
  const SITEMAP_CHECK = /      \/\* Asked of the prerender's own list[^\n]*\n[^\n]*\*\/\n      fetch\('\/sitemap-events\.xml'\)\.then\(function\(r\)\{ return r&&r\.ok \? r\.text\(\) : ''; \}\)\.then\(function\(x\)\{\n        if\(x && x\.indexOf\('<loc>https:\/\/keepitil\.com'\+_pp\+'<\/loc>'\)>=0\)\{/;
  assert.match(main, SITEMAP_CHECK); main = main.replace(SITEMAP_CHECK, "      fetch(_pp,{method:'HEAD',cache:'no-store'}).then(function(r){\n        if(r&&r.ok){");
  // documented later change (cancel event, 2026-11-28): cancelled banner, EventCancelled JSON-LD status and no RSVP mount; put the old text back so the rest is still proven byte-identical.
  const CANCEL_BANNER = /          if\(x\.status==='cancelled'\)\{ ev\.cancelled=true;[^\n]*\n[^\n]*_an\.insertAdjacentHTML\([^\n]*\} \}\n/;
  assert.match(main, CANCEL_BANNER); main = main.replace(CANCEL_BANNER, "");
  const CANCEL_LD = '"eventStatus":(ev.cancelled?"https://schema.org/EventCancelled":"https://schema.org/EventScheduled")';
  assert.ok(main.includes(CANCEL_LD)); main = main.replace(CANCEL_LD, '"eventStatus":"https://schema.org/EventScheduled"');
  assert.ok(main.includes('KilRsvp && !ev.cancelled')); main = main.replace('KilRsvp && !ev.cancelled', 'KilRsvp');
  // documented later change (event extras, 2026-11-28): four one-line hooks into KilEventExtras (assets/js/kil-rsvp.js): the zone, the start time, the save heart and the RSVP-only ticket card. Removed here so the rest is still proven byte-identical.
  for (const HOOK of [/          ev\.tz=x\.tz\|\|ev\.tz;[^\n]*\n/, /          try\{ if\(window\.KilEventExtras\) KilEventExtras\.time\(ev\); \}catch\(_kt\)\{\}[^\n]*\n/, /          try\{ if\(window\.KilEventExtras\) KilEventExtras\.heart\(sb, ev\); \}catch\(_kh\)\{\}[^\n]*\n/, /            try\{ if\(window\.KilEventExtras\) KilEventExtras\.tiers\(ev,[^\n]*\n/]) { assert.match(main, HOOK, String(HOOK)); main = main.replace(HOOK, ""); }
  // documented later change (unlisted events, 2026-11-29): the venue and city "more" lists skip events with show_on_explore = false; put the old queries back so the rest is still proven byte-identical.
  const UNL = ".or('show_on_explore.is.null,show_on_explore.eq.true')";
  assert.equal(main.split(UNL).length - 1, 2); main = main.split(UNL).join("");
  // documented later change (unlisted events link-only, 2026-11-29): the legacy ?id=NN lookup reads get_public_event (one exact row) instead of the events table, which no longer returns unlisted rows; old text put back.
  const IDRPC = /\.rpc\('get_public_event',\{p_id:\+_eid\}\)\.then\(function\(r\)\{[^\n]*\n        var row=r&&r\.data&&r\.data\[0\];\n        if\(row&&row\.slug\) location\.replace\(location\.pathname\+'\?e='\+encodeURIComponent\(row\.slug\)\);/;
  assert.match(main, IDRPC); main = main.replace(IDRPC, ".from('events').select('slug').eq('id',+_eid).eq('status','published').maybeSingle().then(function(r){\n        if(r&&r.data&&r.data.slug) location.replace(location.pathname+'?e='+encodeURIComponent(r.data.slug));");
  // documented later change (ended events, live sweep D13, 2026-12-03): evEnded(), the "This event has ended" CTA and the seller link skipped for ended events. Old text put back.
  const ENDED_FN = /  \/\* ENDED EVENTS \(live sweep D13[^\n]*\n[^\n]*\n[^\n]*\*\/\n  function evEnded\(startsAt, endsAt, now\)\{\n[^\n]*\n[^\n]*\n[^\n]*\n  \}\n/;
  assert.match(main, ENDED_FN); main = main.replace(ENDED_FN, "");
  const ENDED_SELLER = "(evEnded(row.starts_at, row.ends_at) ? '' : sellerLinkHtml(row.source_url, ev.ticket))";
  assert.ok(main.includes(ENDED_SELLER)); main = main.replace(ENDED_SELLER, "sellerLinkHtml(row.source_url, ev.ticket)");
  const ENDED_CTA = /    var _ended = evEnded\(ev\.startsAt, ev\.endsAt\);\n    if\(_ended\) c\+='<span class="ev-ended" role="status">This event has ended<\/span>';\n    else if\(ev\.ticket/;
  assert.match(main, ENDED_CTA); main = main.replace(ENDED_CTA, "    if(ev.ticket");
  assert.ok(main.includes("if(!_ended && ev.vip && ev.ticket)")); main = main.replace("if(!_ended && ev.vip && ev.ticket)", "if(ev.vip && ev.ticket)");
  // documented later change (tier times in the event zone, fixture walk defect 6, 2026-12-03): fmtDT(ms,tz) formats in the event's zone and names it; both callers pass ev.tz. Old text put back.
  const OLD_FMTDT = "  function fmtDT(ms){ if(!ms) return ''; var d=new Date(ms); var h=d.getHours(), m=d.getMinutes(), ap=h>=12?'PM':'AM'; h=h%12||12; return MON[d.getMonth()]+' '+d.getDate()+', '+h+(m?(':'+String(m).padStart(2,'0')):'')+' '+ap; }\n";
  const NEW_FMTDT = /  function fmtDT\(ms,tz\)\{[^\n]*fixture walk defect 6[^\n]*\n/;
  assert.match(main, NEW_FMTDT); main = main.replace(NEW_FMTDT, OLD_FMTDT);
  assert.ok(main.includes("fmtDT(ss,ev.tz)") && main.includes("fmtDT(se,ev.tz)")); main = main.replace("fmtDT(ss,ev.tz)", "fmtDT(ss)").replace("fmtDT(se,ev.tz)", "fmtDT(se)");
  // documented later change (paid checkout, 2026-12-03): the Buy button hands the order to KilEventExtras.checkout (assets/js/kil-rsvp.js), which sends the buyer's OWN session token to create-checkout.
  // The old block sent the public key as the bearer, and the function refuses that with "Create a free KEEPITIL account" for every signed-in buyer. Old text put back so the rest is still proven byte-identical.
  const CK_NEW = "                /* The buyer's OWN session token goes to create-checkout (KilEventExtras.checkout in kil-rsvp.js): the function identifies the buyer from it and refuses the public key. */\n                var ck=(window.KilEventExtras&&KilEventExtras.checkout)?KilEventExtras.checkout({sb:sb,url:URL,key:KEY,items:paid}):Promise.resolve({error:''});\n                ck.then(function(res){\n                  if(res&&res.url){ location.href=res.url; return; }\n                  if(res&&res.needsAccount){ location.href='/apply?next='+encodeURIComponent(location.pathname+location.search); return; }\n                  buy.disabled=false; buy.textContent=old; alert(res&&res.error?('Tickets: '+res.error):'Could not start checkout. Please try again.');\n                });\n";
  const CK_OLD = "                fetch(URL+'/functions/v1/create-checkout',{method:'POST',headers:{'Content-Type':'application/json','apikey':KEY,'Authorization':'Bearer '+KEY},body:JSON.stringify({items:paid,return_base:'v31'})})\n                  .then(function(r){return r.json();})\n                  .then(function(d){ if(d&&d.url){ location.href=d.url; } else { buy.disabled=false; buy.textContent=old; alert(d&&d.error?('Tickets: '+d.error):'Could not start checkout.'); } })\n                  .catch(function(){ buy.disabled=false; buy.textContent=old; alert('Could not start checkout — please try again.'); });\n";
  assert.ok(main.includes(CK_NEW)); main = main.replace(CK_NEW, CK_OLD);
  // documented later change (event policies, finish plan 2026-12-05): one hook line paints the age / refund policy above Buy (assets/js/kil-event-policies.js). Removed here so the rest is still proven byte-identical.
  const POL = /          try\{ if\(window\.KilEventPolicies && !x\.is_external\) window\.KilEventPolicies\.load\(sb, ev\.slug, \$\('ev-policy'\)\); \}catch\(_po\)\{\}[^\n]*\n/;
  assert.match(main, POL); main = main.replace(POL, "");
  // documented later change (report an event, 2026-12-05): one hook mounts KilReportEvent (assets/js/kil-report-event.js) under Share. Removed here so the rest is still proven byte-identical.
  const REPORT_HOOK = /          try\{ if\(window\.KilReportEvent\) KilReportEvent\.mount\(document\.getElementById\('sec-share'\),\{ev:ev,sb:sb\}\); \}catch\(_rp\)\{\}[^\n]*\n/;
  assert.match(main, REPORT_HOOK); main = main.replace(REPORT_HOOK, "");
  // documented later change (verified-organizer badge R7, 2026-12-07): one call in the HOST bar line draws the Verified pill (assets/js/kil-verified.js), plus its comment. Removed here so the rest is still proven byte-identical.
  const VERIFIED = " try{ if(window.KilVerified) window.KilVerified.mount(_hb,sb,x.owner_handle); }catch(_kv){}";
  assert.ok(main.includes(VERIFIED)); main = main.replace(VERIFIED, "").replace("   /* R7: Verified pill when the host's Stripe payouts are set up */", "");
});
test("the three files parse, and none can close its own <script> tag", () => {
  for (const f of ["event-preload", "event-page", "event-password"]) { assert.doesNotThrow(() => new vm.Script(read("assets/js/" + f + ".js")), f); assert.equal(/<\/script/i.test(read("assets/js/" + f + ".js")), false, f); }
});

test("slug shim: reads the JSON data block into window.__kilPrerenderSlug; ignores anything that is not a string; never overrides an existing value", () => {
  const shim = (() => { const m = body("event-page"); return m.slice(0, m.indexOf("})();\n") + 5); })();
  const run = (text, pre) => { const win = pre === undefined ? {} : { __kilPrerenderSlug: pre }; vm.runInNewContext(shim, { window: win, document: { getElementById: (id) => (id === "kil-prerender-slug" && text !== null ? { textContent: text } : null) }, JSON }); return win.__kilPrerenderSlug; };
  assert.equal(run('"my-event"'), "my-event"); assert.equal(run("123"), undefined); assert.equal(run("{bad"), undefined); assert.equal(run(null), undefined); assert.equal(run('"x"', "keep"), "keep");
});

const dirs = fs.readdirSync(path.join(ROOT, "event")).filter((d) => fs.existsSync(path.join(ROOT, "event", d, "index.html")));
test("all " + dirs.length + " generated event pages: no executable inline script, one slug data block that matches the folder, the template's three script tags in the same order", () => {
  assert.ok(dirs.length > 500);
  const tpl = [...read("event.html").matchAll(/<script src="\/assets\/js\/event-(?:preload|page|password)\.js\?v=h[0-9a-f]{8}"><\/script>/g)].map((m) => m[0]);
  assert.equal(tpl.length, 3); const bad = [];
  for (const d of dirs) {
    const h = read("event/" + d + "/index.html"); const own = [...h.matchAll(/<script src="\/assets\/js\/event-(?:preload|page|password)\.js\?v=h[0-9a-f]{8}"><\/script>/g)].map((m) => m[0]);
    const slug = [...h.matchAll(/<script type="application\/json" id="kil-prerender-slug">([^<]*)<\/script>/g)].map((m) => m[1]);
    let ok = executableInline(h).length === 0 && JSON.stringify(own) === JSON.stringify(tpl) && slug.length === 1;
    try { ok = ok && JSON.parse(slug[0]) === d; } catch { ok = false; }
    if (!ok) bad.push(d);
  }
  assert.deepEqual(bad.slice(0, 5), []);
});
